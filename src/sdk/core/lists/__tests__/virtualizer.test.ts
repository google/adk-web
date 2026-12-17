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

// createVirtualizer layout math without a DOM (unit project), plus the pure helpers of the family.
import { describe, expect, it, vi } from 'vitest';
import { VIRTUAL_MAX_SIZE, createVirtualizer, virtualGridMove } from '../virtualizer.ts';
import { pickerPosition } from '../scrollPicker.ts';
import { STREAM_WORD_FADE, streamSegments } from '../stickToBottom.ts';
import { listItemKey, scoreOption } from '../listbox.ts';

describe('createVirtualizer (layout)', () => {
  it('renders only the rows in the initial viewport plus overscan, estimating unmeasured rows', () => {
    const v = createVirtualizer({ count: () => 1000, estimate: () => 36, initialViewport: 360, overscan: 2 });
    const items = v.items();
    expect(items[0]).toMatchObject({ index: 0, start: 0, size: 36, lane: 0 });
    expect(items.map((item) => item.index)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(v.size()).toBe(36_000);
    expect(v.items()).toBe(items);
  });

  it('keeps a measured size with its key across a sort, and rebuilds starts after it', () => {
    let order = ['a', 'b', 'c'];
    const v = createVirtualizer({ count: () => order.length, estimate: () => 20, key: (i) => order[i] as string, initialViewport: 100 });
    v.resize(0, 50);
    expect(v.items().map((item) => item.start)).toEqual([0, 50, 70]);
    order = ['c', 'b', 'a'];
    v.refresh();
    expect(v.items().map((item) => [item.key, item.start, item.size])).toEqual([
      ['c', 0, 20],
      ['b', 20, 20],
      ['a', 40, 50],
    ]);
  });

  it('virtualizes a 1,000,000-row list without exceeding the browser element height limit', () => {
    const v = createVirtualizer({ count: () => 1_000_000, estimate: () => 36, initialViewport: 600 });
    expect(v.totalSize()).toBe(36_000_000);
    expect(v.size()).toBeLessThanOrEqual(VIRTUAL_MAX_SIZE);
    expect(v.scale()).toBeGreaterThan(4);
    v.scrollToIndex(999_999, { align: 'end' });
    const last = v.items().find((item) => item.index === 999_999);
    expect(last).toBeDefined();
    // The last row sits at the bottom of the physical spacer, inside the limit.
    expect((last?.start ?? 0) + 36).toBeCloseTo(v.size(), 0);
    v.scrollToIndex(500_000, { align: 'start' });
    expect(v.items().some((item) => item.index === 500_000)).toBe(true);
  });

  it('lays out a grid in lanes: one row start per lanes cells, row size the tallest cell', () => {
    const v = createVirtualizer({ count: () => 10, estimate: () => 40, lanes: () => 4, gap: 4, initialViewport: 200 });
    v.resize(5, 60);
    const items = v.items();
    expect(items.filter((item) => item.lane === 0).map((item) => item.start)).toEqual([0, 44, 108]);
    expect(items.find((item) => item.index === 6)).toMatchObject({ lane: 2, start: 44, size: 60 });
    expect(v.itemStyle(items[1] as never)).toMatchObject({ 'inset-inline-start': '25%', width: '25%' });
  });

  it('keeps the rows `keep` names wherever the window is (the focused row)', () => {
    const v = createVirtualizer({ count: () => 1000, estimate: () => 20, initialViewport: 100, overscan: 0, keep: () => [900] });
    expect(v.items().map((item) => item.index)).toContain(900);
  });

  it('runs onEnd once per count when the window nears the end', async () => {
    let count = 30;
    const onEnd = vi.fn();
    const v = createVirtualizer({ count: () => count, estimate: () => 20, initialViewport: 500, onEnd, endThreshold: 5 });
    v.items();
    await Promise.resolve();
    expect(onEnd).toHaveBeenCalledTimes(1);
    v.refresh();
    v.items();
    await Promise.resolve();
    expect(onEnd).toHaveBeenCalledTimes(1);
    count = 60;
    v.refresh();
    v.scrollToIndex(59);
    v.items();
    await Promise.resolve();
    expect(onEnd).toHaveBeenCalledTimes(2);
  });

  it('writes aria-setsize and aria-posinset for each row', () => {
    const v = createVirtualizer({ count: () => 500, estimate: () => 20 });
    expect(v.rowAttrs(41)).toEqual({ 'aria-setsize': '500', 'aria-posinset': '42', 'data-index': '41' });
  });

  it('offsets rows by scrollMargin (a sticky header above the first row)', () => {
    const v = createVirtualizer({ count: () => 10, estimate: () => 20, initialViewport: 100, scrollMargin: () => 48 });
    expect(v.items()[0]?.start).toBe(48);
    expect(v.spacerStyle()).toMatchObject({ height: '248px' });
  });

  it('leaves no listener and no frame after destroy', () => {
    const cancel = vi.fn();
    const v = createVirtualizer({ count: () => 5, estimate: () => 20, scheduler: { frame: () => 7, cancel } });
    const listener = vi.fn();
    v.subscribe(listener);
    v.destroy();
    v.refresh();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('virtualGridMove', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ key: `c${i}`, props: undefined }));
  const move = virtualGridMove({ lanes: () => 4, rowsPerPage: () => 2 });
  const at = (key: string, rtl = false) => ({ from: { key, props: undefined, el: {} as HTMLElement }, items, rtl });
  const press = (k: string, init: Partial<KeyboardEvent> = {}) => ({ key: k, ctrlKey: false, metaKey: false, ...init }) as KeyboardEvent;

  it('moves a row with Up and Down, a cell with Left and Right (swapped in RTL), and to the row ends with Home and End', () => {
    expect(move(press('ArrowDown'), at('c1'))).toBe('c5');
    expect(move(press('ArrowUp'), at('c5'))).toBe('c1');
    expect(move(press('ArrowRight'), at('c1'))).toBe('c2');
    expect(move(press('ArrowRight'), at('c1', true))).toBe('c0');
    expect(move(press('Home'), at('c6'))).toBe('c4');
    expect(move(press('End'), at('c8'))).toBe('c9');
    expect(move(press('End', { ctrlKey: true }), at('c0'))).toBe('c9');
    expect(move(press('PageDown'), at('c0'))).toBe('c8');
    expect(move(press('ArrowDown'), at('c8'))).toBeUndefined();
  });
});

describe('pure list helpers', () => {
  it('pickerPosition interpolates between option centers and clamps at the ends', () => {
    expect(pickerPosition([20, 60, 100], 40)).toBe(0.5);
    expect(pickerPosition([20, 60, 100], 0)).toBe(0);
    expect(pickerPosition([20, 60, 100], 500)).toBe(2);
    expect(pickerPosition([], 10)).toBe(0);
  });

  it('streamSegments reproduces ACC streamWords: words before the cursor, keyed by reply offset', () => {
    expect(streamSegments('Hello big world', 10, 18)).toEqual([
      { key: 'w10', text: 'Hello ' },
      { key: 'w16', text: 'big ' },
    ]);
    expect(streamSegments('  lead', 0, 99).map((s) => s.text)).toEqual(['  ', 'lead']);
    expect(STREAM_WORD_FADE).toEqual({ className: 'acc-word-in', durationMs: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
  });

  it('scoreOption folds accents and reads keywords; listItemKey reads id or value', () => {
    expect(scoreOption('contains', { value: 'r', label: 'Résumé screener' }, 'resume')).toBe(1);
    expect(scoreOption('startsWith', { value: 'r', label: 'Billing', keywords: ['invoices'] }, 'inv')).toBe(1);
    expect(scoreOption('startsWith', { value: 'r', label: 'Billing' }, 'ill')).toBe(0);
    expect(scoreOption(false, { value: 'r', label: 'x' }, 'zzz')).toBe(1);
    expect(listItemKey({ id: 7 })).toBe('7');
    expect(listItemKey({ value: 'v' })).toBe('v');
  });
});
