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

// A minimal in-memory `indexedDB` for the kept-read tests: keyPath stores, multi-store transactions with `oncomplete`, and the
// calls keptEvalRuns.ts makes (open, get, put, delete, getAll, clear). Requests answer on a later microtask, as the real
// one answers later; a transaction completes once its requests have.
type Handler = (() => void) | null;

class FakeRequest<T> {
  result!: T;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
}

class FakeTransaction {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  private pending = 0;
  private ended = false;
  constructor(private readonly stores: Map<string, Map<string, unknown>>, private readonly keyPaths: Map<string, string>, names: string[]) {
    for (const name of names) if (!stores.has(name)) throw new Error(`no store ${name}`);
    // An empty transaction completes too.
    queueMicrotask(() => this.settled());
  }
  private settled() {
    if (this.pending === 0 && !this.ended) {
      this.ended = true;
      this.oncomplete?.();
    }
  }
  objectStore = (name: string) => {
    const rows = this.stores.get(name)!;
    const keyPath = this.keyPaths.get(name)!;
    const ask = <T>(run: () => T) => {
      const request = new FakeRequest<T>();
      this.pending += 1;
      queueMicrotask(() => {
        request.result = run();
        request.onsuccess?.();
        this.pending -= 1;
        queueMicrotask(() => this.settled());
      });
      return request;
    };
    return {
      get: (key: string) => ask(() => structuredClone(rows.get(key))),
      put: (value: Record<string, unknown>) => ask(() => void rows.set(String(value[keyPath]), structuredClone(value))),
      delete: (key: string) => ask(() => void rows.delete(key)),
      getAll: () => ask(() => [...rows.values()].map((v) => structuredClone(v))),
      clear: () => ask(() => void rows.clear()),
    };
  };
}

export interface FakeIndexedDb {
  open: (name: string, version?: number) => FakeRequest<unknown>;
  /** Every store's rows, by store name. */
  stores: Map<string, Map<string, unknown>>;
}

export function fakeIndexedDb(): FakeIndexedDb {
  const stores = new Map<string, Map<string, unknown>>();
  const keyPaths = new Map<string, string>();
  const db = {
    createObjectStore: (name: string, options: { keyPath: string }) => {
      stores.set(name, new Map());
      keyPaths.set(name, options.keyPath);
    },
    transaction: (names: string | string[]) => new FakeTransaction(stores, keyPaths, [names].flat()),
    close: () => undefined,
  };
  return {
    stores,
    open: () => {
      const request = new FakeRequest<unknown>();
      request.result = db;
      queueMicrotask(() => {
        if (!stores.size) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}
