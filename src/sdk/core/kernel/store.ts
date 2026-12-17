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

/** A listener hears the new state and the state before the change. */
export type StoreListener<S> = (state: S, previous: S) => void;

/** A shallow-merge state holder: the one piece of shared state a primitive and its behaviors write. */
export interface Store<S extends object> {
  get(): S;
  /** Merges a patch. Keys whose value is `Object.is` equal are ignored; a patch that changes nothing notifies nobody. */
  set(patch: Partial<S> | ((state: S) => Partial<S>)): void;
  subscribe(listener: StoreListener<S>): () => void;
  /** Runs `fn` and notifies once at the end, with the state from before the first change. */
  batch(fn: () => void): void;
}

/**
 * Creates a store. Framework-free; React reads it through `useSyncExternalStore`. A listener that calls `set` never
 * nests a second notification inside the first: the running pass finishes with the state it started, then one more
 * pass reports the newest state with the state the last pass delivered as `previous`. A batch that ends where it
 * started notifies nobody.
 */
export function createStore<S extends object>(initial: S): Store<S> {
  let state = initial;
  let depth = 0;
  let before: S | null = null;
  let notifying = false;
  // The state the last pass delivered; a set during a pass reports from here.
  let delivered: S = initial;
  const listeners = new Set<StoreListener<S>>();

  const same = (a: S, b: S) => {
    if (a === b) return true;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof S>) if (!Object.is(a[key], b[key])) return false;
    return true;
  };

  const notify = (previous: S) => {
    if (notifying) return; // The running pass loops once more when it ends.
    notifying = true;
    try {
      let from = previous;
      while (!same(state, from)) {
        const current = state;
        for (const listener of [...listeners]) listener(current, from);
        delivered = current;
        from = current;
      }
    } finally {
      notifying = false;
    }
  };

  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      let changed = false;
      for (const key of Object.keys(next) as (keyof S)[]) {
        if (!Object.is(state[key], next[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      const previous = state;
      state = { ...state, ...next };
      if (depth > 0) {
        before ??= previous;
        return;
      }
      notify(notifying ? delivered : previous);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    batch(fn) {
      depth++;
      try {
        fn();
      } finally {
        depth--;
        if (depth === 0 && before) {
          const previous = before;
          before = null;
          if (!same(state, previous)) notify(previous);
        }
      }
    },
  };
}
