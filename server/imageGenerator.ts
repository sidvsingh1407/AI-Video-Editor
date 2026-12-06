import { GoogleGenAI } from '@google/genai';
import { sanitizeControlChars } from '../src/schemas/storyboard';

export async function generateStudioBackdropImage(params: {
  geminiApiKey?: string;
  prompt: string;
  aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9';
  signal?: AbortSignal;
}): Promise<
  | { ok: true; dataUrl: string }
  | { ok: false; status: number; error: string }
> {
  if (!params.geminiApiKey) {
    return {
      ok: false,
      status: 503,
      error: 'GEMINI_API_KEY is required for AI studio backdrop generation.',
    };
  }

  const cleanPrompt = sanitizeControlChars(
    params.prompt.replace(/https?:\/\/\S+/gi, '')
  ).slice(0, 500);
  if (cleanPrompt.length < 3) {
    return { ok: false, status: 400, error: 'Prompt must be at least 3 characters.' };
  }

  const aspectMap: Record<string, string> = {
    '1:1': '1:1',
    '4:5': '3:4',
    '9:16': '9:16',
    '16:9': '16:9',
  };

  try {
    const ai = new GoogleGenAI({ apiKey: params.geminiApiKey });
    const response = await ai.models.generateImages({
      model: process.env.IMAGEN_MODEL || 'imagen-3.0-generate-002',
      prompt: `${cleanPrompt}. Clean minimalist commercial studio background, soft lighting, no text, no watermarks.`,
      config: {
        numberOfImages: 1,
        aspectRatio: aspectMap[params.aspectRatio || '1:1'] || '1:1',
        outputMimeType: 'image/png',
        abortSignal: params.signal,
      },
    });

    const bytes = response.generatedImages?.[0]?.image?.imageBytes;
    if (!bytes) {
      return { ok: false, status: 502, error: 'Image model returned no image bytes.' };
    }

    return {
      ok: true,
      dataUrl: `data:image/png;base64,${bytes}`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Image generation failed',
    };
  }
}
