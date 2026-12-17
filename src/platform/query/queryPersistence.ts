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

import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from '@tanstack/react-query';
import { isPartialAgentsList, type AgentsList } from '../../hub/index.ts';
import { readStored, storedKeys, writeStored } from '../storage/webStorage.ts';

const PERSIST_KEY_PREFIX = 'acc:rq:v1:';
export const PERSIST_MAX_AGE_MS = 5 * 60_000;
export const PERSIST_MAX_BYTES = 1_500_000;
export const PERSIST_DEBOUNCE_MS = 500;

const PERSISTED_HUB_ROOTS = new Set([
  'session',
  'info',
  'sources',
  'fleet-metrics',
  'metrics',
  'signals',
  'eval-datasets',
  'eval-experiments',
  'eval-metrics',
]);

export interface QueryStorageBackend {
  get: (key: string) => string | null;
  set: (key: string, value: string) => boolean | void;
  remove: (key: string) => void;
  keys: () => string[];
}

const sessionBackend: QueryStorageBackend = {
  get: (key) => readStored(key, 'session'),
  set: (key, value) => writeStored(key, value, 'session'),
  remove: (key) => {
    writeStored(key, null, 'session');
  },
  keys: () => storedKeys('session'),
};

interface PersistedSnapshot {
  savedAt: number;
  state: DehydratedState;
}

export function persistenceStorageKey(scope: string): string {
  return `${PERSIST_KEY_PREFIX}${scope}`;
}

function isPersistableQuery(query: Query): boolean {
  if (query.state.status !== 'success') return false;
  const data = query.state.data;
  if (data === undefined || data instanceof Map || data instanceof Set) return false;
  const key = query.queryKey;
  const ns = key[0];
  if (ns === 'adk') {
    return key[1] === 'hub-extensions' || key[1] === 'extensions';
  }
  if (ns !== 'hub' || typeof key[1] !== 'string') return false;
  if (key[1] === 'agents-list') {
    if (key[3] === 'lifecycle') return false;
    return !isPartialAgentsList(data as AgentsList);
  }
  if (key[1] === 'agents') {
    return key[3] === 'panels' || key[3] === 'tabs';
  }
  if (key[1] === 'extensions') {
    return key[3] === 'bindings' || key[3] === 'pages';
  }
  return PERSISTED_HUB_ROOTS.has(key[1]);
}

function readSnapshot(storage: QueryStorageBackend, key: string): PersistedSnapshot | null {
  try {
    const raw = storage.get(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Partial<PersistedSnapshot>;
    if (typeof rec.savedAt !== 'number' || !rec.state || typeof rec.state !== 'object') return null;
    return rec as PersistedSnapshot;
  } catch {
    return null;
  }
}

/** Rehydrates allowlisted query cache entries from `sessionStorage` when fresh enough. */
export function hydrateQueryClient(
  queryClient: QueryClient,
  scope: string,
  storage: QueryStorageBackend = sessionBackend,
): boolean {
  const key = persistenceStorageKey(scope);
  const snapshot = readSnapshot(storage, key);
  if (!snapshot) {
    storage.remove(key);
    return false;
  }
  const age = Date.now() - snapshot.savedAt;
  if (age < 0 || age > PERSIST_MAX_AGE_MS) {
    storage.remove(key);
    return false;
  }
  try {
    hydrate(queryClient, snapshot.state);
    return true;
  } catch {
    storage.remove(key);
    return false;
  }
}

/** Writes allowlisted query cache entries on settle (debounced) and flushes before page unload. */
export function attachQueryPersistence(
  queryClient: QueryClient,
  scope: string,
  storage: QueryStorageBackend = sessionBackend,
): () => void {
  const key = persistenceStorageKey(scope);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    try {
      const state = dehydrate(queryClient, { shouldDehydrateQuery: isPersistableQuery });
      if (!state.queries.length) return;
      const serialized = JSON.stringify({ savedAt: Date.now(), state });
      if (serialized.length > PERSIST_MAX_BYTES) return;
      storage.set(key, serialized);
    } catch {
      // Ignore QuotaExceededError or non-serializable transient values.
    }
  };

  const scheduleFlush = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, PERSIST_DEBOUNCE_MS);
  };

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success' && isPersistableQuery(event.query)) {
      scheduleFlush();
    } else if (event.type === 'removed' && isPersistableQuery(event.query)) {
      scheduleFlush();
    }
  });

  const onHide = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flush();
  };
  const onPageHide = () => flush();
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide);

  return () => {
    if (timer !== undefined) clearTimeout(timer);
    unsubscribe();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide);
  };
}

/** Clears persisted TanStack Query snapshots for `scope` (or all ACC scopes when omitted). */
export function clearPersistedQueryCache(scope?: string, storage: QueryStorageBackend = sessionBackend): void {
  try {
    if (scope !== undefined) {
      storage.remove(persistenceStorageKey(scope));
      return;
    }
    for (const k of storage.keys()) {
      if (k.startsWith(PERSIST_KEY_PREFIX)) storage.remove(k);
    }
  } catch {
    // Ignore storage access failures.
  }
}
