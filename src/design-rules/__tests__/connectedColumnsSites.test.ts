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

// Guards `[connected columns]` (rules/connected-columns.md) across the product: a grid that sets cards two to a row
// is either `AccConnectedColumns` (its `columnsClassName`), a master and detail pair joined by the group corners
// (`JOINED`, rule 1b), or listed here with the reason it is not columns of one subject (a gallery, option cards, a grid
// inside one card). A new two-column grid fails until it picks one.
//
// Stat tiles that sum up one subject are no exemption: they join like Key metrics through the `tile-group` pattern
// (`rules/connected-columns.md` rule 4a, `[joined tiles]`), so no reason here may name KPI or summary tiles, and
// no equal-column grid of in-page cards (`ACC_CARD`) stands outside the owners, however many columns.
// Comments don't count; only code is scanned. The list only shrinks.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_ROOTS, SRC } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';
import { cardGridSites } from './cardGridSites.ts';

const ROOT = SRC;

function sources(dir: string | readonly string[] = PRODUCT_ROOTS): string[] {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return [single];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(single, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');

/** The code with block and line comments removed; string literals are kept as they are. */
const stripComments = (code: string) =>
  code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str: string | undefined) => str ?? '');

/**
 * A class that sets two columns, at any breakpoint: `grid-cols-2`, `repeat(2, …)`, or two flexible tracks
 * (`minmax(0,1.35fr)_minmax(0,1fr)`, the trajectory split this guard first missed).
 */
const TWO_COLUMNS = /(?:^|[\s"'`:])(?:[a-z0-9-]+:|min-\[\d+px\]:)?grid-cols-2(?![\w-])|grid-cols-\[repeat\(2,|grid-cols-\[minmax\(0,[\d.]+fr\)_minmax\(0,[\d.]+fr\)\]/;

/** The files that set cards that are columns of one subject: each draws them through the owner. */
const CONNECTED = [
  'features/evals/experiments/ExperimentCompare.tsx',
  'features/monitoring/MonitoringBoard.tsx',
  'features/agent/overview/AgentExtensionOverview.tsx',
];
const allConnected = [...CONNECTED, ...internalAllowlist<string[]>('connectedColumnsSites', 'CONNECTED', [])];

/**
 * A master and its detail as two cards side by side (rule 1b): joined by the group's seam and corners (`ACC_GROUP_GAP`,
 * `accGroupCornerClass`) without the owner, since the list leads and the detail follows (no grip, no reorder).
 */
const JOINED = ['features/traces/trajectory/TrajectoryView.tsx'];

/**
 * Two-column card grids that are not columns of one subject, by file, with the reason. Only shrinks. A two-column grid
 * that holds no cards (form fields, figures inside one card) needs no entry (`cardGridSites`).
 */
const NOT_COLUMNS: Record<string, string> = {};
const allNotColumns: Record<string, string> = {
  ...NOT_COLUMNS,
  ...internalAllowlist<Record<string, string>>('connectedColumnsSites', 'NOT_COLUMNS', {}),
};

/** A reason that excuses stat tiles from joining: they are a tile group, never an exemption. */
const NAMES_STAT_TILES = /\bKPI\b|\bsummary tiles\b|\bstat tiles\b|\bscorecards?\b/i;

/** The sites whose stat tiles sum up one subject, each drawn through the tile-group pattern (`rules/connected-columns.md`). */
const TILE_GROUP_SITES = [
  'features/traces/list/TracesSummary.tsx',
  'features/fleet/FleetMatrix.tsx',
];
const allTileGroupSites = [
  ...TILE_GROUP_SITES,
  ...internalAllowlist<string[]>('connectedColumnsSites', 'TILE_GROUP_SITES', []),
];

/**
 * The sites whose stat tiles are cards of a board with the page's charts (`[monitoring board]`, rule 1c), by site, with
 * the board that draws them: the board runs on the owner's board form (`form="board"`), so the tiles join, reorder and
 * fill rows there (Monitoring's summary tiles moved from the tile group into its board on 2026-11-24).
 */
const BOARD_SITES: Record<string, string> = {
  'features/monitoring/MonitoringView.tsx': 'features/monitoring/MonitoringBoard.tsx',
};

/**
 * A list of in-page cards drawn from a `.map(` in an equal-column grid of two or more columns: stat tiles laid out by
 * hand, whatever the column count. Read from the syntax tree (`cardGridSites`): the card may sit behind a same-file
 * component or function, and the grid may be a
 * `grid-flow-col` auto-flow or an inline `gridTemplateColumns`.
 */
function handTileGrids(code: string, file = 'x.tsx'): string[] {
  return cardGridSites(code, file)
    .filter((s) => s.tiles && s.mapped && s.multiColumn)
    .map((s) => `${s.line}: ${s.host.replace(/\s+/g, ' ').slice(0, 120)}`);
}

/** Card grids that are galleries of separate objects, by file, with the reason. Only shrinks. */
const CARD_GALLERIES: Record<string, string> = {};
const allCardGalleries: Record<string, string> = {
  ...CARD_GALLERIES,
  ...internalAllowlist<Record<string, string>>('connectedColumnsSites', 'CARD_GALLERIES', {}),
};
const tileGroupAccCardAllowed = new Set(
  internalAllowlist<string[]>('connectedColumnsSites', 'TILE_GROUP_ACC_CARD_ALLOWED', []),
);

const files = sources().map((f) => ({ rel: rel(f), code: stripComments(fs.readFileSync(f, 'utf8')) }));

/** The lines of a file that set two columns outside the owner's `columnsClassName`. */
const looseTwoColumns = (code: string) => code.split('\n').filter((line) => TWO_COLUMNS.test(line) && !/columnsClassName=/.test(line));
const rawOf = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const siteCache = new Map<string, ReturnType<typeof cardGridSites>>();
const sitesOf = (rel: string) => {
  if (!siteCache.has(rel)) siteCache.set(rel, cardGridSites(rawOf(rel), rel));
  return siteCache.get(rel)!;
};
/** The two-column grids of a file that hold cards (the owner's `columnsClassName` is not a `className`). */
const twoColumnCardGrids = (rel: string) => sitesOf(rel).filter((s) => s.twoColumns && s.cards);
/** The hand tile grids of a product file. */
const tileGridsOf = (rel: string) =>
  sitesOf(rel)
    .filter((s) => s.tiles && s.mapped && s.multiColumn)
    .map((s) => `${s.line}: ${s.host.replace(/\s+/g, ' ').slice(0, 120)}`);

const HAS_INTERNAL = fs.existsSync(path.join(ROOT, '_internal'));
const keepEntry = (f: string) => HAS_INTERNAL || !f.startsWith('_internal/');

describe('connected columns across the product (`[connected columns]`)', () => {
  it('finds the population it guards', () => {
    expect(files.filter((f) => TWO_COLUMNS.test(f.code)).length).toBeGreaterThan(HAS_INTERNAL ? 10 : 3);
    expect(TWO_COLUMNS.test('className="grid grid-cols-1 md:grid-cols-2"')).toBe(true);
    expect(TWO_COLUMNS.test("'grid-cols-[repeat(2,minmax(0,1fr))]'")).toBe(true);
    expect(TWO_COLUMNS.test('className="grid-cols-20"')).toBe(false);
    expect(TWO_COLUMNS.test("'grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]'")).toBe(true);
    expect(TWO_COLUMNS.test("'grid grid-cols-[auto_minmax(0,1fr)]'")).toBe(false);
  });

  it('joins every master and detail pair with the group seam and corners (rule 1b)', () => {
    for (const f of JOINED) {
      const code = files.find((x) => x.rel === f)?.code ?? '';
      // A resizable pair is a flex row (the trace split): its handle, ACC_GROUP_GAP_PX wide, is the seam.
      if (/role="separator"/.test(code) && /\bACC_GROUP_GAP_PX\b/.test(code)) {
        expect(code, f).toMatch(/style=\{\{ width: ACC_GROUP_GAP_PX \}\}/);
      } else {
        expect(looseTwoColumns(code).length, f).toBeGreaterThan(0);
        expect(code, f).toMatch(/\bACC_GROUP_GAP\b/);
      }
      expect(code, f).toMatch(/\bgroupCornerClass\(/);
    }
  });

  it('draws every connected site through the owner', () => {
    for (const f of allConnected.filter(keepEntry)) {
      const code = files.find((x) => x.rel === f)?.code ?? '';
      expect(code, f).toMatch(/<ConnectedColumns\b/);
    }
  });

  it('lists every other two-column card grid with the reason it is not columns of one subject', () => {
    const cardFiles = new Set(files.filter((f) => TWO_COLUMNS.test(f.code) && twoColumnCardGrids(f.rel).length > 0).map((f) => f.rel));
    const unlisted = [...cardFiles].filter((f) => !(f in allNotColumns) && !JOINED.includes(f) && !allConnected.includes(f));
    expect(unlisted, 'cards of one subject side by side are ConnectedColumns (src/sdk/docs/patterns-connected-cards.md); a gallery of separate objects is a design call: stop and ask the owner').toEqual([]);
    // A file that lost its last two-column card grid leaves the list, so it never hides a new one.
    const stale = Object.keys(allNotColumns).filter((f) => keepEntry(f) && !cardFiles.has(f));
    expect(stale).toEqual([]);
    for (const [f, why] of Object.entries(allNotColumns)) expect(why.length, f).toBeGreaterThanOrEqual(8);
  }, 60_000);

  it('never exempts stat tiles: no reason names KPI or summary tiles', () => {
    const named = Object.entries(allNotColumns)
      .filter(([, why]) => NAMES_STAT_TILES.test(why))
      .map(([f]) => f);
    expect(named).toEqual([]);
  });

  it('finds no grid of in-page cards laid out by hand, at any column count', () => {
    // Canaries: grids at any column count, helper-wrapped cards, and the owner's own use.
    expect(handTileGrids('export const A = () => <div className="grid grid-cols-3 gap-3">{tiles.map((t) => (<div key={t.id} className={ACC_CARD} />))}</div>;')).toHaveLength(1);
    expect(handTileGrids("export const A = () => <div className=\"grid gap-3 lg:grid-cols-4\">{tiles.map((t) => (<div key={t.id} className={cn(ACC_CARD, 'flex-1')} />))}</div>;")).toHaveLength(1);
    const helper = 'const StatTile = ({ s }: { s: S }) => <div className={ACC_CARD}>{s.v}</div>;\n';
    expect(handTileGrids(`${helper}export const A = () => <div className="grid grid-cols-3 gap-3">{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toHaveLength(1);
    expect(handTileGrids(`${helper}export const A = () => <div className="grid auto-cols-fr grid-flow-col gap-3">{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toHaveLength(1);
    expect(handTileGrids(`${helper}export const A = () => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toHaveLength(1);
    expect(handTileGrids('export const A = () => <TileGroup label={L}>{tiles.map((t) => (<TileGroupTile key={t.id} title={t.title} />))}</TileGroup>;')).toHaveLength(0);
    const offenders = files
      .filter((f) => !(f.rel in allCardGalleries))
      .flatMap((f) => tileGridsOf(f.rel).map((hit) => `${f.rel}:${hit}`));
    expect(offenders).toEqual([]);
    for (const f of Object.keys(allCardGalleries).filter(keepEntry)) expect(tileGridsOf(f).length, `${f}: drop it from CARD_GALLERIES`).toBeGreaterThan(0);
    // Parsing every product file takes seconds under a loaded run.
  }, 60_000);

  it('draws every board of stat tiles and charts through the owner’s board form, with no grid, gap or corner of its own', () => {
    for (const [site, board] of Object.entries(BOARD_SITES)) {
      const code = files.find((x) => x.rel === site)?.code ?? '';
      expect(code, site).toMatch(new RegExp(`<${path.basename(board, '.tsx')}\\b`));
      expect(looseTwoColumns(code), site).toEqual([]);
      expect(tileGridsOf(site), site).toEqual([]);
      expect(code, site).not.toMatch(/className=\{ACC_CARD\}/);
      const host = files.find((x) => x.rel === board)?.code ?? '';
      expect(host, board).toMatch(/<ConnectedColumns\b/);
      expect(host, board).toMatch(/\bform="board"/);
    }
  });

  it('lays out no figure cards on a grid of its own: StatusGrid and MetricGrid fill the rows (`[group fill]`)', () => {
    /**
     * The figure card (`StatusCard`) laid out by hand: a `.map(` that returns a `StatusCard` inside an equal-column grid of
     * two or more columns, outside the owners that draw it. `cardGridSites` counts a grid's tiles only when the card class
     * sits in the same file, so an imported `StatusCard` on a hand grid with the 4px group gap passed every check and left
     * the short last row's empty slot (`[group fill]` A4, residual from the UI SDK hand-over). The owners fill the rows.
     */
    const FIGURE_CARD_OWNERS = ['platform/shared/calm/StatusGrid.tsx', 'platform/shared/calm/StatusCard.tsx', 'sdk/patterns/metric-grid/MetricGrid.tsx'];
    const FIGURE_GRID_FIX =
      'draw a grid of figure cards through StatusGrid (src/platform/shared/calm/StatusGrid.tsx) or MetricGrid (src/sdk/patterns/metric-grid/MetricGrid.tsx), which fill the last row (rules/group-fill.md); src/sdk/docs/index.md, "Key metrics" and "A grid of status cards that ends with a chart or table"';
    function handFigureGrids(code: string, file?: string): string[] {
      const lines = code.split('\n');
      return cardGridSites(code, file)
        .filter((s) => s.mapped && s.multiColumn && !s.constant)
        .filter((s) => {
          // The host's element: from its line to the line where its children end (the next line back at its indent).
          const indent = /^\s*/.exec(lines[s.line - 1] ?? '')![0].length;
          let end = s.line;
          while (end < lines.length && !(end > s.line && /^\s*<\/|^\s*\)/.test(lines[end]) && /^\s*/.exec(lines[end])![0].length <= indent)) end += 1;
          return /\.map\([\s\S]*<StatusCard\b/.test(lines.slice(s.line - 1, end + 1).join('\n'));
        })
        .map((s) => `${s.line}: ${s.host.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
    const one = 'export const A = () => (\n  <div className={`grid grid-cols-3 ${ACC_GROUP_GAP}`}>\n    {statuses.map((s) => <StatusCard key={s.id} status={s} />)}\n  </div>\n);';
    expect(handFigureGrids(one)).toHaveLength(1);
    expect(handFigureGrids('export const A = () => <StatusGrid statuses={statuses} onReorder={r} maxColumns={3} />;')).toEqual([]);
    expect(handFigureGrids('export const A = () => (\n  <div className="grid grid-cols-3 gap-1">\n    {rows.map((r) => <Row key={r.id} />)}\n  </div>\n);')).toEqual([]);
    const offenders = files.filter((f) => !FIGURE_CARD_OWNERS.includes(f.rel)).flatMap((f) => handFigureGrids(f.code, f.rel).map((hit) => `${f.rel}:${hit}`));
    expect(offenders, FIGURE_GRID_FIX).toEqual([]);
  }, 60_000);

  it('draws every summary of stat tiles through the tile-group pattern, with no grid, gap or corner of its own', () => {
    for (const f of allTileGroupSites.filter(keepEntry)) {
      const code = files.find((x) => x.rel === f)?.code ?? '';
      expect(code, f).toMatch(/<TileGroup\b/);
      expect(code, f).toMatch(/<TileGroupTile\b/);
      expect(looseTwoColumns(code), f).toEqual([]);
      if (!(f in allCardGalleries)) expect(tileGridsOf(f), f).toEqual([]);
      if (!tileGroupAccCardAllowed.has(f)) expect(code, f).not.toMatch(/className=\{ACC_CARD\}/);
    }
  });
});
