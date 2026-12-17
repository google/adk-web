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

// Guards the group fill (no orphans in any row): a connected group never leaves a row with an empty slot, at any count, on any column count, with or without
// the card that closes a cluster.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, readSource, sourceFiles } from '../../../../../test/sourceIndex.ts';
import { groupFillCorners, groupFillOf, groupFillRowOf, statusFillAt, statusFillOf } from '../groupFill.ts';

const COUNTS = Array.from({ length: 17 }, (_, i) => i);
const COLUMNS = [1, 2, 3, 4];
const outerCount = (corners: ReturnType<typeof groupFillCorners>) =>
  corners.reduce((sum, c) => sum + Number(c.ss) + Number(c.se) + Number(c.es) + Number(c.ee), 0);

describe('groupFillOf (`[group fill]`)', () => {
  it('fills every row to the full width, for every count and column count, with and without a tail', () => {
    for (const tail of [false, true])
      for (const columns of COLUMNS)
        for (const count of COUNTS) {
          const fill = groupFillOf(count, columns, tail);
          const at = `${count} on ${columns}${tail ? ' + tail' : ''}`;
          for (const row of fill.rows) expect(row.reduce((a, b) => a + b, 0), at).toBe(fill.tracks);
          expect(fill.spans, at).toHaveLength(count);
          expect(fill.rows.flat().length, at).toBe(count + (tail ? 1 : 0));
          // No row holds more cards than the columns.
          const cards = fill.rows.map((row, r) => row.length - (tail && r === fill.rows.length - 1 ? 1 : 0));
          for (const n of cards) expect(n, at).toBeLessThanOrEqual(columns);
        }
  });

  it('puts the tail across the last row’s empty slots, or on a row of its own when the cards fill theirs', () => {
    // Examples: four cards and the chart read 3, then 1 and the chart across 2; five read 3, then 2 and the chart.
    expect(groupFillOf(4, 3, true).rows).toEqual([[1, 1, 1], [1, 2]]);
    expect(groupFillOf(5, 3, true).rows).toEqual([[1, 1, 1], [1, 1, 1]]);
    expect(groupFillOf(5, 3, true).tail).toBe(1);
    // Cards that fill their rows: the chart full width.
    expect(groupFillOf(3, 3, true).rows).toEqual([[1, 1, 1], [3]]);
    expect(groupFillOf(6, 3, true).rows).toEqual([[1, 1, 1], [1, 1, 1], [3]]);
    // Two cards take two columns, so the chart takes its own row.
    expect(groupFillOf(2, 3, true).rows).toEqual([[1, 1], [2]]);
    // A tail alone is the whole group.
    expect(groupFillOf(0, 3, true).rows).toEqual([[1]]);
  });

  it('keeps the tail’s width wherever it moves, the rows filling around it (Monitoring’s board)', () => {
    // Every place, every count and column count: each row spans the tracks in whole spans, one rectangle.
    for (const columns of COLUMNS)
      for (const count of COUNTS)
        for (let at = 0; at <= count; at++) {
          const fill = groupFillOf(count, columns, true, at);
          const where = `${count} on ${columns}, tail at ${at}`;
          for (const row of fill.rows) {
            expect(row.reduce((a, b) => a + b, 0), where).toBe(fill.tracks);
            for (const span of row) expect(Number.isInteger(span), where).toBe(true);
          }
          expect(fill.tailAt, where).toBe(at);
          expect(fill.rows.flat()[at], where).toBe(fill.tail);
          expect(outerCount(groupFillCorners(fill)), where).toBe(4);
          // The tail's width is the one it has last.
          const last = groupFillOf(count, columns, true);
          expect(fill.tail / fill.tracks, where).toBe(last.tail / last.tracks);
        }
    // Four cards and the chart on three: first or second, it sits beside one card over a full row of three.
    expect(groupFillOf(4, 3, true, 0).rows).toEqual([[2, 1], [1, 1, 1]]);
    expect(groupFillOf(4, 3, true, 1).rows).toEqual([[1, 2], [1, 1, 1]]);
    // Third, it doesn't fit beside two cards: their row closes with them widened, and the last card takes its own row.
    expect(groupFillOf(4, 3, true, 2).rows).toEqual([[3, 3], [4, 2], [6]]);
    // A full-width chart dropped inside a row splits it and takes a row of its own.
    expect(groupFillOf(3, 3, true, 1).rows).toEqual([[6], [6], [3, 3]]);
    // Past the last card is last.
    expect(groupFillOf(4, 3, true, 9).rows).toEqual(groupFillOf(4, 3, true).rows);
  });

  it('splits the cards evenly without a tail, fuller rows first, a shorter row’s cards widening to share it', () => {
    expect(groupFillOf(4, 3).rows).toEqual([[1, 1], [1, 1]]);
    expect(groupFillOf(5, 3).rows).toEqual([[2, 2, 2], [3, 3]]);
    expect(groupFillOf(7, 3).rows).toEqual([[2, 2, 2], [3, 3], [3, 3]]);
    expect(groupFillOf(5, 4).rows).toEqual([[2, 2, 2], [3, 3]]);
    expect(groupFillOf(7, 4).rows).toEqual([[3, 3, 3, 3], [4, 4, 4]]);
    expect(groupFillOf(3, 2).rows).toEqual([[1, 1], [2]]);
    for (const columns of COLUMNS)
      for (const count of COUNTS.slice(1)) {
        const sizes = groupFillOf(count, columns).rows.map((row) => row.length);
        expect(Math.max(...sizes) - Math.min(...sizes), `${count} on ${columns}`).toBeLessThanOrEqual(1);
        expect([...sizes].sort((a, b) => b - a), `${count} on ${columns}`).toEqual(sizes);
      }
  });

  it('gives the group one rectangle: four outer corners, two under a lead', () => {
    for (const tail of [false, true])
      for (const columns of COLUMNS)
        for (const count of COUNTS) {
          const fill = groupFillOf(count, columns, tail);
          if (fill.rows.length === 0) continue;
          const at = `${count} on ${columns}${tail ? ' + tail' : ''}`;
          // Exactly the rectangle's four corners (a lone piece is the card corner all round); a lead takes the top two.
          expect(outerCount(groupFillCorners(fill)), at).toBe(4);
          expect(outerCount(groupFillCorners(fill, true)), at).toBe(2);
          expect(outerCount(groupFillCorners(fill, false, true)), at).toBe(2);
          expect(outerCount(groupFillCorners(fill, true, true)), at).toBe(0);
        }
    // Four cards and a tail on three: c's bottom end meets the tail, so it is small; the tail closes the bottom end.
    const corners = groupFillCorners(groupFillOf(4, 3, true));
    expect(corners[2]).toEqual({ ss: false, se: true, es: false, ee: false });
    expect(corners[3]).toEqual({ ss: false, se: false, es: true, ee: false });
    expect(corners[4]).toEqual({ ss: false, se: false, es: false, ee: true });
  });

  it('reads the row a cell sits in', () => {
    const fill = groupFillOf(7, 3);
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => groupFillRowOf(fill, i))).toEqual([0, 0, 0, 1, 1, 2, 2]);
  });
});

describe('statusFillOf (the Key metrics grid’s classes)', () => {
  it('writes every track count and span it produces as a whole class, at every width', () => {
    for (const maxColumns of [3, 4] as const)
      for (const tail of [false, true])
        for (const count of COUNTS.slice(1)) {
          const fill = statusFillOf(count, maxColumns, tail);
          const wide = groupFillOf(count, maxColumns, tail);
          const narrow = groupFillOf(count, 2, tail);
          const at = `${count} on ${maxColumns}${tail ? ' + tail' : ''}`;
          expect(fill.grid.split(' '), at).toContain(`grid-cols-${narrow.tracks}`);
          if (wide.tracks !== narrow.tracks) expect(fill.grid.split(' '), at).toContain(`min-[900px]:grid-cols-${wide.tracks}`);
          expect(fill.grid.split(' '), at).toContain('max-sm:grid-cols-1');
          for (let i = 0; i < count; i++) {
            const spans = fill.cellSpan(i).split(' ');
            expect(spans, `${at} cell ${i}`).toContain(`col-span-${narrow.spans[i]}`);
            if (wide.spans[i] !== narrow.spans[i]) expect(spans, `${at} cell ${i}`).toContain(`min-[900px]:col-span-${wide.spans[i]}`);
            expect(spans, `${at} cell ${i}`).toContain('max-sm:col-span-1');
          }
          if (tail) expect(fill.tailSpan.split(' '), at).toContain(`col-span-${narrow.tail}`);
          else expect(fill.tailSpan, at).toBe('');
        }
  });

  it('uses only the class names it spells out, so build-time Tailwind emits them', () => {
    const src = readSource(path.join(SRC, 'ui/shared/calm/groupFill.ts'));
    for (const maxColumns of [3, 4] as const)
      for (const tail of [false, true])
        for (const count of COUNTS.slice(1))
          // With a tail, at every place it can move to.
          for (let at = tail ? 0 : count; at <= count; at++) {
            const fill = statusFillOf(count, maxColumns, tail, at);
            const all = [fill.grid, fill.tailSpan, fill.tailCorners, ...Array.from({ length: count }, (_, i) => `${fill.cellSpan(i)} ${fill.cellCorners(i)}`)];
            for (const c of all.join(' ').split(/\s+/).filter(Boolean)) {
              if (c === 'grid' || c.startsWith('gap-')) continue;
              expect(src, c).toContain(`'${c}'`);
            }
          }
  });

  it('reads a cell’s corners and row around a moved tail', () => {
    // Four cards on three, the tail first: the first card closes the top row beside it, the rest fill the second.
    const fill = statusFillOf(4, 3, true, 0);
    expect([0, 1, 2, 3].map((i) => fill.rowOf(i))).toEqual([0, 1, 1, 1]);
    expect(fill.cellCorners(0)).toContain('min-[900px]:rounded-se-card');
    expect(fill.tailCorners).toContain('rounded-ss-card');
    expect(fill.cellCorners(3)).toContain('rounded-ee-card');
  });

  it('produces exact container-width tracks, spans and corners in statusFillAt with no viewport breakpoints', () => {
    const src = readSource(path.join(SRC, 'ui/shared/calm/groupFill.ts'));
    for (const columns of COLUMNS)
      for (const tail of [false, true])
        for (const count of COUNTS.slice(1))
          for (let at = tail ? 0 : count; at <= count; at++) {
            const fill = statusFillAt(count, columns, tail, at);
            const expected = groupFillOf(count, columns, tail, at);
            const label = `${count} on ${columns}${tail ? ` tail@${at}` : ''}`;
            expect(fill.wide, label).toEqual(expected);
            expect(fill.grid, label).toBe(`grid gap-[4px] grid-cols-${expected.tracks}`);
            const all = [fill.grid, fill.tailSpan, fill.tailCorners, ...Array.from({ length: count }, (_, i) => `${fill.cellSpan(i)} ${fill.cellCorners(i)}`)];
            for (const c of all.join(' ').split(/\s+/).filter(Boolean)) {
              expect(c, label).not.toMatch(/^(min-\[900px\]|max-sm):/);
              if (c === 'grid' || c.startsWith('gap-')) continue;
              expect(src, c).toContain(`'${c}'`);
            }
          }
    // Columns outside 1..4 clamp to 1..4 so tracks always map to a spelled-out Tailwind class (never silently grid-cols-1).
    for (const [col, clamped] of [
      [5, 4],
      [8, 4],
      [0, 1],
      [-2, 1],
      [Number.NaN, 1],
    ] as const) {
      const got = statusFillAt(5, col);
      const want = statusFillAt(5, clamped);
      expect(got.grid, `col ${col}`).toBe(want.grid);
      expect(got.wide, `col ${col}`).toEqual(want.wide);
      expect(got.cellSpan(0), `col ${col}`).toBe(want.cellSpan(0));
      expect(got.cellCorners(0), `col ${col}`).toBe(want.cellCorners(0));
    }
    expect(statusFillAt(5, 8).grid).toBe('grid gap-[4px] grid-cols-6');
  });
});

describe('cluster hosts (`[group fill]` census)', () => {
  it('passes every cluster’s closing card to the grid as its tail, never as a sibling under it', () => {
    const hosts = sourceFiles(SRC, { ext: /\.tsx$/ }).filter((f) => /<StatusCluster\b/.test(f.text));
    expect(hosts.length).toBeGreaterThan(0);
    for (const { path: host, text } of hosts) {
      const body = text.slice(text.indexOf('<StatusCluster'), text.indexOf('</StatusCluster>'));
      // The grid is the kit adapter (`StatusGrid`) or, in the SDK's own gallery, its owner (`MetricGrid`).
      const grid = /<MetricGrid\b/.test(body) ? 'MetricGrid' : 'StatusGrid';
      expect(body, host).toMatch(new RegExp(`<${grid}\\b[^>]*\\btail=\\{`));
      // Nothing but the grid inside the cluster: a card drawn after it would hang under the grid, outside the fill.
      expect(body.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').match(/<[A-Z]\w*/g), host).toEqual(['<StatusCluster', `<${grid}`]);
    }
  });

  it('names every Manager section’s closing card, so its grip and the live region say what moves', () => {
    const hosts = sourceFiles(SRC, { ext: /\.tsx$/ }).filter((f) => /<ManagerDomainCardsSection\b/.test(f.text) && /\btail=\{/.test(f.text));
    expect(hosts.length).toBeGreaterThanOrEqual(4);
    for (const { path: host, text } of hosts) expect(text, host).toMatch(/\btailLabel=\{/);
  });
});
