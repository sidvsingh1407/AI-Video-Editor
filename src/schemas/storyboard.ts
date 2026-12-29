import { z } from 'zod';
import {
  AnimationCadenceSchema,
  ShotTypeSchema,
} from './animePipeline';

export const BASE_LOOP_IDS = ['BL-01', 'BL-02', 'BL-03', 'BL-04', 'BL-05', 'BL-06'] as const;
export const EVENT_TRIGGER_IDS = ['ET-01', 'ET-02', 'ET-03', 'ET-04', 'ET-05', 'ET-06', 'ET-07', 'ET-08'] as const;
export const EMOTIONAL_OVERLAY_IDS = ['EO-01', 'EO-02', 'EO-03', 'EO-04', 'EO-05', 'EO-06'] as const;

export const KOKORO_VOICES = [
  'af_heart',
  'af_bella',
  'af_nicole',
  'af_nova',
  'af_sarah',
  'af_sky',
  'am_adam',
  'am_michael',
  'am_fenrir',
  'am_onyx',
  'bf_emma',
  'bf_alice',
  'bm_george',
  'bm_daniel',
] as const;

export type BaseLoopId = (typeof BASE_LOOP_IDS)[number];
export type EventTriggerId = (typeof EVENT_TRIGGER_IDS)[number];
export type EmotionalOverlayId = (typeof EMOTIONAL_OVERLAY_IDS)[number];
export type KokoroVoiceId = (typeof KOKORO_VOICES)[number];

export const KOKORO_VOICE_LABELS: Record<KokoroVoiceId, string> = {
  af_heart: 'Heart (US Female)',
  af_bella: 'Bella (US Female)',
  af_nicole: 'Nicole (US Female)',
  af_nova: 'Nova (US Female)',
  af_sarah: 'Sarah (US Female)',
  af_sky: 'Sky (US Female)',
  am_adam: 'Adam (US Male)',
  am_michael: 'Michael (US Male)',
  am_fenrir: 'Fenrir (US Male)',
  am_onyx: 'Onyx (US Male)',
  bf_emma: 'Emma (UK Female)',
  bf_alice: 'Alice (UK Female)',
  bm_george: 'George (UK Male)',
  bm_daniel: 'Daniel (UK Male)',
};

export const VisualModeSchema = z.enum([
  'product_ui',
  'rough_sketch',
  'stick_character',
  'anime_vrm',
  'anime_motion',
  'lottie_animation',
  'rive_animation',
  'animated_video',
  'dj_visualizer',
  'kinetic_type',
  'data_chart',
  'code_terminal',
  'quote_card',
  'stock_broll',
  'split_diagram',
]);
export type VisualMode = z.infer<typeof VisualModeSchema>;

export const VISUAL_MODE_LABELS: Record<VisualMode, string> = {
  product_ui: 'Product UI / SaaS Showcase',
  rough_sketch: 'Whiteboard Diagram (Rough.js)',
  stick_character: 'Stick-Human Presenter',
  anime_vrm: '3D Anime Avatar (Three-VRM)',
  anime_motion: 'Anime.js 2D Cel-Shaded FX',
  lottie_animation: 'Lottie Vector Animation',
  rive_animation: 'Rive Interactive Rig (.riv)',
  animated_video: 'Animated Video / Uploaded Clip',
  dj_visualizer: 'DJ Turntable & Beat Visualizer',
  kinetic_type: 'Kinetic Typography',
  data_chart: 'Animated Data Chart / KPI',
  code_terminal: 'Code / Terminal Reveal',
  quote_card: 'Spotlight Quote / Reveal',
  stock_broll: 'Stock B-Roll (NASA/Wiki/Openverse)',
  split_diagram: 'Split Diagram + Stock',
};

export const CameraMotionSchema = z.enum([
  'static',
  'ken_burns_in',
  'ken_burns_out',
  'steadicam_float',
  'shake_impact',
]);
export type CameraMotion = z.infer<typeof CameraMotionSchema>;

export const CAMERA_MOTION_LABELS: Record<CameraMotion, string> = {
  static: 'Static Locked',
  ken_burns_in: 'Ken Burns Push-In',
  ken_burns_out: 'Ken Burns Pull-Out',
  steadicam_float: 'Steadicam Float',
  shake_impact: 'Impact Shake',
};

export const AmbientFxSchema = z.enum([
  'none',
  'grid_drift',
  'starfield_particles',
  'aurora_glow',
  'waveform_bars',
  'film_grain',
]);
export type AmbientFx = z.infer<typeof AmbientFxSchema>;

export const AMBIENT_FX_LABELS: Record<AmbientFx, string> = {
  grid_drift: 'Drifting Blueprint Grid',
  starfield_particles: 'Floating Particles',
  aurora_glow: 'Aurora Glow',
  waveform_bars: 'Audio-Reactive Waveform',
  film_grain: 'Documentary Grain & Vignette',
  none: 'Clean (No Overlay FX)',
};

export const ColorThemeSchema = z.enum([
  'auto_mood',
  'midnight_tech',
  'ivory_whiteboard',
  'crimson_alert',
  'emerald_growth',
  'cyber_neon',
  'warm_editorial',
]);
export type ColorTheme = z.infer<typeof ColorThemeSchema>;

export const COLOR_THEME_LABELS: Record<ColorTheme, string> = {
  auto_mood: 'Auto (From Mood Phase)',
  midnight_tech: 'Midnight Tech',
  ivory_whiteboard: 'Ivory Whiteboard (Light)',
  crimson_alert: 'Crimson Alert',
  emerald_growth: 'Emerald Growth',
  cyber_neon: 'Cyber Neon',
  warm_editorial: 'Warm Editorial',
};

export const StickPoseSchema = z.enum([
  'explain',
  'walk',
  'think',
  'point',
  'celebrate',
  'shock',
]);
export type StickPose = z.infer<typeof StickPoseSchema>;

export const STICK_POSE_LABELS: Record<StickPose, string> = {
  explain: 'Explaining (Gesturing)',
  point: 'Pointing to Callout',
  think: 'Thinking / Questioning',
  walk: 'Walking Cycle',
  celebrate: 'Celebrating / Success',
  shock: 'Shock / Surprised',
};

export const MoodPhaseSchema = z.enum([
  'hook',
  'build',
  'spike',
  'drop',
  'reflect',
  'neutral',
]);
export type MoodPhase = z.infer<typeof MoodPhaseSchema>;

export const TransitionTypeSchema = z.enum([
  'cut',
  'fade',
  'slide',
  'zoom',
  'wipe',
  'glitch',
]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const AspectRatioSchema = z.enum(['16:9', '9:16']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

const FORBIDDEN_TEXT_PATTERN = /(https?:\/\/|file:\/\/|javascript:|169\.254\.169\.254|GEMINI_API_KEY|GROQ_API_KEY|COVERR_API_KEY)/i;

export function sanitizeControlChars(input: string): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

const SafeTextSchema = (minLen: number, maxLen: number) =>
  z
    .string()
    .transform(sanitizeControlChars)
    .refine((v) => v.length >= minLen, { message: `Must be at least ${minLen} character(s)` })
    .refine((v) => v.length <= maxLen, { message: `Must be at most ${maxLen} characters` })
    .refine((v) => !FORBIDDEN_TEXT_PATTERN.test(v), {
      message: 'Forbidden URL, metadata address, or secret identifier detected',
    });

export const NormalizedRectSchema = z
  .object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
    w: z.number().finite().min(0.05).max(1),
    h: z.number().finite().min(0.05).max(1),
  })
  .strict()
  .refine((r) => r.x + r.w <= 1.01 && r.y + r.h <= 1.01, {
    message: 'Normalized rect must stay within [0, 1] canvas bounds',
  });
export type NormalizedRect = z.infer<typeof NormalizedRectSchema>;

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, { message: 'Must be a 6-digit hex color like #38bdf8' });

export const BusinessDnaSchema = z
  .object({
    brandName: SafeTextSchema(1, 80),
    domain: SafeTextSchema(1, 120).optional(),
    tagline: SafeTextSchema(1, 160),
    industry: SafeTextSchema(1, 80).optional(),
    palette: z
      .object({
        primary: HexColorSchema,
        secondary: HexColorSchema,
        background: HexColorSchema,
        surface: HexColorSchema,
        accent: HexColorSchema,
        text: HexColorSchema,
      })
      .strict(),
    typography: z
      .object({
        headingFont: SafeTextSchema(1, 80),
        bodyFont: SafeTextSchema(1, 80),
      })
      .strict(),
    toneTags: z.array(SafeTextSchema(1, 40)).min(1).max(6),
    valueProps: z.array(SafeTextSchema(1, 140)).min(1).max(6),
    ctaText: SafeTextSchema(1, 50).optional(),
    aestheticStyle: z
      .enum([
        'minimal_editorial',
        'bold_tech',
        'warm_lifestyle',
        'high_contrast_studio',
        'playful_modern',
      ])
      .default('bold_tech'),
  })
  .strict();
export type BusinessDna = z.infer<typeof BusinessDnaSchema>;

export const SceneCitationSchema = z
  .object({
    label: SafeTextSchema(1, 24),
    sourceId: SafeTextSchema(1, 32),
    spanId: SafeTextSchema(1, 32),
    sourceTitle: SafeTextSchema(1, 100),
    excerpt: SafeTextSchema(1, 240),
  })
  .strict();
export type SceneCitation = z.infer<typeof SceneCitationSchema>;

export const ScenePlanSchema = z
  .object({
    id: SafeTextSchema(1, 64),
    index: z.number().int().min(0).max(199),
    minDurationSec: z.number().finite().min(1.5).max(120),
    narration: SafeTextSchema(1, 1500),
    visualMode: VisualModeSchema,
    visualQuery: SafeTextSchema(1, 160),
    visualElements: z.array(SafeTextSchema(1, 80)).min(1).max(6),
    overlayText: SafeTextSchema(1, 120).optional(),
    overlayRect: NormalizedRectSchema.optional(),
    transitionIn: TransitionTypeSchema,
    moodPhase: MoodPhaseSchema,
    cameraMotion: CameraMotionSchema.optional(),
    ambientFx: AmbientFxSchema.optional(),
    colorTheme: ColorThemeSchema.optional(),
    stickPose: StickPoseSchema.optional(),
    voiceId: z.enum(KOKORO_VOICES).optional(),
    voiceSpeed: z.number().finite().min(0.75).max(1.35).optional(),
    baseLoop: z.enum(BASE_LOOP_IDS).optional(),
    emotionalOverlay: z.enum(EMOTIONAL_OVERLAY_IDS).optional(),
    eventTrigger: z.enum(EVENT_TRIGGER_IDS).optional(),
    speakerLabel: SafeTextSchema(1, 40).optional(),
    citations: z.array(SceneCitationSchema).max(4).optional(),
    selectedStockUrl: z
      .string()
      .refine((v) => v.startsWith('/api/media/proxy?url='), {
        message: 'Stock media URL must use relative /api/media/proxy endpoint',
      })
      .optional(),
    selectedStockKind: z.enum(['video', 'image']).optional(),
    selectedStockTitle: SafeTextSchema(1, 120).optional(),
    // Optional Option A anime GPU pipeline fields (non-breaking)
    characterIds: z.array(SafeTextSchema(1, 64)).max(12).optional(),
    shotType: ShotTypeSchema.optional(),
    animationCadence: AnimationCadenceSchema.optional(),
    impactFrames: z.boolean().optional(),
    selectedTakeUrl: z.string().min(1).max(500).optional(),
    keyframeStartPrompt: SafeTextSchema(1, 1000).optional(),
    keyframeEndPrompt: SafeTextSchema(1, 1000).optional(),
  })
  .strict();
export type ScenePlan = z.infer<typeof ScenePlanSchema>;

export const AudioCuePlanSchema = z
  .object({
    phase: MoodPhaseSchema,
    baseLoop: z.enum(BASE_LOOP_IDS),
    emotionalOverlay: z.enum(EMOTIONAL_OVERLAY_IDS).optional(),
    eventTrigger: z.enum(EVENT_TRIGGER_IDS).optional(),
  })
  .strict();
export type AudioCuePlan = z.infer<typeof AudioCuePlanSchema>;

export const StoryboardPlanSchema = z
  .object({
    version: z.literal('1.0'),
    title: SafeTextSchema(1, 120),
    aspectRatio: AspectRatioSchema,
    targetDurationSec: z.number().finite().min(5).max(1500),
    scenes: z.array(ScenePlanSchema).min(1).max(120),
    audioArc: z.array(AudioCuePlanSchema).min(1).max(24),
    assumptions: z.array(SafeTextSchema(1, 200)).max(10).default([]),
    brandDna: BusinessDnaSchema.optional(),
  })
  .strict()
  .refine(
    (plan) => plan.scenes.reduce((acc, s) => acc + s.minDurationSec, 0) <= 1620,
    { message: 'Total planned scene duration exceeds 1620s safety cap' }
  );
export type StoryboardPlan = z.infer<typeof StoryboardPlanSchema>;

export const PlanRequestSchema = z
  .object({
    prompt: z
      .string()
      .transform(sanitizeControlChars)
      .refine((v) => v.length >= 3, { message: 'Prompt must be at least 3 characters' })
      .refine((v) => v.length <= 20000, { message: 'Prompt must be 20000 characters or fewer' }),
    targetDurationSec: z.number().finite().min(5).max(1500).default(30),
    aspectRatio: AspectRatioSchema.default('16:9'),
    stylePreset: z
      .enum(['auto', 'sketch_explainer', 'dark_documentary', 'kinetic_brief'])
      .default('auto'),
  })
  .strict();
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

export const CaptionWordSchema = z
  .object({
    text: z.string().min(1),
    startSec: z.number().finite().min(0),
    endSec: z.number().finite().min(0),
  })
  .strict()
  .refine((w) => w.endSec >= w.startSec, {
    message: 'Caption word endSec must be >= startSec',
  });
export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const CaptionSegmentSchema = z
  .object({
    sceneId: z.string().min(1),
    startSec: z.number().finite().min(0),
    endSec: z.number().finite().min(0),
    text: z.string(),
    words: z.array(CaptionWordSchema),
  })
  .strict();
export type CaptionSegment = z.infer<typeof CaptionSegmentSchema>;
