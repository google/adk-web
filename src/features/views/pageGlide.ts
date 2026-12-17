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
 * The page's glide around the add control, kept fluid and smooth: the scroll that gives the open list its room, gives it back on close, and lands an added section.
 *
 * A scroll position changes frame by frame only from the main thread (a native smooth scroll runs on its own clock and
 * curve, and nothing can move in step with it), so the glide is one `requestAnimationFrame` loop that writes `scrollTop`
 * and, in the same frame, whatever must move with it (`onFrame`: an added section held in place by a `translateY`).
 * Two things keep it smooth on a busy page:
 * - It starts only after the commit that changed the page, so the commit's long task is over before the first frame.
 * - Its clock advances by at most `ACC_PAGE_GLIDE.maxStepMs` per frame: a frame the main thread delays moves the glide by
 *   one short step, so a busy page slows the glide down instead of cutting it short with a jump.
 * When it moves together with the stack's room movement (`sectionRoom.ts`, Web Animations on the compositor), it reads
 * that animation's clock instead (`follow`), so the scroll and the room's transforms stand at the same progress in every
 * frame and the page under them moves in one direction.
 *
 * A wheel, a touch or a pointer press on the scroller stops it where it is (`onEnd(false)`): the person took the page.
 */
import { cubicBezier } from 'framer-motion';
import { ACC_PAGE_GLIDE, pageGlideMs } from '../../ui/shared/canvasMotion.ts';

const ease = cubicBezier(...ACC_PAGE_GLIDE.bezier);

export interface PageGlide {
  /** Stops the glide where it is; `onEnd(false)` runs. */
  stop(): void;
  /** Ends the glide at its target at once; `onEnd(true)` runs. */
  finish(): void;
  readonly running: boolean;
}

export interface PageGlideOptions {
  /** Where the scroll ends. */
  to: number;
  /** The glide's length (ms); by default `pageGlideMs` of the distance. Ignored while it follows an animation. */
  ms?: number;
  /** Read this animation's clock (the stack's room movement) instead of its own, while it runs. */
  follow?: Animation | null;
  /** Runs in every frame after the scroll is written, with the eased progress (0 to 1). */
  onFrame?: (progress: number) => void;
  /** Runs once: `true` when it reached its target, `false` when it was stopped. */
  onEnd?: (completed: boolean) => void;
  /** Stop on a wheel, touch or pointer press on the scroller (default true). */
  yieldToUser?: boolean;
}

/** What takes the page from a glide: the person scrolls or presses. */
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown'] as const;

const canAnimate = () => typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';

/** The progress of a followed animation: its local time over its duration, eased; 1 once it ended or went away. */
function followed(a: Animation): number | null {
  if (a.playState === 'finished' || a.playState === 'idle') return 1;
  const timing = a.effect?.getComputedTiming();
  const duration = Number(timing?.duration);
  const local = timing?.localTime;
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  if (local === null || local === undefined) return 0;
  return ease(Math.min(1, Math.max(0, Number(local) / duration)));
}

/** Glides `scroller` to `to` (see the file comment). With nothing to move it ends at once. */
export function glideScroll(scroller: HTMLElement, options: PageGlideOptions): PageGlide {
  const from = scroller.scrollTop;
  const { to, onFrame, onEnd, follow = null, yieldToUser = true } = options;
  const distance = to - from;
  const ms = options.ms ?? pageGlideMs(distance);
  let running = true;
  let frame = 0;
  let elapsed = 0;
  let last: number | null = null;
  let progress = 0;

  const write = (p: number) => {
    progress = p;
    if (Math.abs(distance) >= 0.5) scroller.scrollTop = from + distance * p;
    onFrame?.(p);
  };
  const end = (completed: boolean) => {
    if (!running) return;
    running = false;
    if (frame) cancelAnimationFrame(frame);
    for (const type of USER_EVENTS) scroller.removeEventListener(type, onUser);
    onEnd?.(completed);
  };
  const onUser = () => end(false);

  const handle: PageGlide = {
    stop: () => end(false),
    finish: () => {
      if (!running) return;
      write(1);
      end(true);
    },
    get running() {
      return running;
    },
  };

  if (!canAnimate() || ms <= 0) {
    handle.finish();
    return handle;
  }
  if (yieldToUser) for (const type of USER_EVENTS) scroller.addEventListener(type, onUser, { passive: true });

  const tick = (now: number) => {
    frame = 0;
    if (!running) return;
    if (!scroller.isConnected) {
      end(false);
      return;
    }
    let p: number;
    const led = follow ? followed(follow) : null;
    if (led !== null) {
      p = led;
    } else {
      if (last !== null) elapsed += Math.min(now - last, ACC_PAGE_GLIDE.maxStepMs);
      last = now;
      p = ease(Math.min(1, elapsed / ms));
    }
    write(Math.max(progress, p));
    if (progress >= 1) {
      end(true);
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return handle;
}

/** The room animation the stack plays now under `root`, if any (`sectionRoom.ts`, id `acc-section-room`). */
export function roomAnimationIn(root: Element | null, id: string): Animation | null {
  if (!root || typeof root.getAnimations !== 'function') return null;
  return root.getAnimations({ subtree: true }).find((a) => a.id === id && a.playState !== 'finished' && a.playState !== 'idle') ?? null;
}

/**
 * An element's top in the viewport as its layout places it, without the `translateY` of a movement in flight on it or
 * on an ancestor up to `root` (the room's FLIP, a glide's hold). Read it, not the shown box, to place a scroll target.
 */
export function layoutTop(el: Element, root: Element | null): number {
  let top = el.getBoundingClientRect().top;
  for (let n: Element | null = el; n && n !== root; n = n.parentElement) {
    const t = getComputedStyle(n).transform;
    if (!t || t === 'none') continue;
    const m = /^matrix(3d)?\((.*)\)$/.exec(t);
    if (!m) continue;
    const v = m[2].split(',').map(Number);
    top -= m[1] ? v[13] : v[5];
  }
  return top;
}

/**
 * The largest `scrollTop` the page allows without `held` px of room at its end, from the layout: the scroller's content
 * box (its first child) as laid out, so a movement's copies and transforms in flight (which widen the scrollable
 * overflow for a moment) do not count.
 */
export function scrollEnd(scroller: HTMLElement, held = 0): number {
  const page = scroller.firstElementChild as HTMLElement | null;
  if (!page) return Math.max(0, scroller.scrollHeight - held - scroller.clientHeight);
  const top = layoutTop(page, scroller) - scroller.getBoundingClientRect().top - scroller.clientTop + scroller.scrollTop;
  const pad = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
  return Math.max(0, top + page.offsetHeight + pad - held - scroller.clientHeight);
}

/** The holds on each scroller's anchoring: how many, and whether the first found it on (so the last turns it on again). */
const anchorHolds = new WeakMap<HTMLElement, { count: number; owned: boolean }>();

/**
 * Scroll anchoring off on `scroller` while the add control changes the page under the scroll (the browser would move
 * the scroll by itself: after a close at the page's end, it put back the scroll the close had taken when the next open
 * grew the page again). Returns its release; the last release turns it on again, once the stack's room movement (which
 * leaves anchoring to a holder it finds) has ended.
 */
export function holdScrollAnchor(scroller: HTMLElement | null, roomId: string): () => void {
  if (!scroller) return () => undefined;
  const hold = anchorHolds.get(scroller) ?? { count: 0, owned: false };
  if (hold.count === 0) {
    hold.owned = scroller.style.overflowAnchor !== 'none';
    scroller.style.overflowAnchor = 'none';
  }
  hold.count += 1;
  anchorHolds.set(scroller, hold);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hold.count -= 1;
    if (hold.count > 0 || !hold.owned) return;
    const clear = () => {
      if (hold.count === 0 && !roomAnimationIn(scroller, roomId)) scroller.style.removeProperty('overflow-anchor');
    };
    const room = roomAnimationIn(scroller, roomId);
    if (room) void room.finished.then(clear, clear);
    else clear();
  };
}
