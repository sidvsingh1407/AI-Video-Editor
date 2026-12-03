import {
  PlanRequest,
  PlanRequestSchema,
  StoryboardPlan,
  StoryboardPlanSchema,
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
