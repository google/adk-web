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

// The shared sortable header (ported from the prototype's d57b174 `AccSortButton`) and the shared
// sort state.
import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SortButton } from '../SortButton.tsx';
import { useTableSort, type SortColumn } from '../useTableSort.ts';
import { ADK_SESSIONS_COL_EVENTS, LABEL_AGENT as ACC_O24_LIST_COL_AGENT, LABEL_NAME as ACC_O28T_COL_COST } from '../../../../copy.ts';

afterEach(() => window.sessionStorage.clear());

const arrow = () => screen.getByRole('button').querySelector<HTMLElement>('[data-sort-arrow]')!;

describe('AccSortButton', () => {
  it('has no pill or state layer: the label and its arrow are the cue, and the slot is always there', () => {
    render(<SortButton id="h" label={ACC_O28T_COL_COST} active={false} descending onSort={() => {}} />);
    const button = screen.getByRole('button');
    expect(button.className).not.toMatch(/rounded-full|state-hover|state-pressed|ui-state-layer/);
    // Emphasized Body S, and the box is the label's line, with no padding or fixed height, so the
    // box and the text share one inset; the target reaches 4px above and below it.
    expect(button.className).toMatch(/(^|\s)body-small-emphasized(\s|$)/);
    expect(button.className).not.toMatch(/(^|\s)(-mx-2|px-2|h-7|h-8|body-small)(\s|$)/);
    expect(button.className).toMatch(/before:-inset-y-1/);
    expect(button.className).toMatch(/rounded-small/);
    // An unsorted label is on-surface, as the sorted one is ("for each of the header text, use the
    // same black color"); the preview arrow alone answers hover and focus in primary on-surface ink.
    expect(button.className).toMatch(/(^|\s)text-ui-on-surface(\s|$)/);
    expect(button.className).not.toMatch(/text-ui-on-surface-variant|hover:text-|focus-visible:text-/);
    expect(button.className).not.toMatch(/group-hover:text-/);
    // The preview arrow: hidden, shown on hover and focus in full ink, pointing the column's natural order. It pins
    // nothing, and rests shown in muted ink only while another icon in its cell pins.
    expect(arrow().dataset.sortArrow).toBe('preview');
    expect(arrow().hasAttribute('data-head-pin')).toBe(false);
    expect(arrow().className).toMatch(/(^|\s)text-ui-on-surface-variant(\s|$)/);
    expect(arrow().className).toMatch(/(^|\s)group-hover\/th:text-ui-on-surface(\s|$)/);
    expect(arrow().className).toMatch(/(^|\s)group-has-\[:focus-visible\]\/th:text-ui-on-surface(\s|$)/);
    expect(arrow().className).toMatch(/(^|\s)group-has-\[\[data-head-pin\]\]\/th:opacity-100(\s|$)/);
    expect(arrow().className).toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(arrow().className).toMatch(/group-hover\/th:opacity-100/);
    expect(arrow().className).toMatch(/group-hover:opacity-100/);
    expect(arrow().className).toMatch(/group-focus-visible:opacity-100/);
    expect(arrow().className).toMatch(/group-has-\[:focus-visible\]\/th:opacity-100/);
    expect(arrow().className).toMatch(/\brotate-180\b/);
    expect(arrow().className).toMatch(/duration-short3/);
    expect(arrow().className).toMatch(/motion-reduce:transition-none/);
  });

  it('draws the sorted column in full ink with its arrow shown, and leads with the arrow on a right-aligned header', () => {
    const onSort = vi.fn();
    const { rerender } = render(<SortButton id="h" label={ACC_O24_LIST_COL_AGENT} active descending={false} onSort={onSort} />);
    expect(screen.getByRole('button').className).toMatch(/(^|\s)text-ui-on-surface(\s|$)/);
    expect(arrow().dataset.sortArrow).toBe('sorted');
    expect(arrow().className).toMatch(/\bopacity-100\b/);
    expect(arrow().className).not.toMatch(/\brotate-180\b/);
    // The sorted arrow pins its cell's icons, in the button's full ink.
    expect(arrow().hasAttribute('data-head-pin')).toBe(true);
    expect(arrow().className).not.toMatch(/text-ui-on-surface-variant/);
    fireEvent.click(screen.getByRole('button'));
    expect(onSort).toHaveBeenCalledTimes(1);
    // The label, then the slot by default; the slot first with `arrowFirst`.
    expect(screen.getByRole('button').firstChild?.textContent).toBe(ACC_O24_LIST_COL_AGENT);
    expect((screen.getByRole('button').lastChild as HTMLElement).querySelector('[data-sort-arrow]')).toBeTruthy();
    rerender(<SortButton id="h" label={ADK_SESSIONS_COL_EVENTS} active={false} descending onSort={onSort} arrowFirst />);
    expect((screen.getByRole('button').firstChild as HTMLElement).querySelector('[data-sort-arrow]')).toBeTruthy();
    expect(screen.getByRole('button').lastChild?.textContent).toBe(ADK_SESSIONS_COL_EVENTS);
  });
});

describe('useAccTableSort', () => {
  type Row = { id: string; cost: number };
  const rows: Row[] = [{ id: 'a', cost: 1 }, { id: 'b', cost: 3 }, { id: 'c', cost: 2 }];
  const columns: SortColumn<Row>[] = [{ key: 'id', value: (r) => r.id }, { key: 'cost', value: (r) => r.cost, descendingFirst: true }, { key: 'actions' }];

  it('takes natural order on first press, reverses on second, and returns to initial on third; non-value column never sorts', () => {
    const { result } = renderHook(() => useTableSort({ id: 't', columns, rows, initial: { key: 'id', descending: false } }));
    act(() => result.current.press('cost'));
    expect(result.current.rows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(result.current.ariaSort('cost')).toBe('descending');
    act(() => result.current.press('cost'));
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'c', 'b']);
    act(() => result.current.press('actions'));
    expect(result.current.sort).toEqual({ key: 'cost', descending: false });
    expect(result.current.ariaSort('actions')).toBeUndefined();
    act(() => result.current.press('cost'));
    expect(result.current.sort).toEqual({ key: 'id', descending: false });
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('opens on a stored order only when a header can set it', () => {
    window.sessionStorage.setItem('acc.table.sort.v1.t', JSON.stringify({ key: 'actions', descending: true }));
    const { result } = renderHook(() => useTableSort({ id: 't', columns, rows, initial: { key: 'id', descending: false } }));
    expect(result.current.sort).toEqual({ key: 'id', descending: false });
    window.sessionStorage.setItem('acc.table.sort.v1.t', JSON.stringify({ key: 'cost', descending: true }));
    const again = renderHook(() => useTableSort({ id: 't', columns, rows, initial: { key: 'id', descending: false } }));
    expect(again.result.current.sort).toEqual({ key: 'cost', descending: true });
  });
});
