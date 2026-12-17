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

import { SDK_STICK_TO_BOTTOM_MESSAGES } from '../../../copy/sdkLists.ts';
import { announce } from '../kernel/announce.ts';
import { now } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { messagesOf } from '../kernel/messages.ts';

/** Where a log stands: following its end, at its end (within the threshold), and whether content arrived unseen below. */
export interface StickToBottomState {
  following: boolean;
  atEnd: boolean;
  unseen: boolean;
}

export type StickToBottomMessages = typeof SDK_STICK_TO_BOTTOM_MESSAGES;

export interface StickToBottomOptions {
  /** Px from the end that still count as at the end (and re-arm following). Defaults to 80, ACC's thread. */
  threshold?: number;
  /** Whether it follows before the reader does anything. Defaults to true. */
  initial?: boolean;
  /** Which reader input stops following: an upward wheel, swipe or key (`upward`), or any input (`any`, a terminal). */
  release?: 'upward' | 'any';
  /** Whether reaching the end again follows again. Defaults to true; a terminal never resumes. */
  resume?: boolean;
  /** Ms after binding or a content change during which it keeps pinning the end each frame (late layout). Defaults to 0. */
  settle?: number;
  onChange?: (state: StickToBottomState) => void;
  /** `reducedMotion` turns the smooth jump instant. */
  feedback?: Feedback;
  /** Whether arriving unseen content is read out once (`messages.newBelow`). Defaults to false: a `role=log` speaks. */
  announceUnseen?: boolean;
  messages?: Partial<StickToBottomMessages>;
}

export interface StickToBottom {
  get(): StickToBottomState;
  subscribe(listener: (state: StickToBottomState) => void): () => void;
  /** Follows `scroller`'s end, watching its rows' sizes. `rows` defaults to the scroller's innermost single wrapper. */
  bind(scroller: HTMLElement, rows?: HTMLElement): () => void;
  /** Jump to latest: follows again and scrolls to the end, smooth unless motion is reduced. */
  scrollToEnd(init?: { smooth?: boolean }): void;
  /** Follows again and snaps to the end at once (a new user turn). */
  follow(): void;
  /** Stops following, as if the reader scrolled up. */
  release(): void;
  /** Call before content goes in above (older messages): the next growth keeps the view where it is. */
  keepPlace(): void;
  /** Re-reads after content changed outside a resize (a layout effect on new turns). */
  check(): void;
  destroy(): void;
}

/** ACC's chat thread (`features/playground/Thread.tsx`) and Scrollbar jump button: 80 px counts as the end. */
export const STICK_TO_BOTTOM_THREAD = { threshold: 80 } as const satisfies StickToBottomOptions;

/**
 * ACC's terminal output (`HarnessParts.tsx`): opens on its last line, keeps pinning for 800 ms while the block
 * settles, and stops for good on the reader's first wheel, swipe, press or key.
 */
export const STICK_TO_BOTTOM_TERMINAL = { threshold: 0, release: 'any', resume: false, settle: 800 } as const satisfies StickToBottomOptions;

const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

/**
 * Follows a growing log's end and keeps the reader's place when they scroll up. Own scrolls are told apart by
 * position, not a timer, so a reader's scroll up while text streams is never swallowed (ACC's Scrollbar ignored
 * every scroll for 150 ms after each pin). Reaching the end within 1 CSS px always re-arms, fractional heights
 * included. While not following, a row above that grows (an image loads) keeps the first row in view where it was.
 */
export function createStickToBottom(options: StickToBottomOptions = {}): StickToBottom {
  // Read when used, so a hook passing fresh options (a getter object) changes them without a remount.
  const thresholdOf = () => options.threshold ?? STICK_TO_BOTTOM_THREAD.threshold;
  const releaseOf = () => options.release ?? 'upward';
  const resumes = () => options.resume ?? true;
  const settleOf = () => options.settle ?? 0;
  const messages = () => messagesOf(SDK_STICK_TO_BOTTOM_MESSAGES, options.messages);
  let state: StickToBottomState = { following: options.initial ?? true, atEnd: true, unseen: false };
  const listeners = new Set<(state: StickToBottomState) => void>();
  let scroller: HTMLElement | null = null;
  let rowsEl: HTMLElement | null = null;
  let ours: number | null = null;
  let lastTop = 0;
  let lastHeight = 0;
  let fromEnd: number | null = null;
  let pinned: { row: Element; top: number } | null = null;
  let released = false;
  let settleUntil = 0;
  let settleFrame: number | null = null;
  let touchY: number | null = null;
  let unbind: (() => void) | null = null;

  function set(patch: Partial<StickToBottomState>) {
    const next = { ...state, ...patch };
    if (next.atEnd) next.unseen = false;
    if (next.following === state.following && next.atEnd === state.atEnd && next.unseen === state.unseen) return;
    const announceNow = next.unseen && !state.unseen && options.announceUnseen;
    state = next;
    options.onChange?.(state);
    for (const listener of [...listeners]) listener(state);
    if (announceNow) announce(messages().newBelow());
  }

  const distance = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop;
  /** At the very end, within 1 CSS px, whatever the threshold (sub-pixel heights never strand the reader). */
  const atVeryEnd = (el: HTMLElement) => Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1;
  const atEndOf = (el: HTMLElement) => atVeryEnd(el) || distance(el) <= thresholdOf();

  const rowsOf = (el: HTMLElement) => {
    let parent: HTMLElement = el;
    while (parent.children.length === 1 && (parent.children[0] as HTMLElement).children.length) parent = parent.children[0] as HTMLElement;
    return parent;
  };
  const offsetOf = (el: HTMLElement, row: Element) => row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;

  /** Remembers the first row in view (binary search on page order), so growth above can be undone. */
  function pin(el: HTMLElement) {
    pinned = null;
    if (state.following) return;
    const rows = (rowsEl ?? rowsOf(el)).children;
    const box = el.getBoundingClientRect();
    let low = 0;
    let high = rows.length - 1;
    let found: { row: Element; rect: DOMRect } | null = null;
    while (low <= high) {
      const middle = (low + high) >> 1;
      let probe = middle;
      while (probe <= high && !(rows[probe] as Element).getClientRects().length) probe++;
      if (probe > high) {
        high = middle - 1;
        continue;
      }
      const rect = (rows[probe] as Element).getBoundingClientRect();
      if (rect.bottom <= box.top) low = probe + 1;
      else {
        found = { row: rows[probe] as Element, rect };
        high = middle - 1;
      }
    }
    if (found && found.rect.top < box.bottom) pinned = { row: found.row, top: found.rect.top - box.top + el.scrollTop };
  }

  function toEnd(el: HTMLElement, smooth = false) {
    const top = Math.max(0, el.scrollHeight - el.clientHeight);
    ours = top;
    if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
    else el.scrollTop = top;
  }

  function runSettle() {
    if (settleFrame !== null || !settleOf() || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      settleFrame = null;
      const el = scroller;
      if (!el || !state.following) return;
      toEnd(el);
      lastTop = el.scrollTop;
      if (now() < settleUntil) settleFrame = requestAnimationFrame(tick);
    };
    settleFrame = requestAnimationFrame(tick);
  }

  function resized() {
    const el = scroller;
    if (!el) return;
    let unseen = false;
    if (fromEnd !== null && el.scrollHeight !== lastHeight) {
      // Older content went in above: keep the same distance from the end.
      ours = Math.max(0, el.scrollHeight - el.clientHeight - fromEnd);
      el.scrollTop = ours;
      fromEnd = null;
    } else if (state.following) {
      toEnd(el);
      if (settleOf()) {
        settleUntil = now() + settleOf();
        runSettle();
      }
    } else {
      // Browser anchoring is off (and Safari has none): undo growth above the first row in view.
      const moved = pinned && el.contains(pinned.row) ? offsetOf(el, pinned.row) - pinned.top : 0;
      if (Math.abs(moved) >= 1) {
        const clamped = el.scrollTop < lastTop && distance(el) < 1;
        ours = Math.max(0, (clamped ? lastTop : el.scrollTop) + moved);
        el.scrollTop = ours;
      }
      unseen = el.scrollHeight - moved > lastHeight + 0.5;
    }
    lastHeight = el.scrollHeight;
    lastTop = el.scrollTop;
    pin(el);
    set({ atEnd: atEndOf(el), ...(unseen ? { unseen: true } : {}) });
  }

  function scrolled() {
    const el = scroller;
    if (!el) return;
    const top = el.scrollTop;
    const atEnd = atEndOf(el);
    const mine = ours !== null && Math.abs(top - ours) <= 1;
    if (mine) {
      if (atEnd) ours = null;
    } else if (top < lastTop - 1 && !atVeryEnd(el)) {
      // A move up of more than a pixel the reader made (a scrollbar drag, a find in page).
      stop();
    } else if (atEnd && resumes() && !released && top >= lastTop - 1) {
      set({ following: true });
    }
    lastTop = top;
    set({ atEnd });
    pin(el);
  }

  function stop() {
    ours = null;
    if (!resumes()) released = true;
    set({ following: false });
    if (scroller) pin(scroller);
  }

  function intent(event: Event) {
    // A key an input method is composing is typing, never a wish to read back.
    if (event.type === 'keydown' && isComposing(event as KeyboardEvent)) return;
    const el = scroller;
    if (!el || el.scrollHeight <= el.clientHeight) {
      if (releaseOf() === 'any' && el) stop();
      return;
    }
    if (releaseOf() === 'any') return stop();
    if (event.type === 'wheel' && (event as WheelEvent).deltaY < 0) return stop();
    if (event.type === 'keydown') {
      const key = event as KeyboardEvent;
      if (UP_KEYS.has(key.key) || (key.key === ' ' && key.shiftKey)) stop();
      return;
    }
    if (event.type === 'touchstart') {
      touchY = (event as TouchEvent).touches[0]?.clientY ?? null;
      return;
    }
    if (event.type === 'touchmove') {
      const y = (event as TouchEvent).touches[0]?.clientY;
      // A finger moving down scrolls the content up.
      if (y !== undefined && touchY !== null && y > touchY + 1) stop();
      if (y !== undefined) touchY = y;
      return;
    }
    if (event.type === 'pointerdown' && event.target === el) {
      // A press on the scrollbar: what follows is the reader's, never ours.
      ours = null;
    }
  }

  const api: StickToBottom = {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    bind(el, rows) {
      unbind?.();
      scroller = el;
      rowsEl = rows ?? null;
      const previousAnchor = el.style.getPropertyValue('overflow-anchor');
      el.style.setProperty('overflow-anchor', 'none');
      const view = el.ownerDocument.defaultView;
      const sizes = view?.ResizeObserver ? new view.ResizeObserver(() => resized()) : null;
      const watchSizes = () => {
        if (!sizes) return;
        sizes.disconnect();
        sizes.observe(el);
        const host = rowsEl ?? rowsOf(el);
        if (host !== el) sizes.observe(host);
        for (const child of host.children) sizes.observe(child);
      };
      const mutations = view?.MutationObserver
        ? new view.MutationObserver(() => {
            watchSizes();
            resized();
          })
        : null;
      const watchRows = () => {
        mutations?.disconnect();
        for (let parent: Element = el; ; parent = parent.children[0] as Element) {
          mutations?.observe(parent, { childList: true });
          if (parent.children.length !== 1 || parent === rowsEl) break;
        }
      };
      watchSizes();
      watchRows();
      const passive = { passive: true } as const;
      el.addEventListener('scroll', scrolled, passive);
      el.addEventListener('wheel', intent, passive);
      el.addEventListener('touchstart', intent, passive);
      el.addEventListener('touchmove', intent, passive);
      el.addEventListener('keydown', intent);
      el.addEventListener('pointerdown', intent);
      lastHeight = el.scrollHeight;
      if (state.following) {
        toEnd(el);
        if (settleOf()) {
          settleUntil = now() + settleOf();
          runSettle();
        }
      }
      lastTop = el.scrollTop;
      set({ atEnd: atEndOf(el) });
      const cleanup = () => {
        sizes?.disconnect();
        mutations?.disconnect();
        el.removeEventListener('scroll', scrolled);
        el.removeEventListener('wheel', intent);
        el.removeEventListener('touchstart', intent);
        el.removeEventListener('touchmove', intent);
        el.removeEventListener('keydown', intent);
        el.removeEventListener('pointerdown', intent);
        if (previousAnchor) el.style.setProperty('overflow-anchor', previousAnchor);
        else el.style.removeProperty('overflow-anchor');
        if (settleFrame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(settleFrame);
        settleFrame = null;
        if (scroller === el) {
          scroller = null;
          pinned = null;
        }
        if (unbind === cleanup) unbind = null;
      };
      unbind = cleanup;
      return cleanup;
    },
    scrollToEnd(init = {}) {
      released = false;
      set({ following: true });
      if (scroller) toEnd(scroller, (init.smooth ?? true) && !reducedMotionOf(options.feedback));
    },
    follow() {
      released = false;
      set({ following: true });
      if (scroller) {
        toEnd(scroller);
        lastTop = scroller.scrollTop;
        set({ atEnd: atEndOf(scroller) });
      }
    },
    release: stop,
    keepPlace() {
      if (scroller) fromEnd = distance(scroller);
    },
    check: resized,
    destroy() {
      unbind?.();
      listeners.clear();
    },
  };
  return api;
}

/** A word and its key (`w<offset in the reply>`), as `streamSegments` splits streaming text. */
export interface StreamSegment {
  key: string;
  text: string;
}

const WORD = /\S+\s*|\s+/g;

/**
 * Streaming text as words (`text` starts at `offset` in the reply), each word that starts before `cursor`, keyed by
 * its reply offset so a word that arrived keeps its key and never fades twice. Framework-free twin of ACC's
 * `streamWords` (`ui/shared/useStream.tsx`); render each with `STREAM_WORD_FADE.className`.
 */
export function streamSegments(text: string, offset: number, cursor: number): StreamSegment[] {
  const out: StreamSegment[] = [];
  for (const match of text.matchAll(WORD)) {
    const at = offset + (match.index ?? 0);
    if (at >= cursor) break;
    out.push({ key: `w${at}`, text: match[0] });
  }
  return out;
}

/** ACC's word fade (`index.css` `.acc-word-in`): 200 ms opacity on the glide easing, none under reduced motion. */
export const STREAM_WORD_FADE = { className: 'acc-word-in', durationMs: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' } as const;
