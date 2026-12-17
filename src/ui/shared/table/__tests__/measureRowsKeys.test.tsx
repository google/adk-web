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

// While a table measures, `useTable` draws its rows plus the measured rows it does not show. A host may build the two
// lists as separate objects for the same rows (the Fleet group page's Extension rows flatten twice), so the merge goes
// by `rowKey`: a row is never drawn twice, and no two children share a React key.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useTable, tableLayout, ColGroup, type TableColumn } from '../Table.tsx';

afterEach(cleanup);

interface Row {
  id: string;
  name: string;
}

const make = (): Row[] => [
  { id: 'a', name: 'alpha' },
  { id: 'b', name: 'beta' },
  { id: 'c', name: 'gamma' },
];

const Probe: React.FC<{ onRows: (ids: string[]) => void }> = ({ onRows }) => {
  const columns: TableColumn<Row>[] = [{ key: 'name', label: 'Name', value: (r: Row) => r.name }];
  // Shown and measured rows are equal by key and different by identity, as a host that builds them twice.
  const shown = make().slice(0, 2);
  const measured = make();
  const table = useTable({ id: 'm', columns, rows: shown, measureRows: measured, rowKey: (r) => r.id, initialSort: null, resize: false });
  const { tableRef } = table;
  const ids = table.rows.map((r) => r.id);
  // After every commit, the measuring pass included.
  React.useLayoutEffect(() => {
    onRows(ids);
  });
  return (
    <table ref={tableRef} {...tableLayout(table.widths)}>
      <ColGroup columns={table.widths} />
      <tbody>
        {table.rows.map((r) => (
          <tr key={r.id}>
            <td>{r.name}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

describe('useTable measure rows', () => {
  it('draws each row once while it measures, keyed by rowKey rather than object identity', () => {
    const seen: string[][] = [];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Probe onRows={(ids) => seen.push(ids)} />);
    const duplicateKey = error.mock.calls.some((args) => String(args[0]).includes('same key'));
    error.mockRestore();
    for (const ids of seen) expect(new Set(ids).size).toBe(ids.length);
    expect(seen.some((ids) => ids.includes('c'))).toBe(true);
    expect(duplicateKey).toBe(false);
  });
});
