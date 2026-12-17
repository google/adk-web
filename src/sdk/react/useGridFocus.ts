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

import {
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefCallback,
} from 'react';
import { createStore } from '../core/kernel/store.ts';
import { reducedMotionOf, type Feedback } from '../core/kernel/feedback.ts';
import {
  byCell,
  createGridFocus,
  type GridCell,
  type GridFocus,
  type GridMove,
  type GridMoveDetails,
  type GridWrap,
} from '../core/focus/gridFocus.ts';
import { managedRef, setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

type ActiveState = { active: GridCell | null };

export interface UseGridFocusOptions {
  rows: number;
  cols: number;
  /** Rows Page Up and Page Down move. Defaults to 10. */
  pageSize?: number;
  exists?: (cell: GridCell) => boolean;
  disabled?: (cell: GridCell) => boolean;
  /** Defaults to true: arrows skip disabled cells. */
  skipDisabled?: boolean;
  wrap?: GridWrap;
  homeEnd?: 'row' | 'grid';
  reveal?: (cell: GridCell) => void;
  scroll?: boolean;
  feedback?: Feedback;
  skipKey?: (event: KeyboardEvent) => boolean;
  /** The active cell when the app controls it (pass `null` before the grid is entered). */
  active?: GridCell | null;
  defaultActive?: GridCell | null;
  /** Hears every move before it lands; `details.cancel()` refuses it. Report-only when `active` is controlled. */
  onActiveChange?: (cell: GridCell, details: GridMoveDetails) => void;
  /** Hears each key move, edges included. */
  onKeyMove?: (move: GridMove, event: KeyboardEvent) => void;
}

type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };
type RefEntry = { callback: RefCallback<HTMLElement>; user: Ref<HTMLElement> | undefined };

export interface UseGridFocusResult {
  /**
   * Props for one cell: `tabIndex`, `onKeyDown`, `onPointerDown`, `data-active` and a stable ref. Pass `id` when the
   * cell's content moves between places (keyed by item); it defaults to the place. A `tabIndex` you pass wins.
   */
  cellProps(cell: GridCell, user?: UserProps, id?: string): Record<string, unknown> & { tabIndex: number; ref: RefCallback<HTMLElement> };
  /** The active cell. */
  active: GridCell | null;
  focus(cell: GridCell): boolean;
  grid: GridFocus<ActiveState>;
}

function createKit(initial: UseGridFocusOptions) {
  let options = initial;
  const store = createStore<ActiveState>({ active: initial.active ?? initial.defaultActive ?? null });
  const destroyers: (() => void)[] = [];
  const places = new Map<string, GridCell>();
  const refs = new Map<string, RefEntry>();
  // Elements bound per id, so an id no cell renders any more drops its place and ref (rows that come and go).
  const boundCount = new Map<string, number>();
  const grid = createGridFocus<ActiveState>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'active',
      rows: () => options.rows,
      cols: () => options.cols,
      pageSize: () => options.pageSize ?? 10,
      exists: (cell) => options.exists?.(cell) ?? true,
      disabled: (cell) => options.disabled?.(cell) ?? false,
      skipDisabled: () => options.skipDisabled ?? true,
      wrap: () => options.wrap ?? 'none',
      homeEnd: () => options.homeEnd ?? 'row',
      reveal: (cell) => options.reveal?.(cell),
      get scroll() {
        return options.scroll;
      },
      feedback: { reducedMotion: () => reducedMotionOf(options.feedback) },
      skipKey: (event) => options.skipKey?.(event) ?? false,
      controlled: () => options.active !== undefined,
      onMove: (cell, details) => options.onActiveChange?.(cell, details),
    },
  );
  return {
    store,
    grid,
    setOptions(next: UseGridFocusOptions) {
      options = next;
      if (next.active !== undefined && !byCell.same(store.get().active, next.active)) store.set({ active: next.active });
    },
    options: () => options,
    refFor(id: string, cell: GridCell, user: Ref<HTMLElement> | undefined) {
      places.set(id, cell);
      let entry = refs.get(id);
      if (!entry) {
        const created: RefEntry = {
          user,
          // `managedRef`: a forwarder that passes null (the kit Tooltip) still unbinds the cell (review XG-05).
          callback: managedRef<HTMLElement>((el) => {
            // The last place stays readable after the id leaves, so recovery knows where the focused row was.
            let last = places.get(id) ?? cell;
            const leave = grid.bind(el, () => {
              const place = places.get(id);
              if (place) last = place;
              return last;
            });
            boundCount.set(id, (boundCount.get(id) ?? 0) + 1);
            const attached = created.user;
            const cleanup = setRef(attached, el);
            return () => {
              leave();
              if (cleanup) cleanup();
              else setRef(attached, null);
              const left = (boundCount.get(id) ?? 1) - 1;
              if (left > 0) {
                boundCount.set(id, left);
                return;
              }
              boundCount.delete(id);
              queueMicrotask(() => {
                if (boundCount.has(id) || refs.get(id) !== created) return;
                refs.delete(id);
                places.delete(id);
              });
            };
          }),
        };
        entry = created;
        refs.set(id, entry);
      }
      entry.user = user;
      return entry.callback;
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * Grid focus without a primitive: one Tab stop for a grid of cells, arrows by row and column, Home, End, Page Up,
 * Page Down, RTL, disabled and missing cells, virtual rows through `reveal`, and the active cell kept when the
 * focused row leaves. For a full component, call `createGridFocus` in a primitive's `api` instead.
 */
export function useGridFocus(options: UseGridFocusOptions): UseGridFocusResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
    kit.grid.check();
  });
  const stored = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().active, () => kit.store.get().active);
  // A controlled value shows in the same render.
  const active = options.active !== undefined ? options.active : stored;
  useDestroyOnUnmount(kit.destroy);

  const cellProps: UseGridFocusResult['cellProps'] = (cell, user, id = byCell.key(cell)) => {
    const { ref: userRef, ...rest } = user ?? {};
    const state: ActiveState = { active };
    const ours = {
      tabIndex: kit.grid.tabIndex(state, cell),
      'data-active': kit.grid.isActive(state, cell) ? '' : undefined,
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
        const move = kit.grid.keydown(event.nativeEvent, event.target as HTMLElement);
        // A handled key reaches React handlers above as handled (review XF-10).
        syncSynthetic(event);
        if (move) kit.options().onKeyMove?.(move, event.nativeEvent);
      },
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget && event.currentTarget.contains(event.target as Node) && event.target instanceof HTMLElement && event.target.closest('button, a[href], input, select, textarea, [contenteditable="true"]')) return;
        kit.grid.pointerdown(event.nativeEvent, cell);
        syncSynthetic(event);
      },
    };
    return { ...mergeProps(ours, rest), ref: kit.refFor(id, cell, userRef) };
  };

  return { cellProps, active, focus: (cell) => kit.grid.focus(cell), grid: kit.grid };
}
