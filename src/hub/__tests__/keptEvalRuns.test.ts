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
import type { EvalRunListDoc } from '../types.ts';
import { KEPT_MAX_AGE_MS, KEPT_MAX_ENTRIES, clearKeptEvalRuns, forgetKeptEvalRunsDb, loadKeptEvalRuns, saveKeptEvalRuns, stopKeptEvalRuns } from '../keptEvalRuns.ts';
import { fakeIndexedDb, type FakeIndexedDb } from './fakeIndexedDb.ts';

const doc = (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [{ run_id: 'r1' }] }) as unknown as EvalRunListDoc;
const ann = { origin: 'https://hub.example', email: 'ann@example.com' };
const bob = { ...ann, email: 'bob@example.com' };

let idb: FakeIndexedDb;
beforeEach(() => {
  idb = fakeIndexedDb();
  vi.stubGlobal('indexedDB', idb);
  forgetKeptEvalRunsDb();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  forgetKeptEvalRunsDb();
});

describe('kept eval run lists', () => {
  it('give back what was kept for the same person, hub, agent and query', async () => {
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    expect((await loadKeptEvalRuns(ann, 'a'))?.doc).toEqual(doc('a'));
    expect(await loadKeptEvalRuns(ann, 'a', { env: 'prod' })).toBeNull();
    expect(await loadKeptEvalRuns(ann, 'b')).toBeNull();
    expect(await loadKeptEvalRuns({ ...ann, origin: 'https://other.example' }, 'a')).toBeNull();
  });

  it('never give one person another one\'s list, even when the key is forged', async () => {
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    expect(await loadKeptEvalRuns(bob, 'a')).toBeNull();
    const meta = idb.stores.get('eval-runs-meta')!;
    const docs = idb.stores.get('eval-runs')!;
    const forged = JSON.stringify([bob.origin, bob.email, 'a', null]);
    const [row] = [...meta.values()] as { key: string }[];
    meta.set(forged, { ...row, key: forged });
    docs.set(forged, { ...[...docs.values()][0] as object, key: forged });
    expect(await loadKeptEvalRuns(bob, 'a')).toBeNull();
  });

  it('drop an entry older than 7 days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    vi.setSystemTime(Date.now() + KEPT_MAX_AGE_MS + 1000);
    expect(await loadKeptEvalRuns(ann, 'a')).toBeNull();
  });

  it('keep only the newest entries', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 0; i < KEPT_MAX_ENTRIES + 3; i++) {
      vi.setSystemTime(1_000_000 + i * 1000);
      await saveKeptEvalRuns(ann, `agent-${i}`, undefined, doc(`agent-${i}`));
    }
    expect(idb.stores.get('eval-runs')!.size).toBe(KEPT_MAX_ENTRIES);
    expect(idb.stores.get('eval-runs-meta')!.size).toBe(KEPT_MAX_ENTRIES);
    expect(await loadKeptEvalRuns(ann, 'agent-0')).toBeNull();
    expect(await loadKeptEvalRuns(ann, `agent-${KEPT_MAX_ENTRIES + 2}`)).not.toBeNull();
  });

  it('are all dropped by clear', async () => {
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    await clearKeptEvalRuns();
    expect(idb.stores.get('eval-runs')!.size).toBe(0);
    expect(idb.stores.get('eval-runs-meta')!.size).toBe(0);
  });

  it('keep one person per store: a save drops what was kept for another email', async () => {
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    await saveKeptEvalRuns(bob, 'b', undefined, doc('b'));
    expect(await loadKeptEvalRuns(ann, 'a')).toBeNull();
    expect(await loadKeptEvalRuns(bob, 'b')).not.toBeNull();
    expect(idb.stores.get('eval-runs')!.size).toBe(1);
    expect(idb.stores.get('eval-runs-meta')!.size).toBe(1);
  });

  it('save nothing once stopped, as sign-out starts', async () => {
    stopKeptEvalRuns();
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    expect(idb.stores.get('eval-runs')?.size ?? 0).toBe(0);
  });

  it('ignore a stored value that is not an eval-runs-list/v1 document', async () => {
    await saveKeptEvalRuns(ann, 'a', undefined, doc('a'));
    const docs = idb.stores.get('eval-runs')!;
    const [[key, row]] = [...docs.entries()] as [string, { doc: object }][];
    docs.set(key, { ...row, doc: { ...row.doc, schema: 'something/else' } });
    expect(await loadKeptEvalRuns(ann, 'a')).toBeNull();
  });

  it('resolve when a transaction aborts, without keeping anything', async () => {
    const real = fakeIndexedDb();
    vi.stubGlobal('indexedDB', {
      open: (name: string, version?: number) => {
        const request = real.open(name, version);
        const db = (request as unknown as { result: { transaction: (n: string[]) => unknown } }).result;
        db.transaction = () => {
          const tx = { onabort: null as (() => void) | null, objectStore: () => ({ put: () => ({}), getAll: () => ({}), get: () => ({}), delete: () => ({}) }) };
          queueMicrotask(() => tx.onabort?.());
          return tx;
        };
        return request;
      },
    });
    forgetKeptEvalRunsDb();
    await expect(saveKeptEvalRuns(ann, 'a', undefined, doc('a'))).resolves.toBeUndefined();
    expect(await loadKeptEvalRuns(ann, 'a')).toBeNull();
  });

  it('do nothing, and never throw, when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    forgetKeptEvalRunsDb();
    await expect(saveKeptEvalRuns(ann, 'a', undefined, doc('a'))).resolves.toBeUndefined();
    expect(await loadKeptEvalRuns(ann, 'a')).toBeNull();
    await expect(clearKeptEvalRuns()).resolves.toBeUndefined();
  });
});
