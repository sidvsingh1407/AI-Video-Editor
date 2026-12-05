import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Wand2,
  Film,
  Clock,
  Layout,
  FileText,
  Mic,
  Music,
  PlusSquare,
  BookOpen,
  Palette,
} from 'lucide-react';
import { NotebookStudioTab } from './NotebookStudioTab';
import { PomelliStudioTab } from './PomelliStudioTab';
import {
  AMBIENT_FX_LABELS,
  BASE_LOOP_IDS,
  COLOR_THEME_LABELS,
  KOKORO_VOICES,
  KOKORO_VOICE_LABELS,
  VISUAL_MODE_LABELS,
  type AmbientFx,
  type AspectRatio,
  type BaseLoopId,
  type ColorTheme,
  type KokoroVoiceId,
  type MoodPhase,
  type PlanRequest,
  type StoryboardPlan,
  type VisualMode,
} from '../schemas/storyboard';
import { AUDIO_LIBRARY } from '../lib/audioLibrary';
import { buildStoryboardFromScript } from '../engine/scriptParser';

interface PromptPanelProps {
  disabled: boolean;
  plannerConfigured: boolean | null;
  initialRequest: PlanRequest | null;
  onSubmitAI: (req: PlanRequest) => void;
  onSubmitManual: (plan: StoryboardPlan) => void;
}

const PRESET_PROMPTS: Array<{ label: string; prompt: string; style: PlanRequest['stylePreset'] }> = [
  {
    label: 'Dark Tech Explainer',
    style: 'dark_documentary',
    prompt:
      'Explain why AI language models hallucinate in production systems and how strict schema gates stop bad outputs.',
  },
  {
    label: 'Sketch Science Brief',
    style: 'sketch_explainer',
    prompt:
      'Explain how fiber-optic internet cables transmit trillions of bits per second across oceans using total internal reflection.',
  },
  {
    label: 'Kinetic Product Launch',
    style: 'kinetic_brief',
    prompt:
      'Introduce NovaCut Studio: prompt-to-scene video synthesis in your browser with deterministic WebCodecs export.',
  },
];

const SAMPLE_SCRIPTS: Array<{
  label: string;
  title: string;
  script: string;
  visualMode: VisualMode;
  baseLoop: BaseLoopId;
  aspectRatio?: AspectRatio;
  ambientFx?: AmbientFx;
  colorTheme?: ColorTheme;
  minTotalDurationSec?: number;
}> = [
  {
    label: '2-Scene Quick Test',
    title: 'NovaCut Local Studio Demo',
    visualMode: 'rough_sketch',
    baseLoop: 'BL-02',
    aspectRatio: '16:9',
    ambientFx: 'grid_drift',
    colorTheme: 'midnight_tech',
    script:
      'Welcome to NovaCut Studio, running voice and video synthesis directly inside your browser.\nEvery scene lets you choose its voice, visual style, and soundtrack with zero cloud keys.',
  },
  {
    label: 'DJ Remix Reel (9:16)',
    title: 'Midnight Beat Remix',
    visualMode: 'dj_visualizer',
    baseLoop: 'BL-04',
    aspectRatio: '9:16',
    ambientFx: 'waveform_bars',
    colorTheme: 'cyber_neon',
    script:
      'Drop the bass and slice the hook right onto the beat grid.\nLayer club drums over any existing track and export crisp vertical Reels.',
  },
  {
    label: '9:16 Viral Hook Reel',
    title: '3 Reasons WebCodecs Wins',
    visualMode: 'kinetic_type',
    baseLoop: 'BL-04',
    aspectRatio: '9:16',
    ambientFx: 'starfield_particles',
    colorTheme: 'cyber_neon',
    script:
      'Stop waiting for slow cloud video queues.\nYour browser already has hardware encoding built right in.\nRender crisp vertical Reels in seconds with zero servers.',
  },
  {
    label: 'Anime 3D Avatar + Cel-FX',
    title: '3D Anime Presenter Showcase',
    visualMode: 'anime_vrm',
    baseLoop: 'BL-04',
    aspectRatio: '16:9',
    ambientFx: 'starfield_particles',
    colorTheme: 'cyber_neon',
    script:
      'Welcome to NovaCut Anime Studio, rendering a real-time cel-shaded 3D presenter right inside your browser.\nUpload any custom VRM avatar, Lottie JSON, or Rive rig and export deterministic MP4 video.',
  },
  {
    label: 'Stick Presenter + Whiteboard',
    title: 'How Stick-Human Explainers Work',
    visualMode: 'stick_character',
    baseLoop: 'BL-03',
    aspectRatio: '16:9',
    ambientFx: 'grid_drift',
    colorTheme: 'ivory_whiteboard',
    script:
      'Meet your procedural stick presenter, animated directly on HTML5 canvas with zero GPU cost.\nSwitch poses from explaining to pointing or celebrating while captions stay locked in sync.',
  },
  {
    label: 'Data Chart + Metrics',
    title: 'WebCodecs Performance Brief',
    visualMode: 'data_chart',
    baseLoop: 'BL-04',
    aspectRatio: '16:9',
    ambientFx: 'starfield_particles',
    colorTheme: 'cyber_neon',
    script:
      'Browser WebCodecs cuts export latency dramatically: Legacy 25%, Canvas 64%, WebCodecs 98%.\nAudio-first reconciliation locks every frame within fifty milliseconds of your soundtrack.',
  },
  {
    label: 'Space B-Roll Brief',
    title: 'Voyager Beyond Heliosphere',
    visualMode: 'stock_broll',
    baseLoop: 'BL-03',
    aspectRatio: '16:9',
    ambientFx: 'film_grain',
    colorTheme: 'auto_mood',
    script:
      'Launched in nineteen seventy-seven, Voyager One is still sending telemetry from interstellar space.\nEven across twenty billion kilometers, tiny radio signals carry science back to Earth.',
  },
  {
    label: '20-Min Deep Dive (1200s)',
    title: 'Long-Form Documentary Blueprint',
    visualMode: 'stick_character',
    baseLoop: 'BL-03',
    aspectRatio: '16:9',
    ambientFx: 'grid_drift',
    colorTheme: 'midnight_tech',
    minTotalDurationSec: 1200,
    script:
      'Chapter 1: Opening thesis and why this system matters at scale.\nChapter 2: Historical context and early architecture decisions.\nChapter 3: Core mechanics explained step by step with visual diagrams.\nChapter 4: Throughput, bottlenecks, and memory trade-offs.\nChapter 5: Real-world production benchmarks and failure recovery.\nChapter 6: Live walk-through of edge cases and tuning tips.\nChapter 7: Security boundaries and deterministic verification.\nChapter 8: Future roadmap over the next five years.\nChapter 9: Key metrics recap and practical checklist.\nChapter 10: Closing summary and actionable next steps.',
  },
];

export const PromptPanel: React.FC<PromptPanelProps> = ({
  disabled,
  plannerConfigured,
  initialRequest,
  onSubmitAI,
  onSubmitManual,
}) => {
  const [mode, setMode] = useState<'script' | 'ai' | 'notebook' | 'pomelli'>('script');

  useEffect(() => {
    if (plannerConfigured === true && !initialRequest) {
      setMode('ai');
    } else if (plannerConfigured === false) {
      setMode('script');
    }
  }, [plannerConfigured, initialRequest]);

  // Direct Script state (zero API key)
  const [scriptTitle, setScriptTitle] = useState('Custom Script Video');
  const [scriptText, setScriptText] = useState('');
  const [scriptVoice, setScriptVoice] = useState<KokoroVoiceId>('af_heart');
  const [scriptVisualMode, setScriptVisualMode] = useState<VisualMode>('rough_sketch');
  const [scriptAspect, setScriptAspect] = useState<AspectRatio>('16:9');
  const [scriptMood, setScriptMood] = useState<MoodPhase>('neutral');
  const [scriptBaseLoop, setScriptBaseLoop] = useState<BaseLoopId>('BL-03');
  const [scriptAmbientFx, setScriptAmbientFx] = useState<AmbientFx>('grid_drift');
  const [scriptTheme, setScriptTheme] = useState<ColorTheme>('auto_mood');
  const [scriptTargetSec, setScriptTargetSec] = useState<number>(0);

  // AI Topic Planner state
  const [prompt, setPrompt] = useState(initialRequest?.prompt || '');
  const [targetDurationSec, setTargetDurationSec] = useState(
    initialRequest?.targetDurationSec || 25
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(
    initialRequest?.aspectRatio || '16:9'
  );
  const [stylePreset, setStylePreset] = useState<PlanRequest['stylePreset']>(
    initialRequest?.stylePreset || 'auto'
  );

  const handleDirectBuild = (blank = false) => {
    if (disabled) return;
    const plan = buildStoryboardFromScript({
      title: scriptTitle,
      scriptText: blank ? '' : scriptText,
      aspectRatio: scriptAspect,
      visualMode: scriptVisualMode,
      voiceId: scriptVoice,
      moodPhase: scriptMood,
      baseLoop: scriptBaseLoop,
      ambientFx: scriptAmbientFx,
      colorTheme: scriptTheme,
      minTotalDurationSec: scriptTargetSec > 0 ? scriptTargetSec : undefined,
    });
    onSubmitManual(plan);
  };

  const handleAISubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || disabled) return;
    onSubmitAI({
      prompt: prompt.trim(),
      targetDurationSec,
      aspectRatio,
      stylePreset,
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-border p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-black text-white flex items-center justify-center">
            {mode === 'script' ? (
              <FileText className="w-4 h-4" />
            ) : mode === 'notebook' ? (
              <BookOpen className="w-4 h-4" />
            ) : mode === 'pomelli' ? (
              <Palette className="w-4 h-4" />
            ) : (
              <Wand2 className="w-4 h-4" />
            )}
          </div>
          <div>
            <h2 className="font-bold text-base tracking-tight">
              {mode === 'script'
                ? 'Direct Script Studio (No API Key)'
                : mode === 'notebook'
                  ? 'NotebookLM Grounded Studio'
                  : mode === 'pomelli'
                    ? 'Pomelli Brand & Post Studio'
                    : 'AI Topic Planner'}
            </h2>
            <p className="text-xs text-gray-500">
              {mode === 'script'
                ? 'Paste your script or build scene-by-scene — pick voice, background, and music per scene.'
                : mode === 'notebook'
                  ? 'Ingest URLs/docs and synthesize 6–8+ min dual-host or video overviews with span citations.'
                  : mode === 'pomelli'
                    ? 'Extract Business DNA from any website and design on-brand posts & campaign videos.'
                    : 'Generate a multi-scene storyboard from a short topic via Gemini or Groq.'}
            </p>
          </div>
        </div>

        <div className="inline-flex flex-wrap rounded-xl bg-gray-100 p-1 border border-gray-200 gap-0.5">
          <button
            type="button"
            data-testid="mode-tab-script"
            onClick={() => setMode('script')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
              mode === 'script'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-600 hover:text-black'
            }`}
          >
            Direct Script
          </button>
          <button
            type="button"
            data-testid="mode-tab-notebook"
            onClick={() => setMode('notebook')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
              mode === 'notebook'
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-gray-600 hover:text-black'
            }`}
          >
            NotebookLM Studio
          </button>
          <button
            type="button"
            data-testid="mode-tab-pomelli"
            onClick={() => setMode('pomelli')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
              mode === 'pomelli'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-gray-600 hover:text-black'
            }`}
          >
            Pomelli Brand Studio
          </button>
          <button
            type="button"
            data-testid="mode-tab-ai"
            onClick={() => setMode('ai')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
              mode === 'ai'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-600 hover:text-black'
            }`}
          >
            AI Planner (LLM)
          </button>
        </div>
      </div>

      {mode === 'notebook' ? (
        <NotebookStudioTab
          disabled={disabled}
          plannerConfigured={plannerConfigured}
          onSubmitAI={onSubmitAI}
          onSubmitManual={onSubmitManual}
        />
      ) : mode === 'pomelli' ? (
        <PomelliStudioTab disabled={disabled} onSubmitManual={onSubmitManual} />
      ) : mode === 'script' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {SAMPLE_SCRIPTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setScriptTitle(sample.title);
                  setScriptText(sample.script);
                  setScriptVisualMode(sample.visualMode);
                  setScriptBaseLoop(sample.baseLoop);
                  if (sample.aspectRatio) setScriptAspect(sample.aspectRatio);
                  if (sample.ambientFx) setScriptAmbientFx(sample.ambientFx);
                  if (sample.colorTheme) setScriptTheme(sample.colorTheme);
                  setScriptTargetSec(sample.minTotalDurationSec || 0);
                }}
                className="text-xs px-3 py-1.5 rounded-full bg-gray-100 hover:bg-emerald-50 hover:text-emerald-700 transition-colors font-medium text-gray-700 disabled:opacity-50"
              >
                {sample.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            <input
              type="text"
              value={scriptTitle}
              disabled={disabled}
              onChange={(e) => setScriptTitle(e.target.value)}
              placeholder="Video title..."
              className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2 text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
            <div>
              <label
                htmlFor="direct-script-input"
                className="block text-xs font-mono uppercase tracking-wider text-gray-500 mb-1.5"
              >
                Your Script (1 line or paragraph = 1 scene)
              </label>
              <textarea
                id="direct-script-input"
                rows={4}
                value={scriptText}
                disabled={disabled}
                onChange={(e) => setScriptText(e.target.value)}
                placeholder="Line 1: Hook your viewer with the core idea.&#10;Line 2: Explain the key detail in plain words.&#10;Line 3: End with a clear takeaway."
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-all"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                <Mic className="w-3.5 h-3.5" /> Default Voice
              </label>
              <select
                value={scriptVoice}
                disabled={disabled}
                onChange={(e) => setScriptVoice(e.target.value as KokoroVoiceId)}
                className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
              >
                {KOKORO_VOICES.map((v) => (
                  <option key={v} value={v}>
                    {KOKORO_VOICE_LABELS[v]}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                <Film className="w-3.5 h-3.5" /> Background Mode
              </label>
              <select
                value={scriptVisualMode}
                disabled={disabled}
                onChange={(e) => setScriptVisualMode(e.target.value as VisualMode)}
                className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
              >
                {(Object.keys(VISUAL_MODE_LABELS) as VisualMode[]).map((vm) => (
                  <option key={vm} value={vm}>
                    {VISUAL_MODE_LABELS[vm]}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                <Music className="w-3.5 h-3.5" /> Background Score
              </label>
              <select
                value={scriptBaseLoop}
                disabled={disabled}
                onChange={(e) => {
                  const id = e.target.value as BaseLoopId;
                  setScriptBaseLoop(id);
                  setScriptMood(id === 'BL-01' ? 'hook' : id === 'BL-04' ? 'build' : id === 'BL-05' ? 'spike' : 'neutral');
                }}
                className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
              >
                {BASE_LOOP_IDS.map((id) => (
                  <option key={id} value={id}>
                    {id}: {AUDIO_LIBRARY.baseLoops[id].name}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                <Layout className="w-3.5 h-3.5" /> Aspect Ratio
              </label>
              <div className="flex gap-1.5">
                {(['16:9', '9:16'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    disabled={disabled}
                    onClick={() => setScriptAspect(ratio)}
                    className={`flex-1 py-1 text-xs font-bold rounded-lg border transition-colors ${
                      scriptAspect === ratio
                        ? 'bg-black text-white border-black'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {ratio === '9:16' ? '9:16 Reel' : '16:9 Wide'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="block text-[11px] font-mono uppercase text-gray-500 mb-1">
                Ambient Motion FX
              </label>
              <select
                value={scriptAmbientFx}
                disabled={disabled}
                onChange={(e) => setScriptAmbientFx(e.target.value as AmbientFx)}
                className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
              >
                {(Object.keys(AMBIENT_FX_LABELS) as AmbientFx[]).map((fx) => (
                  <option key={fx} value={fx}>
                    {AMBIENT_FX_LABELS[fx]}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
              <label className="block text-[11px] font-mono uppercase text-gray-500 mb-1">
                Color Theme
              </label>
              <select
                value={scriptTheme}
                disabled={disabled}
                onChange={(e) => setScriptTheme(e.target.value as ColorTheme)}
                className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
              >
                {(Object.keys(COLOR_THEME_LABELS) as ColorTheme[]).map((theme) => (
                  <option key={theme} value={theme}>
                    {COLOR_THEME_LABELS[theme]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500">
              <Clock className="w-3.5 h-3.5" /> Minimum Duration Target (up to 25m):
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Auto (Script)', val: 0 },
                { label: '2m', val: 120 },
                { label: '5m', val: 300 },
                { label: '15m', val: 900 },
                { label: '20m (1200s)', val: 1200 },
                { label: '25m Max', val: 1500 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  disabled={disabled}
                  onClick={() => setScriptTargetSec(opt.val)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors ${
                    scriptTargetSec === opt.val
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              data-testid="build-direct-script-btn"
              disabled={disabled || !scriptText.trim()}
              onClick={() => handleDirectBuild(false)}
              className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm rounded-xl shadow-sm transition-all flex items-center justify-center gap-2"
            >
              <FileText className="w-4 h-4" />
              Build Scenes From Script
            </button>
            <button
              type="button"
              data-testid="start-blank-scenes-btn"
              disabled={disabled}
              onClick={() => handleDirectBuild(true)}
              className="py-3 px-4 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-800 font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-2"
            >
              <PlusSquare className="w-4 h-4" />
              Start Blank Scene-by-Scene
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {PRESET_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setPrompt(p.prompt);
                  setStylePreset(p.style);
                }}
                className="text-xs px-3 py-1.5 rounded-full bg-gray-100 hover:bg-blue-50 hover:text-blue-700 transition-colors font-medium text-gray-700 disabled:opacity-50"
              >
                {p.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAISubmit} className="space-y-4">
            <div>
              <label
                htmlFor="video-prompt-input"
                className="block text-xs font-mono uppercase tracking-wider text-gray-500 mb-1.5"
              >
                Video Topic or Script
              </label>
              <textarea
                id="video-prompt-input"
                rows={4}
                maxLength={20000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={disabled}
                placeholder="Describe the video you want to generate (e.g., 'Explain how GPS satellites calculate your exact location in 30 seconds' or a 15-20 minute documentary outline)..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 p-3.5 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
                <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                  <Clock className="w-3.5 h-3.5" /> Duration (
                  {targetDurationSec >= 60
                    ? `${Math.floor(targetDurationSec / 60)}m ${targetDurationSec % 60}s`
                    : `${targetDurationSec}s`}
                  )
                </label>
                <input
                  type="range"
                  min={10}
                  max={1500}
                  step={10}
                  value={targetDurationSec}
                  disabled={disabled}
                  onChange={(e) => setTargetDurationSec(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {[
                    { label: '30s', val: 30 },
                    { label: '5m', val: 300 },
                    { label: '15m', val: 900 },
                    { label: '20m', val: 1200 },
                    { label: '25m', val: 1500 },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      disabled={disabled}
                      onClick={() => setTargetDurationSec(p.val)}
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${
                        targetDurationSec === p.val
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
                <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                  <Layout className="w-3.5 h-3.5" /> Aspect Ratio
                </label>
                <div className="flex gap-1.5">
                  {(['16:9', '9:16'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      disabled={disabled}
                      onClick={() => setAspectRatio(ratio)}
                      className={`flex-1 py-1 text-xs font-bold rounded-lg border transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-black text-white border-black'
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {ratio === '9:16' ? '9:16 Reel' : '16:9 Wide'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-gray-100 bg-gray-50/50">
                <label className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-gray-500 mb-1">
                  <Film className="w-3.5 h-3.5" /> Visual Style
                </label>
                <select
                  value={stylePreset}
                  disabled={disabled}
                  onChange={(e) => setStylePreset(e.target.value as PlanRequest['stylePreset'])}
                  className="w-full text-xs font-medium bg-white border border-gray-200 rounded-lg px-2 py-1.5"
                >
                  <option value="auto">Auto Mix</option>
                  <option value="sketch_explainer">Whiteboard Sketch</option>
                  <option value="dark_documentary">Dark Documentary</option>
                  <option value="kinetic_brief">Kinetic Typography</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={disabled || prompt.trim().length < 3}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm rounded-xl shadow-sm transition-all flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              Generate Storyboard Plan (LLM)
            </button>
          </form>
        </>
      )}
    </div>
  );
};
