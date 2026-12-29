import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  StreamTarget,
  WebMOutputFormat,
  type AudioCodec,
  type VideoCodec,
} from 'mediabunny';
import type { ExportResult, TimelineBundle } from '../types';
import { findActiveSceneAtTime, renderTimelineFrame } from './sceneRenderer';

async function seekVideoDeterministically(video: HTMLVideoElement, targetSec: number): Promise<void> {
  const safeTarget = Math.max(0, Math.min(targetSec, Math.max(0, (video.duration || 1) - 0.04)));
  if (Math.abs(video.currentTime - safeTarget) < 0.02 && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish, { once: true });
    setTimeout(finish, 250);
    video.currentTime = safeTarget;
  });
}

async function selectCodecAndFormat(
  width: number,
  height: number,
  fps: number,
  sampleRate: number,
  fragmentedMp4 = false
): Promise<{
  format: Mp4OutputFormat | WebMOutputFormat;
  videoCodec: VideoCodec;
  audioCodec: AudioCodec;
  extension: 'mp4' | 'webm';
}> {
  const canAvc = await canEncodeVideo('avc', { width, height, frameRate: fps, quality: QUALITY_HIGH });
  const canAac = await canEncodeAudio('aac', {
    numberOfChannels: 2,
    sampleRate,
    quality: QUALITY_HIGH,
  });

  if (canAvc && canAac) {
    return {
      format: new Mp4OutputFormat({ fastStart: fragmentedMp4 ? 'fragmented' : 'in-memory' }),
      videoCodec: 'avc',
      audioCodec: 'aac',
      extension: 'mp4',
    };
  }

  const canVp9 = await canEncodeVideo('vp9', { width, height, frameRate: fps, quality: QUALITY_HIGH });
  const canVp8 = canVp9
    ? false
    : await canEncodeVideo('vp8', { width, height, frameRate: fps, quality: QUALITY_HIGH });
  const canOpus = await canEncodeAudio('opus', {
    numberOfChannels: 2,
    sampleRate,
    quality: QUALITY_HIGH,
  });

  if ((canVp9 || canVp8) && canOpus) {
    return {
      format: new WebMOutputFormat(),
      videoCodec: canVp9 ? 'vp9' : 'vp8',
      audioCodec: 'opus',
      extension: 'webm',
    };
  }

  throw new Error(
    'Browser WebCodecs encoder does not support H.264/AAC or VP9/Opus encoding.'
  );
}

interface SavePickerWindow extends Window {
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<{
    name: string;
    createWritable: () => Promise<WritableStream<{ type: string; data: Uint8Array; position?: number }>>;
  }>;
}

export async function exportTimelineWithWebCodecs(
  timeline: TimelineBundle,
  options: {
    fps?: number;
    resolution?: '720p' | '1080p';
    streamToDisk?: boolean;
    signal: AbortSignal;
    onProgress: (percent: number, message: string) => void;
  }
): Promise<ExportResult> {
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error('WebCodecs API is unavailable in this browser context.');
  }

  const fps = options.fps || 30;
  const isPortrait = timeline.plan.aspectRatio === '9:16';
  const is1080p = options.resolution === '1080p';
  const width = isPortrait ? (is1080p ? 1080 : 720) : is1080p ? 1920 : 1280;
  const height = isPortrait ? (is1080p ? 1920 : 1280) : is1080p ? 1080 : 720;
  const sampleRate = timeline.masterAudioBuffer?.sampleRate || timeline.sampleRate || 48000;

  let diskWritable: WritableStream | null = null;
  let diskFileName: string | undefined;
  let bytesWrittenToDisk = 0;

  const pickerWin = window as unknown as SavePickerWindow;
  const wantsDiskStream =
    Boolean(options.streamToDisk || timeline.totalDurationSec > 300) &&
    typeof pickerWin.showSaveFilePicker === 'function';

  if (wantsDiskStream && options.streamToDisk && pickerWin.showSaveFilePicker) {
    const handle = await pickerWin.showSaveFilePicker({
      suggestedName: `novacut-${Date.now()}.mp4`,
      types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4', '.webm'] } }],
    });
    diskFileName = handle.name;
    diskWritable = await handle.createWritable();
  }

  const useChunkedStream = Boolean(diskWritable);
  const { format, videoCodec, audioCodec, extension } = await selectCodecAndFormat(
    width,
    height,
    fps,
    sampleRate,
    useChunkedStream || timeline.totalDurationSec > 180
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D rendering canvas.');

  let bufferTarget: BufferTarget | null = null;
  let target: BufferTarget | StreamTarget;
  if (diskWritable) {
    const countingStream = new WritableStream({
      async write(chunk: { data?: Uint8Array } & Record<string, unknown>) {
        if (chunk?.data) {
          bytesWrittenToDisk += chunk.data.byteLength;
        }
        const writer = diskWritable!.getWriter();
        await writer.write(chunk);
        writer.releaseLock();
      },
      async close() {
        await diskWritable!.close();
      },
      async abort(reason) {
        await diskWritable!.abort(reason);
      },
    });
    target = new StreamTarget(countingStream, { chunked: true, chunkSize: 8 * 1024 * 1024 });
  } else {
    bufferTarget = new BufferTarget();
    target = bufferTarget;
  }

  const output = new Output({ format, target });

  const videoSource = new CanvasSource(canvas, {
    codec: videoCodec,
    quality: QUALITY_HIGH,
    keyFrameInterval: 2,
  });

  const audioSource = new AudioBufferSource({
    codec: audioCodec,
    quality: QUALITY_HIGH,
  });

  output.addVideoTrack(videoSource, { frameRate: fps });
  output.addAudioTrack(audioSource);

  try {
    await output.start();

    if (timeline.masterAudioBuffer) {
      options.onProgress(5, `Encoding 48kHz audio track (${audioCodec.toUpperCase()})...`);
      await audioSource.add(timeline.masterAudioBuffer);
    } else if (timeline.renderAudioChunk) {
      const chunkSec = 20;
      const totalChunks = Math.ceil(timeline.totalDurationSec / chunkSec);
      for (let i = 0; i < totalChunks; i++) {
        if (options.signal.aborted) {
          await output.cancel();
          throw new DOMException('Aborted', 'AbortError');
        }
        const t = i * chunkSec;
        const dur = Math.min(chunkSec, timeline.totalDurationSec - t);
        options.onProgress(
          Math.max(2, Math.round(((i + 1) / totalChunks) * 12)),
          `Encoding audio chunk ${i + 1}/${totalChunks} (${audioCodec.toUpperCase()})...`
        );
        const chunkBuf = await timeline.renderAudioChunk(t, dur);
        await audioSource.add(chunkBuf);
      }
    } else {
      throw new Error('Timeline has neither masterAudioBuffer nor renderAudioChunk.');
    }
    audioSource.close();

    const totalFrames = Math.max(1, Math.ceil(timeline.totalDurationSec * fps));
    const frameDuration = 1 / fps;

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (options.signal.aborted) {
        await output.cancel();
        throw new DOMException('Aborted', 'AbortError');
      }

      const timestampSec = frameIdx * frameDuration;
      const activeScene = findActiveSceneAtTime(timeline.scenes, timestampSec);
      if (activeScene?.stockMedia?.videoEl) {
        const vEl = activeScene.stockMedia.videoEl;
        const localSec = (timestampSec - activeScene.startSec) % Math.max(0.5, vEl.duration || 5);
        await seekVideoDeterministically(vEl, localSec);
      }

      renderTimelineFrame(ctx, width, height, timeline, timestampSec);
      await videoSource.add(timestampSec, frameDuration);

      if (frameIdx % 10 === 0 || frameIdx === totalFrames - 1) {
        const pct = 12 + Math.round(((frameIdx + 1) / totalFrames) * 85);
        options.onProgress(
          pct,
          `Encoding frame ${frameIdx + 1}/${totalFrames} (${videoCodec.toUpperCase()} @ ${fps}fps)`
        );
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    videoSource.close();
    options.onProgress(98, 'Finalizing container muxing...');
    await output.finalize();

    const mimeType = await output.getMimeType().catch(() =>
      extension === 'mp4' ? 'video/mp4' : 'video/webm'
    );

    if (useChunkedStream) {
      return {
        mimeType,
        extension,
        durationSec: timeline.totalDurationSec,
        sizeBytes: bytesWrittenToDisk,
        savedFileName: diskFileName,
        streamedToDisk: true,
      };
    }

    if (!bufferTarget?.buffer || bufferTarget.buffer.byteLength === 0) {
      throw new Error('Rendered output buffer is empty.');
    }

    const blob = new Blob([bufferTarget.buffer], { type: mimeType });
    const url = URL.createObjectURL(blob);

    return {
      blob,
      url,
      mimeType,
      extension,
      durationSec: timeline.totalDurationSec,
      sizeBytes: blob.size,
    };
  } catch (err) {
    if (output.state === 'started') {
      await output.cancel().catch(() => {});
    }
    throw err;
  }
}
