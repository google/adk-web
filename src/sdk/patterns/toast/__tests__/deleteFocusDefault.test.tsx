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

// Focus return's default after a confirmed removal: a row deleted through `DeleteConfirmDialog`
// with no `focusAfterRemoval` call still leaves focus on the same control of the row now at its place, not the page.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { press, settle } from '../../../testing/input.ts';
import { Table, actionsColumn } from '../../table/Table.tsx';
import { DeleteConfirmDialog } from '../../../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { SDK_DEMO_TABLE_COL_AGENT, sdkDemoTableMore } from '../../../../copy/sdkTable.ts';
import { SDK_DEMO_ALERT_BODY, SDK_DEMO_ALERT_CONFIRM, SDK_DEMO_ALERT_HEADING } from '../../../../copy/sdkPopups.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);
const ID = 'acc-my-agents';
const moreOf = (name: string) => document.getElementById(`${ID}-${name}-action-more`);
afterEach(cleanup);

const Agents: React.FC<{ initial: readonly string[] }> = ({ initial }) => {
  const [agents, setAgents] = React.useState(initial);
  const [asked, setAsked] = React.useState<string | null>(null);
  return (
    <>
      <Table
        id={ID}
        label={SDK_DEMO_TABLE_COL_AGENT}
        columns={[
          { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (a: string) => a },
          actionsColumn<string>({ id: ID, rowKey: (a) => a, actions: () => [], more: (a) => [{ id: 'delete', label: SDK_DEMO_ALERT_CONFIRM, onSelect: () => setAsked(a) }], moreLabel: sdkDemoTableMore }),
        ]}
        rows={agents}
        rowKey={(a) => a}
      />
      <DeleteConfirmDialog
        open={asked !== null}
        onClose={() => setAsked(null)}
        onConfirm={() => setAgents((list) => list.filter((a) => a !== asked))}
        title={SDK_DEMO_ALERT_HEADING}
        body={SDK_DEMO_ALERT_BODY}
        confirmLabel={SDK_DEMO_ALERT_CONFIRM}
      />
    </>
  );
};

for (const [removed, expected] of [['beta', 'gamma'], ['gamma', 'beta']] as const) {
  it(`with no call, focus goes to the ${expected} row's More after ${removed} is deleted`, async () => {
    render(<ThemeProvider><Agents initial={['alpha', 'beta', 'gamma']} /></ThemeProvider>);
    await settle(run);
    act(() => moreOf(removed)!.focus());
    await key('Enter'); // More opens its menu on Delete
    await settle(run);
    await key('Enter'); // Delete opens the alert dialog on Cancel
    await settle(run);
    await key('Tab');
    await key('Enter'); // confirm
    await run(() => new Promise((resolve) => setTimeout(resolve, 350)));
    await settle(run);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(moreOf(expected));
  });
}
