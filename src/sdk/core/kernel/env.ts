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
 * Whether an element's text runs right to left: the nearest `dir` attribute wins, then the computed `direction`.
 * Needs no provider. Read it at event time, never at import time.
 */
export function isRTL(el: Element | null | undefined): boolean {
  if (!el) return false;
  const marked = el.closest('[dir]');
  const dir = marked?.getAttribute('dir');
  if (dir === 'rtl') return true;
  if (dir === 'ltr') return false;
  const view = el.ownerDocument?.defaultView;
  return view?.getComputedStyle?.(el).direction === 'rtl';
}

/** Whether the person asked for reduced motion. False where `matchMedia` is missing (a server, an old jsdom). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A monotonic clock in ms: `performance.now()`, else `Date.now()`. */
export const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
