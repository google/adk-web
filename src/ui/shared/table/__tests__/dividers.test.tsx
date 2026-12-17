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

// Guards the table divider alignment (dividers and units line up with the content). Text and dividers sit on the content edges; a table's lines run only
// between two body rows: none under the header row, none under the last row. Every shared table divider goes through
// one owner (`foundation/Divider.tsx`: DIVIDER_BELOW/ABOVE on blocks, TR_DIVIDER_BELOW/ABOVE on table rows), and a table
// row draws its line with its own background, since a `::before` on a `<tr>` adds a column.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DataTableRow } from '../../../data-display/DataTable.tsx';
import { DIVIDER_ABOVE, DIVIDER_BELOW, TABLE_FLUSH_ENDS, TR_DIVIDER_ABOVE, TR_DIVIDER_BELOW } from '../../../foundation/Divider.tsx';
import { PageLoading, ScrollX, PageTableHead } from '../../../../platform/shared/PageFrame.tsx';
import { TableHead, type Table } from '../Table.tsx';
import { ADK_PAGE_LOADING, LABEL_NAME } from '../../../../copy.ts';

afterEach(cleanup);

/** A class string that draws a hairline: a top or bottom border, a divider owner, or a background line. */
const drawsLine = (c: string) => /(?:^|\s)border-[tby](?:\s|$)|acc-line-|background-image|before:h-px/.test(c);

describe('Dividers line up with the content', () => {
  it('names one owner per edge: a block’s ::before, a table row’s own background', () => {
    for (const d of [DIVIDER_BELOW, DIVIDER_ABOVE]) {
      expect(d.split(' ')).toEqual(expect.arrayContaining(['relative', 'before:absolute', 'before:inset-x-0', 'before:h-px', 'before:bg-ui-on-surface-low']));
    }
    expect(DIVIDER_BELOW).toContain('before:bottom-0');
    expect(DIVIDER_ABOVE).toContain('before:top-0');
    for (const d of [TR_DIVIDER_BELOW, TR_DIVIDER_ABOVE]) {
      expect(d).toContain('[background-image:linear-gradient(var(--sys-color-on-surface-low),var(--sys-color-on-surface-low))]');
      expect(d).not.toMatch(/before:/);
    }
  });

  it('a table row draws its line with its own background; `divider={false}` draws none', () => {
    const { container, rerender } = render(
      <table>
        <tbody>
          <DataTableRow>
            <td />
          </DataTableRow>
        </tbody>
      </table>,
    );
    const row = () => container.querySelector('tr')!;
    expect(row().className).toContain(TR_DIVIDER_BELOW);
    expect(row().className).not.toMatch(/(?:^|\s)border-b(?:\s|$)|before:/);
    rerender(
      <table>
        <tbody>
          <DataTableRow divider={false}>
            <td />
          </DataTableRow>
        </tbody>
      </table>,
    );
    expect(row().className).not.toContain('background-image');
    expect(row().className).not.toContain('acc-line-below');
  });

  it('a table’s lines run only between two body rows: the row owners skip the table’s last row and first row', () => {
    // The last <tbody>'s last row, so a table that gives each row its own <tbody> keeps the lines between.
    expect(TR_DIVIDER_BELOW).toContain('[tbody:last-of-type>&:last-child]:[background-image:none]');
    expect(TR_DIVIDER_ABOVE).toContain('[tbody:first-of-type>&:first-child]:[background-image:none]');
  });

  it('the shared head rows draw no line under the column labels', () => {
    const table = { columns: [{ key: 'name', label: LABEL_NAME }] } as unknown as Table<unknown>;
    for (const head of [<TableHead key="acc" id="t" table={table} />, <PageTableHead key="adk" columns={[LABEL_NAME]} />]) {
      const { container, unmount } = render(<table>{head}</table>);
      expect(drawsLine(container.querySelector('thead > tr')!.className)).toBe(false);
      unmount();
    }
  });

  it('the page table scroller keeps its rows on the column, end cells flush', () => {
    const { container } = render(
      <ScrollX>
        <table />
      </ScrollX>,
    );
    const frame = container.firstElementChild as HTMLElement;
    const scroller = frame.firstElementChild as HTMLElement;
    // The scroller pads 8px (so a row's fill and a checkbox's target can overhang without a clip) and the frame takes
    // them back.
    expect(frame.className).toContain('-mx-2');
    expect(frame.className).not.toContain('-mx-4');
    expect(scroller.className).toContain('px-2');
    expect(scroller.className).toContain('[&>table>*>tr>*:first-child]:!pl-0');
    expect(scroller.className).toContain('[&>table>*>tr>*:last-child]:!pr-0');
    expect(TABLE_FLUSH_ENDS).toBe('[&>*>tr>*:first-child]:!pl-0 [&>*>tr>*:last-child]:!pr-0');
  });

  it('the loading rows are the table\'s rows, with lines only between them (`[skeleton bones]`)', () => {
    const { container } = render(<PageLoading id="loading" shape="table" table={{ columns: [{ key: 'name', label: LABEL_NAME }] }} label={ADK_PAGE_LOADING} nested />);
    const rows = [...container.querySelectorAll('[data-table-skeleton-rows] > tr')];
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.className.includes(TR_DIVIDER_BELOW))).toEqual([true, true, false]);
    for (const r of rows) expect(r.className).not.toMatch(/(?:^|\s)border-b(?:\s|$)/);
  });
});
