/**
 * Server-side ComfyUI Headless GPU Worker Service (Option A)
 * Mirrors server/ugcService.ts with:
 * - SSRF-safe host validation for COMFYUI_BASE_URL (loopback-only or explicit allowlist)
 * - In-memory job map (swappable to SQLite/Postgres in Phase 4)
 * - Reroll (+1 takeIndex), selectTake, cancel, retry logic & GPU-time telemetry
 * - Path-traversal-safe local asset storage & download caps
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ANIME_MODEL_REGISTRY,
  SubmitShotJobRequestSchema,
  type ShotRenderJob,
  type ShotRenderStatus,
} from '../src/schemas/animePipeline';
import { buildComfyWorkflow } from './comfyWorkflows/index';

export interface AnimeWorkerConfig {
  baseUrl?: string;
  apiKey?: string;
  allowedHosts?: string[];
  assetDir?: string;
  maxAssetBytes?: number;
  fetchImpl?: typeof fetch;
}

const TERMINAL_STATUSES = new Set<ShotRenderStatus>(['completed', 'failed', 'cancelled']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_UPLOAD_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_ASSET_MIME_PREFIXES = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'];
const SAFE_FILENAME_RX = /^[a-zA-Z0-9._-]+$/;

export class AnimeWorkerError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

/**
 * Validates COMFYUI_BASE_URL against SSRF rules:
 * - Only http:// or https://
 * - No embedded credentials
 * - Hostname must be loopback (local GPU dev) OR explicitly present in allowedHosts
 */
export function validateComfyBaseUrl(
  rawUrl: string | undefined,
  allowedHosts: string[] = []
): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'COMFYUI_BASE_URL is not configured.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'COMFYUI_BASE_URL is malformed.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'COMFYUI_BASE_URL must use http or https.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'COMFYUI_BASE_URL must not contain embedded credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  const normalizedAllow = new Set(allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean));
  if (!LOOPBACK_HOSTS.has(host) && !normalizedAllow.has(host)) {
    return {
      ok: false,
      reason: `Host "${host}" is not allowed. Use loopback (127.0.0.1/localhost) or add it to COMFYUI_ALLOWED_HOSTS.`,
    };
  }
  return { ok: true, url: parsed.toString().replace(/\/$/, '') };
}

/** Resolves a filename strictly inside assetDir, rejecting path traversal attempts. */
export function resolveSafeAssetPath(assetDir: string, filename: string): string {
  const cleaned = filename.trim();
  if (
    !cleaned ||
    cleaned.includes('..') ||
    cleaned.includes('/') ||
    cleaned.includes('\\') ||
    !SAFE_FILENAME_RX.test(cleaned)
  ) {
    throw new AnimeWorkerError(400, 'INVALID_ASSET_FILENAME', 'Invalid asset filename.');
  }
  const resolvedRoot = path.resolve(assetDir);
  const resolvedTarget = path.resolve(resolvedRoot, cleaned);
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new AnimeWorkerError(400, 'PATH_TRAVERSAL_BLOCKED', 'Path traversal is forbidden.');
  }
  return resolvedTarget;
}

export class AnimeWorkerManager {
  private jobs = new Map<string, ShotRenderJob>();
  private readonly assetDir: string;
  private readonly maxAssetBytes: number;
  private readonly allowedHosts: string[];

  constructor(private readonly config: AnimeWorkerConfig = {}) {
    this.assetDir = path.resolve(config.assetDir || './data/anime-assets');
    this.maxAssetBytes = config.maxAssetBytes ?? 100 * 1024 * 1024; // 100 MB cap
    this.allowedHosts = config.allowedHosts ?? [];
  }

  private getFetch(): typeof fetch {
    return this.config.fetchImpl || fetch;
  }

  private getBaseUrl(): string {
    const check = validateComfyBaseUrl(this.config.baseUrl, this.allowedHosts);
    if (!check.ok) {
      throw new AnimeWorkerError(503, 'COMFYUI_NOT_CONFIGURED', check.reason);
    }
    return check.url;
  }

  private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    const apiKey = (this.config.apiKey || '').trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  private ensureAssetDir(): void {
    fs.mkdirSync(this.assetDir, { recursive: true });
  }

  getAssetDir(): string {
    return this.assetDir;
  }

  getAssetFilePath(filename: string): string {
    return resolveSafeAssetPath(this.assetDir, filename);
  }

  isConfigured(): boolean {
    return validateComfyBaseUrl(this.config.baseUrl, this.allowedHosts).ok;
  }

  async checkConnectivity(): Promise<{
    configured: boolean;
    connected: boolean;
    baseUrl?: string;
    gpuName?: string;
    vramTotalGb?: number;
    error?: string;
  }> {
    const check = validateComfyBaseUrl(this.config.baseUrl, this.allowedHosts);
    if (!check.ok) {
      return { configured: false, connected: false, error: check.reason };
    }
    try {
      const resp = await this.getFetch()(`${check.url}/system_stats`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!resp.ok) {
        return {
          configured: true,
          connected: false,
          baseUrl: check.url,
          error: `ComfyUI returned HTTP ${resp.status}`,
        };
      }
      const data = (await resp.json().catch(() => ({}))) as {
        devices?: Array<{ name?: string; vram_total?: number }>;
      };
      const dev = data.devices?.[0];
      return {
        configured: true,
        connected: true,
        baseUrl: check.url,
        gpuName: dev?.name,
        vramTotalGb: dev?.vram_total ? Math.round((dev.vram_total / 1024 ** 3) * 10) / 10 : undefined,
      };
    } catch (err: unknown) {
      return {
        configured: true,
        connected: false,
        baseUrl: check.url,
        error: err instanceof Error ? err.message : 'Unable to reach ComfyUI worker',
      };
    }
  }

  listJobs(sceneId?: string): ShotRenderJob[] {
    const all = Array.from(this.jobs.values());
    const filtered = sceneId ? all.filter((j) => j.sceneId === sceneId) : all;
    return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getJob(jobId: string): ShotRenderJob | undefined {
    return this.jobs.get(jobId);
  }

  async uploadCharacterImage(
    fileBuffer: Buffer,
    fileName: string,
    mimeType: string
  ): Promise<{ filename: string; url: string; sizeBytes: number }> {
    if (!ALLOWED_UPLOAD_MIME.has(mimeType)) {
      throw new AnimeWorkerError(400, 'INVALID_IMAGE_TYPE', 'Only PNG, JPEG, or WebP images are supported.');
    }
    if (fileBuffer.byteLength === 0 || fileBuffer.byteLength > 10 * 1024 * 1024) {
      throw new AnimeWorkerError(413, 'FILE_TOO_LARGE', 'Character reference image must be between 1 byte and 10 MB.');
    }

    this.ensureAssetDir();
    const ext = mimeType === 'image/jpeg' ? '.jpg' : mimeType === 'image/webp' ? '.webp' : '.png';
    const base = path
      .basename(fileName, path.extname(fileName))
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40) || 'char';
    const safeName = `char_${base}_${crypto.randomUUID().slice(0, 8)}${ext}`;
    const targetPath = resolveSafeAssetPath(this.assetDir, safeName);
    fs.writeFileSync(targetPath, fileBuffer);

    // Best-effort upload to ComfyUI /upload/image when worker is configured
    if (this.isConfigured()) {
      try {
        const baseUrl = this.getBaseUrl();
        const formData = new FormData();
        formData.append('image', new Blob([new Uint8Array(fileBuffer)], { type: mimeType }), safeName);
        await this.getFetch()(`${baseUrl}/upload/image`, {
          method: 'POST',
          headers: this.buildHeaders(),
          body: formData,
        });
      } catch {
        // Non-fatal: local copy is still saved in ANIME_ASSET_DIR
      }
    }

    return {
      filename: safeName,
      url: `/api/anime/assets/${encodeURIComponent(safeName)}`,
      sizeBytes: fileBuffer.byteLength,
    };
  }

  private nextTakeIndex(sceneId: string, stage: ShotRenderJob['stage']): number {
    let max = 0;
    for (const j of this.jobs.values()) {
      if (j.sceneId === sceneId && j.stage === stage && j.takeIndex > max) {
        max = j.takeIndex;
      }
    }
    return max + 1;
  }

  async submitJob(rawInput: unknown): Promise<ShotRenderJob> {
    const parsed = SubmitShotJobRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AnimeWorkerError(
        400,
        'INVALID_ANIME_JOB',
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      );
    }

    const req = parsed.data;
    const spec = ANIME_MODEL_REGISTRY[req.modelId];
    if (!spec.defaultCommercialSafe && !req.allowRestrictedModel) {
      throw new AnimeWorkerError(
        403,
        'RESTRICTED_MODEL_DISABLED',
        spec.licenseWarning || `${spec.name} requires explicit opt-in.`
      );
    }

    const baseUrl = this.getBaseUrl();
    const seed = req.seed ?? crypto.randomInt(0, 2_147_483_647);
    const takeIndex = this.nextTakeIndex(req.sceneId, req.stage);
    const jobId = `shot-${crypto.randomUUID().slice(0, 12)}`;

    const job: ShotRenderJob = {
      id: jobId,
      sceneId: req.sceneId,
      stage: req.stage,
      modelId: req.modelId,
      status: 'queued',
      seed,
      takeIndex,
      isSelectedTake: false,
      prompt: req.prompt,
      negativePrompt: req.negativePrompt,
      width: req.width,
      height: req.height,
      frameCount: req.frameCount,
      steps: req.steps,
      loraName: req.loraName,
      loraStrength: req.loraStrength,
      startFrameUrl: req.startFrameUrl,
      endFrameUrl: req.endFrameUrl,
      poseGuideUrl: req.poseGuideUrl,
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(jobId, job);

    const workflow = buildComfyWorkflow(req.stage, {
      modelId: req.modelId,
      prompt: req.prompt,
      negativePrompt: req.negativePrompt,
      seed,
      width: req.width,
      height: req.height,
      frameCount: req.frameCount,
      steps: req.steps,
      loraName: req.loraName,
      loraStrength: req.loraStrength,
      startFrameImage: req.startFrameUrl,
      endFrameImage: req.endFrameUrl,
      poseGuideImage: req.poseGuideUrl,
      filenamePrefix: `novacut_${req.sceneId}_t${takeIndex}`,
    });

    let lastError = 'Failed to submit job to ComfyUI.';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await this.getFetch()(`${baseUrl}/prompt`, {
          method: 'POST',
          headers: this.buildHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ prompt: workflow, client_id: 'novacut-ai' }),
        });
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          lastError = `ComfyUI /prompt error (${resp.status}): ${text.slice(0, 200)}`;
          if (resp.status >= 400 && resp.status < 500) break;
          continue;
        }
        const data = (await resp.json()) as { prompt_id?: string };
        if (!data.prompt_id) {
          lastError = 'ComfyUI /prompt did not return prompt_id.';
          break;
        }
        job.comfyPromptId = data.prompt_id;
        job.status = 'running';
        return job;
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : 'Network error submitting to ComfyUI.';
      }
    }

    job.status = 'failed';
    job.error = lastError;
    job.completedAt = new Date().toISOString();
    throw new AnimeWorkerError(502, 'COMFYUI_SUBMIT_FAILED', lastError);
  }

  async pollJob(jobId: string): Promise<ShotRenderJob> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AnimeWorkerError(404, 'JOB_NOT_FOUND', `Shot job ${jobId} not found.`);
    }
    if (TERMINAL_STATUSES.has(job.status) || !job.comfyPromptId) {
      return job;
    }

    const baseUrl = this.getBaseUrl();
    const resp = await this.getFetch()(
      `${baseUrl}/history/${encodeURIComponent(job.comfyPromptId)}`,
      { method: 'GET', headers: this.buildHeaders() }
    );
    if (!resp.ok) {
      return job;
    }

    const history = (await resp.json()) as Record<
      string,
      {
        status?: { status_str?: string; completed?: boolean; messages?: unknown[] };
        outputs?: Record<
          string,
          {
            images?: Array<{ filename: string; subfolder?: string; type?: string }>;
            gifs?: Array<{ filename: string; subfolder?: string; type?: string }>;
            videos?: Array<{ filename: string; subfolder?: string; type?: string }>;
          }
        >;
      }
    >;

    const entry = history[job.comfyPromptId];
    if (!entry) return job;

    if (entry.status?.status_str === 'error') {
      job.status = 'failed';
      job.error = 'ComfyUI execution failed.';
      job.completedAt = new Date().toISOString();
      return job;
    }

    const outputs = entry.outputs || {};
    let artifact: { filename: string; subfolder?: string; type?: string } | undefined;
    for (const nodeOut of Object.values(outputs)) {
      artifact = nodeOut.videos?.[0] || nodeOut.gifs?.[0] || nodeOut.images?.[0];
      if (artifact?.filename) break;
    }

    if (artifact?.filename || entry.status?.completed) {
      if (artifact?.filename) {
        const localFile = await this.downloadArtifact(baseUrl, artifact, job.id);
        job.outputUrl = `/api/anime/assets/${encodeURIComponent(localFile)}`;
      }
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      job.gpuTimeSec = Math.max(
        0,
        Math.round(((Date.parse(job.completedAt) - Date.parse(job.createdAt)) / 1000) * 10) / 10
      );
    }

    return job;
  }

  private async downloadArtifact(
    baseUrl: string,
    artifact: { filename: string; subfolder?: string; type?: string },
    jobId: string
  ): Promise<string> {
    const query = new URLSearchParams({
      filename: artifact.filename,
      subfolder: artifact.subfolder || '',
      type: artifact.type || 'output',
    });
    const resp = await this.getFetch()(`${baseUrl}/view?${query.toString()}`, {
      method: 'GET',
      headers: this.buildHeaders(),
    });
    if (!resp.ok) {
      throw new AnimeWorkerError(502, 'COMFYUI_VIEW_FAILED', `Failed to fetch artifact (${resp.status}).`);
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType && !ALLOWED_ASSET_MIME_PREFIXES.some((p) => contentType.startsWith(p))) {
      throw new AnimeWorkerError(415, 'UNSUPPORTED_ARTIFACT_TYPE', `Unsupported artifact content-type: ${contentType}`);
    }

    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength > this.maxAssetBytes) {
      throw new AnimeWorkerError(413, 'ARTIFACT_TOO_LARGE', 'Generated artifact exceeds maximum size cap.');
    }

    this.ensureAssetDir();
    const ext = path.extname(artifact.filename).replace(/[^a-zA-Z0-9.]/g, '') || '.mp4';
    const localName = `${jobId}${ext}`;
    const targetPath = resolveSafeAssetPath(this.assetDir, localName);
    fs.writeFileSync(targetPath, buf);
    return localName;
  }

  async rerollTake(jobId: string): Promise<ShotRenderJob> {
    const prev = this.jobs.get(jobId);
    if (!prev) {
      throw new AnimeWorkerError(404, 'JOB_NOT_FOUND', `Shot job ${jobId} not found.`);
    }
    return this.submitJob({
      sceneId: prev.sceneId,
      stage: prev.stage,
      modelId: prev.modelId,
      prompt: prev.prompt || 'anime shot',
      negativePrompt: prev.negativePrompt,
      width: prev.width,
      height: prev.height,
      frameCount: prev.frameCount,
      steps: prev.steps,
      loraName: prev.loraName,
      loraStrength: prev.loraStrength,
      startFrameUrl: prev.startFrameUrl,
      endFrameUrl: prev.endFrameUrl,
      poseGuideUrl: prev.poseGuideUrl,
      allowRestrictedModel: !ANIME_MODEL_REGISTRY[prev.modelId].defaultCommercialSafe,
    });
  }

  selectTake(jobId: string): ShotRenderJob {
    const target = this.jobs.get(jobId);
    if (!target) {
      throw new AnimeWorkerError(404, 'JOB_NOT_FOUND', `Shot job ${jobId} not found.`);
    }
    for (const j of this.jobs.values()) {
      if (j.sceneId === target.sceneId && j.stage === target.stage) {
        j.isSelectedTake = j.id === target.id;
      }
    }
    return target;
  }

  cancelJob(jobId: string): ShotRenderJob {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new AnimeWorkerError(404, 'JOB_NOT_FOUND', `Shot job ${jobId} not found.`);
    }
    if (!TERMINAL_STATUSES.has(job.status)) {
      job.status = 'cancelled';
      job.completedAt = new Date().toISOString();
    }
    return job;
  }
}
