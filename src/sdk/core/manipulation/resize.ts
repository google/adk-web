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

// A resize edge: the WAI-ARIA window splitter (https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/). One size
// in state (a panel's width, a column's width, a split's share) that a pointer drags and the keyboard steps: arrows
// along the edge's axis, Shift for a large step, Home and End to the limits, Enter between the size and the pane
// collapsed (or the default size, then back), double-click to the default. Snap points catch a drag and stop a key
// step; a saved size comes back on the next visit. ACC's design rule: an edge draws nothing at rest,
// on hover or while dragging; the resize cursor is the cue, and keyboard focus shows a 2px on-surface mark. This
// module gives the cursor; the mark is the caller's static class (docs/direct-manipulation.md).

import { SDK_RESIZE_MESSAGES, type SdkResizeSay } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import { flagAttr, type Attrs } from '../kernel/attrs.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { messagesOf } from '../kernel/messages.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import type { ValueStorage } from '../preferences/storage.ts';
import { ARROWS, clamp, detailsOf, hasCommandKey, holdRootStyle, onGrid, type ManipulationContext, type ManipulationDetails } from './common.ts';

/** The axis the size runs along: `x` for a width (a vertical edge), `y` for a height (a horizontal edge). */
export type ResizeAxis = 'x' | 'y';
/** The side of the pane the edge sits on, in reading order: `end` for a nav rail's right edge, `start` for a panel's left edge. */
export type ResizeEdge = 'start' | 'end';
export type ResizeReason = 'drag' | 'keyboard-move' | 'reset' | 'collapse' | 'expand' | 'storage-sync' | 'imperative';

export type ResizeSetDetails = ManipulationDetails<ResizeReason>;

export type ResizeMessageType = 'collapsed' | 'expanded' | 'reset';
export type ResizeMessages = Record<ResizeMessageType, (say: SdkResizeSay) => string>;

export interface ResizeDragPreview {
  /** Pointer-tracked size clamped to `[collapsedSize ?? min, max]` (may sit between `collapsedSize` and `min`). */
  size: number;
  /** True once the pointer has crossed the collapse threshold. */
  collapsed: boolean;
}

/** ACC's keyboard step for a pixel edge (PanelResize, NavRailResizeEdge, ColumnResizeHandle). */
export const ACC_RESIZE_STEP = 16;
/** How near, in screen pixels, a drag comes to a snap point before it lands there. */
export const ACC_RESIZE_SNAP = 8;
/** The cursor of an edge on each axis: the one cue a pointer gets. */
export const RESIZE_EDGE_CURSOR: Readonly<Record<ResizeAxis, string>> = { x: 'col-resize', y: 'row-resize' };

export interface ResizeOptions<S extends object> {
  /** The state key holding the size, a number. */
  key: keyof S & string;
  /** The state key that is true while a pointer drags (hosts drop their width tween). Optional. */
  dragging?: keyof S & string;
  /** Asks for a new size; return whether it went through. Defaults to writing `key`. */
  set?: (size: number, details: ResizeSetDetails) => boolean;
  /** Reports the size once an interaction ends: a drop, each key, a reset. */
  onCommit?: (size: number, details: ResizeSetDetails) => void;
  /** Defaults to `x` (a width). */
  axis?: () => ResizeAxis;
  /** Defaults to `end`. In right-to-left text, `end` is the left side. */
  edge?: () => ResizeEdge;
  min: () => number;
  max: () => number;
  /** An arrow key's step. Defaults to `ACC_RESIZE_STEP` (16). */
  step?: () => number;
  /** Shift with an arrow. Defaults to four steps. */
  largeStep?: () => number;
  /** Sizes land on multiples of this. Defaults to 1 (whole pixels); a share takes something like 0.001. */
  precision?: number;
  /** Screen pixels per unit of size: 1 for pixels, the container's width for a share. Defaults to 1. */
  scale?: () => number;
  /** Sizes a drag snaps to within `snapDistance`, and a key step stops at. */
  snap?: () => readonly number[];
  /** Screen pixels. Defaults to `ACC_RESIZE_SNAP` (8). */
  snapDistance?: () => number;
  /** Where double-click and Enter take it (a column passes its fitted width). Without it, neither resets. */
  defaultSize?: () => number | undefined;
  /**
   * Whether a second Enter goes back to the size before the reset (the window splitter's restore). Defaults to true.
   * False: Enter goes to `defaultSize` every time and stays there. A collapsible edge still collapses and restores
   * unless `enterCollapses` is false.
   */
  enterRestores?: () => boolean;
  /**
   * Whether Enter collapses and restores when `collapsedSize` is set. Defaults to true. False: Enter goes to
   * `defaultSize` (expanding from collapsed too) instead of collapsing.
   */
  enterCollapses?: () => boolean;
  /** The size when collapsed (often 0). With it, Enter collapses and restores, Home collapses, and a drag past min does. */
  collapsedSize?: () => number | undefined;
  /** Screen pixels below min a drag goes before it collapses. Defaults to half the gap between collapsed and min. */
  collapseThreshold?: () => number;
  /** Reports the pointer-tracked size and collapse-threshold crossing during a drag, and null when the drag ends. */
  onDragPreview?: (preview: ResizeDragPreview | null) => void;
  /** Keeps the size between visits: read with `savedSize`, written on commit, removed at the default. */
  storage?: ValueStorage;
  /** The edge's name for messages, like "Side panel". */
  label?: () => string;
  /** The value text screen readers hear instead of the bare number, like "40%". */
  valueText?: (size: number) => string | undefined;
  disabled?: () => boolean;
  /** Holds the resize cursor and no text selection on the page while a pointer drags. Defaults to true. */
  holdCursor?: boolean;
  messages?: Partial<ResizeMessages>;
  /** Cues `trigger`, `rest` and `cancel` for a pointer drag. Keys stay silent. */
  feedback?: Feedback;
  /** What moves, for the sound layer. Defaults to `edge`. */
  target?: string;
}

export interface Resize<S extends object> {
  size(state?: S): number;
  collapsed(state?: S): boolean;
  /** Whether a pointer drags the edge now. */
  isDragging(): boolean;
  /** Sets the size within the limits. Returns whether it changed. */
  resizeTo(size: number, init?: { reason?: ResizeReason; event?: Event }): boolean;
  /** To `defaultSize`. */
  reset(event?: Event): boolean;
  /** Enter: collapses or restores, or (without `collapsedSize`) goes to the default and back (`enterRestores`). */
  toggle(event?: Event): boolean;
  /** The saved size, clamped, or undefined. */
  savedSize(): number | undefined;
  /**
   * Re-reads `options.storage` and follows the storage it names now, when a host changed it after creation (a new
   * table or agent). A React hook calls it in a layout effect; options read on each use need no call.
   */
  refresh(): void;
  /** Arrows along the axis, Shift, Home, End, Enter. Returns whether it took the key. */
  keydown(event: KeyboardEvent, el?: HTMLElement): boolean;
  /** Follows a press on the edge; the size tracks the pointer at once. */
  pointerdown(event: PointerEvent, el: HTMLElement): void;
  /** Double-click resets. */
  dblclick(event: MouseEvent): void;
  /** Ends a drag and puts the size back. */
  cancel(): void;
  /** The edge's attributes: `role="separator"`, its values, orientation, cursor and data flags. */
  separatorAttrs(state: S): Attrs;
}

/** The announcement `createResize` makes for a collapse, a restore or a reset, unless `messages` replaces it. */
export const resizeMessage = (type: ResizeMessageType, say: SdkResizeSay): string => SDK_RESIZE_MESSAGES[type](say);

/** Makes one size resizable by an edge, from a pointer and the keyboard, as the ARIA window splitter. */
export function createResize<S extends object>(context: ManipulationContext<S>, options: ResizeOptions<S>): Resize<S> {
  const { store } = context;
  // Options are read on each use, so a host that changes them after creation is heard (XG-14).
  const messages = () => messagesOf<ResizeMessages>(SDK_RESIZE_MESSAGES, options.messages);
  const session = createDragSession(context.onDestroy);
  const precision = () => options.precision ?? 1;
  const axis = () => options.axis?.() ?? 'x';
  const collapsedSize = () => options.collapsedSize?.();
  const min = () => options.min();
  const max = () => Math.max(min(), options.max());
  const step = () => options.step?.() ?? ACC_RESIZE_STEP;
  const scale = () => options.scale?.() || 1;
  const label = () => options.label?.() ?? '';
  // The size as the edge can hold it now: a stored size outside the limits (a root that got narrower, a saved size
  // from wider limits) shows at the nearest limit, and the store keeps it, so wider limits show it again.
  const sizeOf = (state: S = store.get()) => {
    const raw = Number(state[options.key] ?? min());
    return raw === collapsedSize() ? raw : clamp(raw, min(), max());
  };
  let dragging = false;
  // Where Enter goes back to: the size before a collapse, or before a reset.
  let restoreTo: number | undefined;

  const isCollapsed = (size: number) => {
    const collapsed = collapsedSize();
    return collapsed !== undefined && size === collapsed;
  };
  const round = (size: number) => onGrid(size, precision());
  /** Holds a size within the limits; a size below min becomes the collapsed size when it reaches it. */
  const fit = (size: number) => {
    const collapsed = collapsedSize();
    if (collapsed !== undefined && size <= collapsed) return collapsed;
    return round(clamp(size, min(), max()));
  };
  const signOf = (el: Element | null | undefined) => {
    const end = (options.edge?.() ?? 'end') === 'end';
    return axis() === 'x' && isRTL(el) ? (end ? -1 : 1) : end ? 1 : -1;
  };

  const write = (size: number, reason: ResizeReason, event?: Event, force = false) => {
    if (!force && sizeOf() === size) return false;
    const details = detailsOf(reason, event);
    return options.set ? options.set(size, details) : (store.set({ [options.key]: size } as Partial<S>), true);
  };
  const save = (size: number) => {
    const storage = options.storage;
    if (!storage) return;
    if (size === options.defaultSize?.()) storage.remove();
    else storage.set(String(size));
  };
  // A controlled host renders the new size later than `write` returns: commits and announcements take the size that
  // was written, never the store's, which still holds the old one (XG-08).
  const commit = (size: number, reason: ResizeReason, event?: Event) => {
    save(size);
    options.onCommit?.(size, detailsOf(reason, event));
  };
  const say = (type: ResizeMessageType, size: number) => announce(messages()[type]({ label: label(), size }));
  const setDragging = (on: boolean) => {
    dragging = on;
    if (options.dragging) store.set({ [options.dragging]: on } as Partial<S>);
  };

  // The storage the edge follows: another tab's or window's change moves it. Re-read by `refresh` when the host swaps it.
  let watched: ValueStorage | undefined;
  let unwatch: (() => void) | undefined;
  const watch = () => {
    const storage = options.storage;
    if (storage === watched) return;
    unwatch?.();
    watched = storage;
    unwatch = storage?.subscribe((raw) => {
      if (dragging) return;
      const saved = raw === null ? options.defaultSize?.() : Number(raw);
      if (saved !== undefined && Number.isFinite(saved)) write(fit(saved), 'storage-sync');
    });
  };
  watch();
  context.onDestroy(() => {
    unwatch?.();
    unwatch = undefined;
  });

  // Snap points as the edge can hold them: in the limits and on the precision grid, so a point between two grid
  // steps never traps the keys (XG-08).
  const snapPoints = () => [...new Set((options.snap?.() ?? []).map((point) => fit(point)))];
  // A key step that would cross a snap point stops on it.
  const stepTo = (from: number, delta: number) => {
    const to = from + delta;
    const crossed = snapPoints().filter((point) => (delta > 0 ? point > from && point < to : point < from && point > to));
    if (!crossed.length) return to;
    return delta > 0 ? Math.min(...crossed) : Math.max(...crossed);
  };
  // A drag lands on a snap point within `snapDistance` screen pixels.
  const snapDrag = (size: number) => {
    const reach = (options.snapDistance?.() ?? ACC_RESIZE_SNAP) / scale();
    let best: number | undefined;
    for (const point of snapPoints()) {
      if (Math.abs(point - size) <= reach && (best === undefined || Math.abs(point - size) < Math.abs(best - size))) best = point;
    }
    return best ?? size;
  };

  const api: Resize<S> = {
    size: sizeOf,
    collapsed: (state) => isCollapsed(sizeOf(state)),
    isDragging: () => dragging,
    resizeTo(size, init = {}) {
      const reason = init.reason ?? 'imperative';
      const done = write(fit(size), reason, init.event);
      if (reason !== 'collapse' && reason !== 'expand' && reason !== 'reset') restoreTo = undefined;
      return done;
    },
    reset(event) {
      const target = options.defaultSize?.();
      if (target === undefined) return false;
      const before = sizeOf();
      const next = fit(target);
      if (!write(next, 'reset', event)) return false;
      restoreTo = before;
      commit(next, 'reset', event);
      say('reset', next);
      return true;
    },
    toggle(event) {
      const size = sizeOf();
      const collapsed = collapsedSize();
      if (collapsed !== undefined && options.enterCollapses?.() !== false) {
        if (isCollapsed(size)) {
          const back = fit(restoreTo !== undefined && restoreTo !== collapsed ? restoreTo : (options.defaultSize?.() ?? min()));
          if (!write(back, 'expand', event)) return false;
          restoreTo = undefined;
          commit(back, 'expand', event);
          say('expanded', back);
          return true;
        }
        if (!write(collapsed, 'collapse', event)) return false;
        restoreTo = size;
        commit(collapsed, 'collapse', event);
        say('collapsed', collapsed);
        return true;
      }
      const target = options.defaultSize?.();
      if (target !== undefined && fit(target) !== size) return api.reset(event);
      if (restoreTo === undefined || options.enterRestores?.() === false) return false;
      const back = fit(restoreTo);
      restoreTo = undefined;
      if (!write(back, 'expand', event)) return false;
      commit(back, 'expand', event);
      return true;
    },
    savedSize() {
      const raw = options.storage?.get();
      if (raw === null || raw === undefined || raw === '') return undefined;
      const saved = Number(raw);
      return Number.isFinite(saved) ? fit(saved) : undefined;
    },
    refresh: watch,
    keydown(event, el) {
      if (options.disabled?.() || isComposing(event) || hasCommandKey(event) || event.defaultPrevented) return false;
      const target = el ?? (event.currentTarget instanceof Element ? event.currentTarget : (event.target as Element | null));
      const size = sizeOf();
      const collapsed = collapsedSize();
      let next: number | undefined;
      let reason: ResizeReason = 'keyboard-move';
      if (event.key === 'Enter') {
        event.preventDefault();
        api.toggle(event);
        return true;
      }
      if (event.key === 'Home') next = collapsed ?? min();
      else if (event.key === 'End') next = max();
      else {
        const direction = ARROWS[event.key];
        if (!direction) return false;
        const physical = axis() === 'x' ? direction[0] : direction[1];
        if (!physical) return false;
        const grow = physical * signOf(target);
        const by = event.shiftKey ? (options.largeStep?.() ?? step() * 4) : step();
        if (collapsed !== undefined && isCollapsed(size)) {
          next = grow > 0 ? min() : collapsed;
          reason = 'expand';
        } else if (collapsed !== undefined && grow < 0 && size <= min()) {
          next = collapsed;
          reason = 'collapse';
        } else {
          next = clamp(stepTo(size, grow * by), min(), max());
        }
      }
      event.preventDefault();
      if (next === undefined) return true;
      if (reason === 'collapse') restoreTo = size;
      const to = fit(next);
      if (write(to, reason, event)) {
        if (reason === 'keyboard-move') restoreTo = undefined;
        commit(to, reason, event);
      }
      return true;
    },
    pointerdown(event, el) {
      if (options.disabled?.() || !session.accepts(event)) return;
      event.preventDefault();
      options.feedback?.prime?.();
      const from = sizeOf();
      const sign = signOf(el);
      const source = detailsOf('drag', event).source;
      const target = options.target ?? 'edge';
      let release: (() => void) | undefined;
      let moved = false;
      // The last size the drag wrote: a controlled host may not have rendered it yet when the pointer lifts.
      let last = from;
      session.start(el, event, {
        onStart: () => {
          setDragging(true);
          if (options.holdCursor !== false) {
            release = holdRootStyle(el.ownerDocument, { cursor: RESIZE_EDGE_CURSOR[axis()], 'user-select': 'none' });
          }
          cueOf(options.feedback, { phase: 'trigger', target, source });
        },
        onMove: ({ dx, dy, event: move }) => {
          const delta = (axis() === 'x' ? dx : dy) * sign;
          const raw = snapDrag(from + delta / scale());
          const collapsed = collapsedSize();
          let next: number;
          let previewCollapsed = false;
          if (collapsed !== undefined && raw < min()) {
            const reach = (options.collapseThreshold?.() ?? ((min() - collapsed) * scale()) / 2) / scale();
            previewCollapsed = raw <= min() - reach;
            next = previewCollapsed ? collapsed : min();
          } else next = fit(raw);
          options.onDragPreview?.({
            size: round(clamp(raw, collapsed ?? min(), max())),
            collapsed: previewCollapsed,
          });
          if (next !== last && write(next, 'drag', move, true)) {
            moved = true;
            last = next;
          }
        },
        onEnd: (end, { canceled }) => {
          release?.();
          setDragging(false);
          options.onDragPreview?.(null);
          if (canceled) {
            write(from, 'drag', end, moved);
            cueOf(options.feedback, { phase: 'cancel', target, source });
            return;
          }
          if (!moved) return;
          if (isCollapsed(last)) restoreTo = from;
          else restoreTo = undefined;
          commit(last, 'drag', end);
          cueOf(options.feedback, { phase: 'rest', target, source });
        },
      });
    },
    dblclick(event) {
      if (options.disabled?.()) return;
      event.preventDefault();
      api.reset(event);
    },
    cancel() {
      session.cancel();
    },
    separatorAttrs(state) {
      const size = sizeOf(state);
      const collapsed = collapsedSize();
      const disabled = options.disabled?.() ?? false;
      return {
        role: 'separator',
        tabindex: '0',
        'aria-orientation': axis() === 'x' ? 'vertical' : 'horizontal',
        'aria-valuenow': String(size),
        'aria-valuemin': String(collapsed ?? min()),
        'aria-valuemax': String(max()),
        'aria-valuetext': options.valueText?.(size),
        'aria-disabled': disabled ? 'true' : undefined,
        'data-sdk-resize': options.edge?.() ?? 'end',
        'data-dragging': flagAttr(options.dragging ? !!state[options.dragging] : dragging),
        'data-collapsed': flagAttr(isCollapsed(size)),
        style: { cursor: disabled ? undefined : RESIZE_EDGE_CURSOR[axis()], 'touch-action': 'none', 'user-select': 'none' },
      };
    },
  };
  return api;
}
