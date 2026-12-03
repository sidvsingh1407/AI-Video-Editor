import { KokoroTTS } from 'kokoro-js';

type WorkerRequest =
  | { type: 'init'; id: string }
  | { type: 'synthesize'; id: string; text: string; voice?: string; speed?: number };

let ttsInstance: Awaited<ReturnType<typeof KokoroTTS.from_pretrained>> | null = null;
let initPromise: Promise<void> | null = null;

async function ensureModelLoaded(requestId: string) {
  if (ttsInstance) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';

    const loadWithDevice = async (device: 'webgpu' | 'wasm', dtype: 'q8' | 'q4') =>
      KokoroTTS.from_pretrained(modelId, {
        dtype,
        device,
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          self.postMessage({
            type: 'progress',
            id: requestId,
            status: info.status || 'loading',
            progress: typeof info.progress === 'number' ? info.progress : undefined,
            file: info.file,
          });
        },
      });

    // Always prefer quantized weights (~86MB q8 instead of ~326MB fp32)
    ttsInstance = await loadWithDevice('wasm', 'q8');
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      await ensureModelLoaded(msg.id);
      self.postMessage({ type: 'ready', id: msg.id });
      return;
    }

    if (msg.type === 'synthesize') {
      await ensureModelLoaded(msg.id);
      if (!ttsInstance) throw new Error('Kokoro TTS failed to initialize');

      const audio = await ttsInstance.generate(msg.text, {
        voice: (msg.voice || 'af_heart') as Parameters<typeof ttsInstance.generate>[1] extends {
          voice?: infer V;
        }
          ? V
          : never,
        speed: msg.speed || 1,
      });

      const samples = new Float32Array(audio.audio);
      self.postMessage(
        {
          type: 'result',
          id: msg.id,
          samples,
          sampleRate: audio.sampling_rate || 24000,
        },
        { transfer: [samples.buffer] }
      );
    }
  } catch (err: unknown) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      error: err instanceof Error ? err.message : 'TTS worker error',
    });
  }
};
