import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { createPlanner } from './server/aiPlanner';
import { fetchAllowlistedMedia, searchStockMedia } from './server/mediaProxy';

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

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: 'novacut-v1-webcodecs',
      plannerConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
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
