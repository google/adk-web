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

// Guards `useAccTableOrder` and 3-state sort cycle (`natural -> reverse -> initial`).
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useTableOrder, useTableSort, type Sort, type SortColumn } from '../useTableSort.ts';

afterEach(() => window.sessionStorage.clear());

type Row = { id: string; cost: number };
const rows: Row[] = [
  { id: 'b', cost: 3 },
  { id: 'a', cost: 1 },
  { id: 'c', cost: 2 },
];
const columns: SortColumn<Row>[] = [
  { key: 'id', value: (r) => r.id },
  { key: 'cost', value: (r) => r.cost, descendingFirst: true },
  { key: 'actions' },
];
const INITIAL: Sort = { key: 'id', descending: false };
const ids = (list: readonly Row[]) => list.map((r) => r.id);
const table = (id = 't') => renderHook(() => useTableSort({ id, columns, rows, initial: INITIAL }));
const reader = (id = 't', initial: Sort | null = INITIAL) => renderHook(() => useTableOrder({ id, columns, rows, initial }));

describe('useAccTableOrder', () => {
  it('reads opening order when unpressed, and raw order with null opening order', () => {
    expect(ids(reader().result.current)).toEqual(ids(table().result.current.rows));
    expect(ids(reader().result.current)).toEqual(['a', 'b', 'c']);
    expect(ids(reader('t', null).result.current)).toEqual(['b', 'a', 'c']);
  });

  it('reads pressed order once table is unmounted per table id', () => {
    const t = table();
    act(() => t.result.current.press('cost'));
    const shown = ids(t.result.current.rows);
    expect(shown).toEqual(['b', 'c', 'a']);
    t.unmount();
    expect(ids(reader().result.current)).toEqual(shown);
    expect(ids(reader('other').result.current)).toEqual(['a', 'b', 'c']);
    expect(ids(table().result.current.rows)).toEqual(shown);
  });

  it('tracks header presses across mounted reader and returns to initial on third press', () => {
    const t = table();
    const r = reader();
    act(() => t.result.current.press('cost'));
    expect(ids(r.result.current)).toEqual(['b', 'c', 'a']);
    act(() => t.result.current.press('cost'));
    expect(ids(r.result.current)).toEqual(['a', 'c', 'b']);
    act(() => t.result.current.press('cost'));
    expect(ids(r.result.current)).toEqual(['a', 'b', 'c']);
    window.sessionStorage.setItem('acc.table.sort.v1.t', 'null');
    expect(ids(reader('t', null).result.current)).toEqual(['b', 'a', 'c']);
  });

  it('ignores non-sortable stored orders and malformed JSON', () => {
    window.sessionStorage.setItem('acc.table.sort.v1.t', JSON.stringify({ key: 'actions', descending: true }));
    expect(ids(reader().result.current)).toEqual(['a', 'b', 'c']);
    expect(table().result.current.sort).toEqual(INITIAL);
    window.sessionStorage.setItem('acc.table.sort.v1.t', 'not json');
    expect(ids(reader().result.current)).toEqual(['a', 'b', 'c']);
  });

  it('keeps referential stability across idle rerenders', () => {
    const r = reader();
    const first = r.result.current;
    r.rerender();
    expect(r.result.current).toBe(first);
  });
});
