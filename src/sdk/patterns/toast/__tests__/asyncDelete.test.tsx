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

// A delete that waits on the hub, with focusAfterRemoval called before the await (inside the
// confirm's onConfirm) or after it. Both reach the neighbor's More with no timer in the caller.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { press, settle } from '../../../testing/input.ts';
import { Table, actionsColumn } from '../../table/Table.tsx';
import { focusAfterRemoval, removeForUndo } from '../../toast/removeForUndo.ts';
import { DeleteConfirmDialog } from '../../../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);
afterEach(cleanup);
// Test fixtures, not product copy.
const T = { agents: 'Agents', agent: 'Agent', remove: 'Delete', title: 'Delete?', body: 'b' };
const DEL = 'acc-my-agents';
const moreOf = (name: string) => document.getElementById(`${DEL}-${name}-action-more`);

/** `when`: 'after-await' (the docs: call after the update that removes the row) or 'in-confirm' (the agent's order). */
const Async: React.FC<{ when: 'after-await' | 'in-confirm' }> = ({ when }) => {
  const [agents, setAgents] = React.useState([{ name: 'alpha' }, { name: 'beta' }, { name: 'gamma' }]);
  const [asked, setAsked] = React.useState<string | null>(null);
  const confirm = async () => {
    if (asked === null) return;
    const name = asked;
    const next = removeForUndo(agents, (a) => a.name, name)?.neighbor ?? null;
    if (when === 'in-confirm') focusAfterRemoval(() => (next ? moreOf(next.name) : null));
    await new Promise((r) => setTimeout(r, 40)); // the hub call
    setAgents((list) => list.filter((a) => a.name !== name));
    if (when === 'after-await') focusAfterRemoval(() => (next ? moreOf(next.name) : null));
  };
  return (
    <>
      <Table
        id={DEL}
        label={T.agents}
        columns={[
          { key: 'agent', label: T.agent, cell: (a: { name: string }) => a.name },
          actionsColumn<{ name: string }>({ id: DEL, rowKey: (a) => a.name, actions: () => [], more: (a) => [{ id: 'delete', label: T.remove, onSelect: () => setAsked(a.name) }], moreLabel: (a) => `More for ${a.name}` }),
        ]}
        rows={agents}
        rowKey={(a) => a.name}
      />
      <DeleteConfirmDialog open={asked !== null} onClose={() => setAsked(null)} onConfirm={() => void confirm()} title={T.title} body={T.body} confirmLabel={T.remove} />
    </>
  );
};

for (const when of ['after-await', 'in-confirm'] as const) {
  it(`focus reaches the neighbor's More when the delete waits on the hub (${when})`, async () => {
    render(<ThemeProvider><Async when={when} /></ThemeProvider>);
    await settle(run);
    act(() => moreOf('beta')!.focus());
    await key('Enter');
    await settle(run);
    await key('Enter');
    await settle(run);
    await key('Tab');
    await key('Enter');
    await run(() => new Promise((r) => setTimeout(r, 120)));
    await settle(run);
    expect(document.getElementById(`${DEL}-row-beta`)).toBeNull();
    expect(document.activeElement).toBe(moreOf('gamma'));
  });
}
