# NovaCut AI — Engineering & Architecture Guide (`GEMINI.md`)

## 1. Canonical v1 Architecture
NovaCut AI is a browser-first **Prompt-to-Scene Video Generator**.

- **Dual-Mode Input (`src/components/PromptPanel.tsx`, `src/engine/scriptParser.ts`, `src/components/StoryboardEditor.tsx`)**:
  - **Direct Script Mode (0 API keys)**: `buildStoryboardFromScript` converts pasted multi-line scripts (or blank scene-by-scene creation via `createBlankScene`) into a schema-valid `StoryboardPlan` with per-scene `voiceId` (`KOKORO_VOICES`), `visualMode`, stock search picker, `moodPhase`, `baseLoop`, `eventTrigger`, and `overlayText`.
  - **AI Topic Planner (`server.ts`, `server/aiPlanner.ts`)**: `POST /api/plan` executes `@google/genai` server-side using `GEMINI_API_KEY` (with automatic schema-repair retry and `GROQ_API_KEY` OpenAI-compatible fallback). User prompts are isolated inside a JSON envelope (`role: 'user'`) separate from `systemInstruction`. No API keys are exposed to Vite (`vite.config.ts`).
- **Stock Media Proxy (`server/mediaProxy.ts`)**:
  - `GET /api/media/search` queries Coverr (`COVERR_API_KEY`), NASA Image/Video Library, Wikimedia Commons, and **Openverse API** (`source=wikimedia,nasa,flickr`, keyless light usage).
  - `GET /api/media/proxy` streams assets over HTTPS with an explicit host allowlist (`ALLOWED_MEDIA_HOSTS`), manual redirect validation, `video/*` / `image/*` content-type checks, and a 50 MB byte cap to prevent SSRF and canvas tainting.
- **Audio, Voiceover, DJ Remix & Caption Sync (`src/workers/`, `src/lib/audioEngine.ts`, `src/lib/djRemixEngine.ts`, `src/engine/timelineBuilder.ts`)**:
  - `src/workers/ttsWorker.ts` runs `kokoro-js` (`wasm` + quantized `q8` weights, ~86 MB cached) per scene when `Kokoro Voice (TTS)` is enabled; unchecking TTS switches cleanly to instant `Tone.js` + proportional-caption rendering without model downloads.
  - `src/lib/djRemixEngine.ts` provides in-browser BPM detection (`detectBpmFromPcm`), 3-band EQ, beat-synced echo, loop/stutter chopping, and `Tone.Offline` beat-locked drum overdubs (`renderDjRemixTrack`) for re-editing existing soundtracks.
  - `src/workers/sttWorker.ts` runs `@huggingface/transformers` (`whisper-tiny.en`) for word-level timestamps, falling back to `alignWordsProportionally` in `src/engine/captionAligner.ts`.
  - `reconcileSceneDurations` locks scene boundaries to actual TTS audio durations (`Math.max(minDurationSec, ttsDuration + 0.45)`).
  - `renderMasterAudioMix` / `renderMasterAudioWindow` synthesizes `BL-*` / `EO-*` / `ET-*` cues in `Tone.Offline` (`Tone.js`) and mixes them with scene voiceover buffers in a 48 kHz stereo `OfflineAudioContext` with automatic speech ducking. Timelines `> 180s` (up to **25 min / 1500s**) render in memory-safe `20s` audio chunks (`renderAudioChunk`) and stream playback dynamically instead of holding a monolithic buffer in RAM.
- **Deterministic Rendering & Export (`src/engine/sceneRenderer.ts`, `src/engine/stickRig.ts`, `src/engine/motionFx.ts`, `src/engine/exporter.ts`)**:
  - Supports **10 visual modes** (`rough_sketch`, `stick_character`, `animated_video`, `dj_visualizer`, `kinetic_type`, `data_chart`, `code_terminal`, `quote_card`, `stock_broll`, `split_diagram`) plus per-scene uploaded video/GIF clips, **6 stick presenter poses**, **5 camera motions**, **6 ambient FX**, **7 PAD color themes**, **6 transitions**, normalized overlays, and Reel-safe captions.
  - `exportTimelineWithWebCodecs` steps frames at exact `t = frameIdx / fps` (`15 | 24 | 30` fps), feeds `20s` `AudioBuffer` chunks sequentially into `AudioBufferSource`, and muxes video (`avc`/`vp9`/`vp8`) + 48 kHz audio (`aac`/`opus`) via `mediabunny` (`BufferTarget` or chunked `StreamTarget` fragmented MP4 direct to disk).
- **Resource Catalog (`src/data/videoResourcesDataset.json`, v2.2.0)**:
  - Tracks **101 verified resources (`RES-01`–`RES-101`)**, adding Anime.js, dotLottie Web, OpenToonz, Blender (`bpy`), ToonCrafter, web-audio-beat-detector, Essentia.js, SoundTouchJS, Strudel, and YuE/YuE2 alongside `DES-01`–`DES-12`, `PSY-01`–`PSY-23`, `EMO-01`–`EMO-09`, and `BLP-01`–`BLP-10`.
- **Explicit v1 Non-Goals**:
  1. Multi-user auth, cloud object storage, billing, or team workspaces.
  2. Self-hosted GPU diffusion/talking-head microservices (`Wan2.2`, `LTX-2`, `FLUX`, `SadTalker`, `ComfyUI`) or server-side Python/MoviePy/FFmpeg rendering (`DOCS.md` and simulated `/api/render` retired).
  3. Full manual NLE multi-track keyframe editors, zero-shot voice cloning, or competitor scraping.

## 2. Schema & Security Contract (`src/schemas/storyboard.ts`)
- **`PlanRequestSchema`**: `prompt` (`3..20000` chars, control chars stripped), `targetDurationSec` (`5..1500` — up to 25 minutes), `aspectRatio` (`"16:9" | "9:16"`), `stylePreset`.
- **`StoryboardPlanSchema`**:
  - `version: "1.0"`, `title`, `aspectRatio`, `targetDurationSec` (`5..1500`), `scenes` (`1..120`, each `1.5..120s`, total planned duration `<= 1620s`), `audioArc` (`1..24`), `assumptions`.
  - **`NormalizedRectSchema`**: Strictly `0..1` coordinates (`x, y ∈ [0, 1]`, `w, h ∈ [0.05, 1]`, `x + w <= 1.01`, `y + h <= 1.01`).
  - **`FORBIDDEN_TEXT_PATTERN`**: Rejects `http://`, `https://`, `file://`, `javascript:`, `169.254.169.254`, and secret env names inside LLM output fields.
  - **`CaptionSegmentSchema` / `CaptionWordSchema`**: Canonical `{ startSec, endSec, text, words[] }` timestamps.

## 3. Verification Commands
Run inside `c:\Users\LENOVO\.gemini\antigravity\scratch\AI-Video-Editor`:

```bash
# 1. Strict TypeScript check
npm run lint

# 2. Schema, Prompt-Contract Evals, SSRF Proxy, and Timeline/Caption Sync tests
npm test

# 3. Production Vite bundle check
npm run build

# 4. Start local dev server (requires .env with GEMINI_API_KEY and/or GROQ_API_KEY for live planning)
npm run dev
```
