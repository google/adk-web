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

import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { isComposing } from '../kernel/events.ts';

/** How far, in CSS pixels, a press moves along either axis before it is a drag rather than a click (UI SDK's value). */
export const dragThreshold = 3;

/** ACC's slop: a press on a grip travels 6px before it lifts (the kanban board's value, every ACC reorder). */
export const ACC_DRAG_SLOP = 6;

/** How long a finger rests on an item before it lifts, so a swipe across the list still scrolls the page. */
export const TOUCH_HOLD_MS = 300;

/** How far a resting finger may wander during the hold before the press counts as a scroll. */
export const TOUCH_HOLD_SLOP = 8;

/**
 * How travel is measured against a threshold: `axis` (UI SDK's rule: either axis reaches it) or `euclidean` (the
 * straight-line distance, `Math.hypot`, as every ACC reorder measures its 6px slop).
 */
export type DragMetric = 'axis' | 'euclidean';

/** Whether a movement from where the press started is a drag. */
export const isDrag = (dx: number, dy: number, threshold = dragThreshold, metric: DragMetric = 'axis'): boolean =>
  metric === 'euclidean' ? Math.hypot(dx, dy) >= threshold : Math.abs(dx) >= threshold || Math.abs(dy) >= threshold;

/** Where the pointer is now. The same object every report: read it, don't keep it. */
export interface DragSample {
  x: number;
  y: number;
  /** Distance from the press, in CSS pixels. */
  dx: number;
  dy: number;
  /** Movement since the previous report (under pointer lock, the only movement there is). */
  movementX: number;
  movementY: number;
  locked: boolean;
  event: PointerEvent;
  /** True on the last report, the one a release flushes just before `onEnd` (a reorder plays no nudge on it). */
  ending: boolean;
}

/**
 * Why a drag ended. `release` is the only one that is not a cancel. `scroll` is a touch press that moved before
 * its hold, which the page took as a scroll.
 */
export type DragEndReason = 'release' | 'pointercancel' | 'escape-key' | 'window-blur' | 'hidden' | 'scroll' | 'refused';

export interface DragEnd {
  canceled: boolean;
  reason: DragEndReason;
  /** Whether the press moved past the threshold (a release after a drag swallows its click). */
  dragged: boolean;
  /** Whether `onStart` ran and accepted. */
  started: boolean;
  source: InputSource;
}

export interface BindDragOptions {
  /** At most once per frame, with the newest position. A move still pending runs before `onEnd`. */
  onMove: (sample: DragSample) => void;
  /** On every pointer move of a started drag, at once (a ghost that follows each event, as ACC's copies do). */
  onPointer?: (sample: DragSample) => void;
  /**
   * Runs once when the gesture ends for any reason except the returned cleanup, a plain click included: a press that
   * never passed `threshold` ends with `started: false` (a tap, which a swipe row or a canvas reads). Commit a drag
   * only when `started` is true and `canceled` false.
   */
  onEnd: (event: PointerEvent, end: DragEnd) => void;
  /** Runs once, when the press passes `threshold` (or its touch hold ends). Return false to let the press go. */
  onStart?: (event: PointerEvent) => boolean | void;
  /** Distance before moves count. Defaults to 0 (follow at once, capture at once). */
  threshold?: number;
  /** How `threshold` is measured. Defaults to `axis`; ACC's reorders pass `euclidean`. */
  metric?: DragMetric;
  /**
   * A still touch press this long, in ms, lifts the drag; a touch that moves first is left to the page's scroll.
   * Defaults to `TOUCH_HOLD_MS` when the element lets the browser pan (`touch-action` other than `none`); 0 or false
   * starts a touch drag on the threshold like a mouse.
   */
  hold?: number | false;
  /** Escape ends a started drag as canceled and goes no further. Defaults to true. */
  cancelOnEscape?: boolean;
  /** The window losing focus or the tab hiding ends a drag as canceled. Defaults to true. */
  cancelOnBlur?: boolean;
  /** Locks the pointer once it moves past `dragThreshold`, for a scrub that runs without limit. Mouse only. */
  lock?: boolean;
}

// The presses a drag follows, so a gesture around one (a sheet's swipe) leaves it alone.
const followed = new WeakSet<Event>();

// Drags running on this page, shared by every copy of this module (Vite HMR can load two).
const running = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.drag@1')] ??= { count: 0 }) as { count: number };

/**
 * Whether a started drag runs on the page now. A layer stack that handles Escape should leave Escape to the drag
 * while this is true, so Escape puts the dragged item back and the dialog around it stays open.
 */
export const isDragging = (): boolean => running.count > 0;

/**
 * Counts a gesture that owns Escape while it runs without moving (a hold-to-confirm press), so `isDragging()` is true
 * and a layer around it leaves Escape to it. Returns the release; calling it twice releases once.
 */
export function holdGesture(): () => void {
  running.count++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    running.count = Math.max(0, running.count - 1);
  };
}

/** Whether a press is already followed by a drag, so an outer gesture should leave it alone. */
export const isDragPress = (event: Event): boolean => followed.has(event);

const pansByItself = (el: HTMLElement) => {
  const value = el.ownerDocument.defaultView?.getComputedStyle?.(el).touchAction ?? '';
  return value !== 'none' && value !== 'pinch-zoom';
};

/**
 * Follows the pointer that pressed `el` until it lifts, for a drag of your own: a reorder, a splitter, a slider.
 * Listens on the window (capture) so the gesture survives leaving the element or the window, and captures the pointer once
 * the press passes `threshold`, so a press that lifts first stays a click. Moves arrive at most once per frame. A
 * release after a drag swallows the click it sends. Escape, `pointercancel`, the window losing focus and the tab
 * hiding end it as canceled. A touch press on an element that lets the page pan waits for a still hold before it
 * lifts, so a swipe still scrolls. Returns a cleanup that ends it without calling `onEnd`.
 */
export function bindDrag(el: HTMLElement, down: PointerEvent, options: BindDragOptions): () => void {
  return followPress(el, down, options).stop;
}

/** bindDrag's gesture, with a cancel that ends it through the same path as Escape (for `createDragSession`). */
function followPress(el: HTMLElement, down: PointerEvent, options: BindDragOptions): { stop: () => void; cancel: () => void } {
  followed.add(down);
  const doc = el.ownerDocument;
  const view = doc.defaultView ?? window;
  const pointerId = down.pointerId;
  const threshold = options.threshold ?? 0;
  const touch = down.pointerType === 'touch';
  const holdMs = options.hold === false ? 0 : (options.hold ?? (touch && pansByItself(el) ? TOUCH_HOLD_MS : 0));
  const holding = touch && holdMs > 0;
  const source = sourceOf(down);

  let frame = 0;
  let pending = false;
  let lastX = down.clientX;
  let lastY = down.clientY;
  let started = false;
  let dragged = false;
  let armed = !holding;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let counted = false;
  let sawButtons = false;
  const sample: DragSample = { x: down.clientX, y: down.clientY, dx: 0, dy: 0, movementX: 0, movementY: 0, locked: false, event: down, ending: false };
  const metric = options.metric ?? 'axis';
  // A started drag selects no text under the pointer, whatever the pointer (a press on a label starts a selection that
  // a later preventDefault on pointermove does not stop). Removed with the drag.
  let blocking = false;
  const blockSelect = (event: Event) => event.preventDefault();

  const capture = () => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // A synthetic press has no active pointer to capture.
    }
  };
  const locked = () => doc.pointerLockElement === el;

  const flush = () => {
    if (frame) view.cancelAnimationFrame(frame);
    frame = 0;
    if (!pending) return;
    pending = false;
    options.onMove(sample);
    sample.movementX = 0;
    sample.movementY = 0;
  };

  const begin = (event: PointerEvent) => {
    started = true;
    counted = true;
    running.count++;
    if (options.onStart?.(event) === false) {
      finish(event, 'refused', true);
      return false;
    }
    capture();
    if (!blocking) {
      blocking = true;
      doc.addEventListener('selectstart', blockSelect, true);
      doc.getSelection?.()?.removeAllRanges();
    }
    return true;
  };

  const record = (event: PointerEvent) => {
    const isLocked = locked();
    sample.movementX += isLocked ? event.movementX : event.clientX - lastX;
    sample.movementY += isLocked ? event.movementY : event.clientY - lastY;
    sample.x = lastX = event.clientX;
    sample.y = lastY = event.clientY;
    sample.dx = event.clientX - down.clientX;
    sample.dy = event.clientY - down.clientY;
    sample.locked = isLocked;
    sample.event = event;
    pending = true;
    frame ||= view.requestAnimationFrame(flush);
    options.onPointer?.(sample);
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    // A mouse released outside a frame that missed its pointerup: its moves carried a button and now carry none. A
    // scripted drag (a test, an agent) whose moves never carry buttons keeps going.
    if (event.buttons) sawButtons = true;
    else if (sawButtons && event.pointerType === 'mouse') {
      finish(event, 'release', false);
      return;
    }
    const dx = event.clientX - down.clientX;
    const dy = event.clientY - down.clientY;
    if (!armed) {
      // Still inside the touch hold: a finger that travels is a scroll, which the page takes.
      if (isDrag(dx, dy, TOUCH_HOLD_SLOP)) finish(event, 'scroll', true);
      return;
    }
    if (!started) {
      if (threshold && !isDrag(dx, dy, threshold, metric)) return;
      if (!begin(event)) return;
    }
    if (!dragged && isDrag(dx, dy)) {
      dragged = true;
      if (options.lock && down.pointerType === 'mouse') requestLock(el);
    }
    record(event);
  };

  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    finish(event, 'release', false);
  };
  const onCancel = (event: PointerEvent) => {
    if (event.pointerId === pointerId) finish(event, 'pointercancel', true);
  };
  const onKey = (event: KeyboardEvent) => {
    // An Escape that cancels an input method's candidate list belongs to the field, not the drag (review m5).
    // An Escape a handler before this one already took (a modal hold, an app capture listener) is theirs (XF-11).
    if (isComposing(event) || event.defaultPrevented) return;
    if (event.key !== 'Escape' || !started || options.cancelOnEscape === false) return;
    event.preventDefault();
    event.stopPropagation();
    finish(sample.event, 'escape-key', true);
  };
  const onBlur = () => finish(sample.event, 'window-blur', true);
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') finish(sample.event, 'hidden', true);
  };
  // After the hold, the page must not scroll under the finger. Registered before the first touchmove, non-passive.
  const onTouchMove = (event: TouchEvent) => {
    if (armed && event.cancelable) event.preventDefault();
  };
  // A long press opens the context menu or starts a text selection on touch screens.
  const onContext = (event: Event) => {
    if (touch) event.preventDefault();
  };

  // The pointer's moves, release and cancel are heard on the window in the capture phase, like ACC's five copies: first
  // in the event's path, so nothing under the pointer can stop them, wherever the framework moves the pressed element.
  const pointerListeners: [string, EventListener][] = [
    ['pointermove', onMove as EventListener],
    ['pointerup', onUp as EventListener],
    ['pointercancel', onCancel as EventListener],
  ];
  const listeners: [string, EventListener, AddEventListenerOptions | boolean][] = [];
  const watchBlur = options.cancelOnBlur !== false;
  if (watchBlur) listeners.push(['visibilitychange', onVisibility, false]);
  if (touch) {
    listeners.push(['touchmove', onTouchMove as EventListener, { passive: false, capture: true }]);
    listeners.push(['contextmenu', onContext, true]);
    listeners.push(['selectstart', onContext, true]);
  }
  for (const [type, listener, opts] of listeners) doc.addEventListener(type, listener, opts);
  for (const [type, listener] of pointerListeners) view.addEventListener(type, listener, true);
  // Escape in the window's capture phase, like ACC's five copies: before any document or bubble listener (a dialog).
  view.addEventListener('keydown', onKey, true);
  if (watchBlur) view.addEventListener('blur', onBlur);

  if (holding) {
    holdTimer = setTimeout(() => {
      holdTimer = undefined;
      armed = true;
      // The hold lifted the item: its release is a drop, never a click on what lies under the finger (XF-11).
      if (begin(down)) dragged = true;
    }, holdMs);
  } else if (!threshold) {
    begin(down);
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (counted) running.count = Math.max(0, running.count - 1);
    counted = false;
    if (frame) view.cancelAnimationFrame(frame);
    frame = 0;
    if (holdTimer !== undefined) clearTimeout(holdTimer);
    holdTimer = undefined;
    for (const [type, listener, opts] of listeners) doc.removeEventListener(type, listener, opts);
    for (const [type, listener] of pointerListeners) view.removeEventListener(type, listener, true);
    if (blocking) doc.removeEventListener('selectstart', blockSelect, true);
    blocking = false;
    view.removeEventListener('keydown', onKey, true);
    view.removeEventListener('blur', onBlur);
    try {
      if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // Already released.
    }
    if (locked()) doc.exitPointerLock();
  }

  function finish(event: PointerEvent, reason: DragEndReason, canceled: boolean) {
    if (stopped) return;
    if (!canceled) {
      sample.ending = true;
      flush();
    }
    stop();
    // A release swallows the next click from anyone (a browser may give it another pointer id); a cancel waits for this pointer to lift.
    if (dragged) swallowNextClick(doc, reason !== 'release', reason === 'release' ? undefined : pointerId);
    options.onEnd(event, { canceled, reason, dragged, started, source });
  }

  return { stop, cancel: () => finish(sample.event, 'refused', true) };
}

// A mouse is always primary; a synthetic event without a type says nothing.
const isSecondary = (event: PointerEvent) => !event.isPrimary && !!event.pointerType && event.pointerType !== 'mouse';

export interface DragSession {
  /** Whether a press may start a drag now: the main button, the first finger, no other drag running. */
  accepts(event: PointerEvent): boolean;
  /** Follows the press like `bindDrag`, as the component's one drag. */
  start(el: HTMLElement, down: PointerEvent, options: BindDragOptions): void;
  /** Ends the running drag as canceled (`onEnd` runs with reason `refused`, and the true `started` and `dragged`). */
  cancel(): void;
  /** Whether a drag is being followed now. */
  active(): boolean;
}

/**
 * One drag at a time for a component. A press starts one only with the main button, not from a second finger or
 * pen, while none runs. A new primary press of the same kind means the running drag missed its release, so it ends.
 * A drag cut short by the component going away ends as canceled, so its draft goes back.
 */
export function createDragSession(onDestroy?: (cleanup: () => void) => void): DragSession {
  let running: { down: PointerEvent; cancel: () => void } | undefined;
  onDestroy?.(() => running?.cancel());
  return {
    accepts(event) {
      if (event.button !== 0 || isSecondary(event) || event.defaultPrevented) return false;
      if (running && running.down !== event && running.down.pointerType === event.pointerType) running.cancel();
      return !running;
    },
    start(el, down, options) {
      let end = () => {};
      // A cancel ends the gesture as Escape does: `started` and `dragged` say what happened, and a drag still held
      // swallows the click its release sends (XF-11).
      const drag = {
        down,
        cancel: () => end(),
      };
      running = drag;
      end = followPress(el, down, {
        ...options,
        onEnd(event, ended) {
          if (running === drag) running = undefined;
          options.onEnd(event, ended);
        },
      }).cancel;
    },
    cancel: () => running?.cancel(),
    active: () => !!running,
  };
}

// Pointer lock hides the cursor and frees it from the screen's edges. Safari can refuse; plain movement stays.
function requestLock(el: HTMLElement) {
  if (typeof el.requestPointerLock !== 'function') return;
  try {
    const result = el.requestPointerLock() as unknown;
    if (result instanceof Promise) result.catch(() => {});
  } catch {
    // Refused: the drag goes on without the lock.
  }
}

/**
 * Swallows the click a drag's release sends, so a drop never presses what it lands on. With `untilRelease` (a drag
 * canceled before its release), it stays armed until that pointer lifts. It forgets after the release's task or at
 * the next press, so a later click goes through. Another pointer's events leave it armed.
 */
export function swallowNextClick(doc: Document, untilRelease = false, pointerId?: number): void {
  const view = doc.defaultView ?? window;
  const ours = (event: Event) => pointerId === undefined || !('pointerId' in event) || (event as PointerEvent).pointerId === pointerId;
  const swallow = (event: Event) => {
    if (!ours(event)) return;
    event.preventDefault();
    event.stopPropagation();
    forget();
  };
  const forget = () => {
    doc.removeEventListener('click', swallow, true);
    doc.removeEventListener('pointerdown', press, true);
    doc.removeEventListener('pointerup', release, true);
    doc.removeEventListener('pointercancel', release, true);
  };
  const press = (event: Event) => {
    if (ours(event)) forget();
  };
  const release = (event: Event) => {
    if (ours(event)) view.setTimeout(forget);
  };
  doc.addEventListener('click', swallow, true);
  doc.addEventListener('pointerdown', press, true);
  if (!untilRelease) {
    view.setTimeout(forget);
    return;
  }
  doc.addEventListener('pointerup', release, true);
  doc.addEventListener('pointercancel', release, true);
}
