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

/** A part bound to an element. */
export interface BoundPart<P = unknown> {
  /** The part name in the definition (`item`). */
  name: string;
  /** The part's key: its item key, or `''` for a part with one instance. */
  key: string;
  el: HTMLElement;
  /** The props of its newest render. */
  props: P;
}

/** Entries kept in page order. Sorted lazily, once after a join, leave or move, so a key press never sorts. */
export interface Order<T extends { el: Element }> {
  add(entry: T): () => void;
  list(): readonly T[];
  size(): number;
  /** Marks the order stale, for an entry whose element moved in the page. */
  invalidate(): void;
}

const byPage = (a: { el: Element }, b: { el: Element }) => {
  if (a.el === b.el) return 0;
  const position = a.el.compareDocumentPosition(b.el);
  if (position & 4) return -1; // b follows a
  if (position & 2) return 1; // b precedes a
  return 0;
};

export function createOrder<T extends { el: Element }>(): Order<T> {
  const entries = new Set<T>();
  let sorted: T[] | null = [];
  return {
    add(entry) {
      entries.add(entry);
      sorted = null;
      return () => {
        if (entries.delete(entry)) sorted = null;
      };
    },
    list() {
      sorted ??= [...entries].sort(byPage);
      return sorted;
    },
    size: () => entries.size,
    invalidate() {
      sorted = null;
    },
  };
}

/** Anything that can list its bound parts: a primitive context or instance. */
export interface HasElements {
  elements(part: string): readonly BoundPart[];
}

/** A primitive's bound parts of one name, in page order, with their elements, keys and newest props. */
export function elements<P = unknown>(context: HasElements, part: string): readonly BoundPart<P>[] {
  return context.elements(part) as readonly BoundPart<P>[];
}
