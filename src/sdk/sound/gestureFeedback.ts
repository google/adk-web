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

/**
 * `createGestureFeedback`: the kernel's `Feedback` with ACC's paper sound behind `cue`. Hand it to any behavior with a
 * gesture (`feedback` option); the behavior calls `cueOf` at `trigger`, `nudge`, `rest` and `cancel`, and this plays
 * the matching sound for the person's preset. Keyboard, programmatic and agent moves stay silent here too, even if a
 * behavior calls `cue` directly.
 */
import { prefersReducedMotion } from '../core/kernel/env.ts';
import type { Feedback, GestureCue, GesturePhase } from '../core/kernel/feedback.ts';
import type { InputSource } from '../core/kernel/inputSource.ts';
import {
  playGestureSound,
  previewGestureSound,
  primeGestureSound,
  type GestureSoundChoice,
  type GestureSoundPhase,
  type GestureSoundPreset,
  type GestureSoundTarget,
} from './gestureSound.ts';

/** Which sound each kernel moment plays. ACC lands a cancelled drag (Escape, pointercancel) with `rest`. */
export const GESTURE_SOUND_PHASES: Readonly<Record<GesturePhase, GestureSoundPhase | null>> = {
  trigger: 'trigger',
  nudge: 'nudge',
  rest: 'rest',
  cancel: 'rest',
};

/** Sources that never make a sound: a drag is heard, a key press or a script is not. */
export const GESTURE_SILENT_SOURCES: readonly InputSource[] = ['keyboard', 'programmatic', 'agent'];

/** A cue's target as a sound: `section` sounds as a section, every other target as a card. */
export const gestureSoundTargetOf = (cue: GestureCue): GestureSoundTarget => (cue.target === 'section' ? 'section' : 'card');

export interface GestureFeedbackOptions {
  /** The person's choice, read at every cue, so a change applies mid-drag. */
  preset: () => GestureSoundChoice;
  /** The sound a cue's target makes; return null to keep that target silent. Default `gestureSoundTargetOf`. */
  target?: (cue: GestureCue) => GestureSoundTarget | null;
  /** Overrides `GESTURE_SOUND_PHASES` per moment; null silences one (`{ cancel: null }`). */
  phases?: Partial<Record<GesturePhase, GestureSoundPhase | null>>;
  /** Sources that stay silent. Default `GESTURE_SILENT_SOURCES`. */
  silentSources?: readonly InputSource[];
  /** Level from 0 to 1, read at every cue. Default 1 (the shipped level). */
  volume?: () => number;
  /** Reduced motion for the behavior that holds this feedback. Default: the media query. Sound ignores it. */
  reducedMotion?: () => boolean;
  /** Hears every cue after it is handled, with whether it made a sound (for a live readout or analytics). */
  onCue?: (cue: GestureCue, played: boolean) => void;
}

export interface GestureFeedback extends Feedback {
  cue(cue: GestureCue): void;
  reducedMotion(): boolean;
  /** Wakes the audio inside a user activation (call it on `pointerdown`), silently. */
  prime(): void;
  /** Auditions a preset (default: the current choice). False for `off` or no audio. */
  preview(preset?: GestureSoundPreset): boolean;
}

/** Every option is read when a cue arrives, so an options object with getters (the React hook's) stays current. */
export function createGestureFeedback(options: GestureFeedbackOptions): GestureFeedback {
  const soundFor = (phase: GesturePhase): GestureSoundPhase | null => {
    const override = options.phases?.[phase];
    return override === undefined ? GESTURE_SOUND_PHASES[phase] : override;
  };
  const volume = () => options.volume?.() ?? 1;

  return {
    cue(cue) {
      let played = false;
      // A drag a hidden tab cancelled (the window lost focus, the tab went away) lands in silence.
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      if (!hidden && !(options.silentSources ?? GESTURE_SILENT_SOURCES).includes(cue.source)) {
        const phase = soundFor(cue.phase);
        const target = (options.target ?? gestureSoundTargetOf)(cue);
        if (phase && target) played = playGestureSound(options.preset(), phase, target, { volume: volume() });
      }
      options.onCue?.(cue, played);
    },
    reducedMotion: () => options.reducedMotion?.() ?? prefersReducedMotion(),
    prime: () => primeGestureSound(options.preset()),
    preview(preset) {
      const pick = preset ?? options.preset();
      return pick === 'off' ? false : previewGestureSound(pick, { volume: volume() });
    },
  };
}

/**
 * Primes the audio on every `pointerdown` inside `el` (capture phase, so a grip that stops propagation still wakes
 * it). Browsers only start audio inside a user activation, and a drag's first sound comes on a later `pointermove`.
 * Returns the cleanup.
 */
export function bindGestureSoundPrime(el: EventTarget, feedback: Pick<GestureFeedback, 'prime'>): () => void {
  const prime = () => feedback.prime();
  const capture = { capture: true };
  el.addEventListener('pointerdown', prime, capture);
  return () => el.removeEventListener('pointerdown', prime, capture);
}
