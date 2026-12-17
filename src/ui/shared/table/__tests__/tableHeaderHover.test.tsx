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

// Guards header hover actions: hovering or focusing any table header reveals all its icons and actions,
// and pressing anywhere in a sortable header cell outside its nested controls sorts the column once.
import path from 'node:path';
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../Table.tsx';
import { ColumnResizeHandle } from '../ColumnResizeHandle.tsx';
import type { HeaderFilterSpec } from '../HeaderFilter.tsx';
import { EventsTab } from '../../../../features/playground/canvas/EventsTab.tsx';
import { LogsTable } from '../../../../features/deployments/logs/logRows.tsx';
import type { AdkEvent, LogEntry } from '../../../../platform/core/adkTypes.ts';
import { ACC_DEP_LOGS_TABLE_ARIA, ACC_HV2_ATTENTION_COL_ACTIONS, LABEL_NAME, LABEL_STATUS } from '../../../../copy.ts';

const CC_ROOT = SRC;
const DATA_TABLE = path.join(SRC, 'ui/data-display/DataTable.tsx');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

interface SampleRow {
  id: string;
  name: string;
  status: 'open' | 'closed';
}

const SAMPLE_ROWS: SampleRow[] = [
  { id: '2', name: 'bravo', status: 'open' },
  { id: '1', name: 'alpha', status: 'closed' },
];

const SampleTable: React.FC = () => {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const filter: HeaderFilterSpec = {
    id: 'h-status',
    label: LABEL_STATUS,
    options: [
      { id: 'open', label: 'Open', count: 1 },
      { id: 'closed', label: 'Closed', count: 1 },
    ],
    picked,
    onChange: setPicked,
  };
  const columns: TableColumn<SampleRow>[] = [
    { key: 'name', label: LABEL_NAME, value: (r) => r.name, shrink: true },
    { key: 'status', label: LABEL_STATUS, value: (r) => r.status, filter },
    { key: 'actions', label: ACC_HV2_ATTENTION_COL_ACTIONS, fixed: true },
  ];
  const rows = picked.size ? SAMPLE_ROWS.filter((r) => picked.has(r.status)) : SAMPLE_ROWS;
  const table = useTable({ id: 'hover-head', columns, rows, rowKey: (r) => r.id, initialSort: null, measureRows: SAMPLE_ROWS });
  const { tableRef } = table;
  return (
    <table ref={tableRef} {...tableLayout(table.widths)}>
      <ColGroup columns={table.widths} />
      <TableHead id="hover-head" table={table} />
      <tbody>
        {table.rows.map((r) => (
          <tr key={r.id} data-row={r.id}>
            <td>{r.name}</td>
            <td>{r.status}</td>
            <td />
          </tr>
        ))}
      </tbody>
    </table>
  );
};

describe('[header hover actions] hovering any table header reveals all its icons and actions', () => {
  it('census: DataTableHeaderCell is the one <th> owner and carries group/th, and every grid columnheader carries group/th', () => {
    const dataTable = readSource(DATA_TABLE);
    const thOwner = dataTable.slice(dataTable.indexOf('export const DataTableHeaderCell'), dataTable.indexOf('DataTableHeaderCell.displayName'));
    expect(thOwner).toMatch(/\bgroup\/th\b/);

    const files = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/, skipDirs: ['__tests__'], tests: true });
    const rawTh: string[] = [];
    const gridOffenders: string[] = [];
    let gridCells = 0;

    function spanTags(src: string): string[] {
      const out: string[] = [];
      for (const m of src.matchAll(/<span\b/g)) {
        let depth = 0;
        let i = m.index! + m[0].length;
        for (; i < src.length; i++) {
          const c = src[i];
          if (c === '{') depth++;
          else if (c === '}') depth--;
          else if (c === '>' && depth === 0) break;
        }
        out.push(src.slice(m.index!, i + 1));
      }
      return out;
    }

    const PRE_PORT_RAW_TH = new Set(['features/evals/experiments/ExperimentResults.tsx']);
    for (const file of files) {
      const rel = path.relative(CC_ROOT, file);
      const src = readSource(file);
      if (/<th\b/.test(src) && !PRE_PORT_RAW_TH.has(rel)) rawTh.push(rel);
      for (const tag of spanTags(src)) {
        if (!/\brole="columnheader"/.test(tag)) continue;
        gridCells++;
        if (!/\bgroup\/th\b/.test(tag)) gridOffenders.push(path.relative(CC_ROOT, file));
      }
    }
    expect(rawTh).toEqual([]);
    expect(gridCells).toBeGreaterThanOrEqual(2);
    expect(gridOffenders).toEqual([]);
  });

  it('reveals sort arrow, filter funnel and resize grip together on group-hover/th and group-has-[:focus-visible]/th with no hover delay', () => {
    render(<SampleTable />);
    const nameTh = document.querySelector<HTMLElement>('th[data-col="name"]')!;
    const statusTh = document.querySelector<HTMLElement>('th[data-col="status"]')!;
    const actionsTh = document.querySelector<HTMLElement>('th[data-col="actions"]')!;

    for (const th of [nameTh, statusTh, actionsTh]) expect(th.className).toMatch(/\bgroup\/th\b/);
    expect(nameTh.className).toContain('cursor-pointer');
    expect(statusTh.className).toContain('cursor-pointer');
    expect(actionsTh.className).not.toContain('cursor-pointer');

    const sortArrow = statusTh.querySelector<HTMLElement>('[data-sort-arrow]')!;
    const funnel = document.getElementById('hover-head-filter-status')!;
    expect(sortArrow.className).toMatch(/group-hover\/th:opacity-100/);
    expect(sortArrow.className).toMatch(/group-has-\[:focus-visible\]\/th:opacity-100/);
    expect(funnel.className).toMatch(/group-hover\/th:opacity-100/);
    expect(funnel.className).toMatch(/group-has-\[:focus-visible\]\/th:opacity-100/);

    const { container } = render(
      <ColumnResizeHandle
        id="r"
        column="Name"
        handle={{ key: 'name', width: 160, min: 72, max: 320, start: () => {}, drag: () => {}, end: () => {}, step: () => {}, fit: () => {} }}
      />,
    );
    const grip = container.querySelector<HTMLElement>('[data-col-resize] span > span')!;
    expect(grip.className).toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(grip.className).toMatch(/group-hover\/th:opacity-100/);
    expect(grip.className).toMatch(/group-has-\[:focus-visible\]\/th:opacity-100/);
    expect(grip.className).toMatch(/duration-short3/);
    expect(grip.className).not.toMatch(/delay-150/);
  });

  it('pressing a sortable header cell outside its nested controls sorts once; pressing its funnel, menu or resize edge never sorts', async () => {
    render(<SampleTable />);
    const statusTh = document.querySelector<HTMLElement>('th[data-col="status"]')!;
    const actionsTh = document.querySelector<HTMLElement>('th[data-col="actions"]')!;
    expect(statusTh.getAttribute('aria-sort')).toBe('none');

    fireEvent.click(statusTh);
    expect(statusTh.getAttribute('aria-sort')).toBe('ascending');
    expect([...document.querySelectorAll<HTMLElement>('[data-row]')].map((r) => r.dataset.row)).toEqual(['1', '2']);

    fireEvent.click(statusTh.firstElementChild!);
    expect(statusTh.getAttribute('aria-sort')).toBe('descending');

    fireEvent.click(document.getElementById('hover-head-sort-status')!);
    expect(statusTh.getAttribute('aria-sort')).toBe('none');

    const funnel = document.getElementById('hover-head-filter-status')!;
    fireEvent.click(funnel);
    expect(statusTh.getAttribute('aria-sort')).toBe('none');
    const option = await screen.findByRole('menuitemcheckbox', { name: /^Open/ });
    fireEvent.click(option);
    expect(statusTh.getAttribute('aria-sort')).toBe('none');
    expect([...document.querySelectorAll<HTMLElement>('[data-row]')].map((r) => r.dataset.row)).toEqual(['2']);

    expect(actionsTh.getAttribute('aria-sort')).toBeNull();
    fireEvent.click(actionsTh);
    expect(actionsTh.getAttribute('aria-sort')).toBeNull();
  });

  it('applies the same group/th and cell-wide sort press to the Events grid and the Logs table', () => {
    const events: AdkEvent[] = ['e1', 'e2'].map((id, i) => ({
      id,
      author: i === 0 ? 'user' : 'billing_assistant',
      timestamp: 1_790_000_000 + i,
      content: { role: i === 0 ? 'user' : 'model', parts: [{ text: `Event ${id}` }] },
    }));
    const { unmount } = render(<EventsTab events={events} selectedId="e2" onSelect={() => {}} />);
    const authorHead = document.querySelector<HTMLElement>('[role="columnheader"][data-col="author"]')!;
    expect(authorHead.className).toMatch(/\bgroup\/th\b/);
    expect(authorHead.className).toContain('cursor-pointer');
    expect(authorHead.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(authorHead);
    expect(authorHead.getAttribute('aria-sort')).toBe('ascending');
    unmount();

    // The Logs tab is the shared table now: its head cells are DataTableHeaderCell's <th>.
    const entries: LogEntry[] = [
      { id: 'l1', timestamp: '2026-11-12T00:00:00Z', severity: 'INFO', message: 'ok', log: 'stdout' },
      { id: 'l2', timestamp: '2026-11-12T00:01:00Z', severity: 'ERROR', message: 'boom', log: 'stderr' },
    ];
    render(<LogsTable id="logs-hover" label={ACC_DEP_LOGS_TABLE_ARIA} entries={entries} />);
    const sevHead = document.querySelector<HTMLElement>('th[data-col="severity"]')!;
    expect(sevHead.className).toMatch(/\bgroup\/th\b/);
    expect(sevHead.className).toContain('cursor-pointer');
    expect(sevHead.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(sevHead);
    expect(sevHead.getAttribute('aria-sort')).toBe('descending');
  });
});
