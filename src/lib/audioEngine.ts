/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as Tone from 'tone';
import type { StoryboardPlan } from '../schemas/storyboard';
import type { DjRemixConfig, ScheduledAudioCue, SynthesizedScene } from '../types';
import { AUDIO_LIBRARY } from './audioLibrary';
import { renderDjRemixWindow } from './djRemixEngine';

export const MASTER_SAMPLE_RATE = 48000;

export function buildAudioTimelineFromScenes(
  plan: StoryboardPlan,
  scenes: SynthesizedScene[]
): ScheduledAudioCue[] {
  const cues: ScheduledAudioCue[] = [];
  const arcByPhase = new Map(plan.audioArc.map((a) => [a.phase, a]));

  for (const scene of scenes) {
    const durationSec = Math.max(0.5, scene.actualDurationSec);
    const arc = arcByPhase.get(scene.moodPhase) || plan.audioArc[0];
    const baseLoop = scene.baseLoop || arc?.baseLoop;
    const emotionalOverlay = scene.emotionalOverlay || arc?.emotionalOverlay;
    const eventTrigger = scene.eventTrigger || arc?.eventTrigger;
    if (!baseLoop) continue;

    // Merge contiguous baseLoop cues with the same ID so music never dips on scene cuts
    const prevBase = [...cues].reverse().find((c) => c.type === 'baseLoop');
    if (
      prevBase &&
      prevBase.id === baseLoop &&
      Math.abs(prevBase.startSec + prevBase.durationSec - scene.startSec) < 0.05
    ) {
      prevBase.durationSec = Number((prevBase.durationSec + durationSec).toFixed(3));
    } else {
      cues.push({
        phase: scene.moodPhase,
        type: 'baseLoop',
        id: baseLoop,
        startSec: scene.startSec,
        durationSec,
        volume: 0.28,
      });
    }

    if (emotionalOverlay) {
      cues.push({
        phase: scene.moodPhase,
        type: 'emotionalOverlay',
        id: emotionalOverlay,
        startSec: scene.startSec,
        durationSec,
        volume: 0.16,
      });
    }

    if (eventTrigger) {
      const trigMeta = AUDIO_LIBRARY.eventTriggers[eventTrigger];
      cues.push({
        phase: scene.moodPhase,
        type: 'eventTrigger',
        id: eventTrigger,
        startSec: scene.startSec,
        durationSec: Math.min(durationSec, trigMeta?.duration ?? 1.5),
        volume: 0.4,
      });
    }
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Renders a time-window slice [windowStartSec, windowStartSec + windowDurationSec]
 * of 48kHz stereo soundtrack + TTS voiceover mixdown so 15-25 min exports stay memory-safe.
 */
export async function renderMasterAudioWindow(
  windowStartSec: number,
  windowDurationSec: number,
  cues: ScheduledAudioCue[],
  scenes: SynthesizedScene[],
  enableMusic = true,
  djRemix?: DjRemixConfig,
  masterNarrationBuffer?: AudioBuffer
): Promise<AudioBuffer> {
  const safeStart = Math.max(0, windowStartSec);
  const safeDuration = Math.max(0.25, windowDurationSec);
  const windowEnd = safeStart + safeDuration;
  const totalSamples = Math.ceil(safeDuration * MASTER_SAMPLE_RATE);

  const overlappingCues = cues.filter(
    (cue) => cue.startSec + cue.durationSec > safeStart && cue.startSec < windowEnd
  );

  let musicBuffer: AudioBuffer | null = null;
  if (djRemix?.enabled && (djRemix.sourceBuffer || djRemix.drumOverdub !== 'none')) {
    musicBuffer = await renderDjRemixWindow(safeStart, safeDuration, djRemix, MASTER_SAMPLE_RATE);
  } else if (enableMusic && overlappingCues.length > 0) {
    const toneBuffer = await Tone.Offline(
      () => {
        const masterBus = new Tone.Gain(0.85).toDestination();

        for (const cue of overlappingCues) {
          const cueEndAbs = cue.startSec + cue.durationSec;
          const localStart = Math.max(0, cue.startSec - safeStart);
          const localEnd = Math.min(safeDuration, cueEndAbs - safeStart);
          const localDur = localEnd - localStart;
          if (localDur <= 0.02) continue;

          if (cue.type === 'baseLoop') {
            const track = AUDIO_LIBRARY.baseLoops[cue.id as keyof typeof AUDIO_LIBRARY.baseLoops];
            if (!track) continue;

            // Render cohesive SaaS/explainer background music locked to a global 108 BPM bar grid
            const loopGain = new Tone.Gain(0).connect(masterBus);
            const warmFilter = new Tone.Filter(Math.max(720, track.patch.filterHz * 2.2), 'lowpass').connect(loopGain);
            const padSynth = new Tone.PolySynth(Tone.Synth, {
              oscillator: { type: 'triangle' },
              envelope: { attack: 0.35, decay: 0.4, sustain: 0.55, release: 0.9 },
            }).connect(warmFilter);
            const arpSynth = new Tone.Synth({
              oscillator: { type: 'sine' },
              envelope: { attack: 0.015, decay: 0.22, sustain: 0.05, release: 0.3 },
            }).connect(warmFilter);
            const kick = new Tone.MembraneSynth({
              pitchDecay: 0.03,
              octaves: 4,
              envelope: { attack: 0.004, decay: 0.14, sustain: 0, release: 0.05 },
            }).connect(loopGain);

            const targetVol = Math.min(0.42, Math.max(0.24, cue.volume));
            const fadeIn = Math.min(0.6, cue.durationSec * 0.25);
            const fadeOut = Math.min(0.6, cue.durationSec * 0.25);
            const clippedAtStart = safeStart > cue.startSec + fadeIn;
            const clippedAtEnd = windowEnd < cueEndAbs - fadeOut;

            loopGain.gain.setValueAtTime(clippedAtStart ? targetVol : 0.001, localStart);
            if (!clippedAtStart) {
              loopGain.gain.linearRampToValueAtTime(targetVol, Math.min(localEnd, localStart + fadeIn));
            }
            if (!clippedAtEnd) {
              loopGain.gain.setValueAtTime(
                targetVol,
                Math.max(localStart + (clippedAtStart ? 0 : fadeIn), localEnd - fadeOut)
              );
              loopGain.gain.linearRampToValueAtTime(0.0001, localEnd);
            } else {
              loopGain.gain.setValueAtTime(targetVol, localEnd);
            }

            // Progressions: upbeat corporate/SaaS (Am7-Fmaj7-Cmaj7-G) vs tense focus (Dm9-Bbmaj7-Gm7-Asus4)
            const isTense = cue.id === 'BL-01' || cue.id === 'BL-05';
            const progressions = isTense
              ? [
                  ['D3', 'F3', 'A3', 'C4'],
                  ['Bb2', 'D3', 'F3', 'A3'],
                  ['G2', 'Bb2', 'D3', 'F3'],
                  ['A2', 'D3', 'E3', 'A3'],
                ]
              : [
                  ['A2', 'E3', 'G3', 'C4'],
                  ['F2', 'C3', 'E3', 'A3'],
                  ['C3', 'G3', 'B3', 'E4'],
                  ['G2', 'D3', 'G3', 'B3'],
                ];

            const beatSec = 60 / 108;
            const eighthSec = beatSec / 2;
            const cueAbsStart = safeStart + localStart;
            const cueAbsEnd = safeStart + localEnd;
            const firstStep = Math.max(0, Math.floor(cueAbsStart / eighthSec));

            for (let step = firstStep; step * eighthSec < cueAbsEnd - 0.03; step++) {
              const absT = step * eighthSec;
              const trigT = Math.max(localStart, absT - safeStart);
              if (trigT >= localEnd - 0.02) break;

              const barIndex = Math.floor(step / 8) % progressions.length;
              const barStep = step % 8;
              const chord = progressions[barIndex];

              // Trigger lush chord pad cleanly on downbeat of each 8-step bar
              if (barStep === 0 && absT >= cueAbsStart - 0.01) {
                padSynth.triggerAttackRelease(chord, beatSec * 3.6, trigT, 0.34);
              }
              // Gentle tech pluck arpeggio on eighth notes (beats 1, 2, 3, 4+)
              if ((barStep === 0 || barStep === 2 || barStep === 3 || barStep === 5 || barStep === 6) && absT >= cueAbsStart - 0.01) {
                const note = chord[(barStep + barIndex) % chord.length];
                arpSynth.triggerAttackRelease(note, '8n', trigT, 0.22);
              }
              // Soft muted pulse on beats 1 & 3 for forward motion (BL-02, BL-04, BL-05)
              if ((track.energy >= 3) && (barStep === 0 || barStep === 4) && absT >= cueAbsStart - 0.01) {
                kick.triggerAttackRelease('C1', '16n', trigT, 0.36);
              }
            }
          } else if (cue.type === 'emotionalOverlay') {
            const track =
              AUDIO_LIBRARY.emotionalOverlays[cue.id as keyof typeof AUDIO_LIBRARY.emotionalOverlays];
            if (!track) continue;

            const gain = new Tone.Gain(0).connect(masterBus);
            const fade = Math.min(track.patch.attackSec, localDur * 0.35);
            gain.gain.setValueAtTime(0.0001, localStart);
            gain.gain.linearRampToValueAtTime(cue.volume, localStart + fade);
            gain.gain.linearRampToValueAtTime(0.0001, localEnd);

            track.patch.chordHz.forEach((hz, idx) => {
              const osc = new Tone.Oscillator({
                frequency: hz,
                type: track.patch.wave,
                detune: idx % 2 === 0 ? track.patch.detuneCents : -track.patch.detuneCents,
              }).connect(gain);
              osc.start(localStart).stop(localEnd);
            });
          } else if (cue.type === 'eventTrigger') {
            const track =
              AUDIO_LIBRARY.eventTriggers[cue.id as keyof typeof AUDIO_LIBRARY.eventTriggers];
            if (!track) continue;

            const gain = new Tone.Gain(0).connect(masterBus);
            gain.gain.setValueAtTime(0.0001, localStart);
            gain.gain.linearRampToValueAtTime(
              cue.volume,
              Math.min(localEnd, localStart + track.patch.attackSec)
            );
            gain.gain.exponentialRampToValueAtTime(0.0001, localEnd);

            const osc = new Tone.Oscillator(track.patch.startHz, track.patch.wave).connect(gain);
            osc.frequency.exponentialRampToValueAtTime(
              Math.max(20, track.patch.endHz),
              localEnd
            );
            osc.start(localStart).stop(localEnd);

            if (track.patch.noiseBurst) {
              const burst = new Tone.Noise('white');
              const burstFilter = new Tone.Filter(1200, 'bandpass').connect(gain);
              burst.connect(burstFilter);
              burst.start(localStart).stop(Math.min(localEnd, localStart + 0.35));
            }
          }
        }
      },
      safeDuration,
      2,
      MASTER_SAMPLE_RATE
    );
    musicBuffer = toneBuffer.get() || null;
  }

  // Final sample-accurate mixdown in OfflineAudioContext with smart ducking around TTS
  const offline = new OfflineAudioContext(2, totalSamples, MASTER_SAMPLE_RATE);

  if (musicBuffer) {
    const musicSource = offline.createBufferSource();
    musicSource.buffer = musicBuffer;
    const duckGain = offline.createGain();
    duckGain.gain.setValueAtTime(0.85, 0);

    if (masterNarrationBuffer && masterNarrationBuffer.duration > 0) {
      const speechAbsStart = 0;
      const speechAbsEnd = masterNarrationBuffer.duration + 0.15;
      if (speechAbsEnd > safeStart && speechAbsStart < windowEnd) {
        duckGain.gain.setTargetAtTime(0.24, Math.max(0, speechAbsStart - safeStart), 0.06);
        if (speechAbsEnd <= windowEnd) {
          duckGain.gain.setTargetAtTime(0.85, Math.min(safeDuration, speechAbsEnd - safeStart), 0.14);
        }
      }
    } else {
      for (const scene of scenes) {
        if (!scene.ttsAudioBuffer) continue;
        const speechAbsStart = Math.max(0, scene.startSec - 0.1);
        const speechAbsEnd = scene.startSec + scene.ttsAudioBuffer.duration + 0.15;
        if (speechAbsEnd <= safeStart || speechAbsStart >= windowEnd) continue;

        const localDuckStart = Math.max(0, speechAbsStart - safeStart);
        const localDuckEnd = Math.min(safeDuration, speechAbsEnd - safeStart);
        duckGain.gain.setTargetAtTime(0.22, localDuckStart, 0.06);
        if (speechAbsEnd <= windowEnd) {
          duckGain.gain.setTargetAtTime(0.85, localDuckEnd, 0.12);
        }
      }
    }

    musicSource.connect(duckGain);
    duckGain.connect(offline.destination);
    musicSource.start(0);
  }

  if (masterNarrationBuffer && masterNarrationBuffer.duration > 0) {
    const clipStartAbs = Math.max(safeStart, 0);
    const clipEndAbs = Math.min(windowEnd, masterNarrationBuffer.duration);
    const dur = clipEndAbs - clipStartAbs;
    if (dur > 0.01) {
      const voiceSource = offline.createBufferSource();
      voiceSource.buffer = masterNarrationBuffer;
      const voiceGain = offline.createGain();
      voiceGain.gain.setValueAtTime(1.0, Math.max(0, clipStartAbs - safeStart));
      voiceSource.connect(voiceGain);
      voiceGain.connect(offline.destination);
      voiceSource.start(
        Math.max(0, clipStartAbs - safeStart),
        Math.max(0, clipStartAbs),
        dur
      );
    }
  } else {
    for (const scene of scenes) {
      if (!scene.ttsAudioBuffer) continue;
      const voiceAbsStart = scene.startSec;
      const voiceAbsEnd = scene.startSec + scene.ttsAudioBuffer.duration;
      if (voiceAbsEnd <= safeStart || voiceAbsStart >= windowEnd) continue;

      const clipStartAbs = Math.max(safeStart, voiceAbsStart);
      const clipEndAbs = Math.min(windowEnd, voiceAbsEnd);
      const dur = clipEndAbs - clipStartAbs;
      if (dur <= 0.01) continue;

      const voiceSource = offline.createBufferSource();
      voiceSource.buffer = scene.ttsAudioBuffer;
      const voiceGain = offline.createGain();
      voiceGain.gain.setValueAtTime(1.0, Math.max(0, clipStartAbs - safeStart));
      voiceSource.connect(voiceGain);
      voiceGain.connect(offline.destination);
      voiceSource.start(
        Math.max(0, clipStartAbs - safeStart),
        Math.max(0, clipStartAbs - voiceAbsStart),
        dur
      );
    }
  }

  const rendered = await offline.startRendering();
  return normalizeAudioBufferToTargetLufs(rendered, -14, -1.5);
}

/**
 * Lightweight browser-side loudness normalization matching FFmpeg's YouTube
 * standard (`loudnorm=I=-14:TP=-1.5`). Uses RMS loudness approximation with
 * a hard true-peak ceiling so speech never clips.
 */
export function normalizeAudioBufferToTargetLufs(
  buffer: AudioBuffer,
  targetLufs = -14,
  truePeakCeilingDb = -1.5
): AudioBuffer {
  const numChannels = buffer.numberOfChannels;
  const length = buffer.length;
  if (numChannels === 0 || length === 0) return buffer;

  let sumSq = 0;
  let peak = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const s = data[i];
      sumSq += s * s;
      const a = Math.abs(s);
      if (a > peak) peak = a;
    }
  }
  const rms = Math.sqrt(sumSq / (numChannels * length));
  if (rms < 1e-5 || peak < 1e-5) return buffer;

  const currentDb = 20 * Math.log10(rms);
  const desiredGainDb = Math.max(-12, Math.min(12, targetLufs - currentDb));
  const peakCeiling = Math.pow(10, truePeakCeilingDb / 20);
  const gainLinear = Math.min(Math.pow(10, desiredGainDb / 20), peakCeiling / peak);

  if (Math.abs(gainLinear - 1) < 0.01) return buffer;
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = Math.max(-peakCeiling, Math.min(peakCeiling, data[i] * gainLinear));
    }
  }
  return buffer;
}

/**
 * Synthesizes procedural Tone.js music/SFX stems and mixes them with
 * continuous master narration (or per-scene TTS AudioBuffers) into one
 * deterministic 48kHz stereo AudioBuffer.
 */
export async function renderMasterAudioMix(
  totalDurationSec: number,
  cues: ScheduledAudioCue[],
  scenes: SynthesizedScene[],
  enableMusic = true,
  djRemix?: DjRemixConfig,
  masterNarrationBuffer?: AudioBuffer
): Promise<AudioBuffer> {
  return renderMasterAudioWindow(
    0,
    Math.max(1, totalDurationSec),
    cues,
    scenes,
    enableMusic,
    djRemix,
    masterNarrationBuffer
  );
}

export class AudioMixingEngine {
  private audioContext: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private streamToken = 0;

  init() {
    if (this.audioContext) return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioContext = new AudioCtx({ sampleRate: MASTER_SAMPLE_RATE });
    this.masterGain = this.audioContext.createGain();
    this.masterGain.gain.value = 1.0;
    this.masterGain.connect(this.audioContext.destination);
  }

  async playFromOffset(buffer: AudioBuffer, offsetSec: number) {
    this.init();
    if (!this.audioContext || !this.masterGain) return;
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
    this.stop();

    const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.masterGain);
    source.start(0, safeOffset);
    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
    };
  }

  /**
   * Streams long-form (15-25 min) timelines chunk-by-chunk using small 20s AudioBuffers
   * instead of retaining a single 450MB+ monolithic AudioBuffer in browser RAM.
   */
  async playStreamed(
    offsetSec: number,
    totalDurationSec: number,
    renderChunk: (startSec: number, durationSec: number) => Promise<AudioBuffer>
  ) {
    this.init();
    if (!this.audioContext || !this.masterGain) return;
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
    this.stop();

    const myToken = ++this.streamToken;
    const chunkSec = 20;
    let cursor = Math.max(0, Math.min(offsetSec, Math.max(0, totalDurationSec - 0.05)));
    let nextCtxStart = this.audioContext.currentTime + 0.04;

    const scheduleLoop = async () => {
      while (this.streamToken === myToken && cursor < totalDurationSec - 0.02 && this.audioContext && this.masterGain) {
        const dur = Math.min(chunkSec, totalDurationSec - cursor);
        const buf = await renderChunk(cursor, dur);
        if (this.streamToken !== myToken || !this.audioContext || !this.masterGain) break;

        const src = this.audioContext.createBufferSource();
        src.buffer = buf;
        src.connect(this.masterGain);
        const startAt = Math.max(this.audioContext.currentTime + 0.01, nextCtxStart);
        src.start(startAt);
        this.activeSources.add(src);
        src.onended = () => {
          this.activeSources.delete(src);
          src.disconnect();
        };

        nextCtxStart = startAt + buf.duration;
        cursor += dur;

        // Wait until ~4 seconds before this chunk ends before rendering the next 20s window
        const waitMs = Math.max(250, (nextCtxStart - this.audioContext.currentTime - 4) * 1000);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    };

    void scheduleLoop();
  }

  stop() {
    this.streamToken += 1;
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped source
      }
    }
    this.activeSources.clear();
  }

  dispose() {
    this.stop();
    if (this.audioContext) {
      void this.audioContext.close();
      this.audioContext = null;
      this.masterGain = null;
    }
  }
}
