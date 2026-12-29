import React, { useRef, useState } from 'react';
import { Palette, Plus, Trash2, Upload, User } from 'lucide-react';
import {
  ANIME_STYLE_PRESET_LABELS,
  ANIMATION_CADENCE_LABELS,
  type AnimeProjectMeta,
  type AnimeStylePreset,
  type AnimationCadence,
  type CharacterBibleEntry,
} from '../schemas/animePipeline';
import { KOKORO_VOICES, KOKORO_VOICE_LABELS } from '../schemas/storyboard';

interface CharacterBiblePanelProps {
  meta: AnimeProjectMeta;
  onChange: (next: AnimeProjectMeta) => void;
}

export const CharacterBiblePanel: React.FC<CharacterBiblePanelProps> = ({ meta, onChange }) => {
  const [name, setName] = useState('');
  const [loraName, setLoraName] = useState('');
  const [loraStrength, setLoraStrength] = useState(0.8);
  const [voiceId, setVoiceId] = useState<string>('am_fenrir');
  const [defaultPromptTags, setDefaultPromptTags] = useState('');
  const [uploadingCharId, setUploadingCharId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingCharIdRef = useRef<string | null>(null);

  const handleAddCharacter = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const entry: CharacterBibleEntry = {
      id: `char_${Date.now().toString(36)}`,
      name: trimmed,
      referenceImages: [],
      loraName: loraName.trim() || undefined,
      loraStrength,
      colorPalette: ['#111827', '#e11d48', '#38bdf8'],
      voiceId,
      defaultPromptTags: defaultPromptTags.trim(),
    };
    onChange({
      ...meta,
      characters: [...meta.characters, entry],
    });
    setName('');
    setLoraName('');
    setDefaultPromptTags('');
  };

  const handleRemoveCharacter = (id: string) => {
    onChange({
      ...meta,
      characters: meta.characters.filter((c) => c.id !== id),
    });
  };

  const handleTriggerUpload = (charId: string) => {
    pendingCharIdRef.current = charId;
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const charId = pendingCharIdRef.current;
    e.target.value = '';
    if (!file || !charId) return;
    setUploadingCharId(charId);
    setUploadError(null);
    try {
      const resp = await fetch('/api/anime/characters/upload', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'image/png',
          'x-file-name': file.name,
        },
        body: file,
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        throw new Error(data.error || 'Upload failed');
      }
      onChange({
        ...meta,
        characters: meta.characters.map((c) =>
          c.id === charId
            ? { ...c, referenceImages: [...c.referenceImages, data.url!] }
            : c
        ),
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload image');
    } finally {
      setUploadingCharId(null);
      pendingCharIdRef.current = null;
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-sm">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Palette className="w-4 h-4 text-rose-600" />
            Character Bible &amp; Style Preset
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Lock character turnarounds, LoRA weights, prompt anchors, and voice stems across shots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={meta.stylePreset}
            onChange={(e) =>
              onChange({ ...meta, stylePreset: e.target.value as AnimeStylePreset })
            }
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium"
          >
            {Object.entries(ANIME_STYLE_PRESET_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={meta.defaultCadence}
            onChange={(e) =>
              onChange({ ...meta, defaultCadence: e.target.value as AnimationCadence })
            }
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium"
          >
            {Object.entries(ANIMATION_CADENCE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {uploadError && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {uploadError}
        </div>
      )}

      {/* Existing Characters */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {meta.characters.map((char) => (
          <div
            key={char.id}
            className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                  {char.name}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Voice: {char.voiceId}
                  {char.loraName ? ` · LoRA: ${char.loraName} (${char.loraStrength ?? 0.8})` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveCharacter(char.id)}
                className="p-1 text-slate-400 hover:text-rose-600 rounded"
                title="Remove character"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {char.defaultPromptTags && (
              <p className="text-[11px] text-slate-600 font-mono bg-white border border-slate-200 rounded px-2 py-1 truncate">
                {char.defaultPromptTags}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {char.referenceImages.map((url, idx) => (
                <img
                  key={`${char.id}_${idx}`}
                  src={url}
                  alt={`${char.name} ref ${idx + 1}`}
                  className="w-10 h-10 object-cover rounded border border-slate-300 bg-white"
                />
              ))}
              <button
                type="button"
                disabled={uploadingCharId === char.id}
                onClick={() => handleTriggerUpload(char.id)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded border border-dashed border-slate-300 text-slate-600 hover:border-slate-500 hover:text-slate-900 bg-white"
              >
                <Upload className="w-3 h-3" />
                {uploadingCharId === char.id ? 'Uploading…' : 'Turnaround'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add Character Form */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2 pt-2 border-t border-slate-100">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Character name (e.g., Renji)"
          className="md:col-span-3 text-xs border border-slate-200 rounded-lg px-2.5 py-2"
        />
        <input
          type="text"
          value={loraName}
          onChange={(e) => setLoraName(e.target.value)}
          placeholder="LoRA filename (optional)"
          className="md:col-span-3 text-xs border border-slate-200 rounded-lg px-2.5 py-2"
        />
        <input
          type="number"
          step="0.05"
          min="0"
          max="2"
          value={loraStrength}
          onChange={(e) => setLoraStrength(Number(e.target.value))}
          title="LoRA Strength"
          className="md:col-span-1 text-xs border border-slate-200 rounded-lg px-2 py-2"
        />
        <select
          value={voiceId}
          onChange={(e) => setVoiceId(e.target.value)}
          className="md:col-span-2 text-xs border border-slate-200 rounded-lg px-2 py-2 bg-white"
        >
          {KOKORO_VOICES.map((v) => (
            <option key={v} value={v}>
              {KOKORO_VOICE_LABELS[v]}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={defaultPromptTags}
          onChange={(e) => setDefaultPromptTags(e.target.value)}
          placeholder="Prompt anchor tags..."
          className="md:col-span-2 text-xs border border-slate-200 rounded-lg px-2.5 py-2"
        />
        <button
          type="button"
          onClick={handleAddCharacter}
          className="md:col-span-1 inline-flex items-center justify-center gap-1 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg px-2.5 py-2"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </button>
      </div>
    </div>
  );
};
