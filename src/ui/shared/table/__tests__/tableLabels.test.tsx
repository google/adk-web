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

// Guards the table header label weight and color (semi-bold labels, all in the same on-surface color, and no bottom
// border under the header). Every
// shared header labels its columns in Emphasized Body S on-surface, each label's box is its line on the 32px header
// row's top line, a sortable column's cue is its arrow (no pill, no state layer), and no head row draws a line.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DataTableHeaderCell } from '../../../data-display/DataTable.tsx';
import { ScrollX, PageTableHead } from '../../../../platform/shared/PageFrame.tsx';
import { TableHead, useTable, type TableColumn } from '../Table.tsx';
import { LABEL_AGENT, LABEL_NAME, LABEL_STATUS } from '../../../../copy.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA_TABLE = path.resolve(HERE, '../../../data-display/DataTable.tsx');
const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/);

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

/** A header label's type and ink: Emphasized Body S in on-surface, no regular Body S, weight override or muted ink. */
function expectLabelType(el: Element) {
  const c = classes(el);
  expect(c).toContain('body-small-emphasized');
  expect(c).not.toContain('body-small');
  expect(c).not.toContain('font-normal');
  expect(c).toContain('text-ui-on-surface');
  expect(c).not.toContain('text-ui-on-surface-variant');
}

type Row = { name: string; n: number };
const ROWS: Row[] = [
  { name: 'a', n: 1 },
  { name: 'b', n: 2 },
];
const COLUMNS: TableColumn<Row>[] = [
  { key: 'name', label: LABEL_NAME, value: (r) => r.name },
  { key: 'n', label: LABEL_STATUS, numeric: true, value: (r) => r.n, descendingFirst: true },
];
const Harness: React.FC = () => {
  const table = useTable({ id: 'labels', columns: COLUMNS, rows: ROWS, rowKey: (r) => r.name, initialSort: { key: 'name', descending: false } });
  const { tableRef } = table;
  return (
    <table ref={tableRef}>
      <TableHead id="labels" table={table} />
      <tbody>
        {table.rows.map((r) => (
          <tr key={r.name}>
            <td>{r.name}</td>
            <td>{r.n}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

describe('F8: every shared header labels its columns in Emphasized Body S on the header row’s top line', () => {
  it('the shared header cell: 32px, aligned to the top with no padding above, its content one label line tall', () => {
    render(
      <table>
        <thead>
          <tr>
            <DataTableHeaderCell>{LABEL_AGENT}</DataTableHeaderCell>
          </tr>
        </thead>
      </table>,
    );
    const th = document.querySelector('th')!;
    expectLabelType(th);
    for (const c of ['h-8', 'py-0', 'align-top']) expect(classes(th)).toContain(c);
    // Taller controls (a checkbox) centre on the label's line and overhang it.
    expect(classes(th.firstElementChild)).toEqual(expect.arrayContaining(['flex', 'h-[1lh]', 'items-center']));
  });

  it('the shared sortable header: its box is the label’s line, the arrow its cue, no pill or state layer', () => {
    render(<Harness />);
    for (const key of ['name', 'n']) {
      const button = document.getElementById(`labels-sort-${key}`)!;
      expectLabelType(button);
      expect(button.className).not.toMatch(/(^|\s)(-mx-2|px-2|h-7|h-8)(\s|$)/);
      expect(button.className).not.toMatch(/rounded-full|state-hover|state-pressed|ui-state-layer/);
      // The target reaches 4px above and below the line, and keyboard focus rings the target, not the box.
      expect(button.className).toMatch(/before:-inset-y-1/);
      expect(button.className).toMatch(/focus-visible:before:outline-2/);
      expect(button.closest('th')!.className).toMatch(/(^|\s)align-top(\s|$)/);
      expect(button.querySelector('[data-sort-arrow]')!.textContent).toBe('arrow_upward');
    }
    // The sorted column names its order on the cell; the other sortable one says none.
    expect(document.getElementById('labels-sort-name')!.closest('th')!.getAttribute('aria-sort')).toBe('ascending');
    expect(document.getElementById('labels-sort-n')!.closest('th')!.getAttribute('aria-sort')).toBe('none');
  });

  it('the old ADK head row takes the same type through the shared cell', () => {
    render(
      <table>
        <PageTableHead columns={[LABEL_NAME, LABEL_STATUS]} />
      </table>,
    );
    for (const th of document.querySelectorAll('th')) expectLabelType(th);
  });

  it('the page table scroller keeps 8px above and below the table, so a label’s ring never clips', () => {
    const { container } = render(
      <ScrollX>
        <table />
      </ScrollX>,
    );
    const frame = container.firstElementChild!;
    expect(classes(frame)).toEqual(expect.arrayContaining(['-mx-2', '-my-2']));
    expect(classes(frame.firstElementChild)).toEqual(expect.arrayContaining(['px-2', 'py-2']));
  });

  it('the resize grip’s box is the label’s line', () => {
    const handle = fs.readFileSync(path.resolve(HERE, '../ColumnResizeHandle.tsx'), 'utf8');
    expect(handle).toMatch(/items-start justify-center/);
    expect(handle).toMatch(/flex h-\[1lh\] items-center/);
  });

  it('the one `<th>` owner: Emphasized Body S, on-surface by default, no muted ink or hover ink change', () => {
    const src = fs.readFileSync(DATA_TABLE, 'utf8');
    const th = src.slice(src.indexOf('export const DataTableHeaderCell'), src.indexOf('DataTableHeaderCell.displayName'));
    expect(th).toMatch(/'h-8 px-4 py-0 align-top body-small-emphasized'/);
    expect(th).not.toMatch(/font-normal|body-small font|body-small'/);
    expect(th).toMatch(/!hasInk\(className\) && 'text-ui-on-surface'/);
    expect(th).not.toMatch(/text-ui-on-surface-variant|hover:text-/);
  });
});
