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

// CSS and Web Animations timing shared by the enter and exit helpers here and by `createPresence` (popups): one
// frame helper, which animations an exit waits for, and how long a CSS exit can take. No imports, so popups and
// motion both use it without a cycle.

/** Runs `fn` on the next animation frame (a 16ms timer without one). Returns the cancel. */
export function nextFrame(fn: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(() => fn());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(fn, 16);
  return () => clearTimeout(id);
}

export const animationsOf = (el: Element): Animation[] => (typeof el.getAnimations === 'function' ? el.getAnimations({ subtree: true }) : []);

/** Whether an animation runs on the document clock: a scroll-driven one has no end in time and is never waited for. */
const onClock = (animation: Animation) => !animation.timeline || !('source' in animation.timeline);

/** The end of an animation's active interval in ms, or Infinity for an infinite one. Undefined when it can't tell. */
function endOf(animation: Animation): number | undefined {
  const timing = animation.effect?.getComputedTiming?.();
  if (!timing) return undefined;
  const end = Number(timing.endTime);
  return Number.isNaN(end) ? undefined : end;
}

/** The animations an exit or entrance waits for: on the clock, and finite. Infinite and scroll-driven ones never end, so they never hold an element. */
export function finiteAnimations(el: Element): Animation[] {
  return animationsOf(el).filter((animation) => onClock(animation) && endOf(animation) !== Infinity);
}

/** CSS time lists (`0.2s, 150ms`) in ms. An empty or unreadable entry is 0, never NaN. */
const msList = (value: string | undefined) =>
  (value || '0s').split(',').map((part) => {
    const number = parseFloat(part);
    if (!Number.isFinite(number)) return 0;
    return part.trim().endsWith('ms') ? number : number * 1000;
  });

function cssLongest(style: CSSStyleDeclaration | null | undefined): number {
  if (!style) return 0;
  const pairs = (durations: string, delays: string, iterations?: string) => {
    const d = msList(durations);
    const l = msList(delays);
    const n = (iterations || '1').split(',').map((part) => (part.trim() === 'infinite' ? 1 : parseFloat(part) || 1));
    return d.map((duration, index) => duration * (n[index % n.length] ?? 1) + (l[index % l.length] ?? 0));
  };
  return Math.max(0, ...pairs(style.transitionDuration, style.transitionDelay), ...pairs(style.animationDuration, style.animationDelay, style.animationIterationCount));
}

/**
 * The longest a CSS exit or entrance on `el` can take, in ms: its transitions, one pass of an infinite animation, and
 * its `::backdrop` (a dialog in the top layer animates that too). 0 outside a browser.
 */
export function longestTransitionMs(el: Element): number {
  const view = el.ownerDocument?.defaultView;
  if (!view?.getComputedStyle) return 0;
  let backdrop: number;
  try {
    backdrop = cssLongest(view.getComputedStyle(el, '::backdrop'));
  } catch {
    backdrop = 0;
  }
  return Math.max(cssLongest(view.getComputedStyle(el)), backdrop);
}

/** How long until the last of these animations ends, in ms, from their own timing (script animations have no CSS duration). */
export function remainingMs(animations: Animation[]): number {
  let longest = 0;
  for (const animation of animations) {
    const end = endOf(animation);
    if (end === undefined || !Number.isFinite(end)) continue;
    const local = Number(animation.effect?.getComputedTiming?.().localTime) || 0;
    longest = Math.max(longest, end - local);
  }
  return longest;
}
