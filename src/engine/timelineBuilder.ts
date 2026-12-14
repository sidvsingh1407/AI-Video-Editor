import type { ScenePlan, StoryboardPlan } from '../schemas/storyboard';
import {
  buildAudioTimelineFromScenes,
  MASTER_SAMPLE_RATE,
  renderMasterAudioMix,
  renderMasterAudioWindow,
} from '../lib/audioEngine';
import { searchStockAssets } from '../services/aiService';
import type {
  CustomSceneAsset,
  DjRemixConfig,
  LoadedStockMedia,
  LocalSceneClip,
  PipelineProgress,
  StockAsset,
  SynthesizedScene,
  TimelineBundle,
} from '../types';
import { preloadVrmAsset } from './animeVrmRenderer';
import {
  alignWordsProportionally,
  normalizeWhisperChunks,
  validateCaptionWordsAgainstMaster,
} from './captionAligner';
import {
  mapScenesToMasterNarration,
  stitchContinuousNarration,
  type MasterNarrationResult,
} from './narrationMaster';

export class AssetRegistry {
  private blobUrls = new Set<string>();
  private mediaElements = new Set<HTMLVideoElement | HTMLImageElement>();

  createBlobUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.blobUrls.add(url);
    return url;
  }

  trackElement(el: HTMLVideoElement | HTMLImageElement) {
    this.mediaElements.add(el);
  }

  dispose() {
    for (const el of this.mediaElements) {
      if (el instanceof HTMLVideoElement) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } else {
        el.src = '';
      }
    }
    this.mediaElements.clear();

    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls.clear();
  }
}

export function reconcileSceneDurations(
  scenes: ScenePlan[],
  ttsDurationsSec: Array<number | null>,
  pausePadSec = 0.4
): Array<{ startSec: number; endSec: number; actualDurationSec: number }> {
  let cursor = 0;
  return scenes.map((scene, i) => {
    const ttsDur = ttsDurationsSec[i];
    // Dual-host conversational turns use tighter 0.18s turn-taking gaps
    const effectivePad = scene.speakerLabel ? Math.min(pausePadSec, 0.18) : pausePadSec;
    const spokenWithPad = ttsDur && ttsDur > 0 ? ttsDur + effectivePad : 0;
    const actualDurationSec = Number(Math.max(scene.minDurationSec, spokenWithPad).toFixed(3));
    const startSec = Number(cursor.toFixed(3));
    const endSec = Number((cursor + actualDurationSec).toFixed(3));
    cursor = endSec;
    return { startSec, endSec, actualDurationSec };
  });
}

function pcmToAudioBuffer(samples: Float32Array, sampleRate: number): AudioBuffer {
  const ctx = new OfflineAudioContext(1, Math.max(1, samples.length), sampleRate);
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  const channel = buffer.getChannelData(0);
  channel.set(samples);
  return buffer;
}

async function resampleTo16kMono(audioBuffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;
  const targetFrames = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offline = new OfflineAudioContext(1, targetFrames, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

function runTtsSynthesis(
  scenes: ScenePlan[],
  signal: AbortSignal,
  onProgress: (p: PipelineProgress) => void
): Promise<AudioBuffer[]> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const worker = new Worker(new URL('../workers/ttsWorker.ts', import.meta.url), {
      type: 'module',
    });

    let settled = false;
    const buffers: AudioBuffer[] = [];
    let currentIndex = 0;

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort);

    const requestNext = () => {
      if (currentIndex >= scenes.length) {
        settled = true;
        cleanup();
        resolve(buffers);
        return;
      }
      const scene = scenes[currentIndex];
      onProgress({
        stage: 'ASSET_SYNTHESIS',
        percent: 15 + Math.round((currentIndex / scenes.length) * 35),
        message: `Synthesizing voiceover (Scene ${currentIndex + 1}/${scenes.length})`,
      });
      worker.postMessage({
        type: 'synthesize',
        id: `tts-${currentIndex}`,
        text: scene.narration,
        voice: scene.voiceId || 'af_heart',
        speed: scene.voiceSpeed || 1,
      });
    };

    worker.onmessage = (e: MessageEvent) => {
      if (settled) return;
      const msg = e.data;
      if (msg.type === 'progress') {
        onProgress({
          stage: 'ASSET_SYNTHESIS',
          percent: 12,
          message: 'Loading Kokoro-82M neural voice model...',
          detail: msg.file ? `${msg.file} (${Math.round(msg.progress || 0)}%)` : msg.status,
        });
        return;
      }
      if (msg.type === 'result') {
        buffers.push(pcmToAudioBuffer(msg.samples as Float32Array, msg.sampleRate as number));
        currentIndex += 1;
        requestNext();
        return;
      }
      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.error || 'Kokoro TTS synthesis failed'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err.message || 'TTS Worker crashed'));
    };

    requestNext();
  });
}

async function runWhisperAlign(
  audioBuffer: AudioBuffer,
  signal: AbortSignal
): Promise<Array<{ text: string; timestamp?: [number | null, number | null] }> | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const worker = new Worker(new URL('../workers/sttWorker.ts', import.meta.url), {
      type: 'module',
    });

    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        worker.terminate();
        resolve(null);
      }
    }, 20_000);

    const cleanup = () => {
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(null);
      }
    };
    signal.addEventListener('abort', onAbort);

    worker.onmessage = (e: MessageEvent) => {
      if (settled) return;
      const msg = e.data;
      if (msg.type === 'result') {
        settled = true;
        cleanup();
        resolve(msg.chunks || null);
      } else if (msg.type === 'error') {
        settled = true;
        cleanup();
        resolve(null);
      }
    };

    worker.onerror = () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(null);
      }
    };

    resampleTo16kMono(audioBuffer)
      .then((pcm16k) => {
        if (!settled) {
          worker.postMessage({ type: 'align', id: 'stt-0', pcm16k }, { transfer: [pcm16k.buffer] });
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      });
  });
}

async function loadStockAssetBlob(
  asset: StockAsset,
  registry: AssetRegistry,
  signal: AbortSignal
): Promise<LoadedStockMedia | null> {
  try {
    const res = await fetch(asset.proxyUrl, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    const blobUrl = registry.createBlobUrl(blob);

    if (asset.kind === 'video') {
      const videoEl = document.createElement('video');
      videoEl.src = blobUrl;
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.preload = 'auto';
      registry.trackElement(videoEl);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Video preload timeout')), 12_000);
        videoEl.onloadeddata = () => {
          clearTimeout(timer);
          resolve();
        };
        videoEl.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Video decode error'));
        };
      });
      return {
        kind: 'video',
        blobUrl,
        title: asset.title,
        provider: asset.provider,
        videoEl,
      };
    } else {
      const imageEl = new Image();
      imageEl.src = blobUrl;
      registry.trackElement(imageEl);
      await imageEl.decode();
      return {
        kind: 'image',
        blobUrl,
        title: asset.title,
        provider: asset.provider,
        imageEl,
      };
    }
  } catch {
    return null;
  }
}

async function loadLocalClipMedia(
  clip: LocalSceneClip,
  registry: AssetRegistry
): Promise<LoadedStockMedia | null> {
  try {
    if (clip.kind === 'video') {
      const videoEl = document.createElement('video');
      videoEl.src = clip.blobUrl;
      videoEl.muted = true;
      videoEl.loop = true;
      videoEl.playsInline = true;
      videoEl.preload = 'auto';
      registry.trackElement(videoEl);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Local clip preload timeout')), 10_000);
        videoEl.onloadeddata = () => {
          clearTimeout(timer);
          resolve();
        };
        videoEl.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Local video decode error'));
        };
      });
      return {
        kind: 'video',
        blobUrl: clip.blobUrl,
        title: clip.fileName,
        provider: 'coverr',
        videoEl,
      };
    }
    const imageEl = new Image();
    imageEl.src = clip.blobUrl;
    registry.trackElement(imageEl);
    await imageEl.decode();
    return {
      kind: 'image',
      blobUrl: clip.blobUrl,
      title: clip.fileName,
      provider: 'wikimedia',
      imageEl,
    };
  } catch {
    return null;
  }
}

export async function synthesizeTimelineBundle(
  plan: StoryboardPlan,
  options: {
    enableVoice?: boolean;
    enableMusic: boolean;
    enableWhisperAlignment: boolean;
    localSceneClips?: Record<string, LocalSceneClip>;
    djRemix?: DjRemixConfig;
    signal: AbortSignal;
    onProgress: (p: PipelineProgress) => void;
  }
): Promise<{ bundle: TimelineBundle; registry: AssetRegistry }> {
  const { signal, onProgress } = options;
  const enableVoice = options.enableVoice !== false;
  const registry = new AssetRegistry();

  try {
    onProgress({
      stage: 'ASSET_SYNTHESIS',
      percent: 8,
      message: enableVoice
        ? 'Starting voice synthesis and media loading...'
        : 'Preparing scene visuals and media clips...',
    });

    // 1. Run TTS (if enabled) + Local/Stock media fetches concurrently
    const stockPromises = plan.scenes.map(async (scene): Promise<{ media?: LoadedStockMedia; customAsset?: CustomSceneAsset; fallbackReason?: string }> => {
      const localClip = options.localSceneClips?.[scene.id];
      if (localClip) {
        if (localClip.kind === 'vrm') {
          await preloadVrmAsset(localClip.blobUrl);
          return {
            customAsset: { kind: 'vrm', blobUrl: localClip.blobUrl, fileName: localClip.fileName },
          };
        }
        if (localClip.kind === 'lottie') {
          try {
            const resp = await fetch(localClip.blobUrl);
            const lottieData = (await resp.json()) as Record<string, unknown>;
            return {
              customAsset: {
                kind: 'lottie',
                blobUrl: localClip.blobUrl,
                fileName: localClip.fileName,
                lottieData,
              },
            };
          } catch {
            return { fallbackReason: `Failed to parse Lottie JSON "${localClip.fileName}" — using built-in preset.` };
          }
        }
        if (localClip.kind === 'rive') {
          try {
            const resp = await fetch(localClip.blobUrl);
            const riveBuffer = await resp.arrayBuffer();
            return {
              customAsset: {
                kind: 'rive',
                blobUrl: localClip.blobUrl,
                fileName: localClip.fileName,
                riveBuffer,
              },
            };
          } catch {
            return { fallbackReason: `Failed to load Rive file "${localClip.fileName}" — using fallback preview.` };
          }
        }
        const loadedLocal = await loadLocalClipMedia(localClip, registry);
        if (loadedLocal) return { media: loadedLocal };
      }

      if (scene.visualMode !== 'stock_broll' && scene.visualMode !== 'split_diagram') {
        return {};
      }
      if (scene.selectedStockUrl && scene.selectedStockKind) {
        const chosen = await loadStockAssetBlob(
          {
            id: `chosen-${scene.id}`,
            provider: 'wikimedia',
            title: scene.selectedStockTitle || scene.visualQuery,
            kind: scene.selectedStockKind,
            proxyUrl: scene.selectedStockUrl,
            license: 'Selected Asset',
          },
          registry,
          signal
        );
        if (chosen) return { media: chosen };
      }
      try {
        const candidates = await searchStockAssets(scene.visualQuery, plan.aspectRatio, signal);
        for (const candidate of candidates.slice(0, 2)) {
          const loaded = await loadStockAssetBlob(candidate, registry, signal);
          if (loaded) return { media: loaded };
        }
        return {
          fallbackReason: `No reachable stock media for "${scene.visualQuery}" — degraded to procedural sketch.`,
        };
      } catch {
        return { fallbackReason: 'Stock lookup failed — degraded to procedural sketch.' };
      }
    });

    const ttsPromise: Promise<Array<AudioBuffer | null>> = enableVoice
      ? runTtsSynthesis(plan.scenes, signal, onProgress)
      : Promise.resolve(plan.scenes.map(() => null));

    const [ttsBuffers, stockResults] = await Promise.all([
      ttsPromise,
      Promise.all(stockPromises),
    ]);

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    // 2. Continuous Master Narration Stitching + Audio-First Duration Reconciliation
    onProgress({
      stage: 'AUDIO_CAPTION_SYNC',
      percent: 62,
      message: 'Stitching continuous master narration and aligning captions...',
    });

    let masterNarration: MasterNarrationResult | null = null;
    let masterNarrationBuffer: AudioBuffer | undefined;

    if (enableVoice && ttsBuffers.some((b) => b && b.duration > 0)) {
      const sampleRate = ttsBuffers[0]?.sampleRate || 24000;
      masterNarration = stitchContinuousNarration(
        plan.scenes.map((scene, i) => ({
          sceneId: scene.id,
          text: scene.narration,
          samples: ttsBuffers[i] ? ttsBuffers[i]!.getChannelData(0) : new Float32Array(0),
          sampleRate: ttsBuffers[i]?.sampleRate || sampleRate,
        })),
        sampleRate,
        0.14
      );
      masterNarrationBuffer = pcmToAudioBuffer(masterNarration.samples, masterNarration.sampleRate);
    }

    const ranges = masterNarration
      ? mapScenesToMasterNarration(plan.scenes, masterNarration.segments, 1.5)
      : reconcileSceneDurations(
          plan.scenes,
          ttsBuffers.map((b) => (b ? b.duration : null))
        );

    let usedWhisper = false;
    const synthesizedScenes: SynthesizedScene[] = [];
    for (let i = 0; i < plan.scenes.length; i++) {
      const scene = plan.scenes[i];
      const range = ranges[i];
      const seg = masterNarration?.segments[i];
      const ttsAudioBuffer = ttsBuffers[i] || undefined;
      const stock = stockResults[i];
      const captionStartSec = seg ? seg.startSec : range.startSec;
      const captionSpan = seg
        ? Math.max(0.3, seg.durationSec)
        : ttsAudioBuffer
          ? ttsAudioBuffer.duration
          : Math.max(1, range.actualDurationSec - 0.35);

      let captions = alignWordsProportionally(
        scene.id,
        scene.narration,
        captionStartSec,
        captionSpan
      );

      if (enableVoice && ttsAudioBuffer && options.enableWhisperAlignment) {
        onProgress({
          stage: 'AUDIO_CAPTION_SYNC',
          percent: 65 + Math.round((i / plan.scenes.length) * 15),
          message: `Whisper word alignment (Scene ${i + 1}/${plan.scenes.length})...`,
        });
        const chunks = await runWhisperAlign(ttsAudioBuffer, signal);
        if (chunks && chunks.length > 0) {
          usedWhisper = true;
          captions = normalizeWhisperChunks(
            scene.id,
            scene.narration,
            captionStartSec,
            captionSpan,
            chunks
          );
        }
      }

      captions = {
        ...captions,
        words: validateCaptionWordsAgainstMaster(
          captions.words,
          masterNarration ? masterNarration.totalDurationSec : range.endSec
        ),
      };

      synthesizedScenes.push({
        ...scene,
        visualMode:
          scene.visualMode === 'stock_broll' && !stock.media ? 'rough_sketch' : scene.visualMode,
        startSec: range.startSec,
        endSec: range.endSec,
        actualDurationSec: range.actualDurationSec,
        ttsAudioBuffer,
        captions,
        stockMedia: stock.media,
        customAsset: stock.customAsset,
        fallbackReason: stock.fallbackReason,
      });
    }

    const totalDurationSec = Number(
      Math.max(
        1,
        synthesizedScenes.length > 0
          ? synthesizedScenes[synthesizedScenes.length - 1].endSec
          : plan.targetDurationSec
      ).toFixed(3)
    );

    // 3. Tone.js + OfflineAudioContext deterministic 48kHz mixdown
    // Short <=180s keeps full AudioBuffer in memory; long-form (>180s, up to 25m) streams in 20s chunks.
    const audioEvents = buildAudioTimelineFromScenes(plan, synthesizedScenes);
    const envelopeSampleRateHz = 20;
    const renderAudioChunk = (startSec: number, durationSec: number) =>
      renderMasterAudioWindow(
        startSec,
        durationSec,
        audioEvents,
        synthesizedScenes,
        options.enableMusic,
        options.djRemix,
        masterNarrationBuffer
      );

    let masterAudioBuffer: AudioBuffer | undefined;
    let audioEnvelope: number[] = [];

    if (totalDurationSec <= 180) {
      onProgress({
        stage: 'AUDIO_CAPTION_SYNC',
        percent: 88,
        message: 'Rendering 48kHz Tone.js soundtrack & continuous voiceover mixdown...',
      });
      masterAudioBuffer = await renderMasterAudioMix(
        totalDurationSec,
        audioEvents,
        synthesizedScenes,
        options.enableMusic,
        options.djRemix,
        masterNarrationBuffer
      );
      audioEnvelope = computeAudioEnvelope(masterAudioBuffer, envelopeSampleRateHz);
    } else {
      const chunkSec = 20;
      const totalChunks = Math.ceil(totalDurationSec / chunkSec);
      for (let idx = 0; idx < totalChunks; idx++) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const t = idx * chunkSec;
        const dur = Math.min(chunkSec, totalDurationSec - t);
        onProgress({
          stage: 'AUDIO_CAPTION_SYNC',
          percent: 82 + Math.round(((idx + 1) / totalChunks) * 16),
          message: `Analyzing long-form audio envelope chunk ${idx + 1}/${totalChunks} (${Math.round(totalDurationSec / 60)}m timeline)...`,
        });
        const chunkBuf = await renderAudioChunk(t, dur);
        audioEnvelope.push(...computeAudioEnvelope(chunkBuf, envelopeSampleRateHz));
      }
    }

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    const activeBpm = options.djRemix?.enabled
      ? Math.round(options.djRemix.detectedBpm * options.djRemix.playbackRate)
      : 120;

    return {
      registry,
      bundle: {
        plan,
        scenes: synthesizedScenes,
        totalDurationSec: masterAudioBuffer
          ? Number(Math.max(totalDurationSec, masterAudioBuffer.duration).toFixed(3))
          : totalDurationSec,
        masterAudioBuffer,
        masterNarrationBuffer,
        masterCaptions: synthesizedScenes
          .map((s) => s.captions)
          .filter((c): c is NonNullable<typeof c> => Boolean(c)),
        alignmentSource: usedWhisper ? 'whisper' : 'proportional_fallback',
        sampleRate: MASTER_SAMPLE_RATE,
        renderAudioChunk,
        audioEvents,
        audioEnvelope,
        envelopeSampleRateHz,
        bpm: activeBpm,
      },
    };
  } catch (err) {
    registry.dispose();
    throw err;
  }
}

export function computeAudioEnvelope(audioBuffer: AudioBuffer, targetHz = 20): number[] {
  const ch0 = audioBuffer.getChannelData(0);
  const step = Math.max(1, Math.floor(audioBuffer.sampleRate / targetHz));
  const out: number[] = [];
  for (let i = 0; i < ch0.length; i += step) {
    let peak = 0;
    const end = Math.min(ch0.length, i + step);
    for (let j = i; j < end; j++) {
      const v = Math.abs(ch0[j]);
      if (v > peak) peak = v;
    }
    out.push(Number(Math.min(1, peak).toFixed(3)));
  }
  return out;
}

export function getMasterSampleRate(): number {
  return MASTER_SAMPLE_RATE;
}
