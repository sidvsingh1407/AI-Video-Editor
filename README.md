# NovaCut AI — Prompt-to-Scene Studio

NovaCut AI is a browser-first, prompt-to-scene AI video generator built with React 19, TypeScript, Express, Web Workers (`kokoro-js` + `Transformers.js`), `Tone.js`, `Rough.js`, and deterministic **WebCodecs (`Mediabunny`)** export.

## Canonical v1 Architecture

1. **Multi-Mode Storyboard Studio (`src/components/PromptPanel.tsx`, `src/components/StoryboardEditor.tsx`, `server/aiPlanner.ts`)**:
   - **Direct Script Mode (0 API keys required)**: Paste a script or build scene-by-scene manually (`src/engine/scriptParser.ts`), then choose voice (`kokoro-js`), background style/stock media, and music mood (`BL-01`..`BL-06` / `ET-01`..`ET-08`) per scene.
   - **Notebook Studio & Pomelli Campaign Studio (`src/components/NotebookStudioTab.tsx`, `src/components/PomelliStudioTab.tsx`)**: Generate structured explainer storyboards from source notes/documents (`src/engine/notebookStudio.ts`) or multi-post brand campaigns (`src/engine/pomelliCampaign.ts`, `src/engine/postLayoutSolver.ts`).
   - **Optional AI Topic Planner (`POST /api/plan`)**: Keeps `GEMINI_API_KEY`, `GROQ_API_KEY`, and `COVERR_API_KEY` strictly on the server (never bundled into Vite client code), isolates user input inside a JSON envelope, and validates every plan against `StoryboardPlanSchema` (`Zod`).
   - **SSRF-Safe Stock Media Proxy (`GET /api/media/search`, `GET /api/media/proxy`)**: Queries Coverr, NASA, Wikimedia Commons, and Openverse and streams assets through an HTTPS host-allowlisted proxy (`server/mediaProxy.ts`) so Canvas stays untainted.
2. **In-Browser Audio, Voice, DJ Remix & Caption Sync (`src/workers/`, `src/lib/audioEngine.ts`, `src/lib/djRemixEngine.ts`, `src/engine/timelineBuilder.ts`)**:
   - `kokoro-js` Web Worker synthesizes per-scene voiceover PCM (with optional zero-download Captions + Score mode).
   - `Transformers.js` Whisper Web Worker computes word-level timestamps (with deterministic proportional fallback).
   - **DJ Remix Studio (`src/components/DjRemixPanel.tsx`)**: In-browser BPM detection, 3-band EQ, beat-synced echo, loop/stutter chopping, and `Tone.Offline` beat-locked drum overdubs.
   - Audio-first duration reconciliation locks scene boundaries to actual TTS durations, and `Tone.Offline` + `OfflineAudioContext` renders 48kHz stereo master mixes (streaming in memory-safe `20s` chunks for **15–25 minute** timelines) with speech ducking, DJ remix FX, and an audio-envelope curve.
3. **Visual, Animation & Long-Form Engine (`src/engine/sceneRenderer.ts`, `src/engine/stickRig.ts`, `src/engine/motionFx.ts`, `src/engine/exporter.ts`)**:
   - **15 Visual Modes** (canonical list in `src/schemas/storyboard.ts`): `product_ui`, `rough_sketch`, `stick_character`, `anime_vrm`, `anime_motion`, `lottie_animation`, `rive_animation`, `animated_video`, `dj_visualizer`, `kinetic_type`, `data_chart`, `code_terminal`, `quote_card`, `stock_broll`, `split_diagram`.
   - **Extended Animation & 3D Renderers**: Supports `animejs`, `lottie-web`, `@rive-app/canvas`, and `@pixiv/three-vrm` (`three`) via `animeMotionRenderer.ts`, `animeVrmRenderer.ts`, `lottieRenderer.ts`, and `riveRenderer.ts`.
   - **Motion & Color Engine**: 5 camera motions, 6 ambient FX (including audio-reactive `waveform_bars` and connected `starfield_particles`), 7 PAD color themes, 6 transitions (`cut`, `fade`, `slide`, `zoom`, `wipe`, `glitch`), `16:9` Wide & `9:16` Reel safe-zone captions.
   - Steps frames deterministically at `15`, `24`, or `30` FPS via WebCodecs (`Mediabunny`) into a playable `.mp4` (or `.webm` fallback, plus optional `StreamTarget` direct-to-disk streaming for 15–25 minute exports).

## Getting Started

1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY` (plus optional `GROQ_API_KEY`, `COVERR_API_KEY`):
   ```bash
   cp .env.example .env
   ```
2. Install dependencies & run checks:
   ```bash
   npm install
   npm run lint
   npm test
   npm run build
   ```
3. Start development server (`http://localhost:3000`):
   ```bash
   npm run dev
   ```

## Deployment

- **Render**: Configured via `render.yaml` (`npm install --include=dev && npm run build`, start command `npm start`).
- **Vercel / Production Node**: Use `npm run dev:vercel` for local Vercel testing or `npm start` to serve the built Express app in production.
