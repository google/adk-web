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

// Connected group corners: the 4px seam, the card corner on the group outline, the small corner where two
// members meet, the short row's step, the lead card, the cluster tail, the lead stack, the joined pair, the joined
// tiles, the breakpoint plan, RTL, reduced motion and the held morph.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSdkStrict } from '../../kernel/dev.ts';
import {
  ALL_INNER,
  ALL_OUTER,
  GROUP_CORNERS,
  GROUP_CORNER_MORPH,
  GROUP_GAP_PX,
  GROUP_GLIDE_HOLD_MS,
  GROUP_INNER_PX,
  GROUP_OUTER_PX,
  GROUP_PHONE_VARIANT,
  changedCorners,
  cornerMorphOf,
  groupCornerPlan,
  groupCornerStyle,
  groupLeadOuterCorners,
  groupLeadStackOuterCorners,
  groupOuterCorners,
  groupShape,
  groupTailOuterCorners,
  physicalCorner,
  type GroupCorners,
} from '../groupCorners.ts';

afterEach(() => {
  setSdkStrict(false);
  vi.restoreAllMocks();
});

/** The rule restated from geometry: a corner is outer when no member touches either edge that meets there. */
function expected(index: number, count: number, columns: number, below = false, above = false): GroupCorners {
  const cols = Math.min(columns, count);
  const rows = Math.ceil(count / cols);
  const cells = new Set(Array.from({ length: count }, (_, i) => `${Math.floor(i / cols)},${i % cols}`));
  if (below) for (let c = 0; c < cols; c++) cells.add(`${rows},${c}`);
  if (above) for (let c = 0; c < cols; c++) cells.add(`-1,${c}`);
  const r = Math.floor(index / cols);
  const c = index % cols;
  const has = (dr: number, dc: number) => c + dc >= 0 && c + dc < cols && cells.has(`${r + dr},${c + dc}`);
  return { ss: !has(-1, 0) && !has(0, -1), se: !has(-1, 0) && !has(0, 1), es: !has(1, 0) && !has(0, -1), ee: !has(1, 0) && !has(0, 1) };
}

const outerOf = (corners: GroupCorners) => GROUP_CORNERS.filter((k) => corners[k]);

describe('groupOuterCorners', () => {
  it('A2.01: the seam is 4px, the inner corner 8px, the card corner 24px by default', () => {
    expect(GROUP_GAP_PX).toBe(4);
    expect(GROUP_INNER_PX).toBe(8);
    expect(GROUP_OUTER_PX).toBe(24);
    expect(GROUP_CORNERS).toEqual(['ss', 'se', 'es', 'ee']);
  });

  it('A2.02 and A2.03: every member takes its corners from its place, for every count to 12 on 1 to 4 columns', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++)
        for (let i = 0; i < count; i++) expect(groupOuterCorners(i, count, columns), `${i}/${count}@${columns}`).toEqual(expected(i, count, columns));
  });

  it('a short last row leaves a step: the member over the empty slot rounds its bottom end corner', () => {
    // 5 on 3 columns: row 0 = 0 1 2, row 1 = 3 4, slot (1,2) empty.
    expect(outerOf(groupOuterCorners(2, 5, 3))).toEqual(['se', 'ee']);
    expect(outerOf(groupOuterCorners(4, 5, 3))).toEqual(['ee']);
    expect(outerOf(groupOuterCorners(3, 5, 3))).toEqual(['es']);
    expect(outerOf(groupOuterCorners(1, 5, 3))).toEqual([]);
  });

  it('a lone member is the card corner all round, and columns past the count collapse to one row', () => {
    expect(groupOuterCorners(0, 1, 4)).toEqual(ALL_OUTER);
    expect(groupOuterCorners(0, 3, 9)).toEqual(groupOuterCorners(0, 3, 3));
  });

  it('A2.10 joined pair: list and detail meet at small corners, the outline is the card corner', () => {
    expect(outerOf(groupOuterCorners(0, 2, 2))).toEqual(['ss', 'es']);
    expect(outerOf(groupOuterCorners(1, 2, 2))).toEqual(['se', 'ee']);
  });

  it('a one-column stack (the attention list, the onboarding sections) rounds only its two ends', () => {
    expect(outerOf(groupOuterCorners(0, 4, 1))).toEqual(['ss', 'se']);
    expect(outerOf(groupOuterCorners(1, 4, 1))).toEqual([]);
    expect(outerOf(groupOuterCorners(3, 4, 1))).toEqual(['es', 'ee']);
  });

  it('A2.09 cluster: with a tail card under the grid, the bottom row rounds inward, except over an empty slot', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 9; count++)
        for (let i = 0; i < count; i++) expect(groupOuterCorners(i, count, columns, true)).toEqual(expected(i, count, columns, true));
    expect(outerOf(groupOuterCorners(2, 5, 3, true))).toEqual(['se', 'ee']);
    expect(outerOf(groupOuterCorners(4, 5, 3, true))).toEqual([]);
  });

  it('A2.08 lead card: with a lead over the grid, the first row rounds its top corners inward', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 9; count++)
        for (let i = 0; i < count; i++) expect(groupOuterCorners(i, count, columns, false, true)).toEqual(expected(i, count, columns, false, true));
  });

  it('treats a NaN or infinite count as one member and NaN columns as one row (never NaN corners)', () => {
    expect(groupOuterCorners(0, Number.NaN, 3)).toEqual(ALL_OUTER);
    expect(groupOuterCorners(0, Number.POSITIVE_INFINITY, 3)).toEqual(ALL_OUTER);
    expect(groupOuterCorners(1, 3, Number.NaN)).toEqual(expected(1, 3, 3));
    expect(groupOuterCorners(0, 3, 0)).toEqual(expected(0, 3, 1));
  });

  it('warns once (throws in strict mode) when an index is outside the group', () => {
    setSdkStrict(true);
    expect(() => groupOuterCorners(3, 3, 3)).toThrow(/outside a group of 3/);
    expect(() => groupOuterCorners(-1, 3, 3)).toThrow(/outside/);
    expect(() => groupOuterCorners(2, 3, 3)).not.toThrow();
  });
});

describe('tail, lead and lead stack', () => {
  it('A2.09: the tail rounds its bottom corners, never its top start, and its top end only over a step', () => {
    expect(groupTailOuterCorners(4, 4)).toEqual({ ss: false, se: false, es: true, ee: true });
    expect(groupTailOuterCorners(5, 3)).toEqual({ ss: false, se: true, es: true, ee: true });
    expect(groupTailOuterCorners(6, 3)).toEqual({ ss: false, se: false, es: true, ee: true });
    expect(groupTailOuterCorners(1, 1)).toEqual({ ss: false, se: false, es: true, ee: true });
  });

  it('A2.08: the lead rounds its top corners, its bottom end only over a short first row, and all round alone', () => {
    expect(groupLeadOuterCorners(4, 4)).toEqual({ ss: true, se: true, es: false, ee: false });
    expect(groupLeadOuterCorners(2, 3)).toEqual({ ss: true, se: true, es: false, ee: true });
    expect(groupLeadOuterCorners(0, 3)).toEqual(ALL_OUTER);
    expect(groupLeadOuterCorners(Number.NaN, 3)).toEqual(ALL_OUTER);
  });

  it('panel blocks: stacked leads meet at small corners, the last lead sits on the grid as one lead', () => {
    expect(groupLeadStackOuterCorners(0, 3, 4, 2)).toEqual({ ss: true, se: true, es: false, ee: false });
    expect(groupLeadStackOuterCorners(1, 3, 4, 2)).toEqual(ALL_INNER);
    expect(groupLeadStackOuterCorners(2, 3, 4, 2)).toEqual({ ss: false, se: false, es: false, ee: false });
    expect(groupLeadStackOuterCorners(2, 3, 0, 2)).toEqual({ ss: false, se: false, es: true, ee: true });
    expect(groupLeadStackOuterCorners(0, 1, 1, 2)).toEqual({ ss: true, se: true, es: false, ee: true });
  });
});

describe('groupShape', () => {
  it('keeps one outline: four outer corners when rows are full, five with a step, six with a notch over a tail', () => {
    for (let columns = 1; columns <= 4; columns++)
      for (let count = 1; count <= 12; count++) {
        const cols = Math.min(columns, count);
        const step = count % cols !== 0 ? 1 : 0;
        expect(groupShape({ count, columns }).outer, `${count}@${columns}`).toBe(4 + step);
        // Under a tail the step becomes a notch: the member over the empty slot and the tail's top end both round.
        expect(groupShape({ count, columns, tail: true }).outer, `tail ${count}@${columns}`).toBe(4 + 2 * step);
        // A lead covers the first row; a short first row (count < columns) is the only step it can show.
        const leadStep = count < columns ? 1 : step;
        expect(groupShape({ count, columns, leads: 1 }).outer, `lead ${count}@${columns}`).toBe(4 + leadStep);
      }
  });

  it('hands back every piece with its corners', () => {
    const shape = groupShape({ count: 5, columns: 3, leads: 2, tail: true });
    expect(shape.leads).toHaveLength(2);
    expect(shape.cells).toHaveLength(5);
    expect(shape.tail).toEqual(groupTailOuterCorners(5, 3));
    expect(shape.cells[0]).toEqual(groupOuterCorners(0, 5, 3, true, true));
    expect(groupShape({ count: 0, columns: 3, tail: true }).tail).toEqual(ALL_OUTER);
    expect(groupShape({ count: 3, columns: 3 }).tail).toBeNull();
  });
});

describe('groupCornerPlan', () => {
  it('lists a breakpoint variant only where a corner differs from the base columns', () => {
    // Member 1 of 4: two across under the breakpoint (top end outer), four across from it (no outer corner).
    const plan = groupCornerPlan({ columns: 2, at: { variant: 'min-[900px]', columns: 4 } }, (c) => groupOuterCorners(1, 4, c));
    expect(plan.map((p) => p.corner)).toEqual(['ss', 'se', 'es', 'ee']);
    const se = plan.find((p) => p.corner === 'se');
    expect(se?.outer).toBe(true);
    expect(se?.variants).toEqual([
      { variant: 'min-[900px]', outer: false },
      { variant: GROUP_PHONE_VARIANT, outer: false },
    ]);
    // The top start meets member 0 at every width: no variant at all.
    expect(plan.find((p) => p.corner === 'ss')).toEqual({ corner: 'ss', outer: false, variants: [] });
  });

  it('adds the phone stack (one column) where it differs, unless the group sets its own columns (`phone: false`)', () => {
    const phone = groupCornerPlan({ columns: 3 }, (c) => groupOuterCorners(0, 3, c));
    // Member 0 of 3: one row at the base width (top start and bottom start outer), the top of a stack on a phone.
    expect(phone.find((p) => p.corner === 'ss')?.variants).toEqual([]);
    expect(phone.find((p) => p.corner === 'es')?.variants).toEqual([{ variant: 'max-sm', outer: false }]);
    expect(phone.find((p) => p.corner === 'se')?.variants).toEqual([{ variant: 'max-sm', outer: true }]);
    const tiles = groupCornerPlan({ columns: 3, phone: false }, (c) => groupOuterCorners(0, 3, c));
    expect(tiles.every((p) => p.variants.length === 0)).toBe(true);
  });
});

describe('RTL, held morph and reduced motion', () => {
  it('writes logical radii, so a right-to-left page mirrors them by itself', () => {
    // R20: the defaults are the kit's corner tokens, never raw px (the card corner token has changed before).
    expect(groupCornerStyle(groupOuterCorners(0, 2, 2))).toEqual({
      'border-start-start-radius': 'var(--acc-card-corner, 24px)',
      'border-start-end-radius': 'var(--sys-shape-corner-small, 8px)',
      'border-end-start-radius': 'var(--acc-card-corner, 24px)',
      'border-end-end-radius': 'var(--sys-shape-corner-small, 8px)',
    });
    expect(groupCornerStyle(ALL_OUTER, { outer: 'var(--acc-card-corner, 1.5rem)' })['border-end-end-radius']).toBe('var(--acc-card-corner, 1.5rem)');
  });

  it('maps a logical corner to its physical property in each direction', () => {
    expect(physicalCorner('ss')).toBe('border-top-left-radius');
    expect(physicalCorner('ss', true)).toBe('border-top-right-radius');
    expect(physicalCorner('se')).toBe('border-top-right-radius');
    expect(physicalCorner('se', true)).toBe('border-top-left-radius');
    expect(physicalCorner('es')).toBe('border-bottom-left-radius');
    expect(physicalCorner('ee', true)).toBe('border-bottom-left-radius');
  });

  it('A2.14: a held member is the card corner all round, and only the changed corners morph', () => {
    const rest = groupOuterCorners(1, 4, 2);
    expect(changedCorners(rest, ALL_OUTER)).toEqual(GROUP_CORNERS.filter((k) => !rest[k]));
    expect(changedCorners(ALL_OUTER, ALL_OUTER)).toEqual([]);
    expect(Object.isFrozen(ALL_OUTER)).toBe(true);
  });

  it('A2.14 and A2.18: the morph is 150ms on the standard curve, 0ms under reduced motion; a glide holds 170ms', () => {
    expect(GROUP_CORNER_MORPH).toEqual({ duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    expect(cornerMorphOf({ reducedMotion: () => false })).toEqual({ duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    expect(cornerMorphOf({ reducedMotion: () => true }).duration).toBe(0);
    expect(GROUP_GLIDE_HOLD_MS).toBe(170);
  });
});
