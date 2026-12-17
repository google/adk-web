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
 * One hover surface at a time, for every hover card, hover menu and map tooltip in the prototype (instant
 * show, instant hide on scroll, fluid motion between elements). The model is the Design Layer
 * tooltip's (`design-layer/src/core/tooltip.ts`), which the UI kit `Tooltip` already ports (`tooltipWarmth.ts`):
 *
 *   OPEN     the pointer arrives and the surface is there in its final state: no rest, no fade-in.
 *   HAND-OFF opening one takes down the one before in the same frame, so two never show; while one shows, or within
 *            320ms of one leaving, the next one GLIDES from where the last one was displayed (120ms, translate only,
 *            the size jumps so nothing rewraps), if the two are neighbours. A sweep across a row reads as one card
 *            following the pointer.
 *   GRACE    leaving waits 100ms, so crossing the gap onto the card (WCAG 1.4.13) or to the next cell is not leaving.
 *   CLOSE    a 100ms fade to 99%, so it doesn't vanish in the frame the pointer left.
 *
 * Timing: every animation fast (ease-out, under 300ms, custom
 * curves, fast loops). The fade went 150 → 100ms and the glide 150 → 120ms; the 100ms grace stays (WCAG 1.4.13).
 *   GONE     a scroll or a resize takes it down at once, with no fade, and the slot goes cold; Escape, a press or a pick
 *            too. After a scroll nothing opens until the pointer really moves (`tooltip/hoverQuiet.ts`).
 *
 * Hosts keep their own open state and triggers (`useHover`, `useHoverMenu` in `hoverCard.tsx`). The page's one hover slot
 * is the SDK's (`sdk/core/popups/hover.ts`: `claimHover`, `releaseHover`, `forgetHover`): kit hover cards, the kit
 * `Tooltip` and every SDK popup on `hoverCardPreset` or `tooltipPreset` take it, so two never show at once and a scroll or
 * a resize ends whichever holds it. This module adds what the kit's frames need on top: which element is on screen, how
 * it leaves (fade, hand-off, gone) and the glide origin the slot hands back. Framework-free, so the rules can be tested
 * without a browser.
 */
import { claimHover, forgetHover, releaseHover, resetHoverForTests, type HoverSlotReason } from '../../../sdk/core/popups/hover.ts';
import { dismissTooltip, tooltipHoldsHoverSlot } from '../../tooltip/tooltipWarmth.ts';

/** Enough of a `DOMRect` to travel from, in viewport px. */
interface AccHoverRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The edges a surface keeps on its anchor, so the glide moves those: a card hung under a cell by its left edge glides by
 * its left edge, one ending on a figure's right edge by its right edge, one flipped above by its bottom edge.
 */
export interface HoverEdge {
  x: 'start' | 'end' | 'center';
  y: 'top' | 'bottom' | 'center';
}

/** Leaving waits this long: the pointer crosses onto the card, or on to the next cell. */
export const ACC_HOVER_GRACE_MS = 100;
/** The fade when the pointer has left (only then: everything else is gone at once). 100ms. */
export const ACC_HOVER_EXIT_MS = 100;
/** The glide from the last surface's place to the next one's. 120ms. */
const ACC_HOVER_TRAVEL_MS = 120;
/** The Design Layer's `easeReveal`, for the glide and the fade. */
export const ACC_HOVER_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/**
 * "Neighbours", for the glide: the gap between the two rects, edge to edge, within this many of the smaller height (the
 * Design Layer's rule, made for 30px toolbar tips) or within `NEAR_PX`, whichever is more. Hover cards are wide and far
 * apart: a status card's and the next one's sit 130px apart, two map headers' 290px, and both are one row the pointer
 * sweeps along the 1152px content column. Across sections (a status card, then a table row far below) it opens in place.
 */
const NEAR = 2;
const NEAR_PX = 320;
/** A glide origin is for the surface opening now: older than this, it belongs to nothing. */
const TRAVEL_FRESH_MS = 250;
/** A surface handing off waits at most this long for its successor to appear, then goes. */
export const ACC_HOVER_HANDOFF_MS = 120;
const TRAVEL_ID = 'acc-hover-travel';

/** What a surface does as it leaves: fades (the pointer left), waits for its successor, or is already gone. */
type AccHoverExit = 'fade' | 'handoff' | 'instant' | 'gone';

/** The kit host that holds the SDK slot now, if any (the SDK slot itself is the truth; this is for `hoverExitOf`). */
let holder: symbol | null = null;
/** True while `claimAccHover` is handing off to another kit hover card/menu; false when a tooltip or SDK popup claims the slot. */
let claimingKit = false;
/** The surface element on screen (a card's float or a hover menu), the one a successor replaces. */
let live: HTMLElement | null = null;
let travel: { rect: AccHoverRect; at: number } | null = null;
const goneCallbacks = new WeakMap<HTMLElement, () => void>();
/** The element each placed surface hangs from (a cell, a card, a menu's region). */
const anchors = new WeakMap<HTMLElement, Element>();

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Reduced motion, asked of the platform each time (it can change while the page is open). */
export function hoverReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const rectOf = (el: HTMLElement): AccHoverRect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/** Take a surface off the screen now: hidden in this frame, whatever its exit was doing. */
export function hideAccHover(el: HTMLElement): void {
  if (el.dataset.accHoverGone !== undefined) return;
  el.dataset.accHoverGone = '';
  el.style.visibility = 'hidden';
  el.style.pointerEvents = 'none';
  const done = goneCallbacks.get(el);
  goneCallbacks.delete(el);
  done?.();
}

/** The surface on screen, for the SDK slot's glide origin: none once it is gone or off the page. */
const liveSurface = (): HTMLElement | null => (live && live.isConnected && live.dataset.accHoverGone === undefined ? live : null);

/** The surface on screen when `token`'s host holds the slot: the element its Escape layer binds to. */
export function accHoverSurfaceOf(token: symbol): HTMLElement | null {
  return holder === token ? liveSurface() : null;
}

/** What the surface on screen hangs from. */
const liveAnchor = (): Element | null => {
  const surface = liveSurface();
  return surface ? (anchors.get(surface) ?? null) : null;
};

/**
 * A pointer's arrival that opened a surface: the element it arrived on, and how to show the surface again there. A scroll
 * that takes the surface down under a resting pointer keeps it, so the next real move inside `anchor` brings it back.
 */
export interface AccHoverArrival {
  anchor: Element;
  reopen: () => void;
}

/**
 * Take the page's one hover slot for `token`: the host about to show its surface. The SDK slot measures the one on
 * screen (the glide's origin, while the slot is warm) and tells its holder to let go: a kit surface handing off stays
 * until this one is placed, then goes, so no frame shows both and none shows neither; a scroll or a resize takes it down
 * at once. An open UI kit tooltip goes at once.
 */
export function claimAccHover(token: symbol, dismiss: () => void, arrival?: AccHoverArrival): void {
  // The same host showing another target (the map's next square): it glides from where its own surface shows now.
  const own = holder === token ? liveSurface() : null;
  // A tip held the slot: it never warms it, so its origin would be an old card's place.
  const afterTip = tooltipHoldsHoverSlot();
  let origin: AccHoverRect | null;
  claimingKit = true;
  try {
    origin = claimHover(token, {
      dismiss: (why: HoverSlotReason) => {
        if (holder === token) holder = null;
        // A scroll, a tooltip, or an SDK popup opening (no kit surface follows to hand off to): gone at once.
        if (why === 'scroll' || !claimingKit) {
          if (live) hideAccHover(live);
          travel = null;
        } else if (live) live.dataset.accHoverExit = 'handoff';
        dismiss();
      },
      el: liveSurface,
      // A scroll keeps the arrival so the next real pointer move inside it reopens the surface (S3-04).
      anchor: () => arrival?.anchor ?? liveAnchor(),
      reopen: arrival?.reopen,
    });
  } finally {
    claimingKit = false;
  }
  holder = token;
  const from = own ? rectOf(own) : afterTip ? null : origin;
  travel = from ? { rect: from, at: now() } : null;
  dismissTooltip();
}

/** The pointer left (the grace is over): the surface fades, and the slot stays warm for the next one. */
export function releaseAccHover(token: symbol): void {
  if (holder !== token) return;
  holder = null;
  const leaving = live;
  releaseHover(token, () => {
    if (leaving) hideAccHover(leaving);
  });
  if (live) live.dataset.accHoverExit = 'fade';
}

/** An answer, not a departure (Escape, a press, a pick, focus moving on): gone at once; the slot stays warm. */
export function dropAccHover(token: symbol): void {
  if (holder !== token) return;
  holder = null;
  releaseHover(token);
  if (live) hideAccHover(live);
}

/** The host unmounted: forget it, without touching what shows (its surface leaves with it). */
export function forgetAccHover(token: symbol): void {
  if (holder === token) holder = null;
  forgetHover(token);
}

/**
 * `el` is on screen, placed: it is the surface now, and the one before it goes in this frame. Called again when the same
 * element comes back before its exit finished, so it is taken out of its exit.
 */
export function placeAccHover(el: HTMLElement, anchor?: Element | null): void {
  if (live && live !== el) hideAccHover(live);
  live = el;
  if (anchor) anchors.set(el, anchor);
  // A tip inside it (the owner card's Chat button) is its own and leaves it in place (`tooltipWarmth.ts`).
  el.dataset.accHoverSurface = '';
  goneCallbacks.delete(el);
  delete el.dataset.accHoverGone;
  delete el.dataset.accHoverExit;
  el.style.visibility = '';
  el.style.pointerEvents = '';
}

/** `el` left the page. */
export function unplaceAccHover(el: HTMLElement): void {
  if (live === el) live = null;
  goneCallbacks.delete(el);
}

/** How `el` leaves: as the slot marked it, or `gone` when a successor already took its place. */
export function hoverExitOf(el: HTMLElement): AccHoverExit {
  if (el.dataset.accHoverGone !== undefined || live !== el) return 'gone';
  const mark = el.dataset.accHoverExit;
  return mark === 'fade' || mark === 'handoff' ? mark : 'instant';
}

/** Run `done` when `el` is taken off the screen (a successor placed, a scroll); at once if it already is. */
export function whenAccHoverGone(el: HTMLElement, done: () => void): void {
  if (el.dataset.accHoverGone !== undefined) done();
  else goneCallbacks.set(el, done);
}

/** The glide's origin for the surface placing now, once: where the last one showed, while the slot was warm. */
export function takeAccHoverTravel(): AccHoverRect | null {
  const t = travel;
  travel = null;
  return t && now() - t.at < TRAVEL_FRESH_MS ? t.rect : null;
}

/**
 * The offset a surface landing at `to` starts from, after one displayed at `from`: the edges it keeps on its anchor line
 * up with the last one's. Null when the two aren't neighbours (an unrelated surface opens in place) or already coincide.
 */
export function hoverOffset(from: AccHoverRect | null, to: AccHoverRect, edge: HoverEdge): { dx: number; dy: number } | null {
  if (!from) return null;
  const gapX = Math.max(0, from.left - (to.left + to.width), to.left - (from.left + from.width));
  const gapY = Math.max(0, from.top - (to.top + to.height), to.top - (from.top + from.height));
  if (Math.hypot(gapX, gapY) > Math.max(Math.min(from.height, to.height) * NEAR, NEAR_PX)) return null;
  const x = (r: AccHoverRect) => (edge.x === 'start' ? r.left : edge.x === 'end' ? r.left + r.width : r.left + r.width / 2);
  const y = (r: AccHoverRect) => (edge.y === 'top' ? r.top : edge.y === 'bottom' ? r.top + r.height : r.top + r.height / 2);
  const dx = x(from) - x(to);
  const dy = y(from) - y(to);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  return { dx, dy };
}

/**
 * Glide `el` from `from` to where it is placed now: the Web Animations API on the `translate` property, so the
 * compositor runs it, it never fights a `transform` the element owns (a menu's scale), and a new glide started mid-way
 * picks up from the displayed spot (its origin was measured with the old glide on). No glide under reduced motion.
 */
export function travelAccHover(el: HTMLElement, from: AccHoverRect | null, edge: HoverEdge): void {
  if (!from || hoverReducedMotion() || typeof el.animate !== 'function') return;
  el.getAnimations?.().forEach((a) => {
    if (a.id === TRAVEL_ID) a.cancel();
  });
  const offset = hoverOffset(from, rectOf(el), edge);
  if (!offset) return;
  const glide = el.animate([{ translate: `${offset.dx}px ${offset.dy}px` }, { translate: '0px 0px' }], {
    duration: ACC_HOVER_TRAVEL_MS,
    easing: ACC_HOVER_EASE,
  });
  glide.id = TRAVEL_ID;
}

/** For tests: forget everything this module holds. */
export function resetAccHoverForTests(): void {
  holder = null;
  live = null;
  travel = null;
  resetHoverForTests();
}
