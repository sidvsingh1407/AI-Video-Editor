import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import type { BusinessDna, StoryboardPlan } from '../schemas/storyboard';
import {
  DEFAULT_TARKAYA_BRAND_CONFIG,
  type TarkayaBrandConfig,
} from '../data/tarkayaBrandDna';

interface BrandStudioPanelProps {
  brandConfig: TarkayaBrandConfig;
  onUpdateBrandConfig: (next: TarkayaBrandConfig) => void;
  currentPlan?: StoryboardPlan | null;
  onApplyBrandToPlan?: (dna: BusinessDna) => void;
}

export function BrandStudioPanel({
  brandConfig,
  onUpdateBrandConfig,
  currentPlan,
  onApplyBrandToPlan,
}: BrandStudioPanelProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  const { dna, tokens } = brandConfig;

  const handleRefreshFromWebsite = async () => {
    setRefreshing(true);
    setRefreshMsg(null);
    try {
      const resp = await fetch('/api/brand/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://tarkaya.com' }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { brandDna?: BusinessDna };
      if (data.brandDna) {
        onUpdateBrandConfig({
          ...brandConfig,
          dna: {
            ...data.brandDna,
            palette: { ...dna.palette },
            typography: { ...dna.typography },
          },
          extractedAt: new Date().toISOString(),
        });
        setRefreshMsg('Refreshed Brand DNA from tarkaya.com');
      }
    } catch {
      setRefreshMsg('Using cached tarkaya.com Brand DNA (live refresh requires server network).');
    } finally {
      setRefreshing(false);
    }
  };

  const handleReset = () => {
    onUpdateBrandConfig(DEFAULT_TARKAYA_BRAND_CONFIG);
    setRefreshMsg('Restored official tarkaya.com baseline tokens.');
  };

  const updatePalette = (key: keyof BusinessDna['palette'], value: string) => {
    onUpdateBrandConfig({
      ...brandConfig,
      dna: {
        ...dna,
        palette: { ...dna.palette, [key]: value },
      },
    });
  };

  const autoMoodScenes = currentPlan?.scenes.filter((s) => !s.colorTheme || s.colorTheme === 'auto_mood').length ?? 0;
  const overrideScenes = (currentPlan?.scenes.length ?? 0) - autoMoodScenes;

  return (
    <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#D6D1C7]">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#C84B31] font-semibold">
            Brand Intelligence · Source: {brandConfig.sourceUrl}
          </p>
          <h2 className="text-xl font-bold text-[#0F172A]">
            Tarkaya Brand Studio ({brandConfig.pronunciation})
          </h2>
          <p className="text-xs text-[#475569] mt-0.5">
            Cached official visual identity. Edit overrides below without losing extracted baseline.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 text-xs font-medium border border-[#D6D1C7] bg-white text-[#0F172A] hover:border-[#0F172A] rounded-sm cursor-pointer"
          >
            Restore Baseline
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshFromWebsite()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F172A] text-white hover:bg-[#1E293B] rounded-sm cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh from tarkaya.com
          </button>
          {currentPlan && onApplyBrandToPlan && (
            <button
              type="button"
              onClick={() => onApplyBrandToPlan(dna)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#C84B31] text-white hover:opacity-90 rounded-sm cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Apply to Current Video
            </button>
          )}
        </div>
      </div>

      {refreshMsg && (
        <div className="px-3 py-2 border border-[#D6D1C7] bg-white text-xs font-mono text-[#0F172A]">
          {refreshMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Official Logo Variations */}
        <div className="border border-[#D6D1C7] bg-white p-4 space-y-4">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[#475569] font-semibold">
            Official Logo Marks
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#0F172A] p-4 flex items-center gap-2.5 text-white border border-[#0F172A]">
              <span dangerouslySetInnerHTML={{ __html: brandConfig.logoSvg }} />
              <span className="font-bold text-sm tracking-tight">TARKAYA</span>
            </div>
            <div className="bg-[#F7F5F0] p-4 flex items-center gap-2.5 text-[#0F172A] border border-[#D6D1C7]">
              <div className="bg-[#0F172A] p-1">
                <span dangerouslySetInnerHTML={{ __html: brandConfig.logoSvg }} />
              </div>
              <span className="font-bold text-sm tracking-tight">TARKAYA</span>
            </div>
          </div>
          <div className="text-[11px] font-mono text-[#64748B] space-y-1 pt-2 border-t border-[#EFECE4]">
            {brandConfig.attribution.map((attr, i) => (
              <p key={i}>{attr}</p>
            ))}
            <p>Cached: {new Date(brandConfig.extractedAt).toLocaleString()}</p>
          </div>
        </div>

        {/* Color Palette & Tokens */}
        <div className="border border-[#D6D1C7] bg-white p-4 space-y-4">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[#475569] font-semibold">
            Color Palette &amp; CSS Tokens
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {(['primary', 'secondary', 'background', 'surface', 'accent', 'text'] as const).map(
              (key) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 p-2 border border-[#EFECE4] bg-[#F7F5F0]/60 text-xs"
                >
                  <span className="font-mono capitalize text-[#475569]">{key}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[#0F172A]">
                      {dna.palette[key]}
                    </span>
                    <input
                      type="color"
                      value={dna.palette[key]}
                      onChange={(e) => updatePalette(key, e.target.value)}
                      className="w-6 h-6 border border-[#D6D1C7] cursor-pointer bg-transparent"
                    />
                  </div>
                </label>
              )
            )}
          </div>
          <div className="text-[11px] font-mono text-[#64748B] pt-2 border-t border-[#EFECE4]">
            Tokens: --bg-primary {tokens.bgPrimary} · --accent-signal {tokens.accentSignal} · --accent-green {tokens.accentGreen}
          </div>
        </div>

        {/* Typography & Brand Consistency */}
        <div className="border border-[#D6D1C7] bg-white p-4 space-y-4">
          <h3 className="text-xs font-mono uppercase tracking-wider text-[#475569] font-semibold">
            Typography &amp; Consistency
          </h3>
          <div className="space-y-2 border-b border-[#EFECE4] pb-3">
            <p className="text-base font-bold text-[#0F172A]">{dna.typography.headingFont}</p>
            <p className="text-xs text-[#475569]">
              Body: {dna.typography.bodyFont} · Telemetry: IBM Plex Mono
            </p>
            <p className="text-xs text-[#0F172A] italic">“{dna.tagline}”</p>
          </div>
          {currentPlan ? (
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#1B4332]">
                <ShieldCheck className="w-4 h-4" />
                Active Storyboard Brand Audit
              </div>
              <div className="flex items-center justify-between text-[#475569]">
                <span>Scenes using Brand DNA (`auto_mood`)</span>
                <span className="font-mono font-semibold text-[#0F172A]">{autoMoodScenes}</span>
              </div>
              <div className="flex items-center justify-between text-[#475569]">
                <span>Manual theme overrides</span>
                <span className="font-mono font-semibold text-[#0F172A]">{overrideScenes}</span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#1B4332] pt-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {currentPlan.brandDna ? 'Brand DNA attached to storyboard' : 'Click "Apply to Current Video" to attach'}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#64748B]">
              Open or create a project to inspect per-scene brand consistency.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
