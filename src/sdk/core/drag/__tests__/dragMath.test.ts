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

// The drag family's pure helpers (unit project, no DOM): orders, hit tests, tree rows, lists, the spring, the lift,
// the edge velocity, the messages and settleDraft.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SDK_REORDER_MESSAGES } from '../../../../copy/sdkDrag.ts';
import { createStore } from '../../kernel/store.ts';
import { edgeVelocity, ACC_AUTO_SCROLL_LIST, ACC_AUTO_SCROLL_SECTIONS } from '../autoScroll.ts';
import { ACC_DRAG_SLOP, dragThreshold, isDrag, TOUCH_HOLD_MS } from '../bindDrag.ts';
import { ACC_GLIDE, ACC_LAND, liftFor, glideFrames, glideProgress } from '../dragPreview.ts';
import { ACC_REORDER, REORDER_PRESETS, columnsOf, dropIndex, gathered, gridDropIndex, movedTo, nearestIndex, reorderMessage } from '../reorder.ts';
import { settleDraft } from '../settleDraft.ts';
import { listWith, sameLists, transferMessage, transferred } from '../transfer.ts';
import { depthRange, movedRows, placeOf, subtreeEnd, treeReorderMessage, type TreeReorderRow } from '../treeReorder.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('orders', () => {
  it('movedTo moves one key or a block, and returns the same array when nothing moves', () => {
    const order = ['a', 'b', 'c', 'd'];
    expect(movedTo(order, 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(movedTo(order, ['b', 'd'], 0)).toEqual(['b', 'd', 'a', 'c']);
    expect(movedTo(order, 'c', 99)).toEqual(['a', 'b', 'd', 'c']);
    expect(movedTo(order, 'b', 1)).toBe(order);
  });

  it('gathered pulls a group into one block where the picked item sits', () => {
    expect(gathered(['a', 'b', 'c', 'd', 'e'], 'c', ['a', 'c', 'e'])).toEqual(['b', 'a', 'c', 'e', 'd']);
    expect(gathered(['a', 'b'], 'a', ['a'])).toEqual(['a', 'b']);
  });

  it('dropIndex counts passed middles, mirrored right to left', () => {
    expect(dropIndex([10, 30, 50], 35)).toBe(2);
    expect(dropIndex([50, 30, 10], 35, true)).toBe(1);
  });

  it('gridDropIndex counts whole rows above and passed cells on the probe row', () => {
    const rects = [0, 1, 2, 3].map((i) => ({ left: (i % 2) * 100, right: (i % 2) * 100 + 90, top: Math.floor(i / 2) * 50, bottom: Math.floor(i / 2) * 50 + 40 }));
    expect(gridDropIndex(rects, { x: 150, y: 60 })).toBe(4);
    expect(gridDropIndex(rects, { x: 20, y: 60 })).toBe(2);
    // Right to left, the first cell of a row sits on the right.
    const mirrored = rects.map((rect) => ({ ...rect, left: 100 - rect.left, right: 190 - rect.left }));
    expect(gridDropIndex(mirrored, { x: 150, y: 60 }, true)).toBe(2);
    expect(gridDropIndex(mirrored, { x: 60, y: 60 }, true)).toBe(3);
  });

  it('nearestIndex picks the slot whose centre is nearest (ACC key metrics)', () => {
    const rects = [
      { left: 0, right: 100, top: 0, bottom: 100 },
      { left: 104, right: 204, top: 0, bottom: 100 },
      { left: 0, right: 100, top: 104, bottom: 204 },
    ];
    expect(nearestIndex(rects, { x: 150, y: 40 })).toBe(1);
    expect(nearestIndex(rects, { x: 40, y: 170 })).toBe(2);
  });

  it('columnsOf counts the first row', () => {
    expect(columnsOf([0, 0, 0.5, 40, 40])).toBe(3);
    expect(columnsOf([])).toBe(1);
  });
});

describe('tree rows', () => {
  const rows: TreeReorderRow[] = [
    { key: 'a', depth: 0 },
    { key: 'a1', depth: 1 },
    { key: 'a1x', depth: 2 },
    { key: 'a2', depth: 1 },
    { key: 'b', depth: 0 },
  ];

  it('subtreeEnd stops past the deeper rows', () => {
    expect(subtreeEnd(rows, 0)).toBe(4);
    expect(subtreeEnd(rows, 1)).toBe(3);
    expect(subtreeEnd(rows, 4)).toBe(5);
  });

  it('placeOf finds the parent and the place among siblings', () => {
    expect(placeOf(rows, 3)).toEqual({ parent: 0, position: 1 });
    expect(placeOf(rows, 4)).toEqual({ parent: undefined, position: 1 });
  });

  it('depthRange keeps a block from stealing children and honors maxDepth', () => {
    expect(depthRange(rows[1], rows[2])).toEqual({ min: 2, max: 2 });
    expect(depthRange(rows[3], rows[4])).toEqual({ min: 0, max: 2 });
    expect(depthRange(rows[3], rows[4], 1)).toEqual({ min: 0, max: 1 });
  });

  it('movedRows moves a block with its children and shifts their depths', () => {
    expect(movedRows(rows, 'a1', null, 0).map((row) => `${row.key}:${row.depth}`)).toEqual(['a:0', 'a2:1', 'b:0', 'a1:0', 'a1x:1']);
    expect(movedRows(rows, 'a1', 'a2', 1)).toBe(rows);
  });
});

describe('lists', () => {
  it('transferred takes an item out and puts it in another list', () => {
    const lists = { todo: ['a', 'b'], done: ['c'] };
    expect(transferred(lists, 'a', 'done', 0)).toEqual({ todo: ['b'], done: ['a', 'c'] });
    expect(listWith(lists, 'c')).toBe('done');
    expect(sameLists(lists, { todo: ['a', 'b'], done: ['c'] })).toBe(true);
    expect(sameLists(lists, { todo: ['b', 'a'], done: ['c'] })).toBe(false);
  });
});

describe('ACC numbers', () => {
  it('keeps ACC slop 6px, the 3px UI SDK threshold, and a 300ms touch hold', () => {
    expect(ACC_DRAG_SLOP).toBe(6);
    expect(dragThreshold).toBe(3);
    expect(TOUCH_HOLD_MS).toBe(300);
    expect(isDrag(2, 2)).toBe(false);
    expect(isDrag(0, -3)).toBe(true);
    expect(isDrag(5, 0, ACC_DRAG_SLOP)).toBe(false);
    // R12: ACC measures its slop as a straight line (Math.hypot): a 4.5px diagonal press lifts.
    expect(isDrag(4.5, 4.5, ACC_DRAG_SLOP)).toBe(false);
    expect(isDrag(4.5, 4.5, ACC_DRAG_SLOP, 'euclidean')).toBe(true);
    expect(isDrag(3, 4, ACC_DRAG_SLOP, 'euclidean')).toBe(false);
  });

  it('samples the compositor spring: 88% by 150ms, settled by 320ms, 24 steps', () => {
    expect(ACC_GLIDE).toEqual({ duration: 320, steps: 24, stiffness: 600 });
    expect(glideProgress(150)).toBeCloseTo(0.88, 2);
    expect(glideProgress(300)).toBeGreaterThan(0.99);
    const frames = glideFrames(100, 0);
    expect(frames).toHaveLength(25);
    expect(frames[0].transform).toBe('translate(100px, 0px)');
    expect(frames[24].transform).toBe('none');
  });

  it('lands in 200ms on the standard curve and caps the lift by size', () => {
    expect(ACC_LAND).toEqual({ duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    expect(liftFor(0)).toBe(1.025);
    expect(liftFor(300)).toBeCloseTo(1.0133, 3);
    expect(liftFor(40)).toBe(1.025);
  });

  it('keeps the defaults and the five copies as presets', () => {
    // R17: the default ghost lifts (the docs promise 1.025, capped to a 2px edge move).
    expect(ACC_REORDER).toMatchObject({ slop: 6, preview: { lift: true }, politeness: 'polite', cueTarget: 'card' });
    expect(Object.keys(REORDER_PRESETS).sort()).toEqual(['columns', 'homeGroups', 'keyMetrics', 'onboardingMetrics', 'pickOrder']);
    expect(REORDER_PRESETS.pickOrder.autoScroll).toEqual({ edge: 40, speed: 12, bandCap: false });
    expect(REORDER_PRESETS.homeGroups).toMatchObject({ cueTarget: 'section', autoScroll: { edge: 48, speed: 16, bandCap: false } });
    expect(REORDER_PRESETS.keyMetrics).toMatchObject({ crossKeys: true, hit: 'nearest', keyboard: 'direct' });
    expect(ACC_AUTO_SCROLL_LIST.edge).toBe(40);
    expect(ACC_AUTO_SCROLL_SECTIONS.speed).toBe(16);
  });

  it('edgeVelocity speeds up toward the edge and is zero in the middle', () => {
    expect(edgeVelocity(250, 0, 500, 48, 18)).toBe(0);
    expect(edgeVelocity(0, 0, 500, 48, 18)).toBe(-18);
    expect(edgeVelocity(476, 0, 500, 48, 18)).toBeCloseTo(9);
    expect(edgeVelocity(10, 0, 30, 48, 18)).toBeCloseTo(-0); // a 30px box gets a 10px band
    // R8: ACC's lists keep their full band in a short scroller (no one-third cap), and past the edge run at full speed.
    expect(edgeVelocity(30, 0, 100, 40, 12, false)).toBeCloseTo(-12 * (10 / 40));
    expect(edgeVelocity(-30, 0, 100, 40, 12, false)).toBe(-12);
  });
});

describe('messages', () => {
  it('says the item, a group count, its place and the total, from the copy lane file', () => {
    const say = { key: 'cost', label: 'Cost', count: 1, position: 2, total: 5 };
    expect(reorderMessage({ ...say, type: 'grab' })).toBe('Cost picked up, 2 of 5.');
    expect(reorderMessage({ ...say, type: 'moved' })).toBe('Cost moved to 2 of 5');
    expect(reorderMessage({ ...say, type: 'drop', count: 3 })).toBe('3 items moved to 2 of 5');
    expect(reorderMessage({ ...say, type: 'stay', count: 3 })).toBe('3 items are back in their places, 2 of 5. They did not move.');
    expect(reorderMessage({ ...say, type: 'stay' })).toBe('Cost is back in its place, 2 of 5. It did not move.');
    expect(SDK_REORDER_MESSAGES.cancel(say)).toBe('Cost is back in its place, 2 of 5.');
    expect(transferMessage({ type: 'drop', key: 'a', label: 'A', list: 'Done', position: 1, total: 2 })).toBe('A dropped in Done, 1 of 2.');
    expect(treeReorderMessage({ type: 'move', key: 'a', label: 'A', parent: 'Router', level: 2, position: 1, total: 3 })).toBe('A, level 2 in Router, 1 of 3.');
  });
});

describe('settleDraft', () => {
  it('clears at once when the value already moved', () => {
    const store = createStore({ value: 1 });
    const clear = vi.fn();
    settleDraft(store, () => store.get().value, 0, clear);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('waits for a controlled value, else clears after the timeout', () => {
    vi.useFakeTimers();
    const store = createStore({ value: 1 });
    const clear = vi.fn();
    settleDraft(store, () => store.get().value, 1, clear);
    expect(clear).not.toHaveBeenCalled();
    store.set({ value: 2 });
    expect(clear).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(clear).toHaveBeenCalledTimes(1);
    const later = vi.fn();
    settleDraft(store, () => store.get().value, 2, later, { timeout: 50 });
    vi.advanceTimersByTime(50);
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('returns a cleanup that leaves no timer and no listener after destroy', () => {
    vi.useFakeTimers();
    const store = createStore({ value: 1 });
    const clear = vi.fn();
    const stop = settleDraft(store, () => store.get().value, 1, clear);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    store.set({ value: 3 });
    expect(clear).not.toHaveBeenCalled();
  });
});
