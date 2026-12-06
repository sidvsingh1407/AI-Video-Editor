import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Film,
  Globe,
  Image as ImageIcon,
  Palette,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  KOKORO_VOICES,
  KOKORO_VOICE_LABELS,
  type AspectRatio,
  type BusinessDna,
  type KokoroVoiceId,
  type StoryboardPlan,
} from '../schemas/storyboard';
import type { BrandPostSpec, PostAspectRatio } from '../types';
import { extractBrandDnaApi, generateStudioBackdropApi } from '../services/aiService';
import {
  applyConversationalPostEdit,
  buildBrandCampaignPlan,
  CAMPAIGN_GOAL_LABELS,
  DEFAULT_BUSINESS_DNA,
  generateCampaignPostSpecs,
  type CampaignGoal,
} from '../engine/pomelliCampaign';
import { getPostDimensions, renderBrandPostCanvas } from '../engine/postLayoutSolver';
import { ensureGoogleFontLoaded } from '../lib/fontLoader';

interface PomelliStudioTabProps {
  disabled: boolean;
  onSubmitManual: (plan: StoryboardPlan) => void;
}

export const PomelliStudioTab: React.FC<PomelliStudioTabProps> = ({
  disabled,
  onSubmitManual,
}) => {
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [dna, setDna] = useState<BusinessDna>(DEFAULT_BUSINESS_DNA);

  // Campaign Video state
  const [goal, setGoal] = useState<CampaignGoal>('product_launch');
  const [videoAspect, setVideoAspect] = useState<AspectRatio>('9:16');
  const [videoDurationSec, setVideoDurationSec] = useState(45);
  const [voiceId, setVoiceId] = useState<KokoroVoiceId>('af_nova');
  const [customBrief, setCustomBrief] = useState('');

  // Post / Ad Designer state
  const [postAspect, setPostAspect] = useState<PostAspectRatio>('1:1');
  const [posts, setPosts] = useState<BrandPostSpec[]>(() =>
    generateCampaignPostSpecs(DEFAULT_BUSINESS_DNA, 'product_launch', '1:1')
  );
  const [selectedPostIdx, setSelectedPostIdx] = useState(0);
  const [editPrompt, setEditPrompt] = useState('');
  const [productImageEl, setProductImageEl] = useState<HTMLImageElement | null>(null);
  const [productImageUrl, setProductImageUrl] = useState<string | null>(null);
  const [backdropImageEl, setBackdropImageEl] = useState<HTMLImageElement | null>(null);
  const [generatingBackdrop, setGeneratingBackdrop] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    return () => {
      if (productImageUrl) URL.revokeObjectURL(productImageUrl);
    };
  }, [productImageUrl]);

  // Regenerate post templates whenever Business DNA, goal, or aspect ratio changes
  useEffect(() => {
    setPosts(generateCampaignPostSpecs(dna, goal, postAspect, productImageUrl || undefined));
    setSelectedPostIdx(0);
  }, [dna, goal, postAspect, productImageUrl]);

  const activePost = posts[selectedPostIdx] || posts[0];

  // Render active post onto preview canvas (after loading brand fonts)
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !activePost) return;
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      const dims = getPostDimensions(activePost.aspectRatio);
      canvas.width = dims.width;
      canvas.height = dims.height;
      renderBrandPostCanvas(ctx, dna, activePost, productImageEl, backdropImageEl);
    };
    draw();
    void Promise.all([
      ensureGoogleFontLoaded(dna.typography.headingFont),
      ensureGoogleFontLoaded(dna.typography.bodyFont),
    ]).then(draw);
    return () => {
      cancelled = true;
    };
  }, [dna, activePost, productImageEl, backdropImageEl]);

  const handleExtractBrand = async () => {
    const clean = websiteUrl.trim();
    if (!clean) return;
    setExtracting(true);
    setExtractError(null);
    try {
      const extracted = await extractBrandDnaApi(clean);
      setDna(extracted);
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Brand extraction failed');
    } finally {
      setExtracting(false);
    }
  };

  const handleProductPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (productImageUrl) URL.revokeObjectURL(productImageUrl);
      setProductImageUrl(url);
      setProductImageEl(img);
    };
    img.src = url;
    e.target.value = '';
  };

  const handleQuickEdit = (instruction: string) => {
    if (!instruction.trim() || !activePost) return;
    const updated = applyConversationalPostEdit(activePost, dna, instruction);
    setPosts((prev) => prev.map((p, idx) => (idx === selectedPostIdx ? updated : p)));
    setEditPrompt('');
  };

  const handleGenerateBackdrop = async () => {
    setGeneratingBackdrop(true);
    setExtractError(null);
    try {
      const dataUrl = await generateStudioBackdropApi(
        `${dna.aestheticStyle.replace(/_/g, ' ')} studio backdrop for ${dna.brandName}, ${dna.industry || 'brand'}, palette ${dna.palette.primary} and ${dna.palette.accent}`,
        postAspect
      );
      const img = new Image();
      img.onload = () => setBackdropImageEl(img);
      img.src = dataUrl;
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error ? err.message : 'AI backdrop generation unavailable'
      );
    } finally {
      setGeneratingBackdrop(false);
    }
  };

  const handleDownloadPost = () => {
    const canvas = canvasRef.current;
    if (!canvas || !activePost) return;
    const link = document.createElement('a');
    link.download = `${dna.brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${activePost.aspectRatio.replace(':', 'x')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleBuildCampaignVideo = () => {
    const plan = buildBrandCampaignPlan({
      brandDna: dna,
      goal,
      aspectRatio: videoAspect,
      targetDurationSec: videoDurationSec,
      voiceId,
      customBrief,
    });
    onSubmitManual(plan);
  };

  return (
    <div className="space-y-5">
      {/* 1. Website-to-Business DNA Extraction Bar */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              <strong>Pomelli Business DNA:</strong> Extract colors, typography, tagline, and brand
              voice from any public company website — then generate on-brand posts &amp; videos.
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[240px] relative">
            <Globe className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              disabled={disabled || extracting}
              placeholder="Enter company website (e.g., stripe.com or https://linear.app)"
              className="w-full rounded-lg border border-emerald-200 bg-white pl-8 pr-3 py-2 text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={disabled || extracting || !websiteUrl.trim()}
            onClick={() => void handleExtractBrand()}
            className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold uppercase tracking-wider disabled:opacity-50"
          >
            {extracting ? 'Analyzing Site...' : 'Extract Business DNA'}
          </button>
        </div>
        {extractError && <p className="text-xs text-red-600 font-medium">{extractError}</p>}
      </div>

      {/* 2. Editable Brand Book + Post Designer Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Editable Business DNA Brand Book */}
        <div className="lg:col-span-5 space-y-3 p-4 rounded-xl border border-gray-200 bg-gray-50/70">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700">
              Brand Book (Editable DNA)
            </h3>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-600">
              {dna.aestheticStyle}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
                Brand Name
              </label>
              <input
                type="text"
                value={dna.brandName}
                onChange={(e) => setDna({ ...dna, brandName: e.target.value || 'Brand' })}
                className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
                CTA Text
              </label>
              <input
                type="text"
                value={dna.ctaText || ''}
                onChange={(e) => setDna({ ...dna, ctaText: e.target.value })}
                className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
              Tagline / Positioning
            </label>
            <input
              type="text"
              value={dna.tagline}
              onChange={(e) => setDna({ ...dna, tagline: e.target.value || 'Modern Brand' })}
              className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
              Extracted Brand Palette
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  ['primary', 'Primary'],
                  ['accent', 'Accent'],
                  ['background', 'Bg'],
                  ['surface', 'Surface'],
                  ['text', 'Text'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-white border border-gray-200 cursor-pointer"
                >
                  <input
                    type="color"
                    value={dna.palette[key]}
                    onChange={(e) =>
                      setDna({
                        ...dna,
                        palette: { ...dna.palette, [key]: e.target.value },
                      })
                    }
                    className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <span className="text-[10px] font-mono text-gray-600">{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
                Heading Font
              </label>
              <input
                type="text"
                value={dna.typography.headingFont}
                onChange={(e) =>
                  setDna({
                    ...dna,
                    typography: { ...dna.typography, headingFont: e.target.value || 'Space Grotesk' },
                  })
                }
                className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
                Body Font
              </label>
              <input
                type="text"
                value={dna.typography.bodyFont}
                onChange={(e) =>
                  setDna({
                    ...dna,
                    typography: { ...dna.typography, bodyFont: e.target.value || 'Inter' },
                  })
                }
                className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-500 mb-1">
              Brand Tone Tags
            </label>
            <div className="flex flex-wrap gap-1.5">
              {dna.toneTags.map((tag, i) => (
                <span
                  key={`${tag}-${i}`}
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* Campaign Video Generator */}
          <div className="pt-3 border-t border-gray-200 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5" /> Brand-Locked Video Campaign
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={goal}
                onChange={(e) => setGoal(e.target.value as CampaignGoal)}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs"
              >
                {Object.entries(CAMPAIGN_GOAL_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                value={videoAspect}
                onChange={(e) => setVideoAspect(e.target.value as AspectRatio)}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs"
              >
                <option value="9:16">9:16 Reels / Shorts</option>
                <option value="16:9">16:9 Widescreen</option>
              </select>
              <select
                value={videoDurationSec}
                onChange={(e) => setVideoDurationSec(Number(e.target.value))}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs"
              >
                <option value={30}>30s Ad Spot</option>
                <option value={60}>60s Product Story</option>
                <option value={120}>2m Brand Overview</option>
              </select>
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value as KokoroVoiceId)}
                className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs"
              >
                {KOKORO_VOICES.map((v) => (
                  <option key={v} value={v}>
                    {KOKORO_VOICE_LABELS[v]}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={customBrief}
              onChange={(e) => setCustomBrief(e.target.value)}
              placeholder="Optional campaign angle (e.g., Spring launch 20% faster workflow)..."
              className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={handleBuildCampaignVideo}
              className="w-full py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate On-Brand Video
            </button>
          </div>
        </div>

        {/* Right: Multi-Aspect-Ratio Social Post & Photoshoot Designer */}
        <div className="lg:col-span-7 space-y-3 p-4 rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5" /> Post &amp; Ad Creative Studio
            </h3>
            <div className="flex items-center gap-1.5">
              {(['1:1', '4:5', '9:16', '16:9'] as PostAspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setPostAspect(ratio)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border ${
                    postAspect === ratio
                      ? 'bg-black text-white border-black'
                      : 'bg-gray-50 text-gray-700 border-gray-200'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          {/* Layout Variant Selector + Product Upload */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {posts.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPostIdx(idx)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    selectedPostIdx === idx
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-white text-gray-600 border-gray-200'
                  }`}
                >
                  {p.layoutVariant.replace('_', ' ')}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled || generatingBackdrop}
                onClick={() => void handleGenerateBackdrop()}
                className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" /> {generatingBackdrop ? 'Generating...' : 'AI Backdrop'}
              </button>
              <label className="cursor-pointer px-2.5 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-[11px] font-semibold flex items-center gap-1">
                <Upload className="w-3 h-3" /> {productImageEl ? 'Change Product Photo' : 'Add Product Photo'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleProductPhotoUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Live Canvas Preview */}
          <div className="bg-gray-100 rounded-xl p-3 flex items-center justify-center overflow-hidden">
            <canvas
              ref={canvasRef}
              className="max-h-[340px] max-w-full w-auto h-auto rounded-lg shadow-md object-contain"
            />
          </div>

          {/* Conversational Quick-Edit + Export PNG */}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleQuickEdit(editPrompt);
                }
              }}
              placeholder='Quick edit: "make tone editorial", "bold promo", "stat proof", "book a demo"...'
              className="flex-1 min-w-[200px] rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleQuickEdit(editPrompt)}
              disabled={!editPrompt.trim()}
              className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <Wand2 className="w-3.5 h-3.5" /> Apply
            </button>
            <button
              type="button"
              onClick={handleDownloadPost}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Download PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
