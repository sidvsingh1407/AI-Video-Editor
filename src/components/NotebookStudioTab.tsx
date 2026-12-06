import React, { useState } from 'react';
import {
  BookOpen,
  FileText,
  Globe,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import {
  KOKORO_VOICES,
  KOKORO_VOICE_LABELS,
  type AspectRatio,
  type ColorTheme,
  type KokoroVoiceId,
  type PlanRequest,
  type StoryboardPlan,
} from '../schemas/storyboard';
import type { NotebookSource } from '../types';
import {
  buildGroundedPromptEnvelope,
  buildNotebookOverviewPlan,
  ingestTextSource,
  type NotebookOverviewStyle,
} from '../engine/notebookStudio';
import { extractSourcePdfApi, extractSourceUrlApi } from '../services/aiService';

interface NotebookStudioTabProps {
  disabled: boolean;
  plannerConfigured: boolean | null;
  onSubmitAI: (req: PlanRequest) => void;
  onSubmitManual: (plan: StoryboardPlan) => void;
}

const SAMPLE_CORPUS_TEXT = `Long-context language models paired with deterministic provenance tracking eliminate blank-slate hallucination. By isolating sources into immutable spans, every claim maps directly back to a verified paragraph or timestamp.

In modern video synthesis, holding a single static frame for eight seconds causes viewer drop-off. Rotating visual modes across diagrams, data charts, kinetic typography, and dual-host dialogue keeps attention high across 6 to 8 minute deep dives.`;

export const NotebookStudioTab: React.FC<NotebookStudioTabProps> = ({
  disabled,
  plannerConfigured,
  onSubmitAI,
  onSubmitManual,
}) => {
  const [sources, setSources] = useState<NotebookSource[]>(() => [
    ingestTextSource({
      title: 'Grounded Synthesis Architecture',
      text: SAMPLE_CORPUS_TEXT,
      kind: 'text',
      sourceIndex: 0,
    }),
  ]);
  const [urlInput, setUrlInput] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteText, setNoteText] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const [overviewStyle, setOverviewStyle] = useState<NotebookOverviewStyle>('dual_host');
  const [focusPrompt, setFocusPrompt] = useState('');
  const [durationSec, setDurationSec] = useState(360); // Default 6 min
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [colorTheme, setColorTheme] = useState<ColorTheme>('midnight_tech');
  const [hostAVoice, setHostAVoice] = useState<KokoroVoiceId>('af_heart');
  const [hostBVoice, setHostBVoice] = useState<KokoroVoiceId>('am_michael');

  const handleAddUrl = async () => {
    const clean = urlInput.trim();
    if (!clean) return;
    setFetchingUrl(true);
    setSourceError(null);
    try {
      const res = await extractSourceUrlApi(clean);
      setSources((prev) => [
        ...prev,
        ingestTextSource({
          title: res.title,
          text: res.text,
          kind: 'url',
          domain: res.domain,
          sourceIndex: prev.length,
        }),
      ]);
      setUrlInput('');
    } catch (err: unknown) {
      setSourceError(err instanceof Error ? err.message : 'Failed to extract URL');
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleAddNote = () => {
    if (noteText.trim().length < 20) {
      setSourceError('Paste at least 20 characters of source text.');
      return;
    }
    setSourceError(null);
    setSources((prev) => [
      ...prev,
      ingestTextSource({
        title: noteTitle.trim() || `Source Note ${prev.length + 1}`,
        text: noteText.trim(),
        kind: 'text',
        sourceIndex: prev.length,
      }),
    ]);
    setNoteTitle('');
    setNoteText('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceError(null);
    try {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const text = isPdf ? await extractSourcePdfApi(file) : await file.text();
      if (text.trim().length < 20) {
        setSourceError('Uploaded file has too little readable text.');
        return;
      }
      setSources((prev) => [
        ...prev,
        ingestTextSource({
          title: file.name,
          text: text.slice(0, 60_000),
          kind: 'file',
          sourceIndex: prev.length,
        }),
      ]);
    } catch (err: unknown) {
      setSourceError(
        err instanceof Error ? err.message : 'Could not read uploaded file.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const totalSpans = sources.reduce((acc, s) => acc + s.spans.length, 0);
  const totalWords = sources.reduce((acc, s) => acc + s.wordCount, 0);

  const handleBuildDeterministic = () => {
    const plan = buildNotebookOverviewPlan({
      focusPrompt: focusPrompt.trim() || undefined,
      sources,
      overviewStyle,
      targetDurationSec: durationSec,
      aspectRatio,
      colorTheme,
      hostAVoice,
      hostBVoice,
    });
    onSubmitManual(plan);
  };

  const handleBuildWithAI = () => {
    const envelope = buildGroundedPromptEnvelope(
      sources,
      focusPrompt.trim(),
      durationSec,
      overviewStyle
    );
    onSubmitAI({
      prompt: envelope,
      targetDurationSec: durationSec,
      aspectRatio,
      stylePreset: 'dark_documentary',
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs text-indigo-950 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            <strong>NotebookLM Studio:</strong> Attach URLs, docs, or notes. Every scene is grounded in
            indexed spans (<code className="font-mono">[S1:1]</code>) with dynamic ~8s visual rotation.
          </span>
        </div>
        <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-700">
          {sources.length} source{sources.length === 1 ? '' : 's'} · {totalSpans} spans · {totalWords} words
        </span>
      </div>

      {/* Source Ingestion Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2.5 p-3.5 rounded-xl border border-gray-200 bg-gray-50/70">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" /> Add Web Page or YouTube URL
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                disabled={disabled || fetchingUrl}
                placeholder="https://youtube.com/watch?v=... or article URL"
              className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={disabled || fetchingUrl || !urlInput.trim()}
              onClick={() => void handleAddUrl()}
              className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
            >
              {fetchingUrl ? 'Fetching...' : 'Ingest'}
            </button>
          </div>

          <div className="pt-2 border-t border-gray-200 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Or Paste Text / Upload File
              </label>
              <label className="cursor-pointer text-[11px] font-semibold text-indigo-700 hover:underline flex items-center gap-1">
                <Upload className="w-3 h-3" /> Upload .pdf/.txt/.md
                <input
                  type="file"
                  accept=".pdf,.txt,.md,.csv,.json,application/pdf"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              disabled={disabled}
              placeholder="Source title (e.g., Q3 Research Paper)"
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <textarea
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              disabled={disabled}
              placeholder="Paste source paragraphs, study notes, or transcript..."
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={disabled || noteText.trim().length < 20}
              onClick={handleAddNote}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add Source to Notebook
            </button>
          </div>
          {sourceError && <p className="text-xs text-red-600 font-medium">{sourceError}</p>}
        </div>

        {/* Attached Sources List */}
        <div className="space-y-2 p-3.5 rounded-xl border border-gray-200 bg-gray-50/70 max-h-72 overflow-y-auto">
          <div className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
            Indexed Sources ({sources.length})
          </div>
          {sources.length === 0 ? (
            <p className="text-xs text-gray-500 py-4 text-center">No sources attached yet.</p>
          ) : (
            sources.map((src) => (
              <div
                key={src.id}
                className="rounded-lg border border-gray-200 bg-white p-2.5 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                      {src.id}
                    </span>
                    <span className="text-xs font-semibold truncate">{src.title}</span>
                  </div>
                  <p className="text-[11px] text-gray-500 font-mono mt-0.5">
                    {src.spans.length} spans · {src.wordCount} words{src.domain ? ` · ${src.domain}` : ''}
                  </p>
                  {src.spans[0] && (
                    <p className="text-[11px] text-gray-600 line-clamp-2 mt-1">
                      {src.spans[0].text}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSources((prev) => prev.filter((s) => s.id !== src.id))}
                  disabled={disabled}
                  className="text-gray-400 hover:text-red-600 p-1"
                  title="Remove source"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Studio Synthesis Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
            Studio Format
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setOverviewStyle('dual_host')}
              className={`px-2.5 py-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 ${
                overviewStyle === 'dual_host'
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-gray-700 border-gray-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Dual-Host
            </button>
            <button
              type="button"
              onClick={() => setOverviewStyle('video_overview')}
              className={`px-2.5 py-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1 ${
                overviewStyle === 'video_overview'
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-gray-700 border-gray-200'
              }`}
            >
              <Video className="w-3.5 h-3.5" /> Video Doc
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
            Target Length (8s/scene)
          </label>
          <select
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
            disabled={disabled}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs font-medium"
          >
            <option value={120}>2 min (~15 scenes)</option>
            <option value={360}>6 min (~45 scenes)</option>
            <option value={480}>8 min (~60 scenes)</option>
            <option value={720}>12 min (~90 scenes)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1 flex items-center gap-1">
            <Mic className="w-3 h-3" /> Host A Voice
          </label>
          <select
            value={hostAVoice}
            onChange={(e) => setHostAVoice(e.target.value as KokoroVoiceId)}
            disabled={disabled}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs font-medium"
          >
            {KOKORO_VOICES.map((v) => (
              <option key={v} value={v}>
                {KOKORO_VOICE_LABELS[v]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1 flex items-center gap-1">
            <Mic className="w-3 h-3" /> {overviewStyle === 'dual_host' ? 'Host B Voice' : 'Aspect Ratio'}
          </label>
          {overviewStyle === 'dual_host' ? (
            <select
              value={hostBVoice}
              onChange={(e) => setHostBVoice(e.target.value as KokoroVoiceId)}
              disabled={disabled}
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs font-medium"
            >
              {KOKORO_VOICES.map((v) => (
                <option key={v} value={v}>
                  {KOKORO_VOICE_LABELS[v]}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
              disabled={disabled}
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs font-medium"
            >
              <option value="16:9">16:9 Landscape</option>
              <option value="9:16">9:16 Vertical</option>
            </select>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={focusPrompt}
          onChange={(e) => setFocusPrompt(e.target.value)}
          disabled={disabled}
          placeholder="Optional focus question (e.g., Compare the core architectures and key trade-offs)..."
          className="flex-1 min-w-[240px] rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
        />
        <select
          value={colorTheme}
          onChange={(e) => setColorTheme(e.target.value as ColorTheme)}
          disabled={disabled}
          className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium"
        >
          <option value="midnight_tech">Midnight Tech</option>
          <option value="ivory_whiteboard">Ivory Whiteboard</option>
          <option value="warm_editorial">Warm Editorial</option>
          <option value="emerald_growth">Emerald Growth</option>
        </select>
        <button
          type="button"
          disabled={disabled || sources.length === 0}
          onClick={handleBuildDeterministic}
          className="px-4 py-2 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
        >
          <BookOpen className="w-3.5 h-3.5" /> Generate Grounded Overview
        </button>
        {plannerConfigured && (
          <button
            type="button"
            disabled={disabled || sources.length === 0}
            onClick={handleBuildWithAI}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" /> AI Synthesis
          </button>
        )}
      </div>
    </div>
  );
};
