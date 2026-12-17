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

// The Fleet map's pure rules: health from `state` and `attention`, ADLC stage classification, tooltip reasons,
// the grouping from the URL, and the square's fit to the fleet and the width.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../../hub/index.ts';
import {
  ADLC_STAGE_ORDER,
  MAP_FRAME_HEIGHT,
  MAP_LAST_ROW,
  MAP_SQUARE_BASE,
  MAP_SQUARE_MAX,
  MAP_SQUARE_MIN,
  MAP_TONES,
  MAP_TONE_VAR,
  STAGE_TONE,
  fitMapSquares,
  fleetMapByOf,
  fleetMapColumns,
  fleetMapOrder,
  mapAvatarOf,
  mapCardOf,
  mapFaceHeadFor,
  mapFaceHeadOf,
  mapFrameOf,
  mapIssueOf,
  mapLinkPage,
  mapProgressOf,
  mapRowsIn,
  mapStateWords,
  mapToneOf,
  rowHealth,
  squareGapOf,
  squareLabel,
  squareRadiusOf,
  squareReason,
  squareSizeFor,
  squaresPerRow,
  MAP_FACE,
  MAP_FACE_STATUSES,
  mapFaceStatusOf,
} from '../../../../platform/fleet/fleetMapModel.ts';
import { NO_EVAL, remoteEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import type { AgentLifecycle } from '../../../../platform/fleet/agentOverviewModel.ts';

const row = (r: Partial<AgentRow>): AgentRow => ({ agent: 'a', target: 'cloud_run', where: 'p / r', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev', ...r });

describe('fleetMapModel', () => {
  it('reads health from state and attention only', () => {
    expect(rowHealth(row({}))).toBe('healthy');
    expect(rowHealth(row({ attention: '' }))).toBe('warning');
    expect(rowHealth(row({ attention: false }))).toBe('healthy');
    expect(rowHealth(row({ attention: 'Eval missing' }))).toBe('warning');
    expect(rowHealth(row({ state: 'Not Ready', state_kind: 'failed' }))).toBe('error');
    expect(rowHealth(row({ state: 'missing', state_kind: 'missing' }))).toBe('error');
    expect(rowHealth(row({ state: 'unlisted', state_kind: 'unlisted', attention: true }))).toBe('unlisted');
  });

  it('orders the four ADLC columns as Build, Evaluate, Ship, Operate (no Improve column)', () => {
    const cols = fleetMapColumns([], 'lifecycle');
    expect(cols.map((c) => c.key)).toEqual(['Build', 'Evaluate', 'Ship', 'Operate']);
    expect(cols.map((c) => c.key)).toEqual(ADLC_STAGE_ORDER);
  });

  it('shows only the four core targets by deployment unless an extension target is enabled or other rows exist', () => {
    expect(fleetMapColumns([], 'deployment').map((c) => c.key)).toEqual(['local', 'agent_runtime', 'cloud_run', 'gke']);
    // Any extension's target: core names none, and the column takes the extension's own label.
    const enabled = fleetMapColumns([], 'deployment', { extensionTargets: [{ target: 'acme-fleets', label: 'Acme Fleets' }] });
    expect(enabled.map((c) => c.key)).toEqual(['local', 'agent_runtime', 'cloud_run', 'gke', 'acme-fleets']);
    expect(enabled.at(-1)?.label).toBe('Acme Fleets');
    expect(fleetMapColumns([row({ target: 'other' })], 'deployment').map((c) => c.key)).toEqual([
      'local',
      'agent_runtime',
      'cloud_run',
      'gke',
      'other',
    ]);
    const noneRow = row({ agent: 'bench', env: 'prod', target: 'none', state: 'Eval results only', state_kind: 'not-deployed', stage: 'Build', you_can: ['view'] });
    const withNone = fleetMapColumns([noneRow], 'deployment');
    expect(withNone.map((c) => [c.key, c.label ?? null])).toEqual([
      ['local', null],
      ['agent_runtime', null],
      ['cloud_run', null],
      ['gke', null],
      ['none', 'No endpoint'],
    ]);
  });

  it("puts an extension's rows in a column per target, labelled from the row and placed before other", () => {
    const cols = fleetMapColumns(
      [
        row({ agent: 'legacy', target: 'other' }),
        row({ agent: 'ann', target: 'substrate', extension: 'substrate', extension_label: 'Substrate' }),
        row({ agent: 'bo', target: 'acme-fleets' }),
      ],
      'deployment',
    );
    expect(cols.map((c) => [c.key, c.label ?? null])).toEqual([
      ['local', null],
      ['agent_runtime', null],
      ['cloud_run', null],
      ['gke', null],
      ['substrate', 'Substrate'],
      // No label from the hub: the target as it is.
      ['acme-fleets', 'acme-fleets'],
      ['other', null],
    ]);
    expect(squareReason([row({ target: 'acme-fleets', extension_label: 'Acme Fleets', state: 'failed', state_kind: 'failed' })], 'error')).toBe('Acme Fleets failed');
  });

  it('takes the worst health of an agent, places unlisted rows in Ship, and links listed squares to overview', () => {
    const operateLc = { stage: 'Operate' as const, gates: [], blockers: [], next_action: null, loop: { closes: { done: false }, lap: 0 } };
    const cols = fleetMapColumns([row({ attention: true, lifecycle: operateLc }), row({ target: 'local', state: 'linked', state_kind: 'local', lifecycle: operateLc }), row({ state: 'unlisted', state_kind: 'unlisted' })], 'lifecycle');
    const operate = cols.find((c) => c.key === 'Operate')!;
    const ship = cols.find((c) => c.key === 'Ship')!;
    expect(operate.squares.map((s) => [s.health, s.rows.length])).toEqual([['warning', 2]]);
    expect(ship.squares.map((s) => [s.health, s.rows.length])).toEqual([['unlisted', 1]]);
    expect(operate.counts).toEqual({ error: 0, warning: 1, healthy: 0, unlisted: 0 });
    expect(ship.counts).toEqual({ error: 0, warning: 0, healthy: 0, unlisted: 1 });
    expect(mapLinkPage(operate.squares[0])).toBe('overview');
    expect(mapLinkPage(ship.squares[0])).toBeNull();
  });

  it('reads ADLC stage from row.lifecycle and derives concise tooltip reasons from hub rows', () => {
    const lc = (stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate') => ({
      stage,
      gates: [],
      blockers: [],
      next_action: null,
      loop: { closes: { done: false }, lap: 0 },
    });
    const localOnly = [row({ agent: 'a', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build', lifecycle: lc('Build') })];
    expect(fleetMapColumns(localOnly, 'lifecycle').find((c) => c.key === 'Build')?.squares).toHaveLength(1);
    expect(squareReason(localOnly, 'healthy')).toBeNull();

    const evalWarn = [row({ agent: 'b', attention: 'Eval missing for prod ref', lifecycle: lc('Evaluate') })];
    expect(fleetMapColumns(evalWarn, 'lifecycle').find((c) => c.key === 'Evaluate')?.squares).toHaveLength(1);
    expect(squareReason(evalWarn, 'warning')).toBe('Eval missing for prod ref');

    const failedDeploy = [row({ agent: 'c', target: 'cloud_run', state: 'not ready', state_kind: 'failed', lifecycle: lc('Ship') })];
    expect(fleetMapColumns(failedDeploy, 'lifecycle').find((c) => c.key === 'Ship')?.squares).toHaveLength(1);
    expect(squareReason(failedDeploy, 'error')).toBe('Cloud Run not ready');

    const healthyProd = [row({ agent: 'd', stage: 'Prod', env: 'prod', state: 'serving', lifecycle: lc('Operate') })];
    expect(fleetMapColumns(healthyProd, 'lifecycle').find((c) => c.key === 'Operate')?.squares).toHaveLength(1);
  });

  it('defaults to By lifecycle for any other URL value', () => {
    expect(fleetMapByOf('deployment')).toBe('deployment');
    expect(fleetMapByOf(null)).toBe('lifecycle');
    expect(fleetMapByOf('kanban')).toBe('lifecycle');
  });

  it('steps the square down as the fleet grows', () => {
    expect(squareSizeFor(60).size).toBe(16);
    expect(squareSizeFor(61).size).toBe(14);
    expect(squareSizeFor(201).size).toBe(12);
  });

  it('excludes extension fleet summary rows from map squares while keeping extension actor and unlisted rows', () => {
    const where = 'acme / us-central1-a / acli / team-fleet';
    const rows: AgentRow[] = [
      row({ agent: 'team-fleet', kind: 'group', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where, fleet: where, state: '2 agents (1 awake)', stage: 'Prod' }),
      row({ agent: 'legacy-fleet', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: 'acme / us-central1-a / acli / legacy-fleet', state: '1 agent', stage: 'Prod' }),
      row({ agent: 'task-d97', kind: 'actor', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where, fleet: where, state: 'awake', stage: 'Prod' }),
      row({ agent: 'ghost_svc', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted' }),
    ];
    const byLifecycle = fleetMapColumns(rows, 'lifecycle');
    expect(byLifecycle.flatMap((c) => c.squares.map((s) => s.agent))).toEqual(['task-d97', 'ghost_svc']);
    const byDeployment = fleetMapColumns(rows, 'deployment');
    const substrateCol = byDeployment.find((c) => c.key === 'substrate')!;
    expect(substrateCol.label).toBe('Substrate');
    expect(substrateCol.squares.map((s) => s.agent)).toEqual(['task-d97']);
  });
});

// Fleet map fit (only the size of the squares evolves; a small fleet does not break into two rows too early; the face
// follows the square; no orphan squares hang on the last row; the fleet reaches the full width of the content area
// first): one square size from the count and the width, in
// rows that span the content. A fit whose rows stop short of the content's edge, that breaks a small fleet into two
// rows while one holds it, draws 120 agents on squares over 17px, thousands on squares under 8px or as a wall, leaves
// squares hanging on a last row, or leaves the picked face eight squares wide on a dense map fails here.
// The exhaustive width x count sweeps take seconds on a loaded CI runner.
describe('fitMapSquares (`[fleet map fit]`)', { timeout: 30_000 }, () => {
  const WIDTHS = [480, 640, 800, 960, 1144, 1280, 1600, 1920];
  const COUNTS = Array.from({ length: 3000 }, (_, i) => i + 1);
  const SIZES = Array.from({ length: MAP_SQUARE_MAX - MAP_SQUARE_MIN + 1 }, (_, i) => MAP_SQUARE_MIN + i);
  const drawn = (count: number, width: number) => {
    const f = fitMapSquares(count, width);
    const pitch = f.size + f.gap;
    return { ...f, pitch, wide: f.cols * pitch - f.gap, tall: f.rows * pitch - f.gap, last: count - (f.rows - 1) * f.cols };
  };
  const perRowAt = (width: number, size: number) => squaresPerRow(width, { size, gap: squareGapOf(size) });
  /** The fewest squares a row takes to span the width (a row of 20px squares may stop short of the edge). */
  const fewestAt = (width: number) => Math.ceil((width + squareGapOf(MAP_SQUARE_MAX)) / (MAP_SQUARE_MAX + squareGapOf(MAP_SQUARE_MAX)));
  /** The most squares a row holds: 8px squares. */
  const mostAt = (width: number) => perRowAt(width, MAP_SQUARE_MIN);
  /** The largest whole-px square that holds `cols` in a row: the fit grows from it. */
  const wholeFor = (cols: number, width: number) => SIZES.filter((size) => perRowAt(width, size) >= cols).pop() ?? MAP_SQUARE_MIN;
  /**
   * The square that spans `width` in `cols` columns, as the rule states it: the whole-px square's gap, or the next whole
   * px's wider gap where the square would otherwise grow a full px.
   */
  const acrossAt = (cols: number, width: number) => {
    const whole = wholeFor(cols, width);
    const grown = (gap: number) => (width + gap) / cols - gap;
    const gap = grown(squareGapOf(whole)) < whole + 1 ? squareGapOf(whole) : squareGapOf(whole + 1);
    return { whole, gap, size: grown(gap) };
  };
  /** Inside its frame: no more rows than its whole-px size stacks. */
  const framed = (f: { size: number; rows: number }) => f.rows <= mapRowsIn(Math.floor(f.size));
  /** The columns of the largest square that stays inside its frame and leaves a last row three quarters full, or `null`: none does. */
  const largestThatFits = (count: number, width: number): number | null => {
    for (let cols = fewestAt(width); cols <= Math.min(count, mostAt(width)); cols++) {
      const rows = Math.ceil(count / cols);
      if (framed({ size: acrossAt(cols, width).size, rows }) && count - (rows - 1) * cols >= MAP_LAST_ROW * cols) return cols;
    }
    return null;
  };

  it('keeps the square in proportion at every size: a quarter of the side between squares, a 2px corner that never rounds a small square into a dot', () => {
    expect([MAP_SQUARE_MIN, MAP_SQUARE_BASE, MAP_SQUARE_MAX]).toEqual([8, 12, 20]);
    expect([16, 14, 12].map((size) => [size, squareGapOf(size)])).toEqual([[16, 4], [14, 4], [12, 3]]);
    for (const size of SIZES) {
      const gap = squareGapOf(size);
      expect(gap, `${size}px`).toBeGreaterThanOrEqual(2);
      expect(gap / size, `${size}px`).toBeGreaterThanOrEqual(0.2);
      expect(gap / size, `${size}px`).toBeLessThanOrEqual(0.34);
      expect(squareRadiusOf(size), `${size}px`).toBeLessThanOrEqual(Math.min(2, size / 6));
      expect(squareRadiusOf(size) * 2, `${size}px: on the half px`).toBe(Math.round(squareRadiusOf(size) * 2));
      if (size > MAP_SQUARE_MIN) expect(size + gap, `${size}px: a larger square has a larger pitch`).toBeGreaterThan(size - 1 + squareGapOf(size - 1));
    }
    expect([8, 9, 11, 12, 16, 20].map(squareRadiusOf)).toEqual([1, 1.5, 1.5, 2, 2, 2]);
    // A square grown by a fraction of a px keeps a corner on the half px, and a gap of a fifth to a third of its side.
    for (const width of WIDTHS) {
      for (const count of COUNTS) {
        const f = fitMapSquares(count, width);
        const at = `${count} agents at ${width}px`;
        expect(f.radius, at).toBe(squareRadiusOf(f.size));
        expect(f.radius * 2, at).toBe(Math.round(f.radius * 2));
        expect(Number.isInteger(f.gap) && f.gap >= 2 && f.gap <= 5, at).toBe(true);
        expect(f.gap / f.size, at).toBeGreaterThanOrEqual(0.2);
        expect(f.gap / f.size, at).toBeLessThanOrEqual(0.34);
      }
    }
  });

  it('gives a larger square a lower frame and a smaller one a taller frame: two rows of 20px squares, three of 17px, four of 15px, six of 12px, nine of 10px, sixteen of 8px', () => {
    expect(mapFrameOf(MAP_SQUARE_BASE)).toBe(MAP_FRAME_HEIGHT);
    expect(SIZES.map(mapRowsIn)).toEqual([16, 12, 9, 7, 6, 5, 4, 4, 3, 3, 2, 2, 2]);
    expect([20, 12, 8].map((size) => Math.round(mapFrameOf(size)))).toEqual([51, 96, 159]);
    for (const size of SIZES) {
      const gap = squareGapOf(size);
      expect(mapRowsIn(size) * (size + gap) - gap, `${size}px`).toBeLessThanOrEqual(mapFrameOf(size));
      expect((mapRowsIn(size) + 1) * (size + gap) - gap, `${size}px`).toBeGreaterThan(mapFrameOf(size));
      if (size === MAP_SQUARE_MIN) continue;
      expect(mapFrameOf(size), `${size}px`).toBeLessThan(mapFrameOf(size - 1));
      // A size down never holds fewer squares in its frame, so the largest square that fits is one answer.
      for (const width of WIDTHS) expect(mapRowsIn(size - 1) * perRowAt(width, size - 1), `${size - 1}px at ${width}px`).toBeGreaterThanOrEqual(mapRowsIn(size) * perRowAt(width, size));
    }
  });

  it('draws the sample fleets at 1144px across the full width: one row of 20px squares, two rows of 60 at 120 agents, five of 72 at 360, twelve of 100 at 1,200 and 24 of 100 at 2,400', () => {
    const at = (count: number) => {
      const f = drawn(count, 1144);
      return [Math.round(f.size * 100) / 100, f.gap, f.rows, f.cols, f.last, Math.round(f.wide * 100) / 100];
    };
    // A small fleet: one row of 20px squares, which stops short of the edge (the squares never grow past 20px).
    expect(at(1)).toEqual([20, 5, 1, 1, 1, 20]);
    expect(at(5)).toEqual([20, 5, 1, 5, 5, 120]);
    expect(at(24)).toEqual([20, 5, 1, 24, 24, 595]);
    expect(at(45)).toEqual([20, 5, 1, 45, 45, 1120]);
    // From 46 agents the row spans the content, and stays one row while a second would hang: the square gives.
    expect(at(46)).toEqual([19.98, 5, 1, 46, 46, 1144]);
    expect(at(60)).toEqual([15.13, 4, 1, 60, 60, 1144]);
    expect(at(80)).toEqual([11.34, 3, 1, 80, 80, 1144]);
    // A second row comes three quarters full: 46 and 35 on the largest squares.
    expect(at(81)).toEqual([19.98, 5, 2, 46, 35, 1144]);
    expect(at(92)).toEqual([19.98, 5, 2, 46, 46, 1144]);
    // 50 squares would be 18.96px on the 17px square's 4px gap: they take the 18px square's 5px gap and stay under it.
    expect(at(100)).toEqual([17.98, 5, 2, 50, 50, 1144]);
    // 54, 54 and 12 on 17px squares: two rows of 60 on 15.1px squares.
    expect(at(120)).toEqual([15.13, 4, 2, 60, 60, 1144]);
    expect(at(124)).toEqual([14.52, 4, 2, 62, 62, 1144]);
    // A third row comes three quarters full, on squares under 18px: 138 agents.
    expect(at(137)).toEqual([13.62, 3, 2, 69, 68, 1144]);
    expect(at(138)).toEqual([17.98, 5, 3, 50, 38, 1144]);
    expect(at(217)).toEqual([12.71, 3, 3, 73, 71, 1144]);
    expect(at(218)).toEqual([15.79, 4, 4, 58, 44, 1144]);
    expect(at(250)).toEqual([14.22, 4, 4, 63, 61, 1144]);
    expect(at(304)).toEqual([13.94, 4, 5, 64, 48, 1144]);
    // 76 x 4 and 56 on 12px squares: five rows of 72 on 12.9px squares.
    expect(at(360)).toEqual([12.93, 3, 5, 72, 72, 1144]);
    expect(at(371)).toEqual([12.29, 3, 5, 75, 71, 1144]);
    expect(at(456)).toEqual([12.09, 3, 6, 76, 76, 1144]);
    expect(at(800)).toEqual([9.89, 3, 9, 89, 88, 1144]);
    expect(at(1200)).toEqual([9.46, 2, 12, 100, 100, 1144]);
    expect(at(1824)).toEqual([8.05, 2, 16, 114, 114, 1144]);
    // Thousands: past the 8px frame the map grows downward. 114 x 21 and 6 on 8px squares: 24 rows of 100 on 9.5px.
    expect(at(2400)).toEqual([9.46, 2, 24, 100, 100, 1144]);
    expect(Math.round(drawn(2400, 1144).tall)).toBe(273);
    expect(fitMapSquares(0, 1144)).toMatchObject({ size: 20, cols: 1, rows: 0 });
  });

  it('spans the full width of the content from the first full row on: every row but the last ends on the content edge, at every width and count', () => {
    for (const width of WIDTHS) {
      const fewest = fewestAt(width);
      for (const count of COUNTS) {
        const f = drawn(count, width);
        const at = `${count} agents at ${width}px: ${f.rows} rows of ${f.cols} on ${f.size}px squares`;
        if (count < fewest) {
          // Too few to span the width on the largest squares: one row of them, from the content's start.
          expect([f.size, f.gap, f.rows, f.cols], at).toEqual([MAP_SQUARE_MAX, squareGapOf(MAP_SQUARE_MAX), 1, count]);
          expect(f.wide, at).toBeLessThan(width);
          continue;
        }
        expect(Math.abs(f.wide - width), at).toBeLessThan(1e-9);
      }
    }
  });

  it('stays between 8 and 20px, inside the frame of its own square until the smallest, and every agent keeps its square', () => {
    for (const width of WIDTHS) {
      const capacity = mapRowsIn(MAP_SQUARE_MIN) * mostAt(width);
      for (const count of COUNTS) {
        const f = drawn(count, width);
        const at = `${count} agents at ${width}px`;
        expect(f.size, at).toBeGreaterThanOrEqual(MAP_SQUARE_MIN);
        expect(f.size, at).toBeLessThanOrEqual(MAP_SQUARE_MAX);
        expect(f.rows * f.cols, at).toBeGreaterThanOrEqual(count);
        expect((f.rows - 1) * f.cols, at).toBeLessThan(count);
        // The square grows by under 1px from the largest whole-px square that holds the row, on that square's gap, or on
        // the next whole px's wider gap where it would otherwise grow past it.
        if (count >= fewestAt(width)) {
          const { whole, gap, size } = acrossAt(f.cols, width);
          expect([f.size, f.gap], at).toEqual([size, gap]);
          expect(f.size, at).toBeGreaterThanOrEqual(whole);
          expect(f.size, at).toBeLessThan(whole + 1);
          expect([squareGapOf(whole), squareGapOf(whole + 1)], at).toContain(f.gap);
        }
        // Only the squares on the smallest gap ever leave their frame: past its capacity on a page 800px wide or more.
        if (!framed(f)) {
          expect(f.gap, at).toBe(squareGapOf(MAP_SQUARE_MIN));
          if (width >= 800) expect(count, at).toBeGreaterThan(capacity);
        }
      }
    }
  });

  it('takes the largest square that fits: the first, from 20px down, that stays inside its frame and leaves a last row three quarters full', () => {
    for (const width of WIDTHS) {
      const capacity = mapRowsIn(MAP_SQUARE_MIN) * mostAt(width);
      for (const count of COUNTS) {
        if (count < fewestAt(width)) continue;
        const f = drawn(count, width);
        const cols = largestThatFits(count, width);
        const at = `${count} agents at ${width}px: ${f.rows} rows of ${f.cols}`;
        // On a page 800px wide or more one always fits, up to the capacity of the smallest square's frame.
        if (width >= 800) expect(cols !== null, at).toBe(count <= capacity);
        if (cols === null) continue;
        expect(f.cols, at).toBe(cols);
        expect(framed(f), at).toBe(true);
        expect(f.last, at).toBeGreaterThanOrEqual(MAP_LAST_ROW * f.cols);
      }
    }
  });

  it('keeps a fleet in one row while a second row would hang: a small fleet never breaks into two rows with room left in the first', () => {
    for (const width of WIDTHS) {
      const fewest = fewestAt(width);
      // Two rows of the largest squares that span the width, the second three quarters full.
      const two = Math.ceil((1 + MAP_LAST_ROW) * fewest);
      for (const count of COUNTS) {
        const f = drawn(count, width);
        const at = `${count} agents at ${width}px`;
        if (count < Math.min(two, mostAt(width) + 1)) {
          expect(f.rows, at).toBe(1);
          expect(f.cols, at).toBe(count);
        }
        // A map of two rows or more never has a first row shorter than the content.
        if (f.rows > 1) expect(Math.abs(f.wide - width), at).toBeLessThan(1e-9);
      }
    }
    expect(fitMapSquares(80, 1144)).toMatchObject({ rows: 1, cols: 80 });
    expect(fitMapSquares(81, 1144)).toMatchObject({ rows: 2, cols: 46 });
  });

  it('leaves no squares hanging on the last row: three quarters full at least on a page 800px wide or more, at every count', () => {
    for (const width of WIDTHS) {
      for (const count of COUNTS) {
        const f = drawn(count, width);
        if (f.rows === 1) continue;
        const at = `${count} agents at ${width}px: ${f.rows} rows of ${f.cols}, the last ${f.last}`;
        // On a narrower page the few columns that 8 to 10px squares offer may not divide a fleet past its frame.
        if (width >= 800 || largestThatFits(count, width) !== null) expect(f.last, at).toBeGreaterThanOrEqual(MAP_LAST_ROW * f.cols);
      }
    }
  });

  it('grows downward past the frame of the smallest square, on the square with the smallest gap (8 to under 10px) that leaves the fullest last row', () => {
    // 2,400 agents at 1144px: 21 rows of 114 and 6 on 8px squares. 24 rows of 100 on 9.46px squares end full.
    expect(fitMapSquares(2400, 1144)).toMatchObject({ gap: 2, rows: 24, cols: 100 });
    // 2,401 agents: no size ends full; 23 rows of 105 end on 91.
    expect(fitMapSquares(2401, 1144)).toMatchObject({ gap: 2, rows: 23, cols: 105 });
    expect(fitMapSquares(1825, 1144)).toMatchObject({ gap: 2, rows: 17, cols: 108 });
    for (const width of WIDTHS) {
      const most = mostAt(width);
      for (const count of COUNTS) {
        if (count < fewestAt(width) || largestThatFits(count, width) !== null) continue;
        const f = drawn(count, width);
        const at = `${count} agents at ${width}px: ${f.rows} rows of ${f.cols}`;
        expect(f.gap, at).toBe(squareGapOf(MAP_SQUARE_MIN));
        expect(f.size, at).toBeLessThan(10);
        // No other square on the smallest gap leaves a fuller last row; of two that tie, the smaller square draws.
        const empty = (cols: number) => (Math.ceil(count / cols) * cols - count) / cols;
        for (let cols = most; cols >= fewestAt(width); cols--) {
          if (cols < most && acrossAt(cols, width).gap > squareGapOf(MAP_SQUARE_MIN)) break;
          if (cols > f.cols) expect(empty(cols), `${at}, against ${cols} columns`).toBeGreaterThan(empty(f.cols));
          else expect(empty(cols), `${at}, against ${cols} columns`).toBeGreaterThanOrEqual(empty(f.cols));
        }
      }
    }
  });

  it('follows the width: the same fleet spans a narrower page on smaller squares or more rows, and never a degenerate width', () => {
    // One row of 20px squares holds 19 at 480px; 24 agents span it in one row of 16.2px squares.
    expect(fitMapSquares(19, 480)).toMatchObject({ size: 20, rows: 1, cols: 19 });
    expect(drawn(24, 480)).toMatchObject({ gap: 4, rows: 1, cols: 24, wide: 480 });
    expect(fitMapSquares(24, 480).size).toBeCloseTo(16.17, 2);
    expect(fitMapSquares(24, 1144)).toMatchObject({ size: 20, rows: 1 });
    expect(fitMapSquares(120, 800)).toMatchObject({ gap: 4, rows: 3, cols: 40 });
    expect(fitMapSquares(360, 480)).toMatchObject({ gap: 3, rows: 9, cols: 40 });
    expect(fitMapSquares(360, 1144).size).toBeGreaterThan(fitMapSquares(360, 480).size);
    for (const count of [24, 120, 360, 1200]) {
      for (const width of [1920, 1600, 1280, 1144, 960, 800, 640, 480]) {
        const narrow = drawn(count, width);
        const wide = drawn(count, width * 2);
        // Half the width never draws a larger pitch with fewer rows.
        expect(narrow.rows >= wide.rows || narrow.pitch <= wide.pitch, `${count} agents at ${width}px`).toBe(true);
      }
    }
    // No width, a width under one square, or a count that is not a whole number: still a square from 8 to 20px.
    for (const width of [0, 5, 8, 19, 20, 27, 45, 46, Number.NaN, -10, Infinity]) {
      for (const count of [0, 1, 2, 3, 17, 500, 2.7]) {
        const f = fitMapSquares(count, width);
        const at = `${count} agents at ${width}px`;
        expect(f.size >= MAP_SQUARE_MIN && f.size <= MAP_SQUARE_MAX, at).toBe(true);
        expect(Number.isInteger(f.cols) && f.cols >= 1, at).toBe(true);
        expect(Number.isInteger(f.rows) && f.rows * f.cols >= Math.floor(count), at).toBe(true);
      }
    }
  });

  it('grows the Auto face with the square: 20px to 13px squares, 24px to 16px, then the square plus a gap on either side, a whole number of px past the square on each side', () => {
    expect([12, 14, 16].map(mapFaceHeadOf)).toEqual([20, 24, 24]);
    expect([8, 10, 13, 15, 18, 20].map(mapFaceHeadOf)).toEqual([20, 20, 21, 25, 28, 30]);
    for (const size of SIZES) {
      const head = mapFaceHeadOf(size);
      expect((head - size) % 2, `${size}px`).toBe(0);
      // Wider than the square by 8px at least, and never more than 6px a side to push (the lens stays calm).
      expect(head - size, `${size}px`).toBeGreaterThanOrEqual(8);
      expect((head - size) / 2, `${size}px`).toBeLessThanOrEqual(6);
    }
    // A square grown by a fraction of a px: the same face, the same whole px past the square on each side.
    expect([9.46, 12.93, 15.13, 19.98].map((size) => Math.round(mapFaceHeadOf(size) * 100) / 100)).toEqual([21.46, 20.93, 25.13, 29.98]);
    for (const width of WIDTHS) {
      for (const count of COUNTS) {
        const { size } = fitMapSquares(count, width);
        const past = (mapFaceHeadOf(size) - size) / 2;
        expect(Math.abs(past - Math.round(past)), `${count} agents at ${width}px: ${size}px squares`).toBeLessThan(1e-9);
        expect(Math.round(past) >= 4 && Math.round(past) <= 6, `${count} agents at ${width}px: ${size}px squares`).toBe(true);
      }
    }
  });

  it('keeps the picked face over squares of 12px and up, and scales it with the square under 12px: the shipped 48px face is four squares wide on a dense map, never eight', () => {
    const PICKS = [24, 28, 32, 40, 48, 56];
    for (const size of [12, 14, 16]) for (const pick of PICKS) expect(mapFaceHeadFor(size, pick), `${pick}px over ${size}px`).toBe(pick);
    // The shipped 48px face, from thousands of agents (8px squares) to a handful (20px): one px less over an odd square.
    expect([8, 9, 10, 11, 12, 13, 16, 17, 20].map((size) => mapFaceHeadFor(size, 48))).toEqual([32, 35, 40, 43, 48, 47, 48, 47, 48]);
    expect([8, 9, 10, 11].map((size) => mapFaceHeadFor(size, 56))).toEqual([36, 41, 46, 51]);
    // A pick smaller than Auto would draw a face its square outgrows: Auto holds.
    expect(mapFaceHeadFor(20, 24)).toBe(30);
    expect(mapFaceHeadFor(18, 24)).toBe(28);
    expect(mapFaceHeadFor(8, 24)).toBe(20);
    // Over the squares the fit draws, a whole px or not: 2,400 agents (9.46px), 360 (12.93px) and 120 (15.13px) at 1144px.
    expect([9.46, 12.93, 15.13].map((size) => Math.round(mapFaceHeadFor(size, 48) * 100) / 100)).toEqual([37.46, 46.93, 47.13]);
    const sizes = new Set<number>(SIZES);
    for (const width of WIDTHS) for (const count of COUNTS) sizes.add(fitMapSquares(count, width).size);
    for (const size of sizes) {
      expect(mapFaceHeadFor(size, null)).toBe(mapFaceHeadOf(size));
      let below = 0;
      for (const pick of PICKS) {
        const head = mapFaceHeadFor(size, pick);
        const at = `${pick}px over ${size}px`;
        const scaled = pick * Math.min(1, size / MAP_SQUARE_BASE);
        expect(head, at).toBeGreaterThanOrEqual(mapFaceHeadOf(size));
        expect(head, at).toBeLessThanOrEqual(Math.max(pick, mapFaceHeadOf(size)));
        // The pick's share of the square, to the px the whole-px room takes (under 2px on a square of a fraction of a px).
        if (scaled - 2.5 >= mapFaceHeadOf(size)) {
          expect(head, at).toBeGreaterThan(scaled - 2.5);
          expect(head, at).toBeLessThanOrEqual(scaled + 0.5);
        }
        expect(Math.abs((head - size) / 2 - Math.round((head - size) / 2)), at).toBeLessThan(1e-9);
        // A larger pick never draws a smaller face.
        expect(head, at).toBeGreaterThanOrEqual(below);
        below = head;
      }
    }
  });
});

describe('fleetMapModel C4 (lightest-to-darkest, Hub-backed)', () => {
  const row = (over: Partial<AgentRow> = {}): AgentRow => ({
    agent: 'billing_assistant',
    target: 'cloud_run',
    env: 'prod',
    where: 'proj / us-central1',
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    ...over,
  });

  it('orders MAP_TONES lightest-to-darkest and maps tones to CSS variables', () => {
    expect(MAP_TONES).toEqual(['build', 'evaluate', 'ship', 'operate', 'unlisted']);
    expect(MAP_TONE_VAR).toEqual({
      build: 'var(--acc-map-stage-1)',
      evaluate: 'var(--acc-map-stage-2)',
      ship: 'var(--acc-map-stage-3)',
      operate: 'var(--acc-map-stage-4)',
      unlisted: 'var(--acc-map-unlisted)',
    });
  });

  it('gives every lifecycle stage exactly one blue tone, in lifecycle order, lightest first', () => {
    expect(Object.keys(STAGE_TONE)).toEqual([...ADLC_STAGE_ORDER]);
    const blues = MAP_TONES.filter((t) => t !== 'unlisted');
    expect(blues).toEqual(['build', 'evaluate', 'ship', 'operate']);
    const ranks = ADLC_STAGE_ORDER.map((st) => blues.indexOf(STAGE_TONE[st] as (typeof blues)[number]));
    expect(ranks.every((r) => r >= 0)).toBe(true);
    expect(ranks).toEqual([0, 1, 2, 3]);
    expect(new Set(ADLC_STAGE_ORDER.map((st) => STAGE_TONE[st]))).toEqual(new Set(blues));
    // An agent's tone is its Overview lifecycle's stage tone, whatever its health (no reds).
    const rows = [row({ agent: 'x' })];
    for (const st of ADLC_STAGE_ORDER) {
      const lifecycle = { current: st, improve: st === 'Operate', lap: st === 'Operate' ? 1 : 0, finished: 0, stages: [], skipped: [] } as unknown as AgentLifecycle;
      expect(mapToneOf('x', rows, { lifecycles: new Map([['x', lifecycle]]) }), st).toBe(STAGE_TONE[st]);
    }
    const warn = [row({ agent: 'x', attention: 'Latency spike' })];
    const buildLc = { current: 'Build', improve: false, finished: 0, stages: [], skipped: [] } as unknown as AgentLifecycle;
    expect(mapToneOf('x', warn, { lifecycles: new Map([['x', buildLc]]) })).toBe('build');
  });

  it('calculates squaresPerRow', () => {
    expect(squaresPerRow(1144, { size: 16, gap: 4 })).toBe(57);
    expect(squaresPerRow(1144, { size: 12, gap: 3 })).toBe(76);
    expect(squaresPerRow(10, { size: 16, gap: 4 })).toBe(1);
  });

  it('assigns tones from the stage alone and sorts build -> ... -> operate -> unlisted, issues kept in the card', () => {
    const lc = (stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate') => ({
      stage,
      gates: [],
      blockers: [],
      next_action: null,
      loop: { closes: { done: false }, lap: 0 },
    });
    const passEval = remoteEvalFact({ remoteEvalPassRate: 0.92, remoteEval: { dataset: 'smoke', cases: 10 } });
    const rows: AgentRow[] = [
      row({ agent: 'z_failed', state: 'failed', state_kind: 'failed', lifecycle: lc('Ship') }),
      row({ agent: 'y_warn', attention: 'Latency spike', lifecycle: lc('Operate') }),
      row({ agent: 'c_full', state: 'serving', lifecycle: lc('Operate') }),
      row({ agent: 'b_deployed', state: 'serving', lifecycle: lc('Operate') }),
      row({ agent: 'a_local', target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build', lifecycle: lc('Build') }),
      row({ agent: 'ghost_app', state: 'unlisted', state_kind: 'unlisted', env: undefined, target: 'cloud_run' }),
    ];
    const entries = fleetMapOrder(rows, { evals: { c_full: passEval, a_local: NO_EVAL } });
    // Every square takes its stage's blue: the failed deploy sits in Ship, the latency warning in Operate (no reds).
    expect(entries.map((e) => e.tone)).toEqual(['build', 'ship', 'operate', 'operate', 'operate', 'unlisted']);
    // Without row.lifecycle or context.lifecycles, a deployed row uses the neutral track tone instead of guessing Operate.
    expect(mapToneOf('pending_deployed', [row({ agent: 'pending_deployed', state: 'serving', stage: 'Prod' })], {})).toBe('unlisted');
    const at = (id: string) => entries.find((e) => e.id === id)!;
    expect([at('a_local').tone, at('z_failed').tone, at('y_warn').tone, at('ghost_app').tone]).toEqual(['build', 'ship', 'operate', 'unlisted']);
    expect(entries.at(-1)).toMatchObject({ id: 'ghost_app', kind: 'unlisted' });
    expect(mapToneOf('c_full', rows.filter((r) => r.agent === 'c_full'), { evals: { c_full: passEval } })).toBe('operate');
    expect(mapProgressOf('c_full', rows.filter((r) => r.agent === 'c_full'), 'healthy', { evals: { c_full: passEval } }).deployed).toBe(true);
    expect(mapAvatarOf(at('ghost_app')).state).toBe('stopped');
    expect(mapAvatarOf(at('c_full')).state).toBe('ready');
    // The issue lives in the card and the press: Fix still goes straight to the failing page.
    expect(mapIssueOf(at('z_failed'))?.page).toBe('deployments');
    expect(mapIssueOf(at('y_warn'))?.page).toBe('monitoring');
    expect(mapIssueOf(at('c_full'))).toBeUndefined();
    expect(mapCardOf(at('z_failed'))).not.toHaveProperty('meta');
    expect(squareLabel(at('z_failed'))).toBe('z_failed, Critical: Cloud Run failed, Press Enter to go to the error');
    expect(mapStateWords(at('y_warn'))).toMatch(/^Warning/);
    expect(mapStateWords(at('ghost_app'))).toContain('Shadow agent');
    expect(squareLabel(at('c_full'))).toContain('Press Enter to open the agent');
  });
});

describe('the face statuses (`[map face status]`)', () => {
  const row = (over: Partial<AgentRow>): AgentRow => ({
    agent: 'x',
    target: 'cloud_run',
    env: 'prod',
    where: 'proj / us-central1',
    state: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    ...over,
  });
  const lifecycleWith = (evaluate: 'done' | 'skipped' | 'current'): AgentLifecycle =>
    ({
      current: evaluate === 'current' ? 'Evaluate' : 'Operate',
      improve: false,
      finished: evaluate === 'done' ? 3 : 1,
      stages: [
        { id: 'Build', state: 'done' },
        { id: 'Evaluate', state: evaluate },
        { id: 'Ship', state: evaluate === 'current' ? 'ahead' : 'done' },
        { id: 'Operate', state: evaluate === 'current' ? 'ahead' : 'current' },
      ],
      skipped: evaluate === 'skipped' ? ['Evaluate'] : [],
    }) as unknown as AgentLifecycle;

  it('names Phil\'s five statuses in his order, each with one expression; only going well greets (the orbiting dots)', () => {
    expect(MAP_FACE_STATUSES).toEqual(['needs-eval', 'going-well', 'warning', 'critical', 'shadow']);
    expect(MAP_FACE_STATUSES.map((st) => MAP_FACE[st].state)).toEqual(['ready', 'ready', 'warning', 'error', 'stopped']);
    expect(MAP_FACE_STATUSES.filter((st) => MAP_FACE[st].greeting)).toEqual(['going-well']);
  });

  it('reads the issue from the health the card names, else whether the lifecycle finished Evaluate', () => {
    const rows: AgentRow[] = [
      row({ agent: 'well' }),
      row({ agent: 'skipped' }),
      row({ agent: 'local_fail', target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
      row({ agent: 'warn', attention: 'Latency spike' }),
      row({ agent: 'broken', state: 'failed', state_kind: 'failed' }),
      row({ agent: 'ghost', state: 'unlisted', state_kind: 'unlisted', env: undefined }),
    ];
    const lifecycles = new Map([
      ['well', lifecycleWith('done')],
      ['skipped', lifecycleWith('skipped')],
      ['local_fail', lifecycleWith('current')],
      ['warn', lifecycleWith('done')],
      ['broken', lifecycleWith('done')],
    ]);
    const by = new Map(fleetMapOrder(rows, { lifecycles }).map((e) => [e.id, e]));
    const status = (id: string) => mapFaceStatusOf(by.get(id)!);
    expect(['well', 'skipped', 'local_fail', 'warn', 'broken', 'ghost'].map(status)).toEqual([
      'going-well',
      'needs-eval',
      'needs-eval',
      'warning',
      'critical',
      'shadow',
    ]);
    // The face agrees with the card: an issue's face is the word the card leads with.
    expect(mapStateWords(by.get('warn')!)).toMatch(/^Warning: /);
    expect(mapStateWords(by.get('broken')!)).toMatch(/^Critical: /);
    expect(mapAvatarOf(by.get('well')!)).toMatchObject({ status: 'going-well', state: 'ready', greeting: true, statusLabel: 'Going well' });
    expect(mapAvatarOf(by.get('skipped')!)).toMatchObject({ state: 'ready', greeting: false, statusLabel: 'Going okay, needs evals' });
    expect(mapAvatarOf(by.get('ghost')!)).toMatchObject({ state: 'stopped', greeting: false });
  });

  it('falls back to the eval fact before the lifecycle is read: a newest run that did not regress backs the agent', () => {
    const pass = remoteEvalFact({ remoteEvalPassRate: 0.95, remoteEval: { dataset: 'smoke', cases: 10 } });
    const rows = [row({ agent: 'a' }), row({ agent: 'b' })];
    const by = new Map(fleetMapOrder(rows, { evals: { a: pass, b: NO_EVAL } }).map((e) => [e.id, e]));
    expect(mapFaceStatusOf(by.get('a')!)).toBe('going-well');
    expect(mapFaceStatusOf(by.get('b')!)).toBe('needs-eval');
  });

  it('excludes other_service, unlisted group, and unlisted extension summary rows from fleetMapOrder', () => {
    const rows: AgentRow[] = [
      row({ agent: 'refund-helper' }),
      row({ agent: 'stray-agent', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev' }),
      row({ agent: 'billing-api', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev', other_service: true }),
      row({ agent: 'team-pool', target: 'substrate', where: 'acme / us-central1 / team-pool', state: 'unlisted', state_kind: 'unlisted', env: undefined, kind: 'group' }),
      row({ agent: 'legacy-pool', target: 'substrate', where: 'acme / us-central1 / legacy-pool', state: 'unlisted', state_kind: 'unlisted', env: undefined }),
    ];
    expect(fleetMapOrder(rows).map((e) => e.agent)).toEqual(['refund-helper', 'stray-agent']);
  });
});
