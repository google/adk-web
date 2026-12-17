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

import { useLayoutEffect, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';
import { createStore } from '../core/kernel/store.ts';
import { ACC_DRAG_SLOP, createDragSession, type BindDragOptions, type DragEnd, type DragSample } from '../core/drag/bindDrag.ts';
import { syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UseDragOptions {
  /** Pointer travel before the drag starts. Defaults to ACC's 6px. */
  threshold?: number;
  hold?: BindDragOptions['hold'];
  cancelOnEscape?: boolean;
  cancelOnBlur?: boolean;
  lock?: boolean;
  /** Whether a press may start a drag now. */
  disabled?: boolean;
  /** Runs once the press passes the threshold; return false to let it go. */
  onStart?: (event: PointerEvent, el: HTMLElement) => boolean | void;
  onMove?: (sample: DragSample) => void;
  /** Runs once a started drag ends, released or canceled. A press that stayed under the threshold is a click: no call. */
  onEnd?: (event: PointerEvent, end: DragEnd) => void;
}

export interface UseDragResult {
  /** Spread on the element that starts the drag. */
  dragProps: { onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void };
  /** Whether a drag runs now (past its threshold). */
  dragging: boolean;
  /** Ends the running drag as canceled. */
  cancel(): void;
}

function createKit(initial: UseDragOptions) {
  let options = initial;
  const destroyers: (() => void)[] = [];
  const store = createStore({ dragging: false });
  const session = createDragSession((cleanup) => destroyers.push(cleanup));
  return {
    store,
    session,
    setOptions(next: UseDragOptions) {
      options = next;
    },
    pointerdown(event: PointerEvent, el: HTMLElement) {
      if (options.disabled || !session.accepts(event)) return;
      session.start(el, event, {
        threshold: options.threshold ?? ACC_DRAG_SLOP,
        hold: options.hold,
        cancelOnEscape: options.cancelOnEscape,
        cancelOnBlur: options.cancelOnBlur,
        lock: options.lock,
        onStart: (start) => {
          const accepted = options.onStart?.(start, el);
          if (accepted === false) return false;
          store.set({ dragging: true });
          return true;
        },
        onMove: (sample) => options.onMove?.(sample),
        onEnd: (end, details) => {
          store.set({ dragging: false });
          // A press that never passed the threshold is a click, not a drag: it ends nothing (XF-11).
          if (details.started) options.onEnd?.(end, details);
        },
      });
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * Follows one pointer drag from an element: a splitter, a scrubber, a card thrown aside. Wraps `bindDrag` with a
 * one-drag session, ACC's 6px threshold, the touch hold, and cancels on Escape, a lost window or a hidden tab.
 */
export function useDrag(options: UseDragOptions = {}): UseDragResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const dragging = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().dragging, () => false);
  useDestroyOnUnmount(kit.destroy);
  return {
    dragProps: {
      // A press the core prevents reaches React handlers above as prevented. Today the core
      // prevents no press (a click must still focus), so this keeps the contract if that ever changes.
      onPointerDown: (event) => {
        kit.pointerdown(event.nativeEvent, event.currentTarget);
        syncSynthetic(event);
      },
    },
    dragging,
    cancel: () => kit.session.cancel(),
  };
}
