import { describe, expect, it } from 'vitest';
import {
  BusinessDnaSchema,
  StoryboardPlanSchema,
} from '../src/schemas/storyboard';
import { isPrivateOrReservedIp, validatePublicWebUrl } from '../server/urlSecurity';
import { extractBusinessDnaFromHtml } from '../server/brandExtractor';
import {
  extractStructuredTextFromHtml,
  extractTextFromPdfBuffer,
  extractYouTubeVideoId,
  parseTimedTextXml,
} from '../server/sourceExtractor';
import { sanitizeFontFamilyName } from '../src/lib/fontLoader';
import { reconcileSceneDurations } from '../src/engine/timelineBuilder';
import {
  buildNotebookOverviewPlan,
  ingestTextSource,
  retrieveTopSpans,
} from '../src/engine/notebookStudio';
import {
  applyConversationalPostEdit,
  buildBrandCampaignPlan,
  DEFAULT_BUSINESS_DNA,
  generateCampaignPostSpecs,
} from '../src/engine/pomelliCampaign';
import { resolveThemePalette } from '../src/engine/motionFx';
import { getPostDimensions } from '../src/engine/postLayoutSolver';

describe('URL SSRF Security for Brand & Source Extractors', () => {
  it('blocks private, loopback, and cloud metadata IPs', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.5.4')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
  });

  it('rejects localhost and embedded credentials in validatePublicWebUrl', async () => {
    const localRes = await validatePublicWebUrl('http://localhost:3000');
    expect(localRes.ok).toBe(false);

    const metaRes = await validatePublicWebUrl('http://169.254.169.254/latest/meta-data');
    expect(metaRes.ok).toBe(false);

    const credRes = await validatePublicWebUrl('https://user:pass@example.com');
    expect(credRes.ok).toBe(false);
  });
});

describe('Pomelli Business DNA Extraction & Campaign Engine', () => {
  it('extracts valid BusinessDna from HTML and CSS', () => {
    const sampleHtml = `
      <!doctype html>
      <html>
        <head>
          <title>Acme Cloud | Fast AI Infrastructure</title>
          <meta property="og:site_name" content="Acme Cloud" />
          <meta name="theme-color" content="#0ea5e9" />
          <meta name="description" content="Deploy global inference clusters in seconds." />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700" />
          <style>
            body { background: #070b14; color: #f8fafc; font-family: 'Inter', sans-serif; }
            .btn { background: #0ea5e9; border-color: #38bdf8; }
          </style>
        </head>
        <body>
          <h1>Scale AI inference with zero cold starts</h1>
          <h2>Sub-50ms edge routing across 35 regions</h2>
          <p>Enterprise teams trust Acme Cloud for deterministic latency and automated failover.</p>
          <button>Start Free Trial</button>
        </body>
      </html>
    `;

    const dna = extractBusinessDnaFromHtml(sampleHtml, 'acme.cloud');
    expect(BusinessDnaSchema.safeParse(dna).success).toBe(true);
    expect(dna.brandName).toBe('Acme Cloud');
    expect(dna.palette.primary).toBe('#0ea5e9');
    expect(dna.typography.headingFont).toBe('Plus Jakarta Sans');
    expect(dna.ctaText).toBe('Start Free Trial');
  });

  it('builds a brand-locked video campaign and resolves custom Business DNA palette', () => {
    const plan = buildBrandCampaignPlan({
      brandDna: DEFAULT_BUSINESS_DNA,
      goal: 'product_launch',
      aspectRatio: '9:16',
      targetDurationSec: 45,
    });
    expect(StoryboardPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.brandDna?.brandName).toBe('NovaCut Studio');

    const resolved = resolveThemePalette('auto_mood', 'hook', plan.brandDna);
    expect(resolved.accent).toBe(DEFAULT_BUSINESS_DNA.palette.accent);
    expect(resolved.bg1).toBe(DEFAULT_BUSINESS_DNA.palette.background);
  });

  it('generates multi-aspect-ratio posts and applies conversational edits', () => {
    expect(getPostDimensions('1:1')).toEqual({ width: 1080, height: 1080 });
    expect(getPostDimensions('4:5')).toEqual({ width: 1080, height: 1350 });
    expect(getPostDimensions('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(getPostDimensions('16:9')).toEqual({ width: 1920, height: 1080 });

    const specs = generateCampaignPostSpecs(DEFAULT_BUSINESS_DNA, 'social_promo', '4:5');
    expect(specs.length).toBe(4);

    const edited = applyConversationalPostEdit(
      specs[0],
      DEFAULT_BUSINESS_DNA,
      'make tone more bold promo and book a demo'
    );
    expect(edited.layoutVariant).toBe('bold_promo');
    expect(edited.ctaText).toBe('Book a Demo');
  });
});

describe('NotebookLM Source Corpus & 6-8 Min Overview Synthesis', () => {
  it('extracts structured text from HTML', () => {
    const html = `
      <html>
        <head><title>Research Notes</title></head>
        <body>
          <nav>Home | About</nav>
          <article>
            <h1>Hybrid Context Routing</h1>
            <p>Full-context injection preserves cross-document reasoning without chunk fragmentation.</p>
            <p>Span-level provenance maps every generated claim back to an exact paragraph index.</p>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;
    const parsed = extractStructuredTextFromHtml(html, 'fallback');
    expect(parsed.title).toBe('Research Notes');
    expect(parsed.text).toContain('Full-context injection');
    expect(parsed.text).not.toContain('Copyright 2026');
  });

  it('ingests sources and generates a 6-minute dual-host storyboard with citations and dynamic modes', () => {
    const src1 = ingestTextSource({
      title: 'Epistemic Grounding Paper',
      kind: 'text',
      sourceIndex: 0,
      text: [
        'Static Snapshot Isolation\nWhen a document is attached, the system freezes an immutable snapshot so citation offsets never drift.',
        'Span Provenance\nEvery paragraph receives a deterministic span identifier like S1:2 so the UI can verify claims in one click.',
        'Dual-Host Prosody\nTwo hosts alternate between synthesis and clarifying questions to sustain engagement across long-form overviews.',
      ].join('\n\n'),
    });

    expect(src1.id).toBe('S1');
    expect(src1.spans.length).toBeGreaterThanOrEqual(3);

    const retrieved = retrieveTopSpans([src1], 'snapshot citation', 10);
    expect(retrieved.length).toBe(src1.spans.length);

    const plan = buildNotebookOverviewPlan({
      sources: [src1],
      overviewStyle: 'dual_host',
      targetDurationSec: 360, // 6 minutes
      aspectRatio: '16:9',
    });

    expect(StoryboardPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.scenes.length).toBe(45); // ~8s per scene
    expect(plan.scenes[0].speakerLabel).toContain('Host A');
    expect(plan.scenes[1].speakerLabel).toContain('Host B');
    expect(plan.scenes[0].citations?.[0]?.spanId).toBe('S1:1');

    // Ensure unified editorial visual modes rotate smoothly without jarring mode-hopping
    const uniqueModes = new Set(plan.scenes.map((s) => s.visualMode));
    expect(uniqueModes.size).toBeGreaterThanOrEqual(4);
    expect(uniqueModes.has('dj_visualizer')).toBe(false);
  });

  it('extracts YouTube video IDs, timedtext transcripts, PDF text, and sanitizes font names', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://example.com/article')).toBeNull();

    const xml = `<transcript><text start="12.5" dur="4.0">Welcome to the deep dive on grounded synthesis and provenance tracking across multiple documents.</text></transcript>`;
    const parsed = parseTimedTextXml(xml);
    expect(parsed).toContain('[00:12]');
    expect(parsed).toContain('grounded synthesis');

    const fakePdf = Buffer.from(
      '%PDF-1.4\nstream\nBT (Hello grounded PDF world.) Tj ET\nendstream\n%%EOF',
      'latin1'
    );
    expect(extractTextFromPdfBuffer(fakePdf)).toContain('Hello grounded PDF world.');

    expect(sanitizeFontFamilyName('Plus Jakarta Sans; } body {')).toBe('Plus Jakarta Sans body');

    const dualRanges = reconcileSceneDurations(
      [
        {
          id: 'd1',
          index: 0,
          minDurationSec: 2,
          narration: 'Hi',
          visualMode: 'kinetic_type',
          visualQuery: 'hi',
          visualElements: ['Hi'],
          transitionIn: 'fade',
          moodPhase: 'hook',
          speakerLabel: 'Host A',
        },
      ],
      [3.0],
      0.45
    );
    expect(dualRanges[0].actualDurationSec).toBe(3.18);
  });
});
