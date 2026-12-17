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

// Guards table rows: hovering a row highlights the whole row, not just one element; the hover highlight covers the
// divider; and every table row has a consistent height and padding.
// A table row is one highlight: the cells paint it 8px past the content (`.acc-tr`), a target inside the row paints no
// fill of its own (`ACC_CELL_ACTION`), a lit row (hover, press, keyboard focus, a selected, open or landed fill) hides
// the hairline under it and the one over it, and every body row is 48px with its cells padded as a table's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DataTableCell, DataTableRow } from '../../../data-display/DataTable.tsx';
import { DIVIDER_BELOW, TR_DIVIDER_ABOVE, TR_DIVIDER_BELOW } from '../../../foundation/Divider.tsx';
import {
  ACC_CELL_ACTION,
  ACC_GRID_ROW,
  ACC_GRID_ROW_LIT,
  ACC_TABLE_ROW,
  ACC_TABLE_ROW_CURRENT,
  ACC_TABLE_ROW_GROUP_HOVER,
  ACC_TABLE_ROW_HOVER,
  ACC_TABLE_ROW_LANDED,
  ACC_TABLE_ROW_SELECTED,
} from '../../hoverInk.ts';
import { gridLayout, measureAccGrid, type TableColumns } from '../useTableColumns.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = fs.readFileSync(path.resolve(HERE, '../../../../../index.css'), 'utf8');
const block = (name: string) => {
  const start = INDEX_CSS.indexOf(`/* [${name}]`);
  const end = INDEX_CSS.indexOf(`/* [/${name}] */`);
  expect(start, name).toBeGreaterThan(-1);
  expect(end, name).toBeGreaterThan(start);
  return INDEX_CSS.slice(start, end);
};
const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/);

afterEach(cleanup);

const Rows: React.FC<{ second?: React.ComponentProps<typeof DataTableRow> }> = ({ second }) => (
  <table>
    <tbody>
      <DataTableRow id="r1" onClick={() => {}}>
        <DataTableCell>a</DataTableCell>
      </DataTableRow>
      <DataTableRow id="r2" {...second}>
        <DataTableCell>b</DataTableCell>
      </DataTableRow>
    </tbody>
  </table>
);

describe('F6: the whole row is the one highlight', () => {
  it('a DataTableRow that acts is `acc-tr acc-tr-act`, with no square hover fill on the row itself', () => {
    render(<Rows />);
    const row = document.getElementById('r1')!;
    expect(classes(row)).toEqual(expect.arrayContaining(['acc-tr', 'acc-tr-act']));
    expect(row.className).not.toMatch(/hover:bg-|active:bg-|hover:after:|border-b\b/);
  });

  it('a row that does nothing keeps the shape but takes no state layer; a selected or open row holds its fill', () => {
    const { rerender } = render(<Rows second={{ hoverLayer: false }} />);
    expect(classes(document.getElementById('r2'))).toContain('acc-tr');
    expect(classes(document.getElementById('r2'))).not.toContain('acc-tr-act');
    rerender(<Rows second={{ selected: true }} />);
    expect(classes(document.getElementById('r2'))).toContain(ACC_TABLE_ROW_SELECTED);
    expect(document.getElementById('r2')!.getAttribute('aria-selected')).toBe('true');
    rerender(<Rows second={{ current: true }} />);
    expect(classes(document.getElementById('r2'))).toContain(ACC_TABLE_ROW_CURRENT);
  });

  it('the shared row owners name the same classes the CSS paints', () => {
    expect(ACC_TABLE_ROW).toBe('acc-tr');
    expect(ACC_TABLE_ROW_HOVER.split(' ')).toEqual(expect.arrayContaining(['acc-tr', 'acc-tr-act']));
    expect(ACC_TABLE_ROW_LANDED).toBe('acc-tr-landed');
    expect(ACC_TABLE_ROW_GROUP_HOVER.split(' ')).toContain('acc-tr-group');
    const css = block('row highlight');
    // Each cell paints its part on a ::after under its content; the end cells reach 8px past and round the ends.
    expect(css).toContain('.acc-tr > :is(td, th) { position: relative; isolation: isolate; }');
    expect(css).toMatch(/\.acc-tr > :is\(td, th\):first-child::after \{\s*inset-inline-start: -8px;/);
    expect(css).toMatch(/\.acc-tr > :is\(td, th\):last-child::after \{\s*inset-inline-end: -8px;/);
    expect(css).toContain('.acc-tr-act:hover { --acc-tr-layer: var(--sys-color-state-hover); }');
    expect(css).toContain('.acc-tr-act:active { --acc-tr-layer: var(--sys-color-state-pressed); }');
    for (const fill of ['acc-tr-selected', 'acc-tr-current', 'acc-tr-landed']) expect(css).toMatch(new RegExp(`\\.${fill} \\{ --acc-tr-fill: var\\(--sys-color-`));
    // Palette tokens only: no raw color in the row rules.
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it('a target inside a row paints no fill of its own: no state layer, no pill, its own keyboard ring', () => {
    const c = ACC_CELL_ACTION.split(' ');
    expect(ACC_CELL_ACTION).not.toMatch(/hover:bg-|active:bg-|state-layer|rounded-full|bg-lumi/);
    expect(c).toEqual(expect.arrayContaining(['cursor-pointer', 'rounded-small', 'focus-visible:outline-2', 'focus-visible:outline-offset-2']));
  });
});

describe('F7: a lit row hides its hairlines; 48px rows', () => {
  it('names the edge every divider draws on, and a DataTableRow draws the line under it by default', () => {
    expect(TR_DIVIDER_BELOW.split(' ')).toContain('acc-line-below');
    expect(TR_DIVIDER_ABOVE.split(' ')).toContain('acc-line-above');
    expect(DIVIDER_BELOW.split(' ')).toContain('acc-line-below');
    render(<Rows />);
    expect(classes(document.getElementById('r1'))).toContain('acc-line-below');
  });

  it('hides the line under and over a row in every lit state', () => {
    const css = block('row lines');
    const rules = css.split('\n');
    const lit = ['.acc-tr-act:hover', '.acc-tr-act:active', ':focus-visible', '.acc-tr-selected', '.acc-tr-current', '.acc-tr-landed'];
    const own = rules.find((r) => r.startsWith('tr.acc-tr:is(.acc-line-below, .acc-line-above):is('));
    const above = rules.find((r) => r.startsWith('tr.acc-line-below:has(+ tr.acc-tr:is('));
    const tbodyAbove = rules.find((r) => r.startsWith('tbody:has(+ tbody > tr.acc-tr:first-child:is('));
    const below = rules.find((r) => r.startsWith('tr.acc-tr:is(.acc-tr-act:hover') && r.includes('+ tr.acc-line-above'));
    for (const rule of [own, above, tbodyAbove, below]) {
      expect(rule).toBeTruthy();
      for (const state of lit) expect(rule, state).toContain(state);
      expect(rule).toContain('{ background-image: none; }');
    }
    // A group of rows lit by its <tbody>'s hover, and a grid row's line drawn by the block around it.
    expect(css).toContain(':where(tbody:hover) > tr.acc-tr-group { --acc-tr-layer: var(--sys-color-state-hover); }');
    expect(css).toContain('.acc-line-below:has(> .acc-grid-row:last-child:is(:hover, :active, :focus-visible, .acc-grid-row-lit))::before { opacity: 0; }');
    expect(css).toContain('.acc-line-below:has(+ * > .acc-grid-row:first-child:is(:hover, :active, :focus-visible, .acc-grid-row-lit))::before { opacity: 0; }');
    // No nested :has(), which a browser can't read inside another.
    for (const r of rules.filter((l) => l.includes(':has('))) expect(r.match(/:has\(/g)!.length, r).toBe(1);
    expect(ACC_GRID_ROW).toBe('acc-grid-row');
    expect(ACC_GRID_ROW_LIT).toBe('acc-grid-row-lit');
  });

  it('every body cell is 48px, padded 16px as a table cell', () => {
    render(<Rows />);
    for (const td of document.querySelectorAll('td')) expect(classes(td)).toEqual(expect.arrayContaining(['h-12', 'px-4']));
  });

  it('lays a grid out as a table: fitted tracks, the cell padding the fit chose, and content measured without it', () => {
    const fitted = { measuring: false, shown: ['a', 'b'], widths: { a: 120, b: 300 }, pad: 12 } as unknown as TableColumns;
    // Fitted, the root is at least its tracks' width, so it scrolls sideways whole when they pass the room.
    expect(gridLayout(fitted, 2)).toEqual({ tracks: '120px 300px', style: { '--acc-cell-pad': '12px', minWidth: 420 } });
    const measuring = { measuring: true, shown: ['a', 'b'], widths: null, pad: 16 } as unknown as TableColumns;
    expect(gridLayout(measuring, 2)).toEqual({ tracks: 'repeat(2, max-content)', style: { '--acc-cell-pad': '16px' } });
    const root = document.createElement('div');
    const cell = document.createElement('div');
    cell.dataset.col = 'a';
    cell.style.padding = '0 16px';
    cell.getBoundingClientRect = () => ({ width: 100, height: 48, x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 48, toJSON: () => ({}) });
    root.append(cell);
    document.body.append(root);
    expect(measureAccGrid(root)!.content.a).toBe(68);
    root.remove();
    const css = block('row lines');
    expect(css).toContain('.acc-grid-table [data-col] { padding-inline: var(--acc-cell-pad, 16px); }');
    expect(css).toContain('.acc-grid-table [data-col]:first-child { padding-inline-start: 0; }');
    expect(css).toContain('.acc-grid-table [data-col]:last-child { padding-inline-end: 0; }');
  });
});
