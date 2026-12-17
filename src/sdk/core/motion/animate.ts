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

import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { createPresence } from '../popups/presence.ts';
import { animationsOf, finiteAnimations, longestTransitionMs, nextFrame, remainingMs } from './timing.ts';

export { finiteAnimations, longestTransitionMs };

// Enter and exit animations with no framework. An entering element carries `data-starting-style` for its first
// frame, so CSS transitions from it; a leaving one carries `data-ending-style`, `inert` and `aria-hidden` while its
// exit plays. The exit runs on `createPresence`'s phases (open, closing, closed), the one closing model every SDK
// consumer reads, so dismissals, focus return and the checks agree with what is on screen.

export interface AnimateOptions {
  /** Reduced motion skips the starting style and the exit wait. Defaults to the `prefers-reduced-motion` query. */
  feedback?: Feedback;
  /** The longest wait for the animations, in ms. Defaults to their computed durations plus 50ms. */
  timeout?: number;
}

/** A pending enter or exit per element, so a newer one takes over: reopening during an exit cancels the exit. */
const running = new WeakMap<Element, () => void>();
/** An exit's attribute reset, held for two frames after `done` so an owner unmounts before the open look returns. */
const pendingReset = new WeakMap<Element, () => void>();

/** Stops whatever enter or exit is running on `el` (its `done` never runs) and applies a held reset now. */
function takeOver(el: Element) {
  running.get(el)?.();
  pendingReset.get(el)?.();
}

/**
 * Waits a frame (so the state just written is styled and its animations are running), then for every finite
 * animation on `el` and inside it, with a timeout from their durations. Calls `done(ran)` once; `ran` says whether
 * anything animated. Returns the cancel.
 */
function whenSettled(el: Element, done: (ran: boolean) => void, timeout?: number): () => void {
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (ran: boolean) => {
    if (over) return;
    over = true;
    if (timer !== undefined) clearTimeout(timer);
    done(ran);
  };
  const cancelFrame = nextFrame(() => {
    const animations = finiteAnimations(el);
    if (!animations.length) {
      finish(false);
      return;
    }
    timer = setTimeout(() => finish(true), timeout ?? Math.max(longestTransitionMs(el), remainingMs(animations)) + 50);
    Promise.allSettled(animations.map((animation) => animation.finished)).then(() => finish(true));
  });
  return () => {
    over = true;
    cancelFrame();
    if (timer !== undefined) clearTimeout(timer);
  };
}

const isTransition = (animation: Animation): animation is CSSTransition => 'transitionProperty' in animation;
const targetOf = (animation: Animation) => (animation.effect as KeyframeEffect | null)?.target ?? null;

/**
 * Starts an element's entrance: `data-starting-style` for its first frame, then removed so CSS transitions from it.
 * `done` runs once the entrance has finished (or at once when nothing animates), for parts that hold a measured size
 * while they animate. Calling it during an exit cancels the exit, whose `done` then never runs, so a reopened element
 * stays mounted. Reduced motion: no starting style, running animations jump to their end, `done` on the next
 * microtask. Returns the stop.
 */
export function animateIn(el: HTMLElement, done?: () => void, options: AnimateOptions = {}): () => void {
  takeOver(el);
  let stopped = false;
  const stopWaits: (() => void)[] = [];
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stopWaits.splice(0).forEach((cancel) => cancel());
    el.removeAttribute('data-starting-style');
    if (running.get(el) === stop) running.delete(el);
  };
  running.set(el, stop);
  const end = () => {
    if (running.get(el) === stop) running.delete(el);
    stopped = true;
    done?.();
  };

  if (reducedMotionOf(options.feedback)) {
    el.removeAttribute('data-starting-style');
    for (const animation of animationsOf(el)) animation.finish?.();
    queueMicrotask(() => {
      if (!stopped) end();
    });
    return stop;
  }

  // An element already at rest would transition to the starting style and back, so whatever inside it is moving
  // jumps to the starting style. Something already moving on the element itself (an exit turned around) eases back.
  const before = animationsOf(el).filter(isTransition);
  const settled = before.every((animation) => targetOf(animation) !== el);
  el.setAttribute('data-starting-style', '');
  if (settled) {
    for (const animation of animationsOf(el).filter(isTransition)) {
      const continues = before.some((moving) => targetOf(moving) === targetOf(animation) && moving.transitionProperty === animation.transitionProperty);
      if (!continues) animation.finish();
    }
  }
  stopWaits.push(
    nextFrame(() => {
      const timer = setTimeout(() => {
        el.removeAttribute('data-starting-style');
        if (!done) {
          if (running.get(el) === stop) running.delete(el);
          return;
        }
        stopWaits.push(whenSettled(el, end, options.timeout));
      });
      stopWaits.push(() => clearTimeout(timer));
    }),
  );
  return stop;
}

/**
 * Plays an element's exit: `data-ending-style`, `inert` and `aria-hidden` while it animates out, then `done` once
 * every finite animation on it and inside it has finished, or a timeout from their durations has passed (infinite
 * and scroll-driven animations never hold it). Unmount the element in `done`. The ending style is on for at least one
 * frame on every path; when something animated, it stays two frames after `done`, then comes off with `inert`
 * unless the owner wrote `inert` or `aria-hidden` itself meanwhile. Reduced motion: `done` at once. Returns the stop:
 * calling it, or `animateIn` on the same element, cancels the exit and `done` never runs.
 */
export function animateOut(el: HTMLElement, done: () => void, options: AnimateOptions = {}): () => void {
  takeOver(el);
  el.removeAttribute('data-starting-style');
  const had = { inert: el.getAttribute('inert'), hidden: el.getAttribute('aria-hidden') };
  el.setAttribute('data-ending-style', '');
  el.setAttribute('inert', '');
  el.setAttribute('aria-hidden', 'true');

  // An owner that writes `inert` or `aria-hidden` during the exit (a panel kept mounted with `inert={!open}`) keeps what it wrote.
  const Observer = el.ownerDocument?.defaultView?.MutationObserver;
  let ownerWrote = false;
  const owner = Observer ? new Observer(() => (ownerWrote = true)) : null;
  owner?.observe(el, { attributeFilter: ['inert', 'aria-hidden'] });

  let resetDone = false;
  let cancelResetFrames: (() => void) | null = null;
  const reset = () => {
    if (resetDone) return;
    resetDone = true;
    cancelResetFrames?.();
    if (pendingReset.get(el) === reset) pendingReset.delete(el);
    el.removeAttribute('data-ending-style');
    ownerWrote ||= !!owner?.takeRecords().length;
    owner?.disconnect();
    if (ownerWrote) return;
    if (had.inert === null) el.removeAttribute('inert');
    else el.setAttribute('inert', had.inert);
    if (had.hidden === null) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', had.hidden);
  };

  let ran = false;
  let cancelWait: (() => void) | null = null;
  let finished = false;
  const presence = createPresence({ open: true, exit: 'external', feedback: options.feedback, timeout: options.timeout ?? 60_000 });
  const stop = () => {
    cancelWait?.();
    presence.destroy();
    if (running.get(el) === stop) running.delete(el);
    reset();
  };
  presence.subscribe((phase) => {
    if (phase !== 'closed' || finished) return;
    finished = true;
    cancelWait?.();
    presence.destroy();
    if (running.get(el) === stop) running.delete(el);
    if (ran) {
      pendingReset.set(el, reset);
      cancelResetFrames = nextFrame(() => {
        cancelResetFrames = nextFrame(reset);
      });
    } else {
      reset();
    }
    done();
  });
  running.set(el, stop);
  presence.set(false);
  if (!finished) {
    cancelWait = whenSettled(
      el,
      (animated) => {
        ran = animated;
        presence.done();
      },
      options.timeout,
    );
  } else {
    for (const animation of animationsOf(el)) animation.finish?.();
  }
  return stop;
}

// ── ACC presets ───────────────────────────────────────────────────────────────────────────────────────────────

/** ACC's easing curves, as cubic-bezier control points (framer takes the array; CSS and WAAPI take `cubicBezier(curve)`). */
export const ACC_EASE = {
  /** Emphasized decelerate: option cards, popovers, the fleet map. */
  enter: [0.05, 0.7, 0.1, 1],
  /** Standard: state and layout changes, a reorder's landing and corner morph (Tailwind `ease-standard`). */
  standard: [0.2, 0, 0, 1],
  /** The UI ease-out: page entrance, exits, folds, glides (`ACC_EASE_GLIDE`, also `ACC_EASE_OUT_STRONG`). */
  glide: [0.23, 1, 0.32, 1],
  /** A dialog panel's scale-in. */
  dialogScale: [0, 0, 0.2, 1],
  /** The mode nav's crossfade. */
  modeNav: [0.4, 0, 0.2, 1],
  /** Hover floats and instant menus leaving. */
  floatExit: [0.22, 1, 0.36, 1],
} as const;

/** A curve as a CSS and Web Animations easing string. */
export const cubicBezier = (curve: readonly [number, number, number, number]): string => `cubic-bezier(${curve.join(', ')})`;

/**
 * ACC's page entrance: slots 30ms apart (header 0, hero 1, content 2 to 3, composer 4); each fades
 * and clears a 2px blur over 200ms and rises 8px over 260ms on the glide curve, so the page settles by 380ms. A block
 * that mounts after that fades in place over 200ms. The ripple steps children 30ms apart, capped at 5.
 */
export const ACC_ENTRANCE = {
  staggerMs: 30,
  fadeMs: 200,
  riseMs: 260,
  risePx: 8,
  blurPx: 2,
  slots: { header: 0, hero: 1, content: 2, composer: 4 },
  totalMs: 380,
  lateFadeMs: 200,
  cardStaggerMs: 30,
  ripple: { fadeMs: 200, stepMs: 30, cap: 5, clearMs: 730 },
  ease: ACC_EASE.glide,
} as const;

/**
 * A view switch (as ACC ships it): the old view fades where it stands, then the new one plays its
 * entrance; nothing travels. ACC fades out in 120ms on the glide curve (ACC spec: every
 * animation faster), a side panel arrives over 200ms, a spatial zoom drops the fade (0ms), reduced motion is 0ms.
 */
export const ACC_VIEW_SWITCH = { exitMs: 120, arriveMs: 200, zoomExitMs: 0, reducedMs: 0, ease: ACC_EASE.glide } as const;

/** One enter and exit timing: durations in ms, the curve, and what reduced motion keeps (a fade of its own length). */
export interface PresenceTiming {
  enterMs: number;
  exitMs: number;
  ease: readonly [number, number, number, number] | 'linear';
  reduced: { enterMs: number; exitMs: number };
}

/** ACC's enter and exit timings by surface, as shipped. `presenceTiming(name, reduced)` picks the pair to use. */
export const ACC_PRESENCE = {
  /** Menus: 180ms in from scale .95 at the origin corner, 120ms out; reduced: fades 150 / 100ms. */
  menu: { enterMs: 180, exitMs: 120, ease: ACC_EASE.glide, reduced: { enterMs: 150, exitMs: 100 } },
  /** Hover menus: no entrance, 120ms out to scale .99; reduced: gone at once. */
  menuInstant: { enterMs: 0, exitMs: 120, ease: ACC_EASE.floatExit, reduced: { enterMs: 0, exitMs: 0 } },
  /** Hover floats: 100ms out to scale .99 after a 100ms grace. */
  hoverFloat: { enterMs: 0, exitMs: 100, ease: ACC_EASE.floatExit, reduced: { enterMs: 0, exitMs: 0 } },
  /** Dialogs: scrim and panel fade 150ms in (scale .93 to 1 on `dialogScale`), 75ms out, opacity linear. */
  dialog: { enterMs: 150, exitMs: 75, ease: 'linear', reduced: { enterMs: 150, exitMs: 75 } },
  /** The command bar: 150ms in (scale .98 to 1 on glide), 100ms out, linear opacity. */
  commandBar: { enterMs: 150, exitMs: 100, ease: 'linear', reduced: { enterMs: 150, exitMs: 100 } },
  /** A sheet's fade when it does not travel; travel uses `ACC_SPRINGS.sheet`. Reduced: fade 150 in, 120 out. */
  sheetFade: { enterMs: 120, exitMs: 120, ease: ACC_EASE.glide, reduced: { enterMs: 150, exitMs: 120 } },
  /** A panel's view push: 40px with a crossfade over 200ms, the leaving view's opacity 120ms; reduced: 150ms crossfade. */
  viewPush: { enterMs: 200, exitMs: 120, ease: ACC_EASE.glide, reduced: { enterMs: 150, exitMs: 150 } },
  /** The new rows pill: 200ms in from translateY(-8px) scale .96, 120ms out; reduced: 120ms fade. */
  pill: { enterMs: 200, exitMs: 120, ease: ACC_EASE.glide, reduced: { enterMs: 120, exitMs: 120 } },
  /** The snackbar: 240ms in from 12px below, 150ms out. */
  snackbar: { enterMs: 240, exitMs: 150, ease: ACC_EASE.glide, reduced: { enterMs: 150, exitMs: 150 } },
} as const satisfies Record<string, PresenceTiming>;

/** A surface's enter and exit durations and curve, with reduced motion applied. */
export function presenceTiming(name: keyof typeof ACC_PRESENCE, reduced: boolean): { enterMs: number; exitMs: number; ease: PresenceTiming['ease'] } {
  const timing: PresenceTiming = ACC_PRESENCE[name];
  return reduced ? { ...timing.reduced, ease: timing.ease } : { enterMs: timing.enterMs, exitMs: timing.exitMs, ease: timing.ease };
}

/** The view push travel, in px. */
export const ACC_VIEW_PUSH_PX = 40;
