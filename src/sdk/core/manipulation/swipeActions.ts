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

// Actions behind a list's rows, as in a mail app: swiping a row aside shows the buttons under it; a release past half
// of them leaves it open, a flick decides by its direction, and a long swipe runs the first action. The row's offset
// is a live draft written as `--sdk-swipe-x`, so a drag renders nothing. Left and Right open a row's actions from the
// keyboard and move through them; Escape closes them, so nothing needs a pointer (WCAG 2.5.1).

import type { Attrs } from '../kernel/attrs.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing, listen } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import { rubberBand } from '../motion/rubberBand.ts';
import { createVelocityTracker } from '../motion/velocity.ts';
import type { ManipulationContext } from './common.ts';

/** How far a press moves before it is a swipe, and how fast a release (px per ms) is a flick. */
export const SWIPE_SLOP = 8;
export const SWIPE_FLICK = 0.3;

/** The side a row's actions sit on: `start` shows by swiping toward the end (left to right in English). */
export type SwipeSide = 'start' | 'end';
export interface SwipeOpen {
  key: string;
  side: SwipeSide;
}
/** A row a pointer swipes: how far it moved (px, positive to the right) and whether letting go runs the first action. */
export interface SwipeDraft {
  key: string;
  x: number;
  full: boolean;
}

export interface SwipeActionsOptions<S extends object> {
  /** The state key holding the open row (`SwipeOpen`) or null. */
  key: keyof S & string;
  /** The state key holding the `SwipeDraft` while a pointer swipes. Start it at null. */
  draft: keyof S & string;
  /** Runs a side's first action on a long swipe; return whether it did. Without it a long swipe only opens the row. */
  onFullSwipe?: (key: string, side: SwipeSide, details: { event: Event }) => boolean;
  /** The share of the row's width a swipe crosses to run the first action. Defaults to 0.6. */
  fullSwipe?: () => number;
  disabled?: (key: string) => boolean;
  /** Cues `trigger` when a swipe starts and `rest` when it settles. */
  feedback?: Feedback;
}

export interface SwipeActions<S extends object> {
  open(): SwipeOpen | null;
  /** How far a row has moved, in px: the swipe's, or the open side's width. */
  offset(state: S, key: string): number;
  /** Live attributes of the row's moving content: `--sdk-swipe-x`, `data-swipe`, `data-swiping`, `data-full`. */
  contentAttrs(state: S, key: string): Attrs;
  /** A side's actions: `data-side`, and `inert` unless that side is open, so Tab skips hidden buttons. */
  actionsAttrs(state: S, key: string, side: SwipeSide): Attrs;
  bindRow(el: HTMLElement, key: string): () => void;
  bindActions(el: HTMLElement, key: string, side: SwipeSide): () => void;
  show(key: string, side: SwipeSide, options?: { focus?: boolean }): boolean;
  close(options?: { focus?: boolean }): boolean;
  pointerdown(event: PointerEvent, key: string, el: HTMLElement): void;
  keydown(event: KeyboardEvent, key: string): boolean;
}

/** Lets people swipe a list's rows aside to their actions, by pointer and by keyboard. */
export function createSwipeActions<S extends object>(context: ManipulationContext<S>, options: SwipeActionsOptions<S>): SwipeActions<S> {
  const { store } = context;
  const rows = new Map<string, HTMLElement>();
  const actions = new Map<string, HTMLElement>();
  const idOf = (key: string, side: SwipeSide) => `${side}:${key}`;
  const session = createDragSession(context.onDestroy);
  let offOutside: (() => void) | undefined;
  context.onDestroy(() => offOutside?.());

  const openOf = (state: S) => (state[options.key] ?? null) as SwipeOpen | null;
  const draftOf = (state: S) => (state[options.draft] ?? null) as SwipeDraft | null;
  const rtl = (key: string) => isRTL(rows.get(key));
  // Which way a side pushes the row: `start` to the right in left-to-right text.
  const sign = (key: string, side: SwipeSide) => ((side === 'start') !== rtl(key) ? 1 : -1);
  const sideOf = (key: string, x: number): SwipeSide => (x > 0 !== rtl(key) ? 'start' : 'end');
  const width = (key: string, side: SwipeSide) => actions.get(idOf(key, side))?.getBoundingClientRect().width ?? 0;
  const buttons = (key: string, side: SwipeSide) => [...(actions.get(idOf(key, side))?.querySelectorAll<HTMLElement>('button, [href], [tabindex]') ?? [])];

  const setOpen = (next: SwipeOpen | null) => {
    store.set({ [options.key]: next, [options.draft]: null } as Partial<S>);
    offOutside?.();
    offOutside = undefined;
    const doc = next ? rows.get(next.key)?.ownerDocument : undefined;
    if (!next || !doc) return;
    // A press anywhere but the open row closes it (a second finger while one swipes does not).
    offOutside = listen(
      doc,
      'pointerdown',
      (event) => {
        if (event.isPrimary && !rows.get(next.key)?.contains(event.target as Node)) api.close();
      },
      { capture: true },
    );
  };

  const api: SwipeActions<S> = {
    open: () => openOf(store.get()),
    offset(state, key) {
      const swiping = draftOf(state);
      if (swiping?.key === key) return swiping.x;
      const shown = openOf(state);
      return shown?.key === key ? sign(key, shown.side) * width(key, shown.side) : 0;
    },
    contentAttrs(state, key) {
      const swiping = draftOf(state);
      const mine = swiping?.key === key;
      const x = api.offset(state, key);
      return {
        style: { '--sdk-swipe-x': `${x}px` },
        'data-swipe': x ? sideOf(key, x) : undefined,
        'data-swiping': mine ? '' : undefined,
        'data-full': mine && swiping.full ? '' : undefined,
      };
    },
    actionsAttrs(state, key, side) {
      const shown = openOf(state);
      return { 'data-side': side, inert: shown?.key === key && shown.side === side ? undefined : '' };
    },
    bindRow(el, key) {
      rows.set(key, el);
      return () => {
        if (rows.get(key) === el) rows.delete(key);
      };
    },
    bindActions(el, key, side) {
      const id = idOf(key, side);
      actions.set(id, el);
      return () => {
        if (actions.get(id) === el) actions.delete(id);
      };
    },
    show(key, side, { focus = false } = {}) {
      if (!width(key, side) || options.disabled?.(key)) return false;
      setOpen({ key, side });
      if (focus) {
        const el = actions.get(idOf(key, side));
        // The attribute goes once the caller renders; focus can't wait for it.
        if (el) el.inert = false;
        buttons(key, side)[0]?.focus();
      }
      return true;
    },
    close({ focus = false } = {}) {
      const shown = api.open();
      if (!shown) return false;
      if (focus) rows.get(shown.key)?.focus();
      setOpen(null);
      return true;
    },
    pointerdown(event, key, el) {
      if (options.disabled?.(key) || !session.accepts(event)) return;
      const shown = api.open();
      // A press inside the open actions is a click on one.
      if (shown?.key === key && actions.get(idOf(key, shown.side))?.contains(event.target as Node)) return;
      const from = shown?.key === key ? sign(key, shown.side) * width(key, shown.side) : 0;
      if (!from && !width(key, 'start') && !width(key, 'end')) return;
      options.feedback?.prime?.();
      const rowWidth = el.getBoundingClientRect().width || 1;
      const share = options.fullSwipe?.() ?? 0.6;
      const velocity = createVelocityTracker();
      const source = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
      velocity.add(event.timeStamp, event.clientX);
      let last = { x: from, side: sideOf(key, from), full: false };

      const place = (dx: number) => {
        const raw = from + dx;
        const side = sideOf(key, raw);
        const room = width(key, side);
        const canFull = !!options.onFullSwipe && room > 0;
        // Past its actions a row moves on toward a full swipe, or resists without one.
        const limit = canFull ? rowWidth : room;
        const past = Math.abs(raw) - limit;
        const x = past > 0 ? Math.sign(raw) * (limit + rubberBand(past, rowWidth)) : raw;
        last = { x, side, full: canFull && Math.abs(raw) >= rowWidth * share };
        store.set({ [options.draft]: { key, ...last } } as Partial<S>);
      };

      session.start(el, event, {
        threshold: SWIPE_SLOP,
        hold: false,
        onStart: (move) => {
          const dx = move.clientX - event.clientX;
          const dy = move.clientY - event.clientY;
          // A press that moves up or down first is a scroll, not a swipe.
          if (Math.abs(dy) >= Math.abs(dx)) return false;
          cueOf(options.feedback, { phase: 'trigger', target: 'row', source });
        },
        onMove: ({ dx, event: move }) => {
          velocity.add(move.timeStamp, move.clientX);
          place(dx);
        },
        onEnd: (end, { canceled, started, reason }) => {
          if (reason === 'refused') return;
          // A tap on an open row closes it, as a tap on its content would on a phone.
          if (!started) {
            if (!canceled && from) api.close();
            return;
          }
          if (options.disabled?.(key)) return setOpen(null);
          const { x, side, full } = last;
          cueOf(options.feedback, { phase: canceled ? 'cancel' : 'rest', target: 'row', source });
          if (!canceled && full && options.onFullSwipe?.(key, side, { event: end })) return setOpen(null);
          const room = width(key, side);
          // A flick decides by its direction; otherwise past half the actions stays open.
          const speed = canceled ? 0 : velocity.velocity(end.timeStamp);
          const opening = canceled ? !!from : Math.abs(speed) >= SWIPE_FLICK ? Math.sign(speed) === Math.sign(x) : Math.abs(x) >= room / 2;
          if (canceled) return setOpen(shown);
          setOpen(opening && room && x ? { key, side } : null);
        },
      });
    },
    keydown(event, key) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isComposing(event)) return false;
      const current = api.open();
      const shown = current?.key === key ? current : null;
      if (event.key === 'Escape' && shown) {
        event.preventDefault();
        return api.close({ focus: true });
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
      // Left swipes the row left, showing the actions on its right.
      const dx = event.key === 'ArrowRight' ? 1 : -1;
      if (!shown) {
        if (!api.show(key, sideOf(key, dx), { focus: true })) return false;
        event.preventDefault();
        return true;
      }
      event.preventDefault();
      const list = buttons(key, shown.side);
      const index = list.indexOf(event.target as HTMLElement);
      const toward = dx === sign(key, shown.side);
      const next = index === -1 ? 0 : index + (rtl(key) ? -dx : dx);
      // Heading back toward the row's content past the last action closes them.
      if (index === -1 ? toward : next < 0 || next >= list.length) {
        if (toward) api.close({ focus: true });
        return true;
      }
      list[next]?.focus();
      return true;
    },
  };
  return api;
}
