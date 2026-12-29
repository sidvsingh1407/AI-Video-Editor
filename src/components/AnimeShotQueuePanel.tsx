import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Film,
  Lock,
  RefreshCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AnimeModelId,
  AnimeModelSpec,
  ShotRenderJob,
} from '../schemas/animePipeline';
import type { ScenePlan } from '../schemas/storyboard';

interface AnimeShotQueuePanelProps {
  scenes: ScenePlan[];
  aspectRatio: '16:9' | '9:16';
  onSelectTakeUrl?: (sceneId: string, url: string) => void;
}

interface WorkerStatus {
  configured: boolean;
  connected: boolean;
  gpuName?: string;
  vramTotalGb?: number;
  error?: string;
  models: AnimeModelSpec[];
}

export const AnimeShotQueuePanel: React.FC<AnimeShotQueuePanelProps> = ({
  scenes,
  aspectRatio,
  onSelectTakeUrl,
}) => {
  const [status, setStatus] = useState<WorkerStatus | null>(null);
  const [jobs, setJobs] = useState<ShotRenderJob[]>([]);
  const [selectedModel, setSelectedModel] = useState<AnimeModelId>('wan2.2-ti2v-5b');
  const [allowRestricted, setAllowRestricted] = useState(false);
  const [resolution, setResolution] = useState<'1080p' | '4k'>('1080p');
  const [assembling, setAssembling] = useState(false);
  const [masterUrl, setMasterUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadModelsAndJobs = async () => {
    try {
      const [mRes, jRes] = await Promise.all([
        fetch('/api/anime/models'),
        fetch('/api/anime/jobs'),
      ]);
      if (mRes.ok) {
        setStatus((await mRes.json()) as WorkerStatus);
      }
      if (jRes.ok) {
        const data = (await jRes.json()) as { jobs: ShotRenderJob[] };
        setJobs(data.jobs || []);
      }
    } catch {
      // Ignore transient polling failures
    }
  };

  useEffect(() => {
    void loadModelsAndJobs();
    const timer = setInterval(() => {
      void loadModelsAndJobs();
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const handleSubmitShot = async (scene: ScenePlan, stage: 'keyframe' | 'animate' | 'inbetween' | 'upscale') => {
    setErrorMsg(null);
    const modelId: AnimeModelId =
      stage === 'keyframe'
        ? 'flux-keyframe'
        : stage === 'inbetween'
          ? 'tooncrafter'
          : selectedModel;
    try {
      const resp = await fetch('/api/anime/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneId: scene.id,
          stage,
          modelId,
          prompt:
            (stage === 'keyframe' ? scene.keyframeStartPrompt : undefined) ||
            scene.visualQuery ||
            scene.narration,
          allowRestrictedModel: allowRestricted,
        }),
      });
      const data = (await resp.json()) as { job?: ShotRenderJob; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to submit shot job');
      await loadModelsAndJobs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submit failed');
    }
  };

  const handleReroll = async (jobId: string) => {
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/anime/jobs/${encodeURIComponent(jobId)}/reroll`, {
        method: 'POST',
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Reroll failed');
      await loadModelsAndJobs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reroll failed');
    }
  };

  const handleSelectTake = async (job: ShotRenderJob) => {
    setErrorMsg(null);
    try {
      const resp = await fetch(`/api/anime/jobs/${encodeURIComponent(job.id)}/select`, {
        method: 'POST',
      });
      if (!resp.ok) throw new Error('Failed to select take');
      if (job.outputUrl && onSelectTakeUrl) {
        onSelectTakeUrl(job.sceneId, job.outputUrl);
      }
      await loadModelsAndJobs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Select take failed');
    }
  };

  const handleCancel = async (jobId: string) => {
    await fetch(`/api/anime/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
    await loadModelsAndJobs();
  };

  const handleAssembleMaster = async () => {
    const selectedShots = jobs
      .filter((j) => j.isSelectedTake && j.outputUrl)
      .map((j) => {
        const scene = scenes.find((s) => s.id === j.sceneId);
        const filename = j.outputUrl!.split('/').pop() || '';
        return {
          sceneId: j.sceneId,
          assetFilename: decodeURIComponent(filename),
          animationCadence: scene?.animationCadence || 'on_twos_12fps',
          impactFrames: Boolean(scene?.impactFrames),
        };
      });

    if (selectedShots.length === 0) {
      setErrorMsg('Select at least one completed take before assembling the master.');
      return;
    }

    setAssembling(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/anime/assemble', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: 'novacut-anime-master',
          aspectRatio,
          resolution,
          codec: 'h264',
          shots: selectedShots,
        }),
      });
      const data = (await resp.json()) as { downloadUrl?: string; error?: string };
      if (!resp.ok || !data.downloadUrl) {
        throw new Error(data.error || 'FFmpeg mastering failed');
      }
      setMasterUrl(data.downloadUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Master assembly failed');
    } finally {
      setAssembling(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-indigo-600" />
            GPU Shot Queue (ComfyUI + FFmpeg Mastering)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Keyframe → Animate / In-Between → Upscale → Select Take → 24 fps Master
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full ${
              status?.connected
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-amber-50 text-amber-700 border border-amber-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status?.connected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {status?.connected
              ? `Connected${status.vramTotalGb ? ` · ${status.vramTotalGb} GB VRAM` : ''}`
              : 'ComfyUI Offline'}
          </span>

          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value as AnimeModelId)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-slate-50"
          >
            {(status?.models || [])
              .filter((m) => m.stage === 'animate')
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.minVramGb}GB+){m.defaultCommercialSafe ? '' : ' [Restricted]'}
                </option>
              ))}
          </select>

          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
            <input
              type="checkbox"
              checked={allowRestricted}
              onChange={(e) => setAllowRestricted(e.target.checked)}
            />
            Allow Hunyuan
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {errorMsg}
        </div>
      )}

      {/* Scene Pipeline Triggers */}
      <div className="space-y-2">
        {scenes.map((scene, idx) => {
          const sceneJobs = jobs.filter((j) => j.sceneId === scene.id);
          return (
            <div
              key={scene.id}
              className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  Shot {idx + 1}: {scene.overlayText || scene.visualQuery.slice(0, 40)}
                  <span className="ml-2 font-normal text-[11px] text-slate-500">
                    {scene.animationCadence || 'on_twos_12fps'}
                    {scene.impactFrames ? ' · Impact Frames' : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSubmitShot(scene, 'keyframe')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded bg-white border border-slate-200 hover:border-indigo-400"
                  >
                    <Sparkles className="w-3 h-3" /> Keyframe
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmitShot(scene, 'animate')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    <Send className="w-3 h-3" /> Animate
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmitShot(scene, 'inbetween')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded bg-white border border-slate-200 hover:border-indigo-400"
                  >
                    In-Between
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmitShot(scene, 'upscale')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded bg-white border border-slate-200 hover:border-indigo-400"
                  >
                    Upscale
                  </button>
                </div>
              </div>

              {sceneJobs.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                  {sceneJobs.map((job) => (
                    <div
                      key={job.id}
                      className={`rounded-lg border p-2 text-[11px] space-y-1.5 ${
                        job.isSelectedTake
                          ? 'border-emerald-500 bg-emerald-50/60'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-slate-800">
                          {job.stage} · Take #{job.takeIndex}
                        </span>
                        <span className="uppercase text-[10px] font-mono text-slate-500">
                          {job.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 font-mono">
                        <Lock className="w-2.5 h-2.5" /> seed {job.seed} · {job.modelId}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleReroll(job.id)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                        >
                          <RefreshCw className="w-2.5 h-2.5" /> Reroll
                        </button>
                        {job.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleSelectTake(job)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            {job.isSelectedTake ? 'Selected' : 'Use Take'}
                          </button>
                        )}
                        {(job.status === 'queued' || job.status === 'running') && (
                          <button
                            type="button"
                            onClick={() => handleCancel(job.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="w-2.5 h-2.5" /> Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Master Assembly Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="flex items-center gap-2">
          <select
            value={resolution}
            onChange={(e) => setResolution(e.target.value as '1080p' | '4k')}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium"
          >
            <option value="1080p">1080p (24 fps H.264)</option>
            <option value="4k">4K UHD (24 fps H.264)</option>
          </select>
          <button
            type="button"
            disabled={assembling}
            onClick={handleAssembleMaster}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
          >
            <Film className="w-3.5 h-3.5" />
            {assembling ? 'Mastering…' : `Assemble ${resolution.toUpperCase()} Master`}
          </button>
        </div>

        {masterUrl && (
          <a
            href={masterUrl}
            download
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
          >
            <Download className="w-3.5 h-3.5" />
            Download Master MP4
          </a>
        )}
      </div>
    </div>
  );
};
