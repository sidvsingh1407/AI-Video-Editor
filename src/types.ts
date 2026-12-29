export * from './schemas/storyboard';
export * from './schemas/animePipeline';

import type { AnimeProjectMeta } from './schemas/animePipeline';

import type {
  AudioCuePlan,
  CaptionSegment,
  ScenePlan,
  StoryboardPlan,
} from './schemas/storyboard';

export type PipelineStatus =
  | 'IDLE'
  | 'PLANNING'
  | 'PLAN_REVIEW'
  | 'ASSET_SYNTHESIS'
  | 'AUDIO_CAPTION_SYNC'
  | 'PREVIEW_READY'
  | 'RENDERING'
  | 'EXPORT_READY'
  | 'FAILED_RECOVERABLE';

export interface StockAsset {
  id: string;
  provider: 'coverr' | 'wikimedia' | 'nasa' | 'openverse';
  title: string;
  kind: 'video' | 'image';
  proxyUrl: string;
  durationSec?: number;
  width?: number;
  height?: number;
  license: string;
}

export interface LoadedStockMedia {
  kind: 'video' | 'image';
  blobUrl: string;
  title: string;
  provider: StockAsset['provider'];
  videoEl?: HTMLVideoElement;
  imageEl?: HTMLImageElement;
}

export interface CustomSceneAsset {
  kind: 'vrm' | 'lottie' | 'rive';
  blobUrl: string;
  fileName: string;
  lottieData?: Record<string, unknown>;
  riveBuffer?: ArrayBuffer;
}

export interface SynthesizedScene extends ScenePlan {
  actualDurationSec: number;
  startSec: number;
  endSec: number;
  ttsAudioBuffer?: AudioBuffer;
  captions?: CaptionSegment;
  stockMedia?: LoadedStockMedia;
  customAsset?: CustomSceneAsset;
  fallbackReason?: string;
}

export interface ScheduledAudioCue {
  phase: AudioCuePlan['phase'];
  type: 'baseLoop' | 'emotionalOverlay' | 'eventTrigger';
  id: string;
  startSec: number;
  durationSec: number;
  volume: number;
}

export interface TimelineBundle {
  plan: StoryboardPlan;
  scenes: SynthesizedScene[];
  totalDurationSec: number;
  masterAudioBuffer?: AudioBuffer;
  masterNarrationBuffer?: AudioBuffer;
  masterCaptions?: CaptionSegment[];
  alignmentSource?: 'whisper' | 'proportional_fallback';
  sampleRate?: number;
  renderAudioChunk?: (startSec: number, durationSec: number) => Promise<AudioBuffer>;
  audioEvents: ScheduledAudioCue[];
  audioEnvelope?: number[];
  envelopeSampleRateHz?: number;
  bpm?: number;
  animeProject?: AnimeProjectMeta;
}

export interface LocalSceneClip {
  blobUrl: string;
  kind: 'video' | 'image' | 'vrm' | 'lottie' | 'rive';
  fileName: string;
}

export interface DjRemixConfig {
  enabled: boolean;
  sourceName: string;
  sourceBuffer?: AudioBuffer;
  detectedBpm: number;
  firstBeatOffsetSec: number;
  playbackRate: number;
  trimStartSec: number;
  sliceMode: 'full' | 'drop_loop' | 'stutter_8bar';
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  filterSweep: 'none' | 'lowpass_warm' | 'highpass_riser';
  echoAmount: number;
  drumOverdub: 'none' | 'four_on_floor' | 'trap_hats' | 'breakbeat';
  trackGain: number;
}

export interface ExportResult {
  blob?: Blob;
  url?: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  durationSec: number;
  sizeBytes: number;
  savedFileName?: string;
  streamedToDisk?: boolean;
}

export interface PipelineProgress {
  stage: PipelineStatus;
  percent: number;
  message: string;
  detail?: string;
}

export interface CorpusSpan {
  spanId: string;
  sourceId: string;
  index: number;
  heading?: string;
  text: string;
  keywords: string[];
}

export interface NotebookSource {
  id: string;
  title: string;
  kind: 'text' | 'url' | 'file';
  domain?: string;
  wordCount: number;
  spans: CorpusSpan[];
  createdAt: number;
}

export type PostAspectRatio = '1:1' | '4:5' | '9:16' | '16:9';

export interface BrandPostSpec {
  id: string;
  headline: string;
  subhead: string;
  ctaText: string;
  badgeText: string;
  aspectRatio: PostAspectRatio;
  layoutVariant: 'studio_hero' | 'editorial_card' | 'bold_promo' | 'stat_spotlight';
  productImageUrl?: string;
  metricValue?: string;
  metricLabel?: string;
}
