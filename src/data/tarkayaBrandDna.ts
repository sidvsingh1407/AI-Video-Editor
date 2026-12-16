import type { BusinessDna, StoryboardPlan } from '../schemas/storyboard';

export interface TarkayaBrandConfig {
  dna: BusinessDna;
  pronunciation: string;
  sourceUrl: string;
  extractedAt: string;
  logoSvg: string;
  tokens: {
    bgPrimary: string;
    bgSecondary: string;
    bgSurface: string;
    bgDark: string;
    bgDarker: string;
    textPrimary: string;
    textSecondary: string;
    accentSignal: string;
    accentGreen: string;
    borderLight: string;
    borderStrong: string;
  };
  attribution: string[];
}

export const OFFICIAL_TARKAYA_SVG = `<svg viewBox="0 0 32 32" width="20" height="20" aria-hidden="true"><path d="M4 4 H24 V28 H4" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="square"></path><path d="M8 11 H20 M14 11 V23" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="square"></path><rect x="21" y="13" width="5" height="5" fill="#C84B31"></rect></svg>`;

export const DEFAULT_TARKAYA_BRAND_CONFIG: TarkayaBrandConfig = {
  pronunciation: 'Ta-rk-ya',
  sourceUrl: 'https://www.tarkaya.com/',
  extractedAt: '2026-12-13T20:08:00Z',
  logoSvg: OFFICIAL_TARKAYA_SVG,
  tokens: {
    bgPrimary: '#F7F5F0',
    bgSecondary: '#EFECE4',
    bgSurface: '#FFFFFF',
    bgDark: '#0F172A',
    bgDarker: '#0B1220',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    accentSignal: '#C84B31',
    accentGreen: '#1B4332',
    borderLight: '#D6D1C7',
    borderStrong: '#0F172A',
  },
  dna: {
    brandName: 'Tarkaya',
    domain: 'tarkaya.com',
    tagline: 'The All-in-One Workspace to Build and Govern AI',
    industry: 'AI Governance & Compliance',
    palette: {
      primary: '#0F172A',
      secondary: '#1B4332',
      background: '#F7F5F0',
      surface: '#FFFFFF',
      accent: '#C84B31',
      text: '#0F172A',
    },
    typography: {
      headingFont: 'IBM Plex Sans',
      bodyFont: 'IBM Plex Sans',
    },
    toneTags: ['authoritative', 'deterministic', 'editorial', 'accountable'],
    valueProps: [
      'Five deterministic stages from intake to release gate',
      'Global AI rules mapped to automatic review holds',
      'Audit-ready compliance documents built from live AI systems',
    ],
    ctaText: 'Free EU AI Act Check — tarkaya.com',
    aestheticStyle: 'minimal_editorial',
  },
  attribution: [
    'Official SVG mark & CSS tokens extracted from https://www.tarkaya.com/',
    'Font families: IBM Plex Sans & IBM Plex Mono (https://www.tarkaya.com/fonts/fonts.css)',
  ],
};

export const TARKAYA_BRAND_STORAGE_KEY = 'tarkaya_studio_brand_dna_v1';

export function loadCachedTarkayaBrand(): TarkayaBrandConfig {
  try {
    const raw = localStorage.getItem(TARKAYA_BRAND_STORAGE_KEY);
    if (!raw) return DEFAULT_TARKAYA_BRAND_CONFIG;
    const parsed = JSON.parse(raw) as TarkayaBrandConfig;
    if (!parsed?.dna?.brandName || !parsed?.tokens?.accentSignal) {
      return DEFAULT_TARKAYA_BRAND_CONFIG;
    }
    return parsed;
  } catch {
    return DEFAULT_TARKAYA_BRAND_CONFIG;
  }
}

export function saveCachedTarkayaBrand(config: TarkayaBrandConfig): void {
  try {
    localStorage.setItem(TARKAYA_BRAND_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export const TARKAYA_OFFICIAL_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  plan: StoryboardPlan;
}> = [
  {
    id: 'tarkaya-60s-demo',
    label: '60s Product Demo',
    description: '8-scene 16:9 showcase covering intake, Annex III risk, 30 guardrails, and SHA-256 export.',
    plan: {
      version: '1.0',
      title: '60 Seconds Inside Tarkaya',
      aspectRatio: '16:9',
      targetDurationSec: 60,
      brandDna: DEFAULT_TARKAYA_BRAND_CONFIG.dna,
      audioArc: [
        { phase: 'hook', baseLoop: 'BL-02', eventTrigger: 'ET-01' },
        { phase: 'spike', baseLoop: 'BL-04', emotionalOverlay: 'EO-02', eventTrigger: 'ET-04' },
        { phase: 'drop', baseLoop: 'BL-05', emotionalOverlay: 'EO-04', eventTrigger: 'ET-06' },
      ],
      assumptions: ['Extracted from Tarkaya official messaging & 60s Product Demo script'],
      scenes: [
        {
          id: 'tarkaya-demo-1',
          index: 0,
          minDurationSec: 5,
          narration: "Eight seconds. That's how fast compliance dies when AI ships without governance.",
          visualMode: 'kinetic_type',
          visualQuery: 'minimalist architectural tech typography',
          visualElements: ['8 SECONDS', "THAT'S HOW FAST COMPLIANCE DIES"],
          overlayText: '8 SECONDS',
          transitionIn: 'cut',
          moodPhase: 'hook',
          cameraMotion: 'shake_impact',
          ambientFx: 'starfield_particles',
          colorTheme: 'crimson_alert',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-2',
          index: 1,
          minDurationSec: 6,
          narration: 'Five AI systems already inventoried and tracked inside one workspace.',
          visualMode: 'product_ui',
          visualQuery: 'enterprise software dashboard',
          visualElements: ['AI System Inventory', '5 Active Systems', 'Cost & Owner'],
          overlayText: '5 AI Systems Inventoried',
          transitionIn: 'fade',
          moodPhase: 'build',
          cameraMotion: 'ken_burns_in',
          ambientFx: 'none',
          colorTheme: 'midnight_tech',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-3',
          index: 2,
          minDurationSec: 8,
          narration: 'Click any system and Tarkaya classifies risk automatically: High Risk, Annex Three, Category Four.',
          visualMode: 'product_ui',
          visualQuery: 'risk classification badge',
          visualElements: ['HIGH RISK', 'EU AI Act Annex III', 'Automatic Review Hold'],
          overlayText: 'HIGH RISK — Annex III',
          transitionIn: 'cut',
          moodPhase: 'spike',
          cameraMotion: 'static',
          ambientFx: 'none',
          colorTheme: 'crimson_alert',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-4',
          index: 3,
          minDurationSec: 8,
          narration: 'Forty-seven obligations mapped automatically, article by article, across every jurisdiction.',
          visualMode: 'data_chart',
          visualQuery: 'compliance metrics bar chart',
          visualElements: ['47 Obligations', '276 Mappings', '62 Daily Sources'],
          overlayText: '47 Obligations Mapped',
          transitionIn: 'slide',
          moodPhase: 'spike',
          cameraMotion: 'ken_burns_out',
          ambientFx: 'starfield_particles',
          colorTheme: 'midnight_tech',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-5',
          index: 4,
          minDurationSec: 7,
          narration: 'One click generates all twenty audit-ready compliance artifacts.',
          visualMode: 'product_ui',
          visualQuery: 'document generation cascade',
          visualElements: ['Generate Artifacts', 'GDPR Art. 35 DPIA', '20 Documents Ready'],
          overlayText: '20 Artifacts Generated',
          transitionIn: 'wipe',
          moodPhase: 'drop',
          cameraMotion: 'ken_burns_in',
          ambientFx: 'none',
          colorTheme: 'emerald_growth',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-6',
          index: 5,
          minDurationSec: 8,
          narration: 'Every audit packet is hashed with SHA-256 and exported as defensible proof.',
          visualMode: 'code_terminal',
          visualQuery: 'terminal audit hash log',
          visualElements: ['$ tarkaya export audit-packet', 'SHA-256 verified', 'audit-packet.pdf'],
          overlayText: 'SHA-256 Audit Trail',
          transitionIn: 'cut',
          moodPhase: 'drop',
          cameraMotion: 'static',
          ambientFx: 'none',
          colorTheme: 'cyber_neon',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-7',
          index: 6,
          minDurationSec: 8,
          narration: 'Fifteen clients in three weeks becomes forty clients in three days.',
          visualMode: 'split_diagram',
          visualQuery: 'before after workflow comparison',
          visualElements: ['3 Weeks Manual', '3 Days Tarkaya', '4x Consultant Capacity'],
          overlayText: '3 Weeks → 3 Days',
          transitionIn: 'fade',
          moodPhase: 'neutral',
          cameraMotion: 'static',
          ambientFx: 'none',
          colorTheme: 'emerald_growth',
          voiceId: 'am_adam',
        },
        {
          id: 'tarkaya-demo-8',
          index: 7,
          minDurationSec: 10,
          narration: 'Tarkaya. The all-in-one workspace to build and govern AI. Start free at tarkaya.com.',
          visualMode: 'kinetic_type',
          visualQuery: 'tarkaya brand logo reveal',
          visualElements: ['TARKAYA', 'Build and Govern AI', 'tarkaya.com'],
          overlayText: 'Start free at tarkaya.com',
          transitionIn: 'glitch',
          moodPhase: 'drop',
          cameraMotion: 'steadicam_float',
          ambientFx: 'aurora_glow',
          colorTheme: 'auto_mood',
          voiceId: 'am_adam',
        },
      ],
    },
  },
  {
    id: 'tarkaya-30s-short',
    label: '30s Vertical Short (9:16)',
    description: 'High-contrast 9:16 Reels/Shorts cut with cel-shaded motion and Reel-safe captions.',
    plan: {
      version: '1.0',
      title: 'Tarkaya 9:16 Short Cut',
      aspectRatio: '9:16',
      targetDurationSec: 30,
      brandDna: DEFAULT_TARKAYA_BRAND_CONFIG.dna,
      audioArc: [
        { phase: 'hook', baseLoop: 'BL-02', eventTrigger: 'ET-01' },
        { phase: 'drop', baseLoop: 'BL-05', eventTrigger: 'ET-06' },
      ],
      assumptions: ['9:16 vertical short cut'],
      scenes: [
        {
          id: 'tarkaya-short-1',
          index: 0,
          minDurationSec: 4,
          narration: "Your AI isn't compliant yet.",
          visualMode: 'kinetic_type',
          visualQuery: 'bold warning typography',
          visualElements: ["YOUR AI ISN'T", 'COMPLIANT'],
          overlayText: "Your AI isn't compliant.",
          transitionIn: 'cut',
          moodPhase: 'hook',
          cameraMotion: 'shake_impact',
          ambientFx: 'none',
          colorTheme: 'crimson_alert',
          voiceId: 'af_nova',
        },
        {
          id: 'tarkaya-short-2',
          index: 1,
          minDurationSec: 8,
          narration: 'Track every AI tool, cost, and compliance check in one deterministic workspace.',
          visualMode: 'product_ui',
          visualQuery: 'ai governance dashboard',
          visualElements: ['Inventory', 'Release Gate', 'DPIA Ready'],
          overlayText: 'One AI Workspace',
          transitionIn: 'slide',
          moodPhase: 'build',
          cameraMotion: 'static',
          ambientFx: 'none',
          colorTheme: 'auto_mood',
          voiceId: 'af_nova',
        },
        {
          id: 'tarkaya-short-3',
          index: 2,
          minDurationSec: 9,
          narration: 'Six hundred eighty-five obligations mapped directly to twenty audit-ready artifacts.',
          visualMode: 'anime_motion',
          visualQuery: 'cel shaded data flow',
          visualElements: ['685 Obligations', '20 Artifacts', 'SHA-256'],
          overlayText: '685 → 20 Artifacts',
          transitionIn: 'zoom',
          moodPhase: 'spike',
          cameraMotion: 'ken_burns_in',
          ambientFx: 'none',
          colorTheme: 'emerald_growth',
          voiceId: 'af_nova',
        },
        {
          id: 'tarkaya-short-4',
          index: 3,
          minDurationSec: 9,
          narration: 'Tarkaya. Built for builders, regulated teams, and consultants. Start free at tarkaya.com.',
          visualMode: 'kinetic_type',
          visualQuery: 'tarkaya cta',
          visualElements: ['TARKAYA', 'tarkaya.com'],
          overlayText: 'tarkaya.com',
          transitionIn: 'glitch',
          moodPhase: 'drop',
          cameraMotion: 'steadicam_float',
          ambientFx: 'aurora_glow',
          colorTheme: 'auto_mood',
          voiceId: 'af_nova',
        },
      ],
    },
  },
];
