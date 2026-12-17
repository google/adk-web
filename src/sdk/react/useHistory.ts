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

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { InputSource } from '../core/kernel/inputSource.ts';
import { createHistory, type History, type HistoryEntry, type HistoryOptions, type RecordInit, type Restore } from '../core/history/history.ts';

type EventLike = Event | { nativeEvent: Event } | undefined;

export interface UseHistoryResult {
  /** Every entry, oldest first. */
  entries: readonly HistoryEntry[];
  /** How many entries are applied. */
  position: number;
  canUndo: boolean;
  canRedo: boolean;
  /** Steps back over one entry; pass the press's event so the undo reports its source. Returns what did not go back. */
  undo(event?: EventLike): HistoryEntry[];
  redo(event?: EventLike): HistoryEntry[];
  seek(to: number, event?: EventLike): HistoryEntry[];
  undoSource(source: InputSource, event?: EventLike): HistoryEntry[];
  /** Records a change to app state the change bus does not hear (see `createHistory`). */
  record(change: RecordInit, restore: Restore): HistoryEntry | undefined;
  clear(): void;
  /** The core history, once mounted. */
  history: History | null;
}

const NONE: readonly HistoryEntry[] = [];
const nativeOf = (event: EventLike): Event | undefined => (event && 'nativeEvent' in event ? event.nativeEvent : (event as Event | undefined));

// A holder the hook's snapshot reads, so the history can start in a layout effect (a history made during render
// would listen from a render React may throw away) without a state update in the effect.
function createHolder() {
  let current: History | null = null;
  let stopCurrent: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => current,
    set(next: History | null) {
      stopCurrent?.();
      current = next;
      stopCurrent = next ? next.subscribe(emit) : null;
      emit();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * `createHistory` for a component: the entries and position as React state, and undo, redo, seek and `undoSource`.
 * Every option is read when used, so options that change after mount apply. The history records from mount until
 * unmount.
 *
 * ```tsx
 * const history = useHistory({ within: () => panelRef.current });
 * <button disabled={!history.canUndo} onClick={(e) => history.undo(e)}>Undo</button>
 * ```
 */
export function useHistory(options: HistoryOptions = {}): UseHistoryResult {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [holder] = useState(createHolder);
  useLayoutEffect(() => {
    const read = () => latest.current;
    // Every option is a getter over the newest options.
    const live: HistoryOptions = {
      get within() {
        return read().within;
      },
      get keys() {
        return read().keys;
      },
      get coalesce() {
        return read().coalesce;
      },
      get limit() {
        return read().limit;
      },
      get announce() {
        return read().announce;
      },
      get messages() {
        return read().messages;
      },
      get valueText() {
        return read().valueText;
      },
    };
    const history = createHistory(live);
    holder.set(history);
    return () => {
      holder.set(null);
      history.destroy();
    };
  }, [holder]);
  const entries = useSyncExternalStore(holder.subscribe, () => holder.get()?.entries() ?? NONE, () => NONE);
  const position = useSyncExternalStore(holder.subscribe, () => holder.get()?.position() ?? 0, () => 0);
  return {
    entries,
    position,
    // A reverted entry is no step (review XJ-09), the same rule as the history's own flags.
    canUndo: entries.slice(0, position).some((entry) => !entry.reverted),
    canRedo: entries.slice(position).some((entry) => !entry.reverted),
    undo: (event) => holder.get()?.undo(nativeOf(event)) ?? [],
    redo: (event) => holder.get()?.redo(nativeOf(event)) ?? [],
    seek: (to, event) => holder.get()?.seek(to, nativeOf(event)) ?? [],
    undoSource: (source, event) => holder.get()?.undoSource(source, nativeOf(event)) ?? [],
    record: (change, restore) => holder.get()?.record(change, restore),
    clear: () => holder.get()?.clear(),
    history: holder.get(),
  };
}
