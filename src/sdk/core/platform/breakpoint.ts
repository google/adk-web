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
 * Dual edge-triggered `matchMedia` hysteresis for responsive panels:
 * collapses when the viewport crosses below `collapseBelow`, and restores only after widening past
 * `collapseBelow + hysteresis`, preventing boundary jitter without overwriting persisted user preferences.
 */

export interface BreakpointHysteresisOptions {
  /** Viewport width (px) below which `onCollapse` fires (`max-width: collapseBelow - 1px`). */
  collapseBelow: number;
  /** Additional width (px) above `collapseBelow` required before `onExpand` fires (`min-width: collapseBelow + hysteresis`). */
  hysteresis: number;
  /** Called when the viewport crosses from wide to narrow. */
  onCollapse: () => void;
  /** Called when the viewport crosses above the hysteresis expand edge. */
  onExpand: () => void;
  /** Optional one-shot callback invoked synchronously at bind time with whether the viewport starts narrow. */
  onInit?: (narrow: boolean) => void;
  /** Window to observe (defaults to global `window`). */
  view?: Window | null;
}

/** Whether the viewport is currently narrower than `breakpointPx` (`max-width: breakpointPx - 1px`). */
export function matchesNarrowViewport(breakpointPx: number, view: Window | null = typeof window !== 'undefined' ? window : null): boolean {
  if (!view || typeof view.matchMedia !== 'function') return false;
  return view.matchMedia(`(max-width: ${breakpointPx - 1}px)`).matches;
}

/**
 * Binds dual `matchMedia` listeners with hysteresis (`collapseBelow` vs `collapseBelow + hysteresis`).
 * Returns a cleanup function that detaches both listeners.
 */
export function bindBreakpointHysteresis(options: BreakpointHysteresisOptions): () => void {
  const view = options.view === undefined ? (typeof window !== 'undefined' ? window : null) : options.view;
  if (!view || typeof view.matchMedia !== 'function') return () => {};
  const mqCollapse = view.matchMedia(`(max-width: ${options.collapseBelow - 1}px)`);
  const mqExpand = view.matchMedia(`(min-width: ${options.collapseBelow + options.hysteresis}px)`);
  options.onInit?.(mqCollapse.matches);
  const onCollapseChange = (e: MediaQueryListEvent) => {
    if (e.matches) options.onCollapse();
  };
  const onExpandChange = (e: MediaQueryListEvent) => {
    if (e.matches) options.onExpand();
  };
  mqCollapse.addEventListener('change', onCollapseChange);
  mqExpand.addEventListener('change', onExpandChange);
  return () => {
    mqCollapse.removeEventListener('change', onCollapseChange);
    mqExpand.removeEventListener('change', onExpandChange);
  };
}
