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

import { describe, expect, it } from 'vitest';
import { ancestorIds, buildTrajectory } from '../model.ts';
import { OVERVIEW, collapseRow, detailSelection, expandRow, initialTree, nextError, selectLeaf, selectRow, toggleRow, visibleRows } from '../selection.ts';
import { coreRun, harnessRun } from './fixtures.ts';

const episodes = [
  { start: 0, end: 1, key: 'explore', label: 'Read', token: 'blue' as const },
  { start: 2, end: 4, key: 'edit', label: 'Fix', token: 'orange' as const },
];
const traj = () => buildTrajectory(harnessRun(), { merged: true, episodes });
const ids = (t: ReturnType<typeof traj>, s: ReturnType<typeof initialTree>, q = '') => visibleRows(t, s.collapsed, s.sel, q).rows.map((r) => r.id);

describe('selection rule (N4)', () => {
  it('every way of selecting expands the parents and focuses the row', () => {
    const t = traj();
    const closed = initialTree(OVERVIEW, ['e2', 't1']);
    expect(ids(t, closed)).toEqual(['t1']);
    for (const s of [selectRow(t, closed, 's4'), selectLeaf(t, closed, 4)]) {
      expect(s.sel).toBe('s4');
      expect(s.focus).toBe('s4');
      expect(ids(t, s)).toContain('s4');
    }
  });

  it('collapsing a parent that holds the selection moves the selection onto it', () => {
    const t = traj();
    const s = collapseRow(t, selectRow(t, initialTree(null), 's4'), 'e2');
    expect(s.sel).toBe('e2');
    expect(ids(t, s)).toContain('e2');
    expect(ids(t, s)).not.toContain('s4');
  });

  it('collapsing a parent that does not hold the selection keeps it', () => {
    const t = traj();
    const s = collapseRow(t, selectRow(t, initialTree(null), 's2'), 'e2');
    expect(s.sel).toBe('s2');
  });

  it('toggle expands a collapsed group and collapses an open one', () => {
    const t = traj();
    const s0 = initialTree(null);
    const s1 = toggleRow(t, s0, 'e1');
    expect(s1.collapsed.has('e1')).toBe(true);
    expect(toggleRow(t, s1, 'e1').collapsed.has('e1')).toBe(false);
    expect(expandRow(s1, 'e1').focus).toBe('e1');
  });

  it('a search keeps matches, their parents and the selection, and counts the matches', () => {
    const t = traj();
    const s = selectRow(t, initialTree(null, ['e1']), 's1');
    const { rows, matches } = visibleRows(t, s.collapsed, s.sel, 'pytest');
    expect(matches).toBe(1);
    expect(rows.map((r) => r.id)).toEqual(['t1', 'e1', 's1', 'e2', 's4']);
    expect(visibleRows(t, s.collapsed, s.sel, 'zzz').matches).toBe(0);
  });

  it('the Turn filter keeps the picked turns and every row under them; nothing picked keeps all (`[turn filter]`)', () => {
    const t = buildTrajectory(coreRun());
    const turns = t.rows.filter((r) => r.parent === null && r.kind === 'turn');
    expect(turns).toHaveLength(2);
    const all = visibleRows(t, new Set(), null, '').rows;
    expect(visibleRows(t, new Set(), null, '', new Set()).rows).toEqual(all);
    const second = visibleRows(t, new Set(), null, '', new Set([turns[1].id])).rows;
    expect(second[0].id).toBe(turns[1].id);
    expect(second.length).toBeGreaterThan(1);
    expect(second.every((r) => r.id === turns[1].id || ancestorIds(t, r.id).includes(turns[1].id))).toBe(true);
    expect(second.length + visibleRows(t, new Set(), null, '', new Set([turns[0].id])).rows.length).toBe(all.length);
    expect(visibleRows(t, new Set(), null, '', new Set([turns[0].id, turns[1].id])).rows).toEqual(all);
    // With a search, the filter still holds: a match in another turn stays out.
    expect(visibleRows(t, new Set(), null, 'cancel_order', new Set([turns[0].id])).matches).toBe(0);
  });

  it('the error jump goes to the next failing leaf and wraps', () => {
    const t = traj();
    expect(nextError(t, initialTree(null))?.id).toBe('s4');
    expect(nextError(t, selectRow(t, initialTree(null), 's5'))?.id).toBe('s4');
  });

  it('below the split width nothing is open until the person picks, and the overview is the default in split', () => {
    const t = traj();
    const fresh = initialTree(OVERVIEW);
    expect(detailSelection(fresh, 'split')).toBe(OVERVIEW);
    expect(detailSelection(fresh, 'drill')).toBeNull();
    expect(detailSelection(selectRow(t, fresh, 's2'), 'drill')).toBe('s2');
  });
});
