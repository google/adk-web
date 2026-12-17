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

import { prefersReducedMotion } from './env.ts';
import type { InputSource } from './inputSource.ts';

/**
 * The moments of a gesture a person can hear or feel: `trigger` when it starts (a drag lifts), `nudge` when it
 * pushes a neighbor into a new slot, `rest` when it lands, `cancel` when it is abandoned.
 */
export type GesturePhase = 'trigger' | 'nudge' | 'rest' | 'cancel';

export interface GestureCue {
  phase: GesturePhase;
  /** What moves: `card`, `section`, or another word the sound layer knows. */
  target: string;
  source: InputSource;
}

/**
 * Feedback hooks: a first-class option of every behavior with a gesture (`feedback`). Core never plays a sound or
 * reads a preference store itself; the sound tier supplies `cue` and the React hooks pass the person's settings.
 */
export interface Feedback {
  /** Hears each gesture moment. The sound tier plays the matching paper sound. */
  cue?(cue: GestureCue): void;
  /** Runs on the press that may start a gesture (user activation), so the sound tier can start its audio. */
  prime?(): void;
  /** Whether motion is reduced now. Defaults to the `prefers-reduced-motion` media query. */
  reducedMotion?(): boolean;
}

/** Reduced motion for a behavior: its `feedback.reducedMotion`, else the media query. */
export const reducedMotionOf = (feedback?: Feedback): boolean => feedback?.reducedMotion?.() ?? prefersReducedMotion();

/** Sends a cue if the behavior was given a `feedback.cue`. Keyboard and programmatic moves stay silent by default. */
export function cueOf(feedback: Feedback | undefined, cue: GestureCue, options: { silentSources?: InputSource[] } = {}): void {
  const silent = options.silentSources ?? ['keyboard', 'programmatic', 'agent'];
  if (silent.includes(cue.source)) return;
  feedback?.cue?.(cue);
}
