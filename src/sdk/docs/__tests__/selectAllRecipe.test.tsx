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

// Drives the "Row selection" recipe of `patterns-table.md` (the r3-d diagnostic, cause 2): a labeled Select all in
// `selection.actions` picks every row by pointer and by keyboard, and Control+A on the wrapper does the same. The
// component below is the page's example, kept in step with it by hand; `docsExamples.test.ts` proves the page's copy
// compiles.
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { pointer, press, settle, type StepRunner } from '../../testing/input.ts';
import { Table } from '../../patterns/table/Table.tsx';
import { useSelection } from '../../react/useSelection.ts';
import { ACC_TABLE_SELECTION } from '../../core/selection/selection.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { SDK_DEMO_TABLE_COL_AGENT, SDK_DEMO_TABLE_PAUSE, SDK_DEMO_TABLE_SELECTION_SECTION } from '../../../copy/sdkTable.ts';
import { SDK_DEMO_SELECTION_CLEAR, SDK_DEMO_SELECTION_SELECT_ALL, sdkDemoSelectRow, sdkSelectionCount } from '../../../copy/sdkSelection.ts';

const AgentsToPause: React.FC<{ agents: readonly { name: string }[]; onPause: (names: readonly string[]) => void }> = ({ agents, onPause }) => {
  const rows = useSelection({ ...ACC_TABLE_SELECTION, order: agents.map((a) => a.name) });
  return (
    <div onKeyDown={rows.onKeyDown}>
      <Table
        id="acc-agents-pick"
        title={SDK_DEMO_TABLE_SELECTION_SECTION}
        columns={[{ key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name }]}
        rows={agents}
        rowKey={(a) => a.name}
        selection={{
          rows,
          label: (a) => sdkDemoSelectRow(a.name),
          countLabel: sdkSelectionCount,
          clearLabel: SDK_DEMO_SELECTION_CLEAR,
          actions: (
            <>
              <Button
                id="acc-agents-pick-all"
                variant="on-surface"
                size="ui-small"
                onClick={(e) => rows.selection.selectAll({ reason: 'select-all', event: e.nativeEvent })}
              >
                {SDK_DEMO_SELECTION_SELECT_ALL}
              </Button>
              <Button
                id="acc-agents-pick-pause"
                variant="on-surface"
                size="ui-small"
                onClick={() => {
                  onPause(rows.selection.selectedKeys());
                  rows.clear();
                }}
              >
                {SDK_DEMO_TABLE_PAUSE}
              </Button>
            </>
          ),
        }}
      />
    </div>
  );
};

const AGENTS = [{ name: 'invoice_matcher' }, { name: 'refund_triage' }, { name: 'contract_reader' }];
const run: StepRunner = (step) => act(step);
const box = (name: string) => screen.getByRole('checkbox', { name: sdkDemoSelectRow(name) });
const checked = () => AGENTS.filter((a) => box(a.name).getAttribute('aria-checked') === 'true' || (box(a.name) as HTMLInputElement).checked).map((a) => a.name);

afterEach(cleanup);

describe('patterns-table.md: Select all in the selection row', () => {
  it('shows a labeled Select all once a row is picked, and a pointer press picks every row', async () => {
    const paused: string[][] = [];
    render(<AgentsToPause agents={AGENTS} onPause={(names) => paused.push([...names])} />);
    expect(screen.queryByRole('button', { name: SDK_DEMO_SELECTION_SELECT_ALL })).toBeNull();
    await pointer(box('refund_triage'), {}, run);
    await settle(run);
    expect(checked()).toEqual(['refund_triage']);
    await pointer(screen.getByRole('button', { name: SDK_DEMO_SELECTION_SELECT_ALL }), {}, run);
    await settle(run);
    expect(checked()).toEqual(AGENTS.map((a) => a.name));
    await pointer(screen.getByRole('button', { name: SDK_DEMO_TABLE_PAUSE }), {}, run);
    await settle(run);
    expect(paused).toHaveLength(1);
    expect([...paused[0]].sort()).toEqual(AGENTS.map((a) => a.name).sort());
    expect(checked()).toEqual([]);
  });

  it('Select all works from the keyboard, and Control+A is its shortcut', async () => {
    render(<AgentsToPause agents={AGENTS} onPause={() => {}} />);
    box('invoice_matcher').focus();
    await press(document, ' ', run);
    await settle(run);
    expect(checked()).toEqual(['invoice_matcher']);
    screen.getByRole('button', { name: SDK_DEMO_SELECTION_SELECT_ALL }).focus();
    await press(document, 'Enter', run);
    await settle(run);
    expect(checked()).toEqual(AGENTS.map((a) => a.name));
    await press(document, 'Escape', run);
    await settle(run);
    expect(checked()).toEqual([]);
    box('contract_reader').focus();
    await press(document, 'Control+a', run);
    await settle(run);
    expect(checked()).toEqual(AGENTS.map((a) => a.name));
  });
});
