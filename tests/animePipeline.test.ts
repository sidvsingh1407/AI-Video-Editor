import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  ANIME_MODEL_REGISTRY,
  AnimeModelIdSchema,
  CharacterBibleEntrySchema,
  ShotRenderJobSchema,
} from '../src/schemas/animePipeline';
import { StoryboardPlanSchema } from '../src/schemas/storyboard';
import {
  buildFramePackWorkflow,
  buildKeyframeWorkflow,
  buildLtxMultiShotWorkflow,
  buildRealEsrganWorkflow,
  buildToonCrafterWorkflow,
  buildWanFlf2vWorkflow,
  buildWanVaceWorkflow,
  validateWorkflowLinks,
} from '../server/comfyWorkflows/index';
import {
  AnimeWorkerError,
  AnimeWorkerManager,
  resolveSafeAssetPath,
  validateComfyBaseUrl,
} from '../server/animeWorkerService';
import { buildFfmpegAssembleCommand } from '../server/ffmpegAssembler';

describe('Option A Anime Pipeline Schemas', () => {
  it('validates all registered model IDs and license metadata', () => {
    for (const id of Object.keys(ANIME_MODEL_REGISTRY)) {
      expect(AnimeModelIdSchema.safeParse(id).success).toBe(true);
    }
    expect(ANIME_MODEL_REGISTRY['wan2.2-ti2v-5b'].defaultCommercialSafe).toBe(true);
    expect(ANIME_MODEL_REGISTRY['tooncrafter'].defaultCommercialSafe).toBe(true);
    expect(ANIME_MODEL_REGISTRY['hunyuan-1.5'].defaultCommercialSafe).toBe(false);
    expect(ANIME_MODEL_REGISTRY['hunyuan-1.5'].licenseWarning).toMatch(/EU, UK, and South Korea/);
  });

  it('validates CharacterBibleEntry and ShotRenderJob schemas', () => {
    const char = CharacterBibleEntrySchema.safeParse({
      id: 'char_renji',
      name: 'Renji',
      referenceImages: ['/api/anime/assets/char_renji.png'],
      loraName: 'renji_v1.safetensors',
      loraStrength: 0.85,
      colorPalette: ['#111827', '#e11d48', '#38bdf8'],
      voiceId: 'am_fenrir',
      defaultPromptTags: 'black haori, scar on left cheek, katana',
    });
    expect(char.success).toBe(true);

    const job = ShotRenderJobSchema.safeParse({
      id: 'shot-abc123',
      sceneId: 'scene-1',
      stage: 'animate',
      modelId: 'wan2.2-ti2v-5b',
      status: 'completed',
      seed: 42,
      takeIndex: 1,
      isSelectedTake: true,
      outputUrl: '/api/anime/assets/shot-abc123.mp4',
      createdAt: new Date().toISOString(),
    });
    expect(job.success).toBe(true);
  });

  it('remains backward compatible with v1 StoryboardPlanSchema without anime fields', () => {
    const plan = StoryboardPlanSchema.safeParse({
      version: '1.0',
      title: 'Classic Explainer',
      aspectRatio: '16:9',
      targetDurationSec: 15,
      scenes: [
        {
          id: 's1',
          index: 0,
          minDurationSec: 5,
          narration: 'Hello world explainer.',
          visualMode: 'kinetic_type',
          visualQuery: 'hello world',
          visualElements: ['Title'],
          transitionIn: 'cut',
          moodPhase: 'hook',
        },
      ],
      audioArc: [{ phase: 'hook', baseLoop: 'BL-01' }],
    });
    expect(plan.success).toBe(true);
  });

  it('accepts optional anime fields on ScenePlanSchema', () => {
    const plan = StoryboardPlanSchema.safeParse({
      version: '1.0',
      title: 'Sakuga Duel',
      aspectRatio: '16:9',
      targetDurationSec: 12,
      scenes: [
        {
          id: 's1',
          index: 0,
          minDurationSec: 4,
          narration: 'He draws the blade.',
          visualMode: 'anime_motion',
          visualQuery: 'samurai sword slash night rain',
          visualElements: ['Blade', 'Sparks'],
          transitionIn: 'cut',
          moodPhase: 'spike',
          characterIds: ['char_renji'],
          shotType: 'low_angle_hero',
          animationCadence: 'on_twos_12fps',
          impactFrames: true,
          keyframeStartPrompt: 'low angle hero shot, samurai crouched in rain',
          keyframeEndPrompt: 'mid slash spark burst, dramatic cel lighting',
        },
      ],
      audioArc: [{ phase: 'spike', baseLoop: 'BL-02' }],
    });
    expect(plan.success).toBe(true);
  });
});

describe('ComfyUI Workflow Builders', () => {
  const baseInput = {
    modelId: 'wan2.2-ti2v-5b' as const,
    prompt: 'anime sword fight, dramatic cel lighting, ufotable style',
    seed: 12345,
    width: 1280,
    height: 720,
    frameCount: 49,
  };

  it('produces valid node links across all 7 workflow templates', () => {
    const workflows = [
      buildKeyframeWorkflow({ ...baseInput, modelId: 'flux-keyframe', loraName: 'hero.safetensors', poseGuideImage: 'pose.png' }),
      buildWanFlf2vWorkflow({ ...baseInput, startFrameImage: 'a.png', endFrameImage: 'b.png' }),
      buildWanVaceWorkflow({ ...baseInput, modelId: 'wan2.1-vace', startFrameImage: 'a.png', poseGuideImage: 'depth.png' }),
      buildToonCrafterWorkflow({ ...baseInput, modelId: 'tooncrafter', startFrameImage: 'a.png', endFrameImage: 'b.png', sketchGuideImage: 'sketch.png' }),
      buildLtxMultiShotWorkflow({ ...baseInput, modelId: 'ltx-2.5', width: 1290, height: 730 }),
      buildFramePackWorkflow({ ...baseInput, modelId: 'framepack', startFrameImage: 'a.png' }),
      buildRealEsrganWorkflow({ ...baseInput, startFrameImage: 'shot.mp4', upscaleFactor: 2 }),
    ];

    for (const wf of workflows) {
      const check = validateWorkflowLinks(wf);
      expect(check.ok, `Broken links: ${check.brokenLinks.join(', ')}`).toBe(true);
    }
  });

  it('enforces dimension divisibility by 32 for LTX-2.5', () => {
    const wf = buildLtxMultiShotWorkflow({
      ...baseInput,
      modelId: 'ltx-2.5',
      width: 1290,
      height: 730,
    });
    const latent = wf['5'].inputs;
    expect(Number(latent.width) % 32).toBe(0);
    expect(Number(latent.height) % 32).toBe(0);
  });

  it('injects the requested seed into keyframe and Wan samplers', () => {
    const kf = buildKeyframeWorkflow({ ...baseInput, modelId: 'flux-keyframe', seed: 777 });
    expect(kf['10'].inputs.seed).toBe(777);

    const wan = buildWanFlf2vWorkflow({ ...baseInput, seed: 888 });
    expect(wan['6'].inputs.seed).toBe(888);
  });
});

describe('AnimeWorkerManager Security & Lifecycle', () => {
  it('blocks SSRF targets on COMFYUI_BASE_URL unless explicitly allowlisted', () => {
    expect(validateComfyBaseUrl('http://127.0.0.1:8188').ok).toBe(true);
    expect(validateComfyBaseUrl('http://localhost:8188').ok).toBe(true);
    expect(validateComfyBaseUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(validateComfyBaseUrl('https://evil.example.com:8188').ok).toBe(false);
    expect(
      validateComfyBaseUrl('https://pod-123.runpod.net', ['pod-123.runpod.net']).ok
    ).toBe(true);
  });

  it('rejects path traversal on asset filenames', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacut-test-'));
    try {
      expect(() => resolveSafeAssetPath(tmpDir, '../secret.txt')).toThrow(AnimeWorkerError);
      expect(() => resolveSafeAssetPath(tmpDir, '..\\secret.txt')).toThrow(AnimeWorkerError);
      expect(() => resolveSafeAssetPath(tmpDir, 'sub/file.mp4')).toThrow(AnimeWorkerError);
      const valid = resolveSafeAssetPath(tmpDir, 'shot-1.mp4');
      expect(valid.startsWith(path.resolve(tmpDir))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('runs queued -> running -> completed, reroll, select, and cancel lifecycle', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacut-worker-'));
    let promptSeq = 0;

    const mockFetch = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith('/prompt')) {
        promptSeq += 1;
        return new Response(JSON.stringify({ prompt_id: `p-${promptSeq}` }), { status: 200 });
      }
      if (u.includes('/history/')) {
        return new Response(
          JSON.stringify({
            'p-1': {
              status: { status_str: 'success', completed: true },
              outputs: { '8': { videos: [{ filename: 'out.mp4', type: 'output' }] } },
            },
          }),
          { status: 200 }
        );
      }
      if (u.includes('/view?')) {
        return new Response(Buffer.from('fake-mp4-bytes'), {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    try {
      const manager = new AnimeWorkerManager({
        baseUrl: 'http://127.0.0.1:8188',
        assetDir: tmpDir,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });

      // Restricted model blocked by default
      await expect(
        manager.submitJob({
          sceneId: 'scene-1',
          stage: 'animate',
          modelId: 'hunyuan-1.5',
          prompt: 'test',
        })
      ).rejects.toThrow(AnimeWorkerError);

      // Submit take 1
      const job1 = await manager.submitJob({
        sceneId: 'scene-1',
        stage: 'animate',
        modelId: 'wan2.2-ti2v-5b',
        prompt: 'samurai dash in moonlight',
        seed: 100,
      });
      expect(job1.status).toBe('running');
      expect(job1.takeIndex).toBe(1);

      // Poll -> completed + downloaded
      const polled = await manager.pollJob(job1.id);
      expect(polled.status).toBe('completed');
      expect(polled.outputUrl).toMatch(/^\/api\/anime\/assets\/shot-/);

      // Select take 1
      const selected = manager.selectTake(job1.id);
      expect(selected.isSelectedTake).toBe(true);

      // Reroll -> take 2 with incremented index
      const job2 = await manager.rerollTake(job1.id);
      expect(job2.takeIndex).toBe(2);
      expect(job2.status).toBe('running');

      // Cancel take 2
      const cancelled = manager.cancelJob(job2.id);
      expect(cancelled.status).toBe('cancelled');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('FFmpeg Assembler Command Builder', () => {
  it('builds 1080p/24fps command with on_twos_12fps, impact frames, and -14 LUFS loudnorm', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacut-ffmpeg-'));
    try {
      const cmd = buildFfmpegAssembleCommand(
        {
          projectTitle: 'Demon Slash Ep1',
          aspectRatio: '16:9',
          resolution: '1080p',
          codec: 'h264',
          musicAssetFilename: 'score.wav',
          shots: [
            {
              sceneId: 's1',
              assetFilename: 'shot1.mp4',
              animationCadence: 'on_twos_12fps',
              impactFrames: true,
              impactTimestampSec: 1.0,
              voiceAssetFilename: 'voice1.wav',
            },
          ],
        },
        { assetDir: tmpDir }
      );

      expect(cmd.targetWidth).toBe(1920);
      expect(cmd.targetHeight).toBe(1080);

      const filterIdx = cmd.args.indexOf('-filter_complex');
      const filterGraph = cmd.args[filterIdx + 1];
      expect(filterGraph).toContain('fps=12,fps=24');
      expect(filterGraph).toContain('scale=1920:1080');
      expect(filterGraph).toContain('negate=enable=');
      expect(filterGraph).toContain('sidechaincompress');
      expect(filterGraph).toContain('loudnorm=I=-14:TP=-1.5:LRA=11');
      expect(cmd.args).toContain('-movflags');
      expect(cmd.args).toContain('+faststart');
      expect(cmd.args).toContain('yuv420p');
      expect(cmd.args).toContain('24');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
