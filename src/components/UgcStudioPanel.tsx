import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  ImagePlus,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  UGC_MODEL_REGISTRY,
  UGC_VARIATION_LABELS,
  type UgcGenerationJob,
  type UgcModelId,
  type UgcReferenceAsset,
  type UgcReferenceRole,
  type UgcVariationStyle,
} from '../schemas/ugc';

interface UgcStudioPanelProps {
  projectId: string;
  onImportClipToTimeline: (clip: {
    title: string;
    prompt: string;
    proxyVideoUrl: string;
    durationSec: number;
    aspectRatio: '16:9' | '9:16';
    keepOriginalAudio: boolean;
  }) => void;
}

export function UgcStudioPanel({ projectId, onImportClipToTimeline }: UgcStudioPanelProps) {
  const [providerConfigured, setProviderConfigured] = useState<boolean | null>(null);
  const [brandDescription, setBrandDescription] = useState(
    'Tarkaya — The all-in-one workspace to build and govern AI.'
  );
  const [adObjective, setAdObjective] = useState('Drive free workspace signups from AI builders and COOs');
  const [variationStyle, setVariationStyle] = useState<UgcVariationStyle>('product_demo');
  const [scriptText, setScriptText] = useState(
    'Hook: AI is shipping fast, but spreadsheets cannot govern it.\nProduct: Meet Tarkaya — one deterministic workspace from intake to release gate.\nCTA: Start free at tarkaya.com.'
  );
  const [actorPrompt, setActorPrompt] = useState(
    'Confident presenter in a minimalist architectural studio demonstrating @image1 on screen with natural hand gestures, editorial lighting.'
  );
  const [modelId, setModelId] = useState<UgcModelId>('veo-3-1');
  const cap = UGC_MODEL_REGISTRY[modelId];

  const [aspectRatio, setAspectRatio] = useState<string>(cap.defaultAspectRatio);
  const [resolution, setResolution] = useState<string>(cap.defaultResolution);
  const [durationSec, setDurationSec] = useState<number>(cap.durationSpec.default);
  const [extraMode, setExtraMode] = useState<string>(cap.defaultExtraMode || '');
  const [keepOriginalAudio, setKeepOriginalAudio] = useState<boolean>(true);
  const [references, setReferences] = useState<UgcReferenceAsset[]>([]);
  const [jobs, setJobs] = useState<UgcGenerationJob[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchVariations, setBatchVariations] = useState<UgcVariationStyle[]>(['product_demo']);

  useEffect(() => {
    fetch('/api/ugc/models')
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => setProviderConfigured(Boolean(d.configured)))
      .catch(() => setProviderConfigured(false));

    fetch('/api/ugc/jobs')
      .then((r) => r.json())
      .then((d: { jobs?: UgcGenerationJob[] }) => {
        if (Array.isArray(d.jobs)) setJobs(d.jobs);
      })
      .catch(() => {});
  }, []);

  // Reset parameters cleanly when switching models
  useEffect(() => {
    const nextCap = UGC_MODEL_REGISTRY[modelId];
    setAspectRatio(nextCap.defaultAspectRatio);
    setResolution(nextCap.defaultResolution);
    setDurationSec(nextCap.durationSpec.default);
    setExtraMode(nextCap.defaultExtraMode || '');
  }, [modelId]);

  // Bounded polling for active jobs (stops after terminal state)
  useEffect(() => {
    const active = jobs.filter((j) => j.status === 'submitted' || j.status === 'processing');
    if (active.length === 0) return;
    const timer = setInterval(async () => {
      for (const job of active) {
        try {
          const resp = await fetch(`/api/ugc/jobs/${encodeURIComponent(job.id)}`);
          if (!resp.ok) continue;
          const data = (await resp.json()) as { job?: UgcGenerationJob };
          if (data.job) {
            setJobs((prev) => prev.map((p) => (p.id === data.job!.id ? data.job! : p)));
          }
        } catch {
          // Ignore transient poll errors
        }
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [jobs]);

  const handleAddReference = async (role: UgcReferenceRole, file: File) => {
    if (references.length >= cap.maxReferenceImages) {
      setErrorMsg(`Maximum ${cap.maxReferenceImages} reference images allowed for ${cap.name}.`);
      return;
    }
    setErrorMsg(null);
    const nextTag = `@image${references.length + 1}`;
    const previewUrl = URL.createObjectURL(file);

    let remoteUrl: string | undefined;
    if (providerConfigured) {
      try {
        const resp = await fetch('/api/ugc/upload', {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'image/png',
            'x-file-name': file.name,
          },
          body: await file.arrayBuffer(),
        });
        if (resp.ok) {
          const uploaded = (await resp.json()) as { url?: string };
          remoteUrl = uploaded.url;
        }
      } catch {
        // Keep local preview if upload unavailable
      }
    }

    setReferences((prev) => [
      ...prev,
      {
        id: `ref-${Date.now().toString(36)}-${prev.length}`,
        role,
        tag: nextTag,
        fileName: file.name,
        previewUrl,
        remoteUrl,
      },
    ]);
  };

  const handleRemoveReference = (id: string) => {
    setReferences((prev) =>
      prev
        .filter((r) => r.id !== id)
        .map((r, i) => ({ ...r, tag: `@image${i + 1}` }))
    );
  };

  const handleGenerateDraftScript = () => {
    setScriptText(
      `Hook: Most teams adopt AI faster than they can govern it.\n` +
        `Problem: ${brandDescription}\n` +
        `Product: Structured workflows, review holds, and audit-ready evidence.\n` +
        `Benefit: ${adObjective}.\n` +
        `CTA: Start free today.`
    );
  };

  const handleGenerate = async (variationsToRun: UgcVariationStyle[]) => {
    setSubmitting(true);
    setErrorMsg(null);
    const list = variationsToRun.length > 0 ? variationsToRun.slice(0, 3) : [variationStyle];

    try {
      for (const style of list) {
        const composedPrompt = `[${UGC_VARIATION_LABELS[style]}] ${actorPrompt}\nProduct: ${brandDescription}\nScript: ${scriptText}`.slice(
          0,
          3900
        );
        const resp = await fetch('/api/ugc/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            modelId,
            prompt: composedPrompt,
            variationStyle: style,
            aspectRatio,
            resolution,
            durationSec,
            mode: extraMode || undefined,
            referenceAssets: references.map(({ id, role, tag, fileName, remoteUrl }) => ({
              id,
              role,
              tag,
              fileName,
              remoteUrl,
            })),
            keepOriginalAudio,
          }),
        });
        const data = (await resp.json()) as { job?: UgcGenerationJob; error?: string };
        if (!resp.ok || !data.job) {
          setErrorMsg(data.error || `Generation failed (HTTP ${resp.status})`);
          break;
        }
        setJobs((prev) => [data.job!, ...prev]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error submitting UGC job.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    const resp = await fetch(`/api/ugc/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
    if (resp.ok) {
      const data = (await resp.json()) as { job?: UgcGenerationJob };
      if (data.job) {
        setJobs((prev) => prev.map((p) => (p.id === data.job!.id ? data.job! : p)));
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#D6D1C7]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#C84B31] font-semibold">
            Open-AI-UGC Integration · MUAPI Adapter
          </p>
          <h2 className="text-xl font-bold text-[#0F172A]">UGC Studio</h2>
          <p className="text-xs text-[#475569] mt-0.5">
            Generate AI-actor &amp; product UGC clips (labeled as synthetic AI actors) and import directly into NovaCut timelines.
          </p>
        </div>
        <span
          className={`px-2.5 py-1 text-[11px] font-mono border ${
            providerConfigured
              ? 'bg-[#1B4332]/10 border-[#1B4332] text-[#1B4332]'
              : 'bg-[#EFECE4] border-[#B45309] text-[#B45309]'
          }`}
        >
          {providerConfigured ? 'MUAPI_API_KEY CONFIGURED' : 'MUAPI_API_KEY NOT SET (SERVER)'}
        </span>
      </div>

      {providerConfigured === false && (
        <div className="border border-[#B45309]/40 bg-[#EFECE4] p-3.5 text-xs text-[#0F172A] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
          <div>
            <strong>Provider key required for live generation:</strong> Set{' '}
            <code className="font-mono bg-white px-1">MUAPI_API_KEY</code> (or{' '}
            <code className="font-mono bg-white px-1">UGC_API_KEY</code>) and optionally{' '}
            <code className="font-mono bg-white px-1">MUAPI_WEBHOOK_SECRET</code> in{' '}
            <code className="font-mono bg-white px-1">.env</code>. Keys stay strictly server-side.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="border border-[#C84B31] bg-white p-3 text-xs text-[#C84B31] flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-mono underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Brief, Script, References */}
        <div className="lg:col-span-7 space-y-5">
          <div className="border border-[#D6D1C7] bg-white p-4 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
              1. Campaign Brief &amp; Script
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-mono text-[11px] text-[#475569] mb-1">
                  Product / Brand Description
                </label>
                <input
                  type="text"
                  value={brandDescription}
                  onChange={(e) => setBrandDescription(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0]"
                />
              </div>
              <div>
                <label className="block font-mono text-[11px] text-[#475569] mb-1">
                  Advertisement Objective
                </label>
                <input
                  type="text"
                  value={adObjective}
                  onChange={(e) => setAdObjective(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0]"
                />
              </div>
            </div>

            <div className="text-xs">
              <div className="flex items-center justify-between mb-1">
                <label className="font-mono text-[11px] text-[#475569]">
                  Ad Script (Optional — Hook · Problem · Product · Demo · CTA)
                </label>
                <button
                  type="button"
                  onClick={handleGenerateDraftScript}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#C84B31] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> Draft Structure
                </button>
              </div>
              <textarea
                rows={3}
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0] text-xs"
              />
            </div>

            <div className="text-xs">
              <label className="block font-mono text-[11px] text-[#475569] mb-1">
                Actor &amp; Scene Direction (use @image1..@image7 for uploaded references)
              </label>
              <textarea
                rows={2}
                value={actorPrompt}
                onChange={(e) => setActorPrompt(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0] text-xs"
              />
            </div>
          </div>

          {/* 2. Reference Assets (up to 7) */}
          <div className="border border-[#D6D1C7] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
                2. Reference Assets ({references.length}/{cap.maxReferenceImages})
              </h3>
              <span className="text-[11px] font-mono text-[#64748B]">
                Tagged @image1..@image{cap.maxReferenceImages}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              {(['actor', 'product', 'scene'] as const).map((role) => (
                <label
                  key={role}
                  className="flex items-center justify-center gap-1.5 py-2 border border-dashed border-[#0F172A] bg-[#F7F5F0] hover:bg-[#EFECE4] cursor-pointer font-mono text-[11px] capitalize"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#C84B31]" />
                  + {role}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAddReference(role, f);
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}
            </div>

            {references.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                {references.map((ref) => (
                  <div key={ref.id} className="border border-[#D6D1C7] p-1.5 bg-[#F7F5F0] space-y-1">
                    {ref.previewUrl && (
                      <img src={ref.previewUrl} alt={ref.fileName} className="w-full h-16 object-cover" />
                    )}
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="font-bold text-[#C84B31]">{ref.tag}</span>
                      <span className="uppercase text-[#475569]">{ref.role}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveReference(ref.id)}
                        className="text-[#475569] hover:text-[#C84B31] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Model Registry, Batch & Jobs */}
        <div className="lg:col-span-5 space-y-5">
          <div className="border border-[#D6D1C7] bg-white p-4 space-y-3 text-xs">
            <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
              3. Model &amp; Generation Parameters
            </h3>

            <div>
              <label className="block font-mono text-[11px] text-[#475569] mb-1">Model</label>
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value as UgcModelId)}
                className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0] font-medium"
              >
                {Object.values(UGC_MODEL_REGISTRY).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.provider})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#64748B] mt-1">{cap.description}</p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-mono text-[10px] text-[#475569] mb-1">Aspect</label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                  className="w-full px-2 py-1 border border-[#D6D1C7] bg-[#F7F5F0] font-mono"
                >
                  {cap.aspectRatios.map((ar) => (
                    <option key={ar} value={ar}>{ar}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[10px] text-[#475569] mb-1">Resolution</label>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  className="w-full px-2 py-1 border border-[#D6D1C7] bg-[#F7F5F0] font-mono"
                >
                  {cap.resolutions.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[10px] text-[#475569] mb-1">Duration</label>
                {cap.durationSpec.kind === 'fixed' ? (
                  <select
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                    className="w-full px-2 py-1 border border-[#D6D1C7] bg-[#F7F5F0] font-mono"
                  >
                    {cap.durationSpec.options.map((d) => (
                      <option key={d} value={d}>{d}s</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={cap.durationSpec.min}
                    max={cap.durationSpec.max}
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                    className="w-full px-2 py-1 border border-[#D6D1C7] bg-[#F7F5F0] font-mono"
                  />
                )}
              </div>
            </div>

            {cap.extraModes && (
              <div>
                <label className="block font-mono text-[10px] text-[#475569] mb-1">Grok Mode</label>
                <select
                  value={extraMode}
                  onChange={(e) => setExtraMode(e.target.value)}
                  className="w-full px-2 py-1 border border-[#D6D1C7] bg-[#F7F5F0] font-mono"
                >
                  {cap.extraModes.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-mono text-[10px] text-[#475569] mb-1">
                Creative Variation (AI-generated synthetic actor)
              </label>
              <select
                value={variationStyle}
                onChange={(e) => {
                  const v = e.target.value as UgcVariationStyle;
                  setVariationStyle(v);
                  if (!batchVariations.includes(v)) setBatchVariations([v]);
                }}
                className="w-full px-2 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0]"
              >
                {Object.entries(UGC_VARIATION_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#475569] cursor-pointer">
              <input
                type="checkbox"
                checked={keepOriginalAudio}
                onChange={(e) => setKeepOriginalAudio(e.target.checked)}
                className="accent-[#C84B31]"
              />
              Keep original generated audio when importing to timeline
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGenerate([variationStyle])}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 bg-[#0F172A] text-white font-semibold hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-[#C84B31]" />}
                Generate UGC Clip
              </button>
            </div>
          </div>

          {/* 4. Job Queue & Import to Timeline */}
          <div className="border border-[#D6D1C7] bg-white p-4 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
              4. Generation Jobs ({jobs.length})
            </h3>
            {jobs.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center border border-dashed border-[#D6D1C7]">
                No UGC jobs submitted yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {jobs.map((job) => (
                  <div key={job.id} className="border border-[#D6D1C7] p-2.5 bg-[#F7F5F0] space-y-2 text-xs">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="font-bold text-[#0F172A]">
                        {job.modelId} · {job.aspectRatio} · {job.durationSec}s
                      </span>
                      <span
                        className={`px-1.5 py-0.5 uppercase ${
                          job.status === 'completed'
                            ? 'bg-[#1B4332] text-white'
                            : job.status === 'failed' || job.status === 'cancelled'
                              ? 'bg-[#C84B31] text-white'
                              : 'bg-[#0F172A] text-white'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#475569] line-clamp-2">{job.prompt}</p>
                    {job.error && <p className="text-[11px] text-[#C84B31]">{job.error}</p>}

                    <div className="flex items-center justify-between pt-1">
                      {(job.status === 'submitted' || job.status === 'processing') && (
                        <button
                          type="button"
                          onClick={() => void handleCancelJob(job.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-[#C84B31] cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" /> Cancel
                        </button>
                      )}
                      {job.status === 'completed' && job.proxyVideoUrl && (
                        <div className="w-full space-y-2">
                          <video src={job.proxyVideoUrl} controls className="w-full max-h-36 bg-black" />
                          <button
                            type="button"
                            onClick={() =>
                              onImportClipToTimeline({
                                title: `${UGC_VARIATION_LABELS[job.variationStyle]} (${job.modelId})`,
                                prompt: job.prompt,
                                proxyVideoUrl: job.proxyVideoUrl!,
                                durationSec: job.durationSec,
                                aspectRatio: job.aspectRatio === '9:16' ? '9:16' : '16:9',
                                keepOriginalAudio: job.keepOriginalAudio,
                              })
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 bg-[#1B4332] text-white font-semibold text-xs cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <Film className="w-3.5 h-3.5" />
                            Import to Media Library &amp; Timeline
                          </button>
                        </div>
                      )}
                      {job.status === 'completed' && !job.proxyVideoUrl && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#1B4332]">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
