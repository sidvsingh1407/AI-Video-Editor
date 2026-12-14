/**
 * Model Capability Registry & UGC Job Schemas
 * Reference models & MUAPI endpoints adapted from Anil-matcha/Open-AI-UGC (MIT License).
 */
import { z } from 'zod';

export const UgcModelIdSchema = z.enum([
  'veo-3-1',
  'seedance-2',
  'grok-video',
  'happy-horse',
]);
export type UgcModelId = z.infer<typeof UgcModelIdSchema>;

export const UgcJobStatusSchema = z.enum([
  'draft',
  'submitted',
  'processing',
  'completed',
  'failed',
  'cancelled',
]);
export type UgcJobStatus = z.infer<typeof UgcJobStatusSchema>;

export const UgcReferenceRoleSchema = z.enum(['actor', 'product', 'scene']);
export type UgcReferenceRole = z.infer<typeof UgcReferenceRoleSchema>;

export const UgcVariationStyleSchema = z.enum([
  'ai_actor_testimonial',
  'product_demo',
  'founder_explainer',
  'problem_solution',
  'unboxing',
  'lifestyle',
  'product_comparison',
  'direct_response',
]);
export type UgcVariationStyle = z.infer<typeof UgcVariationStyleSchema>;

export const UGC_VARIATION_LABELS: Record<UgcVariationStyle, string> = {
  ai_actor_testimonial: 'AI Actor Presentation (Synthetic)',
  product_demo: 'Product Demonstration',
  founder_explainer: 'Founder-Style Explanation',
  problem_solution: 'Problem / Solution',
  unboxing: 'Unboxing-Style Showcase',
  lifestyle: 'Lifestyle Advertisement',
  product_comparison: 'Product Comparison',
  direct_response: 'Direct-Response Ad',
};

export interface UgcModelCapability {
  id: UgcModelId;
  name: string;
  provider: 'Google' | 'ByteDance' | 'xAI' | 'Happy Horse';
  endpoint: string;
  description: string;
  supportedModes: Array<'text-to-video' | 'image-to-video'>;
  aspectRatios: string[];
  defaultAspectRatio: string;
  resolutions: string[];
  defaultResolution: string;
  durationSpec:
    | { kind: 'fixed'; options: number[]; default: number }
    | { kind: 'range'; min: number; max: number; default: number };
  maxReferenceImages: number;
  extraModes?: string[];
  defaultExtraMode?: string;
}

export const UGC_MODEL_REGISTRY: Record<UgcModelId, UgcModelCapability> = {
  'veo-3-1': {
    id: 'veo-3-1',
    name: 'Google Veo 3.1',
    provider: 'Google',
    endpoint: 'https://api.muapi.ai/api/v1/veo3.1-image-to-video',
    description: "Google's high-fidelity video generation model with realistic movement.",
    supportedModes: ['text-to-video', 'image-to-video'],
    aspectRatios: ['16:9', '9:16'],
    defaultAspectRatio: '16:9',
    resolutions: ['720p', '1080p', '4k'],
    defaultResolution: '720p',
    durationSpec: { kind: 'fixed', options: [8], default: 8 },
    maxReferenceImages: 7,
  },
  'seedance-2': {
    id: 'seedance-2',
    name: 'ByteDance Seedance 2',
    provider: 'ByteDance',
    endpoint: 'https://api.muapi.ai/api/v1/seedance-2-image-to-video',
    description: 'Advanced video animation with multi-image character reference support.',
    supportedModes: ['text-to-video', 'image-to-video'],
    aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    defaultAspectRatio: '16:9',
    resolutions: ['720p'],
    defaultResolution: '720p',
    durationSpec: { kind: 'range', min: 4, max: 15, default: 5 },
    maxReferenceImages: 7,
  },
  'grok-video': {
    id: 'grok-video',
    name: 'Grok Video',
    provider: 'xAI',
    endpoint: 'https://api.muapi.ai/api/v1/grok-imagine-image-to-video',
    description: "xAI's Grok video generation model with text-to-video and image-to-video modes.",
    supportedModes: ['text-to-video', 'image-to-video'],
    aspectRatios: ['9:16', '16:9', '2:3', '3:2', '1:1'],
    defaultAspectRatio: '9:16',
    resolutions: ['480p', '720p'],
    defaultResolution: '480p',
    durationSpec: { kind: 'range', min: 6, max: 30, default: 6 },
    maxReferenceImages: 7,
    extraModes: ['fun', 'normal', 'spicy'],
    defaultExtraMode: 'normal',
  },
  'happy-horse': {
    id: 'happy-horse',
    name: 'Happy Horse 1',
    provider: 'Happy Horse',
    endpoint: 'https://api.muapi.ai/api/v1/happy-horse-1-image-to-video-720p',
    description: 'Fast and expressive animation model for lifelike motion.',
    supportedModes: ['text-to-video', 'image-to-video'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    defaultAspectRatio: '16:9',
    resolutions: ['720p'],
    defaultResolution: '720p',
    durationSpec: { kind: 'range', min: 3, max: 15, default: 5 },
    maxReferenceImages: 7,
  },
};

export const UgcReferenceAssetSchema = z
  .object({
    id: z.string().min(1).max(64),
    role: UgcReferenceRoleSchema,
    tag: z.string().regex(/^@image[1-7]$/),
    fileName: z.string().min(1).max(160),
    remoteUrl: z.string().url().optional(),
    previewUrl: z.string().min(1).optional(),
  })
  .strict();
export type UgcReferenceAsset = z.infer<typeof UgcReferenceAssetSchema>;

export const UgcGenerateRequestSchema = z
  .object({
    projectId: z.string().min(1).max(64).default('default'),
    modelId: UgcModelIdSchema,
    prompt: z.string().trim().min(5).max(4000),
    variationStyle: UgcVariationStyleSchema.default('product_demo'),
    aspectRatio: z.string().min(3).max(10),
    resolution: z.string().min(2).max(10),
    durationSec: z.number().int().min(3).max(30),
    mode: z.string().max(24).optional(),
    referenceAssets: z.array(UgcReferenceAssetSchema).max(7).default([]),
    keepOriginalAudio: z.boolean().default(true),
  })
  .strict()
  .superRefine((val, ctx) => {
    const cap = UGC_MODEL_REGISTRY[val.modelId];
    if (!cap.aspectRatios.includes(val.aspectRatio)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['aspectRatio'],
        message: `${cap.name} supports aspect ratios: ${cap.aspectRatios.join(', ')}`,
      });
    }
    if (!cap.resolutions.includes(val.resolution)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resolution'],
        message: `${cap.name} supports resolutions: ${cap.resolutions.join(', ')}`,
      });
    }
    if (cap.durationSpec.kind === 'fixed') {
      if (!cap.durationSpec.options.includes(val.durationSec)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['durationSec'],
          message: `${cap.name} requires fixed duration: ${cap.durationSpec.options.join(', ')}s`,
        });
      }
    } else if (
      val.durationSec < cap.durationSpec.min ||
      val.durationSec > cap.durationSpec.max
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['durationSec'],
        message: `${cap.name} duration must be ${cap.durationSpec.min}..${cap.durationSpec.max}s`,
      });
    }
    if (val.referenceAssets.length > cap.maxReferenceImages) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['referenceAssets'],
        message: `${cap.name} supports at most ${cap.maxReferenceImages} reference images`,
      });
    }
  });
export type UgcGenerateRequest = z.infer<typeof UgcGenerateRequestSchema>;

export interface UgcGenerationJob {
  id: string;
  projectId: string;
  modelId: UgcModelId;
  prompt: string;
  variationStyle: UgcVariationStyle;
  aspectRatio: string;
  resolution: string;
  durationSec: number;
  mode?: string;
  referenceAssets: UgcReferenceAsset[];
  keepOriginalAudio: boolean;
  providerJobId?: string;
  status: UgcJobStatus;
  outputVideoUrl?: string;
  proxyVideoUrl?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}
