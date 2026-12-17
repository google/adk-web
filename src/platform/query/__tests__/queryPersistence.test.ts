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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { hubKeys } from '../../../hub/index.ts';
import { createAppQueryClient } from '../index.ts';
import {
  PERSIST_DEBOUNCE_MS,
  PERSIST_MAX_AGE_MS,
  PERSIST_MAX_BYTES,
  attachQueryPersistence,
  clearPersistedQueryCache,
  hydrateQueryClient,
  persistenceStorageKey,
  type QueryStorageBackend,
} from '../queryPersistence.ts';

function memoryStorage(): QueryStorageBackend {
  const store = new Map<string, string>();
  return {
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => {
      store.set(k, v);
      return true;
    },
    remove: (k: string) => {
      store.delete(k);
    },
    keys: () => [...store.keys()],
  };
}

describe('queryPersistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips allowlisted queries including signals and eval metadata, and excludes lifecycle Maps and heavy eval payloads', () => {
    const storage = memoryStorage();
    const client = createAppQueryClient();
    const detach = attachQueryPersistence(client, 'http://localhost:8090:1', storage);

    client.setQueryData(hubKeys.session(1), { schema: 'hub-session/v1', signed_in: true });
    client.setQueryData(hubKeys.agentsList.of(1, 'lifecycle'), new Map([['bot', { stage: 'ready' }]]));
    client.setQueryData(hubKeys.signals(1, {}), { schema: 'signals/v1', signals: [] });
    client.setQueryData(hubKeys.evalDatasets('bot'), { schema: 'eval-dataset-list/v1', datasets: [] });
    client.setQueryData(hubKeys.evalExperiments('bot'), []);
    client.setQueryData(hubKeys.evalMetrics('bot'), { schema: 'eval-metric-list/v1', metrics: [] });
    client.setQueryData(hubKeys.evalRuns('bot'), { schema: 'eval-runs-list/v1', runs: [] });
    client.setQueryData(hubKeys.evalDataset('bot', 'basic'), { schema: 'eval-dataset-show/v1', dataset: {} });

    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS + 10);

    const restored = createAppQueryClient();
    expect(hydrateQueryClient(restored, 'http://localhost:8090:1', storage)).toBe(true);
    expect(restored.getQueryData(hubKeys.session(1))).toEqual({ schema: 'hub-session/v1', signed_in: true });
    expect(restored.getQueryData(hubKeys.agentsList.of(1, 'lifecycle'))).toBeUndefined();
    expect(restored.getQueryData(hubKeys.signals(1, {}))).toEqual({ schema: 'signals/v1', signals: [] });
    expect(restored.getQueryData(hubKeys.evalDatasets('bot'))).toEqual({ schema: 'eval-dataset-list/v1', datasets: [] });
    expect(restored.getQueryData(hubKeys.evalExperiments('bot'))).toEqual([]);
    expect(restored.getQueryData(hubKeys.evalMetrics('bot'))).toEqual({ schema: 'eval-metric-list/v1', metrics: [] });
    expect(restored.getQueryData(hubKeys.evalRuns('bot'))).toBeUndefined();
    expect(restored.getQueryData(hubKeys.evalDataset('bot', 'basic'))).toBeUndefined();

    detach();
  });

  it('drops expired snapshots past PERSIST_MAX_AGE_MS', () => {
    const storage = memoryStorage();
    const key = persistenceStorageKey('scope-a');
    storage.set(
      key,
      JSON.stringify({
        savedAt: Date.now() - PERSIST_MAX_AGE_MS - 1_000,
        state: { mutations: [], queries: [] },
      }),
    );

    const client = createAppQueryClient();
    expect(hydrateQueryClient(client, 'scope-a', storage)).toBe(false);
    expect(storage.get(key)).toBeNull();
  });

  it('skips payloads exceeding PERSIST_MAX_BYTES and survives storage exceptions', () => {
    const storage = memoryStorage();
    const oversizedClient = createAppQueryClient();
    const detachBig = attachQueryPersistence(oversizedClient, 'big', storage);
    oversizedClient.setQueryData(hubKeys.info(1), { blob: 'x'.repeat(PERSIST_MAX_BYTES + 100) });
    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS + 10);
    expect(storage.get(persistenceStorageKey('big'))).toBeNull();
    detachBig();

    const throwingStorage: QueryStorageBackend = {
      ...memoryStorage(),
      set: () => {
        throw new DOMException('QuotaExceededError');
      },
    };
    const qClient = new QueryClient();
    const detachErr = attachQueryPersistence(qClient, 'err', throwingStorage);
    qClient.setQueryData(hubKeys.session(1), { ok: true });
    expect(() => vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS + 10)).not.toThrow();
    detachErr();
  });

  it('clears persisted keys for a specific scope', () => {
    const storage = memoryStorage();
    storage.set(persistenceStorageKey('s1'), '{"savedAt":0,"state":{"queries":[]}}');
    storage.set(persistenceStorageKey('s2'), '{"savedAt":0,"state":{"queries":[]}}');

    clearPersistedQueryCache('s1', storage);
    expect(storage.get(persistenceStorageKey('s1'))).toBeNull();
    expect(storage.get(persistenceStorageKey('s2'))).not.toBeNull();

    clearPersistedQueryCache(undefined, storage);
    expect(storage.get(persistenceStorageKey('s2'))).toBeNull();
  });
});
