import {
  BusinessDnaSchema,
  PlanRequest,
  PlanRequestSchema,
  StoryboardPlan,
  StoryboardPlanSchema,
  type BusinessDna,
} from '../schemas/storyboard';
import type { StockAsset } from '../types';

export interface PlanResponse {
  plan: StoryboardPlan;
  provider: 'gemini' | 'gemini-repaired' | 'groq';
}

export async function generateStoryboardPlan(
  request: PlanRequest,
  signal?: AbortSignal
): Promise<PlanResponse> {
  const validatedReq = PlanRequestSchema.parse(request);

  const res = await fetch('/api/plan', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validatedReq),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    plan?: unknown;
    provider?: PlanResponse['provider'];
    error?: string;
    details?: string[];
  };

  if (!res.ok) {
    const detailText = payload.details?.length ? ` (${payload.details[0]})` : '';
    throw new Error(`${payload.error || `Planner failed (${res.status})`}${detailText}`);
  }

  const plan = StoryboardPlanSchema.parse(payload.plan);
  return {
    plan,
    provider: payload.provider || 'gemini',
  };
}

export async function searchStockAssets(
  query: string,
  aspectRatio: '16:9' | '9:16',
  signal?: AbortSignal
): Promise<StockAsset[]> {
  const params = new URLSearchParams({ q: query, aspectRatio });
  const res = await fetch(`/api/media/search?${params.toString()}`, { signal });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { assets?: StockAsset[] };
  return Array.isArray(data.assets) ? data.assets : [];
}

export async function extractBrandDnaApi(
  url: string,
  signal?: AbortSignal
): Promise<BusinessDna> {
  const res = await fetch('/api/brand/extract', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    brandDna?: unknown;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error || `Brand extraction failed (${res.status})`);
  }
  return BusinessDnaSchema.parse(payload.brandDna);
}

export async function extractSourceUrlApi(
  url: string,
  signal?: AbortSignal
): Promise<{ title: string; domain: string; text: string }> {
  const res = await fetch('/api/sources/extract', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    title?: string;
    domain?: string;
    text?: string;
    error?: string;
  };
  if (!res.ok || !payload.text) {
    throw new Error(payload.error || `Source extraction failed (${res.status})`);
  }
  return {
    title: payload.title || 'Web Source',
    domain: payload.domain || '',
    text: payload.text,
  };
}

export async function extractSourcePdfApi(
  file: File,
  signal?: AbortSignal
): Promise<string> {
  const res = await fetch('/api/sources/extract-pdf', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
  const payload = (await res.json().catch(() => ({}))) as {
    text?: string;
    error?: string;
  };
  if (!res.ok || !payload.text) {
    throw new Error(payload.error || `PDF extraction failed (${res.status})`);
  }
  return payload.text;
}

export async function generateStudioBackdropApi(
  prompt: string,
  aspectRatio: '1:1' | '4:5' | '9:16' | '16:9',
  signal?: AbortSignal
): Promise<string> {
  const res = await fetch('/api/media/generate-image', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, aspectRatio }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    dataUrl?: string;
    error?: string;
  };
  if (!res.ok || !payload.dataUrl) {
    throw new Error(payload.error || `Backdrop generation failed (${res.status})`);
  }
  return payload.dataUrl;
}
