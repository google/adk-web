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

// The pure parts of the direct-manipulation family (unit project): box geometry, span lanes and overlap, the grid,
// and the default announcements from the copy file.
import { describe, expect, it } from 'vitest';
import { onGrid } from '../common.ts';
import { moveMessage } from '../move.ts';
import { resizeMessage } from '../resize.ts';
import { resizeBox, resizeCursors } from '../resizeBox.ts';
import { isSpanFree, spansMessage, stackSpans } from '../spans.ts';

const box = { x: 10, y: 10, width: 100, height: 50 };

describe('resizeBox', () => {
  it('moves the edges a handle holds and keeps the opposite ones', () => {
    expect(resizeBox(box, 'se', 20, 10)).toEqual({ x: 10, y: 10, width: 120, height: 60 });
    expect(resizeBox(box, 'nw', 20, 10)).toEqual({ x: 30, y: 20, width: 80, height: 40 });
    expect(resizeBox(box, 'e', 20, 99)).toEqual({ x: 10, y: 10, width: 120, height: 50 });
  });

  it('keeps the minimum, the maximum and the bounds', () => {
    expect(resizeBox(box, 'w', 500, 0, { min: { width: 20, height: 20 } })).toEqual({ x: 90, y: 10, width: 20, height: 50 });
    expect(resizeBox(box, 'e', 500, 0, { max: { width: 150, height: 200 } }).width).toBe(150);
    expect(resizeBox(box, 'e', 500, 0, { bounds: { left: 0, top: 0, right: 200, bottom: 200 } }).width).toBe(190);
    expect(resizeBox(box, 'move', 500, -500, { bounds: { left: 0, top: 0, right: 200, bottom: 200 } })).toEqual({ ...box, x: 100, y: 0 });
  });

  it('keeps an aspect ratio, a corner following the side that changed more', () => {
    const next = resizeBox(box, 'se', 100, 0, { aspect: 2 });
    expect(next).toEqual({ x: 10, y: 10, width: 200, height: 100 });
    const edge = resizeBox(box, 's', 0, 50, { aspect: 2 });
    expect(edge.height).toBe(100);
    expect(edge.width).toBe(200);
    expect(edge.x).toBe(-40);
  });

  it('names a cursor for every handle', () => {
    expect(resizeCursors.e).toBe('ew-resize');
    expect(resizeCursors.nw).toBe('nwse-resize');
    expect(resizeCursors.move).toBe('move');
  });
});

describe('spans', () => {
  const spans = [
    { id: 'a', track: 't', start: 0, end: 30 },
    { id: 'b', track: 't', start: 10, end: 20 },
    { id: 'c', track: 't', start: 25, end: 40 },
    { id: 'd', track: 't', start: 40, end: 50 },
    { id: 'e', track: 'u', start: 0, end: 10 },
  ];

  it('stacks overlapping spans into lanes that share a count, and leaves touching ones alone', () => {
    const lanes = stackSpans(spans);
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 2 });
    expect(lanes.get('b')).toEqual({ lane: 1, lanes: 2 });
    expect(lanes.get('c')).toEqual({ lane: 1, lanes: 2 });
    expect(lanes.get('d')).toEqual({ lane: 0, lanes: 1 });
    expect(lanes.get('e')).toEqual({ lane: 0, lanes: 1 });
  });

  it('tells whether a span overlaps another on its track', () => {
    expect(isSpanFree(spans, { id: 'x', track: 't', start: 50, end: 60 })).toBe(true);
    expect(isSpanFree(spans, { id: 'x', track: 't', start: 45, end: 60 })).toBe(false);
    expect(isSpanFree(spans, { id: 'x', track: 'u', start: 10, end: 20 })).toBe(true);
    expect(isSpanFree(spans, { ...(spans[3] as (typeof spans)[number]) })).toBe(true);
  });
});

describe('grid and messages', () => {
  it('rounds to a grid without float smear', () => {
    expect(onGrid(0.30000000000000004, 0.01)).toBe(0.3);
    expect(onGrid(0.619, 0.001)).toBe(0.619);
    expect(onGrid(287, 16, 280)).toBe(280);
  });

  it('announces from the copy file', () => {
    expect(moveMessage({ keys: ['a'], label: 'Planner', x: 8, y: 16 })).toBe('Planner moved to 8, 16.');
    expect(moveMessage({ keys: ['a', 'b'], label: 'Planner', x: 8, y: 16 })).toBe('2 items moved to 8, 16.');
    expect(resizeMessage('collapsed', { label: 'Side panel', size: 0 })).toBe('Side panel collapsed.');
    expect(resizeMessage('reset', { label: 'Side panel', size: 280 })).toBe('Side panel reset to 280.');
    expect(spansMessage({ type: 'draw', label: 'Run 3' })).toBe('Added Run 3.');
    expect(spansMessage({ type: 'cancel', label: 'Run 3' })).toBe('Put back Run 3.');
  });
});
