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
 * Test helper: a `window.matchMedia` for a window `width` px wide. `(max-width: N)` and `(min-width: N)` clauses,
 * joined with `and`, are answered from the width; any other feature (pointer, prefers-*) never matches.
 * `resize` moves the width and fires `change` on every list whose answer flips. Call `restoreViewport` in `afterEach`.
 */
type Listener = (event: { matches: boolean; media: string }) => void;

const original = typeof window === 'undefined' ? undefined : window.matchMedia;

const answer = (query: string, width: number) =>
  query.split(/\s+and\s+/).every((clause) => {
    const m = /\((max|min)-width:\s*(\d+)px\)/.exec(clause);
    if (!m) return false;
    return m[1] === 'max' ? width <= Number(m[2]) : width >= Number(m[2]);
  });

export function mockViewport(width: number): { resize: (next: number) => void } {
  let current = width;
  const lists: { media: string; listeners: Set<Listener>; last: boolean }[] = [];
  const matchMedia = (media: string) => {
    const entry = { media, listeners: new Set<Listener>(), last: answer(media, current) };
    lists.push(entry);
    const add = (...args: unknown[]) => entry.listeners.add(args[args.length - 1] as Listener);
    const remove = (...args: unknown[]) => entry.listeners.delete(args[args.length - 1] as Listener);
    return {
      media,
      get matches() {
        return answer(media, current);
      },
      onchange: null,
      addEventListener: add,
      removeEventListener: remove,
      addListener: add,
      removeListener: remove,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  };
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
  return {
    resize(next) {
      current = next;
      for (const entry of lists) {
        const matches = answer(entry.media, current);
        if (matches === entry.last) continue;
        entry.last = matches;
        entry.listeners.forEach((l) => l({ matches, media: entry.media }));
      }
    },
  };
}

/** Puts back the window's own `matchMedia` (none in jsdom). */
export function restoreViewport(): void {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: original });
}
