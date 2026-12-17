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

// The tab's pin: sessionStorage, so each tab has its own and a reload keeps it.
import { useSyncExternalStore } from 'react';
import { track } from '../playground/track.ts';
import { createStoredState, type StorageLike } from '../storage/index.ts';

const KEY = 'acc.follow.pin';

export interface PinStore {
  subscribe(listener: () => void): () => void;
  get(): boolean;
  set(pinned: boolean): void;
}

export function createPinStore(storage: () => StorageLike | undefined): PinStore {
  const store = createStoredState<boolean>({
    key: KEY,
    defaultValue: false,
    storage,
    parse: (raw) => raw === '1',
    serialize: (pinned) => (pinned ? '1' : null),
  });
  return {
    subscribe: store.subscribe,
    get: store.get,
    set: (pinned) => store.set(pinned),
  };
}

export const pinStore = createPinStore(() => (typeof sessionStorage === 'undefined' ? undefined : sessionStorage));

export const usePinned = (): boolean => useSyncExternalStore(pinStore.subscribe, pinStore.get);

/** A hand pick of an agent, or a `ui` deep link, pins the tab; counted to revisit the default (Q53). */
export function pinImplicitly(source: 'pick' | 'deep_link'): void {
  if (pinStore.get()) return;
  pinStore.set(true);
  track({ type: 'follow_implicit_pin', source });
}
