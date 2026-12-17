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

// A scripted `matchMedia` for preference tests: queries answer from a table the test changes, and each list counts
// its `change` listeners, so a test can prove readers share one.

export interface FakeMedia {
  /** Sets a query's answer and fires `change` on its list if the answer changed. */
  set(query: string, matches: boolean): void;
  /** `change` listeners on the list for `query` now. */
  listeners(query: string): number;
  /** Lists made per query (one per window when shared). */
  made(query: string): number;
  restore(): void;
}

/** Installs a fake `window.matchMedia`. Queries in `unknown` report `not all`, as a browser without the feature does. */
export function installMatchMedia(answers: Record<string, boolean> = {}, unknown: readonly string[] = []): FakeMedia {
  const table = new Map(Object.entries(answers));
  const lists = new Map<string, { target: EventTarget; count: number; made: number }>();
  const previous = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const entry = (query: string) => {
    let found = lists.get(query);
    if (!found) lists.set(query, (found = { target: new EventTarget(), count: 0, made: 0 }));
    return found;
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      const record = entry(query);
      record.made++;
      return {
        get media() {
          return unknown.includes(query) ? 'not all' : query;
        },
        get matches() {
          return table.get(query) ?? false;
        },
        addEventListener: (type: string, listener: EventListener) => {
          record.count++;
          record.target.addEventListener(type, listener);
        },
        removeEventListener: (type: string, listener: EventListener) => {
          record.count--;
          record.target.removeEventListener(type, listener);
        },
      } as unknown as MediaQueryList;
    },
  });
  return {
    set(query, matches) {
      if ((table.get(query) ?? false) === matches) return;
      table.set(query, matches);
      entry(query).target.dispatchEvent(new Event('change'));
    },
    listeners: (query) => lists.get(query)?.count ?? 0,
    made: (query) => lists.get(query)?.made ?? 0,
    restore() {
      if (previous) Object.defineProperty(window, 'matchMedia', previous);
      else delete (window as { matchMedia?: unknown }).matchMedia;
    },
  };
}

const originalLocal = Object.getOwnPropertyDescriptor(window, 'localStorage');

/** Makes touching `window.localStorage` throw, as a sandboxed frame or a strict private mode does. */
export function blockLocalStorage(): () => void {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });
  return () => {
    if (originalLocal) Object.defineProperty(window, 'localStorage', originalLocal);
  };
}

/** Fires the `storage` event another tab's write would, after writing the value the way that tab did. */
export function otherTabWrites(key: string, value: string | null, area: Storage = window.localStorage): void {
  const oldValue = area.getItem(key);
  if (value === null) area.removeItem(key);
  else area.setItem(key, value);
  window.dispatchEvent(storageEvent(key, oldValue, value, area));
}

/** A `storage` event for `area`. The test setup's Storage isn't jsdom's, so the area is set after construction. */
export function storageEvent(key: string | null, oldValue: string | null, newValue: string | null, area: Storage = window.localStorage): StorageEvent {
  const event = new StorageEvent('storage', { key, oldValue, newValue });
  Object.defineProperty(event, 'storageArea', { value: area });
  return event;
}
