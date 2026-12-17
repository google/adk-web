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

import { sdkLassoSelected } from '../../../copy/sdkSelection.ts';
import { createAutoScroll } from '../drag/autoScroll.ts';
import { ACC_DRAG_SLOP, bindDrag, TOUCH_HOLD_MS } from '../drag/bindDrag.ts';
import { announce } from '../kernel/announce.ts';
import { css, type CssDeclarations } from '../kernel/attrs.ts';
import type { ChangeInit } from '../kernel/change.ts';
import type { BoundPart } from '../kernel/elements.ts';
import { cueOf, reducedMotionOf, type Feedback, type GesturePhase } from '../kernel/feedback.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import type { Store } from '../kernel/store.ts';

// ── ACC numbers ───────────────────────────────────────────────────────────────────────────────────────

/** How far a press moves before it draws (ACC's drag slop, `HomeGroupStack`: 6px). */
export const SELECTION_DRAG_SLOP = ACC_DRAG_SLOP;
/** How long a finger holds still before a touch press draws instead of scrolling: the drag family's hold (300ms). */
export const SELECTION_LONG_PRESS_MS = TOUCH_HOLD_MS;
/**
 * Edge auto-scroll: within 48px of the scroller's edge it scrolls up to 16px per 60 Hz frame, ramping with depth into
 * the band (ACC `HomeGroupStack`), measured in time through `createAutoScroll`, so a 120 Hz screen scrolls no faster.
 */
export const SELECTION_AUTO_SCROLL = { edge: 48, step: 16 } as const;

// ── Geometry ──────────────────────────────────────────────────────────────────────────────────────────

/** A box in the surface's content coordinates (scroll included), physical sides. */
export interface LassoRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How the rectangle combines with what was selected: a plain drag replaces, Shift adds, Ctrl or Command toggles. */
export type LassoMode = 'replace' | 'add' | 'toggle';

/** The rectangle being drawn and the keys it would select now. Lives in state; list its key in `live`. */
export interface LassoDraft extends LassoRect {
  keys: string[];
  mode: LassoMode;
}

/** An item the rectangle can select, with its box read once when the drag starts. */
export interface LassoItem {
  key: string;
  el: HTMLElement;
  rect: LassoRect;
}

/** Whether two boxes overlap (touching edges don't count). */
export const rectsTouch = (a: LassoRect, b: LassoRect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const inside = (p: { x: number; y: number }, r: LassoRect) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

function inPolygon(p: { x: number; y: number }, points: readonly { x: number; y: number }[]): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i] as { x: number; y: number };
    const b = points[j] as { x: number; y: number };
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function segmentsCross(p1: { x: number; y: number }, p2: { x: number; y: number }, q1: { x: number; y: number }, q2: { x: number; y: number }) {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * Whether a polygon (a rotated card's corners, an SVG path's sampled points) overlaps a box: a vertex inside the
 * other shape, or two edges crossing. For `createLasso`'s `hit`, so shapes select by their real outline.
 */
export function polygonTouchesRect(points: readonly { x: number; y: number }[], rect: LassoRect): boolean {
  if (points.length < 3) return points.some((p) => inside(p, rect));
  if (points.some((p) => inside(p, rect))) return true;
  const corners = [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
  if (corners.some((c) => inPolygon(c, points))) return true;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as { x: number; y: number };
    const b = points[(i + 1) % points.length] as { x: number; y: number };
    for (let k = 0; k < 4; k++) {
      if (segmentsCross(a, b, corners[k] as { x: number; y: number }, corners[(k + 1) % 4] as { x: number; y: number })) return true;
    }
  }
  return false;
}

// ── Pointer follower (shared with createCellRange) ────────────────────────────────────────────────────

/** Edge auto-scroll settings; `false` turns it off. */
export type AutoScrollSetting = { edge?: number; step?: number } | false;

export interface FollowHandlers {
  /** How far the pointer moves before the gesture starts. Defaults to 0 (at once). */
  threshold?: number;
  /** For touch: hold this long (ms) without moving to start; moving first gives the press back to scrolling (`bindDrag` hold). */
  longPress?: number;
  /** The gesture started (past the threshold, or the hold ran out). */
  onStart(event: PointerEvent): void;
  onMove(x: number, y: number, event: PointerEvent): void;
  /** Ended: lifted (`canceled` false), or Escape, pointercancel, window blur or a hidden tab (`canceled` true). Never runs before `onStart`. */
  onEnd(event: Event, canceled: boolean): void;
  /** The scroller to drive near its edges while the gesture runs. Null: the scrollers under the pointer, then the window. */
  scroller?: () => HTMLElement | null;
  autoScroll?: AutoScrollSetting;
  reducedMotion?: () => boolean;
  /** After an auto-scroll step, with the last pointer position, so the shape keeps growing. */
  onScroll?(x: number, y: number): void;
}

/** A pointer followed until it lifts. `stop()` ends it without `onEnd` (destroy); `active()` says whether it started. */
export interface Follow {
  stop(): void;
  active(): boolean;
}

/** One auto-scroll step for a pointer `distance` px inside an edge zone `edge` px wide: ACC's linear ramp. */
export function autoScrollStep(distance: number, edge: number, step: number, reduced = false): number {
  if (distance >= edge) return 0;
  // Reduced motion: a steady, slower crawl with no acceleration ramp.
  if (reduced) return Math.max(1, Math.round(step / 2));
  return Math.max(1, Math.ceil(step * (1 - Math.max(0, distance) / edge)));
}

/**
 * Follows the pointer that pressed `el` until it lifts, as a thin layer over the drag family's `bindDrag`: its
 * threshold, touch hold, pointer capture, Escape (window capture, counted by `isDragging()`, so a dialog around the
 * gesture stays open), window blur and hidden-tab cancel, swallowed click and `isDragPress` mark all apply. Moves
 * reach `onMove` as they arrive (not once a frame), so a drawn shape tracks the pointer exactly. Edge auto-scroll is
 * `createAutoScroll` (time-based; the scroller, else the scrollers under the pointer and the window). `stop()` ends it
 * without `onEnd`.
 */
export function followPointer(el: HTMLElement, down: PointerEvent, handlers: FollowHandlers): Follow {
  const doc = el.ownerDocument;
  const pointerId = down.pointerId;
  const holdMs = down.pointerType === 'touch' && handlers.longPress ? handlers.longPress : 0;
  let started = false;
  let ended = false;
  let last = { x: down.clientX, y: down.clientY };
  const setting = handlers.autoScroll;
  const tuning = setting || {};
  const step = () => {
    const base = tuning.step ?? SELECTION_AUTO_SCROLL.step;
    return handlers.reducedMotion?.() ? Math.max(1, Math.round(base / 2)) : base;
  };
  const scroll =
    setting === false
      ? null
      : createAutoScroll({
          edge: tuning.edge ?? SELECTION_AUTO_SCROLL.edge,
          // Read each frame: reduced motion halves the speed.
          get speed() {
            return step();
          },
          bandCap: false,
          scroller: () => handlers.scroller?.() ?? null,
          onScroll: () => {
            if (started && !ended) handlers.onScroll?.(last.x, last.y);
          },
        });

  // Registered after bindDrag's own listener, so a move that passes the threshold has already started the gesture.
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId || ended || !started) return;
    last = { x: event.clientX, y: event.clientY };
    handlers.onMove(last.x, last.y, event);
    scroll?.update(last.x, last.y);
  };
  const release = () => {
    doc.removeEventListener('pointermove', onMove);
    scroll?.stop();
  };

  const stopDrag = bindDrag(el, down, {
    threshold: handlers.threshold ?? 0,
    hold: holdMs || false,
    onStart: (event) => {
      started = true;
      handlers.onStart(event);
      // The touch hold ran out with the finger still: the shape starts where it rests.
      if (holdMs && event === down && !ended) handlers.onMove(last.x, last.y, down);
    },
    onMove: () => {},
    onEnd: (event, end) => {
      if (ended) return;
      ended = true;
      release();
      if (end.started && end.reason !== 'refused') handlers.onEnd(event, end.canceled);
    },
  });
  if (!ended) doc.addEventListener('pointermove', onMove);

  return {
    stop() {
      ended = true;
      release();
      stopDrag();
    },
    active: () => started && !ended,
  };
}

// ── createLasso ───────────────────────────────────────────────────────────────────────────────────────

export interface LassoMessages {
  /** Said when the rectangle lifts and its selection went through. */
  selected: (count: number) => string;
  [name: string]: (...args: never[]) => string;
}

export interface LassoOptions<S extends object> {
  /** The state key that holds the `LassoDraft` while one is drawn. Start it at `null` and list it in `live`. */
  draft: keyof S & string;
  /** The items the rectangle can select: a part's bound elements, or a function listing `{ key, el }`. */
  part?: string;
  items?: () => readonly { key: string; el: HTMLElement }[];
  /** The selection now, which Shift adds to and Ctrl or Command toggles against. */
  selected: () => readonly string[];
  /** Asks for the new selection once, when the pointer lifts (reason `lasso`). Pass a change or `createSelection`'s value writer. */
  set: (keys: string[], init: ChangeInit<'lasso'>) => boolean;
  selectable?: (key: string) => boolean;
  /** Whether the rectangle selects an item. Defaults to box overlap; use `polygonTouchesRect` for rotated or SVG shapes. */
  hit?: (item: LassoItem, rect: LassoRect) => boolean;
  /** Pointer slop before drawing starts. Defaults to 6px (`SELECTION_DRAG_SLOP`). */
  threshold?: number;
  /** Which pointers draw at once. Defaults to mouse and pen; touch draws after a long press. */
  pointerTypes?: readonly ('mouse' | 'pen' | 'touch')[];
  /** Touch: hold this long (ms) to draw. `false` leaves touch to scrolling. Defaults to 300 (`SELECTION_LONG_PRESS_MS`). */
  longPress?: number | false;
  /** Scroll the surface near its edges while drawing. Defaults to ACC's 48px edge, 16px step. */
  autoScroll?: AutoScrollSetting;
  /** The element that scrolls. Defaults to the surface. */
  scroller?: () => HTMLElement | null;
  feedback?: Feedback;
  /** Reads the count out when the rectangle lifts. Defaults to true. */
  announce?: boolean;
  messages?: Partial<LassoMessages>;
}

export interface Lasso<S extends object> {
  /** Starts following a press on `surface`. Call it when the press lands on the surface itself. Returns whether it follows. */
  pointerdown(event: PointerEvent, surface: HTMLElement): boolean;
  /** Lets go of a rectangle in progress without selecting. */
  cancel(): void;
  /** Whether a rectangle is being drawn. */
  active(): boolean;
  /** Whether the rectangle would select `key` now (the draft's keys). Pure. */
  touches(state: S, key: string): boolean;
  /** The rectangle part's style: absolute, physical sides, hidden while nothing is drawn. Pure. */
  style(state: S): CssDeclarations;
}

/**
 * Rectangle selection on a surface, like a desktop or a canvas: drag from empty space and every item the rectangle
 * touches is selected when the pointer lifts. Shift adds, Ctrl or Command toggles, Escape lets go. Item boxes are read
 * once, at the start, in the surface's content coordinates, so auto-scroll near the edges keeps the rectangle
 * growing. Touch draws after a long press; pen draws like a mouse, never with its eraser.
 */
export function createLasso<S extends object>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void; elements?(part: string): readonly BoundPart[] },
  options: LassoOptions<S>,
): Lasso<S> {
  const { store } = context;
  const messages = () => messagesOf<LassoMessages>({ selected: sdkLassoSelected }, options.messages);
  const setDraft = (draft: LassoDraft | null) => store.set({ [options.draft]: draft } as unknown as Partial<S>);
  const draftOf = (state: S) => (state[options.draft] as LassoDraft | null | undefined) ?? null;
  let follow: Follow | null = null;
  let destroyed = false;

  const listItems = () => {
    if (options.items) return options.items();
    if (options.part && context.elements) return context.elements(options.part).map(({ key, el }) => ({ key, el }));
    return [];
  };

  context.onDestroy(() => {
    destroyed = true;
    follow?.stop();
    follow = null;
    if (draftOf(store.get())) setDraft(null);
  });

  const cue = (phase: GesturePhase, source: InputSource) => cueOf(options.feedback, { phase, target: 'lasso', source });

  return {
    pointerdown(event, surface) {
      if (destroyed || follow?.active()) return false;
      const kind = (event.pointerType || 'mouse') as 'mouse' | 'pen' | 'touch';
      // A mouse's other buttons and a pen's eraser (button 5) never draw.
      if (event.button !== 0 || (kind === 'pen' && (event.buttons & 32) !== 0)) return false;
      const allowed = options.pointerTypes ?? ['mouse', 'pen'];
      const longPress = options.longPress ?? SELECTION_LONG_PRESS_MS;
      const viaHold = kind === 'touch' && !allowed.includes('touch');
      if (viaHold && longPress === false) return false;
      if (!viaHold && !allowed.includes(kind)) return false;

      const source = sourceOf(event);
      const origin = () => {
        const box = surface.getBoundingClientRect();
        return { x: box.left - surface.scrollLeft, y: box.top - surface.scrollTop };
      };
      const start = origin();
      const x0 = event.clientX - start.x;
      const y0 = event.clientY - start.y;
      const mode: LassoMode = event.shiftKey ? 'add' : event.ctrlKey || event.metaKey ? 'toggle' : 'replace';
      const base = mode === 'replace' ? [] : [...options.selected()];
      const items: LassoItem[] = listItems()
        .filter((item) => options.selectable?.(item.key) ?? true)
        .map(({ key, el }) => {
          const r = el.getBoundingClientRect();
          return { key, el, rect: { left: r.left - start.x, top: r.top - start.y, right: r.right - start.x, bottom: r.bottom - start.y } };
        });
      const hit = options.hit ?? ((item: LassoItem, rect: LassoRect) => rectsTouch(item.rect, rect));
      let lastHits = -1;

      const draw = (clientX: number, clientY: number) => {
        const now = origin();
        const x1 = clientX - now.x;
        const y1 = clientY - now.y;
        const rect = { left: Math.min(x0, x1), top: Math.min(y0, y1), right: Math.max(x0, x1), bottom: Math.max(y0, y1) };
        const hits = items.filter((item) => hit(item, rect)).map((item) => item.key);
        let keys: string[];
        if (mode === 'replace') keys = hits;
        else if (mode === 'add') keys = [...new Set([...base, ...hits])];
        else {
          const flip = new Set(hits);
          keys = [...base.filter((key) => !flip.has(key)), ...hits.filter((key) => !base.includes(key))];
        }
        if (lastHits !== -1 && hits.length !== lastHits) cue('nudge', source);
        lastHits = hits.length;
        setDraft({ ...rect, keys, mode });
      };

      follow = followPointer(surface, event, {
        threshold: options.threshold ?? SELECTION_DRAG_SLOP,
        longPress: viaHold ? (longPress as number) : undefined,
        scroller: () => options.scroller?.() ?? surface,
        autoScroll: options.autoScroll,
        reducedMotion: () => reducedMotionOf(options.feedback),
        onStart: () => cue('trigger', source),
        onMove: (x, y) => draw(x, y),
        onScroll: (x, y) => draw(x, y),
        onEnd: (end, canceled) => {
          follow = null;
          const draft = draftOf(store.get());
          setDraft(null);
          if (canceled || !draft) {
            cue('cancel', source);
            return;
          }
          if (options.set(draft.keys, { reason: 'lasso', event: end, source })) {
            cue('rest', source);
            if (options.announce ?? true) announce(messages().selected(draft.keys.length));
          } else cue('cancel', source);
        },
      });
      return true;
    },
    cancel() {
      if (!follow) return;
      const running = follow.active();
      follow.stop();
      follow = null;
      setDraft(null);
      if (running) cue('cancel', 'programmatic');
    },
    active: () => !!follow?.active(),
    touches: (state, key) => !!draftOf(state)?.keys.includes(key),
    style(state) {
      const draft = draftOf(state);
      if (!draft) return { display: 'none' };
      return css({
        position: 'absolute',
        'pointer-events': 'none',
        left: `${draft.left}px`,
        top: `${draft.top}px`,
        width: `${draft.right - draft.left}px`,
        height: `${draft.bottom - draft.top}px`,
      });
    },
  };
}
