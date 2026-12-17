// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// createGestureFeedback: the kernel's Feedback with ACC's paper sound behind cue. Drags are heard at trigger, nudge,
// rest and cancel (cancel lands with rest, as ACC's drags do); keys, scripts and agents never are.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cueOf, reducedMotionOf, type GestureCue } from '../../core/kernel/feedback.ts';
import type { InputSource } from '../../core/kernel/inputSource.ts';
import {
  GESTURE_SILENT_SOURCES,
  GESTURE_SOUND_PHASES,
  bindGestureSoundPrime,
  createGestureFeedback,
  gestureSoundTargetOf,
  setGestureAudioContextFactory,
  subscribeGestureSoundEvents,
  type GestureAudioContext,
  type GestureSoundChoice,
  type GestureSoundEvent,
} from '../index.ts';
import { createRecordingAudioContext, type RecordingAudioContext } from './recordingAudioContext.ts';

let fake: RecordingAudioContext;
let events: GestureSoundEvent[];
let stop: () => void;

beforeEach(() => {
  fake = createRecordingAudioContext();
  setGestureAudioContextFactory(() => fake.ctx as unknown as GestureAudioContext);
  events = [];
  stop = subscribeGestureSoundEvents((event) => events.push(event));
});
afterEach(() => {
  stop();
  setGestureAudioContextFactory(null);
});

const heard = () => events.map((event) => `${event.preset}:${event.phase}:${event.target}`);
const cue = (phase: GestureCue['phase'], source: InputSource = 'mouse', target = 'card'): GestureCue => ({ phase, target, source });
/** Moves the audio clock past the nudge throttle between cues. */
const later = () => {
  fake.ctx.currentTime += 0.1;
};

describe('createGestureFeedback', () => {
  it('plays trigger, nudge and rest for a pointer drag, and lands a cancel with rest (ACC drags on Escape)', () => {
    const feedback = createGestureFeedback({ preset: () => 'paper-flick' });
    for (const phase of ['trigger', 'nudge', 'rest', 'cancel'] as const) {
      later();
      feedback.cue(cue(phase));
    }
    expect(heard()).toEqual(['paper-flick:trigger:card', 'paper-flick:nudge:card', 'paper-flick:rest:card', 'paper-flick:rest:card']);
    expect(GESTURE_SOUND_PHASES).toEqual({ trigger: 'trigger', nudge: 'nudge', rest: 'rest', cancel: 'rest' });
  });

  it('sounds for mouse, touch, pen and virtual pointers alike', () => {
    const feedback = createGestureFeedback({ preset: () => 'crisp-card' });
    for (const source of ['mouse', 'touch', 'pen', 'virtual'] as const) {
      later();
      feedback.cue(cue('trigger', source));
    }
    expect(events).toHaveLength(4);
  });

  it('keeps keyboard, programmatic and agent moves silent even when a behavior calls cue directly', () => {
    const played: boolean[] = [];
    const feedback = createGestureFeedback({ preset: () => 'crisp-card', onCue: (_cue, wasPlayed) => played.push(wasPlayed) });
    for (const source of GESTURE_SILENT_SOURCES) {
      later();
      feedback.cue(cue('trigger', source));
    }
    expect(GESTURE_SILENT_SOURCES).toEqual(['keyboard', 'programmatic', 'agent']);
    expect(events).toEqual([]);
    expect(played).toEqual([false, false, false]);
  });

  it('goes through the kernel cueOf: a keyboard reorder stays silent, a pointer one is heard', () => {
    const feedback = createGestureFeedback({ preset: () => 'crisp-card' });
    cueOf(feedback, cue('nudge', 'keyboard'));
    later();
    cueOf(feedback, cue('trigger', 'touch'));
    expect(heard()).toEqual(['crisp-card:trigger:card']);
  });

  it('reads the preset at every cue, so a pick applies mid-drag, and off is silent', () => {
    let choice: GestureSoundChoice = 'crisp-card';
    const feedback = createGestureFeedback({ preset: () => choice });
    feedback.cue(cue('trigger'));
    choice = 'paper-sheet';
    later();
    feedback.cue(cue('rest'));
    choice = 'off';
    later();
    feedback.cue(cue('trigger'));
    expect(heard()).toEqual(['crisp-card:trigger:card', 'paper-sheet:rest:card']);
  });

  it('sounds a section as a section and every other target as a card; a custom target can silence one', () => {
    expect(gestureSoundTargetOf(cue('trigger', 'mouse', 'section'))).toBe('section');
    expect(gestureSoundTargetOf(cue('trigger', 'mouse', 'lasso'))).toBe('card');
    const feedback = createGestureFeedback({ preset: () => 'crisp-card' });
    feedback.cue(cue('trigger', 'mouse', 'section'));
    later();
    feedback.cue(cue('rest', 'mouse', 'range'));
    const quiet = createGestureFeedback({ preset: () => 'crisp-card', target: (c) => (c.target === 'lasso' ? null : 'card') });
    later();
    quiet.cue(cue('trigger', 'mouse', 'lasso'));
    expect(heard()).toEqual(['crisp-card:trigger:section', 'crisp-card:rest:card']);
  });

  it('lets phases silence or remap one moment', () => {
    const feedback = createGestureFeedback({ preset: () => 'crisp-card', phases: { cancel: null, nudge: 'rest' } });
    feedback.cue(cue('cancel'));
    later();
    feedback.cue(cue('nudge'));
    expect(heard()).toEqual(['crisp-card:rest:card']);
  });

  it('reads volume at every cue: 0 is silent, any other level plays', () => {
    let volume = 0;
    const feedback = createGestureFeedback({ preset: () => 'crisp-card', volume: () => volume });
    feedback.cue(cue('trigger'));
    volume = 0.4;
    later();
    feedback.cue(cue('trigger'));
    expect(events).toHaveLength(1);
  });

  it('carries reduced motion for its behavior (option first, then the media query) and still sounds under it', () => {
    expect(reducedMotionOf(createGestureFeedback({ preset: () => 'crisp-card' }))).toBe(false);
    const reduced = createGestureFeedback({ preset: () => 'crisp-card', reducedMotion: () => true });
    expect(reducedMotionOf(reduced)).toBe(true);
    reduced.cue(cue('trigger'));
    expect(events).toHaveLength(1);
  });

  it('reports every cue to onCue with whether it made a sound', () => {
    const seen: string[] = [];
    const feedback = createGestureFeedback({ preset: () => 'crisp-card', onCue: (c, played) => seen.push(`${c.phase}:${c.source}:${played}`) });
    feedback.cue(cue('trigger'));
    fake.ctx.currentTime += 0.01;
    feedback.cue(cue('nudge')); // 10ms after the lift: under the 35ms gap, dropped
    feedback.cue(cue('nudge', 'keyboard'));
    expect(seen).toEqual(['trigger:mouse:true', 'nudge:mouse:false', 'nudge:keyboard:false']);
  });

  it('primes silently, and not for off', () => {
    const asleep = createRecordingAudioContext({ state: 'suspended' });
    setGestureAudioContextFactory(() => asleep.ctx as unknown as GestureAudioContext);
    let choice: GestureSoundChoice = 'off';
    const feedback = createGestureFeedback({ preset: () => choice });
    feedback.prime();
    expect(asleep.resumes()).toBe(0);
    choice = 'paper-sheet';
    feedback.prime();
    expect(asleep.resumes()).toBe(1);
    expect(asleep.log.some((line) => line.startsWith('new src'))).toBe(false);
  });

  it('previews the current choice or a named preset, and refuses off', () => {
    let choice: GestureSoundChoice = 'paper-sheet';
    const feedback = createGestureFeedback({ preset: () => choice });
    expect(feedback.preview()).toBe(true);
    expect(feedback.preview('paper-flick')).toBe(true);
    choice = 'off';
    expect(feedback.preview()).toBe(false);
    expect(events).toEqual([]);
  });

  it('binds priming to pointerdown in capture and removes the listener on cleanup', () => {
    let primes = 0;
    const surface = new EventTarget();
    const cleanup = bindGestureSoundPrime(surface, { prime: () => (primes += 1) });
    surface.dispatchEvent(new Event('pointerdown'));
    surface.dispatchEvent(new Event('pointermove'));
    expect(primes).toBe(1);
    cleanup();
    surface.dispatchEvent(new Event('pointerdown'));
    expect(primes).toBe(1);
  });

  it('holds no listener or timer of its own: after its grains end, no audio node is left', () => {
    const feedback = createGestureFeedback({ preset: () => 'paper-flick' });
    feedback.cue(cue('trigger'));
    later();
    feedback.cue(cue('cancel'));
    fake.endAll();
    expect(fake.live()).toBe(0);
  });
});
