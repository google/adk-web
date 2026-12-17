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

import type { PresencePhase } from '../kernel/attrs.ts';
import { now } from '../kernel/env.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { ACC_EASE, animateIn, animateOut } from './animate.ts';
import { bindFindable } from './findable.ts';

// A panel that opens and closes with its own entrance and exit: a disclosure's or an accordion's panel, a tree's
// group, any region a custom primitive shows and hides. It measures its size for height animations, keeps find in
// page working on a closed panel, and moves focus out of a panel that closes around it.

/** How a panel opens: with the page (no animation), at once (a find in page match, reduced motion), or animated. */
export type PanelOpening = 'mount' | 'instant' | 'animate';

/** The CSS variables `bindPanel` writes by default: the measured size while animating, `auto` open, `0px` closed. */
export const PANEL_SIZE_VARS = { height: '--sdk-panel-height', width: '--sdk-panel-width' } as const;

export interface PanelOptions {
  /** Whether the panel is open now. */
  open(): boolean;
  /** Runs `listener` whenever the panel's state may have changed (`store.subscribe`). Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Whether a closing panel plays its exit before it hides. Defaults to true; reduced motion never plays it. */
  exit?(): boolean;
  /** Whether a closed panel stays findable with `hidden="until-found"`. Defaults to false. */
  findable?(): boolean;
  /** Find in page matched text in the closed panel: open it here. The opening then runs at once, with no animation. */
  reveal?(event: Event): void;
  /** Overrides how the panel opens. By default: `mount` on the first bind, `instant` after a find match or under reduced motion, else `animate`. */
  opening?(): PanelOpening;
  /** Where focus goes when the panel closes with focus inside it. Defaults to the element whose `aria-controls` names the panel. */
  trigger?(): HTMLElement | null | undefined;
  /** Writes the panel's size. Defaults to the `PANEL_SIZE_VARS` custom properties on the panel. */
  size?(el: HTMLElement, height: string, width: string): void;
  /** The opening or closing finished, or ran at once. Never for the first bind. */
  settled?(open: boolean): void;
  /** The panel is closed and its exit is over: hide or unmount it now. */
  exited?(): void;
  /** Reduced motion: opens and closes at once. Defaults to the `prefers-reduced-motion` query. */
  feedback?: Feedback;
}

/** How long a find match counts as the reason for the next opening, in ms (a controlled owner opens after a render). */
const REVEAL_WINDOW_MS = 100;

function defaultSize(el: HTMLElement, height: string, width: string) {
  el.style.setProperty(PANEL_SIZE_VARS.height, height);
  el.style.setProperty(PANEL_SIZE_VARS.width, width);
}

function triggerOf(el: HTMLElement): HTMLElement | null {
  if (!el.id) return null;
  const doc = el.ownerDocument;
  return [...doc.querySelectorAll<HTMLElement>('[aria-controls]')].find((node) => node.getAttribute('aria-controls')?.split(/\s+/).includes(el.id)) ?? null;
}

/**
 * Binds a panel element that opens and closes. Writes `data-state` (`open`, `closing`, `closed`) ahead of the
 * owner's render, so keyframes keyed on it run at once; `data-starting-style` and `data-ending-style` for CSS enter
 * and exit, whose end it waits for before `exited`; the size variables for a height animation, from the size it has
 * now when an animation is interrupted; `hidden="until-found"` through `bindFindable`. Closing it during its
 * entrance plays the exit and still calls `exited`; reopening it during the exit cancels the exit, so it never
 * unmounts. Call it from the panel part's `bind`. Returns the cleanup.
 */
export function bindPanel(el: HTMLElement, options: PanelOptions): () => void {
  const writeSize = (height: string, width = height) => (options.size ?? defaultSize)(el, height, width);
  let phase: PresencePhase = options.open() ? 'open' : 'closed';
  let open = phase === 'open';
  let first = true;
  let revealedAt = -Infinity;
  let stop: (() => void) | undefined;
  let frame: number | ReturnType<typeof setTimeout> | undefined;

  const setPhase = (next: PresencePhase) => {
    phase = next;
    el.setAttribute('data-state', next);
  };
  const halt = () => {
    stop?.();
    stop = undefined;
    if (frame !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame as number);
      clearTimeout(frame as ReturnType<typeof setTimeout>);
      frame = undefined;
    }
  };
  const finishAll = () => {
    if (typeof el.getAnimations !== 'function') return;
    for (const animation of el.getAnimations()) animation.finish();
  };

  const findable = bindFindable(el, {
    shown: () => phase !== 'closed',
    findable: () => options.findable?.() ?? false,
    reveal: (event) => {
      revealedAt = now();
      options.reveal?.(event);
    },
  });

  function opening() {
    halt();
    const how: PanelOpening =
      options.opening?.() ?? (first ? 'mount' : now() - revealedAt < REVEAL_WINDOW_MS || reducedMotionOf(options.feedback) ? 'instant' : 'animate');
    revealedAt = -Infinity;
    el.removeAttribute('hidden');
    if (!first || how !== 'mount') setPhase('open');
    else phase = 'open';
    if (how !== 'animate') {
      // Nothing animates with the first paint or for a find match. On mount, the frame before that paint finishes the
      // keyframes, so the commit never computes style for them.
      if (how === 'mount') {
        frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(finishAll) : setTimeout(finishAll, 16);
      } else {
        finishAll();
      }
      writeSize('auto');
      if (how === 'instant') options.settled?.(true);
      return;
    }
    // The starting style first, so the measurement reads the closed size and nothing transitions from a size the
    // panel never showed; then the measured size, which the transition runs to.
    stop = animateIn(
      el,
      () => {
        stop = undefined;
        writeSize('auto');
        options.settled?.(true);
      },
      { feedback: options.feedback },
    );
    writeSize(`${el.scrollHeight}px`, `${el.scrollWidth}px`);
  }

  function closed() {
    setPhase('closed');
    writeSize('0px');
    findable.check();
    options.exited?.();
    options.settled?.(false);
  }

  function closing() {
    halt();
    // Focus inside a closing panel would fall to the page: its trigger is the nearest place.
    const doc = el.ownerDocument;
    if (el.contains(doc.activeElement)) (options.trigger?.() ?? triggerOf(el))?.focus({ preventScroll: true });
    if (!(options.exit?.() ?? true) || reducedMotionOf(options.feedback)) {
      closed();
      return;
    }
    setPhase('closing');
    // From the size it has now, so an interrupted opening goes back from where it is; the forced layout commits it.
    const style = doc.defaultView?.getComputedStyle(el);
    writeSize(style?.height || `${el.scrollHeight}px`, style?.width || `${el.scrollWidth}px`);
    void el.offsetHeight;
    stop = animateOut(
      el,
      () => {
        stop = undefined;
        closed();
      },
      { feedback: options.feedback },
    );
  }

  if (open) opening();
  else writeSize('0px');
  first = false;

  const unsubscribe = options.subscribe(() => {
    findable.check();
    const next = options.open();
    if (next === open) return;
    open = next;
    if (open) opening();
    else closing();
  });

  return () => {
    unsubscribe();
    halt();
    findable();
  };
}

// ── ACC presets ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * ACC's fold (`useReveal`, `DisclosureChevron`): the body's height runs between 0 and its own height while its
 * content only fades, 250ms open and 200ms close on the glide curve; `quick` (a fold toggled many times a day, the
 * Logs row) is the same on the standard curve. Reduced motion in the kit: a 120ms fade. The chevron turns 180° in 150ms
 * on the glide curve.
 */
export const ACC_FOLD = {
  default: { openMs: 250, closeMs: 200, ease: ACC_EASE.glide },
  quick: { openMs: 250, closeMs: 200, ease: ACC_EASE.standard },
  reduced: { fadeMs: 120 },
  chevron: { ms: 150, turnDeg: 180, ease: ACC_EASE.glide },
} as const;
