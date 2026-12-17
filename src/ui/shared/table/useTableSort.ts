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
 * A table's sort, set by its headers. A header's first press takes the column's natural order (words A to Z; figures, times and severity high
 * to low: `descendingFirst`), the next press reverses it, and a third goes back to the order the table opens in (`initial`;
 * `null` is the rows as they come, such as the agents tables' recent first), so a sort always has a way back.
 * On the opening column itself a press only flips it, as before. Rows with no value stay last
 * in both directions; ties keep the table's own order. The order lasts for the visit (sessionStorage, per table; "no sort"
 * is stored as `null` and opens as no sort), so opening a row and coming back keeps it.
 * The fleet tables keep theirs on the URL (`fleetTableState.ts`) and share only the header (`AccSortButton`).
 *
 * Another view of the same list (a card deck beside the table) reads that order through
 * `useAccTableOrder`: the same stored order, the same columns and the same opening order, so both views show one order.
 */
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { createLocalStorage, createSessionStorage } from '../../../sdk/core/preferences/storage.ts';

export type SortPersist = 'session' | 'local';

export interface Sort {
  key: string;
  descending: boolean;
}

export interface SortColumn<T> {
  key: string;
  /** The value the column sorts by: numbers by size, text A to Z (numbers in it by size); null or undefined last. */
  value?: (row: T) => number | string | null | undefined;
  /** Or a full comparison (ascending), for an order that isn't a value (promotion order, severity). */
  compare?: (a: T, b: T) => number;
  /** The first press sorts high to low: figures, times (newest first), severity (worst first). */
  descendingFirst?: boolean;
}

const storageKey = (id: string) => `acc.table.sort.v1.${id}`;

const sortStorageFor = (id: string, persist: SortPersist = 'session') =>
  persist === 'local' ? createLocalStorage(storageKey(id)) : createSessionStorage(storageKey(id));

/** What storage holds for a table, as text; null when nothing is stored or storage is blocked. */
function storedSort(id: string, persist: SortPersist = 'session'): string | null {
  return sortStorageFor(id, persist).get();
}

/** The stored order: an `AccSort`, `null` for a stored "no sort" (a third press back to a `null` opening order), else undefined. */
function parseSort(stored: string | null): Sort | null | undefined {
  if (stored === null) return undefined;
  try {
    const v = JSON.parse(stored);
    if (v === null) return null;
    return v && typeof v.key === 'string' && typeof v.descending === 'boolean' ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The order a table shows: the stored one when a header can still set it, else the order it opens in. A stored order for
 * a column that no longer sorts opens on the table's own order (as the fleet tables' URL takes only the orders their
 * headers set); a stored "no sort" (`null`) opens as no sort.
 */
const sortFor = <T>(saved: Sort | null | undefined, columns: readonly SortColumn<T>[], initial: Sort | null): Sort | null =>
  saved === null ? null : saved && columns.some((c) => c.key === saved.key && (c.value || c.compare)) ? saved : initial;

/**
 * A header's press, three states: an unsorted column takes its natural order, the natural
 * order reverses, and the reversed order goes back to `initial`. When `initial` is that same reversed order (the press
 * would change nothing), the column takes its natural order instead, so the opening column flips as before.
 */
export function nextAccSort(current: Sort | null, key: string, descendingFirst: boolean, initial: Sort | null): Sort | null {
  const natural = { key, descending: descendingFirst };
  if (current?.key !== key) return natural;
  if (current.descending === descendingFirst) return { key, descending: !descendingFirst };
  return initial && initial.key === key && initial.descending === current.descending ? natural : initial;
}

/** Readers outside a table (`useAccTableOrder`), told when a header stores an order. */
const readers = new Set<() => void>();
const subscribe = (reader: () => void) => {
  readers.add(reader);
  return () => {
    readers.delete(reader);
  };
};

const collator = typeof Intl !== 'undefined' ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }) : null;

/** Compares two sort values ascending; a missing value is reported apart so it stays last in both directions. */
const compareValues = (a: number | string, b: number | string) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : collator ? collator.compare(String(a), String(b)) : String(a).localeCompare(String(b));

/** `rows` in `sort`'s order: a stable sort, missing values last. */
export function sortAccRows<T>(rows: readonly T[], columns: readonly SortColumn<T>[], sort: Sort | null): T[] {
  const col = sort && columns.find((c) => c.key === sort.key);
  if (!sort || !col || (!col.value && !col.compare)) return [...rows];
  const dir = sort.descending ? -1 : 1;
  const index = new Map(rows.map((r, i) => [r, i]));
  const missing = (v: unknown) => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));
  return [...rows].sort((a, b) => {
    if (col.value) {
      const va = col.value(a);
      const vb = col.value(b);
      if (missing(va) || missing(vb)) return missing(va) && missing(vb) ? index.get(a)! - index.get(b)! : missing(va) ? 1 : -1;
      return dir * compareValues(va!, vb!) || index.get(a)! - index.get(b)!;
    }
    return dir * col.compare!(a, b) || index.get(a)! - index.get(b)!;
  });
}

export interface TableSort<T> {
  sort: Sort | null;
  /** The rows in the sort's order. */
  rows: T[];
  sortable: (key: string) => boolean;
  /** A header's press: the column's natural order, then the reverse, then the table's opening order (`nextAccSort`). */
  press: (key: string) => void;
  /** The header cell's `aria-sort`: the sorted column's order, `none` on the others that sort. */
  ariaSort: (key: string) => 'ascending' | 'descending' | 'none' | undefined;
  /** The header's arrow: the order now on the sorted column, the order a press applies on the others. */
  arrowDescending: (key: string) => boolean;
}

export function useTableSort<T>({
  id,
  columns,
  rows,
  initial,
  persist = 'session',
}: {
  id: string;
  columns: readonly SortColumn<T>[];
  rows: readonly T[];
  initial: Sort | null;
  persist?: SortPersist;
}): TableSort<T> {
  const [sort, setSortState] = useState<Sort | null>(() => sortFor(parseSort(storedSort(id, persist)), columns, initial));
  const setSort = useCallback(
    (next: Sort | null) => {
      setSortState(next);
      sortStorageFor(id, persist).set(JSON.stringify(next));
      for (const reader of readers) reader();
    },
    [id, persist],
  );
  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
  const sorted = useMemo(() => sortAccRows(rows, columns, sort), [rows, columns, sort]);
  const sortable = useCallback((key: string) => !!byKey.get(key) && !!(byKey.get(key)!.value || byKey.get(key)!.compare), [byKey]);
  const press = useCallback(
    (key: string) => {
      const col = byKey.get(key);
      if (!col || !(col.value || col.compare)) return;
      setSort(nextAccSort(sort, key, !!col.descendingFirst, initial));
    },
    [byKey, sort, setSort, initial],
  );
  const ariaSort = useCallback(
    (key: string) => (!sortable(key) ? undefined : sort?.key === key ? (sort.descending ? 'descending' : 'ascending') : 'none'),
    [sortable, sort],
  );
  const arrowDescending = useCallback((key: string) => (sort?.key === key ? sort.descending : !!byKey.get(key)?.descendingFirst), [sort, byKey]);
  return { sort, rows: sorted, sortable, press, ariaSort, arrowDescending };
}

/**
 * `rows` in the order table `id` shows them, for another view of the same list (the card deck beside
 * a Needs attention table). Give it the table's own sort columns and the order the table opens in: the result is the
 * header pressed this visit, else `initial`, as the table resolves it. The table need not be mounted; while it is, a
 * header press reaches this reader too. Keep `columns` and `initial` stable (a memo, a constant).
 */
export function useTableOrder<T>({ id, columns, rows, initial }: { id: string; columns: readonly SortColumn<T>[]; rows: readonly T[]; initial: Sort | null }): T[] {
  const stored = useSyncExternalStore(
    subscribe,
    () => storedSort(id),
    () => null,
  );
  return useMemo(() => sortAccRows(rows, columns, sortFor(parseSort(stored), columns, initial)), [rows, columns, initial, stored]);
}

/** The column key currently stored as table `id`'s sort, or null; updates live when a header is pressed. */
export function useStoredSortKey(id: string): string | null {
  const stored = useSyncExternalStore(
    subscribe,
    () => storedSort(id),
    () => null,
  );
  return parseSort(stored)?.key ?? null;
}
