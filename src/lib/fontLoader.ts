const loadedFonts = new Set<string>();

const BUILTIN_FONTS = new Set([
  'inter',
  'space grotesk',
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'arial',
  'helvetica',
  'georgia',
]);

export function sanitizeFontFamilyName(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9\s\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export async function ensureGoogleFontLoaded(fontFamily: string): Promise<void> {
  if (typeof document === 'undefined') return;
  const clean = sanitizeFontFamilyName(fontFamily);
  if (!clean) return;
  const lower = clean.toLowerCase();
  if (BUILTIN_FONTS.has(lower) || loadedFonts.has(lower)) return;

  loadedFonts.add(lower);

  const linkId = `novacut-gf-${lower.replace(/\s+/g, '-')}`;
  if (!document.getElementById(linkId)) {
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    const encoded = encodeURIComponent(clean).replace(/%20/g, '+');
    link.href = `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,600;0,700;1,600&display=swap`;
    document.head.appendChild(link);
  }

  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`400 24px "${clean}"`),
        document.fonts.load(`700 48px "${clean}"`),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 1800)),
    ]);
  } catch {
    // Non-fatal fallback to Space Grotesk / Inter
  }
}
