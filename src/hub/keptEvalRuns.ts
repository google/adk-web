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
 * The last `/evals/runs` list per agent, kept in IndexedDB so the Eval runs page draws it at once on the next visit while
 * the hub (19 to 26 s on a cold team instance) reads again. An entry is keyed by hub origin, signed-in email, agent and
 * query: another person's entry is never read, sign-out drops them all, an entry older than a week is dropped, and only
 * the newest `KEPT_MAX_ENTRIES` stay. One person per store: a save drops every entry kept for another email. The lists
 * (`DOCS`) and what says whose and how old they are (`META`) sit in two stores, so pruning never reads a list. Every function resolves (never rejects): without IndexedDB nothing is kept.
 */
import type { EvalRunListDoc, ReadQuery } from './types.ts';

export const KEPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const KEPT_MAX_ENTRIES = 20;

const DB_NAME = 'acc-kept-reads';
const DOCS = 'eval-runs';
const META = 'eval-runs-meta';

export interface KeptScope {
  origin: string;
  email: string;
}

interface Meta {
  key: string;
  email: string;
  savedAt: number;
}

interface Doc {
  key: string;
  doc: EvalRunListDoc;
}

const keyOf = (scope: KeptScope, agent: string, query?: ReadQuery) => JSON.stringify([scope.origin, scope.email, agent, query ?? null]);

let opened: Promise<IDBDatabase | null> | null = null;
let stopped = false;

/** Closes and forgets the open database, and lets saves run again, so the next call starts over (tests swap `indexedDB`). */
export function forgetKeptEvalRunsDb(): void {
  void opened?.then((db) => db?.close());
  opened = null;
  stopped = false;
}

/** From now on nothing is saved: sign-out has started, and a read that lands after the clear must not bring a list back. */
export function stopKeptEvalRuns(): void {
  stopped = true;
}

function open(): Promise<IDBDatabase | null> {
  opened ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(DOCS, { keyPath: 'key' });
        request.result.createObjectStore(META, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      // No IndexedDB (private mode, an old browser): nothing is kept.
      resolve(null);
    }
  });
  return opened;
}

interface Stores {
  docs: IDBObjectStore;
  meta: IDBObjectStore;
}

/** Runs `run` in one transaction over both stores and gives what it `set`, once the transaction has committed; null when it can't (no database, abort, error). */
async function transact<T>(mode: IDBTransactionMode, run: (stores: Stores, set: (value: T) => void) => void): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    let value: T | null = null;
    try {
      const tx = db.transaction([DOCS, META], mode);
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => resolve(null);
      tx.onerror = () => resolve(null);
      run({ docs: tx.objectStore(DOCS), meta: tx.objectStore(META) }, (v) => (value = v));
    } catch {
      resolve(null);
    }
  });
}

const isMeta = (e: unknown): e is Meta => !!e && typeof e === 'object' && typeof (e as Meta).key === 'string' && typeof (e as Meta).email === 'string' && typeof (e as Meta).savedAt === 'number';
const isDoc = (e: unknown): e is Doc => !!e && typeof e === 'object' && typeof (e as Doc).key === 'string' && (e as Doc).doc?.schema === 'eval-runs-list/v1' && Array.isArray((e as Doc).doc.runs);

/** The list kept for this person, hub, agent and query, with when it was read; null when none, too old, or someone else's. */
export async function loadKeptEvalRuns(scope: KeptScope, agent: string, query?: ReadQuery): Promise<{ doc: EvalRunListDoc; savedAt: number } | null> {
  const key = keyOf(scope, agent, query);
  const found = await transact<{ meta: Meta; doc: Doc }>('readonly', ({ docs, meta }, set) => {
    const m = meta.get(key);
    m.onsuccess = () => {
      if (!isMeta(m.result) || m.result.key !== key || m.result.email !== scope.email) return;
      const d = docs.get(key);
      d.onsuccess = () => isDoc(d.result) && set({ meta: m.result, doc: d.result });
    };
  });
  if (!found) return null;
  if (Date.now() - found.meta.savedAt > KEPT_MAX_AGE_MS) {
    void transact('readwrite', ({ docs, meta }) => {
      docs.delete(key);
      meta.delete(key);
    });
    return null;
  }
  return { doc: found.doc.doc, savedAt: found.meta.savedAt };
}

/** Keeps `doc`, and drops the entries kept for another person, the expired ones and those past the newest `KEPT_MAX_ENTRIES`. */
export async function saveKeptEvalRuns(scope: KeptScope, agent: string, query: ReadQuery | undefined, doc: EvalRunListDoc): Promise<void> {
  if (stopped) return;
  const now = Date.now();
  const key = keyOf(scope, agent, query);
  await transact('readwrite', ({ docs, meta }) => {
    docs.put({ key, doc } satisfies Doc);
    meta.put({ key, email: scope.email, savedAt: now } satisfies Meta);
    const all = meta.getAll();
    all.onsuccess = () => {
      const mine = (all.result as unknown[]).filter(isMeta).filter((e) => e.email === scope.email);
      const keep = new Set(
        mine
          .filter((e) => now - e.savedAt <= KEPT_MAX_AGE_MS)
          .sort((a, b) => b.savedAt - a.savedAt)
          .slice(0, KEPT_MAX_ENTRIES)
          .map((e) => e.key),
      );
      for (const e of (all.result as unknown[]).filter(isMeta)) {
        if (keep.has(e.key)) continue;
        docs.delete(e.key);
        meta.delete(e.key);
      }
    };
  });
}

/** Drops every kept list (on sign-out). */
export async function clearKeptEvalRuns(): Promise<void> {
  await transact('readwrite', ({ docs, meta }) => {
    docs.clear();
    meta.clear();
  });
}
