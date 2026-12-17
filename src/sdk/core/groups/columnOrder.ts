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
 * A person's order of a group's members, kept per page (`acc.columns.<key>`;
 * the Home section stacks, `acc.managerHome.order`). The saved order is reconciled with the ids the host shows now:
 * saved ids still present keep their places, new ids join (at the end, or after their predecessor in the host's
 * order), and ids not shown now keep their saved place, so changing the set never drops a person's choice.
 *
 * Storage is injected (`storage.read`, `storage.write`); core never touches `localStorage` itself.
 */
import { createDetails, type ChangeDetails, type ChangeInit } from '../kernel/change.ts';
import type { Store } from '../kernel/store.ts';

/** Where an id the saved order has never seen goes: after every saved id (`end`), or after its host predecessor. */
export type NewIdPlacement = 'end' | 'after-previous';

/** Where a saved id the host does not show now goes on save: after the shown ids (`after`), or in its own slot. */
export type HiddenIdPlacement = 'after' | 'in-place';

export interface OrderPolicy {
  newIds?: NewIdPlacement;
  hidden?: HiddenIdPlacement;
  /** Store an empty order when the result equals the host's default order, so a later default change applies. */
  emptyWhenDefault?: boolean;
}

/** Connected columns (`useColumnOrder`): new ids at the end, hidden ids after the shown ones, the full order kept. */
export const ORDER_COLUMNS: Readonly<Required<OrderPolicy>> = Object.freeze({ newIds: 'end', hidden: 'after', emptyWhenDefault: false });

/**
 * Section stacks (Home groups): a new section joins after its default predecessor, a hidden section keeps its slot,
 * and an order equal to the default is stored empty.
 */
export const ORDER_SECTIONS: Readonly<Required<OrderPolicy>> = Object.freeze({ newIds: 'after-previous', hidden: 'in-place', emptyWhenDefault: true });

/** The prefix of a page's stored column order. */
export const COLUMN_ORDER_PREFIX = 'acc.columns.';

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/** A stored order, read defensively: a JSON array of strings, deduplicated. Anything else reads as no order. */
export function parseOrder(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? unique(parsed.filter((x): x is string => typeof x === 'string')) : [];
  } catch {
    return [];
  }
}

/**
 * The order to draw: the saved ids still present in their saved order, then each present id the saved order lacks,
 * placed by `newIds` (default at the end, in host order). Duplicates in either list are dropped.
 */
export function mergeOrder(saved: readonly string[], ids: readonly string[], policy: OrderPolicy = ORDER_COLUMNS): string[] {
  const present = unique(ids);
  const shown = new Set(present);
  const out = unique(saved).filter((id) => shown.has(id));
  const known = new Set(out);
  if ((policy.newIds ?? 'end') === 'end') return [...out, ...present.filter((id) => !known.has(id))];
  present.forEach((id, i) => {
    if (known.has(id)) return;
    const at = i === 0 ? -1 : out.indexOf(present[i - 1]);
    out.splice(at + 1, 0, id);
    known.add(id);
  });
  return out;
}

/**
 * The order to save after the person set the shown order to `next`. Saved ids not in `next` keep their place:
 * after the shown ones (`hidden: 'after'`), or in their own slot of the saved order (`hidden: 'in-place'`), with the
 * shown ids filling the remaining slots in `next`'s order.
 */
export function saveOrder(next: readonly string[], saved: readonly string[], policy: OrderPolicy = ORDER_COLUMNS): string[] {
  const shown = unique(next);
  const prior = unique(saved);
  const inNext = new Set(shown);
  if ((policy.hidden ?? 'after') === 'after') return [...shown, ...prior.filter((id) => !inNext.has(id))];
  let k = 0;
  const slotted = prior.map((id) => (inNext.has(id) ? shown[k++] : id));
  return unique([...slotted, ...shown.slice(k)]);
}

const sameOrder = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/** Reads and writes a stored order. `write(key, null)` removes it. Both may throw (a full or blocked store). */
export interface OrderStorage {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
}

export interface ColumnOrderOptions<K extends string> {
  /** The state key that holds the saved order (a string array). */
  key: K;
  /** The ids the host shows now, in its default order. */
  ids: () => readonly string[];
  /** Where to persist the saved order. Without it the order lives in the store only. */
  storage?: OrderStorage;
  /** The storage key, such as `acc.columns.harness-overview` (`COLUMN_ORDER_PREFIX` + the page key). */
  storageKey?: string;
  /** How new and hidden ids are placed. Default `ORDER_COLUMNS`. */
  policy?: OrderPolicy;
  /** A saved order the app controls: set reports through `onValueChange` and never writes the store or storage. */
  value?: () => readonly string[] | undefined;
  /** Hears each change with the order to draw and the saved order; `details.cancel()` refuses an uncontrolled one. */
  onValueChange?: (order: string[], details: ChangeDetails & { saved: string[] }) => void;
}

export interface ColumnOrder<S> {
  /** The order to draw: the saved order reconciled with the shown ids. */
  order(state?: S): string[];
  /** The saved order, hidden ids included. */
  saved(state?: S): string[];
  /** Sets the shown order (a drop, a key move, a host swap). Returns whether it went through. */
  set(next: readonly string[], init?: ChangeInit): boolean;
  /** Clears the saved order, so the host's default order shows. */
  reset(init?: ChangeInit): boolean;
  /** Reads the stored order into the store (done once at creation when `storage` is given). */
  load(): void;
}

/** Creates a persisted member order over a store key. */
export function createColumnOrder<S extends Record<string, unknown>, K extends string & keyof S>(
  context: { store: Store<S>; onDestroy?: (cleanup: () => void) => void },
  options: ColumnOrderOptions<K>,
): ColumnOrder<S> {
  const { store } = context;
  const policy = { ...ORDER_COLUMNS, ...options.policy };
  const controlled = () => options.value?.() !== undefined;
  const savedOf = (state: S = store.get()): string[] => {
    const value = options.value?.() ?? state[options.key];
    return Array.isArray(value) ? unique(value.filter((x): x is string => typeof x === 'string')) : [];
  };
  const persist = (saved: string[]) => {
    if (!options.storage || !options.storageKey) return;
    try {
      options.storage.write(options.storageKey, saved.length ? JSON.stringify(saved) : null);
    } catch {
      // A full or blocked store keeps the order for this session only.
    }
  };
  const apply = (saved: string[], init: ChangeInit): boolean => {
    const before = savedOf();
    if (sameOrder(before, saved)) return false;
    const details = Object.assign(createDetails(init), { saved });
    options.onValueChange?.(mergeOrder(saved, options.ids(), policy), details);
    if (details.canceled) return false;
    if (!controlled()) {
      store.set({ [options.key]: saved } as Partial<S>);
      persist(saved);
    }
    return true;
  };
  const load = () => {
    if (controlled() || !options.storage || !options.storageKey) return;
    let raw: string | null;
    try {
      raw = options.storage.read(options.storageKey);
    } catch {
      raw = null;
    }
    store.set({ [options.key]: parseOrder(raw) } as Partial<S>);
  };
  load();
  return {
    order: (state) => mergeOrder(savedOf(state), options.ids(), policy),
    saved: savedOf,
    set(next, init = { reason: 'imperative' }) {
      const ids = options.ids();
      let saved = saveOrder(next, savedOf(), policy);
      if (policy.emptyWhenDefault && sameOrder(mergeOrder(saved, ids, policy), unique(ids)) && saved.every((id) => ids.includes(id))) saved = [];
      return apply(saved, init);
    },
    reset: (init = { reason: 'imperative' }) => apply([], init),
    load,
  };
}
