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

// Pure keyboard helpers shared by the focus behaviors. Unit tested without a DOM; not part of the facade.

export type Orientation = 'vertical' | 'horizontal' | 'both';
export type Step = 1 | -1 | 'first' | 'last';

/**
 * How far a key moves along an orientation, or undefined for a key the group doesn't handle (the other axis
 * included). Horizontal arrows swap right to left. With `both`, Down and the inline end go forward, like radios.
 */
export function stepFor(key: string, orientation: Orientation, rtl: boolean): Step | undefined {
  if (key === 'Home') return 'first';
  if (key === 'End') return 'last';
  const inlineForward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const inlineBackward = rtl ? 'ArrowRight' : 'ArrowLeft';
  const forward = orientation === 'vertical' ? ['ArrowDown'] : orientation === 'horizontal' ? [inlineForward] : ['ArrowDown', inlineForward];
  const backward = orientation === 'vertical' ? ['ArrowUp'] : orientation === 'horizontal' ? [inlineBackward] : ['ArrowUp', inlineBackward];
  if (forward.includes(key)) return 1;
  if (backward.includes(key)) return -1;
  return undefined;
}

/** The index a step lands on. Without `loop`, it stops at either end. */
export function moveIndex(index: number, step: Step, count: number, loop: boolean): number {
  if (count === 0) return -1;
  if (step === 'first') return 0;
  if (step === 'last') return count - 1;
  if (index < 0) return step === 1 ? 0 : count - 1;
  const next = index + step;
  if (next < 0) return loop ? count - 1 : 0;
  if (next >= count) return loop ? 0 : count - 1;
  return next;
}

export interface StopCandidate {
  key: string;
  disabled: boolean;
  focusable: boolean;
  preferred: boolean;
}

/**
 * The key that holds a group's one tab stop: the item focused last (when remembered and still focusable), else the
 * first preferred enabled item, else the first enabled one, else the first focusable one.
 */
export function rovingStop(candidates: readonly StopCandidate[], remembered: string | null): string | null {
  const focusable = candidates.filter((item) => item.focusable);
  if (remembered !== null && focusable.some((item) => item.key === remembered)) return remembered;
  const enabled = focusable.filter((item) => !item.disabled);
  return (enabled.find((item) => item.preferred) ?? enabled[0] ?? focusable[0])?.key ?? null;
}
