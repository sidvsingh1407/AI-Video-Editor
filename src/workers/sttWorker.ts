import { pipeline } from '@huggingface/transformers';

type SttRequest =
  | { type: 'init'; id: string }
  | { type: 'align'; id: string; pcm16k: Float32Array };

type AsrChunk = { text: string; timestamp: [number | null, number | null] };
type AsrRunner = (
  audio: Float32Array,
  options: { return_timestamps: 'word'; chunk_length_s: number }
) => Promise<{ chunks?: AsrChunk[] }>;

let asrInstance: AsrRunner | null = null;
let loadPromise: Promise<void> | null = null;

async function ensureWhisperLoaded(requestId: string) {
  if (asrInstance) return;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const createPipeline = pipeline as unknown as (
      task: string,
      model: string,
      options: Record<string, unknown>
    ) => Promise<AsrRunner>;

    asrInstance = await createPipeline(
      'automatic-speech-recognition',
      'onnx-community/whisper-tiny.en',
      {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          self.postMessage({
            type: 'progress',
            id: requestId,
            status: info.status || 'loading',
            progress: typeof info.progress === 'number' ? info.progress : undefined,
            file: info.file,
          });
        },
      }
    );
  })();

  try {
    await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

self.onmessage = async (event: MessageEvent<SttRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      await ensureWhisperLoaded(msg.id);
      self.postMessage({ type: 'ready', id: msg.id });
      return;
    }

    if (msg.type === 'align') {
      await ensureWhisperLoaded(msg.id);
      if (!asrInstance) throw new Error('Whisper STT pipeline failed to initialize');

      const out = await asrInstance(msg.pcm16k, {
        return_timestamps: 'word',
        chunk_length_s: 30,
      });

      self.postMessage({
        type: 'result',
        id: msg.id,
        chunks: out.chunks || [],
      });
    }
  } catch (err: unknown) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      error: err instanceof Error ? err.message : 'Whisper STT worker error',
    });
  }
};
