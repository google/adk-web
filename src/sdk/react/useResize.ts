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

import { useLayoutEffect, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { createChange, createCommit, type ChangeDetails, type CommitDetails } from '../core/kernel/change.ts';
import { reducedMotionOf, type Feedback } from '../core/kernel/feedback.ts';
import { createStore } from '../core/kernel/store.ts';
import { ACC_RESIZE_SNAP, ACC_RESIZE_STEP, createResize, type Resize, type ResizeAxis, type ResizeDragPreview, type ResizeEdge, type ResizeMessages, type ResizeReason } from '../core/manipulation/resize.ts';
import type { ValueStorage } from '../core/preferences/storage.ts';
import { mergeProps } from './mergeProps.ts';
import { attrsToProps, syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';
import { useStableId } from './useStableId.ts';

type ResizeState = { value: number; dragging: boolean };

export interface UseResizeOptions {
  /** The size, controlled. Pass with `onValueChange`. */
  value?: number;
  /** The first size when nothing is saved. Defaults to `defaultSize`, else `min`. */
  defaultValue?: number;
  /** Every step of a drag, each key, a reset. `details.cancel()` refuses an uncontrolled one. */
  onValueChange?: (size: number, details: ChangeDetails<ResizeReason>) => void;
  /** Once an interaction ends: a drop, a key, a reset. */
  onValueCommit?: (size: number, details: CommitDetails<ResizeReason>) => void;
  /** The edge's accessible name, from a copy file. */
  label: string;
  min: number;
  max: number;
  axis?: ResizeAxis;
  edge?: ResizeEdge;
  step?: number;
  largeStep?: number;
  precision?: number;
  /** Screen pixels per unit (a share's container width). */
  scale?: number | (() => number);
  snap?: readonly number[];
  snapDistance?: number;
  /** Where double-click and Enter go; a column passes a function that measures its fitted width. */
  defaultSize?: number | (() => number | undefined);
  /**
   * Whether a second Enter goes back to the size before the reset (the window splitter's restore). Defaults to true.
   * False: Enter goes to `defaultSize` every time (ACC's product edges, a configurable default).
   */
  enterRestores?: boolean;
  /**
   * Whether Enter collapses and restores when `collapsedSize` is set. Defaults to true. False: Enter resets to
   * `defaultSize` (and expands from collapsed) instead of collapsing.
   */
  enterCollapses?: boolean;
  collapsedSize?: number;
  /** Screen pixels below min a drag goes before it collapses. */
  collapseThreshold?: number;
  /** Live pointer-tracked size and collapse-threshold state while dragging, and null once the drag ends. */
  onDragPreview?: (preview: ResizeDragPreview | null) => void;
  storage?: ValueStorage;
  valueText?: (size: number) => string | undefined;
  disabled?: boolean;
  holdCursor?: boolean;
  messages?: Partial<ResizeMessages>;
  feedback?: Feedback;
  /** The edge's id. Defaults to a stable generated one. */
  id?: string;
}

export interface UseResizeResult {
  size: number;
  collapsed: boolean;
  /** True while a pointer drags: hosts drop their width tween so the pane follows 1:1. */
  dragging: boolean;
  /** Props for the edge element: `role="separator"`, its values and name, the cursor, pointer and keys. */
  separatorProps(user?: Record<string, unknown>): Record<string, unknown>;
  setSize(size: number): void;
  reset(): void;
  /** Enter's action: collapse and restore, or the default and back. */
  toggle(): void;
  resize: Resize<ResizeState>;
}

const read = <T,>(value: T | (() => T)) => (typeof value === 'function' ? (value as () => T)() : value);

function createKit(initial: UseResizeOptions) {
  let options = initial;
  const fresh = () => options;
  const store = createStore<ResizeState>({ value: initial.value ?? initial.min, dragging: false });
  const destroyers: (() => void)[] = [];
  const context = { store, onDestroy: (cleanup: () => void) => void destroyers.push(cleanup) };
  const change = createChange<UseResizeOptions, ResizeState>({ store, options: fresh, isControlled: (key) => key === 'value' && options.value !== undefined });
  const commit = createCommit<UseResizeOptions, ResizeState>({ store, options: fresh });
  const resize = createResize(context, {
    key: 'value',
    dragging: 'dragging',
    set: (size, details) => change('value', size, details),
    onCommit: (size, details) => commit('value', size, details),
    axis: () => options.axis ?? 'x',
    edge: () => options.edge ?? 'end',
    min: () => options.min,
    max: () => options.max,
    step: () => options.step ?? ACC_RESIZE_STEP,
    largeStep: () => options.largeStep ?? (options.step ?? ACC_RESIZE_STEP) * 4,
    // Read on each use, so options changed after mount apply (XG-14).
    get precision() {
      return options.precision;
    },
    scale: () => (options.scale === undefined ? 1 : read(options.scale)),
    snap: () => options.snap ?? [],
    snapDistance: () => options.snapDistance ?? ACC_RESIZE_SNAP,
    defaultSize: () => (options.defaultSize === undefined ? undefined : read(options.defaultSize)),
    enterRestores: () => options.enterRestores ?? true,
    enterCollapses: () => options.enterCollapses ?? true,
    collapsedSize: () => options.collapsedSize,
    get collapseThreshold() {
      return options.collapseThreshold === undefined ? undefined : () => options.collapseThreshold ?? 0;
    },
    onDragPreview: (preview) => options.onDragPreview?.(preview),
    get storage() {
      return options.storage;
    },
    label: () => options.label,
    valueText: (size) => options.valueText?.(size),
    disabled: () => options.disabled ?? false,
    get holdCursor() {
      return options.holdCursor;
    },
    get messages() {
      return options.messages;
    },
    feedback: {
      cue: (cue) => options.feedback?.cue?.(cue),
      prime: () => options.feedback?.prime?.(),
      reducedMotion: () => reducedMotionOf(options.feedback),
    },
  });
  if (initial.value === undefined) {
    const start = resize.savedSize() ?? initial.defaultValue ?? read(initial.defaultSize ?? initial.min) ?? initial.min;
    store.set({ value: start });
  }
  // The actions keep their identity across renders, so an effect can list them (XG-14).
  const actions = {
    setSize: (next: number) => void resize.resizeTo(next),
    reset: () => void resize.reset(),
    toggle: () => void resize.toggle(),
  };
  return {
    store,
    resize,
    actions,
    setOptions(next: UseResizeOptions) {
      const storageChanged = next.storage !== options.storage;
      options = next;
      if (next.value !== undefined && store.get().value !== next.value) store.set({ value: next.value });
      if (storageChanged) resize.refresh();
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * A resize edge without a primitive: ACC's splitters (a panel's edge, the nav rail's edge, the canvas gutter, a table
 * column, a split view) as the WAI-ARIA window splitter. Spread `separatorProps()` on the edge element and give it
 * the edge treatment: nothing drawn at rest, on hover or while dragging; a 2px on-surface mark on keyboard focus.
 */
export function useResize(options: UseResizeOptions): UseResizeResult {
  const [kit] = useState(() => createKit(options));
  const id = useStableId(options.id, 'sdk-resize');
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useDestroyOnUnmount(kit.destroy);
  // The size within this render's limits (the kit hears new options only after the render): a stored size past them
  // shows at the nearest one, as `createResize` reads it.
  const raw = options.value ?? state.value;
  const max = Math.max(options.min, options.max);
  const size = raw === options.collapsedSize ? raw : Math.min(max, Math.max(options.min, raw));
  const shown = { ...state, value: size };

  return {
    size,
    collapsed: options.collapsedSize !== undefined && size === options.collapsedSize,
    dragging: state.dragging,
    resize: kit.resize,
    setSize: kit.actions.setSize,
    reset: kit.actions.reset,
    toggle: kit.actions.toggle,
    separatorProps(user) {
      const ours = {
        ...attrsToProps(kit.resize.separatorAttrs(shown)),
        // This render's values and limits, not the kit's from the render before.
        'aria-valuenow': String(size),
        'aria-valuemin': String(options.collapsedSize ?? options.min),
        'aria-valuemax': String(max),
        id,
        'aria-label': options.label,
        // What the core took (`preventDefault`) reaches React's event too, so a React handler above sees it (XF-10).
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
          kit.resize.pointerdown(event.nativeEvent, event.currentTarget);
          syncSynthetic(event);
        },
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
          kit.resize.keydown(event.nativeEvent, event.currentTarget);
          syncSynthetic(event);
        },
        onDoubleClick: (event: MouseEvent<HTMLElement>) => {
          kit.resize.dblclick(event.nativeEvent);
          syncSynthetic(event);
        },
      };
      return mergeProps(ours, user);
    },
  };
}
