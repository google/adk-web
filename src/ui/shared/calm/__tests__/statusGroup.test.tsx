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

// Key metrics as one connected group (the shapes change, never
// the color): cells 4px apart, UI kit small (8px) inner corners, the
// card corner on the group's outer corners, corners given by each cell's place in every column count the grid can pick, a
// short last row's step rounded as a second outer corner, on the in-page card's colors. Owner: `accStatusGroup.ts`, read
// by `AccStatusCard.tsx` and `AccStatusGrid.tsx`.
import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ACC_CARD_SURFACE } from '../../card.ts';
import { ACC_STATUS_CELL, ACC_STATUS_MORPH, statusCornersOf, statusGroupLayoutOf, statusTailCornersOf, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../../../platform/shared/calm/StatusGrid.tsx';
import { statusFillOf } from '../groupFill.ts';
import {
  ACC_GROUP_CORNERS,
  ACC_GROUP_GAP,
  ACC_GROUP_GAP_PX,
  ACC_GROUP_INNER,
  ACC_GROUP_OUTER,
  groupCornerClass,
  groupLeadCornerClass,
  groupLeadOuterCorners,
  groupLeadStackCornerClass,
  groupLeadStackOuterCorners,
  groupOuterCorners,
  groupTailOuterCorners,
} from '../statusGroup.ts';

/**
 * The rule restated from geometry, independently of the owner: walk the group's outline. A corner of a cell is on the
 * group's outline as a convex corner exactly when no cell touches either of the two edges that meet there.
 */
const expected = (index: number, count: number, columns: number) => {
  const cols = Math.min(columns, count);
  const cells = new Set(Array.from({ length: count }, (_, i) => `${Math.floor(i / cols)},${i % cols}`));
  const r = Math.floor(index / cols);
  const c = index % cols;
  const has = (dr: number, dc: number) => c + dc >= 0 && c + dc < cols && cells.has(`${r + dr},${c + dc}`);
  return { ss: !has(-1, 0) && !has(0, -1), se: !has(-1, 0) && !has(0, 1), es: !has(1, 0) && !has(0, -1), ee: !has(1, 0) && !has(0, 1) };
};

describe('the connected group (`[kpi group]`)', () => {
  it('reads the shape: the 4px group gap, UI kit small inside and the card corner outside, on main’s colors', () => {
    expect(ACC_GROUP_GAP_PX).toBe(4);
    expect(ACC_GROUP_GAP).toBe(`gap-[${ACC_GROUP_GAP_PX}px]`);
    expect(ACC_GROUP_INNER).toBe('rounded-small');
    expect(ACC_GROUP_OUTER).toBe('rounded-card');
    // The cell keeps the in-page card's fill and inside edge: no tonal fill comes with the shape.
    expect(ACC_STATUS_CELL).toContain(ACC_CARD_SURFACE);
    expect(ACC_STATUS_CELL).not.toMatch(/acc-tonal-fill|surface-dim/);
    // A changed corner eases over 150ms on the standard curve, never under reduced motion; the frame itself has no
    // transition (a host turns the morph on once it has painted).
    expect(ACC_STATUS_MORPH).toBe('transition-[border-radius] duration-short3 ease-standard motion-reduce:transition-none');
    expect(ACC_STATUS_CELL).not.toMatch(/transition/);
  });

  it('gives every cell its corners from its place, in every column count and every count up to twelve', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++)
        for (let i = 0; i < count; i++) expect(groupOuterCorners(i, count, columns), `${i} of ${count} on ${columns}`).toEqual(expected(i, count, columns));
  });

  it('keeps one outline: exactly four outer corners when the rows are full, five when a short last row leaves a step', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++) {
        const cols = Math.min(columns, count);
        const outer = Array.from({ length: count }, (_, i) => groupOuterCorners(i, count, columns)).reduce(
          (n, k) => n + ACC_GROUP_CORNERS.filter((c) => k[c]).length,
          0,
        );
        // One cell alone is the whole outline; a single column or row of cells has four outer corners; an L has five.
        const short = count % cols !== 0 && count > cols;
        expect(outer, `${count} on ${columns}`).toBe(short ? 5 : 4);
      }
  });

  it('rounds the step a short last row leaves, and keeps the step’s inside corners small', () => {
    // 5 cells on 3 columns: 3 + 2.
    expect(groupOuterCorners(2, 5, 3)).toEqual({ ss: false, se: true, es: false, ee: true }); // over the empty slot
    expect(groupOuterCorners(4, 5, 3)).toEqual({ ss: false, se: false, es: false, ee: true }); // the short row's last
    expect(groupOuterCorners(3, 5, 3)).toEqual({ ss: false, se: false, es: true, ee: false });
    // 3 cells on 2 columns (the Manager's Home under 900px): 2 + 1.
    expect(groupOuterCorners(1, 3, 2)).toEqual({ ss: false, se: true, es: false, ee: true });
    expect(groupOuterCorners(2, 3, 2)).toEqual({ ss: false, se: false, es: true, ee: true });
  });

  it('writes logical per-corner classes, with the wide columns under their variant only where a corner changes', () => {
    expect(groupCornerClass(0, 1, { columns: 1 })).toBe('rounded-ss-card rounded-se-card rounded-es-card rounded-ee-card');
    // Four cells: two by two under 900px, four across from it.
    expect(statusGroupLayoutOf(4)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 4 } });
    expect(statusCornersOf(1, 4)).toBe('rounded-ss-small rounded-se-card min-[900px]:rounded-se-small max-sm:rounded-se-small rounded-es-small rounded-ee-small');
    // The last of four: the bottom end of the 2 by 2, and the top end too from 900px.
    expect(statusCornersOf(3, 4)).toBe('rounded-ss-small rounded-se-small min-[900px]:rounded-se-card rounded-es-small max-sm:rounded-es-card rounded-ee-card');
    expect(statusCornersOf(1, 2)).toBe('rounded-ss-small rounded-se-card max-sm:rounded-se-small rounded-es-small max-sm:rounded-es-card rounded-ee-card');
    expect(statusGroupLayoutOf(1)).toEqual({ columns: 1 });
    expect(statusGroupLayoutOf(2)).toEqual({ columns: 2 });
    expect(statusGroupLayoutOf(3)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 3 } });
    expect(statusGroupLayoutOf(4)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 4 } });
    expect(statusGroupLayoutOf(5)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 3 } });
    expect(statusGroupLayoutOf(6)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 3 } });
    expect(statusGroupLayoutOf(7)).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 4 } });
    // Every corner class is the card corner or UI kit small, never a px value.
    for (let n = 1; n <= 8; n++)
      for (let i = 0; i < n; i++)
        for (const c of statusCornersOf(i, n).split(' ')) expect(c).toMatch(/^(min-\[900px\]:|max-sm:)?rounded-(ss|se|es|ee)-(card|small)$/);
  });

  it('connects a full-width tail card 4px under the grid as one cluster (`[connected cluster]`)', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++) {
        const cols = Math.min(columns, count);
        const tailRow = Math.floor((count - 1) / cols) + 1;
        const occupied = new Set([
          ...Array.from({ length: count }, (_, i) => `${Math.floor(i / cols)},${i % cols}`),
          ...Array.from({ length: cols }, (_, c) => `${tailRow},${c}`),
        ]);
        const has = (r: number, c: number) => c >= 0 && c < cols && occupied.has(`${r},${c}`);
        for (let i = 0; i < count; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          expect(groupOuterCorners(i, count, columns, true), `cell ${i} of ${count} on ${columns}`).toEqual({
            ss: !has(r - 1, c) && !has(r, c - 1),
            se: !has(r - 1, c) && !has(r, c + 1),
            es: !has(r + 1, c) && !has(r, c - 1),
            ee: !has(r + 1, c) && !has(r, c + 1),
          });
        }
        expect(groupTailOuterCorners(count, columns), `tail of ${count} on ${columns}`).toEqual({
          ss: !has(tailRow - 1, 0),
          se: !has(tailRow - 1, cols - 1),
          es: true,
          ee: true,
        });
      }
    expect(statusTailCornersOf(4)).toBe('rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card');
    expect(statusTailCornersOf(8)).toBe('rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card');
    expect(statusTailCornersOf(3)).toBe('rounded-ss-small rounded-se-card min-[900px]:rounded-se-small max-sm:rounded-se-small rounded-es-card rounded-ee-card');
  });

  it('connects a full-width lead card 4px over the grid as one group (`[lead card]`)', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++) {
        const cols = Math.min(columns, count);
        const occupied = new Set([
          ...Array.from({ length: count }, (_, i) => `${Math.floor(i / cols)},${i % cols}`),
          ...Array.from({ length: cols }, (_, c) => `-1,${c}`),
        ]);
        const has = (r: number, c: number) => c >= 0 && c < cols && occupied.has(`${r},${c}`);
        for (let i = 0; i < count; i++) {
          const r = Math.floor(i / cols);
          const c = i % cols;
          expect(groupOuterCorners(i, count, columns, false, true), `cell ${i} of ${count} on ${columns}`).toEqual({
            ss: !has(r - 1, c) && !has(r, c - 1),
            se: !has(r - 1, c) && !has(r, c + 1),
            es: !has(r + 1, c) && !has(r, c - 1),
            ee: !has(r + 1, c) && !has(r, c + 1),
          });
        }
        // The lead spans the grid's own tracks: its bottom end is outer only over the empty slot of a short first row.
        expect(groupLeadOuterCorners(count, columns), `lead over ${count} on ${columns}`).toEqual({ ss: true, se: true, es: false, ee: count < columns });
      }
    // No cells under it: the lead stands alone.
    expect(groupLeadOuterCorners(0, 2)).toEqual({ ss: true, se: true, es: true, ee: true });
    // Monitoring's charts: one column, two from lg.
    const monitoring = { columns: 1, at: { variant: 'lg', columns: 2 } };
    expect(groupLeadCornerClass(4, monitoring)).toBe('rounded-ss-card rounded-se-card rounded-es-small rounded-ee-small');
    expect(groupLeadCornerClass(1, monitoring)).toBe('rounded-ss-card rounded-se-card rounded-es-small rounded-ee-small lg:rounded-ee-card');
    // Below sm the pair stacks, so the first cell's bottom start meets the second there.
    expect(groupCornerClass(0, 2, { columns: 2 }, false, true)).toBe('rounded-ss-small rounded-se-small rounded-es-card max-sm:rounded-es-small rounded-ee-small');
  });

  it('stacks several full-width leads over the grid as one group (`[panel blocks]`)', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 0; count <= 6; count++)
        for (let leads = 1; leads <= 3; leads++)
          for (let i = 0; i < leads; i++) {
            const last = i === leads - 1;
            const under = groupLeadOuterCorners(count, columns);
            // The top lead takes the card corner on top; only the bottom lead meets the grid, as one lead would.
            expect(groupLeadStackOuterCorners(i, leads, count, columns), `lead ${i} of ${leads} over ${count} on ${columns}`).toEqual({
              ss: i === 0,
              se: i === 0,
              es: last && under.es,
              ee: last && under.ee,
            });
          }
    // One lead is the lead card.
    for (let count = 0; count <= 6; count++) expect(groupLeadStackOuterCorners(0, 1, count, 2)).toEqual(groupLeadOuterCorners(count, 2));
    // Two notices over two tiles: the seam between the notices and the one under them are small.
    expect(groupLeadStackCornerClass(0, 2, 2, { columns: 2 })).toBe('rounded-ss-card rounded-se-card rounded-es-small rounded-ee-small');
    expect(groupLeadStackCornerClass(1, 2, 2, { columns: 2 })).toBe('rounded-ss-small rounded-se-small rounded-es-small rounded-ee-small');
    // Notices alone: the bottom one closes the group.
    expect(groupLeadStackCornerClass(1, 2, 0, { columns: 1 })).toBe('rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card');
  });
});

const status = (id: string): Status => ({ id, title: id, value: '1' });

describe('AccStatusGrid as one group', () => {
  it('lays its cells 4px apart, each with its span and corners from the filled group (`[group fill]`), and never clips the group', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const { container } = render(
      <ThemeProvider>
        <StatusGrid statuses={ids.map(status)} onReorder={() => undefined} />
      </ThemeProvider>,
    );
    const fill = statusFillOf(ids.length, 4);
    const ul = container.querySelector('[data-acc-status-grid]')!;
    expect(ul.className.split(/\s+/)).toContain(ACC_GROUP_GAP);
    for (const c of fill.grid.split(' ')) expect(ul.className.split(/\s+/)).toContain(c);
    expect(ul.className).not.toMatch(/overflow-(hidden|clip)/);
    expect(ul.hasAttribute('data-acc-held')).toBe(false);
    ids.forEach((id, i) => {
      const cell = document.getElementById(id)!;
      for (const c of fill.cellCorners(i).split(' ')) expect(cell.className.split(/\s+/)).toContain(c);
      for (const c of fill.cellSpan(i).split(' ')) expect(cell.closest('li')!.className.split(/\s+/)).toContain(c);
      expect(cell.className).not.toMatch(/overflow-(hidden|clip)/);
      expect(cell.closest('li')!.className).not.toMatch(/overflow-(hidden|clip)/);
    });
  });

  it('turns the corner morph on only once it has painted its cards, and off in the commit where cards come or go', async () => {
    const frames = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    const morphs = () => ['a', 'b', 'c', 'd', 'e'].filter((id) => document.getElementById(id)).map((id) => document.getElementById(id)!.className.includes(ACC_STATUS_MORPH));
    const draw = (ids: string[]) => (
      <ThemeProvider>
        <StatusGrid statuses={ids.map(status)} onReorder={() => undefined} />
      </ThemeProvider>
    );
    const { rerender } = render(draw(['a', 'b', 'c']));
    // The first paint: no transition, so a corner class the runtime Tailwind compiles late never eases from 0px.
    expect(morphs()).toEqual([false, false, false]);
    await frames();
    expect(morphs()).toEqual([true, true, true]);
    // The Edit dialog adds two cards: that commit has no morph, then it comes back.
    rerender(draw(['a', 'b', 'c', 'd', 'e']));
    expect(morphs()).toEqual([false, false, false, false, false]);
    await frames();
    expect(morphs()).toEqual([true, true, true, true, true]);
    // A new order of the same cards keeps it (the keyboard and a drop morph their corners).
    rerender(draw(['b', 'a', 'c', 'd', 'e']));
    expect(morphs()).toEqual([true, true, true, true, true]);
  });
});
