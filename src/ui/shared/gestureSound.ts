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
 * Gesture sound, the kit's side: the old call names over the SDK's engine (`src/sdk/sound/`,
 * `gestureSound.ts`, `createGestureFeedback`), so every caller is unchanged.
 *
 * - One sound: the `crisp-card` paper preset (`ACC_GESTURE_SOUND_DEFAULT`). There is no sound picker; the sound of a
 *   drag stays part of the design.
 * - Sounds: `trigger` when a drag passes its slop, `nudge` per neighbor pushed, `rest` on drop and on cancel; keyboard
 *   moves stay silent.
 */
import {
  GESTURE_SOUND_DEFAULT,
  setGestureAudioContextFactory,
  subscribeGestureSoundEvents,
  type GestureAudioContextFactory,
  type GestureSoundEvent,
  type GestureSoundPhase,
  type GestureSoundPreset,
  type GestureSoundTarget,
} from '../../sdk/sound/index.ts';

export type { GestureSoundEvent, GestureSoundPhase, GestureSoundPreset, GestureSoundTarget };

export const ACC_GESTURE_SOUND_DEFAULT: GestureSoundPreset = GESTURE_SOUND_DEFAULT;

/** Test seam: replaces or restores the `AudioContext` constructor and clears any cached instance. */
export const setAccGestureAudioContextFactory = (factory: GestureAudioContextFactory | null): void =>
  setGestureAudioContextFactory(factory);

/** Subscribes to played gesture sound events (for tests and live verification probes). */
export const subscribeAccGestureSoundEvents = (listener: (event: GestureSoundEvent) => void): (() => void) =>
  subscribeGestureSoundEvents(listener);

