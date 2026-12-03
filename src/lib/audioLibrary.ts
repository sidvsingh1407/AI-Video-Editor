/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BaseLoopId, EmotionalOverlayId, EventTriggerId } from '../schemas/storyboard';

export interface BaseLoopPatch {
  rootHz: number;
  harmonicHz: number;
  pulseHz: number;
  wave: OscillatorType;
  filterHz: number;
  noiseGain: number;
}

export interface EventTriggerPatch {
  startHz: number;
  endHz: number;
  wave: OscillatorType;
  noiseBurst: boolean;
  attackSec: number;
  releaseSec: number;
}

export interface EmotionalOverlayPatch {
  chordHz: number[];
  wave: OscillatorType;
  detuneCents: number;
  attackSec: number;
}

export interface BaseLoopTrack {
  id: BaseLoopId;
  name: string;
  duration: number;
  mood: string;
  energy: number;
  description: string;
  useCase: string;
  patch: BaseLoopPatch;
}

export interface EventTriggerTrack {
  id: EventTriggerId;
  name: string;
  duration: number;
  energy: number;
  description: string;
  useCase: string;
  patch: EventTriggerPatch;
}

export interface EmotionalOverlayTrack {
  id: EmotionalOverlayId;
  name: string;
  duration: number;
  mood: string;
  energy: number;
  description: string;
  useCase: string;
  patch: EmotionalOverlayPatch;
}

export const AUDIO_LIBRARY: {
  baseLoops: Record<BaseLoopId, BaseLoopTrack>;
  eventTriggers: Record<EventTriggerId, EventTriggerTrack>;
  emotionalOverlays: Record<EmotionalOverlayId, EmotionalOverlayTrack>;
} = {
  baseLoops: {
    'BL-01': {
      id: 'BL-01',
      name: 'Low Signal Drift',
      duration: 30,
      mood: 'Uneasy, anticipatory',
      energy: 2,
      description: 'Sub-bass drone + slow pulse + noise floor',
      useCase: 'Opening hook, "something is wrong"',
      patch: { rootHz: 55, harmonicHz: 82.41, pulseHz: 0.5, wave: 'sine', filterHz: 240, noiseGain: 0.015 },
    },
    'BL-02': {
      id: 'BL-02',
      name: 'Cold System Idle',
      duration: 25,
      mood: 'Clinical, machine-like',
      energy: 3,
      description: 'Clean synth pad + ticking digital artifacts',
      useCase: 'AI explanation, system visuals',
      patch: { rootHz: 110, harmonicHz: 164.81, pulseHz: 2.0, wave: 'triangle', filterHz: 480, noiseGain: 0.01 },
    },
    'BL-03': {
      id: 'BL-03',
      name: 'Neutral Continuum',
      duration: 35,
      mood: 'Observational, documentary',
      energy: 2,
      description: 'Light pad + minimal harmonic movement',
      useCase: 'Narration continuity',
      patch: { rootHz: 98, harmonicHz: 146.83, pulseHz: 0.25, wave: 'sine', filterHz: 420, noiseGain: 0.005 },
    },
    'BL-04': {
      id: 'BL-04',
      name: 'Rising Instability',
      duration: 30,
      mood: 'Increasing pressure',
      energy: 5,
      description: 'Gradual pulse acceleration + filtered noise rise',
      useCase: 'Pre-reveal buildup',
      patch: { rootHz: 65.41, harmonicHz: 98, pulseHz: 3.0, wave: 'sawtooth', filterHz: 380, noiseGain: 0.025 },
    },
    'BL-05': {
      id: 'BL-05',
      name: 'Dark Infrastructure',
      duration: 40,
      mood: 'Heavy, systemic risk',
      energy: 4,
      description: 'Low drones + distant metallic textures',
      useCase: 'Financial/legal consequence segments',
      patch: { rootHz: 49, harmonicHz: 73.42, pulseHz: 1.0, wave: 'sawtooth', filterHz: 220, noiseGain: 0.02 },
    },
    'BL-06': {
      id: 'BL-06',
      name: 'Silent Collapse Bed',
      duration: 20,
      mood: 'Emptiness after failure',
      energy: 1,
      description: 'Near-silence + air tone + faint harmonic residue',
      useCase: 'Post-impact drop',
      patch: { rootHz: 61.74, harmonicHz: 92.5, pulseHz: 0.15, wave: 'sine', filterHz: 180, noiseGain: 0.008 },
    },
  },
  eventTriggers: {
    'ET-01': {
      id: 'ET-01',
      name: 'Hard Impact Hit',
      duration: 1.5,
      energy: 9,
      description: 'Sub hit + metallic slam',
      useCase: 'Failure reveal',
      patch: { startHz: 140, endHz: 34, wave: 'triangle', noiseBurst: true, attackSec: 0.005, releaseSec: 1.2 },
    },
    'ET-02': {
      id: 'ET-02',
      name: 'Glitch Burst Alpha',
      duration: 1,
      energy: 7,
      description: 'Digital corruption + bitcrush',
      useCase: 'AI hallucination',
      patch: { startHz: 880, endHz: 180, wave: 'square', noiseBurst: true, attackSec: 0.005, releaseSec: 0.55 },
    },
    'ET-03': {
      id: 'ET-03',
      name: 'Bass Drop Collapse',
      duration: 2,
      energy: 10,
      description: 'Low frequency drop + silence',
      useCase: 'Major reveal',
      patch: { startHz: 110, endHz: 28, wave: 'sine', noiseBurst: false, attackSec: 0.01, releaseSec: 1.8 },
    },
    'ET-04': {
      id: 'ET-04',
      name: 'System Error Sweep',
      duration: 2,
      energy: 6,
      description: 'Rising digital noise -> abrupt cut',
      useCase: 'Transition to failure',
      patch: { startHz: 220, endHz: 920, wave: 'sawtooth', noiseBurst: true, attackSec: 0.4, releaseSec: 0.3 },
    },
    'ET-05': {
      id: 'ET-05',
      name: 'Reverse Tension Pull',
      duration: 1.5,
      energy: 6,
      description: 'Reverse swell',
      useCase: 'Pre-impact',
      patch: { startHz: 120, endHz: 440, wave: 'triangle', noiseBurst: true, attackSec: 1.1, releaseSec: 0.25 },
    },
    'ET-06': {
      id: 'ET-06',
      name: 'Data Fragment Crack',
      duration: 1,
      energy: 7,
      description: 'Glass-like digital break',
      useCase: 'System breakdown',
      patch: { startHz: 1400, endHz: 320, wave: 'square', noiseBurst: true, attackSec: 0.005, releaseSec: 0.6 },
    },
    'ET-07': {
      id: 'ET-07',
      name: 'Low Frequency Pulse Hit',
      duration: 1,
      energy: 8,
      description: 'Heartbeat-style sub',
      useCase: 'Tension spike',
      patch: { startHz: 95, endHz: 42, wave: 'sine', noiseBurst: false, attackSec: 0.01, releaseSec: 0.85 },
    },
    'ET-08': {
      id: 'ET-08',
      name: 'Static Cut',
      duration: 0.8,
      energy: 5,
      description: 'Noise burst + silence',
      useCase: 'Abrupt scene change',
      patch: { startHz: 420, endHz: 120, wave: 'square', noiseBurst: true, attackSec: 0.005, releaseSec: 0.35 },
    },
  },
  emotionalOverlays: {
    'EO-01': {
      id: 'EO-01',
      name: 'Aftermath Piano',
      duration: 25,
      mood: 'Regret, loss',
      energy: 3,
      description: 'Sparse piano notes',
      useCase: 'Layoffs, lawsuits',
      patch: { chordHz: [220, 261.63, 329.63], wave: 'triangle', detuneCents: 0, attackSec: 0.08 },
    },
    'EO-02': {
      id: 'EO-02',
      name: 'Dark Reflection Pad',
      duration: 30,
      mood: 'Heavy contemplation',
      energy: 2,
      description: 'Evolving pad',
      useCase: 'Consequence phase',
      patch: { chordHz: [146.83, 174.61, 220], wave: 'sine', detuneCents: 6, attackSec: 0.8 },
    },
    'EO-03': {
      id: 'EO-03',
      name: 'Rising Swell Layer',
      duration: 20,
      mood: 'Anticipation',
      energy: 6,
      description: 'Filtered crescendo',
      useCase: 'Build phase',
      patch: { chordHz: [196, 246.94, 293.66], wave: 'sawtooth', detuneCents: 8, attackSec: 1.2 },
    },
    'EO-04': {
      id: 'EO-04',
      name: 'Insight Harmonics',
      duration: 30,
      mood: 'Clarity, analysis',
      energy: 3,
      description: 'Soft harmonic synth',
      useCase: 'Explanation',
      patch: { chordHz: [261.63, 329.63, 392], wave: 'sine', detuneCents: 3, attackSec: 0.4 },
    },
    'EO-05': {
      id: 'EO-05',
      name: 'Irony Texture',
      duration: 20,
      mood: 'Subtle unease',
      energy: 4,
      description: 'Detuned synth + slight dissonance',
      useCase: '"Expected vs reality"',
      patch: { chordHz: [220, 233.08, 311.13], wave: 'triangle', detuneCents: 14, attackSec: 0.35 },
    },
    'EO-06': {
      id: 'EO-06',
      name: 'Residual Echo',
      duration: 20,
      mood: 'Aftermath emptiness',
      energy: 1,
      description: 'Reverb tails',
      useCase: 'Ending fade',
      patch: { chordHz: [174.61, 261.63], wave: 'sine', detuneCents: 4, attackSec: 0.9 },
    },
  },
};
