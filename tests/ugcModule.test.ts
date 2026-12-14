import crypto from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  UGC_MODEL_REGISTRY,
  UgcGenerateRequestSchema,
} from '../src/schemas/ugc';
import { StoryboardPlanSchema } from '../src/schemas/storyboard';
import { UgcJobManager, UgcServiceError } from '../server/ugcService';
import { validateProxyUrl } from '../server/mediaProxy';

describe('UGC Model Capability Registry & Validation', () => {
  it('exposes verified models from Open-AI-UGC with distinct capabilities', () => {
    expect(Object.keys(UGC_MODEL_REGISTRY)).toEqual([
      'veo-3-1',
      'seedance-2',
      'grok-video',
      'happy-horse',
    ]);
    expect(UGC_MODEL_REGISTRY['veo-3-1'].durationSpec).toEqual({
      kind: 'fixed',
      options: [8],
      default: 8,
    });
    expect(UGC_MODEL_REGISTRY['grok-video'].extraModes).toEqual(['fun', 'normal', 'spicy']);
  });

  it('rejects unsupported duration or aspectRatio for Veo 3.1', () => {
    const bad = UgcGenerateRequestSchema.safeParse({
      modelId: 'veo-3-1',
      prompt: 'Presenter demonstrating @image1 in a studio.',
      aspectRatio: '1:1', // Veo 3.1 only supports 16:9 and 9:16
      resolution: '1080p',
      durationSec: 5, // Veo 3.1 requires fixed 8s
    });
    expect(bad.success).toBe(false);
  });

  it('allows up to 7 reference images with @image1..@image7 tags', () => {
    const refs = Array.from({ length: 7 }, (_, i) => ({
      id: `r-${i}`,
      role: 'product' as const,
      tag: `@image${i + 1}`,
      fileName: `ref${i + 1}.png`,
    }));
    const ok = UgcGenerateRequestSchema.safeParse({
      modelId: 'seedance-2',
      prompt: 'Actor using @image1 and @image7 in modern office.',
      aspectRatio: '16:9',
      resolution: '720p',
      durationSec: 6,
      referenceAssets: refs,
    });
    expect(ok.success).toBe(true);
  });
});

describe('UgcJobManager lifecycle, errors, and webhook security', () => {
  it('submits a job, polls to completion, and generates allowlisted proxy URL', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ request_id: 'mu-req-123' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'completed',
            outputs: ['https://cdn.muapi.ai/videos/out-123.mp4'],
          }),
          { status: 200 }
        )
      );

    const mgr = new UgcJobManager({ apiKey: 'test-key', fetchImpl: mockFetch });
    const job = await mgr.submitJob({
      modelId: 'veo-3-1',
      prompt: 'Presenter explaining Tarkaya workspace.',
      aspectRatio: '16:9',
      resolution: '720p',
      durationSec: 8,
    });
    expect(job.status).toBe('processing');
    expect(job.providerJobId).toBe('mu-req-123');

    const completed = await mgr.pollJob(job.id);
    expect(completed.status).toBe('completed');
    expect(completed.proxyVideoUrl).toBe(
      '/api/media/proxy?url=https%3A%2F%2Fcdn.muapi.ai%2Fvideos%2Fout-123.mp4'
    );

    // Verify media proxy allows cdn.muapi.ai
    const proxyCheck = validateProxyUrl('https://cdn.muapi.ai/videos/out-123.mp4');
    expect(proxyCheck.ok).toBe(true);

    // Verify imported clip passes NovaCut StoryboardPlanSchema
    const plan = StoryboardPlanSchema.safeParse({
      version: '1.0',
      title: 'UGC Ad',
      aspectRatio: '16:9',
      targetDurationSec: 8,
      scenes: [
        {
          id: 'ugc-1',
          index: 0,
          minDurationSec: 8,
          narration: 'AI UGC clip audio active.',
          visualMode: 'stock_broll',
          visualQuery: 'UGC ad',
          visualElements: ['UGC Clip'],
          transitionIn: 'cut',
          moodPhase: 'hook',
          selectedStockUrl: completed.proxyVideoUrl,
          selectedStockKind: 'video',
        },
      ],
      audioArc: [{ phase: 'hook', baseLoop: 'BL-02' }],
    });
    expect(plan.success).toBe(true);
  });

  it('handles missing API key, rate limits (429), and insufficient credits (402)', async () => {
    const noKeyMgr = new UgcJobManager({ apiKey: '' });
    await expect(
      noKeyMgr.submitJob({
        modelId: 'veo-3-1',
        prompt: 'Test prompt here.',
        aspectRatio: '16:9',
        resolution: '720p',
        durationSec: 8,
      })
    ).rejects.toMatchObject({ code: 'UGC_PROVIDER_NOT_CONFIGURED' });

    const rateFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }))
      .mockResolvedValueOnce(new Response('Insufficient credits', { status: 402 }));

    const mgr = new UgcJobManager({ apiKey: 'test-key', fetchImpl: rateFetch });
    await expect(
      mgr.submitJob({
        modelId: 'veo-3-1',
        prompt: 'Test prompt rate limit.',
        aspectRatio: '16:9',
        resolution: '720p',
        durationSec: 8,
      })
    ).rejects.toBeInstanceOf(UgcServiceError);

    await expect(
      mgr.submitJob({
        modelId: 'veo-3-1',
        prompt: 'Test prompt credits.',
        aspectRatio: '16:9',
        resolution: '720p',
        durationSec: 8,
      })
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
  });

  it('validates webhook HMAC signatures, rejects duplicates, and supports cancel/failed', async () => {
    const secret = 'whsec_test_123';
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ request_id: 'mu-req-wh' }), { status: 200 })
    );

    const mgr = new UgcJobManager({
      apiKey: 'test-key',
      webhookSecret: secret,
      fetchImpl: mockFetch,
    });

    const job = await mgr.submitJob({
      modelId: 'happy-horse',
      prompt: 'Product demo clip.',
      aspectRatio: '16:9',
      resolution: '720p',
      durationSec: 5,
    });

    const payload = {
      request_id: 'mu-req-wh',
      status: 'completed',
      outputs: ['https://cdn.muapi.ai/videos/wh.mp4'],
    };
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');

    expect(mgr.verifyWebhookSignature(raw, 'bad-sig')).toBe(false);
    expect(mgr.verifyWebhookSignature(raw, `sha256=${sig}`)).toBe(true);

    const first = mgr.processWebhook(payload);
    expect(first.duplicate).toBe(false);
    expect(first.job.status).toBe('completed');

    // Duplicate callback prevented
    const second = mgr.processWebhook(payload);
    expect(second.duplicate).toBe(true);
    expect(second.job.id).toBe(job.id);

    // Cancel flow
    const job2 = await mgr.submitJob({
      modelId: 'happy-horse',
      prompt: 'Another demo clip.',
      aspectRatio: '16:9',
      resolution: '720p',
      durationSec: 5,
    });
    const cancelled = mgr.cancelJob(job2.id);
    expect(cancelled.status).toBe('cancelled');
  });
});
