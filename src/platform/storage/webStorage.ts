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
 * The product's door to Web Storage for a raw string under a known key, on the SDK's storage family
 * (`src/sdk/core/preferences/storage.ts`). Nothing here throws: blocked storage (some private modes, a sandboxed frame)
 * or a full one leaves the value in page memory for the visit, so a click or a render that saves never breaks the page.
 * Keys and stored strings stay exactly as the code wrote them before, so saved choices survive.
 *
 * A typed, validated value with React subscribers belongs in `createStoredState`; a pick from a fixed list in
 * `persistedChoice`. This is for the rest: a width, a JSON blob a feature parses itself, a hand-off between tabs.
 */
import { createLocalStorage, createSessionStorage, type ValueStorage } from '../../sdk/core/preferences/storage.ts';

export type WebStorageKind = 'local' | 'session';

const items = { local: new Map<string, ValueStorage>(), session: new Map<string, ValueStorage>() };

/** The storage under `key` (one shared object per kind and key). `get`, `set`, `remove` and `subscribe` never throw. */
export function storageItem(key: string, kind: WebStorageKind = 'local'): ValueStorage {
  const cache = items[kind];
  let item = cache.get(key);
  if (!item) cache.set(key, (item = kind === 'local' ? createLocalStorage(key) : createSessionStorage(key)));
  return item;
}

/** Forgets a one-time key's storage object (a hand-off key that will never be read again). The stored value stays. */
export function dropStorageItem(key: string, kind: WebStorageKind = 'local'): void {
  items[kind].delete(key);
}

/** The saved string under `key`, or null (also when storage is blocked). */
export const readStored = (key: string, kind: WebStorageKind = 'local'): string | null => storageItem(key, kind).get();

/** Saves `value` under `key`, or removes the key for null. False when the browser refused; the value then lasts for the visit. */
export const writeStored = (key: string, value: string | null, kind: WebStorageKind = 'local'): boolean =>
  value === null ? storageItem(key, kind).remove() : storageItem(key, kind).set(value);

function areaOf(kind: WebStorageKind): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return (kind === 'local' ? window.localStorage : window.sessionStorage) ?? null;
  } catch {
    return null;
  }
}

/** Every key in the store, or none when it is blocked. */
export function storedKeys(kind: WebStorageKind = 'local'): string[] {
  const area = areaOf(kind);
  if (!area) return [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < area.length; i++) {
      const key = area.key(i);
      if (key !== null) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

/** Empties localStorage and sessionStorage (the debug Option+L reset). Blocked storage is left as it is. */
export function clearWebStorage(): void {
  for (const kind of ['local', 'session'] as const) {
    try {
      areaOf(kind)?.clear();
    } catch {
      // Blocked: nothing to clear.
    }
  }
}
