import React, { useRef, useState } from 'react';
import { Disc3, Upload, Play, Square, Sparkles, Sliders } from 'lucide-react';
import { AudioMixingEngine } from '../lib/audioEngine';
import {
  createSyntheticGrooveBuffer,
  detectTrackBpm,
  renderDjRemixTrack,
} from '../lib/djRemixEngine';
import type { DjRemixConfig } from '../types';

interface DjRemixPanelProps {
  config: DjRemixConfig;
  disabled: boolean;
  onChange: (next: DjRemixConfig) => void;
  onSnapScenesToBpm: (effectiveBpm: number) => void;
}

export const DjRemixPanel: React.FC<DjRemixPanelProps> = ({
  config,
  disabled,
  onChange,
  onSnapScenesToBpm,
}) => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const previewEngineRef = useRef<AudioMixingEngine | null>(null);

  const effectiveBpm = Math.round(config.detectedBpm * config.playbackRate);

  const handleTrackUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsAnalyzing(true);
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      await ctx.close();

      const { bpm, firstBeatOffsetSec } = detectTrackBpm(decoded);
      onChange({
        ...config,
        enabled: true,
        sourceName: file.name,
        sourceBuffer: decoded,
        detectedBpm: bpm,
        firstBeatOffsetSec,
        trimStartSec: firstBeatOffsetSec,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleLoadBuiltInGroove = async () => {
    setIsAnalyzing(true);
    try {
      const groove = await createSyntheticGrooveBuffer(122, 8);
      onChange({
        ...config,
        enabled: true,
        sourceName: 'NovaCut Club Groove (122 BPM)',
        sourceBuffer: groove,
        detectedBpm: 122,
        firstBeatOffsetSec: 0,
        trimStartSec: 0,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAudition = async () => {
    if (!previewEngineRef.current) {
      previewEngineRef.current = new AudioMixingEngine();
    }
    if (isAuditioning) {
      previewEngineRef.current.stop();
      setIsAuditioning(false);
      return;
    }
    setIsAuditioning(true);
    try {
      const remixed = await renderDjRemixTrack(6, { ...config, enabled: true });
      await previewEngineRef.current.playFromOffset(remixed, 0);
      setTimeout(() => setIsAuditioning(false), 6100);
    } catch {
      setIsAuditioning(false);
    }
  };

  return (
    <div
      data-testid="dj-remix-panel"
      className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white p-5 space-y-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center">
            <Disc3 className={`w-5 h-5 text-cyan-300 ${config.enabled ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <h3 className="font-bold text-sm tracking-tight">DJ Soundtrack Re-Editor &amp; Remix Lab</h3>
            <p className="text-[11px] text-slate-300">
              Upload any soundtrack or load a groove — auto-detect BPM, slice loops, EQ, and layer beat-locked drums.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer bg-white/10 px-3 py-1.5 rounded-full border border-white/15">
          <input
            type="checkbox"
            data-testid="dj-remix-enable-checkbox"
            checked={config.enabled}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, enabled: e.target.checked })}
            className="accent-cyan-400"
          />
          Use DJ Remix as Soundtrack
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors">
          <Upload className="w-3.5 h-3.5 text-cyan-300" />
          {isAnalyzing ? 'Analyzing BPM...' : 'Upload Existing Track (.mp3/.wav)'}
          <input
            type="file"
            accept="audio/*"
            disabled={disabled || isAnalyzing}
            onChange={(e) => void handleTrackUpload(e)}
            className="hidden"
          />
        </label>

        <button
          type="button"
          data-testid="dj-load-groove-btn"
          disabled={disabled || isAnalyzing}
          onClick={() => void handleLoadBuiltInGroove()}
          className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Load Built-In Groove (122 BPM)
        </button>

        {config.sourceName && (
          <span
            data-testid="dj-bpm-badge"
            className="text-[11px] font-mono bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 px-2.5 py-1 rounded-lg"
          >
            {config.sourceName} · {effectiveBpm} BPM
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            Tempo ({config.playbackRate.toFixed(2)}x · {effectiveBpm} BPM)
          </label>
          <input
            type="range"
            min={0.75}
            max={1.3}
            step={0.02}
            value={config.playbackRate}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, playbackRate: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            Slice / Chop Mode
          </label>
          <select
            value={config.sliceMode}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...config, sliceMode: e.target.value as DjRemixConfig['sliceMode'] })
            }
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs"
          >
            <option value="full">Full Flow</option>
            <option value="drop_loop">8-Beat Drop Loop</option>
            <option value="stutter_8bar">DJ Stutter Chop</option>
          </select>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            Tone.js Drum Overdub
          </label>
          <select
            value={config.drumOverdub}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...config, drumOverdub: e.target.value as DjRemixConfig['drumOverdub'] })
            }
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs"
          >
            <option value="four_on_floor">4-on-Floor Club</option>
            <option value="trap_hats">Trap Hi-Hats</option>
            <option value="breakbeat">Breakbeat</option>
            <option value="none">No Overdub</option>
          </select>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            DJ Filter Sweep
          </label>
          <select
            value={config.filterSweep}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...config, filterSweep: e.target.value as DjRemixConfig['filterSweep'] })
            }
            className="w-full bg-slate-900 border border-white/15 rounded-lg px-2 py-1 text-xs"
          >
            <option value="none">Clean Bypass</option>
            <option value="lowpass_warm">Low-Pass Warm Open</option>
            <option value="highpass_riser">High-Pass Drop Riser</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-slate-400 mb-1">
            <Sliders className="w-3 h-3" /> Bass ({config.eqLowDb} dB)
          </label>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={config.eqLowDb}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, eqLowDb: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            Mid ({config.eqMidDb} dB)
          </label>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={config.eqMidDb}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, eqMidDb: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            High ({config.eqHighDb} dB)
          </label>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={config.eqHighDb}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, eqHighDb: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
          <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
            Beat Echo ({Math.round(config.echoAmount * 100)}%)
          </label>
          <input
            type="range"
            min={0}
            max={0.55}
            step={0.05}
            value={config.echoAmount}
            disabled={disabled}
            onChange={(e) => onChange({ ...config, echoAmount: Number(e.target.value) })}
            className="w-full accent-cyan-400"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSnapScenesToBpm(effectiveBpm)}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold border border-white/15"
        >
          Snap Scene Cuts to {effectiveBpm} BPM Bars
        </button>

        <button
          type="button"
          data-testid="dj-audition-btn"
          disabled={disabled}
          onClick={() => void handleAudition()}
          className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
        >
          {isAuditioning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {isAuditioning ? 'Stop Audition' : 'Audition 6s Remix'}
        </button>
      </div>
    </div>
  );
};
