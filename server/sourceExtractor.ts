import zlib from 'node:zlib';
import { sanitizeControlChars } from '../src/schemas/storyboard';
import { fetchPublicTextSafely } from './urlSecurity';

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const normalized = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const shorts = u.pathname.match(/^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
      if (shorts?.[1]) return shorts[1];
    }
  } catch {
    return null;
  }
  return null;
}

function formatMmSs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseTimedTextXml(xml: string): string {
  const matches = xml.matchAll(/<text\b[^>]*start=["']([\d.]+)["'][^>]*>([\s\S]*?)<\/text>/gi);
  const lines: string[] = [];
  let bucketText = '';
  let bucketStart = 0;

  for (const m of matches) {
    const startSec = Number(m[1] || 0);
    const chunk = decodeEntities(m[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!chunk) continue;
    if (!bucketText) bucketStart = startSec;
    bucketText = bucketText ? `${bucketText} ${chunk}` : chunk;
    if (bucketText.length >= 220) {
      lines.push(`[${formatMmSs(bucketStart)}] ${bucketText}`);
      bucketText = '';
    }
  }
  if (bucketText) {
    lines.push(`[${formatMmSs(bucketStart)}] ${bucketText}`);
  }
  return lines.join('\n\n').slice(0, 45_000);
}

async function extractYouTubeSource(
  videoId: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; title: string; domain: string; text: string }
  | { ok: false; status: number; error: string }
> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const page = await fetchPublicTextSafely(watchUrl, { signal, maxBytes: 2_500_000, timeoutMs: 10_000 });
  if (!page.ok) return page;

  const titleMatch = page.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    sanitizeControlChars(
      decodeEntities((titleMatch?.[1] || `YouTube ${videoId}`).replace(/ - YouTube$/i, ''))
    ).slice(0, 100) || `YouTube ${videoId}`;

  // Look for captionTracks baseUrl inside player response
  const tracksMatch = page.html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
  if (tracksMatch?.[1]) {
    try {
      const tracks = JSON.parse(tracksMatch[1]) as Array<{ baseUrl?: string; languageCode?: string }>;
      const preferred =
        tracks.find((t) => t.languageCode?.startsWith('en') && t.baseUrl) ||
        tracks.find((t) => Boolean(t.baseUrl));
      if (preferred?.baseUrl && preferred.baseUrl.startsWith('https://www.youtube.com/api/timedtext')) {
        const capRes = await fetch(preferred.baseUrl, { signal });
        if (capRes.ok) {
          const xml = await capRes.text();
          const transcript = parseTimedTextXml(xml);
          if (transcript.length >= 40) {
            return { ok: true, title, domain: 'youtube.com', text: transcript };
          }
        }
      }
    } catch {
      // Fall through to metadata description fallback
    }
  }

  const descMatch = page.html.match(/"shortDescription"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (descMatch?.[1]) {
    try {
      const desc = sanitizeControlChars(JSON.parse(`"${descMatch[1]}"`) as string);
      if (desc.length >= 30) {
        return { ok: true, title, domain: 'youtube.com', text: desc.slice(0, 45_000) };
      }
    } catch {
      // Ignore
    }
  }

  return {
    ok: false,
    status: 422,
    error: 'No public captions or transcript found for this YouTube video',
  };
}

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1');
  const chunks: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    let content = match[1];
    try {
      const inflated = zlib.inflateSync(streamBytes);
      content = inflated.toString('latin1');
    } catch {
      // Not FlateDecode or partial stream; keep raw
    }

    // Extract text inside PDF BT...ET blocks via Tj and TJ operators
    const textOps = content.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([\s\S]*?)\]\s*TJ/g);
    for (const op of textOps) {
      if (op[1]) {
        chunks.push(decodePdfLiteralString(op[1]));
      } else if (op[2]) {
        const inner = op[2].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
        const joined: string[] = [];
        for (const item of inner) {
          joined.push(decodePdfLiteralString(item[1]));
        }
        if (joined.length > 0) chunks.push(joined.join(''));
      }
    }
  }

  const text = sanitizeControlChars(
    chunks
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/([.!?])\s+/g, '$1\n\n')
  );
  return text.slice(0, 45_000);
}

export function extractStructuredTextFromHtml(
  html: string,
  fallbackTitle: string
): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    sanitizeControlChars(decodeEntities((titleMatch?.[1] || fallbackTitle).replace(/<[^>]+>/g, ''))).slice(0, 100) ||
    fallbackTitle;

  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<(h1|h2|h3|p|li|blockquote|article|section|div)\b[^>]*>/gi, '\n')
    .replace(/<\/(h1|h2|h3|p|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeEntities(cleanedHtml)
    .split(/\r?\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 25);

  const unique: string[] = [];
  for (const line of lines) {
    if (!unique.includes(line)) {
      unique.push(line);
    }
    if (unique.join('\n\n').length > 45_000) break;
  }

  return {
    title,
    text: unique.join('\n\n'),
  };
}

export async function extractSourceFromUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; title: string; domain: string; text: string }
  | { ok: false; status: number; error: string }
> {
  const ytId = extractYouTubeVideoId(rawUrl);
  if (ytId) {
    return extractYouTubeSource(ytId, signal);
  }

  const fetched = await fetchPublicTextSafely(rawUrl, { signal, maxBytes: 2_000_000, timeoutMs: 10_000 });
  if (!fetched.ok) return fetched;

  if (fetched.contentType.includes('text/plain') || fetched.contentType.includes('text/markdown')) {
    const text = sanitizeControlChars(fetched.html).slice(0, 45_000);
    return {
      ok: true,
      title: fetched.finalUrl.hostname,
      domain: fetched.finalUrl.hostname,
      text,
    };
  }

  const parsed = extractStructuredTextFromHtml(fetched.html, fetched.finalUrl.hostname);
  if (!parsed.text) {
    return { ok: false, status: 422, error: 'No readable article text found at URL' };
  }

  return {
    ok: true,
    title: parsed.title,
    domain: fetched.finalUrl.hostname,
    text: parsed.text,
  };
}
