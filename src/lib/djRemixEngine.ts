import * as Tone from 'tone';
import type { DjRemixConfig } from '../types';

export const DEFAULT_DJ_REMIX_CONFIG: DjRemixConfig = {
  enabled: false,
  sourceName: '',
  detectedBpm: 120,
  firstBeatOffsetSec: 0,
  playbackRate: 1.0,
  trimStartSec: 0,
  sliceMode: 'full',
  eqLowDb: 2,
  eqMidDb: 0,
  eqHighDb: 1,
  filterSweep: 'none',
  echoAmount: 0.15,
  drumOverdub: 'four_on_floor',
  trackGain: 0.78,
};

/**
 * Pure TypeScript onset-autocorrelation BPM detector (65..175 BPM).
 * Deterministic and works directly on decoded AudioBuffer PCM samples.
 */
export function detectBpmFromPcm(
  samples: Float32Array,
  sampleRate: number
): { bpm: number; firstBeatOffsetSec: number } {
  if (!samples.length || sampleRate <= 0) {
    return { bpm: 120, firstBeatOffsetSec: 0 };
  }

  // Compute ~100 Hz energy envelope
  const envRate = 100;
  const hop = Math.max(1, Math.floor(sampleRate / envRate));
  const maxFrames = Math.min(3000, Math.floor(samples.length / hop)); // Analyze up to ~30s
  if (maxFrames < 40) {
    return { bpm: 120, firstBeatOffsetSec: 0 };
  }

  const energy = new Float32Array(maxFrames);
  for (let i = 0; i < maxFrames; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j++) {
      const s = samples[base + j] || 0;
      sum += s * s;
    }
    energy[i] = Math.sqrt(sum / hop);
  }

  // Half-wave rectified onset difference
  const onset = new Float32Array(maxFrames);
  for (let i = 1; i < maxFrames; i++) {
    const diff = energy[i] - energy[i - 1];
    onset[i] = diff > 0 ? diff : 0;
  }

  // Autocorrelation over BPM range [70..170]
  const minLag = Math.floor((60 / 170) * envRate);
  const maxLag = Math.ceil((60 / 70) * envRate);
  let bestLag = Math.round((60 / 120) * envRate);
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = 0; i < maxFrames - lag; i++) {
      score += onset[i] * onset[i + lag];
    }
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  let bpm = (60 * envRate) / Math.max(1, bestLag);
  while (bpm < 80) bpm *= 2;
  while (bpm > 165) bpm /= 2;
  bpm = Math.round(bpm);

  // Locate strongest onset within first 2 seconds for phase alignment
  const searchFrames = Math.min(maxFrames, envRate * 2);
  let peakIdx = 0;
  let peakVal = -1;
  for (let i = 0; i < searchFrames; i++) {
    if (onset[i] > peakVal) {
      peakVal = onset[i];
      peakIdx = i;
    }
  }

  return {
    bpm,
    firstBeatOffsetSec: Number((peakIdx / envRate).toFixed(3)),
  };
}

export function detectTrackBpm(audioBuffer: AudioBuffer): {
  bpm: number;
  firstBeatOffsetSec: number;
} {
  return detectBpmFromPcm(audioBuffer.getChannelData(0), audioBuffer.sampleRate);
}

export function snapDurationToBeatGrid(
  durationSec: number,
  bpm: number,
  beatsPerSnap = 4
): number {
  const safeBpm = Math.max(60, Math.min(180, bpm || 120));
  const unitSec = (60 / safeBpm) * beatsPerSnap;
  const bars = Math.max(1, Math.round(durationSec / unitSec));
  return Number(Math.max(1.5, Math.min(120, bars * unitSec)).toFixed(3));
}

/**
 * Generates an original 8-second built-in electronic groove AudioBuffer via Tone.Offline
 * so users can test DJ Remixing immediately without uploading an external MP3 first.
 */
export async function createSyntheticGrooveBuffer(
  bpm = 122,
  durationSec = 8
): Promise<AudioBuffer> {
  const sampleRate = 48000;
  const toneBuf = await Tone.Offline(
    () => {
      const master = new Tone.Gain(0.85).toDestination();
      const kick = new Tone.MembraneSynth({
        pitchDecay: 0.04,
        octaves: 6,
        envelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.1 },
      }).connect(master);
      const hat = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.002, decay: 0.05, sustain: 0, release: 0.02 },
      }).connect(new Tone.Filter(6500, 'highpass').connect(master));
      const bass = new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: { Q: 2, type: 'lowpass', frequency: 420 },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.25, release: 0.1 },
      }).connect(master);

      const beat = 60 / bpm;
      const notes = ['C2', 'C2', 'Eb2', 'G1', 'Bb1', 'Bb1', 'G1', 'F1'];
      for (let t = 0, step = 0; t < durationSec - 0.05; t += beat / 2, step++) {
        if (step % 2 === 0) {
          kick.triggerAttackRelease('C1', '8n', t, 0.9);
        } else {
          hat.triggerAttackRelease('16n', t, 0.28);
        }
        if (step % 2 === 0 || step % 8 === 7) {
          bass.triggerAttackRelease(notes[step % notes.length], '8n', t, 0.45);
        }
      }
    },
    durationSec,
    2,
    sampleRate
  );

  const raw = toneBuf.get();
  if (!raw) throw new Error('Failed to generate built-in DJ groove');
  return raw;
}

async function synthesizeBeatLockedOverdubWindow(
  windowStartSec: number,
  windowDurationSec: number,
  effectiveBpm: number,
  style: DjRemixConfig['drumOverdub'],
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  if (style === 'none') return null;

  const windowEndSec = windowStartSec + windowDurationSec;
  const toneBuf = await Tone.Offline(
    () => {
      const bus = new Tone.Gain(0.75).toDestination();
      const kick = new Tone.MembraneSynth({
        pitchDecay: 0.035,
        octaves: 5,
        envelope: { attack: 0.002, decay: 0.22, sustain: 0, release: 0.08 },
      }).connect(bus);
      const snare = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.002, decay: 0.14, sustain: 0, release: 0.05 },
      }).connect(new Tone.Filter(1800, 'bandpass').connect(bus));
      const hat = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.02 },
      }).connect(new Tone.Filter(7200, 'highpass').connect(bus));

      const eighth = 60 / effectiveBpm / 2;
      const startStep = Math.max(0, Math.floor(windowStartSec / eighth));
      for (
        let step = startStep, t = step * eighth;
        t < windowEndSec - 0.03;
        step++, t = step * eighth
      ) {
        const localT = t - windowStartSec;
        if (localT < -0.005) continue;
        const safeT = Math.max(0, localT);
        const barStep = step % 8;
        if (style === 'four_on_floor') {
          if (barStep % 2 === 0) kick.triggerAttackRelease('C1', '8n', safeT, 0.72);
          if (barStep === 2 || barStep === 6) snare.triggerAttackRelease('16n', safeT, 0.45);
          if (barStep % 2 === 1) hat.triggerAttackRelease('32n', safeT, 0.22);
        } else if (style === 'trap_hats') {
          if (barStep === 0 || barStep === 5) kick.triggerAttackRelease('C1', '8n', safeT, 0.78);
          if (barStep === 4) snare.triggerAttackRelease('16n', safeT, 0.55);
          hat.triggerAttackRelease('32n', safeT, barStep % 2 === 0 ? 0.24 : 0.16);
          if ((barStep === 6 || barStep === 7) && safeT + eighth * 0.5 < windowDurationSec - 0.02) {
            hat.triggerAttackRelease('32n', safeT + eighth * 0.5, 0.18);
          }
        } else if (style === 'breakbeat') {
          if (barStep === 0 || barStep === 3 || barStep === 6) {
            kick.triggerAttackRelease('C1', '8n', safeT, 0.74);
          }
          if (barStep === 2 || barStep === 6) snare.triggerAttackRelease('16n', safeT, 0.52);
          hat.triggerAttackRelease('32n', safeT, 0.2);
        }
      }
    },
    windowDurationSec,
    2,
    sampleRate
  );

  return toneBuf.get() || null;
}

/**
 * Renders a time-window slice [windowStartSec, windowStartSec + windowDurationSec]
 * of a DJ-remixed stereo AudioBuffer for memory-safe long-form (15-20+ min) rendering.
 */
export async function renderDjRemixWindow(
  windowStartSec: number,
  windowDurationSec: number,
  config: DjRemixConfig,
  sampleRate = 48000
): Promise<AudioBuffer> {
  const safeStart = Math.max(0, windowStartSec);
  const safeDuration = Math.max(0.25, windowDurationSec);
  const windowEnd = safeStart + safeDuration;
  const totalSamples = Math.ceil(safeDuration * sampleRate);
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const effectiveBpm = Math.max(60, Math.min(200, config.detectedBpm * config.playbackRate));
  const beatSec = 60 / effectiveBpm;

  if (config.sourceBuffer) {
    const srcBuf = config.sourceBuffer;
    const safeOffset = Math.max(0, Math.min(config.trimStartSec, Math.max(0, srcBuf.duration - 0.5)));

    // Build FX Chain: Source(s) -> 3-Band EQ -> DJ Filter -> Master Gain (+ Echo Send)
    const lowEq = offline.createBiquadFilter();
    lowEq.type = 'lowshelf';
    lowEq.frequency.value = 240;
    lowEq.gain.value = config.eqLowDb;

    const midEq = offline.createBiquadFilter();
    midEq.type = 'peaking';
    midEq.frequency.value = 1200;
    midEq.Q.value = 1.0;
    midEq.gain.value = config.eqMidDb;

    const highEq = offline.createBiquadFilter();
    highEq.type = 'highshelf';
    highEq.frequency.value = 4500;
    highEq.gain.value = config.eqHighDb;

    const sweepFilter = offline.createBiquadFilter();
    if (config.filterSweep === 'lowpass_warm') {
      sweepFilter.type = 'lowpass';
      if (safeStart >= 4) {
        sweepFilter.frequency.setValueAtTime(5200, 0);
      } else {
        const startRatio = safeStart / 4;
        const startFreq = 520 * Math.pow(10, startRatio);
        sweepFilter.frequency.setValueAtTime(startFreq, 0);
        sweepFilter.frequency.exponentialRampToValueAtTime(
          5200,
          Math.min(safeDuration, Math.max(0.05, 4 - safeStart))
        );
      }
    } else if (config.filterSweep === 'highpass_riser') {
      sweepFilter.type = 'highpass';
      if (safeStart >= 3.5) {
        sweepFilter.frequency.setValueAtTime(60, 0);
      } else {
        const ratio = safeStart / 3.5;
        const startFreq = 1400 * Math.pow(60 / 1400, ratio);
        sweepFilter.frequency.setValueAtTime(startFreq, 0);
        sweepFilter.frequency.exponentialRampToValueAtTime(
          60,
          Math.min(safeDuration, Math.max(0.05, 3.5 - safeStart))
        );
      }
    } else {
      sweepFilter.type = 'allpass';
    }

    const trackOut = offline.createGain();
    trackOut.gain.value = config.trackGain;

    lowEq.connect(midEq);
    midEq.connect(highEq);
    highEq.connect(sweepFilter);
    sweepFilter.connect(trackOut);
    trackOut.connect(offline.destination);

    // Beat-synced dub echo send
    if (config.echoAmount > 0.01) {
      const delay = offline.createDelay(2.0);
      delay.delayTime.value = Math.min(1.5, beatSec * 0.75);
      const fb = offline.createGain();
      fb.gain.value = Math.min(0.55, config.echoAmount);
      const wet = offline.createGain();
      wet.gain.value = config.echoAmount * 0.65;
      sweepFilter.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(offline.destination);
    }

    if (config.sliceMode === 'drop_loop' || config.sliceMode === 'stutter_8bar') {
      const barSec = beatSec * 4;
      const loopSrcDuration = Math.min(srcBuf.duration - safeOffset, barSec * 2 * config.playbackRate);
      let cursor = 0;
      let barIdx = 0;

      while (cursor < windowEnd - 0.02) {
        if (config.sliceMode === 'stutter_8bar' && barIdx % 4 === 3) {
          const halfBeat = beatSec * 0.5;
          for (let s = 0; s < 4 && cursor < windowEnd - 0.02; s++) {
            const segEnd = cursor + halfBeat;
            if (segEnd > safeStart) {
              const clipLeft = Math.max(0, safeStart - cursor);
              const localWhen = Math.max(0, cursor + clipLeft - safeStart);
              const srcOffset = safeOffset + clipLeft * config.playbackRate;
              const playDur = Math.max(
                0.02,
                Math.min(halfBeat, segEnd - cursor - clipLeft, windowEnd - (safeStart + localWhen))
              );
              const seg = offline.createBufferSource();
              seg.buffer = srcBuf;
              seg.playbackRate.value = config.playbackRate;
              seg.connect(lowEq);
              seg.start(localWhen, Math.min(srcBuf.duration - 0.05, srcOffset), playDur * config.playbackRate);
            }
            cursor += halfBeat;
          }
        } else {
          const playSpan = Math.min(barSec * 2, windowEnd - cursor);
          const segEnd = cursor + barSec * 2;
          if (segEnd > safeStart) {
            const clipLeft = Math.max(0, safeStart - cursor);
            const localWhen = Math.max(0, cursor + clipLeft - safeStart);
            const srcOffset = safeOffset + clipLeft * config.playbackRate;
            const playDur = Math.max(0.05, Math.min(playSpan, windowEnd - (safeStart + localWhen)));
            const seg = offline.createBufferSource();
            seg.buffer = srcBuf;
            seg.playbackRate.value = config.playbackRate;
            seg.connect(lowEq);
            seg.start(
              localWhen,
              Math.min(srcBuf.duration - 0.05, srcOffset),
              Math.max(0.05, Math.min(loopSrcDuration, playDur * config.playbackRate))
            );
          }
          cursor += barSec * 2;
        }
        barIdx += 1;
      }
    } else {
      const loopSpan = Math.max(0.1, srcBuf.duration - safeOffset);
      const elapsedSrc = (safeStart * config.playbackRate) % loopSpan;
      const seg = offline.createBufferSource();
      seg.buffer = srcBuf;
      seg.playbackRate.value = config.playbackRate;
      seg.loop = true;
      seg.loopStart = safeOffset;
      seg.loopEnd = srcBuf.duration;
      seg.connect(lowEq);
      seg.start(0, safeOffset + elapsedSrc);
    }
  }

  // Layer quantized Tone.js drum/percussion overdub locked to effective BPM
  const overdubBuf = await synthesizeBeatLockedOverdubWindow(
    safeStart,
    safeDuration,
    effectiveBpm,
    config.drumOverdub,
    sampleRate
  );
  if (overdubBuf) {
    const overdubSrc = offline.createBufferSource();
    overdubSrc.buffer = overdubBuf;
    const overdubGain = offline.createGain();
    overdubGain.gain.value = config.sourceBuffer ? 0.55 : 0.9;
    overdubSrc.connect(overdubGain);
    overdubGain.connect(offline.destination);
    overdubSrc.start(0);
  }

  return offline.startRendering();
}

export async function renderDjRemixTrack(
  totalDurationSec: number,
  config: DjRemixConfig,
  sampleRate = 48000
): Promise<AudioBuffer> {
  return renderDjRemixWindow(0, Math.max(1, totalDurationSec), config, sampleRate);
}
