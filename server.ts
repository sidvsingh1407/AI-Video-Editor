import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { createPlanner } from './server/aiPlanner';
import { fetchAllowlistedMedia, searchStockMedia } from './server/mediaProxy';
import { extractBusinessDnaFromUrl } from './server/brandExtractor';
import { extractSourceFromUrl, extractTextFromPdfBuffer } from './server/sourceExtractor';
import { generateStudioBackdropImage } from './server/imageGenerator';
import { UgcJobManager, UgcServiceError } from './server/ugcService';
import { UGC_MODEL_REGISTRY } from './src/schemas/ugc';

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

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: 'novacut-v1-webcodecs',
      plannerConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
      ugcConfigured: Boolean((process.env.MUAPI_API_KEY || process.env.UGC_API_KEY || '').trim()),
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
