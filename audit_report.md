# AI-Video-Editor Architecture Audit Report

This report reflects the current modular architecture of `AI-Video-Editor` (replacing the obsolete monolithic `App.tsx` + mock `/api/render` audit).

| Area | Status | Evidence | Notes |
| :--- | :--- | :--- | :--- |
| 1. UI Componentization (`src/components/`) | Implemented | `src/App.tsx` (718 lines), `src/components/` (15 components) | Split into dedicated panels including `AnimeShotQueuePanel.tsx`, `BrandStudioPanel.tsx`, `CharacterBiblePanel.tsx`, `CompositionCanvasView.tsx`, `DjRemixPanel.tsx`, `ExportModal.tsx`, `MediaLibraryPanel.tsx`, `MultiTrackTimeline.tsx`, `NotebookStudioTab.tsx`, `PomelliStudioTab.tsx`, `PreviewPlayer.tsx`, `ProjectDashboard.tsx`, `PromptPanel.tsx`, `StoryboardEditor.tsx`, and `UgcStudioPanel.tsx`. |
| 2. Client Export Engine | Implemented | `src/engine/exporter.ts` (292 lines) | Dedicated client-side rendering and export module using WebCodecs / `mediabunny` rather than inline rendering logic inside `App.tsx`. |
| 3. Narration Mastering | Implemented | `src/engine/narrationMaster.ts` (157 lines) | Dedicated narration audio mastering utilities with unit tests in `tests/narrationMaster.test.ts`. |
| 4. Caption Alignment | Implemented | `src/engine/captionAligner.ts` (130 lines) | Dedicated caption alignment engine paired with `workers/sttWorker.ts` and `workers/ttsWorker.ts`. |
| 5. Server FFmpeg Assembler | Implemented | `server/ffmpegAssembler.ts`, `server.ts` (`POST /api/anime/assemble`) | Replaces the old mock `/api/render` endpoint. Builds deterministic 24 fps FFmpeg commands with optional 12 fps "on twos" cadence, impact frames, scale/pad (1080p/4K, 16:9/9:16), sidechain ducking, and `loudnorm=I=-14:TP=-1.5:LRA=11`. Exports `resolveYoutubeProfile()` and `runVideoQa()`. |
| 6. Automated Video QA Gate | Implemented | `backend/services/video_qa.py`, `server.ts` (`POST /api/anime/assemble`) | Invokes `video_qa.py` via `spawn` after FFmpeg assembly using the resolved YouTube delivery profile (`youtube_shorts_1080p`, `youtube_1080p`, `youtube_4k`). Returns `{ outputFilename, outputPath, sizeBytes, qa }` with HTTP 200 on PASS or HTTP 422 on FAIL (unless `skipQaGate: true`), and handles unexpected launcher failures cleanly as `qa: { status: 'ERROR', error }`. |
| 7. Backend Audio & SFX Pipeline | Implemented | `backend/services/audio_pipeline.py` | Provides `OpenverseAudioService` and real-SFX sound design pipeline integration alongside `backend/scripts/render_tarkaya_brand_video.py`. |
| 8. Schemas & Validation | Implemented | `src/schemas/animePipeline.ts`, `src/schemas/storyboard.ts`, `src/schemas/ugc.ts` | Strict Zod schemas guard API inputs and storyboard contracts across client and server. |

### Test Coverage & Tooling

- **Python tests:** `backend/tests/test_video_qa.py`, `backend/tests/test_audio_pipeline.py` (run with `pytest`).
- **Node/TypeScript tests:** `tests/*.test.ts` (10 suites including `animePipeline.test.ts`, `narrationMaster.test.ts`, `storyboardSchema.test.ts`, `timelineSync.test.ts`, `mediaProxySecurity.test.ts`, `plannerEval.test.ts`). Requires `AI-Video-Editor/node_modules` to be installed to run `npm --prefix AI-Video-Editor run lint` (`tsc --noEmit`) and `npm --prefix AI-Video-Editor test` (`vitest run`).

### Key Modular Directories

- `src/components/` — 15 modular React studio panels and editor views.
- `src/engine/` — Rendering, export (`exporter.ts`), narration (`narrationMaster.ts`), caption alignment (`captionAligner.ts`), timeline (`timelineBuilder.ts`), and animation helpers.
- `server/` — `ffmpegAssembler.ts`, `aiPlanner.ts`, `animeWorkerService.ts`, `brandExtractor.ts`, `imageGenerator.ts`, `mediaProxy.ts`, `sourceExtractor.ts`, `ugcService.ts`, `urlSecurity.ts`.
- `backend/services/` — `video_qa.py` (FFprobe/FFmpeg YouTube delivery QA gate) and `audio_pipeline.py` (Openverse + real-SFX audio pipeline).
