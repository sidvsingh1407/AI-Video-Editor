import React, { useState } from 'react';
import {
  Play,
  RefreshCw,
  Music,
  Captions,
  Layers,
  Mic,
  Plus,
  Trash2,
  Search,
  Image as ImageIcon,
  X,
  Video,
  Sparkles,
  Palette,
  Upload,
} from 'lucide-react';
import {
  AMBIENT_FX_LABELS,
  BASE_LOOP_IDS,
  CAMERA_MOTION_LABELS,
  COLOR_THEME_LABELS,
  EVENT_TRIGGER_IDS,
  KOKORO_VOICES,
  KOKORO_VOICE_LABELS,
  STICK_POSE_LABELS,
  VISUAL_MODE_LABELS,
  type AmbientFx,
  type BaseLoopId,
  type CameraMotion,
  type ColorTheme,
  type EventTriggerId,
  type KokoroVoiceId,
  type MoodPhase,
  type ScenePlan,
  type StickPose,
  type StoryboardPlan,
  type TransitionType,
  type VisualMode,
} from '../schemas/storyboard';
import {
  ANIMATION_CADENCE_LABELS,
  SHOT_TYPE_LABELS,
  type AnimationCadence,
  type ShotType,
} from '../schemas/animePipeline';
import { AUDIO_LIBRARY } from '../lib/audioLibrary';
import { searchStockAssets } from '../services/aiService';
import type { DjRemixConfig, LocalSceneClip, StockAsset } from '../types';
import { DjRemixPanel } from './DjRemixPanel';

interface StoryboardEditorProps {
  plan: StoryboardPlan;
  provider: string | null;
  enableVoice: boolean;
  enableMusic: boolean;
  enableWhisper: boolean;
  localSceneClips: Record<string, LocalSceneClip>;
  djRemix: DjRemixConfig;
  disabled: boolean;
  onToggleVoice: (v: boolean) => void;
  onToggleMusic: (v: boolean) => void;
  onToggleWhisper: (v: boolean) => void;
  onUpdateScene: (sceneId: string, patch: Partial<ScenePlan>) => void;
  onSetSceneClip: (sceneId: string, file: File) => void;
  onClearSceneClip: (sceneId: string) => void;
  onChangeDjRemix: (next: DjRemixConfig) => void;
  onSnapScenesToBpm: (bpm: number) => void;
  onAddScene: () => void;
  onRemoveScene: (sceneId: string) => void;
  onSynthesize: () => void;
  onDiscard: () => void;
}

export const StoryboardEditor: React.FC<StoryboardEditorProps> = ({
  plan,
  provider,
  enableVoice,
  enableMusic,
  enableWhisper,
  localSceneClips,
  djRemix,
  disabled,
  onToggleVoice,
  onToggleMusic,
  onToggleWhisper,
  onUpdateScene,
  onSetSceneClip,
  onClearSceneClip,
  onChangeDjRemix,
  onSnapScenesToBpm,
  onAddScene,
  onRemoveScene,
  onSynthesize,
  onDiscard,
}) => {
  const [stockResultsByScene, setStockResultsByScene] = useState<Record<string, StockAsset[]>>({});
  const [searchingSceneId, setSearchingSceneId] = useState<string | null>(null);

  const handleSearchStock = async (scene: ScenePlan) => {
    if (!scene.visualQuery.trim()) return;
    setSearchingSceneId(scene.id);
    try {
      const assets = await searchStockAssets(scene.visualQuery, plan.aspectRatio);
      setStockResultsByScene((prev) => ({ ...prev, [scene.id]: assets.slice(0, 6) }));
    } finally {
      setSearchingSceneId(null);
    }
  };

  return (
    <div
      data-testid="storyboard-editor"
      className="bg-white rounded-2xl border border-border p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-lg tracking-tight">{plan.title}</h2>
            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              {plan.aspectRatio} · {plan.scenes.length} scene{plan.scenes.length === 1 ? '' : 's'} ·{' '}
              {Math.round(plan.scenes.reduce((sum, s) => sum + s.minDurationSec, 0))}s
            </span>
            {provider && (
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                {provider}
              </span>
            )}
          </div>
          {plan.assumptions.length > 0 && (
            <p className="text-xs text-amber-700 mt-1">
              Note: {plan.assumptions.join(' | ')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input
              type="checkbox"
              data-testid="toggle-voice-checkbox"
              checked={enableVoice}
              disabled={disabled}
              onChange={(e) => onToggleVoice(e.target.checked)}
              className="accent-blue-600"
            />
            <Mic className="w-3.5 h-3.5 text-blue-600" />
            Kokoro Voice (TTS)
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer font-medium">
            <input
              type="checkbox"
              checked={enableMusic}
              disabled={disabled}
              onChange={(e) => onToggleMusic(e.target.checked)}
              className="accent-blue-600"
            />
            <Music className="w-3.5 h-3.5 text-pink-600" />
            Tone.js Score
          </label>
          <label className={`flex items-center gap-1.5 cursor-pointer font-medium ${!enableVoice ? 'opacity-40' : ''}`}>
            <input
              type="checkbox"
              checked={enableWhisper && enableVoice}
              disabled={disabled || !enableVoice}
              onChange={(e) => onToggleWhisper(e.target.checked)}
              className="accent-blue-600"
            />
            <Captions className="w-3.5 h-3.5 text-emerald-600" />
            Whisper Sync
          </label>
          {plan.scenes.length > 1 && (
            <button
              type="button"
              disabled={disabled}
              title="Copy Scene #1 Color Theme, Music Bed, Voice, and Ambient FX to all scenes for smooth continuity"
              onClick={() => {
                const first = plan.scenes[0];
                plan.scenes.slice(1).forEach((s) =>
                  onUpdateScene(s.id, {
                    colorTheme: first.colorTheme,
                    baseLoop: first.baseLoop,
                    voiceId: first.voiceId,
                    ambientFx: first.ambientFx,
                  })
                );
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 border border-slate-200 transition-colors"
            >
              Unify Theme &amp; Music
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4 max-h-[580px] overflow-y-auto pr-1">
        {plan.scenes.map((scene) => {
          const candidates = stockResultsByScene[scene.id] || [];
          const supportsStock =
            scene.visualMode === 'stock_broll' || scene.visualMode === 'split_diagram';
          const supportsStickPose =
            scene.visualMode === 'stick_character' ||
            scene.visualMode === 'rough_sketch' ||
            scene.visualMode === 'anime_vrm';

          return (
            <div
              key={scene.id}
              data-testid={`scene-card-${scene.index}`}
              className="p-4 rounded-xl border border-gray-200 bg-gray-50/40 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold bg-black text-white px-2 py-0.5 rounded">
                    Scene #{scene.index + 1}
                  </span>
                  <select
                    value={scene.moodPhase}
                    disabled={disabled}
                    aria-label="Scene mood phase"
                    onChange={(e) =>
                      onUpdateScene(scene.id, { moodPhase: e.target.value as MoodPhase })
                    }
                    className="text-[11px] font-mono uppercase text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5"
                  >
                    {(['hook', 'build', 'spike', 'drop', 'reflect', 'neutral'] as const).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <select
                    value={scene.transitionIn}
                    disabled={disabled}
                    aria-label="Scene transition"
                    onChange={(e) =>
                      onUpdateScene(scene.id, { transitionIn: e.target.value as TransitionType })
                    }
                    className="text-[11px] font-mono bg-white border border-gray-200 rounded px-2 py-0.5 text-gray-600"
                  >
                    {(['cut', 'fade', 'slide', 'zoom', 'wipe', 'glitch'] as const).map((tr) => (
                      <option key={tr} value={tr}>
                        trans: {tr}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1 text-[11px] font-mono bg-white border border-gray-200 rounded px-2 py-0.5 text-gray-700">
                    dur:
                    <input
                      type="number"
                      min={1.5}
                      max={120}
                      step={0.5}
                      disabled={disabled}
                      aria-label="Scene duration seconds"
                      value={scene.minDurationSec}
                      onChange={(e) => {
                        const val = Math.max(1.5, Math.min(120, Number(e.target.value) || 4));
                        onUpdateScene(scene.id, { minDurationSec: val });
                      }}
                      className="w-12 text-right font-mono bg-transparent focus:outline-none"
                    />
                    s
                  </label>
                </div>

                <button
                  type="button"
                  disabled={disabled || plan.scenes.length <= 1}
                  onClick={() => onRemoveScene(scene.id)}
                  title="Delete scene"
                  className="p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-30 rounded-lg hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-gray-500 mb-1">
                  Script / Narration Box
                </label>
                <textarea
                  rows={2}
                  value={scene.narration}
                  disabled={disabled}
                  onChange={(e) => onUpdateScene(scene.id, { narration: e.target.value })}
                  className="w-full text-sm bg-white border border-gray-200 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              {/* Row 1: Voice, Visual Mode, Music Bed, SFX */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Mic className="w-3 h-3" /> Voice
                  </label>
                  <select
                    value={scene.voiceId || 'af_heart'}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { voiceId: e.target.value as KokoroVoiceId })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {KOKORO_VOICES.map((v) => (
                      <option key={v} value={v}>
                        {KOKORO_VOICE_LABELS[v]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Layers className="w-3 h-3" /> Visual Style
                  </label>
                  <select
                    value={scene.visualMode}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { visualMode: e.target.value as VisualMode })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {(Object.keys(VISUAL_MODE_LABELS) as VisualMode[]).map((vm) => (
                      <option key={vm} value={vm}>
                        {VISUAL_MODE_LABELS[vm]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Music className="w-3 h-3" /> Music Bed
                  </label>
                  <select
                    value={scene.baseLoop || 'BL-03'}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { baseLoop: e.target.value as BaseLoopId })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {BASE_LOOP_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id} · {AUDIO_LIBRARY.baseLoops[id].name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase text-gray-500 mb-1">
                    SFX Trigger (Optional)
                  </label>
                  <select
                    value={scene.eventTrigger || ''}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, {
                        eventTrigger: (e.target.value || undefined) as EventTriggerId | undefined,
                      })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    <option value="">None</option>
                    {EVENT_TRIGGER_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id} · {AUDIO_LIBRARY.eventTriggers[id].name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 2: Camera Motion, Ambient FX, Color Theme, Stick Pose */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Video className="w-3 h-3" /> Camera Motion
                  </label>
                  <select
                    value={scene.cameraMotion || 'steadicam_float'}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { cameraMotion: e.target.value as CameraMotion })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {(Object.keys(CAMERA_MOTION_LABELS) as CameraMotion[]).map((cm) => (
                      <option key={cm} value={cm}>
                        {CAMERA_MOTION_LABELS[cm]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Sparkles className="w-3 h-3" /> Ambient FX
                  </label>
                  <select
                    value={scene.ambientFx || 'grid_drift'}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { ambientFx: e.target.value as AmbientFx })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {(Object.keys(AMBIENT_FX_LABELS) as AmbientFx[]).map((fx) => (
                      <option key={fx} value={fx}>
                        {AMBIENT_FX_LABELS[fx]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="flex items-center gap-1 text-[10px] font-mono uppercase text-gray-500 mb-1">
                    <Palette className="w-3 h-3" /> Color Theme
                  </label>
                  <select
                    value={scene.colorTheme || 'auto_mood'}
                    disabled={disabled}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { colorTheme: e.target.value as ColorTheme })
                    }
                    className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                  >
                    {(Object.keys(COLOR_THEME_LABELS) as ColorTheme[]).map((ct) => (
                      <option key={ct} value={ct}>
                        {COLOR_THEME_LABELS[ct]}
                      </option>
                    ))}
                  </select>
                </div>

                {supportsStickPose && (
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-gray-500 mb-1">
                      Stick Presenter Pose
                    </label>
                    <select
                      value={scene.stickPose || 'explain'}
                      disabled={disabled}
                      onChange={(e) =>
                        onUpdateScene(scene.id, { stickPose: e.target.value as StickPose })
                      }
                      className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-medium"
                    >
                      {(Object.keys(STICK_POSE_LABELS) as StickPose[]).map((sp) => (
                        <option key={sp} value={sp}>
                          {STICK_POSE_LABELS[sp]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Row 3: Visual Elements / Chart Data / Code Lines + Stock Keywords & Overlay */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <input
                  type="text"
                  value={scene.visualElements.join(' | ')}
                  disabled={disabled}
                  onChange={(e) => {
                    const parts = e.target.value
                      .split('|')
                      .map((p) => p.trim())
                      .filter(Boolean)
                      .slice(0, 6);
                    if (parts.length > 0) {
                      onUpdateScene(scene.id, { visualElements: parts });
                    }
                  }}
                  placeholder="Diagram cards / Chart metrics (split with |)..."
                  title="Separate multiple cards, chart bars (e.g. Q1: 25% | Q2: 80%), or code lines with |"
                  className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-mono"
                />

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={scene.visualQuery}
                    disabled={disabled}
                    onChange={(e) => onUpdateScene(scene.id, { visualQuery: e.target.value })}
                    placeholder="Background keywords (for Stock B-Roll)..."
                    className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                  />
                  {supportsStock && (
                    <button
                      type="button"
                      disabled={disabled || searchingSceneId === scene.id}
                      onClick={() => void handleSearchStock(scene)}
                      className="px-2.5 py-1.5 bg-gray-900 text-white rounded-lg text-[11px] font-semibold flex items-center gap-1 hover:bg-gray-700 disabled:opacity-50"
                    >
                      <Search className="w-3 h-3" />
                      {searchingSceneId === scene.id ? '...' : 'Stock'}
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  value={scene.overlayText || ''}
                  disabled={disabled}
                  onChange={(e) =>
                    onUpdateScene(scene.id, {
                      overlayText: e.target.value || undefined,
                    })
                  }
                  placeholder="Optional headline overlay text..."
                  className="bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                />
              </div>

              {scene.selectedStockUrl && (
                <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs text-emerald-900">
                  <span className="flex items-center gap-1.5 truncate">
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    Locked background: {scene.selectedStockTitle || 'Selected stock'} ({scene.selectedStockKind})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScene(scene.id, {
                        selectedStockUrl: undefined,
                        selectedStockKind: undefined,
                        selectedStockTitle: undefined,
                      })
                    }
                    className="text-emerald-700 hover:text-black ml-2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:border-blue-400 text-[11px] font-semibold text-gray-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  Upload Clip / .vrm / .json (Lottie) / .riv
                  <input
                    type="file"
                    accept="video/*,image/gif,image/*,.vrm,.json,.riv"
                    disabled={disabled}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onSetSceneClip(scene.id, f);
                    }}
                    className="hidden"
                  />
                </label>

                {localSceneClips[scene.id] && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[11px] text-blue-900 font-medium">
                    Attached: {localSceneClips[scene.id].fileName} ({localSceneClips[scene.id].kind})
                    <button
                      type="button"
                      onClick={() => onClearSceneClip(scene.id)}
                      className="text-blue-700 hover:text-black"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Optional Anime GPU Pipeline controls */}
              <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-dashed border-gray-200">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                  Anime Pipeline
                </span>
                <select
                  value={scene.shotType || ''}
                  onChange={(e) =>
                    onUpdateScene(scene.id, {
                      shotType: (e.target.value || undefined) as ShotType | undefined,
                    })
                  }
                  className="text-[11px] bg-white border border-gray-200 rounded-md px-1.5 py-0.5 text-gray-700"
                >
                  <option value="">Shot Type (auto)</option>
                  {Object.entries(SHOT_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  value={scene.animationCadence || ''}
                  onChange={(e) =>
                    onUpdateScene(scene.id, {
                      animationCadence: (e.target.value || undefined) as AnimationCadence | undefined,
                    })
                  }
                  className="text-[11px] bg-white border border-gray-200 rounded-md px-1.5 py-0.5 text-gray-700"
                >
                  <option value="">Cadence (default 12 fps on twos)</option>
                  {Object.entries(ANIMATION_CADENCE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1 text-[11px] text-gray-700">
                  <input
                    type="checkbox"
                    checked={Boolean(scene.impactFrames)}
                    onChange={(e) =>
                      onUpdateScene(scene.id, { impactFrames: e.target.checked })
                    }
                  />
                  Impact Frames
                </label>
              </div>

              {candidates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {candidates.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() =>
                        onUpdateScene(scene.id, {
                          selectedStockUrl: asset.proxyUrl,
                          selectedStockKind: asset.kind,
                          selectedStockTitle: asset.title.slice(0, 120),
                        })
                      }
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        scene.selectedStockUrl === asset.proxyUrl
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-blue-400'
                      }`}
                    >
                      [{asset.provider}] {asset.title.slice(0, 28)} ({asset.kind})
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <DjRemixPanel
        config={djRemix}
        disabled={disabled}
        onChange={onChangeDjRemix}
        onSnapScenesToBpm={onSnapScenesToBpm}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          data-testid="add-scene-btn"
          disabled={disabled || plan.scenes.length >= 120}
          onClick={onAddScene}
          className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 rounded-xl transition-colors flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Scene
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={onDiscard}
            className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-gray-600 hover:bg-gray-100 rounded-xl transition-colors flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            data-testid="synthesize-timeline-btn"
            disabled={disabled}
            onClick={onSynthesize}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm transition-colors flex items-center gap-2"
          >
            <Play className="w-3.5 h-3.5" />
            Synthesize Audio &amp; Build Timeline
          </button>
        </div>
      </div>
    </div>
  );
};
