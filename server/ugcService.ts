/**
 * Server-side MUAPI UGC Generation & Webhook Service
 * Adapted from Anil-matcha/Open-AI-UGC (MIT License) with added:
 * - Server-only API key isolation
 * - Webhook HMAC/token verification & duplicate-callback idempotency
 * - Strict capability validation & job lifecycle state machine
 */
import crypto from 'crypto';
import {
  UGC_MODEL_REGISTRY,
  UgcGenerateRequestSchema,
  type UgcGenerationJob,
  type UgcJobStatus,
} from '../src/schemas/ugc';

export interface MuapiConfig {
  apiKey?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  fetchImpl?: typeof fetch;
}

const TERMINAL_STATUSES = new Set<UgcJobStatus>(['completed', 'failed', 'cancelled']);

export class UgcJobManager {
  private jobs = new Map<string, UgcGenerationJob>();
  private providerToJobId = new Map<string, string>();
  private processedWebhookEvents = new Set<string>();

  constructor(private readonly config: MuapiConfig) {}

  private getApiKey(): string {
    const key = (this.config.apiKey || '').trim();
    if (!key) {
      throw new UgcServiceError(
        503,
        'UGC_PROVIDER_NOT_CONFIGURED',
        'MUAPI_API_KEY (or UGC_API_KEY) is not configured on the server.'
      );
    }
    return key;
  }

  private getFetch(): typeof fetch {
    return this.config.fetchImpl || fetch;
  }

  listJobs(): UgcGenerationJob[] {
    return Array.from(this.jobs.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  getJob(jobId: string): UgcGenerationJob | undefined {
    return this.jobs.get(jobId);
  }

  async uploadReferenceImage(fileBuffer: Buffer, fileName: string, mimeType: string): Promise<{ url: string; fileId?: string }> {
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(mimeType)) {
      throw new UgcServiceError(400, 'INVALID_IMAGE_TYPE', 'Only PNG, JPEG, or WebP images are supported.');
    }
    if (fileBuffer.byteLength > 10 * 1024 * 1024) {
      throw new UgcServiceError(413, 'FILE_TOO_LARGE', 'Reference image exceeds 10 MB limit.');
    }

    const apiKey = this.getApiKey();
    const formData = new FormData();
    formData.append('file', new Blob([new Uint8Array(fileBuffer)], { type: mimeType }), fileName);

    const resp = await this.getFetch()('https://api.muapi.ai/api/v1/upload_file', {
      method: 'POST',
      headers: { 'x-api-key': apiKey },
      body: formData,
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new UgcServiceError(resp.status === 429 ? 429 : 502, 'MUAPI_UPLOAD_FAILED', `MUAPI upload failed (${resp.status}): ${text.slice(0, 200)}`);
    }

    const data = (await resp.json()) as { url?: string; file_id?: string };
    if (!data.url) {
      throw new UgcServiceError(502, 'MUAPI_UPLOAD_INVALID', 'MUAPI upload response missing URL.');
    }
    return { url: data.url, fileId: data.file_id };
  }

  async submitJob(rawInput: unknown): Promise<UgcGenerationJob> {
    const parsed = UgcGenerateRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new UgcServiceError(400, 'INVALID_UGC_REQUEST', parsed.error.issues.map((i) => i.message).join('; '));
    }

    const req = parsed.data;
    const cap = UGC_MODEL_REGISTRY[req.modelId];
    const apiKey = this.getApiKey();

    const jobId = `ugc-${crypto.randomUUID().slice(0, 12)}`;
    const job: UgcGenerationJob = {
      id: jobId,
      projectId: req.projectId,
      modelId: req.modelId,
      prompt: req.prompt,
      variationStyle: req.variationStyle,
      aspectRatio: req.aspectRatio,
      resolution: req.resolution,
      durationSec: req.durationSec,
      mode: req.mode || cap.defaultExtraMode,
      referenceAssets: req.referenceAssets,
      keepOriginalAudio: req.keepOriginalAudio,
      status: 'draft',
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(jobId, job);

    const imageUrls = req.referenceAssets
      .map((a) => a.remoteUrl)
      .filter((u): u is string => Boolean(u));

    const payload: Record<string, unknown> = {
      prompt: req.prompt,
      aspect_ratio: req.aspectRatio,
      resolution: req.resolution,
      duration: req.durationSec,
    };
    if (job.mode) payload.mode = job.mode;
    if (imageUrls.length > 0) {
      payload.images_list = imageUrls;
      payload.image_url = imageUrls[0];
    }
    if (this.config.webhookUrl) {
      payload.webhook_url = `${this.config.webhookUrl.replace(/\/$/, '')}/api/ugc/webhook/muapi`;
    }

    job.status = 'submitted';

    const resp = await this.getFetch()(cap.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      job.status = 'failed';
      job.completedAt = new Date().toISOString();
      if (resp.status === 429) {
        job.error = 'Provider rate limit exceeded. Retry shortly.';
        throw new UgcServiceError(429, 'RATE_LIMITED', job.error);
      }
      if (resp.status === 402 || /credit|balance|insufficient/i.test(errText)) {
        job.error = 'Insufficient provider credits or balance.';
        throw new UgcServiceError(402, 'INSUFFICIENT_CREDITS', job.error);
      }
      job.error = `Provider error (${resp.status}): ${errText.slice(0, 200)}`;
      throw new UgcServiceError(502, 'MUAPI_GENERATE_FAILED', job.error);
    }

    const data = (await resp.json()) as { request_id?: string; id?: string };
    const providerJobId = data.request_id || data.id;
    if (!providerJobId) {
      job.status = 'failed';
      job.completedAt = new Date().toISOString();
      job.error = 'Provider did not return a request_id.';
      throw new UgcServiceError(502, 'MISSING_PROVIDER_JOB_ID', job.error);
    }

    job.providerJobId = providerJobId;
    job.status = 'processing';
    this.providerToJobId.set(providerJobId, jobId);
    return job;
  }

  async pollJob(jobId: string): Promise<UgcGenerationJob> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new UgcServiceError(404, 'JOB_NOT_FOUND', `UGC job ${jobId} not found.`);
    }
    if (TERMINAL_STATUSES.has(job.status) || !job.providerJobId) {
      return job;
    }

    const apiKey = this.getApiKey();
    const resp = await this.getFetch()(
      `https://api.muapi.ai/api/v1/predictions/${encodeURIComponent(job.providerJobId)}/result`,
      {
        method: 'GET',
        headers: { 'x-api-key': apiKey },
      }
    );

    if (!resp.ok) {
      return job;
    }

    const data = (await resp.json()) as {
      status?: string;
      outputs?: string[];
      error?: string;
    };
    this.applyProviderUpdate(job, data);
    return job;
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    const secret = (this.config.webhookSecret || '').trim();
    if (!secret) {
      return true; // Allow when no secret configured in local dev; enforce when set
    }
    if (!signatureHeader) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const provided = signatureHeader.replace(/^sha256=/i, '').trim();
    if (expected.length !== provided.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
  }

  processWebhook(payload: {
    id?: string;
    request_id?: string;
    status?: string;
    outputs?: string[];
    error?: string;
  }): { duplicate: boolean; job: UgcGenerationJob } {
    const providerJobId = payload.id || payload.request_id;
    if (!providerJobId) {
      throw new UgcServiceError(400, 'MISSING_REQUEST_ID', 'Webhook payload missing id/request_id.');
    }
    const jobId = this.providerToJobId.get(providerJobId);
    const job = jobId ? this.jobs.get(jobId) : undefined;
    if (!job) {
      throw new UgcServiceError(404, 'JOB_NOT_FOUND', `No UGC job mapped to ${providerJobId}.`);
    }

    const eventKey = `${providerJobId}:${payload.status || ''}:${(payload.outputs || [])[0] || ''}`;
    if (TERMINAL_STATUSES.has(job.status) || this.processedWebhookEvents.has(eventKey)) {
      return { duplicate: true, job };
    }

    this.processedWebhookEvents.add(eventKey);
    this.applyProviderUpdate(job, payload);
    return { duplicate: false, job };
  }

  cancelJob(jobId: string): UgcGenerationJob {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new UgcServiceError(404, 'JOB_NOT_FOUND', `UGC job ${jobId} not found.`);
    }
    if (!TERMINAL_STATUSES.has(job.status)) {
      job.status = 'cancelled';
      job.completedAt = new Date().toISOString();
    }
    return job;
  }

  private applyProviderUpdate(
    job: UgcGenerationJob,
    data: { status?: string; outputs?: string[]; error?: string }
  ): void {
    if (data.status === 'failed' || (data.error && data.error.trim().length > 0)) {
      job.status = 'failed';
      job.error = data.error || 'Provider generation failed.';
      job.completedAt = new Date().toISOString();
      return;
    }

    if (data.status === 'completed' || (data.outputs && data.outputs.length > 0)) {
      const rawUrl = data.outputs?.[0];
      if (rawUrl && /^https:\/\/[a-z0-9.-]+/i.test(rawUrl)) {
        job.outputVideoUrl = rawUrl;
        job.proxyVideoUrl = `/api/media/proxy?url=${encodeURIComponent(rawUrl)}`;
      }
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
    }
  }
}

export class UgcServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}
