import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
  /^metadata\.google\.internal$/i,
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const lower = normalized.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80:')) return true; // link-local
    return false;
  }
  return true;
}

export async function validatePublicWebUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, reason: 'Invalid or oversized URL' };
  }

  let trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Malformed URL' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only HTTP/HTTPS URLs are supported' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded credentials are forbidden' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || BLOCKED_HOST_PATTERNS.some((rx) => rx.test(host))) {
    return { ok: false, reason: 'Private or local hostnames are forbidden' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, reason: 'Private or reserved IP addresses are forbidden' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) {
      return { ok: false, reason: 'Could not resolve hostname' };
    }
    if (resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
      return { ok: false, reason: 'Hostname resolved to a private or reserved IP' };
    }
  } catch {
    return { ok: false, reason: `DNS lookup failed for ${host}` };
  }

  return { ok: true, url: parsed };
}

export async function fetchPublicTextSafely(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<
  | { ok: true; finalUrl: URL; html: string; contentType: string }
  | { ok: false; status: number; error: string }
> {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options.timeoutMs ?? 10_000;
  let currentUrl = rawUrl;

  for (let hop = 0; hop < 4; hop++) {
    const check = await validatePublicWebUrl(currentUrl);
    if (!check.ok) {
      return { ok: false, status: 400, error: check.reason };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetch(check.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'NovaCutAI-Extractor/1.0 (+https://localhost)',
          Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) {
          return { ok: false, status: 502, error: 'Redirect without Location header' };
        }
        currentUrl = new URL(loc, check.url).toString();
        continue;
      }

      if (!res.ok) {
        return { ok: false, status: 502, error: `Upstream returned HTTP ${res.status}` };
      }

      const contentType = (res.headers.get('content-type') || 'text/html').toLowerCase();
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('application/xhtml+xml') &&
        !contentType.includes('text/markdown')
      ) {
        return { ok: false, status: 415, error: `Unsupported content type: ${contentType}` };
      }

      const reader = res.body?.getReader();
      if (!reader) {
        return { ok: false, status: 502, error: 'Empty response body' };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }

      const merged = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
      return { ok: true, finalUrl: check.url, html: merged, contentType };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 502,
        error: err instanceof Error ? err.message : 'Failed to fetch URL',
      };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  return { ok: false, status: 502, error: 'Too many redirects' };
}
