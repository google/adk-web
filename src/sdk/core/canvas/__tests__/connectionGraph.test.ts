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

import { describe, expect, it, vi } from 'vitest';
import {
  computeConnectionHighlight,
  connectionNodeHighlightOf,
  measureConnectionEdges,
  orderConnectionEdges,
  type ConnectionLogicalEdge,
} from '../connectionGraph.ts';

function fakeEl(left: number, top: number, width: number, height: number) {
  const spy = vi.fn(() => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }));
  return { el: { getBoundingClientRect: spy } as unknown as Element, spy };
}

describe('core/canvas/connectionGraph', () => {
  it('isolates hovered source, incident edges, and connected peers while dimming unrelated nodes', () => {
    const edges: ConnectionLogicalEdge[] = [
      { key: 's0-t0', sourceIndex: 0, targetIndex: 0, state: 'connected' },
      { key: 's1-t1', sourceIndex: 1, targetIndex: 1, state: 'connected' },
    ];
    const hovered = { role: 'source' as const, index: 0 };
    const sets = computeConnectionHighlight(hovered, edges, false)!;

    expect([...sets.activeEdges]).toEqual(['s0-t0']);
    expect(connectionNodeHighlightOf(hovered, sets, 'source', 0)).toBe('direct');
    expect(connectionNodeHighlightOf(hovered, sets, 'target', 0)).toBe('connected');
    expect(connectionNodeHighlightOf(hovered, sets, 'source', 1)).toBe('dimmed');
    expect(connectionNodeHighlightOf(hovered, sets, 'target', 1)).toBe('dimmed');

    const ordered = orderConnectionEdges(edges, sets.activeEdges);
    expect(ordered.map((e) => e.key)).toEqual(['s1-t1', 's0-t0']);
  });

  it('prefers non-available opposite edges when traversing through a gateway node (via)', () => {
    const edges: ConnectionLogicalEdge[] = [
      { key: 's0-v', sourceIndex: 0, via: true, state: 'connected' },
      { key: 'v-t0', targetIndex: 0, via: true, state: 'connected' },
      { key: 'v-t1', targetIndex: 1, via: true, state: 'available' },
    ];
    const hovered = { role: 'source' as const, index: 0 };
    const sets = computeConnectionHighlight(hovered, edges, true)!;

    expect(sets.activeVia).toBe(true);
    expect(sets.activeEdges.has('s0-v')).toBe(true);
    expect(sets.activeEdges.has('v-t0')).toBe(true);
    expect(sets.activeEdges.has('v-t1')).toBe(false);
    expect(connectionNodeHighlightOf(hovered, sets, 'via')).toBe('connected');
    expect(connectionNodeHighlightOf(hovered, sets, 'target', 0)).toBe('connected');
    expect(connectionNodeHighlightOf(hovered, sets, 'target', 1)).toBe('dimmed');
  });

  it('measures dense edges in a single O(V) getBoundingClientRect pass per node', () => {
    const root = fakeEl(10, 20, 600, 300);
    const s0 = fakeEl(10, 40, 120, 40);
    const s1 = fakeEl(10, 120, 120, 40);
    const t0 = fakeEl(450, 40, 140, 40);
    const t1 = fakeEl(450, 120, 140, 40);
    const t2 = fakeEl(450, 200, 140, 40);

    const edges: ConnectionLogicalEdge[] = [];
    for (let si = 0; si < 2; si++) {
      for (let ti = 0; ti < 3; ti++) {
        edges.push({ key: `s${si}-t${ti}`, sourceIndex: si, targetIndex: ti, state: 'connected' });
      }
    }

    const measured = measureConnectionEdges(
      root.el,
      edges,
      new Map([
        [0, s0.el],
        [1, s1.el],
      ]),
      new Map([
        [0, t0.el],
        [1, t1.el],
        [2, t2.el],
      ]),
      null,
    );

    expect(measured).toHaveLength(6);
    expect(measured[0]).toMatchObject({ key: 's0-t0', x1: 120, y1: 40, x2: 440, y2: 40 });
    // Each node is read once even though 6 edges touch it.
    expect(s0.spy).toHaveBeenCalledTimes(1);
    expect(s1.spy).toHaveBeenCalledTimes(1);
    expect(t0.spy).toHaveBeenCalledTimes(1);
    expect(t1.spy).toHaveBeenCalledTimes(1);
    expect(t2.spy).toHaveBeenCalledTimes(1);
  });
});
