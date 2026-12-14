import type { StockAsset } from '../src/types';

export const ALLOWED_MEDIA_HOSTS = new Set<string>([
  'api.coverr.co',
  'cdn.coverr.co',
  'api.muapi.ai',
  'cdn.muapi.ai',
  'storage.googleapis.com',
  'images-api.nasa.gov',
  'images-assets.nasa.gov',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'api.openverse.org',
  'live.staticflickr.com',
]);

const PRIVATE_OR_METADATA_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^\[::1?\]$/,
  /\.local$/i,
  /\.internal$/i,
];

export const MAX_PROXY_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

export function validateProxyUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, reason: 'Invalid or oversized URL parameter' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Malformed URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTPS origins are allowed' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'URLs with embedded credentials are forbidden' };
  }
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_METADATA_HOST_PATTERNS.some((rx) => rx.test(host))) {
    return { ok: false, reason: 'Private or metadata hostnames are forbidden' };
  }
  if (!ALLOWED_MEDIA_HOSTS.has(host)) {
    return { ok: false, reason: `Host "${host}" is not in the media allowlist` };
  }

  return { ok: true, url: parsed };
}

function toProxyPath(directUrl: string): string {
  return `/api/media/proxy?url=${encodeURIComponent(directUrl)}`;
}

export async function searchStockMedia(
  query: string,
  options: { coverrApiKey?: string; aspectRatio?: '16:9' | '9:16'; signal?: AbortSignal } = {}
): Promise<StockAsset[]> {
  const cleanQuery = query.trim().slice(0, 120);
  if (!cleanQuery) return [];

  const results: StockAsset[] = [];

  // 1. Coverr API (optional key; signed GCS MP4s)
  if (options.coverrApiKey) {
    try {
      const url = new URL('https://api.coverr.co/videos');
      url.searchParams.set('query', cleanQuery);
      url.searchParams.set('page_size', '4');
      url.searchParams.set('urls', 'true');
      const res = await fetch(url.toString(), {
        signal: options.signal,
        headers: { Authorization: `Bearer ${options.coverrApiKey}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          hits?: Array<{
            id?: string;
            title?: string;
            duration?: number;
            max_width?: number;
            max_height?: number;
            urls?: { mp4?: string; mp4_preview?: string };
          }>;
        };
        for (const hit of data.hits || []) {
          const mp4 = hit.urls?.mp4_preview || hit.urls?.mp4;
          if (mp4 && validateProxyUrl(mp4).ok) {
            results.push({
              id: `coverr-${hit.id || Math.random().toString(36).slice(2, 8)}`,
              provider: 'coverr',
              title: hit.title || cleanQuery,
              kind: 'video',
              proxyUrl: toProxyPath(mp4),
              durationSec: hit.duration,
              width: hit.max_width,
              height: hit.max_height,
              license: 'Coverr Free Stock License',
            });
          }
        }
      }
    } catch {
      // Non-fatal: fall through to keyless providers
    }
  }

  // 2. NASA Image & Video Library (keyless GET)
  try {
    const nasaUrl = new URL('https://images-api.nasa.gov/search');
    nasaUrl.searchParams.set('q', cleanQuery);
    nasaUrl.searchParams.set('media_type', 'image');
    const res = await fetch(nasaUrl.toString(), { signal: options.signal });
    if (res.ok) {
      const data = (await res.json()) as {
        collection?: {
          items?: Array<{
            data?: Array<{ nasa_id?: string; title?: string }>;
            links?: Array<{ href?: string; rel?: string }>;
          }>;
        };
      };
      for (const item of (data.collection?.items || []).slice(0, 4)) {
        const href = item.links?.find((l) => l.rel === 'preview')?.href || item.links?.[0]?.href;
        if (href) {
          const httpsHref = href.replace(/^http:\/\//i, 'https://');
          if (validateProxyUrl(httpsHref).ok) {
            results.push({
              id: `nasa-${item.data?.[0]?.nasa_id || Math.random().toString(36).slice(2, 8)}`,
              provider: 'nasa',
              title: item.data?.[0]?.title || cleanQuery,
              kind: 'image',
              proxyUrl: toProxyPath(httpsHref),
              license: 'NASA Public Media',
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }

  // 3. Wikimedia Commons API (keyless GET)
  try {
    const wikiUrl = new URL('https://commons.wikimedia.org/w/api.php');
    wikiUrl.searchParams.set('action', 'query');
    wikiUrl.searchParams.set('generator', 'search');
    wikiUrl.searchParams.set('gsrnamespace', '6');
    wikiUrl.searchParams.set('gsrsearch', cleanQuery);
    wikiUrl.searchParams.set('gsrlimit', '4');
    wikiUrl.searchParams.set('prop', 'imageinfo');
    wikiUrl.searchParams.set('iiprop', 'url|mime|size');
    wikiUrl.searchParams.set('iiurlwidth', '1280');
    wikiUrl.searchParams.set('format', 'json');
    const res = await fetch(wikiUrl.toString(), {
      signal: options.signal,
      headers: { 'User-Agent': 'NovaCutAI/1.0 (local-dev)' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              pageid?: number;
              title?: string;
              imageinfo?: Array<{
                thumburl?: string;
                url?: string;
                mime?: string;
                width?: number;
                height?: number;
              }>;
            }
          >;
        };
      };
      const pages = Object.values(data.query?.pages || {});
      for (const page of pages) {
        const info = page.imageinfo?.[0];
        if (!info?.mime?.startsWith('image/')) continue;
        const imgUrl = info.thumburl || info.url;
        if (imgUrl && validateProxyUrl(imgUrl).ok) {
          results.push({
            id: `wiki-${page.pageid || Math.random().toString(36).slice(2, 8)}`,
            provider: 'wikimedia',
            title: (page.title || cleanQuery).replace(/^File:/i, ''),
            kind: 'image',
            proxyUrl: toProxyPath(imgUrl),
            width: info.width,
            height: info.height,
            license: 'Wikimedia Commons',
          });
        }
      }
    }
  } catch {
    // Non-fatal
  }

  // 4. Openverse API (keyless light usage, filtered to allowlisted CC sources)
  try {
    const ovUrl = new URL('https://api.openverse.org/v1/images/');
    ovUrl.searchParams.set('q', cleanQuery);
    ovUrl.searchParams.set('license', 'cc0,by,by-sa');
    ovUrl.searchParams.set('source', 'wikimedia,nasa,flickr');
    ovUrl.searchParams.set('page_size', '4');
    const res = await fetch(ovUrl.toString(), {
      signal: options.signal,
      headers: { 'User-Agent': 'NovaCutAI/1.0 (local-dev)' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{
          id?: string;
          title?: string;
          url?: string;
          width?: number;
          height?: number;
          license?: string;
        }>;
      };
      for (const item of data.results || []) {
        if (!item.url) continue;
        const httpsUrl = item.url.replace(/^http:\/\//i, 'https://');
        if (validateProxyUrl(httpsUrl).ok) {
          results.push({
            id: `openverse-${item.id || Math.random().toString(36).slice(2, 8)}`,
            provider: 'openverse',
            title: item.title || cleanQuery,
            kind: 'image',
            proxyUrl: toProxyPath(httpsUrl),
            width: item.width,
            height: item.height,
            license: `Openverse (${item.license || 'CC'})`,
          });
        }
      }
    }
  } catch {
    // Non-fatal
  }

  return results;
}

export async function fetchAllowlistedMedia(
  rawUrl: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; contentType: string; buffer: Buffer }
  | { ok: false; status: number; error: string }
> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop < 3; hop++) {
    const check = validateProxyUrl(currentUrl);
    if (!check.ok) {
      return { ok: false, status: 403, error: check.reason };
    }

    const res = await fetch(check.url.toString(), {
      signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'NovaCutAI/1.0 (local-dev)' },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return { ok: false, status: 502, error: 'Redirect missing Location header' };
      }
      currentUrl = new URL(location, check.url).toString();
      continue;
    }

    if (!res.ok) {
      return { ok: false, status: res.status, error: `Upstream returned ${res.status}` };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.startsWith('video/') && !contentType.startsWith('image/')) {
      return { ok: false, status: 415, error: `Disallowed upstream content-type: ${contentType}` };
    }

    const lenHeader = Number(res.headers.get('content-length') || '0');
    if (lenHeader > MAX_PROXY_BYTES) {
      return { ok: false, status: 413, error: 'Upstream asset exceeds 50 MB cap' };
    }

    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAX_PROXY_BYTES) {
      return { ok: false, status: 413, error: 'Downloaded asset exceeds 50 MB cap' };
    }

    return { ok: true, contentType, buffer: Buffer.from(ab) };
  }

  return { ok: false, status: 508, error: 'Too many redirects' };
}
