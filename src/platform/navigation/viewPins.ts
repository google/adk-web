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

/**
 * Per-view agent pins: each Home and Pick table stores its own pinned agent list
 * (`acc.viewPins` in localStorage), so pinning on Builder Home never changes Manager Home or Traces.
 */
import { useCallback } from 'react';
import { createStoredState } from '../storage/index.ts';

export const ACC_VIEW_PINS_KEY = 'acc.viewPins';

type PinMap = Record<string, readonly string[]>;

const EMPTY_LIST: readonly string[] = [];
const EMPTY_MAP: PinMap = {};

function parseViewPins(raw: string): PinMap {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_MAP;
  const next: PinMap = {};
  for (const [view, list] of Object.entries(parsed)) {
    if (typeof view === 'string' && Array.isArray(list)) {
      next[view] = list.filter((x): x is string => typeof x === 'string' && x.length > 0);
    }
  }
  return next;
}

const serializeViewPins = (next: PinMap): string | null => (Object.keys(next).length ? JSON.stringify(next) : null);

const viewPinsStore = createStoredState<PinMap>({
  key: ACC_VIEW_PINS_KEY,
  defaultValue: EMPTY_MAP,
  parse: parseViewPins,
  serialize: serializeViewPins,
});

export function getAccViewPins(view: string): readonly string[] {
  return viewPinsStore.get()[view] ?? EMPTY_LIST;
}

export function useViewPinList(view: string): readonly string[] {
  const all = viewPinsStore.useValue();
  return all[view] ?? EMPTY_LIST;
}

/** Toggles `agent` in `view`, prepending newly pinned agents so recent pins lead. */
export function toggleAccViewPin(view: string, agent: string): void {
  if (!view || !agent) return;
  viewPinsStore.set((current) => {
    const list = current[view] ?? EMPTY_LIST;
    const nextList = list.includes(agent) ? list.filter((a) => a !== agent) : [agent, ...list];
    const next: PinMap = { ...current };
    if (nextList.length) next[view] = nextList;
    else delete next[view];
    return next;
  });
}

export function clearAccViewPins(): void {
  viewPinsStore.reset();
}

export function reloadAccViewPins(): void {
  viewPinsStore.reload();
}

export function resetViewPinsForTests(): void {
  clearAccViewPins();
}

export function useViewPins(viewId: string): {
  pinned: readonly string[];
  isPinned: (agent: string) => boolean;
  togglePin: (agent: string) => void;
} {
  const pinned = useViewPinList(viewId);
  const isPinned = useCallback((agent: string) => pinned.includes(agent), [pinned]);
  const togglePin = useCallback((agent: string) => toggleAccViewPin(viewId, agent), [viewId]);
  return { pinned, isPinned, togglePin };
}
