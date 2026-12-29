/**
 * Pure, unit-testable ComfyUI API workflow JSON builders.
 * Every returned graph uses standard ComfyUI node-link tuples: [nodeId, outputIndex].
 */
import type { AnimeModelId } from '../../src/schemas/animePipeline';

export type ComfyNodeLink = [string, number];

export interface ComfyNode {
  class_type: string;
  inputs: Record<string, string | number | boolean | ComfyNodeLink | undefined>;
}

export type ComfyWorkflow = Record<string, ComfyNode>;

export interface WorkflowBuildInput {
  modelId: AnimeModelId;
  prompt: string;
  negativePrompt?: string;
  seed: number;
  width?: number;
  height?: number;
  frameCount?: number;
  steps?: number;
  cfg?: number;
  loraName?: string;
  loraStrength?: number;
  startFrameImage?: string;
  endFrameImage?: string;
  poseGuideImage?: string;
  sketchGuideImage?: string;
  upscaleFactor?: 2 | 4;
  filenamePrefix?: string;
}

const DEFAULT_NEGATIVE =
  'lowres, blurry, bad anatomy, extra limbs, distorted face, watermark, text, jpeg artifacts, flickering';

export function roundToMultiple(value: number, multiple: number, min = multiple): number {
  const safe = Math.max(min, Math.round(value));
  return Math.max(min, Math.round(safe / multiple) * multiple);
}

/** Validate that every [nodeId, outputIdx] link in a workflow points to an existing node. */
export function validateWorkflowLinks(workflow: ComfyWorkflow): { ok: boolean; brokenLinks: string[] } {
  const nodeIds = new Set(Object.keys(workflow));
  const brokenLinks: string[] = [];
  for (const [id, node] of Object.entries(workflow)) {
    for (const [inputKey, val] of Object.entries(node.inputs)) {
      if (Array.isArray(val) && val.length === 2 && typeof val[0] === 'string') {
        if (!nodeIds.has(val[0])) {
          brokenLinks.push(`${id}.${inputKey} -> missing node ${val[0]}`);
        }
      }
    }
  }
  return { ok: brokenLinks.length === 0, brokenLinks };
}

/** 1. FLUX / SDXL Anime Keyframe with optional LoRA + ControlNet lineart/depth */
export function buildKeyframeWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 1280, 16, 256);
  const height = roundToMultiple(input.height ?? 720, 16, 256);
  const steps = input.steps ?? 28;
  const cfg = input.cfg ?? 5.5;
  const prefix = input.filenamePrefix ?? 'novacut_keyframe';

  const workflow: ComfyWorkflow = {
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: 'anime_illustrious_xl.safetensors' },
    },
    '4': {
      class_type: 'EmptyLatentImage',
      inputs: { width, height, batch_size: 1 },
    },
  };

  let modelSource: ComfyNodeLink = ['1', 0];
  let clipSource: ComfyNodeLink = ['1', 1];

  if (input.loraName) {
    workflow['2'] = {
      class_type: 'LoraLoader',
      inputs: {
        model: modelSource,
        clip: clipSource,
        lora_name: input.loraName,
        strength_model: input.loraStrength ?? 0.8,
        strength_clip: input.loraStrength ?? 0.8,
      },
    };
    modelSource = ['2', 0];
    clipSource = ['2', 1];
  }

  workflow['5'] = {
    class_type: 'CLIPTextEncode',
    inputs: { text: input.prompt, clip: clipSource },
  };
  workflow['6'] = {
    class_type: 'CLIPTextEncode',
    inputs: { text: input.negativePrompt || DEFAULT_NEGATIVE, clip: clipSource },
  };

  let positiveCond: ComfyNodeLink = ['5', 0];
  let negativeCond: ComfyNodeLink = ['6', 0];

  if (input.poseGuideImage) {
    workflow['7'] = {
      class_type: 'LoadImage',
      inputs: { image: input.poseGuideImage },
    };
    workflow['8'] = {
      class_type: 'ControlNetLoader',
      inputs: { control_net_name: 'controlnet_lineart_depth.safetensors' },
    };
    workflow['9'] = {
      class_type: 'ControlNetApplyAdvanced',
      inputs: {
        positive: positiveCond,
        negative: negativeCond,
        control_net: ['8', 0],
        image: ['7', 0],
        strength: 0.75,
        start_percent: 0.0,
        end_percent: 0.85,
      },
    };
    positiveCond = ['9', 0];
    negativeCond = ['9', 1];
  }

  workflow['10'] = {
    class_type: 'KSampler',
    inputs: {
      model: modelSource,
      positive: positiveCond,
      negative: negativeCond,
      latent_image: ['4', 0],
      seed: input.seed,
      steps,
      cfg,
      sampler_name: 'dpmpp_2m',
      scheduler: 'karras',
      denoise: 1.0,
    },
  };
  workflow['11'] = {
    class_type: 'VAEDecode',
    inputs: { samples: ['10', 0], vae: ['1', 2] },
  };
  workflow['12'] = {
    class_type: 'SaveImage',
    inputs: { images: ['11', 0], filename_prefix: prefix },
  };

  return workflow;
}

/** 2. Wan2.1 FLF2V-14B / Wan2.2 TI2V-5B first-and-last-frame animation */
export function buildWanFlf2vWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 1280, 16, 256);
  const height = roundToMultiple(input.height ?? 720, 16, 256);
  const numFrames = Math.max(17, input.frameCount ?? 81);
  const modelName =
    input.modelId === 'wan2.1-flf2v-14b'
      ? 'wan2.1_flf2v_720p_14B_fp8.safetensors'
      : input.modelId === 'wan2.2-a14b'
        ? 'wan2.2_i2v_14B_fp8.safetensors'
        : 'wan2.2_ti2v_5B_fp16.safetensors';

  const workflow: ComfyWorkflow = {
    '1': {
      class_type: 'WanVideoModelLoader',
      inputs: { model: modelName, base_precision: 'bf16', quantization: 'disabled' },
    },
    '2': {
      class_type: 'WanVideoTextEncode',
      inputs: {
        positive_prompt: input.prompt,
        negative_prompt: input.negativePrompt || DEFAULT_NEGATIVE,
      },
    },
    '3': {
      class_type: 'LoadImage',
      inputs: { image: input.startFrameImage || 'start_frame.png' },
    },
    '5': {
      class_type: 'WanVideoImageToVideoEncode',
      inputs: {
        width,
        height,
        num_frames: numFrames,
        start_image: ['3', 0],
        ...(input.endFrameImage ? { end_image: ['4', 0] } : {}),
      },
    },
    '6': {
      class_type: 'WanVideoSampler',
      inputs: {
        model: ['1', 0],
        image_embeds: ['5', 0],
        text_embeds: ['2', 0],
        steps: input.steps ?? 24,
        cfg: input.cfg ?? 5.0,
        seed: input.seed,
        shift: 5.0,
      },
    },
    '7': {
      class_type: 'WanVideoDecode',
      inputs: { samples: ['6', 0], enable_vae_tiling: true },
    },
    '8': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['7', 0],
        frame_rate: 24,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? 'novacut_wan',
      },
    },
  };

  if (input.endFrameImage) {
    workflow['4'] = {
      class_type: 'LoadImage',
      inputs: { image: input.endFrameImage },
    };
  }

  return workflow;
}

/** 3. Wan2.1-VACE pose/depth/mask-conditioned workflow (pairs with Blender pre-vis) */
export function buildWanVaceWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 1280, 16, 256);
  const height = roundToMultiple(input.height ?? 720, 16, 256);

  return {
    '1': {
      class_type: 'WanVideoModelLoader',
      inputs: { model: 'wan2.1_vace_14B_fp8.safetensors', base_precision: 'bf16' },
    },
    '2': {
      class_type: 'WanVideoTextEncode',
      inputs: {
        positive_prompt: input.prompt,
        negative_prompt: input.negativePrompt || DEFAULT_NEGATIVE,
      },
    },
    '3': {
      class_type: 'LoadImage',
      inputs: { image: input.startFrameImage || 'start_frame.png' },
    },
    '4': {
      class_type: 'LoadImage',
      inputs: { image: input.poseGuideImage || 'depth_guide.png' },
    },
    '5': {
      class_type: 'WanVideoVACEEncode',
      inputs: {
        width,
        height,
        num_frames: Math.max(17, input.frameCount ?? 81),
        reference_images: ['3', 0],
        control_video: ['4', 0],
        strength: 0.9,
      },
    },
    '6': {
      class_type: 'WanVideoSampler',
      inputs: {
        model: ['1', 0],
        image_embeds: ['5', 0],
        text_embeds: ['2', 0],
        steps: input.steps ?? 28,
        cfg: input.cfg ?? 5.5,
        seed: input.seed,
      },
    },
    '7': {
      class_type: 'WanVideoDecode',
      inputs: { samples: ['6', 0], enable_vae_tiling: true },
    },
    '8': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['7', 0],
        frame_rate: 24,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? 'novacut_vace',
      },
    },
  };
}

/** 4. ToonCrafter 2-frame anime interpolation + optional sketch guidance */
export function buildToonCrafterWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 512, 64, 256);
  const height = roundToMultiple(input.height ?? 320, 64, 256);

  const workflow: ComfyWorkflow = {
    '1': {
      class_type: 'ToonCrafterLoader',
      inputs: { model_name: 'tooncrafter_512_interp_fp16_pruned.safetensors' },
    },
    '2': {
      class_type: 'LoadImage',
      inputs: { image: input.startFrameImage || 'keyframe_a.png' },
    },
    '3': {
      class_type: 'LoadImage',
      inputs: { image: input.endFrameImage || 'keyframe_b.png' },
    },
    '5': {
      class_type: 'ToonCrafterInterpolation',
      inputs: {
        model: ['1', 0],
        image_start: ['2', 0],
        image_end: ['3', 0],
        prompt: input.prompt,
        width,
        height,
        frames: Math.max(8, input.frameCount ?? 16),
        steps: input.steps ?? 20,
        seed: input.seed,
        ...(input.sketchGuideImage ? { sketch_guide: ['4', 0] } : {}),
      },
    },
    '6': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['5', 0],
        frame_rate: 12,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? 'novacut_tooncrafter',
      },
    },
  };

  if (input.sketchGuideImage) {
    workflow['4'] = {
      class_type: 'LoadImage',
      inputs: { image: input.sketchGuideImage },
    };
  }

  return workflow;
}

/** 5. LTX-2.5 keyframe-indexed multi-shot clip (dimensions strictly divisible by 32) */
export function buildLtxMultiShotWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 1280, 32, 256);
  const height = roundToMultiple(input.height ?? 736, 32, 256);

  return {
    '1': {
      class_type: 'LTXVLoader',
      inputs: { model_name: 'ltx-2.5-fp8.safetensors' },
    },
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.prompt, clip: ['1', 1] },
    },
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: { text: input.negativePrompt || DEFAULT_NEGATIVE, clip: ['1', 1] },
    },
    '4': {
      class_type: 'LoadImage',
      inputs: { image: input.startFrameImage || 'start_frame.png' },
    },
    '5': {
      class_type: 'EmptyLTXVLatentVideo',
      inputs: {
        width,
        height,
        length: Math.max(9, input.frameCount ?? 97),
        batch_size: 1,
      },
    },
    '6': {
      class_type: 'LTXVAddGuide',
      inputs: {
        latent: ['5', 0],
        image: ['4', 0],
        frame_idx: 0,
        strength: 0.95,
      },
    },
    '7': {
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['6', 0],
        seed: input.seed,
        steps: input.steps ?? 30,
        cfg: input.cfg ?? 3.5,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1.0,
      },
    },
    '8': {
      class_type: 'VAEDecode',
      inputs: { samples: ['7', 0], vae: ['1', 2] },
    },
    '9': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['8', 0],
        frame_rate: 24,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? 'novacut_ltx25',
      },
    },
  };
}

/** 6. FramePack long continuous anti-drift cut */
export function buildFramePackWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  const width = roundToMultiple(input.width ?? 1280, 16, 256);
  const height = roundToMultiple(input.height ?? 720, 16, 256);

  return {
    '1': {
      class_type: 'FramePackModelLoader',
      inputs: { model_name: 'FramePackI2V_HY_fp8.safetensors' },
    },
    '2': {
      class_type: 'LoadImage',
      inputs: { image: input.startFrameImage || 'start_frame.png' },
    },
    '3': {
      class_type: 'FramePackSampler',
      inputs: {
        model: ['1', 0],
        start_image: ['2', 0],
        prompt: input.prompt,
        negative_prompt: input.negativePrompt || DEFAULT_NEGATIVE,
        width,
        height,
        total_second_length: Math.max(2, Math.round((input.frameCount ?? 120) / 24)),
        steps: input.steps ?? 25,
        seed: input.seed,
      },
    },
    '4': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['3', 0],
        frame_rate: 24,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? 'novacut_framepack',
      },
    },
  };
}

/** 7. Real-ESRGAN anime video upscaler (2x / 4x) */
export function buildRealEsrganWorkflow(input: WorkflowBuildInput): ComfyWorkflow {
  return {
    '1': {
      class_type: 'UpscaleModelLoader',
      inputs: { model_name: 'realesr-animevideov3.pth' },
    },
    '2': {
      class_type: 'VHS_LoadVideo',
      inputs: { video: input.startFrameImage || 'input_shot.mp4' },
    },
    '3': {
      class_type: 'ImageUpscaleWithModel',
      inputs: {
        upscale_model: ['1', 0],
        image: ['2', 0],
      },
    },
    '4': {
      class_type: 'VHS_VideoCombine',
      inputs: {
        images: ['3', 0],
        frame_rate: 24,
        format: 'video/h264-mp4',
        filename_prefix: input.filenamePrefix ?? `novacut_upscale_${input.upscaleFactor ?? 2}x`,
      },
    },
  };
}

/** Dispatch to the appropriate ComfyUI workflow template based on stage/modelId. */
export function buildComfyWorkflow(
  stage: 'keyframe' | 'animate' | 'inbetween' | 'upscale' | 'assemble',
  input: WorkflowBuildInput
): ComfyWorkflow {
  if (stage === 'upscale') return buildRealEsrganWorkflow(input);
  if (stage === 'keyframe' || input.modelId === 'flux-keyframe') {
    return buildKeyframeWorkflow(input);
  }
  if (stage === 'inbetween' || input.modelId === 'tooncrafter') {
    return buildToonCrafterWorkflow(input);
  }
  if (input.modelId === 'wan2.1-vace') return buildWanVaceWorkflow(input);
  if (input.modelId === 'ltx-2.5') return buildLtxMultiShotWorkflow(input);
  if (input.modelId === 'framepack') return buildFramePackWorkflow(input);
  return buildWanFlf2vWorkflow(input);
}
