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
 * Deep module for browser-persisted UI state backed by `localStorage` or `sessionStorage`.
 * Handles quota/private-browsing/parse errors, referentially stable snapshots for
 * `useSyncExternalStore`, same-tab listener notifications, and cross-tab sync.
 *
 * The `local` and `session` kinds read and write through the SDK's storage family
 * (`createLocalStorage`, `createSessionStorage` in `src/sdk/core/preferences/storage.ts`), which never throws and
 * shares one `storage` listener per window. Two stores on one key, or a store and a `webStorage.ts` writer, hear each
 * other on the page too. Keys and stored strings are unchanged. A custom storage getter keeps its own listener.
 */
import { useSyncExternalStore } from 'react';
import { createLocalStorage, createSessionStorage, type ValueStorage } from '../../sdk/core/preferences/storage.ts';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

type StoredStateStorage = 'local' | 'session' | (() => StorageLike | null | undefined);

export interface StoredStateOptions<T> {
  /** Key in Web Storage. */
  key: string;
  /** Fallback value used when storage is empty, inaccessible, or fails parsing/validation. */
  defaultValue: T;
  /** Backing storage backend: `'local'` (default), `'session'`, or a custom getter. */
  storage?: StoredStateStorage;
  /** Custom raw-string parser. Return `undefined` to fall back to `defaultValue`. */
  parse?: (raw: string) => T | undefined;
  /** Custom value serializer. Return `null` to remove the key from storage. */
  serialize?: (value: T) => string | null;
  /** Optional runtime type guard applied to JSON-parsed values when `parse` is not provided. */
  validate?: (value: unknown) => value is T;
}

export interface StoredState<T> {
  readonly key: string;
  get: () => T;
  set: (next: T | ((prev: T) => T)) => void;
  reset: () => void;
  reload: () => void;
  subscribe: (listener: () => void) => () => void;
  useValue: () => T;
}

const resetRegistry = new Set<() => void>();

/** Resets every `createStoredState` instance back to its default value (for deterministic tests). */
export function resetAllStoredStates(): void {
  for (const reset of resetRegistry) {
    reset();
  }
}

function getWebStorage(kind: 'local' | 'session'): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function createStoredState<T>(options: StoredStateOptions<T>): StoredState<T> {
  const { key, defaultValue, parse, serialize, validate } = options;
  const storageOption: StoredStateStorage = options.storage ?? 'local';
  // The SDK storage for the two built-in kinds; null for a custom getter.
  const item: ValueStorage | null =
    storageOption === 'local' ? createLocalStorage(key) : storageOption === 'session' ? createSessionStorage(key) : null;

  const resolveStorage = (): StorageLike | null => {
    try {
      if (typeof storageOption === 'function') {
        return storageOption() ?? null;
      }
      return getWebStorage(storageOption);
    } catch {
      return null;
    }
  };

  const readRaw = (): { ok: true; raw: string | null } | { ok: false } => {
    // Blocked storage reads null; after a refused write, the value kept in page memory.
    if (item) return { ok: true, raw: item.get() };
    const store = resolveStorage();
    if (!store) return { ok: false };
    try {
      return { ok: true, raw: store.getItem(key) };
    } catch {
      return { ok: false };
    }
  };

  const parseRaw = (raw: string | null): T => {
    if (raw === null) return defaultValue;
    try {
      if (parse) {
        const parsed = parse(raw);
        return parsed === undefined ? defaultValue : parsed;
      }
      const parsed: unknown = JSON.parse(raw);
      if (validate && !validate(parsed)) return defaultValue;
      return parsed as T;
    } catch {
      return defaultValue;
    }
  };

  const serializeValue = (value: T): string | null => {
    if (serialize) return serialize(value);
    return JSON.stringify(value);
  };

  const listeners = new Set<() => void>();
  let hasSnapshot = false;
  let cachedValue: T = defaultValue;
  let lastRaw: string | null = null;
  let dirtyInMemory = false;

  const emit = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  const get = (): T => {
    const read = readRaw();
    if (!read.ok) {
      return hasSnapshot ? cachedValue : defaultValue;
    }
    if (hasSnapshot && read.raw === lastRaw) {
      return cachedValue;
    }
    cachedValue = parseRaw(read.raw);
    lastRaw = read.raw;
    hasSnapshot = true;
    dirtyInMemory = false;
    return cachedValue;
  };

  const set = (next: T | ((prev: T) => T)): void => {
    const prev = get();
    const resolved = typeof next === 'function' ? (next as (current: T) => T)(prev) : next;
    cachedValue = resolved;
    hasSnapshot = true;

    let serialized: string | null;
    try {
      serialized = serializeValue(resolved);
    } catch {
      dirtyInMemory = true;
      emit();
      return;
    }

    if (item) {
      // Set first, so the storage's own echo of this write is recognized and ignored.
      lastRaw = serialized;
      const ok = serialized === null ? item.remove() : item.set(serialized);
      // Refused (quota, private mode): the value holds in memory for this visit.
      dirtyInMemory = !ok;
      emit();
      return;
    }

    const store = resolveStorage();
    if (!store) {
      dirtyInMemory = true;
      emit();
      return;
    }

    try {
      if (serialized === null) {
        store.removeItem(key);
      } else {
        store.setItem(key, serialized);
      }
      lastRaw = serialized;
      dirtyInMemory = false;
    } catch {
      // QuotaExceededError or private-browsing storage block: keep value in memory for this visit.
      dirtyInMemory = true;
    }
    emit();
  };

  const reset = (): void => {
    cachedValue = defaultValue;
    hasSnapshot = true;
    if (item) {
      lastRaw = null;
      dirtyInMemory = !item.remove();
      emit();
      return;
    }
    const store = resolveStorage();
    if (store) {
      try {
        store.removeItem(key);
        lastRaw = null;
        dirtyInMemory = false;
      } catch {
        dirtyInMemory = true;
      }
    } else {
      dirtyInMemory = true;
    }
    emit();
  };

  const reload = (): void => {
    hasSnapshot = false;
    dirtyInMemory = false;
    get();
    emit();
  };

  const onStorageEvent = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== key) return;
    const target = resolveStorage();
    if (storageOption === 'local') {
      if (event.storageArea != null && target != null && event.storageArea !== target) return;
    } else {
      if (event.storageArea == null || target == null || event.storageArea !== target) return;
    }

    const prev = hasSnapshot ? cachedValue : defaultValue;
    if (event.key === key) {
      const read = readRaw();
      const storageRaw = read.ok ? read.raw : null;
      if (read.ok && storageRaw === event.newValue) {
        cachedValue = parseRaw(storageRaw);
        lastRaw = storageRaw;
        hasSnapshot = true;
        dirtyInMemory = false;
      } else {
        // Handle synthetic StorageEvents in tests where `newValue` is supplied directly.
        cachedValue = parseRaw(event.newValue);
        lastRaw = storageRaw;
        hasSnapshot = true;
        dirtyInMemory = true;
      }
    } else {
      hasSnapshot = false;
      dirtyInMemory = false;
      get();
    }

    if (!Object.is(cachedValue, prev) || dirtyInMemory) {
      emit();
    }
  };

  // Another tab, or another writer of this key on the page, changed the value.
  const onItemChange = (raw: string | null): void => {
    if (hasSnapshot && raw === lastRaw) return;
    const prev = hasSnapshot ? cachedValue : defaultValue;
    cachedValue = parseRaw(raw);
    lastRaw = raw;
    hasSnapshot = true;
    dirtyInMemory = false;
    if (!Object.is(cachedValue, prev)) emit();
  };

  let stopWatching: (() => void) | null = null;
  const watch = (): (() => void) | null => {
    if (item) return item.subscribe(onItemChange);
    if (typeof window === 'undefined') return null;
    window.addEventListener('storage', onStorageEvent);
    return () => window.removeEventListener('storage', onStorageEvent);
  };

  const subscribe = (listener: () => void): (() => void) => {
    if (listeners.size === 0) stopWatching = watch();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        stopWatching?.();
        stopWatching = null;
      }
    };
  };

  const getServerSnapshot = (): T => defaultValue;
  const useValue = (): T => useSyncExternalStore(subscribe, get, getServerSnapshot);

  resetRegistry.add(reset);

  return {
    key,
    get,
    set,
    reset,
    reload,
    subscribe,
    useValue,
  };
}
