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

// Guards `[card gap]` (16px card gap owner) and `[kpi group]` (4px connected KPI group gap).
import fs from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource, sourceFiles, PRODUCT_ROOTS, REPO, SRC } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';
import { ACC_CARD_GAP, ACC_CARD_GAP_DEFAULT, ACC_CARD_GAP_VAR, ACC_CARD_GAP_X } from '../../ui/shared/calm/calm.ts';
import { ACC_GROUP_GAP, ACC_GROUP_GAP_PX } from '../../ui/shared/calm/statusGroup.ts';
import { cardGridSites } from './cardGridSites.ts';

const ROOT = SRC;
const read = (file: string) => readSource(join(ROOT, file));
const SOURCES = sourceFiles(PRODUCT_ROOTS).map((f) => ({ file: relative(ROOT, f.abs), text: f.text }));

const EQUAL_GRID = /\bgrid-cols-(?:\d+|\[repeat\()/;
const OWN_GAP = /(?<![\w-])gap-(?:x-|y-)?(?:\d|\[(?!var\())/;
export const statesOwnGridGap = (line: string): boolean => EQUAL_GRID.test(line) && OWN_GAP.test(line);

/**
 * Card grids that keep a gap of their own, counted per file (read from the syntax tree by `rules/card-gap.md` and
 * `cardGridSites`, so a grid of form fields needs no entry, and a card behind a helper or a grid built with
 * `grid-flow-col` or an inline style is still seen). The counts match the tree exactly and only shrink.
 */
const PRE_PORT_GRID_GAPS: Record<string, number> = {
  'features/extensions/ExtensionCards.tsx': 1,
};
const allPrePortGridGaps: Record<string, number> = {
  ...PRE_PORT_GRID_GAPS,
  ...internalAllowlist<Record<string, number>>('cardGap', 'PRE_PORT_GRID_GAPS', {}),
};

/** The card grids of the product that state a gap of their own, per file. */
const ownGapCardGrids = () => {
  const found: Record<string, string[]> = {};
  for (const { file, text } of SOURCES)
    for (const site of cardGridSites(text, file)) if (site.cards && site.ownGap) (found[file] ||= []).push(`${file}:${site.line}: ${site.host.replace(/\s+/g, ' ').slice(0, 120)}`);
  return found;
};

const CONNECTED_GROUPS: Record<string, string> = {
  'platform/shared/calm/StatusCard.tsx': 'the Key metrics grids: one connected group, cells 4px apart with corners by position',
  'ui/shared/calm/StatusCluster.tsx': 'a Key metrics grid and the section card connected 4px under it (`[connected cluster]`)',
  'ui/shared/calm/tileGroup.ts': 'a row of stat tiles (an Eval run’s results): one connected group, 4px apart with corners by position (`[joined tiles]`)',
  'features/traces/trajectory/TrajectoryKpis.tsx': 'a run’s figures: the KPI tiles joined, the run band 4px under them as the group’s last card (`[joined run figures]`)',
};
const allConnectedGroups: Record<string, string> = {
  ...CONNECTED_GROUPS,
  ...internalAllowlist<Record<string, string>>('cardGap', 'CONNECTED_GROUPS', {}),
};

describe('one card gap (`[card gap]`)', () => {
  it('the owner reads one variable, with the 16px default (UI kit spacing l) as its fallback', () => {
    expect(ACC_CARD_GAP_DEFAULT).toBe(16);
    expect(ACC_CARD_GAP_VAR).toBe('--acc-card-gap');
    expect(ACC_CARD_GAP).toBe('gap-[var(--acc-card-gap,16px)]');
    expect(ACC_CARD_GAP_X).toBe('gap-x-[var(--acc-card-gap,16px)]');
  });

  it('the detector catches the old grids and passes the owner', () => {
    expect(statesOwnGridGap("export const ACC_STATUS_GRID = 'grid grid-cols-2 gap-3 min-[900px]:grid-cols-4';")).toBe(true);
    expect(statesOwnGridGap("export const RUN_PATTERN_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3';")).toBe(true);
    expect(statesOwnGridGap('<div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">')).toBe(true);
    expect(statesOwnGridGap('<div className="grid grid-cols-2 gap-[14px]">')).toBe(true);
    expect(statesOwnGridGap('export const ACC_STATUS_GRID = `grid grid-cols-2 ${ACC_CARD_GAP} min-[900px]:grid-cols-4`;')).toBe(false);
    expect(statesOwnGridGap(`<div className="grid grid-cols-2 ${ACC_CARD_GAP}">`)).toBe(false);
    expect(statesOwnGridGap('<div className="grid grid-cols-[160px_1fr] gap-3">')).toBe(false);
  });

  it('reads card grids from the syntax tree: helpers, grid-flow-col and inline styles count, form fields do not', () => {
    const one = (code: string) => cardGridSites(code, 'x.tsx').filter((s) => s.cards && s.ownGap).length;
    // The review's shapes: a card behind a same-file helper, an auto-flow of columns, an inline grid style.
    const tile = 'const StatTile = ({ s }: { s: S }) => <div className={ACC_CARD}>{s.v}</div>;\n';
    expect(one(`${tile}export const A = () => <div className="grid grid-cols-3 gap-3">{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toBe(1);
    expect(one(`${tile}export const A = () => <div className="grid auto-cols-fr grid-flow-col gap-3">{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toBe(1);
    expect(one(`${tile}export const A = () => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toBe(1);
    expect(one('const G = \'grid grid-cols-2 gap-3\';\nexport const A = () => <div className={G}><StatusCard /><StatusCard /></div>;')).toBe(1);
    // An honest build: two fields side by side in a form, and the owner's gap.
    expect(one('export const F = () => <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField label={A} /><TextField label={B} /></div>;')).toBe(0);
    expect(one(`${tile}export const A = () => <div className={cn('grid grid-cols-3', ACC_CARD_GAP)}>{stats.map((s) => <StatTile key={s.id} s={s} />)}</div>;`)).toBe(0);
  });

  it('no card grid states a gap of its own beyond the pre-port baseline, which matches the tree', () => {
    const found = ownGapCardGrids();
    const offenders = Object.entries(found).flatMap(([file, sites]) => sites.slice(allPrePortGridGaps[file] ?? 0));
    expect(offenders, 'take the card gap from its owner (ACC_CARD_GAP, ui/shared/calm/calm.ts), or join the cards through TileGroup or MetricGrid; read src/sdk/docs/patterns-tile-group.md').toEqual([]);
    // A count above what the file holds would hide a new grid: lower it (the list only shrinks).
    const hasInternal = fs.existsSync(join(SRC, '_internal'));
    const stale = Object.entries(allPrePortGridGaps)
      .filter(([file, n]) => (hasInternal || !file.startsWith('_internal/')) && (found[file]?.length ?? 0) < n)
      .map(([file, n]) => `${file}: ${n} > ${found[file]?.length ?? 0}`);
    expect(stale).toEqual([]);
    // Parsing every product file takes seconds under a loaded run.
  }, 60_000);

  it('a connected group takes the group gap, 4px, from its one owner, never the card gap (`[kpi group]`)', () => {
    expect(ACC_GROUP_GAP_PX).toBe(4);
    expect(ACC_GROUP_GAP).toBe('gap-[4px]');
    expect(statesOwnGridGap('  2: `grid grid-cols-2 ${ACC_GROUP_GAP}`,')).toBe(false);
    const hasInternal = fs.existsSync(join(SRC, '_internal'));
    for (const file of Object.keys(allConnectedGroups)) {
      if (!hasInternal && file.startsWith('_internal/')) continue;
      const text = read(file);
      expect(text, file).toContain('ACC_GROUP_GAP');
      expect(text, file).not.toContain('ACC_CARD_GAP}');
    }
    // The four Key metrics grids live in the kit's one table (StatusCard and the metric-grid pattern read it).
    expect(read('ui/shared/calm/statusGroup.ts').match(/`grid grid-cols-\d (?:max-sm:grid-cols-1 )?\$\{ACC_GROUP_GAP\}/g) ?? []).toHaveLength(4);
    expect(SOURCES.filter(({ text }) => /\bgap-\[4px\]/.test(text)).map(({ file }) => file)).toEqual([
      'ui/shared/calm/statusGroup.ts',
    ]);
  });

  it('only the owner and its option name the variable', () => {
    const named = SOURCES.filter(({ text }) => text.includes(ACC_CARD_GAP_VAR)).map(({ file }) => file);
    expect(named.sort()).toEqual(['ui/shared/calm/calm.ts', 'ui/shared/calm/cardGap.ts']);
    expect(readSource(join(REPO, 'index.css'))).not.toContain(ACC_CARD_GAP_VAR);
  });
});
