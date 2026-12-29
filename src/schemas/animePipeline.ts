/**
 * Self-Hosted Open-Source Anime & 2D Animation Pipeline Schemas
 * Option A: ComfyUI headless GPU worker orchestration + FFmpeg mastering.
 *
 * Commercial-safe defaults: Wan2.1/2.2 (Apache-2.0) and ToonCrafter (Apache-2.0).
 * Note: HunyuanVideo-1.5 uses the Tencent Hunyuan Community License, which
 * explicitly excludes the EU, UK, and South Korea — kept as an optional toggle.
 */
import { z } from 'zod';

export const AnimeModelIdSchema = z.enum([
  'flux-keyframe',
  'wan2.2-ti2v-5b',
  'wan2.2-a14b',
  'wan2.1-flf2v-14b',
  'wan2.1-vace',
  'ltx-2.5',
  'tooncrafter',
  'hunyuan-1.5',
  'framepack',
]);
export type AnimeModelId = z.infer<typeof AnimeModelIdSchema>;

export const AnimeStylePresetSchema = z.enum([
  'ufotable_sakuga',
  'chainsaw_gritty',
  'btas_noir',
  'justice_league_clean',
  'custom_lora',
]);
export type AnimeStylePreset = z.infer<typeof AnimeStylePresetSchema>;

export const ANIME_STYLE_PRESET_LABELS: Record<AnimeStylePreset, string> = {
  ufotable_sakuga: 'Japanese Sakuga (Demon Slayer / ufotable)',
  chainsaw_gritty: 'Gritty Cinematic Anime (Chainsaw Man)',
  btas_noir: 'Dark-Deco Noir 2D (Batman: TAS)',
  justice_league_clean: 'Clean Action 2D (Justice League)',
  custom_lora: 'Custom Character / Style LoRA',
};

export const ShotTypeSchema = z.enum([
  'wide',
  'medium',
  'close_up',
  'extreme_close_up',
  'low_angle_hero',
  'dutch_angle',
  'whip_pan',
]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const SHOT_TYPE_LABELS: Record<ShotType, string> = {
  wide: 'Wide Establishing',
  medium: 'Medium Shot',
  close_up: 'Close-Up',
  extreme_close_up: 'Extreme Close-Up',
  low_angle_hero: 'Low-Angle Hero',
  dutch_angle: 'Dutch Angle',
  whip_pan: 'Whip Pan',
};

export const AnimationCadenceSchema = z.enum([
  'on_ones_24fps',
  'on_twos_12fps',
  'mixed_sakuga',
]);
export type AnimationCadence = z.infer<typeof AnimationCadenceSchema>;

export const ANIMATION_CADENCE_LABELS: Record<AnimationCadence, string> = {
  on_twos_12fps: 'On Twos (12 fps in 24 fps)',
  on_ones_24fps: 'On Ones (Full 24 fps)',
  mixed_sakuga: 'Mixed Sakuga (12/24 fps)',
};

export const ShotRenderStageSchema = z.enum([
  'keyframe',
  'animate',
  'inbetween',
  'upscale',
  'assemble',
]);
export type ShotRenderStage = z.infer<typeof ShotRenderStageSchema>;

export const ShotRenderStatusSchema = z.enum([
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
]);
export type ShotRenderStatus = z.infer<typeof ShotRenderStatusSchema>;

export const AnimeConditioningSchema = z.enum([
  't2i',
  'i2v',
  'flf2v',
  'sketch',
  'pose',
  'depth',
  'mask',
  'audio',
  'upscale',
]);
export type AnimeConditioning = z.infer<typeof AnimeConditioningSchema>;

export interface AnimeModelSpec {
  id: AnimeModelId;
  name: string;
  stage: ShotRenderStage;
  defaultCommercialSafe: boolean;
  license: string;
  licenseWarning?: string;
  vramTier: 'dev_12_24gb' | 'prod_80gb';
  minVramGb: number;
  maxResolution: string;
  maxFps: number;
  dimensionMultiple: number;
  supportedConditioning: AnimeConditioning[];
  description: string;
}

export const ANIME_MODEL_REGISTRY: Record<AnimeModelId, AnimeModelSpec> = {
  'flux-keyframe': {
    id: 'flux-keyframe',
    name: 'FLUX / Anime Keyframe',
    stage: 'keyframe',
    defaultCommercialSafe: true,
    license: 'Apache-2.0 / Check fine-tune weights',
    vramTier: 'dev_12_24gb',
    minVramGb: 12,
    maxResolution: '1920x1080',
    maxFps: 1,
    dimensionMultiple: 16,
    supportedConditioning: ['t2i', 'pose', 'depth', 'sketch'],
    description: 'High-consistency start/end keyframe generator with LoRA + ControlNet lineart/depth.',
  },
  'wan2.2-ti2v-5b': {
    id: 'wan2.2-ti2v-5b',
    name: 'Wan 2.2 TI2V-5B',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'dev_12_24gb',
    minVramGb: 16,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v', 'flf2v'],
    description: 'Commercial-safe default text/image-to-video anime backbone for 16-24 GB GPUs.',
  },
  'wan2.2-a14b': {
    id: 'wan2.2-a14b',
    name: 'Wan 2.2 A14B (MoE)',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'prod_80gb',
    minVramGb: 48,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v', 'flf2v'],
    description: 'High-motion hero anime backbone for A100/H100 production workers.',
  },
  'wan2.1-flf2v-14b': {
    id: 'wan2.1-flf2v-14b',
    name: 'Wan 2.1 FLF2V-14B',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'prod_80gb',
    minVramGb: 48,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v', 'flf2v'],
    description: 'First-and-last-frame locked video generation for tight sakuga cuts.',
  },
  'wan2.1-vace': {
    id: 'wan2.1-vace',
    name: 'Wan 2.1 VACE',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'prod_80gb',
    minVramGb: 40,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v', 'pose', 'depth', 'mask'],
    description: 'Pose, depth, and mask-conditioned video generation for Blender pre-vis passes.',
  },
  'ltx-2.5': {
    id: 'ltx-2.5',
    name: 'LTX-2.5 Multi-Shot',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'LTX Community License (Commercial free under $10M annual revenue)',
    vramTier: 'prod_80gb',
    minVramGb: 24,
    maxResolution: '1920x1080',
    maxFps: 24,
    dimensionMultiple: 32,
    supportedConditioning: ['i2v', 'flf2v', 'audio'],
    description: 'Keyframe-indexed multi-shot clips with optional synchronized audio. Dimensions must be divisible by 32.',
  },
  tooncrafter: {
    id: 'tooncrafter',
    name: 'ToonCrafter (In-Betweening)',
    stage: 'inbetween',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'dev_12_24gb',
    minVramGb: 12,
    maxResolution: '1024x576',
    maxFps: 24,
    dimensionMultiple: 64,
    supportedConditioning: ['flf2v', 'sketch'],
    description: 'Dedicated 2-frame anime interpolation with optional sketch line guidance.',
  },
  'hunyuan-1.5': {
    id: 'hunyuan-1.5',
    name: 'HunyuanVideo-1.5 (Optional)',
    stage: 'animate',
    defaultCommercialSafe: false,
    license: 'Tencent Hunyuan Community License',
    licenseWarning:
      'Restricted license: Tencent Hunyuan Community License excludes the EU, UK, and South Korea. Disabled by default.',
    vramTier: 'dev_12_24gb',
    minVramGb: 14,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v'],
    description: 'Optional offloaded I2V model. Verify regional license eligibility before enabling.',
  },
  framepack: {
    id: 'framepack',
    name: 'FramePack (Long Cuts)',
    stage: 'animate',
    defaultCommercialSafe: true,
    license: 'Apache-2.0',
    vramTier: 'dev_12_24gb',
    minVramGb: 6,
    maxResolution: '1280x720',
    maxFps: 24,
    dimensionMultiple: 16,
    supportedConditioning: ['i2v'],
    description: 'Memory-efficient anti-drift long continuous cut generator (6 GB+ VRAM).',
  },
};

export const CharacterBibleEntrySchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(80),
    referenceImages: z.array(z.string().min(1)).max(30).default([]),
    loraName: z.string().trim().max(120).optional(),
    loraStrength: z.number().finite().min(0).max(2).default(0.8).optional(),
    colorPalette: z
      .array(z.string().regex(/^#[0-9a-fA-F]{6}$/))
      .max(8)
      .default(['#111827', '#e11d48', '#38bdf8']),
    voiceId: z.string().trim().min(1).max(64).default('am_fenrir'),
    defaultPromptTags: z.string().trim().max(500).default(''),
  })
  .strict();
export type CharacterBibleEntry = z.infer<typeof CharacterBibleEntrySchema>;

export const AnimeProjectMetaSchema = z
  .object({
    stylePreset: AnimeStylePresetSchema.default('ufotable_sakuga'),
    defaultCadence: AnimationCadenceSchema.default('on_twos_12fps'),
    defaultVideoModel: AnimeModelIdSchema.default('wan2.2-ti2v-5b'),
    allowHunyuanRestricted: z.boolean().default(false),
    characters: z.array(CharacterBibleEntrySchema).max(24).default([]),
  })
  .strict();
export type AnimeProjectMeta = z.infer<typeof AnimeProjectMetaSchema>;

export const ShotRenderJobSchema = z
  .object({
    id: z.string().min(1).max(80),
    sceneId: z.string().min(1).max(64),
    stage: ShotRenderStageSchema,
    modelId: AnimeModelIdSchema,
    status: ShotRenderStatusSchema,
    seed: z.number().int().min(0).max(2_147_483_647),
    takeIndex: z.number().int().min(1).max(999).default(1),
    isSelectedTake: z.boolean().default(false),
    prompt: z.string().trim().max(2000).optional(),
    negativePrompt: z.string().trim().max(1000).optional(),
    width: z.number().int().min(256).max(3840).optional(),
    height: z.number().int().min(256).max(3840).optional(),
    frameCount: z.number().int().min(1).max(480).optional(),
    steps: z.number().int().min(1).max(150).optional(),
    loraName: z.string().max(120).optional(),
    loraStrength: z.number().finite().min(0).max(2).optional(),
    startFrameUrl: z.string().min(1).optional(),
    endFrameUrl: z.string().min(1).optional(),
    poseGuideUrl: z.string().min(1).optional(),
    outputUrl: z.string().min(1).optional(),
    comfyPromptId: z.string().min(1).optional(),
    gpuTimeSec: z.number().finite().min(0).optional(),
    error: z.string().max(1000).optional(),
    createdAt: z.string().min(1),
    completedAt: z.string().min(1).optional(),
  })
  .strict();
export type ShotRenderJob = z.infer<typeof ShotRenderJobSchema>;

export const SubmitShotJobRequestSchema = z
  .object({
    sceneId: z.string().min(1).max(64),
    stage: ShotRenderStageSchema,
    modelId: AnimeModelIdSchema,
    seed: z.number().int().min(0).max(2_147_483_647).optional(),
    prompt: z.string().trim().min(1).max(2000),
    negativePrompt: z.string().trim().max(1000).optional(),
    width: z.number().int().min(256).max(3840).optional(),
    height: z.number().int().min(256).max(3840).optional(),
    frameCount: z.number().int().min(1).max(480).optional(),
    steps: z.number().int().min(1).max(150).optional(),
    loraName: z.string().trim().max(120).optional(),
    loraStrength: z.number().finite().min(0).max(2).optional(),
    startFrameUrl: z.string().min(1).optional(),
    endFrameUrl: z.string().min(1).optional(),
    poseGuideUrl: z.string().min(1).optional(),
    allowRestrictedModel: z.boolean().default(false),
  })
  .strict();
export type SubmitShotJobRequest = z.infer<typeof SubmitShotJobRequestSchema>;

export const AssembleShotInputSchema = z
  .object({
    sceneId: z.string().min(1).max(64),
    assetFilename: z.string().min(1).max(200),
    durationSec: z.number().finite().min(0.5).max(120).optional(),
    animationCadence: AnimationCadenceSchema.default('on_twos_12fps'),
    impactFrames: z.boolean().default(false),
    impactTimestampSec: z.number().finite().min(0).max(120).optional(),
    voiceAssetFilename: z.string().min(1).max(200).optional(),
    sfxAssetFilename: z.string().min(1).max(200).optional(),
  })
  .strict();
export type AssembleShotInput = z.infer<typeof AssembleShotInputSchema>;

export const AssembleMasterRequestSchema = z
  .object({
    projectTitle: z.string().trim().min(1).max(120).default('novacut-anime-master'),
    aspectRatio: z.enum(['16:9', '9:16']).default('16:9'),
    resolution: z.enum(['1080p', '4k']).default('1080p'),
    codec: z.enum(['h264', 'prores']).default('h264'),
    musicAssetFilename: z.string().min(1).max(200).optional(),
    shots: z.array(AssembleShotInputSchema).min(1).max(120),
  })
  .strict();
export type AssembleMasterRequest = z.infer<typeof AssembleMasterRequestSchema>;
