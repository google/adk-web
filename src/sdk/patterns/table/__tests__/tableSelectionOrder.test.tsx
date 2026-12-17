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

// The table pattern gives its selection the shown order: the caller makes the
// selection with its own list order, the table sorts inside itself, and a Shift range, Control+A and the selection
// row's count follow the rows as drawn, with no new code at the caller.
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pointer, press, settle } from '../../../testing/input.ts';
import { useSelection } from '../../../react/useSelection.ts';
import { ACC_TABLE_SELECTION } from '../../../core/selection/selection.ts';
import { Table, type TablePatternColumn } from '../Table.tsx';
import { SDK_DEMO_TABLE_COL_AGENT } from '../../../../copy/sdkTable.ts';
import { SDK_DEMO_SELECTION_CLEAR, SDK_DEMO_SELECTION_SELECT_ALL, sdkDemoSelectRow, sdkSelectionCount } from '../../../../copy/sdkSelection.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);
const ID = 'w5-pick';

type Row = { name: string };
/** The caller's list order: not A to Z, so a sort by name changes the shown order. */
const LIST: readonly Row[] = ['delta', 'alpha', 'foxtrot', 'charlie', 'echo', 'bravo'].map((name) => ({ name }));
const rowKey = (r: Row) => r.name;
const columns: TablePatternColumn<Row>[] = [{ key: 'name', label: SDK_DEMO_TABLE_COL_AGENT, value: (r) => r.name, cell: (r) => r.name }];

/** A caller as `patterns-table.md` writes it: the selection over its own list order, Control+A on the wrapper. */
const Picker: React.FC<{ rows?: readonly Row[]; measureRows?: readonly Row[] }> = ({ rows = LIST, measureRows }) => {
  const selection = useSelection({ ...ACC_TABLE_SELECTION, order: LIST.map(rowKey) });
  const value = Array.isArray(selection.value) ? (selection.value as readonly string[]) : [];
  return (
    <div onKeyDown={selection.onKeyDown}>
      <span id={`${ID}-value`} hidden>
        {JSON.stringify(value)}
      </span>
      <Table
        id={ID}
        title={SDK_DEMO_TABLE_COL_AGENT}
        columns={columns}
        rows={rows}
        measureRows={measureRows}
        rowKey={rowKey}
        resize={false}
        selection={{
          rows: selection,
          label: (r) => sdkDemoSelectRow(r.name),
          countLabel: sdkSelectionCount,
          clearLabel: SDK_DEMO_SELECTION_CLEAR,
          actions: (
            <button id={`${ID}-all`} type="button" onClick={(e) => selection.selection.selectAll({ reason: 'select-all', event: e.nativeEvent })}>
              {SDK_DEMO_SELECTION_SELECT_ALL}
            </button>
          ),
        }}
      />
    </div>
  );
};

const box = (name: string) => screen.getByRole('checkbox', { name: sdkDemoSelectRow(name) });
const shown = () => [...document.querySelectorAll(`#${ID}-table tbody tr`)].map((tr) => tr.id.replace(`${ID}-row-`, ''));
const sortByName = async () => {
  await pointer(document.getElementById(`${ID}-table-sort-name`)!, {}, run);
};
/** The selection's value, every picked key, drawn or not. */
const picked = (): string[] => JSON.parse(document.getElementById(`${ID}-value`)!.textContent ?? '[]');
const countText = () => document.getElementById(`${ID}-bulk`)?.textContent ?? '';

beforeEach(() => {
  window.sessionStorage.clear();
});
afterEach(cleanup);

describe('table pattern selection follows the shown order', () => {
  it('a Shift range after a sort picks the rows drawn between the two presses', async () => {
    render(
      <ThemeProvider>
        <Picker />
      </ThemeProvider>,
    );
    await settle(run);
    await sortByName();
    expect(shown()).toEqual(['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']);
    // Row 2, then Shift+row 5, as drawn.
    await pointer(box('bravo'), {}, run);
    await pointer(box('echo'), { shiftKey: true }, run);
    expect(picked().sort()).toEqual(['bravo', 'charlie', 'delta', 'echo']);
    expect(countText()).toContain(sdkSelectionCount(4));
    expect(document.getElementById(`${ID}-row-charlie`)!.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById(`${ID}-row-foxtrot`)!.getAttribute('aria-selected')).toBe('false');
  });

  it('a range follows a sort the person reverses after the anchor was set', async () => {
    render(
      <ThemeProvider>
        <Picker />
      </ThemeProvider>,
    );
    await settle(run);
    await sortByName();
    await pointer(box('foxtrot'), {}, run);
    // Z to A: foxtrot, echo, delta, charlie, bravo, alpha.
    await sortByName();
    expect(shown()).toEqual(['foxtrot', 'echo', 'delta', 'charlie', 'bravo', 'alpha']);
    await pointer(box('delta'), { shiftKey: true }, run);
    expect(picked().sort()).toEqual(['delta', 'echo', 'foxtrot']);
  });

  it('with no sort a range follows the list order, as before', async () => {
    render(
      <ThemeProvider>
        <Picker />
      </ThemeProvider>,
    );
    await settle(run);
    expect(shown()).toEqual(LIST.map(rowKey));
    await pointer(box('alpha'), {}, run);
    await pointer(box('echo'), { shiftKey: true }, run);
    expect(picked().sort()).toEqual(['alpha', 'charlie', 'echo', 'foxtrot']);
    expect(countText()).toContain(sdkSelectionCount(4));
  });

  it('Control+A picks the rows drawn, and the selection row counts them', async () => {
    // The caller filtered foxtrot out of the rows but passed every key as `order` (and as `measureRows`, which the
    // measuring pass draws: those rows never join the shown order).
    render(
      <ThemeProvider>
        <Picker rows={LIST.filter((r) => r.name !== 'foxtrot')} measureRows={LIST} />
      </ThemeProvider>,
    );
    await settle(run);
    await sortByName();
    act(() => box('alpha').focus());
    await press(document, 'Control+a', run);
    expect(picked().sort()).toEqual(['alpha', 'bravo', 'charlie', 'delta', 'echo']);
    expect(countText()).toContain(sdkSelectionCount(5));
    // Control+A again clears the rows drawn.
    await press(document, 'Control+a', run);
    expect(picked()).toEqual([]);
  });

  it('a labeled Select all that calls the owner picks the rows drawn, not every key of `order`', async () => {
    render(
      <ThemeProvider>
        <Picker rows={LIST.filter((r) => r.name !== 'delta' && r.name !== 'echo')} />
      </ThemeProvider>,
    );
    await settle(run);
    await pointer(box('alpha'), {}, run);
    await pointer(document.getElementById(`${ID}-all`)!, {}, run);
    expect(picked().sort()).toEqual(['alpha', 'bravo', 'charlie', 'foxtrot']);
    expect(countText()).toContain(sdkSelectionCount(4));
  });
});
