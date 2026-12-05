import {
  sanitizeControlChars,
  StoryboardPlanSchema,
  type AspectRatio,
  type BusinessDna,
  type KokoroVoiceId,
  type ScenePlan,
  type StoryboardPlan,
} from '../schemas/storyboard';
import type { BrandPostSpec, PostAspectRatio } from '../types';

export type CampaignGoal =
  | 'product_launch'
  | 'feature_highlight'
  | 'brand_story'
  | 'social_promo';

export const CAMPAIGN_GOAL_LABELS: Record<CampaignGoal, string> = {
  product_launch: 'Product Launch Reel / Video',
  feature_highlight: 'Value Prop & Feature Breakdown',
  brand_story: 'Founder / Brand Manifesto',
  social_promo: 'High-Impact Offer & CTA Promo',
};

export const DEFAULT_BUSINESS_DNA: BusinessDna = {
  brandName: 'NovaCut Studio',
  domain: 'novacut.studio',
  tagline: 'Turn ideas and brand DNA into studio-grade video in seconds.',
  industry: 'Creative AI & Media',
  palette: {
    primary: '#2563eb',
    secondary: '#0f172a',
    background: '#090e1a',
    surface: '#111a2e',
    accent: '#38bdf8',
    text: '#f8fafc',
  },
  typography: {
    headingFont: 'Space Grotesk',
    bodyFont: 'Inter',
  },
  toneTags: ['Confident', 'Modern', 'Technical'],
  valueProps: [
    'Zero-lag browser synthesis locked to your exact brand colors',
    'Multi-aspect-ratio posts and 60fps WebCodecs video export',
    'Consistent typography, voiceover, and visual identity',
  ],
  ctaText: 'Start Creating',
  aestheticStyle: 'bold_tech',
};

export function buildBrandCampaignPlan(options: {
  brandDna: BusinessDna;
  goal: CampaignGoal;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  voiceId?: KokoroVoiceId;
  customBrief?: string;
}): StoryboardPlan {
  const { brandDna, goal, aspectRatio } = options;
  const clampedTarget = Math.max(15, Math.min(600, options.targetDurationSec));
  const voice = options.voiceId || 'af_nova';
  const cleanBrief = sanitizeControlChars((options.customBrief || '').replace(/https?:\/\/\S+/gi, ''));

  const props = brandDna.valueProps.length > 0 ? brandDna.valueProps : [brandDna.tagline];
  const cta = brandDna.ctaText || 'Learn More';

  const rawScenes: Array<Omit<ScenePlan, 'id' | 'index' | 'minDurationSec'>> = [
    {
      narration: cleanBrief
        ? `${brandDna.brandName}: ${cleanBrief}`
        : `Meet ${brandDna.brandName}. ${brandDna.tagline}`,
      visualMode: 'kinetic_type',
      visualQuery: `${brandDna.industry || 'modern brand'} studio minimal`,
      visualElements: [brandDna.brandName, ...brandDna.toneTags.slice(0, 2)],
      overlayText: brandDna.tagline.slice(0, 110),
      transitionIn: 'fade',
      moodPhase: 'hook',
      cameraMotion: 'ken_burns_in',
      ambientFx: 'aurora_glow',
      colorTheme: 'auto_mood',
      voiceId: voice,
      baseLoop: 'BL-04',
    },
    ...props.slice(0, 4).map((prop, idx) => ({
      narration:
        goal === 'social_promo'
          ? `Why teams choose ${brandDna.brandName}: ${prop}`
          : prop,
      visualMode: (idx % 3 === 0 ? 'product_ui' : idx % 3 === 1 ? 'split_diagram' : 'data_chart') as ScenePlan['visualMode'],
      visualQuery: `${brandDna.brandName} ${brandDna.industry || 'product'}`,
      visualElements: [
        `Pillar ${idx + 1}`,
        prop.slice(0, 72),
        brandDna.toneTags[idx % brandDna.toneTags.length] || 'On-Brand',
      ],
      overlayText: prop.slice(0, 110),
      transitionIn: (idx % 2 === 0 ? 'slide' : 'zoom') as ScenePlan['transitionIn'],
      moodPhase: (idx === props.length - 1 ? 'spike' : 'build') as ScenePlan['moodPhase'],
      cameraMotion: 'steadicam_float' as ScenePlan['cameraMotion'],
      ambientFx: 'grid_drift' as ScenePlan['ambientFx'],
      colorTheme: 'auto_mood' as ScenePlan['colorTheme'],
      voiceId: voice,
      baseLoop: 'BL-04' as ScenePlan['baseLoop'],
    })),
    {
      narration: `${brandDna.brandName}. ${brandDna.toneTags.join(', ')}. ${cta} today.`,
      visualMode: 'quote_card',
      visualQuery: `${brandDna.brandName} brand logo minimal`,
      visualElements: [brandDna.brandName, cta, brandDna.domain || 'Official Brand'],
      overlayText: `${cta} · ${brandDna.brandName}`.slice(0, 110),
      transitionIn: 'zoom',
      moodPhase: 'reflect',
      cameraMotion: 'ken_burns_out',
      ambientFx: 'starfield_particles',
      colorTheme: 'auto_mood',
      voiceId: voice,
      baseLoop: 'BL-04',
    },
  ];

  // Expand scenes if user requested a longer campaign video (e.g., 60s-300s)
  const desiredCount = Math.max(rawScenes.length, Math.min(45, Math.round(clampedTarget / 7)));
  const scenes: ScenePlan[] = [];
  const perSceneDur = Number(Math.max(3.5, Math.min(20, clampedTarget / desiredCount)).toFixed(1));

  for (let i = 0; i < desiredCount; i++) {
    const template = rawScenes[i % rawScenes.length];
    scenes.push({
      ...template,
      id: `pomelli-${i + 1}`,
      index: i,
      minDurationSec: perSceneDur,
    });
  }

  return StoryboardPlanSchema.parse({
    version: '1.0',
    title: `${brandDna.brandName} — ${CAMPAIGN_GOAL_LABELS[goal]}`.slice(0, 120),
    aspectRatio,
    targetDurationSec: clampedTarget,
    scenes,
    audioArc: [
      { phase: 'hook', baseLoop: 'BL-04', eventTrigger: 'ET-01' },
      { phase: 'build', baseLoop: 'BL-04' },
      { phase: 'spike', baseLoop: 'BL-04', eventTrigger: 'ET-03' },
      { phase: 'reflect', baseLoop: 'BL-02', emotionalOverlay: 'EO-02' },
    ],
    assumptions: [
      `Pomelli Business DNA locked for ${brandDna.brandName} (${brandDna.toneTags.join(', ')}).`,
      `Brand palette ${brandDna.palette.primary} / ${brandDna.palette.accent} applied across scenes.`,
    ],
    brandDna,
  });
}

export function generateCampaignPostSpecs(
  dna: BusinessDna,
  goal: CampaignGoal,
  aspectRatio: PostAspectRatio,
  productImageUrl?: string
): BrandPostSpec[] {
  const prop1 = dna.valueProps[0] || dna.tagline;
  const prop2 = dna.valueProps[1] || `Built with ${dna.toneTags.join(' & ')} precision.`;
  const cta = dna.ctaText || 'Explore Now';

  return [
    {
      id: 'post-studio-hero',
      headline: dna.tagline.slice(0, 72),
      subhead: prop1.slice(0, 110),
      ctaText: cta,
      badgeText: dna.toneTags[0] || dna.brandName,
      aspectRatio,
      layoutVariant: 'studio_hero',
      productImageUrl,
    },
    {
      id: 'post-editorial-card',
      headline: `${dna.brandName}: ${goal === 'product_launch' ? 'Now Live' : 'Why Teams Switch'}`,
      subhead: prop2.slice(0, 110),
      ctaText: cta,
      badgeText: dna.industry || 'Brand Spotlight',
      aspectRatio,
      layoutVariant: 'editorial_card',
      productImageUrl,
    },
    {
      id: 'post-bold-promo',
      headline: prop1.slice(0, 64),
      subhead: `${dna.brandName} · ${dna.toneTags.slice(0, 3).join(' · ')}`,
      ctaText: cta,
      badgeText: 'CAMPAIGN',
      aspectRatio,
      layoutVariant: 'bold_promo',
      productImageUrl,
    },
    {
      id: 'post-stat-spotlight',
      headline: 'Built for Measurable Impact',
      subhead: prop2.slice(0, 110),
      ctaText: cta,
      badgeText: dna.domain || dna.brandName,
      aspectRatio,
      layoutVariant: 'stat_spotlight',
      metricValue: '3.4x',
      metricLabel: 'Faster Brand Output',
      productImageUrl,
    },
  ];
}

export function applyConversationalPostEdit(
  spec: BrandPostSpec,
  dna: BusinessDna,
  instruction: string
): BrandPostSpec {
  const lower = instruction.toLowerCase();
  const next = { ...spec };

  if (/(premium|luxury|minimal|editorial)/.test(lower)) {
    next.layoutVariant = 'editorial_card';
    next.badgeText = 'SIGNATURE EDITION';
  } else if (/(bold|promo|urgent|offer|sale)/.test(lower)) {
    next.layoutVariant = 'bold_promo';
    next.ctaText = 'Claim Access';
  } else if (/(stat|metric|data|proof|roi)/.test(lower)) {
    next.layoutVariant = 'stat_spotlight';
    next.metricValue = next.metricValue || '98%';
    next.metricLabel = next.metricLabel || 'Brand Consistency';
  } else if (/(studio|product|hero|light)/.test(lower)) {
    next.layoutVariant = 'studio_hero';
  }

  if (/(short|punchy|concise)/.test(lower)) {
    next.headline = next.headline.split(/[.!?]/)[0].slice(0, 44);
  }
  if (/(cta|demo|trial|buy)/.test(lower)) {
    next.ctaText = lower.includes('demo')
      ? 'Book a Demo'
      : lower.includes('trial')
        ? 'Start Free Trial'
        : dna.ctaText || 'Get Started';
  }

  return next;
}
