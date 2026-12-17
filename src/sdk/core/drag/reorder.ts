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

// Reordering a list or a grid, ACC's signature gesture. An item dragged by its grip, or moved with keys, moves
// through a draft order in state that renders as it goes; only the drop commits through `set`. No WAI-ARIA pattern
// covers it, so the keys follow what sortable lists use: on a grip, arrows, Home and End move the item at once
// (ACC); on an item in a roving list, Space picks it up, arrows move it, Space drops it and Escape puts it back.

import { SDK_REORDER_MESSAGES, type SdkReorderSay } from '../../../copy/sdkDrag.ts';
import type { Politeness } from '../kernel/announce.ts';
import { isRTL } from '../kernel/env.ts';
import { hasModifier, isComposing } from '../kernel/events.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import type { Store } from '../kernel/store.ts';
import { ACC_AUTO_SCROLL_LIST, ACC_AUTO_SCROLL_SECTIONS, createAutoScroll, type AutoScroll, type AutoScrollOptions } from './autoScroll.ts';
import { ACC_DRAG_SLOP, createDragSession, type DragSample } from './bindDrag.ts';
import {
  ACC_GLIDE,
  ACC_LAND,
  ACC_LIFT,
  bindDragPreview,
  flipFrom,
  layoutRectOf,
  measureRects,
  radiiOf,
  stopGlide,
  type DragPreview,
  type DragPreviewOptions,
  type EasedGlide,
  type SpringGlide,
} from './dragPreview.ts';
import { createAnnouncer, createDraftMove, followFocus, itemLabel, MOVE_ANNOUNCE_MS, type DraftBase, type DropReason } from './settleDraft.ts';
import { pushTrail, releaseSpeed, type TrailPoint } from '../motion/dropSpring.ts';

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ── Pure helpers (tested without layout) ────────────────────────────────────────────────────────────

/** The order with `key`, or every key of a block, moved to `index` among the rest, in list order. Same array when already there. */
export function movedTo(order: readonly string[], key: string | readonly string[], index: number): string[] {
  const keys = typeof key === 'string' ? [key] : order.filter((item) => key.includes(item));
  const rest = order.filter((item) => !keys.includes(item));
  const to = Math.max(0, Math.min(rest.length, index));
  if (keys.every((item, i) => order[to + i] === item)) return order as string[];
  rest.splice(to, 0, ...keys);
  return rest;
}

/** The order with `keys` gathered into one block where `key` sits. */
export function gathered(order: readonly string[], key: string, keys: readonly string[]): string[] {
  if (keys.length < 2) return [...order];
  const before = order.slice(0, order.indexOf(key)).filter((item) => !keys.includes(item)).length;
  return movedTo(order, keys, before);
}

/** The index among the other items a probe lands on: after every middle it has passed. */
export function dropIndex(middles: readonly number[], at: number, reversed = false): number {
  let index = 0;
  for (const middle of middles) if (reversed ? middle > at : middle < at) index++;
  return index;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The index in a grid that wraps in rows: after every item on a row above the probe, and each passed on its row. */
export function gridDropIndex(rects: readonly Rect[], point: { x: number; y: number }, reversed = false): number {
  let index = 0;
  for (const rect of rects) {
    const middle = (rect.left + rect.right) / 2;
    const passed = reversed ? point.x < middle : point.x > middle;
    if (point.y > rect.bottom || (point.y >= rect.top && passed)) index++;
  }
  return index;
}

/** The slot whose centre is nearest a point (ACC's key metrics and connected columns). */
export function nearestIndex(rects: readonly Rect[], point: { x: number; y: number }): number {
  let best = 0;
  let bestDistance = Infinity;
  rects.forEach((rect, i) => {
    const distance = ((rect.left + rect.right) / 2 - point.x) ** 2 + ((rect.top + rect.bottom) / 2 - point.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  });
  return best;
}

/** The slot whose middle is nearest a point along one axis (ACC's lists: the row nearest the pointer's y). */
export function nearestOnAxis(rects: readonly Rect[], point: { x: number; y: number }, axis: 'x' | 'y'): number {
  let best = 0;
  let bestDistance = Infinity;
  rects.forEach((rect, i) => {
    const distance = Math.abs(axis === 'y' ? (rect.top + rect.bottom) / 2 - point.y : (rect.left + rect.right) / 2 - point.x);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  });
  return best;
}

/** The nearest scrolling ancestor of an element (overflow auto or scroll on the block axis), or null for the page. */
export function scrollerOf(el: Element | null | undefined): Element | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = node.ownerDocument.defaultView?.getComputedStyle(node).overflowY ?? '';
    if (/auto|scroll|overlay/.test(overflow) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/** How many items the first row of a wrapping grid holds, from their tops. */
export function columnsOf(tops: readonly number[]): number {
  let count = 0;
  while (count < tops.length && Math.abs(tops[count] - tops[0]) < 1) count++;
  return Math.max(1, count);
}

// ── Types ────────────────────────────────────────────────────────────────────────────────────────────

/** How the items run: a column, a row, or a grid that wraps (Up and Down move a row). */
export type ReorderOrientation = 'vertical' | 'horizontal' | 'grid';

/**
 * Where a dragged item lands: past middles (lists), the nearest slot (ACC's grids), the slot nearest along the
 * orientation's axis (`nearest-axis`, ACC's lists: the row nearest the pointer's y), row by row, or your own rule.
 */
export type ReorderHit = 'midpoint' | 'nearest' | 'nearest-axis' | 'rows' | ((context: ReorderHitContext) => number);

export interface ReorderHitContext {
  /** The probe in viewport px: the dragged item's centre, or the pointer. */
  point: { x: number; y: number };
  /** Every slot as it was at pickup, in the order then, moving items included. */
  slots: readonly { key: string; rect: Rect }[];
  /** The keys that move. */
  keys: readonly string[];
  rtl: boolean;
}

/** The item being moved and the order shown now, kept in state under `ReorderOptions.draft`. */
export interface ReorderDraft extends DraftBase {
  /** Every key moving together, in list order. */
  keys: string[];
  /** Every key in the order the list shows now. */
  order: string[];
  /** The order at pickup. */
  from: string[];
}

/** `stay` is a drop where the item started (it did not move); `cancel` is Escape, a refused drop or an owner that kept its order. */
export type ReorderMessageType = 'grab' | 'move' | 'drop' | 'cancel' | 'stay' | 'moved';

/** What an announcement knows. */
export interface ReorderMessage extends SdkReorderSay {
  type: ReorderMessageType;
  key: string;
}

export type ReorderMessages = Record<ReorderMessageType, (say: ReorderMessage) => string>;

/** Marks every reorderable item with its key, so `checkPattern('reorder')`, a census and an agent bridge find it. */
export const REORDER_ITEM_ATTR = 'data-sdk-reorder-item';
/** Marks the element that drags and key-moves an item (its grip, or the item itself), with the item's key. */
export const REORDER_HANDLE_ATTR = 'data-sdk-reorder-handle';

/** The default announcement for a message, from the copy lane file. */
export const reorderMessage = (message: ReorderMessage): string => SDK_REORDER_MESSAGES[message.type](message);

/** What `set` hears besides the new order. */
export interface ReorderSetDetails {
  reason: DropReason;
  event?: Event;
  source: InputSource;
  /** The item picked up. */
  key: string;
  /** Its index before and after. */
  from: number;
  to: number;
}

/** Keys: on a grip, arrows move at once (`direct`); on a roving item, Space picks up first (`grab`); or `both`. */
export type ReorderKeyboard = 'direct' | 'grab' | 'both';

/** A moment of a drag, for hosts that do more around it (Home collapses its sections on lift). */
export interface ReorderDragEvent {
  phase: 'lift' | 'drop' | 'cancel' | 'settled';
  key: string;
  order: readonly string[];
}

export interface ReorderOptions<S extends object, P = unknown> {
  /** The state key that holds the order, a `string[]`. */
  key: keyof S & string;
  /** The state key that holds the `ReorderDraft` while an item moves. Start it at `null`. */
  draft: keyof S & string;
  /**
   * Asks for a new order; returns whether it went through. Pass the primitive's change so `onValueChange`,
   * `cancel()` and controlled values work. Defaults to writing the order into the store.
   */
  set?: (order: string[], details: ReorderSetDetails) => boolean;
  orientation?: () => ReorderOrientation;
  /** Columns of a grid, for Up and Down. Defaults to measuring the first row. */
  columns?: () => number;
  /** Arrows across the axis move too (ACC's columns and key metrics: Up is one place earlier). Defaults to false. */
  crossKeys?: boolean;
  /** Where a drag lands. Defaults to `nearest` in a grid, else `midpoint`. */
  hit?: ReorderHit;
  /**
   * The point that finds the slot: the dragged item's centre or the pointer. Defaults to `center`. ACC's key metrics,
   * columns and lists use `pointer` (their presets set it); Home's sections use the header's centre.
   */
  probe?: 'center' | 'pointer';
  /** Pointers that may drag. ACC's key metrics and columns refuse touch ("Touch keeps the order"). Defaults to all. */
  pointerTypes?: readonly ('mouse' | 'pen' | 'touch')[];
  /** `start` measures every slot at pickup; `live` measures the rendered items each frame (a virtual list). */
  measure?: 'start' | 'live';
  /** The element that stands for an item when measuring (a column's header). Defaults to the item. */
  measureEl?: (key: string, el: HTMLElement) => Element;
  /** Keys that move with the one picked up, like the selection. */
  group?: (key: string) => readonly string[];
  /** Whether an item can't be picked up. It still moves aside for others. */
  disabled?: (item: { key: string; props: P }) => boolean;
  /** The name screen readers hear. Defaults to the item's text. */
  label?: (key: string) => string | undefined;
  messages?: Partial<ReorderMessages>;
  /** Defaults to `polite`, as ACC's live regions are. */
  politeness?: Politeness;
  /** How long move announcements wait for a newer move. Defaults to `MOVE_ANNOUNCE_MS`. */
  announceDelay?: number;
  keyboard?: ReorderKeyboard;
  /** Pointer travel before a press lifts. Defaults to ACC's 6px. */
  slop?: number;
  /** Touch hold before a lift, in ms (see `bindDrag`). Defaults to `bindDrag`'s rule. */
  hold?: number | false;
  /**
   * A ghost follows the pointer while the item holds its slot. Defaults to ACC's lifted copy. `false` translates the
   * item itself. `of` picks the element to copy (a column's header), or with `adopt` the owner's own ghost, read after
   * `onDrag('lift')` (render it there, synchronously). `origin` is where an adopted ghost starts; `target` where it
   * lands (default: the item's measured element); `cornersOf` finds a frame for the corner morph (default: none).
   */
  preview?:
    | boolean
    | (Omit<DragPreviewOptions, 'origin' | 'corners'> & {
        of?: (key: string, el: HTMLElement) => HTMLElement | null | undefined;
        origin?: (key: string, el: HTMLElement) => DOMRect;
        target?: (key: string, el: HTMLElement) => Element | DOMRect | null | undefined;
        cornersOf?: { item: (el: HTMLElement) => Element | null | undefined; ghost: (ghost: HTMLElement) => Element | null | undefined };
        /**
         * When the ghost lands: `release` (default) glides from the release's own task and morphs the corners along
         * with the glide; `next-frame` (ACC's Key metrics) morphs the corners from the render that shows the drop and
         * starts the glide on the frame after the release, to where the item is drawn then.
         */
        landing?: 'release' | 'next-frame';
        /**
         * The owner lands the item itself (ACC's card lift, `landCard`): a frame after the release or the cancel, it hears
         * where the ghost shows and the release's speed, and the ghost goes. Nothing glides the ghost. Defaults to none.
         */
        release?: (key: string, release: ReorderRelease) => void;
      });
  /** Scrolling near a scroller's edge while dragging. Defaults to on, with `createAutoScroll`'s defaults. */
  autoScroll?: AutoScrollOptions | false;
  /** Neighbors glide to their new slots. Defaults to ACC's 320ms spring. */
  glide?: SpringGlide | EasedGlide | false;
  /**
   * The glide's extras (ACC's key metrics and columns): gliders stack farthest over the rest with a tie rule; moved
   * frames morph their corners from where they showed (`corners`, the frame inside an item); new items fade in.
   * `size`: the box inside an item whose width and height glide when its slot changes size; `settle`
   * runs before a glide measures (a card landing itself rests in its slot first). Both default to none.
   */
  flip?: { stack?: 'later-over' | 'earlier-over'; corners?: (item: HTMLElement) => Element | null | undefined; enter?: EasedGlide; size?: (item: HTMLElement) => HTMLElement | null | undefined; settle?: () => void };
  /** The ghost glides into its slot on a drop, or home on a cancel. Defaults to ACC's 200ms. */
  land?: EasedGlide | false;
  /** Gesture cues and reduced motion. Pointer drags cue `trigger`, `nudge`, `rest` and `cancel`; keys stay silent. */
  feedback?: Feedback;
  /** What the cues say moves: `card` (default) or `section`. */
  cueTarget?: string;
  /** Scrolls a key-moved item into view, nearest edge (ACC's lists). Defaults to false. */
  reveal?: boolean;
  /** Shows the grabbing cursor on the page while dragging. Defaults to true. A string is a class put on `<html>` instead. */
  grabbingCursor?: boolean | string;
  /** Speaks announcements yourself (into a `role="status"` region of your own) instead of the SDK's live regions. */
  announce?: (text: string) => void;
  /** How long a drop waits for a controlled value before the draft lets go, in ms. Defaults to 800. */
  settleTimeout?: number;
  /** A transform added to the ghost on each move, like a lean from `createDragPhysics`. */
  physics?: (sample: DragSample) => string | undefined;
  onDrag?: (event: ReorderDragEvent) => void;
}

/** What an owner that lands the item itself hears (`preview.release`). */
export interface ReorderRelease {
  /** The ghost's place in viewport px (without its lean) and its size at the lift. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The lean and the lift the ghost shows in this frame. */
  rotate: number;
  scale: number;
  /** The pointer's speed at the release, px/s (none on a cancel). */
  vx: number;
  vy: number;
  canceled: boolean;
}

export interface ReorderItem<P = unknown> {
  key: string;
  props: P;
}

/** What `keydown` did. `swallow` is a key held back while an item is picked up. */
export interface ReorderKeyResult {
  type: 'grab' | 'move' | 'drop' | 'cancel' | 'moved' | 'swallow';
  key: string;
}

/** ACC's numbers, the defaults: 6px slop, a ghost, neighbors on the 320ms spring, a 200ms landing, polite announcements. */
export const ACC_REORDER = {
  slop: ACC_DRAG_SLOP,
  preview: { lift: true } as Exclude<ReorderOptions<object>['preview'], boolean | undefined>,
  glide: ACC_GLIDE,
  land: ACC_LAND,
  politeness: 'polite' as Politeness,
  keyboard: 'both' as ReorderKeyboard,
  probe: 'center' as const,
  cueTarget: 'card',
  announceDelay: MOVE_ANNOUNCE_MS,
};

type Preset = Partial<ReorderOptions<object>>;

/**
 * The five ACC reorder copies as presets. Spread one into the options: `createReorder(ctx, { ...REORDER_PRESETS.keyMetrics, key, draft })`.
 * Each keeps that copy's keys, hit test, ghost and scrolling; all of them gain announcements on pickup and cancel.
 */
export const REORDER_PRESETS = {
  /**
   * StatusGrid key metrics: a wrapping grid, the slot nearest the pointer, grip arrows in all four directions, a ghost
   * that leans and lifts on the drag physics, mouse and pen only, glides stacked farthest over.
   */
  keyMetrics: {
    orientation: () => 'horizontal',
    crossKeys: true,
    hit: 'nearest',
    probe: 'pointer',
    keyboard: 'direct',
    pointerTypes: ['mouse', 'pen'],
    preview: { physics: true },
    flip: { stack: 'later-over', enter: ACC_LAND },
    autoScroll: false,
  },
  /**
   * ConnectedColumns: columns in a row, the slot nearest the pointer (pass `measureEl` for the header), the header strip
   * as the ghost (`preview.of`, clamped by `preview.bounds` to the group and the viewport, landing at `preview.target`),
   * leaning, mouse and pen only, glides with the earlier place passing over.
   */
  columns: {
    orientation: () => 'horizontal',
    crossKeys: true,
    hit: 'nearest',
    probe: 'pointer',
    keyboard: 'direct',
    pointerTypes: ['mouse', 'pen'],
    preview: { physics: true },
    flip: { stack: 'earlier-over' },
    autoScroll: false,
  },
  /** PickOrderList: rows, the row nearest the pointer's y, Up and Down only, lift without a lean, no landing glide, a 40px band. */
  pickOrder: {
    orientation: () => 'vertical',
    hit: 'nearest-axis',
    probe: 'pointer',
    keyboard: 'direct',
    reveal: true,
    land: false,
    preview: { physics: { rotMax: 0 } },
    autoScroll: ACC_AUTO_SCROLL_LIST,
  },
  /** HomeMetricsList: rows, the row nearest the pointer's y, lift without a lean, no landing glide, no scrolling (no `feedback`, no sound). */
  onboardingMetrics: {
    orientation: () => 'vertical',
    hit: 'nearest-axis',
    probe: 'pointer',
    keyboard: 'direct',
    land: false,
    hold: false,
    preview: { physics: { rotMax: 0 } },
    autoScroll: false,
  },
  /**
   * HomeGroupStack: sections by their headers (pass `measureEl`), slots measured after the lift's collapse, the header's
   * centre past the others' middles, the 48px zoom-scroller band, `section` cues, a 200ms landing, a float on y only.
   */
  homeGroups: {
    orientation: () => 'vertical',
    hit: 'midpoint',
    probe: 'center',
    keyboard: 'direct',
    reveal: true,
    cueTarget: 'section',
    preview: { physics: { rotMax: 0 }, axis: 'y' },
    autoScroll: ACC_AUTO_SCROLL_SECTIONS,
  },
} satisfies Record<string, Preset>;

/** Where every item showed, and its frame's corners: what `measure()` reads and `expect()` glides from. */
export interface ReorderSnapshot {
  rects: Map<Element, DOMRect>;
  radii: Map<Element, Keyframe> | null;
  /** With `flip.size`: each item's sizing box. */
  boxes?: Map<Element, DOMRect> | null;
}

export interface Reorder<S extends object, P = unknown> {
  /** Joins an item element. Call it from the item's `bind` (or ref) and return its cleanup. */
  bind(el: HTMLElement, item: ReorderItem<P>): () => void;
  /** The order to render: the draft's while an item moves or lands, else the value. Pure. */
  order(state: S): readonly string[];
  /** Whether an item is picked up, alone or with its group. */
  moving(state: S, key: string): boolean;
  /** Whether anything is held now (from the lift to the release or cancel): ACC's cells take the card corner all round. */
  held(state: S): boolean;
  /** Whether a pointer drags the item (its slot shows empty while the ghost flies), landing included. */
  dragging(state: S, key: string): boolean;
  /** `data-sdk-reorder-item`, `data-moving`, `data-dragging`, `data-landing` for an item. Pure. */
  itemAttrs(state: S, key: string): Record<string, string | undefined>;
  /** `data-sdk-reorder-handle`, plus `data-held` and `aria-pressed` while its item is picked up by keys. Pure. */
  handleAttrs(state: S, key: string): Record<string, string | undefined>;
  /** Handles a key on an item or its grip. Returns what happened, or undefined to let the key go on. */
  keydown(event: KeyboardEvent, key: string): ReorderKeyResult | undefined;
  /** Starts a pointer drag of an item, from the item or from `handle`. Returns whether it follows the press. */
  pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean;
  /** Plays the neighbors' glide after a render that moved them, and keeps a key-moved grip focused. A hook calls it in a layout effect; else a frame does. */
  layout(): void;
  /**
   * Measures every item now, so the next `layout()` glides an order the owner changes itself (a Swap, a Back). Given a
   * `measure()` taken earlier, it keeps that one instead and schedules nothing: a React owner measures in render, which
   * must stay pure, and hands the measurement over in the commit (`useReorder` does).
   */
  expect(measured?: ReorderSnapshot | null): void;
  /** Where every item shows now, for a later `expect(measured)`. Reads the page and changes nothing. Null without a glide. */
  measure(): ReorderSnapshot | null;
  /** Picks an item up, as Space does. */
  grab(key: string): boolean;
  /** Moves the picked-up block to `index` in the draft. */
  moveTo(index: number): boolean;
  /** Drops the picked-up block where it is. */
  drop(event?: Event): boolean;
  /** Puts the picked-up block back. */
  cancel(): boolean;
  /** Moves an item to `index` at once, like a "Move to top" menu item. Returns whether it went through. */
  move(key: string, index: number, init?: { source?: InputSource; event?: Event }): boolean;
}

interface Entry<P> {
  key: string;
  el: HTMLElement;
  props: P;
}

interface Drag {
  key: string;
  preview?: DragPreview;
  scroller?: AutoScroll;
  offset: { x: number; y: number };
  last: { x: number; y: number };
  start: { x: number; y: number; left: number; top: number };
  /** The list's scroller and the page's scroll at the lift: an item that follows the pointer itself adds their travel. */
  scroll: { el: Element | null; left: number; top: number; pageX: number; pageY: number };
  source: InputSource;
  cursor?: string;
  /** The pointer's recent places, for the release's speed (`preview.release`). */
  trail: TrailPoint[];
  /** The release's time and whether it canceled, set as the drag ends. */
  endedAt?: number;
  canceled?: boolean;
}

/**
 * Lets people reorder items by dragging them (by the item or a grip) and with keys. The moving item and its order
 * live in state under `draft`, so the list renders each step; only the drop commits through `set`, and screen
 * readers hear the pickup, the place (once keys stop repeating), the drop and a cancel. ACC's numbers are the
 * defaults (`ACC_REORDER`); `REORDER_PRESETS` holds each ACC copy's variant. Call it once with `{ store, onDestroy }`,
 * render `reorder.order(state)`, bind each item, and wire `keydown` and `pointerdown` on the grip or the item.
 */
export function createReorder<S extends object, P = unknown>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void },
  options: ReorderOptions<S, P>,
): Reorder<S, P> {
  const { store } = context;
  const entries = new Map<string, Entry<P>>();
  const orientation = () => options.orientation?.() ?? 'vertical';
  const element = (key: string) => entries.get(key)?.el;
  const measured = (key: string) => {
    const el = element(key);
    return el ? (options.measureEl?.(key, el) ?? el) : undefined;
  };
  const value = () => (store.get()[options.key] as readonly string[] | undefined) ?? [];
  const reduced = () => reducedMotionOf(options.feedback);
  const messages = messagesOf<ReorderMessages>(
    { grab: reorderMessage, move: reorderMessage, drop: reorderMessage, cancel: reorderMessage, stay: reorderMessage, moved: reorderMessage },
    options.messages,
  );
  const announcer = createAnnouncer({
    politeness: () => options.politeness ?? ACC_REORDER.politeness,
    delay: () => options.announceDelay ?? ACC_REORDER.announceDelay,
    say: () => options.announce,
  });
  const labelOf = (key: string) => options.label?.(key) ?? (itemLabel(element(key)) || key);
  const say = (type: ReorderMessageType, key: string, order: readonly string[], count = 1) =>
    messages[type]({ type, key, label: labelOf(key), count, position: order.indexOf(key) + 1, total: order.length });

  const commit = (order: string[], details: ReorderSetDetails) => {
    if (options.set) return options.set(order, details);
    store.set({ [options.key]: order } as unknown as Partial<S>);
    return true;
  };

  const engine = createDraftMove<S, ReorderDraft, readonly string[]>({
    store,
    draft: options.draft,
    value: options.key,
    shown: (draft) => draft.order,
    same: (a, b) => a.length === b.length && a.every((key, i) => key === b[i]),
    rebase(draft, now, moved) {
      if (!now.includes(draft.key)) return null;
      const keys = now.filter((key) => draft.keys.includes(key));
      const order = gathered(now, draft.key, keys);
      if (!moved) return { ...draft, keys, order, from: [...now] };
      const at = draft.order.indexOf(draft.keys[0]);
      const index = draft.order.slice(0, at).filter((key) => now.includes(key)).length;
      return { ...draft, keys, order: movedTo(order, keys, index), from: [...now] };
    },
    restore: (draft, now) => ({ ...draft, order: [...(now.includes(draft.key) ? now : draft.from)] }),
    commit: (draft, init) =>
      commit([...draft.order], {
        ...init,
        key: draft.key,
        from: draft.from.indexOf(draft.key),
        to: draft.order.indexOf(draft.key),
      }),
    message: (type, draft, order) => say(type, draft.key, order, draft.keys.length),
    element,
    announcer,
    feedback: () => options.feedback,
    target: () => options.cueTarget ?? ACC_REORDER.cueTarget,
    onDestroy: context.onDestroy,
    onCleared: (draft) => options.onDrag?.({ phase: 'settled', key: draft.key, order: value() }),
    settleTimeout: () => options.settleTimeout,
    // A cancel or a refused drop measures first, so the neighbors that made room glide home (C-01).
    onRestore: () => snapshot(),
  });

  const isDisabled = (key: string) => {
    const entry = entries.get(key);
    return !!entry && !!options.disabled?.({ key, props: entry.props });
  };

  // ── Glide (FLIP) ──────────────────────────────────────────────────────────────────────────────
  let before: Map<Element, DOMRect> | null = null;
  let beforeRadii: Map<Element, Keyframe> | null = null;
  let beforeBoxes: Map<Element, DOMRect> | null = null;
  let flipFrame = 0;
  let drag: Drag | null = null;
  // A key move's focus keeper, run again in each layout pass until the owner's settle time is over: a host that renders
  // after a frame (a plain DOM host 100ms later) still gets its grip back. The keeper
  // focuses only when focus fell to the body or stayed on the grip, so it never takes focus from where the user went.
  let refocus: { restore: () => void; until: number } | undefined;
  const glideTiming = () => (options.glide === undefined ? ACC_REORDER.glide : options.glide);
  const pagedEls = () => [...entries.values()].map((entry) => entry.el);

  /** Where every item shows now (running glides included) and its frame's corners: the "first" of a FLIP. Reads only. */
  function measure(): ReorderSnapshot | null {
    if (!glideTiming() || reduced()) return null;
    const rects = measureRects(pagedEls());
    const cornersOf = options.flip?.corners;
    let radii: Map<Element, Keyframe> | null = null;
    if (cornersOf) {
      radii = new Map();
      for (const el of rects.keys()) {
        const frame = cornersOf(el as HTMLElement);
        if (frame) radii.set(el, radiiOf(frame));
      }
    }
    const sizeOf = options.flip?.size;
    if (sizeOf) {
      const boxes = new Map<Element, DOMRect>();
      for (const el of rects.keys()) {
        const box = sizeOf(el as HTMLElement);
        if (box) boxes.set(el, box.getBoundingClientRect());
      }
      return { rects, radii, boxes };
    }
    return { rects, radii };
  }

  /** Keeps a measurement for the next `layout()`. A second one before the render keeps the first: where the eye saw each item. */
  function adopt(measured: ReorderSnapshot) {
    if (before) {
      for (const [el, rect] of measured.rects) if (!before.has(el)) before.set(el, rect);
    } else {
      before = new Map(measured.rects);
    }
    if (measured.radii) {
      beforeRadii ??= new Map();
      for (const [el, radii] of measured.radii) if (!beforeRadii.has(el)) beforeRadii.set(el, radii);
    }
    if (measured.boxes) {
      beforeBoxes ??= new Map();
      for (const [el, box] of measured.boxes) if (!beforeBoxes.has(el)) beforeBoxes.set(el, box);
    }
  }

  function snapshot() {
    const measured = measure();
    if (!measured) return;
    adopt(measured);
    const view = typeof window === 'undefined' ? null : window;
    if (!flipFrame && view?.requestAnimationFrame) {
      flipFrame = view.requestAnimationFrame(() => {
        flipFrame = 0;
        layout();
      });
    }
  }

  function layout() {
    if (refocus && clock() > refocus.until) refocus = undefined;
    refocus?.restore();
    const first = before;
    const firstRadii = beforeRadii;
    const firstBoxes = beforeBoxes;
    before = null;
    beforeRadii = null;
    beforeBoxes = null;
    const timing = glideTiming();
    if (!first || !timing) return;
    options.flip?.settle?.();
    // The dragged item follows the pointer itself when there is no ghost; it must not glide.
    const held = drag && !drag.preview ? element(drag.key) : undefined;
    const flip = options.flip;
    const order = value();
    const draft = engine.draft();
    const shownOrder = draft?.order ?? order;
    const keyOf = new Map([...entries.values()].map((entry) => [entry.el as Element, entry.key]));
    const dragged = draft?.pointer ? new Set(draft.keys.map((key) => element(key)).filter(Boolean)) : new Set();
    flipFrom(first, timing, (el) => el === held, {
      stack: flip?.stack ? { tie: flip.stack, order: (el) => shownOrder.indexOf(keyOf.get(el) ?? '') } : undefined,
      corners:
        flip?.corners && firstRadii
          ? { of: (el) => flip.corners?.(el as HTMLElement), before: firstRadii, timing: ACC_LIFT, skip: (el) => dragged.has(el as HTMLElement) || !!drag?.preview && keyOf.get(el) === drag.key }
          : undefined,
      enter: flip?.enter ? { elements: pagedEls(), timing: flip.enter } : undefined,
      size: flip?.size && firstBoxes ? { of: (el) => flip.size?.(el as HTMLElement), before: firstBoxes } : undefined,
    });
  }

  context.onDestroy(() => {
    if (flipFrame && typeof window !== 'undefined') window.cancelAnimationFrame(flipFrame);
    flipFrame = 0;
    before = null;
    beforeRadii = null;
    beforeBoxes = null;
  });

  /** Keeps a key-moved item's focus through the render that moves it: in a microtask, a frame and the next layout pass. */
  function keepFocus(key: string, reveal = false) {
    const restore = followFocus(element, key, reveal);
    if (restore) refocus = { restore, until: clock() + (options.settleTimeout ?? 800) };
  }

  // ── Picking up and moving ─────────────────────────────────────────────────────────────────────
  function grab(key: string, pointer: boolean, source: InputSource) {
    const current = engine.draft();
    if (current?.phase === 'moving') return false;
    if (current) engine.abandon();
    const now = value();
    if (!now.includes(key) || isDisabled(key)) return false;
    const group = new Set(options.group?.(key) ?? []);
    const keys = now.filter((k) => k === key || (group.has(k) && !isDisabled(k)));
    const order = gathered(now, key, keys);
    if (keys.length > 1) snapshot();
    engine.start({ key, keys, order, from: [...now], pointer, phase: 'moving' }, source);
    if (!pointer) keepFocus(key);
    options.onDrag?.({ phase: 'lift', key, order });
    return true;
  }

  function moveTo(index: number, source: InputSource, quiet = false) {
    const current = engine.draft();
    if (!current || current.phase !== 'moving') return false;
    const order = movedTo(current.order, current.keys, index);
    if (order === current.order) return false;
    snapshot();
    engine.step({ ...current, order }, source, quiet);
    if (!current.pointer) keepFocus(current.key, options.reveal);
    return true;
  }

  function moveNow(key: string, index: number, init: { reason: DropReason; source: InputSource; event?: Event }) {
    const now = value();
    if (!now.includes(key)) return false;
    const next = movedTo(now, key, index);
    if (next === now) return false;
    snapshot();
    if (init.source === 'keyboard') keepFocus(key, options.reveal);
    const ok = commit([...next], { ...init, key, from: now.indexOf(key), to: next.indexOf(key) });
    if (ok) announcer.later(say('moved', key, next));
    else before = null;
    return ok;
  }

  // ── Keys ─────────────────────────────────────────────────────────────────────────────────────
  const gridColumns = () => {
    const given = options.columns?.();
    if (given) return given;
    const order = value();
    const tops = order.map((key) => element(key)?.getBoundingClientRect().top).filter((top): top is number => top !== undefined);
    return columnsOf(tops);
  };

  /** The index a key moves the block to, or undefined for a key that isn't a move. */
  function targetOf(event: KeyboardEvent, index: number, count: number, rtl: boolean): number | undefined {
    if (event.key === 'Home') return 0;
    if (event.key === 'End') return count - 1;
    const kind = orientation();
    const forwardInline = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backwardInline = rtl ? 'ArrowRight' : 'ArrowLeft';
    const inline = event.key === forwardInline ? 1 : event.key === backwardInline ? -1 : 0;
    const block = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    let step = 0;
    if (kind === 'grid') {
      if (inline) step = inline;
      else if (block) {
        const columns = gridColumns();
        const to = index + block * columns;
        // A row up from the first row, or down from the last, stays put.
        return to < 0 || to >= count ? index : to;
      }
    } else if (kind === 'horizontal') step = inline || (options.crossKeys ? block : 0);
    else step = block || (options.crossKeys ? inline : 0);
    if (!step) return undefined;
    return Math.max(0, Math.min(count - 1, index + step));
  }

  function keydown(event: KeyboardEvent, key: string): ReorderKeyResult | undefined {
    if (event.defaultPrevented || isComposing(event)) return undefined;
    const current = engine.draft();
    const target = event.target instanceof Element ? event.target : element(key);
    const rtl = isRTL(target ?? null);
    if (current?.phase === 'moving') {
      // A pointer drag owns its own Escape (bindDrag); other keys go on.
      if (current.pointer) return undefined;
      if (event.key === 'Tab') {
        engine.cancel({ source: 'keyboard' });
        return { type: 'cancel', key: current.key };
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        engine.cancel({ source: 'keyboard' });
        keepFocus(current.key);
        return { type: 'cancel', key: current.key };
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        engine.drop('keyboard-move', { event, source: 'keyboard' });
        keepFocus(current.key);
        return { type: 'drop', key: current.key };
      }
      if (!hasModifier(event)) {
        const index = current.order.indexOf(current.keys[0]);
        const count = current.order.length - current.keys.length + 1;
        const to = targetOf(event, index, count, rtl);
        if (to !== undefined) {
          event.preventDefault();
          moveTo(to, 'keyboard');
          return { type: 'move', key: current.key };
        }
      }
      return { type: 'swallow', key: current.key };
    }
    if (hasModifier(event)) return undefined;
    const mode = options.keyboard ?? ACC_REORDER.keyboard;
    if ((event.key === ' ' || event.key === 'Enter') && mode !== 'direct') {
      if (!grab(key, false, 'keyboard')) return undefined;
      event.preventDefault();
      return { type: 'grab', key };
    }
    if (mode === 'grab' || isDisabled(key)) return undefined;
    const order = value();
    const index = order.indexOf(key);
    if (index === -1) return undefined;
    const to = targetOf(event, index, order.length, rtl);
    if (to === undefined) return undefined;
    event.preventDefault();
    if (to !== index) moveNow(key, to, { reason: 'keyboard-move', source: 'keyboard', event });
    return { type: 'moved', key };
  }

  // ── Pointer ──────────────────────────────────────────────────────────────────────────────────
  // Registered before the session, so a drag the destroy cancels knows not to land.
  let destroying = false;
  context.onDestroy(() => {
    destroying = true;
  });
  const session = createDragSession(context.onDestroy);
  let slots: { key: string; rect: Rect }[] = [];
  let frame: { el: Element; left: number; top: number; scrollLeft: number; scrollTop: number } | null = null;

  /** Measures every slot at pickup, relative to the list's box and scroll, so a scroll mid-drag keeps them true. */
  function measureSlots(order: readonly string[]) {
    const first = element(order[0] ?? '');
    const box = first?.parentElement ?? null;
    const boxRect = box?.getBoundingClientRect();
    frame = box && boxRect ? { el: box, left: boxRect.left, top: boxRect.top, scrollLeft: box.scrollLeft, scrollTop: box.scrollTop } : null;
    slots = [];
    for (const key of order) {
      const el = measured(key);
      if (!el) continue;
      stopGlide(el);
      const rect = el.getBoundingClientRect();
      slots.push({ key, rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } });
    }
  }

  /** The pickup slots in viewport px now. */
  function slotsNow(): { key: string; rect: Rect }[] {
    if (!frame || !frame.el.isConnected) return slots;
    const box = frame.el.getBoundingClientRect();
    const dx = box.left - frame.left - (frame.el.scrollLeft - frame.scrollLeft);
    const dy = box.top - frame.top - (frame.el.scrollTop - frame.scrollTop);
    if (!dx && !dy) return slots;
    return slots.map(({ key, rect }) => ({ key, rect: { left: rect.left + dx, right: rect.right + dx, top: rect.top + dy, bottom: rect.bottom + dy } }));
  }

  function hitIndex(point: { x: number; y: number }, draft: ReorderDraft): number | undefined {
    const kind = orientation();
    const rtl = isRTL(element(draft.key) ?? null);
    const hit = options.hit ?? (kind === 'grid' ? 'nearest' : 'midpoint');
    const rest = draft.order.filter((key) => !draft.keys.includes(key));
    if ((options.measure ?? 'start') === 'live') {
      const others = rest.map((key) => ({ key, el: measured(key) })).filter((item): item is { key: string; el: Element } => !!item.el?.isConnected);
      if (!others.length) return undefined;
      // Layout boxes: a neighbor still gliding is hit where it sits, not where the glide shows it (XF-18).
      const rects = others.map(({ el }) => layoutRectOf(el));
      const vertical = kind === 'vertical';
      const at =
        typeof hit === 'function'
          ? hit({ point, slots: others.map((other, i) => ({ key: other.key, rect: rects[i] })), keys: draft.keys, rtl })
          : kind === 'grid'
            ? gridDropIndex(rects, point, rtl)
            : dropIndex(rects.map((r) => (vertical ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2)), vertical ? point.y : point.x, !vertical && rtl);
      // An index among the rendered items, mapped onto the whole order (rows out of view count too).
      if (at >= others.length) return rest.indexOf(others[others.length - 1].key) + 1;
      return rest.indexOf(others[Math.max(0, at)].key);
    }
    const now = slotsNow();
    if (!now.length) return undefined;
    if (typeof hit === 'function') return hit({ point, slots: now, keys: draft.keys, rtl });
    if (hit === 'nearest') return Math.min(rest.length, nearestIndex(now.map((slot) => slot.rect), point));
    if (hit === 'nearest-axis') return Math.min(rest.length, nearestOnAxis(now.map((slot) => slot.rect), point, kind === 'horizontal' ? 'x' : 'y'));
    const others = now.filter((slot) => !draft.keys.includes(slot.key)).map((slot) => slot.rect);
    if (hit === 'rows' || kind === 'grid') return gridDropIndex(others, point, rtl);
    const vertical = kind === 'vertical';
    return dropIndex(others.map((r) => (vertical ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2)), vertical ? point.y : point.x, !vertical && rtl);
  }

  function track(quiet = false) {
    const current = engine.draft();
    if (!drag || !current || current.phase !== 'moving' || !current.pointer) return;
    const probe = options.probe ?? ACC_REORDER.probe;
    const point = probe === 'pointer' ? drag.last : { x: drag.last.x + drag.offset.x, y: drag.last.y + drag.offset.y };
    const index = hitIndex(point, current);
    if (index !== undefined) moveTo(index, drag.source, quiet);
  }

  /** How far the list's scroller and the page scrolled since the lift. */
  function scrolled(current: Drag) {
    const { el, left, top, pageX, pageY } = current.scroll;
    const view = typeof window === 'undefined' ? null : window;
    // A scroller that is the page itself counts once.
    const page = el && el === el.ownerDocument.scrollingElement ? { x: 0, y: 0 } : { x: (view?.scrollX ?? 0) - pageX, y: (view?.scrollY ?? 0) - pageY };
    return { x: (el ? el.scrollLeft - left : 0) + page.x, y: (el ? el.scrollTop - top : 0) + page.y };
  }

  /**
   * Without a ghost, the item itself follows the pointer through `--drag-x` and `--drag-y`. A scroll under it moves its
   * slot, so the scroll's travel is added back and the item stays under the pointer while the list auto-scrolls (XF-15).
   */
  function follow() {
    if (!drag || drag.preview) return;
    const el = element(drag.key);
    if (!el) return;
    const travel = scrolled(drag);
    el.style.setProperty('--drag-x', `${drag.last.x - drag.start.x - (el.offsetLeft - drag.start.left) + travel.x}px`);
    el.style.setProperty('--drag-y', `${drag.last.y - drag.start.y - (el.offsetTop - drag.start.top) + travel.y}px`);
  }

  const microtask = () => Promise.resolve();

  /** Whether the page shows `order` already: the bound items that are on the page stand in that order. */
  function shows(order: readonly string[]) {
    let last: HTMLElement | undefined;
    for (const key of order) {
      const el = element(key);
      if (!el?.isConnected) continue;
      if (last && !(last.compareDocumentPosition(el) & 4 /* Node.DOCUMENT_POSITION_FOLLOWING */)) return false;
      last = el;
    }
    return true;
  }

  const nextFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !window.requestAnimationFrame) resolve();
      else window.requestAnimationFrame(() => resolve());
    });

  type PreviewConfig = Exclude<ReorderOptions<S, P>['preview'], boolean | undefined>;
  const previewConfig = (): PreviewConfig | null => {
    const option = options.preview === undefined ? ACC_REORDER.preview : options.preview;
    if (!option) return null;
    return option === true ? {} : option;
  };
  // Ghosts still landing: a press waits for them, so a new lift never cuts a landing short (HomeGroupStack's rule).
  const landingPreviews = new Set<DragPreview>();

  function landing(current: Drag) {
    return (draft: ReorderDraft) => {
      const preview = current.preview;
      const el = element(draft.key);
      if (el) {
        el.style.removeProperty('--drag-x');
        el.style.removeProperty('--drag-y');
      }
      if (!preview) return Promise.resolve();
      // The owner lands the item itself, a frame later (its order is on screen by then): it hears where the ghost shows.
      const release = previewConfig()?.release;
      if (release) {
        return new Promise<void>((resolve) => {
          // In the frame itself, not a promise after it: the owner's styles and the ghost's removal land in one frame.
          const run = () => {
            const pose = preview.pose();
            const speed = current.canceled ? { vx: 0, vy: 0 } : releaseSpeed(current.trail, current.last, current.endedAt ?? clock());
            try {
              release(draft.key, { ...pose, ...speed, canceled: !!current.canceled });
            } finally {
              preview.remove();
              resolve();
            }
          };
          if (typeof window === 'undefined' || !window.requestAnimationFrame) run();
          else window.requestAnimationFrame(run);
        });
      }
      const land = options.land === undefined ? ACC_REORDER.land : options.land;
      // No landing glide (ACC's lists): the lifted copy goes at the release, and the row shows in its slot at once.
      if (!land) {
        preview.remove();
        return Promise.resolve();
      }
      landingPreviews.add(preview);
      const config = previewConfig();
      const done = () => {
        landingPreviews.delete(preview);
        preview.remove();
      };
      // The page renders the drop (or the cancel) after this task: a microtask in React, at once without it. Only a page
      // that does not show the draft's order by then waits a frame.
      const rendered = () => microtask().then(() => (shows(draft.order) ? undefined : nextFrame()));
      if (config?.landing === 'next-frame') {
        const frameOf = config.cornersOf;
        const corners = rendered().then(() => {
          layout();
          const item = element(draft.key);
          if (item && frameOf) preview.cornersTo(frameOf.item(item), land);
        });
        const glide = nextFrame().then(() => {
          const item = element(draft.key);
          const slot = (item && config.target?.(draft.key, item)) || measured(draft.key);
          if (slot instanceof Element) stopGlide(slot);
          if (item) stopGlide(item);
          return preview.land(slot, land, false);
        });
        return Promise.all([glide, corners]).then(done, done);
      }
      // The ghost starts its landing in the release's own task, as the live copies did (C-03): before the render, which
      // can take a frame on a busy page. Its corners follow once the landing frame has its own (after the render).
      const target = targetNow(draft, config);
      if (target) {
        const glide = preview.land(target, land, config?.cornersOf ? false : null);
        const corners = rendered().then(() => {
          layout();
          const item = element(draft.key);
          if (item && config?.cornersOf) preview.landCorners(config.cornersOf.item(item));
        });
        return Promise.all([glide, corners]).then(done, done);
      }
      return rendered()
        .then(() => {
          layout();
          const item = element(draft.key);
          const slot = (item && config?.target?.(draft.key, item)) || measured(draft.key);
          if (slot instanceof Element) stopGlide(slot);
          if (item) stopGlide(item);
          const frame = item && config?.cornersOf ? config.cornersOf.item(item) : null;
          return preview.land(slot, land, frame);
        })
        .then(done, done);
    };
  }

  /**
   * Where the ghost lands, known before the page renders: the item's slot when the page already shows the draft's
   * order (a drop: the slot has been in place since the last step), else for a cancel the slot it was picked up from,
   * carrying the target along by the same distance (a column's header strip). Null when only a render can tell.
   */
  function targetNow(draft: ReorderDraft, config: PreviewConfig | null): Element | DOMRect | null {
    const item = element(draft.key);
    const slot = measured(draft.key);
    if (!item || !slot) return null;
    stopGlide(item);
    stopGlide(slot);
    const targetOf = () => config?.target?.(draft.key, item) || slot;
    if (shows(draft.order)) {
      const target = targetOf();
      if (target instanceof Element) stopGlide(target);
      return target;
    }
    const pickup = slots.map((entry) => entry.key);
    if (pickup.length !== draft.order.length || pickup.some((key, i) => key !== draft.order[i])) return null;
    const home = slotsNow().find((entry) => entry.key === draft.key)?.rect;
    if (!home) return null;
    const at = slot.getBoundingClientRect();
    const target = targetOf();
    const box = target instanceof Element ? target.getBoundingClientRect() : target;
    const left = box.left + home.left - at.left;
    const top = box.top + home.top - at.top;
    return { left, top, right: left + box.width, bottom: top + box.height, width: box.width, height: box.height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  }

  function endDrag(current: Drag) {
    current.scroller?.stop();
    const root = typeof document === 'undefined' ? null : document.documentElement;
    if (root && typeof options.grabbingCursor === 'string') root.classList.remove(options.grabbingCursor);
    else if (root && current.cursor !== undefined) root.style.cursor = current.cursor;
    if (drag === current) drag = null;
  }

  function pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean {
    const entry = entries.get(key);
    if (!entry || engine.draft()?.phase === 'moving' || landingPreviews.size || isDisabled(key)) return false;
    const types = options.pointerTypes;
    if (types && event.pointerType && !types.includes(event.pointerType as 'mouse' | 'pen' | 'touch')) return false;
    if (!session.accepts(event)) return false;
    const el = handle ?? entry.el;
    const source = sourceOf(event);
    options.feedback?.prime?.();
    session.start(el, event, {
      threshold: options.slop ?? ACC_REORDER.slop,
      metric: 'euclidean',
      hold: options.hold,
      onStart: (startEvent) => {
        const item = element(key);
        if (!item) return false;
        const config = previewConfig();
        // Where an owner's ghost starts and which corners it rounds from: read before the lift changes anything.
        const origin = config?.adopt ? (config.origin?.(key, item) ?? (measured(key) ?? item).getBoundingClientRect()) : undefined;
        const given = options.autoScroll ? options.autoScroll.scroller?.() : undefined;
        const scrollEl = given ?? scrollerOf(item);
        const view = typeof window === 'undefined' ? null : window;
        const current: Drag = {
          key,
          offset: { x: 0, y: 0 },
          last: { x: startEvent.clientX, y: startEvent.clientY },
          start: { x: event.clientX, y: event.clientY, left: item.offsetLeft, top: item.offsetTop },
          scroll: { el: scrollEl ?? null, left: scrollEl?.scrollLeft ?? 0, top: scrollEl?.scrollTop ?? 0, pageX: view?.scrollX ?? 0, pageY: view?.scrollY ?? 0 },
          source,
          trail: [{ x: event.clientX, y: event.clientY, t: event.timeStamp }],
        };
        pushTrail(current.trail, { x: startEvent.clientX, y: startEvent.clientY, t: startEvent.timeStamp });
        drag = current;
        // The lift first: a host that collapses its sections (`onDrag('lift')`) does it before anything is measured.
        if (!grab(key, true, source)) {
          drag = null;
          return false;
        }
        measureSlots(value());
        const box = (measured(key) ?? item).getBoundingClientRect();
        // The probe is the item's centre carried by the pointer's travel since the press (measured after the lift).
        current.offset = { x: box.left + box.width / 2 - event.clientX, y: box.top + box.height / 2 - event.clientY };
        if (config) {
          const now = element(key) ?? item;
          const ghost = config.of?.(key, now) ?? (config.adopt ? null : now);
          if (ghost) {
            const fromFrame = config.cornersOf ? config.cornersOf.item(now) : null;
            current.preview = bindDragPreview(ghost, { x: event.clientX, y: event.clientY }, {
              ...config,
              origin,
              corners: config.cornersOf ? { from: fromFrame, frame: config.cornersOf.ghost, landing: config.cornersOf.item as (target: Element) => Element | null | undefined } : undefined,
              reducedMotion: reduced,
            });
            current.preview.move(startEvent.clientX, startEvent.clientY);
          }
        }
        if (options.autoScroll !== false) {
          const given = options.autoScroll ?? {};
          // Without a scroller, the list's own scroller is fixed at the lift, so a pointer past its edge still scrolls it.
          const fixed = given.scroller ? undefined : scrollerOf(element(key) ?? item);
          current.scroller = createAutoScroll({
            ...given,
            scroller: given.scroller ?? (fixed ? () => fixed : undefined),
            ignore: () => current.preview?.el ?? element(key),
            onScroll: () => {
              track();
              follow();
            },
          });
        }
        const root = typeof document === 'undefined' ? null : document.documentElement;
        if (root && typeof options.grabbingCursor === 'string') root.classList.add(options.grabbingCursor);
        else if (root && options.grabbingCursor !== false) {
          current.cursor = root.style.cursor;
          root.style.cursor = 'grabbing';
        }
        return true;
      },
      onPointer: (sample) => {
        // The ghost follows every pointer event; finding the slot waits for the frame.
        const current = drag;
        if (!current) return;
        current.last = { x: sample.x, y: sample.y };
        pushTrail(current.trail, { x: sample.x, y: sample.y, t: sample.event.timeStamp });
        current.preview?.move(sample.x, sample.y, options.physics?.(sample));
      },
      onMove: (sample) => {
        const current = drag;
        if (!current) return;
        sample.event.preventDefault();
        current.last = { x: sample.x, y: sample.y };
        current.preview?.move(sample.x, sample.y, options.physics?.(sample));
        current.scroller?.update(sample.x, sample.y);
        // The release's own frame finds the slot but plays no nudge: the drop's rest follows at once.
        track(sample.ending);
        follow();
      },
      onEnd: (endEvent, end) => {
        const current = drag;
        if (!current || current.key !== key) return;
        current.endedAt = endEvent.timeStamp;
        current.canceled = end.canceled;
        endDrag(current);
        const draft = engine.draft();
        if (destroying || !end.started || !draft || draft.phase !== 'moving') {
          current.preview?.remove();
          return;
        }
        const land = landing(current);
        if (end.canceled) {
          engine.cancel({ source, landing: land });
          options.onDrag?.({ phase: 'cancel', key, order: value() });
        } else {
          engine.drop('drag', { event: endEvent, source, landing: land });
          options.onDrag?.({ phase: 'drop', key, order: engine.draft()?.order ?? value() });
        }
      },
    });
    return true;
  }

  context.onDestroy(() => {
    if (drag) {
      drag.preview?.remove();
      endDrag(drag);
    }
  });

  const draftOf = (state: S) => (state[options.draft] as ReorderDraft | null | undefined) ?? null;

  return {
    bind(el, item) {
      const entry: Entry<P> = { key: item.key, el, props: item.props };
      entries.set(item.key, entry);
      return () => {
        if (entries.get(item.key) === entry) entries.delete(item.key);
      };
    },
    order: (state) => draftOf(state)?.order ?? (state[options.key] as readonly string[] | undefined) ?? [],
    moving: (state, key) => !!draftOf(state)?.keys.includes(key),
    held: (state) => draftOf(state)?.phase === 'moving',
    dragging(state, key) {
      const draft = draftOf(state);
      return !!draft?.pointer && draft.keys.includes(key);
    },
    itemAttrs(state, key) {
      const draft = draftOf(state);
      const mine = !!draft?.keys.includes(key);
      return {
        [REORDER_ITEM_ATTR]: key,
        'data-moving': mine && draft?.phase === 'moving' ? '' : undefined,
        'data-dragging': mine && draft?.pointer ? '' : undefined,
        'data-landing': mine && draft?.phase === 'landing' ? '' : undefined,
      };
    },
    handleAttrs(state, key) {
      const draft = draftOf(state);
      const held = !!draft && draft.phase === 'moving' && draft.key === key;
      return { [REORDER_HANDLE_ATTR]: key, 'data-held': held ? '' : undefined, 'aria-pressed': held && !draft?.pointer ? 'true' : undefined };
    },
    keydown,
    pointerdown,
    layout,
    expect: (measured) => {
      if (measured === undefined) snapshot();
      else if (measured) adopt(measured);
    },
    measure,
    grab: (key) => grab(key, false, 'programmatic'),
    moveTo: (index) => moveTo(index, engine.draft()?.pointer ? (drag?.source ?? 'mouse') : 'programmatic'),
    drop: (event) => engine.drop(engine.draft()?.pointer ? 'drag' : 'keyboard-move', { event, source: event ? sourceOf(event) : 'programmatic' }),
    cancel: () => {
      if (drag) {
        session.cancel();
        return true;
      }
      return engine.cancel({ source: 'programmatic' });
    },
    move: (key, index, init = {}) =>
      moveNow(key, index, { reason: 'imperative', source: init.source ?? 'programmatic', event: init.event }),
  };
}
