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

import { useLayoutEffect, useState, useSyncExternalStore, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createStore } from '../core/kernel/store.ts';
import { createSkim, type Skim, type SkimChangeDetails, type SkimMove } from '../core/focus/skim.ts';
import { syncSynthetic } from './reactProps.ts';

type SkimState = { active: number | null };

export interface UseSkimOptions {
  /** How many buckets the plot has. */
  count: number;
  /** Buckets the skim may land on (a sparkline skips buckets with no value). Defaults to every bucket. */
  defined?: (index: number) => boolean;
  /** `both`: Up and Down step too (Up forward). Defaults to `horizontal`. */
  orientation?: 'horizontal' | 'both';
  /** `last` (the default): keyboard focus starts on the latest bucket. `none`: the first key does. */
  focusStart?: 'last' | 'none';
  /** Escape clears the skim (the default). */
  escape?: boolean;
  /** No skim while true (no data yet). */
  disabled?: boolean;
  /** Hears each change of the active bucket: a host that shows the readout in its own slot. */
  onActiveChange?: (index: number | null, details: SkimChangeDetails) => void;
}

export interface UseSkimResult {
  /** The active bucket, or null. Draw the guideline, the dots and the readout from it. */
  active: number | null;
  /** The pointer is on a bucket (the nearest one the skim may land on becomes active); null clears. */
  point(index: number | null, event?: { nativeEvent: Event } | Event): void;
  /** Clears the skim: the pointer left the plot. */
  leave(): void;
  /** Sets the active bucket from a host's own control. */
  set(index: number | null): void;
  /** The plot's key handler; returns the move, or undefined for a key the skim leaves alone (Enter, for a host). */
  onKeyDown(event: ReactKeyboardEvent<Element>): SkimMove | undefined;
  /** The plot's focus handler: keyboard focus starts on the latest bucket. */
  onFocus(event: ReactFocusEvent<Element>): void;
  /** The plot's blur handler: clears the skim. */
  onBlur(): void;
  skim: Skim<SkimState>;
}

const nativeOf = (event: { nativeEvent: Event } | Event | undefined) => (event && 'nativeEvent' in event ? event.nativeEvent : event);

/**
 * The chart skim in React (`createSkim`): one active bucket, moved by the pointer (`point`, `leave`) and by Left,
 * Right, Home, End and Escape on the plot, which is one focusable image. Spread `onKeyDown`, `onFocus` and `onBlur` on
 * the plot element; call `point` from its pointer handler with the bucket under the pointer.
 */
export function useSkim(options: UseSkimOptions): UseSkimResult {
  const [kit] = useState(() => {
    let latest = options;
    const store = createStore<SkimState>({ active: null });
    const skim = createSkim<SkimState>(
      { store },
      {
        key: 'active',
        count: () => latest.count,
        defined: (index) => latest.defined?.(index) ?? true,
        orientation: () => latest.orientation ?? 'horizontal',
        focusStart: () => latest.focusStart ?? 'last',
        escape: () => latest.escape ?? true,
        enabled: () => !latest.disabled,
        onChange: (index, details) => latest.onActiveChange?.(index, details),
      },
    );
    return {
      store,
      skim,
      setOptions: (next: UseSkimOptions) => {
        latest = next;
      },
    };
  });
  // Handlers read the options of the last commit, like `useRovingFocus`.
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const active = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().active, () => kit.store.get().active);
  const { skim } = kit;
  return {
    active,
    point: (index, event) => skim.point(index, nativeOf(event)),
    leave: () => skim.clear('leave'),
    set: (index) => skim.set(index),
    onKeyDown: (event) => {
      const move = skim.keydown(event.nativeEvent as KeyboardEvent, event.currentTarget);
      syncSynthetic(event);
      return move;
    },
    onFocus: (event) => {
      skim.focus(event.nativeEvent as FocusEvent, event.currentTarget);
    },
    onBlur: () => skim.clear('blur'),
    skim,
  };
}
