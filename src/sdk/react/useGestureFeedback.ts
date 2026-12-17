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

import { useLayoutEffect, useState } from 'react';
import { prefersReducedMotion } from '../core/kernel/env.ts';
import type { GestureCue, GesturePhase } from '../core/kernel/feedback.ts';
import type { InputSource } from '../core/kernel/inputSource.ts';
import { createGestureFeedback, type GestureFeedback } from '../sound/gestureFeedback.ts';
import type { GestureSoundChoice, GestureSoundPhase, GestureSoundTarget } from '../sound/gestureSound.ts';

export interface UseGestureFeedbackOptions {
  /** The person's choice. In ACC today: `useGestureSoundChoice()` from the kit; later the platform preference. */
  preset: GestureSoundChoice;
  target?: (cue: GestureCue) => GestureSoundTarget | null;
  phases?: Partial<Record<GesturePhase, GestureSoundPhase | null>>;
  silentSources?: readonly InputSource[];
  /** 0 to 1. Default 1. */
  volume?: number;
  /** Overrides the `prefers-reduced-motion` query for the behavior holding this feedback. */
  reducedMotion?: boolean;
  onCue?: (cue: GestureCue, played: boolean) => void;
}

export interface UseGestureFeedbackResult extends GestureFeedback {
  /** Props for the drag surface: primes the audio on every pointer press inside it. */
  primeProps(): { onPointerDownCapture: () => void };
}

function createKit(initial: UseGestureFeedbackOptions) {
  let options = initial;
  // Getters, so the one feedback object reads the latest options at every cue.
  const feedback = createGestureFeedback({
    preset: () => options.preset,
    get target() {
      return options.target;
    },
    get phases() {
      return options.phases;
    },
    get silentSources() {
      return options.silentSources;
    },
    volume: () => options.volume ?? 1,
    reducedMotion: () => options.reducedMotion ?? prefersReducedMotion(),
    onCue: (cue, played) => options.onCue?.(cue, played),
  });
  const primeProps = { onPointerDownCapture: () => feedback.prime() };
  const result: UseGestureFeedbackResult = { ...feedback, primeProps: () => primeProps };
  return {
    result,
    setOptions(next: UseGestureFeedbackOptions) {
      options = next;
    },
  };
}

/**
 * The person's gesture sound as a stable `Feedback`, for any behavior hook's `feedback` option. Options apply after
 * commit and are read at each cue, so the object never changes identity and a new pick applies to the next sound.
 */
export function useGestureFeedback(options: UseGestureFeedbackOptions): UseGestureFeedbackResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  return kit.result;
}
