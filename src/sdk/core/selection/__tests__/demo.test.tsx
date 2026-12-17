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

// The selection demo (dom project): ACC's table selection on the kit Checkbox and SelectionRow, the APG grid rule set
// on the cell range grid, and the lasso surface.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { press } from '../../../testing/input.ts';
import { demo } from '../../../gallery/demos/selection.demo.tsx';

afterEach(cleanup);

const run = (step: () => Promise<void>) => act(step);
const Demo = demo.Component;

describe('selection demo', () => {
  it('registers as a behavior demo of the selection family', () => {
    expect(demo).toMatchObject({ id: 'selection', kind: 'behavior', family: 'selection' });
    expect(demo.helpers).toEqual(expect.arrayContaining(['createSelection', 'createLasso', 'createCellRange']));
  });

  it('ACC table selection: a checked row shows the bulk band, Shift+click ranges, Escape clears', async () => {
    const { container } = render(<Demo />);
    // On the table owner, with no select-all box in its header (lead default, review wave4-xfamily XJ-12).
    const table = container.querySelector('[data-sdk-pattern="table"] table')!;
    expect(table).not.toBeNull();
    expect(table.querySelector('thead input[type="checkbox"]')).toBeNull();
    const box = (name: string) => screen.getByLabelText(`Select ${name}`) as HTMLInputElement;
    expect(container.querySelector('#sdk-selection-demo-bulk')).toBeNull();
    fireEvent.click(box('Billing agent'));
    expect(screen.getByRole('toolbar', { name: '1 selected' })).toBeTruthy();
    fireEvent.click(box('Refunds agent'), { shiftKey: true });
    expect(screen.getByRole('toolbar', { name: '4 selected' })).toBeTruthy();
    expect(box('Search agent').disabled).toBe(true); // the locked row
    fireEvent.keyDown(box('Refunds agent'), { key: 'Escape' });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(screen.queryByRole('toolbar', { name: /selected/ })).toBeNull();
  });

  it('a labeled Select all in the selection row picks every shown row that can be picked (XJ-12)', () => {
    render(<Demo />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide paused agents' }));
    fireEvent.click(screen.getByLabelText('Select Billing agent'));
    const all = screen.getByRole('button', { name: 'Select all shown agents' });
    expect(all.closest('[role="toolbar"]')).not.toBeNull();
    fireEvent.click(all);
    const shown = screen.getAllByRole('checkbox').filter((b) => !(b as HTMLInputElement).disabled);
    expect(shown.every((b) => (b as HTMLInputElement).checked)).toBe(true);
    expect((screen.getByLabelText('Select Search agent') as HTMLInputElement).checked).toBe(false); // the locked row
    expect(screen.getByRole('toolbar', { name: `${shown.length} selected` })).toBeTruthy();
  });

  it('picks a filter hides stay picked and are counted in the band', () => {
    render(<Demo />);
    fireEvent.click(screen.getByLabelText('Select Catalog agent'));
    fireEvent.click(screen.getByLabelText('Select Billing agent'));
    fireEvent.click(screen.getByRole('button', { name: 'Hide paused agents' }));
    expect(screen.getByRole('toolbar', { name: '2 selected' })).toBeTruthy();
    expect(screen.getByText('1 hidden by filters')).toBeTruthy();
  });

  it('the cell range grid passes the APG grid rule set', async () => {
    const { container } = render(<Demo />);
    const grid = container.querySelector('[role="grid"]') as HTMLElement;
    const report = await checkPattern(grid, 'grid', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('the grid marks every cell selected or not, and Shift+ArrowRight selects two cells', async () => {
    const { container } = render(<Demo />);
    const grid = container.querySelector('[role="grid"]') as HTMLElement;
    expect(grid.getAttribute('aria-multiselectable')).toBe('true');
    const cells = [...grid.querySelectorAll('[role="gridcell"]')];
    expect(cells.every((cell) => ['true', 'false'].includes(cell.getAttribute('aria-selected') ?? ''))).toBe(true);
    await run(async () => (cells[0] as HTMLElement).focus());
    await press(document, 'Shift+ArrowRight', run);
    expect(grid.querySelectorAll('[aria-selected="true"]').length).toBe(2);
    expect(screen.getByText('Range: 1 row by 2 columns')).toBeTruthy();
    await press(document, 'Escape', run);
    expect(grid.querySelectorAll('[aria-selected="true"]').length).toBe(0);
  });

  it('lasso tiles also select from the keys (aria-pressed), so the rectangle is never the only way', () => {
    render(<Demo />);
    const tile = screen.getByRole('button', { name: 'Planner' });
    fireEvent.click(tile);
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Lasso: 1 shape selected')).toBeTruthy();
  });
});
