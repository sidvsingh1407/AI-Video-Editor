import {
  BusinessDnaSchema,
  sanitizeControlChars,
  type BusinessDna,
} from '../src/schemas/storyboard';
import { fetchPublicTextSafely } from './urlSecurity';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

function normalizeHex(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(clean)) return clean;
  if (/^#[0-9a-f]{3}$/.test(clean)) {
    const [, r, g, b] = clean;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

function hexLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function isNeutralGray(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  return spread < 18;
}

function extractMetaContent(html: string, nameOrProp: string): string {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx1 = new RegExp(
    `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const rx2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`,
    'i'
  );
  const m = html.match(rx1) || html.match(rx2);
  return m?.[1] ? decodeHtmlEntities(m[1]) : '';
}

function extractTagTexts(html: string, tag: string, limit = 8): string[] {
  const rx = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = rx.exec(html)) !== null && out.length < limit) {
    const text = stripTags(m[1]);
    if (text.length >= 4 && text.length <= 160 && !out.includes(text)) {
      out.push(text);
    }
  }
  return out;
}

function extractFonts(html: string): { headingFont: string; bodyFont: string } {
  const fonts: string[] = [];

  // Google Fonts links
  const gfMatches = html.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'>]*family=([^&"'>]+)/gi);
  for (const m of gfMatches) {
    const family = decodeURIComponent(m[1]).split(':')[0].replace(/\+/g, ' ').trim();
    if (family && !fonts.includes(family)) fonts.push(family);
  }

  // CSS font-family declarations
  const cssMatches = html.matchAll(/font-family\s*:\s*([^;}{]+)/gi);
  for (const m of cssMatches) {
    const first = m[1]
      .split(',')[0]
      .replace(/["']/g, '')
      .trim();
    if (
      first &&
      first.length > 2 &&
      first.length < 40 &&
      !/^(inherit|initial|sans-serif|serif|monospace|system-ui|-apple-system)$/i.test(first) &&
      !fonts.includes(first)
    ) {
      fonts.push(first);
    }
  }

  return {
    headingFont: (fonts[0] || 'Space Grotesk').slice(0, 80),
    bodyFont: (fonts[1] || fonts[0] || 'Inter').slice(0, 80),
  };
}

function extractColors(html: string): BusinessDna['palette'] {
  const themeColor = normalizeHex(extractMetaContent(html, 'theme-color'));
  const freq = new Map<string, number>();

  const hexMatches = html.matchAll(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g);
  for (const m of hexMatches) {
    const hex = normalizeHex(m[0]);
    if (!hex) continue;
    freq.set(hex, (freq.get(hex) || 0) + 1);
  }

  const sorted = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);

  const chromatic = sorted.filter((h) => !isNeutralGray(h));
  const darks = sorted.filter((h) => hexLuminance(h) < 0.22);
  const lights = sorted.filter((h) => hexLuminance(h) > 0.8);

  const primary = themeColor || chromatic[0] || '#2563eb';
  const accent = chromatic.find((h) => h !== primary) || primary;
  const secondary = chromatic.find((h) => h !== primary && h !== accent) || '#0f172a';
  const background = darks[0] || '#090e1a';
  const surface = darks[1] || '#111a2e';
  const text = lights[0] || '#f8fafc';

  return {
    primary,
    secondary,
    background,
    surface,
    accent,
    text,
  };
}

function inferToneTags(corpusText: string): string[] {
  const lower = corpusText.toLowerCase();
  const tags: string[] = [];
  if (/(ai|cloud|api|platform|developer|infrastructure|scale|fast)/.test(lower)) tags.push('Technical');
  if (/(luxury|crafted|studio|minimal|editorial|design|curated)/.test(lower)) tags.push('Editorial');
  if (/(save|boost|grow|revenue|roi|teams|enterprise|trusted)/.test(lower)) tags.push('Confident');
  if (/(community|together|human|story|warm|care|welcome)/.test(lower)) tags.push('Warm');
  if (/(bold|disrupt|next-gen|instant|power|zero)/.test(lower)) tags.push('Bold');
  if (tags.length === 0) tags.push('Modern', 'Clear', 'Authentic');
  return tags.slice(0, 4);
}

function inferAesthetic(palette: BusinessDna['palette'], toneTags: string[]): BusinessDna['aestheticStyle'] {
  if (toneTags.includes('Editorial')) return 'minimal_editorial';
  if (toneTags.includes('Warm')) return 'warm_lifestyle';
  if (hexLuminance(palette.background) > 0.7) return 'playful_modern';
  if (toneTags.includes('Technical')) return 'bold_tech';
  return 'high_contrast_studio';
}

function sanitizeSafe(input: string, fallback: string, maxLen: number): string {
  const cleaned = sanitizeControlChars(
    input.replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ')
  ).slice(0, maxLen);
  return cleaned.length >= 1 ? cleaned : fallback;
}

export function extractBusinessDnaFromHtml(html: string, domainLabel: string): BusinessDna {
  const ogSite = extractMetaContent(html, 'og:site_name');
  const titleTag = extractTagTexts(html, 'title', 1)[0] || '';
  const rawName = ogSite || titleTag.split(/[|\-–—:]/)[0] || domainLabel.split('.')[0] || 'Brand';
  const brandName = sanitizeSafe(rawName, 'Brand Studio', 80);

  const ogDesc = extractMetaContent(html, 'og:description');
  const metaDesc = extractMetaContent(html, 'description');
  const h1 = extractTagTexts(html, 'h1', 1)[0] || '';
  const h2s = extractTagTexts(html, 'h2', 4);
  const paragraphs = extractTagTexts(html, 'p', 6).filter((p) => p.length > 24);
  const buttons = extractTagTexts(html, 'button', 4);

  const tagline = sanitizeSafe(
    h1 || ogDesc || metaDesc || `${brandName} — Modern digital experience`,
    `${brandName} — Built for modern teams`,
    160
  );

  const palette = extractColors(html);
  const typography = extractFonts(html);
  const fullText = [titleTag, ogDesc, metaDesc, h1, ...h2s, ...paragraphs].join(' ');
  const toneTags = inferToneTags(fullText);
  const aestheticStyle = inferAesthetic(palette, toneTags);

  const rawProps = [...h2s, ...paragraphs]
    .map((p) => sanitizeSafe(p, '', 140))
    .filter((p) => p.length >= 12);
  const valueProps =
    rawProps.length > 0
      ? rawProps.slice(0, 4)
      : [
          sanitizeSafe(ogDesc || metaDesc || `${brandName} delivers measurable quality.`, 'Consistent brand quality', 140),
          'Built for clarity, speed, and visual consistency',
        ];

  const ctaCandidate = buttons.find((b) => b.length >= 3 && b.length <= 32) || 'Get Started';

  const candidate: BusinessDna = {
    brandName,
    domain: sanitizeSafe(domainLabel, 'brand.example', 120),
    tagline,
    industry: toneTags.includes('Technical') ? 'Technology & SaaS' : 'Consumer & Brand',
    palette,
    typography,
    toneTags,
    valueProps,
    ctaText: sanitizeSafe(ctaCandidate, 'Learn More', 50),
    aestheticStyle,
  };

  return BusinessDnaSchema.parse(candidate);
}

export async function extractBusinessDnaFromUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<{ ok: true; brandDna: BusinessDna } | { ok: false; status: number; error: string }> {
  const fetched = await fetchPublicTextSafely(rawUrl, { signal, maxBytes: 1_500_000, timeoutMs: 10_000 });
  if (!fetched.ok) {
    return fetched;
  }
  const brandDna = extractBusinessDnaFromHtml(fetched.html, fetched.finalUrl.hostname);
  return { ok: true, brandDna };
}
