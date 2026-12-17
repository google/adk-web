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
import { ACC_FILL_OVERFLOW, columnMax, columnResizable, fitAccColumns, resizeAccColumns, settleAccColumns, type ColumnSpec } from '../tableColumns.ts';
import { sortAccRows, type SortColumn } from '../useTableSort.ts';

const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.01);

// Three columns in a flush table: the ends pad on their inner side only (16px), the middle on both.
const specs: ColumnSpec[] = [{ key: 'name', shrink: true }, { key: 'owner', shrink: true }, { key: 'cost' }];
const content = { name: 200, owner: 100, cost: 60 };

describe('fitAccColumns: a capped column (review wave3-sweep S3-03)', () => {
  it('never takes more than its cap, so a long value is cut in the cell instead of widening the table', () => {
    const capped: ColumnSpec[] = [{ key: 'name', shrink: true }, { key: 'envs', shrink: true, cap: 211 }, { key: 'cost' }];
    const fit = fitAccColumns(capped, { content: { name: 300, envs: 241, cost: 60 } }, 400);
    // Overflow: every column at the least padding; envs at its cap (211) plus 24px, not its 241px content.
    expect(fit.pad).toBe(12);
    near(fit.widths.envs, 235);
    near(sum(fit.widths), 312 + 235 + 72);
    // Content under the cap keeps its own width.
    near(fitAccColumns(capped, { content: { name: 300, envs: 150, cost: 60 } }, 400).widths.envs, 174);
  });
});

describe('fitAccColumns: the default widths fit the content', () => {
  it('gives each column its content and its padding, and shares the room left in proportion', () => {
    const fit = fitAccColumns(specs, { content }, 500);
    // Needs: name 200+16, owner 100+32, cost 60+16 = 424; 76px shared over 216:132:76.
    expect(fit.pad).toBe(16);
    near(sum(fit.widths), 500);
    near(fit.widths.name, 216 + (76 * 216) / 424);
    near(fit.natural.cost, 76);
    expect(fit.shown).toEqual(['name', 'owner', 'cost']);
  });

  it('tightens the gaps first, never under 12px a side', () => {
    const fit = fitAccColumns(specs, { content }, 416);
    // 424 at 16px; 4 padded sides tighten 2px each.
    near(fit.pad, 14);
    near(sum(fit.widths), 416);
    near(fit.widths.owner, 100 + 28);
    const tightest = fitAccColumns(specs, { content }, 408);
    near(tightest.pad, 12);
  });

  it('keeps every column when the tightest gaps are not enough: the table takes its columns\u2019 width and scrolls sideways (`[table overflow]`)', () => {
    // The tightest fit is 360 + 4 × 12 = 408; at 300 nothing steps aside and nothing is shared.
    for (const room of [400, 300, 100, 0]) {
      const fit = fitAccColumns(specs, { content }, room);
      expect(fit.shown).toEqual(['name', 'owner', 'cost']);
      expect(fit.pad).toBe(12);
      near(sum(fit.widths), 408);
      expect(sum(fit.widths)).toBeGreaterThan(room);
      // Every column at its content, the least padding on its padded sides.
      near(fit.widths.name, 212);
      near(fit.widths.owner, 124);
      near(fit.widths.cost, 72);
    }
  });

  it('keeps every column when tightest gaps are not enough: no column steps aside', () => {
    for (const room of [500, 400, 100]) expect(fitAccColumns(specs, { content }, room).shown).toEqual(['name', 'owner', 'cost']);
  });

  it('gives a filling column a readable line once the table scrolls sideways, its own floor when larger, and the spare with room', () => {
    const fill: ColumnSpec[] = [{ key: 'time' }, { key: 'message', fill: true }];
    const m = { content: { time: 80, message: 2000 }, head: { message: 60 } };
    // 80 + 72 (the floor) + 2 × 12 = 176 > 100: overflow, the message at 320 (its content allows it) and 12px.
    const overflow = fitAccColumns(fill, m, 100);
    expect(overflow.shown).toEqual(['time', 'message']);
    expect(ACC_FILL_OVERFLOW).toBe(320);
    near(overflow.widths.message, 320 + 12);
    near(overflow.widths.time, 92);
    // Its resize least is still its floor.
    near(overflow.mins.message, 72 + 12);
    // A host floor past 320 wins.
    const floored = fitAccColumns([{ key: 'time' }, { key: 'message', fill: true, floor: 400 }], m, 100);
    near(floored.widths.message, 400 + 12);
    // A short message never grows past its content.
    near(fitAccColumns(fill, { content: { time: 80, message: 200 } }, 100).widths.message, 200 + 12);
    // With room the fill still takes the spare: 600 − 96 = 504.
    near(fitAccColumns(fill, m, 600).widths.message, 504);
  });

  it('counts a wrapping column at two lines, and unwraps it first when there is room', () => {
    const wrap: ColumnSpec[] = [{ key: 'name' }, { key: 'adk', wrap: true }];
    const m = { content: { name: 200, adk: 160 }, least: { adk: 100 } };
    const tight = fitAccColumns(wrap, m, 332);
    near(tight.widths.adk, 116);
    // 68px of room: 60 unwrap adk (116 → 176), the last 8 are shared over 216:176.
    const roomy = fitAccColumns(wrap, m, 400);
    near(roomy.widths.adk, 176 + (8 * 176) / 392);
    near(roomy.widths.name, 216 + (8 * 216) / 392);
  });

  it('gives the room left to a filling column', () => {
    const fill: ColumnSpec[] = [{ key: 'time' }, { key: 'message', fill: true }];
    const fit = fitAccColumns(fill, { content: { time: 80, message: 2000 }, head: { message: 60 } }, 600);
    near(fit.widths.time, 96);
    near(fit.widths.message, 504);
    near(fit.mins.message, 72 + 16);
  });

  it('tightens gaps and narrows shrinkable columns before squeezing a filling column under ACC_FILL_OVERFLOW', () => {
    // Reproduces DeploymentLogs at 960px (614px room) and 1100px (700px room): Time, Severity, Log (shrink), Message (fill).
    const logs: ColumnSpec[] = [{ key: 'time' }, { key: 'severity' }, { key: 'log', shrink: true }, { key: 'message', fill: true }];
    const m = {
      content: { time: 97, severity: 116, log: 177, message: 678 },
      head: { time: 60, severity: 90, log: 96, message: 80 },
    };
    // 614px: gaps tighten to 12px and Log shrinks to its 96px header floor so Message gets 233px content (245px col), not 128px.
    const narrow = fitAccColumns(logs, m, 614);
    expect(narrow.pad).toBe(12);
    near(sum(narrow.widths), 614);
    near(narrow.widths.log, 96 + 24);
    near(narrow.widths.message, 233 + 12);
    expect(narrow.widths.message).toBeGreaterThan(narrow.widths.log);
    // Double-click still fits Log to its full content; resize least stays its header floor.
    near(narrow.natural.log, 177 + 24);
    near(narrow.mins.log, 96 + 24);
    // 790px: tightening gaps alone (between 12 and 16) gives Message ACC_FILL_OVERFLOW without shrinking Log.
    const medium = fitAccColumns(logs, m, 790);
    near(sum(medium.widths), 790);
    expect(medium.pad).toBeGreaterThan(12);
    expect(medium.pad).toBeLessThan(16);
    near(medium.widths.log, 177 + 2 * medium.pad);
    near(medium.widths.message, ACC_FILL_OVERFLOW + medium.pad);
    // 806px+: full padding holds Log whole and Message at ACC_FILL_OVERFLOW or more.
    const wide = fitAccColumns(logs, m, 806);
    expect(wide.pad).toBe(16);
    near(wide.widths.log, 177 + 32);
    near(wide.widths.message, 320 + 16);
    // A primary shrink column with floor: 120 (DatasetsView Name) keeps at least 120px beside a fill Description.
    const ds: ColumnSpec[] = [
      { key: 'name', shrink: true, floor: 120 },
      { key: 'description', fill: true, floor: 160 },
      { key: 'format' },
      { key: 'cases' },
      { key: 'runs' },
      { key: 'updated' },
    ];
    const dsm = { content: { name: 200, description: 600, format: 60, cases: 40, runs: 40, updated: 96 }, head: { name: 56 } };
    const dsFit = fitAccColumns(ds, dsm, 660);
    expect(dsFit.widths.name).toBeGreaterThanOrEqual(120 + dsFit.pad);
  });

  it('keeps a fixed column at its width', () => {
    const withFixed: ColumnSpec[] = [{ key: 'check', fixed: 40 }, ...specs];
    const fit = fitAccColumns(withFixed, { content }, 600);
    expect(fit.widths.check).toBe(40);
    near(sum(fit.widths), 600);
  });
});

describe('fitAccColumns with `squeeze`: a picked column lands in view (`[column pick]`)', () => {
  // Flush: agent and owner pad one side, status and cost two, so the gaps take 6 × 12 = 72px at the tightest.
  const sq: ColumnSpec[] = [{ key: 'agent', shrink: true, floor: 120 }, { key: 'status', shrink: true }, { key: 'cost' }, { key: 'owner', shrink: true }];
  const m = { content: { agent: 200, status: 400, cost: 60, owner: 90 }, head: { status: 60, owner: 50 } };

  it('changes nothing while the content fits', () => {
    expect(fitAccColumns(sq, m, 900, { squeeze: true })).toEqual(fitAccColumns(sq, m, 900));
  });

  it('caps the widest names and words first, keeps short ones and amounts whole, and fills the room', () => {
    // 528px of content room, less the cost's 60: agent and status share one cap, 2C + 90 = 468, so C = 189.
    const fit = fitAccColumns(sq, m, 600, { squeeze: true });
    expect(fit.shown).toEqual(['agent', 'status', 'cost', 'owner']);
    near(fit.pad, 12);
    near(sum(fit.widths), 600);
    near(fit.widths.status, 189 + 24);
    near(fit.widths.agent, 189 + 12);
    near(fit.widths.owner, 90 + 12);
    near(fit.widths.cost, 60 + 24);
    // Double-click still fits a column to its content, and a resize still stops at the floor.
    near(fit.natural.status, 400 + 24);
    near(fit.mins.status, 72 + 24);
    // Without it, the same room scrolls sideways at the content's width.
    expect(sum(fitAccColumns(sq, m, 600).widths)).toBeGreaterThan(600);
  });

  it('keeps every column at its floor or more, then scrolls the rest sideways', () => {
    // 268px for the three: agent holds its 120 floor, status and owner share the cap at 74.
    const tight = fitAccColumns(sq, m, 400, { squeeze: true });
    near(tight.widths.agent, 120 + 12);
    near(tight.widths.status, 74 + 24);
    near(tight.widths.owner, 74 + 12);
    near(sum(tight.widths), 400);
    // Under the floors: every column at its floor, nothing hidden, the table wider than the room.
    const over = fitAccColumns(sq, m, 300, { squeeze: true });
    expect(over.shown).toEqual(['agent', 'status', 'cost', 'owner']);
    near(over.widths.agent, 120 + 12);
    near(over.widths.status, 72 + 24);
    near(over.widths.owner, 72 + 12);
    near(sum(over.widths), 396);
  });
});

describe('resizeAccColumns: one edge moves, the table keeps its width', () => {
  const fit = fitAccColumns(specs, { content }, 424);

  it('moving out takes room from the next column down to its least, then the one after', () => {
    // owner can give 132 - (72 + 32) = 28, cost nothing (its least is its content).
    const w = resizeAccColumns(fit, specs, 'name', 40);
    near(w.name, 216 + 28);
    near(w.owner, 104);
    near(w.cost, 76);
    near(sum(w), 424);
    near(columnMax(fit, specs, 'name'), 244);
  });

  it('moving in shrinks the column, then the ones before it, and the next column takes the room', () => {
    const w = resizeAccColumns(fit, specs, 'owner', -50);
    near(w.owner, 104);
    near(w.name, 216 - 22);
    near(w.cost, 76 + 50);
    near(sum(w), 424);
  });

  it('has no edge on the last column or before only fixed columns', () => {
    expect(columnResizable(fit, specs, 'cost')).toBe(false);
    const fixedEnd: ColumnSpec[] = [...specs.slice(0, 2), { key: 'cost', fixed: true }];
    const f2 = fitAccColumns(fixedEnd, { content }, 424);
    expect(columnResizable(f2, fixedEnd, 'owner')).toBe(false);
    expect(columnResizable(f2, fixedEnd, 'name')).toBe(true);
    const w = resizeAccColumns(f2, fixedEnd, 'name', 10);
    expect(w.cost).toBe(f2.widths.cost);
  });
});

describe('settleAccColumns: the person’s widths outlast a reload', () => {
  const fit = fitAccColumns(specs, { content }, 500);

  it('keeps them when the columns and room match', () => {
    const stored = { room: 500, widths: { name: 260, owner: 140, cost: 100 } };
    expect(settleAccColumns(fit, specs, stored, 500)).toEqual(stored.widths);
  });

  it('scales them to a new room and keeps every column at its least', () => {
    const stored = { room: 1000, widths: { name: 520, owner: 280, cost: 200 } };
    const w = settleAccColumns(fit, specs, stored, 500);
    near(sum(w), 500);
    expect(w.cost).toBeGreaterThanOrEqual(fit.mins.cost - 0.01);
  });

  it('never squeezes a column under the default fit when the table scrolls sideways', () => {
    const tight = fitAccColumns(specs, { content }, 300);
    const stored = { room: 1000, widths: { name: 520, owner: 280, cost: 200 } };
    const w = settleAccColumns(tight, specs, stored, 300);
    near(sum(w), sum(tight.widths));
    for (const k of tight.shown) expect(w[k]).toBeGreaterThanOrEqual(tight.mins[k] - 0.01);
  });

  it('falls back to the default when the columns changed', () => {
    expect(settleAccColumns(fit, specs, { room: 500, widths: { name: 300, cost: 200 } }, 500)).toBe(fit.widths);
    expect(settleAccColumns(fit, specs, null, 500)).toBe(fit.widths);
  });
});

describe('sortAccRows', () => {
  type Row = { id: string; name: string; cost?: number };
  const rows: Row[] = [
    { id: 'a', name: 'agent 10', cost: 5 },
    { id: 'b', name: 'agent 9' },
    { id: 'c', name: 'Agent 2', cost: 5 },
    { id: 'd', name: 'agent 1', cost: 9 },
  ];
  const cols: SortColumn<Row>[] = [
    { key: 'name', value: (r) => r.name },
    { key: 'cost', value: (r) => r.cost, descendingFirst: true },
  ];

  it('orders words A to Z with the numbers in them by size, case aside', () => {
    expect(sortAccRows(rows, cols, { key: 'name', descending: false }).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('keeps rows with no value last in both directions, and ties in the table’s order', () => {
    expect(sortAccRows(rows, cols, { key: 'cost', descending: true }).map((r) => r.id)).toEqual(['d', 'a', 'c', 'b']);
    expect(sortAccRows(rows, cols, { key: 'cost', descending: false }).map((r) => r.id)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('leaves the order alone with no sort', () => {
    expect(sortAccRows(rows, cols, null)).toEqual(rows);
  });
});
