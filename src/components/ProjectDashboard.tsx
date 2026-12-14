import React, { useRef } from 'react';
import {
  Copy,
  FilePlus2,
  FolderOpen,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { StoryboardPlanSchema, type StoryboardPlan } from '../schemas/storyboard';
import { TARKAYA_OFFICIAL_PRESETS } from '../data/tarkayaBrandDna';

export interface SavedStudioProject {
  id: string;
  title: string;
  aspectRatio: '16:9' | '9:16';
  durationSec: number;
  sceneCount: number;
  status: 'draft' | 'ready' | 'completed';
  updatedAt: string;
  plan: StoryboardPlan;
}

export const PROJECTS_STORAGE_KEY = 'tarkaya_studio_projects_v1';

export function loadSavedProjects(): SavedStudioProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedStudioProject[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjectsList(projects: SavedStudioProject[]): void {
  try {
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

interface ProjectDashboardProps {
  projects: SavedStudioProject[];
  onOpenProject: (project: SavedStudioProject) => void;
  onCreateNew: () => void;
  onLoadPreset: (plan: StoryboardPlan) => void;
  onImportPlan: (plan: StoryboardPlan) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
}

export function ProjectDashboard({
  projects,
  onOpenProject,
  onCreateNew,
  onLoadPreset,
  onImportPlan,
  onDuplicateProject,
  onDeleteProject,
}: ProjectDashboardProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const parsed = StoryboardPlanSchema.parse(raw);
      onImportPlan(parsed);
    } catch (err) {
      alert(err instanceof Error ? `Invalid storyboard JSON: ${err.message}` : 'Failed to import JSON');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[#D6D1C7]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#C84B31] font-semibold">
            Tarkaya Video Studio · Ta-rk-ya
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F172A] mt-1">
            Production Projects
          </h2>
          <p className="text-sm text-[#475569] mt-0.5">
            Create, reopen, or import scene-based video projects powered by Tarkaya Brand DNA.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#0F172A] bg-white text-[#0F172A] hover:bg-[#EFECE4] rounded-sm cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Project JSON
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F172A] text-white hover:bg-[#1E293B] rounded-sm cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#C84B31]" />
            Create New Project
          </button>
        </div>
      </div>

      {/* Official Tarkaya Presets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[#475569] font-semibold">
            Official Tarkaya Production Blueprints
          </h3>
          <span className="text-[11px] font-mono text-[#64748B]">Editable Scene-by-Scene</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {TARKAYA_OFFICIAL_PRESETS.map((preset) => (
            <div
              key={preset.id}
              className="border border-[#D6D1C7] bg-white p-4 flex flex-col justify-between gap-3 hover:border-[#0F172A] transition"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#0F172A] text-white">
                      {preset.plan.aspectRatio}
                    </span>
                    <span className="text-[11px] font-mono text-[#64748B]">
                      {preset.plan.targetDurationSec}s · {preset.plan.scenes.length} scenes
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#0F172A] mt-2">{preset.label}</h4>
                  <p className="text-xs text-[#475569] mt-1">{preset.description}</p>
                </div>
              </div>
              <div className="flex items-center justify-end pt-2 border-t border-[#EFECE4]">
                <button
                  type="button"
                  onClick={() => onLoadPreset(structuredClone(preset.plan))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#C84B31] text-white hover:opacity-90 rounded-sm cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Open in Studio
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Saved Projects */}
      <section className="space-y-3">
        <h3 className="text-xs font-mono uppercase tracking-wider text-[#475569] font-semibold">
          Recent Projects ({projects.length})
        </h3>
        {projects.length === 0 ? (
          <div className="border border-dashed border-[#D6D1C7] bg-white/70 p-8 text-center">
            <p className="text-sm font-medium text-[#0F172A]">No saved projects yet</p>
            <p className="text-xs text-[#64748B] mt-1">
              Create a new project or open an official blueprint above; saved work appears here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="border border-[#D6D1C7] bg-white p-4 flex flex-col justify-between gap-3 hover:border-[#0F172A] transition"
              >
                <div>
                  <div className="h-24 bg-[#0F172A] text-white p-3 flex flex-col justify-between mb-3 border border-[#0F172A]">
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="px-1.5 py-0.5 bg-[#C84B31] text-white uppercase">
                        {proj.status}
                      </span>
                      <span className="text-slate-300">
                        {proj.aspectRatio} · {Math.round(proj.durationSec)}s
                      </span>
                    </div>
                    <p className="text-xs font-semibold truncate">{proj.title}</p>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B]">
                    <span>{proj.sceneCount} scenes</span>
                    <span>{new Date(proj.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#EFECE4]">
                  <button
                    type="button"
                    onClick={() => onOpenProject(proj)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] hover:text-[#C84B31] cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onDuplicateProject(proj.id)}
                      title="Duplicate project"
                      className="p-1 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      title="Delete project"
                      className="p-1 text-[#475569] hover:text-[#C84B31] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
