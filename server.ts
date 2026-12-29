import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { createPlanner } from './server/aiPlanner';
import { fetchAllowlistedMedia, searchStockMedia } from './server/mediaProxy';
import { extractBusinessDnaFromUrl } from './server/brandExtractor';
import { extractSourceFromUrl, extractTextFromPdfBuffer } from './server/sourceExtractor';
import { generateStudioBackdropImage } from './server/imageGenerator';
import { UgcJobManager, UgcServiceError } from './server/ugcService';
import { UGC_MODEL_REGISTRY } from './src/schemas/ugc';
import { AnimeWorkerManager, AnimeWorkerError } from './server/animeWorkerService';
import {
  buildFfmpegAssembleCommand,
  executeFfmpegAssemble,
  resolveYoutubeProfile,
  runVideoQa,
} from './server/ffmpegAssembler';
import { ANIME_MODEL_REGISTRY, AssembleMasterRequestSchema } from './src/schemas/animePipeline';

function createSimpleRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now > entry.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    }
    entry.count += 1;
    next();
  };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '250kb' }));

  const planner = createPlanner({
    geminiApiKey: process.env.GEMINI_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
  });

  const planRateLimiter = createSimpleRateLimiter(20, 60_000);
  const mediaRateLimiter = createSimpleRateLimiter(60, 60_000);

  app.post('/api/plan', planRateLimiter, async (req, res) => {
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const result = await planner.planStoryboard(req.body, controller.signal);
    if (!result.ok) {
      res.status(result.status).json({
        code: result.code,
        error: result.error,
        details: result.details,
      });
      return;
    }

    res.json({
      plan: result.plan,
      provider: result.provider,
    });
  });

  app.post('/api/media/generate-image', planRateLimiter, async (req, res) => {
    const body = (req.body || {}) as { prompt?: string; aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9' };
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const result = await generateStudioBackdropImage({
      geminiApiKey: process.env.GEMINI_API_KEY,
      prompt: String(body.prompt || ''),
      aspectRatio: body.aspectRatio,
      signal: controller.signal,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ dataUrl: result.dataUrl });
  });

  app.get('/api/media/search', mediaRateLimiter, async (req, res) => {
    const q = String(req.query.q || '').trim();
    const aspectRatio = req.query.aspectRatio === '9:16' ? '9:16' : '16:9';
    if (!q) {
      res.status(400).json({ error: 'Query parameter q is required' });
      return;
    }

    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const assets = await searchStockMedia(q, {
      coverrApiKey: process.env.COVERR_API_KEY,
      aspectRatio,
      signal: controller.signal,
    });

    res.json({ assets });
  });

  app.get('/api/media/proxy', mediaRateLimiter, async (req, res) => {
    const rawUrl = String(req.query.url || '');
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const fetched = await fetchAllowlistedMedia(rawUrl, controller.signal);
      if (!fetched.ok) {
        res.status(fetched.status).json({ error: fetched.error });
        return;
      }

      res.setHeader('Content-Type', fetched.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(fetched.buffer);
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Media proxy fetch failed',
      });
    }
  });

  app.post('/api/brand/extract', mediaRateLimiter, async (req, res) => {
    const rawUrl = String((req.body as { url?: unknown })?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Website url is required' });
      return;
    }
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const result = await extractBusinessDnaFromUrl(rawUrl, controller.signal);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ brandDna: result.brandDna });
  });

  app.post('/api/sources/extract', mediaRateLimiter, async (req, res) => {
    const rawUrl = String((req.body as { url?: unknown })?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Source url is required' });
      return;
    }
    const controller = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    const result = await extractSourceFromUrl(rawUrl, controller.signal);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      title: result.title,
      domain: result.domain,
      text: result.text,
    });
  });

  app.post(
    '/api/sources/extract-pdf',
    mediaRateLimiter,
    express.raw({ type: 'application/pdf', limit: '10mb' }),
    (req, res) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length < 16) {
        res.status(400).json({ error: 'Valid PDF binary body is required' });
        return;
      }
      const text = extractTextFromPdfBuffer(buf);
      if (text.length < 20) {
        res.status(422).json({
          error: 'Could not extract readable text from this PDF (may be scanned images).',
        });
        return;
      }
      res.json({ text });
    }
  );

  const ugcManager = new UgcJobManager({
    apiKey: process.env.MUAPI_API_KEY || process.env.UGC_API_KEY,
    webhookUrl: process.env.WEBHOOK_URL,
    webhookSecret: process.env.MUAPI_WEBHOOK_SECRET,
  });

  app.get('/api/ugc/models', (_req, res) => {
    res.json({
      configured: Boolean((process.env.MUAPI_API_KEY || process.env.UGC_API_KEY || '').trim()),
      models: Object.values(UGC_MODEL_REGISTRY),
    });
  });

  app.post(
    '/api/ugc/upload',
    mediaRateLimiter,
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb' }),
    async (req, res) => {
      try {
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const fileName = String(req.headers['x-file-name'] || 'reference.png').slice(0, 120);
        const mimeType = String(req.headers['content-type'] || 'image/png').split(';')[0].trim();
        const uploaded = await ugcManager.uploadReferenceImage(buf, fileName, mimeType);
        res.json(uploaded);
      } catch (err) {
        if (err instanceof UgcServiceError) {
          res.status(err.statusCode).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: 'UGC image upload failed' });
      }
    }
  );

  app.post('/api/ugc/generate', planRateLimiter, async (req, res) => {
    try {
      const job = await ugcManager.submitJob(req.body);
      res.status(201).json({ job });
    } catch (err) {
      if (err instanceof UgcServiceError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'UGC generation failed' });
    }
  });

  app.get('/api/ugc/jobs', (_req, res) => {
    res.json({ jobs: ugcManager.listJobs() });
  });

  app.get('/api/ugc/jobs/:id', mediaRateLimiter, async (req, res) => {
    try {
      const job = await ugcManager.pollJob(req.params.id);
      res.json({ job });
    } catch (err) {
      if (err instanceof UgcServiceError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to inspect UGC job' });
    }
  });

  app.post('/api/ugc/jobs/:id/cancel', (req, res) => {
    try {
      const job = ugcManager.cancelJob(req.params.id);
      res.json({ job });
    } catch (err) {
      if (err instanceof UgcServiceError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to cancel UGC job' });
    }
  });

  app.post('/api/ugc/webhook/muapi', (req, res) => {
    try {
      const rawBody = JSON.stringify(req.body || {});
      const sig = req.header('x-muapi-signature') || req.header('x-webhook-signature');
      if (!ugcManager.verifyWebhookSignature(rawBody, sig)) {
        res.status(401).json({ error: 'Invalid webhook signature' });
        return;
      }
      const outcome = ugcManager.processWebhook(req.body || {});
      res.json({ ok: true, duplicate: outcome.duplicate, job: outcome.job });
    } catch (err) {
      if (err instanceof UgcServiceError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Webhook processing error' });
    }
  });

  // Option A: Self-Hosted Open-Source Anime & 2D Animation Pipeline
  const animeWorker = new AnimeWorkerManager({
    baseUrl: process.env.COMFYUI_BASE_URL,
    apiKey: process.env.COMFYUI_API_KEY,
    allowedHosts: (process.env.COMFYUI_ALLOWED_HOSTS || '').split(',').filter(Boolean),
    assetDir: process.env.ANIME_ASSET_DIR || './data/anime-assets',
  });

  app.get('/api/anime/models', async (_req, res) => {
    const status = await animeWorker.checkConnectivity();
    res.json({
      ...status,
      models: Object.values(ANIME_MODEL_REGISTRY),
    });
  });

  app.post(
    '/api/anime/characters/upload',
    mediaRateLimiter,
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '10mb' }),
    async (req, res) => {
      try {
        const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const fileName = String(req.headers['x-file-name'] || 'character.png').slice(0, 120);
        const mimeType = String(req.headers['content-type'] || 'image/png').split(';')[0].trim();
        const uploaded = await animeWorker.uploadCharacterImage(buf, fileName, mimeType);
        res.status(201).json(uploaded);
      } catch (err) {
        if (err instanceof AnimeWorkerError) {
          res.status(err.statusCode).json({ code: err.code, error: err.message });
          return;
        }
        res.status(500).json({ error: 'Character turnaround upload failed' });
      }
    }
  );

  app.post('/api/anime/jobs', planRateLimiter, async (req, res) => {
    try {
      const job = await animeWorker.submitJob(req.body);
      res.status(201).json({ job });
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to submit anime render job' });
    }
  });

  app.get('/api/anime/jobs', (req, res) => {
    const sceneId = typeof req.query.sceneId === 'string' ? req.query.sceneId : undefined;
    res.json({ jobs: animeWorker.listJobs(sceneId) });
  });

  app.get('/api/anime/jobs/:id', mediaRateLimiter, async (req, res) => {
    try {
      const job = await animeWorker.pollJob(req.params.id);
      res.json({ job });
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to inspect anime render job' });
    }
  });

  app.post('/api/anime/jobs/:id/reroll', planRateLimiter, async (req, res) => {
    try {
      const job = await animeWorker.rerollTake(req.params.id);
      res.status(201).json({ job });
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to reroll take' });
    }
  });

  app.post('/api/anime/jobs/:id/select', (req, res) => {
    try {
      const job = animeWorker.selectTake(req.params.id);
      res.json({ job });
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to select take' });
    }
  });

  app.post('/api/anime/jobs/:id/cancel', (req, res) => {
    try {
      const job = animeWorker.cancelJob(req.params.id);
      res.json({ job });
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to cancel anime render job' });
    }
  });

  app.get('/api/anime/assets/:filename', mediaRateLimiter, (req, res) => {
    try {
      const filePath = animeWorker.getAssetFilePath(req.params.filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.sendFile(filePath);
    } catch (err) {
      if (err instanceof AnimeWorkerError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to stream anime asset' });
    }
  });

  app.post('/api/anime/assemble', planRateLimiter, async (req, res) => {
    const rawBody =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};
    const skipQaGate = rawBody.skipQaGate === true;
    const { skipQaGate: _ignoredSkipQaGate, ...assemblePayload } = rawBody;

    const parsed = AssembleMasterRequestSchema.safeParse(assemblePayload);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_ASSEMBLE_REQUEST',
        error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }
    try {
      const cmd = buildFfmpegAssembleCommand(parsed.data, {
        assetDir: animeWorker.getAssetDir(),
        ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
      });
      const result = await executeFfmpegAssemble(cmd);
      const expectedNarrationSec = parsed.data.shots.reduce(
        (sum, shot) => sum + (shot.durationSec ?? 0),
        0
      );
      const youtubeProfile = resolveYoutubeProfile(
        parsed.data.aspectRatio,
        parsed.data.resolution
      );

      let qa: Record<string, unknown>;
      try {
        qa = await runVideoQa(result.outputPath, {
          expectedNarrationSec,
          sceneCount: parsed.data.shots.length,
          youtubeProfile,
          pythonBin: process.env.PYTHON_BIN,
        });
      } catch (qaErr) {
        qa = {
          status: 'ERROR',
          error: qaErr instanceof Error ? qaErr.message : 'Failed to run video QA',
        };
      }

      const statusCode = qa.status === 'FAIL' && !skipQaGate ? 422 : 200;
      res.status(statusCode).json({
        outputFilename: result.outputFilename,
        outputPath: result.outputPath,
        sizeBytes: result.sizeBytes,
        qa,
        downloadUrl: `/api/anime/assets/${encodeURIComponent(result.outputFilename)}`,
        resolution: `${cmd.targetWidth}x${cmd.targetHeight}`,
        fps: 24,
      });
    } catch (err) {
      res.status(500).json({
        code: 'FFMPEG_ASSEMBLE_FAILED',
        error: err instanceof Error ? err.message : 'FFmpeg mastering failed',
      });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: 'novacut-v1-webcodecs',
      plannerConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
      ugcConfigured: Boolean((process.env.MUAPI_API_KEY || process.env.UGC_API_KEY || '').trim()),
      animeWorkerConfigured: animeWorker.isConfigured(),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NovaCut Server running on http://localhost:${PORT}`);
  });
}

startServer();
