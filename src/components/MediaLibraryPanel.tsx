import React, { useState } from 'react';
import { Film, Music, Search, Upload, Volume2 } from 'lucide-react';
import type { ScenePlan } from '../schemas/storyboard';
import type { LocalSceneClip } from '../types';

interface MediaSearchItem {
  id: string;
  kind: 'video' | 'image';
  title: string;
  previewUrl: string;
  proxyUrl: string;
  provider: string;
}

interface MediaLibraryPanelProps {
  scenes: ScenePlan[];
  localClips: Record<string, LocalSceneClip>;
  onUploadClip: (sceneId: string, file: File) => void;
  onAssignStock: (sceneId: string, item: MediaSearchItem) => void;
}

export function MediaLibraryPanel({
  scenes,
  localClips,
  onUploadClip,
  onAssignStock,
}: MediaLibraryPanelProps) {
  const [targetSceneId, setTargetSceneId] = useState<string>(scenes[0]?.id ?? '');
  const [query, setQuery] = useState('enterprise office technology');
  const [results, setResults] = useState<MediaSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const resp = await fetch(`/api/media/search?q=${encodeURIComponent(query.trim())}&aspectRatio=16:9`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { results?: MediaSearchItem[] };
      setResults(data.results ?? []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const clipEntries = Object.entries(localClips);

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#D6D1C7]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#C84B31] font-semibold">
            Centralized Assets · SSRF-Protected Proxy
          </p>
          <h2 className="text-xl font-bold text-[#0F172A]">Media &amp; Animation Library</h2>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-mono text-[#475569]">Target Scene:</span>
          <select
            value={targetSceneId}
            onChange={(e) => setTargetSceneId(e.target.value)}
            className="px-2.5 py-1.5 border border-[#D6D1C7] bg-white font-mono text-xs"
          >
            {scenes.map((s, i) => (
              <option key={s.id} value={s.id}>
                Scene #{i + 1} ({s.visualMode})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upload Local Assets (Video, Image, Lottie JSON, Rive .riv, VRM .vrm) */}
        <div className="border border-[#D6D1C7] bg-white p-4 space-y-3">
          <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A] flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5 text-[#C84B31]" />
            Upload Local Media / Rigs
          </h3>
          <p className="text-xs text-[#475569]">
            Supports MP4/WebM/GIF clips, images, Lottie <code>.json</code>, Rive <code>.riv</code>, and 3D <code>.vrm</code> avatars.
          </p>
          <label className="block border border-dashed border-[#0F172A] bg-[#F7F5F0] p-4 text-center text-xs font-medium cursor-pointer hover:bg-[#EFECE4]">
            Choose File for Scene
            <input
              type="file"
              accept="video/*,image/*,.json,.riv,.vrm"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && targetSceneId) onUploadClip(targetSceneId, file);
                e.target.value = '';
              }}
            />
          </label>

          <div className="space-y-1.5 pt-2 border-t border-[#EFECE4]">
            <p className="text-[11px] font-mono text-[#64748B]">
              Uploaded Scene Assets ({clipEntries.length})
            </p>
            {clipEntries.map(([sid, clip]) => (
              <div
                key={sid}
                className="flex items-center justify-between px-2 py-1.5 bg-[#F7F5F0] border border-[#D6D1C7] text-[11px] font-mono"
              >
                <span className="truncate">{clip.fileName}</span>
                <span className="uppercase text-[#C84B31]">{clip.kind}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Stock Media Search (Coverr / NASA / Wikimedia / Openverse) */}
        <div className="lg:col-span-2 border border-[#D6D1C7] bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A] flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-[#0F172A]" />
              Stock Media Proxy (Coverr · NASA · Wikimedia · Openverse)
            </h3>
            <div className="flex items-center gap-2 text-[11px] font-mono text-[#1B4332]">
              <Music className="w-3.5 h-3.5" />
              <Volume2 className="w-3.5 h-3.5" />
              Python Audio/SFX Pipeline Ready
            </div>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="flex-1 px-3 py-1.5 text-xs border border-[#D6D1C7] bg-[#F7F5F0]"
              placeholder="Search stock B-roll or imagery..."
            />
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0F172A] text-white cursor-pointer disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {results.length === 0 ? (
            <p className="text-xs text-[#64748B] py-6 text-center border border-dashed border-[#D6D1C7]">
              Search above to browse allowlisted stock footage and assign directly to the target scene.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {results.slice(0, 6).map((item) => (
                <div key={item.id} className="border border-[#D6D1C7] p-2 space-y-2 bg-[#F7F5F0]">
                  <div className="text-[10px] font-mono uppercase text-[#C84B31]">
                    {item.provider} · {item.kind}
                  </div>
                  <p className="text-xs font-medium text-[#0F172A] truncate">{item.title}</p>
                  <button
                    type="button"
                    onClick={() => targetSceneId && onAssignStock(targetSceneId, item)}
                    className="w-full py-1 text-[11px] font-semibold bg-[#0F172A] text-white hover:bg-[#1E293B] cursor-pointer"
                  >
                    Assign to Scene
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
