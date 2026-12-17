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

// Suspend or end several agents at once from Manager's table of one fleet: the checkboxes show only to a person whose
// fleet list holds a Manager action, the bar offers what the picked agents' own lists mark, the confirm names them and
// says the extension's wording once, a run goes three at a time and shows progress, and each failure is listed.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';
import { QueryClient } from '@tanstack/react-query';
import { HubError, type AgentActionResult, type AgentActionSpec, type AgentActionsDoc, type AgentRow, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { HomeView } from '../../home/HomeView.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { mockViewport, restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { FLEET_WHERE, SUBSTRATE_AS_SERVED as EXT, servedRows } from '../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
type Run = HubClient['runAgentAction'];

const base = servedRows(EXT)[0];
const agent = (name: string, over: Partial<AgentRow> = {}): AgentRow => ({
  ...base,
  agent: name,
  kind: 'actor',
  state: 'awake',
  you_can: ['view', 'chat'],
  details: undefined,
  attention: undefined,
  ...over,
});
// Three of the admin's own agents (two awake, one asleep), one more awake that is not theirs, and a team agent.
const ROWS: AgentRow[] = [
  base,
  agent('ivy'),
  agent('ash'),
  agent('oak', { state: 'asleep' }),
  agent('bob', { you_can: ['view'] }),
  agent('nightly', { kind: 'team', state: 'ready', you_can: ['view'] }),
];
const SPENT: Record<string, [number, number]> = { ivy: [0.27, 5], ash: [0.3, 10], oak: [0, 0] };

const bulk = (over: Partial<NonNullable<AgentActionSpec['bulk']>>) => ({ confirm: 'Wording.', ...over });
const spec = (id: string, over: Partial<AgentActionSpec> = {}): AgentActionSpec => ({ extension: EXT.name, id, title: id, destructive: false, result: 'state', params: [], ...over });
const SUSPEND = spec('suspend', { title: 'Suspend', entry: 'manager', bulk: bulk({ confirm: 'Each keeps its workspace and conversation and wakes on its next request.', doing: 'Suspending' }) });
const endFor = (name: string) =>
  spec('end', {
    title: 'End',
    destructive: true,
    confirm: `End ${name}?`,
    entry: 'manager',
    bulk: bulk({ confirm: 'This deletes their workspaces and conversations. It can’t be undone.', doing: 'Ending', spent_usd: SPENT[name]?.[0] ?? 0.1, budget_usd: SPENT[name]?.[1] ?? 5 }),
  });
const MEMBER_PAUSE = spec('pause-fleet', { title: 'Pause fleet', entry: 'manager', destructive: true });

const doc = (name: string, ...actions: AgentActionSpec[]): AgentActionsDoc => ({ schema: 'agent-actions/v1', agent: name, actions, notes: [] });
const ok = (name: string, action: string): AgentActionResult => ({ schema: 'agent-action-result/v1', agent: name, extension: EXT.name, action, outcome: 'ok', message: 'done' });

/** An admin's lists: the fleet holds a Manager action; an own agent marks Suspend (awake only) and End. */
const adminLists = (name: string): AgentActionsDoc => {
  const row = ROWS.find((r) => r.agent === name)!;
  if (name === EXT.name || name === 'fleet-ns') return doc(name, MEMBER_PAUSE);
  if (!row.you_can.includes('chat')) return doc(name);
  return doc(name, spec('open', { result: 'url' }), ...(row.state === 'awake' ? [SUSPEND] : []), endFor(name));
};
const memberLists = (name: string): AgentActionsDoc => (name === 'fleet-ns' ? doc(name) : doc(name, spec('open', { result: 'url' }), spec('suspend'), spec('end', { destructive: true })));

function serve(over: Partial<HubClient> = {}, rows: AgentRow[] = ROWS, lists: (name: string) => AgentActionsDoc = adminLists) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows })),
    listAgentActions: vi.fn(async (name: string) => lists(name)),
    runAgentAction: vi.fn<Run>(async (name, action) => ok(name, action)),
    listAgentTabs: vi.fn(async (name: string) => ({ schema: 'agent-tabs/v1' as const, agent: name, serving: EXT.name, replaced: [], tabs: [], notes: [] })),
    listEvalRuns: vi.fn(async (name: string) => ({ schema: 'eval-runs-list/v1' as const, agent: name, runs: [], notes: [] })),
    summarizeEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-summary/v1' as const, agents: [], errors: [] })),
    ...over,
  });
  testHubClient = client;
  return client;
}

const Where: React.FC = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>;
const URL_ = fleetGroupPath({ fleet: FLEET_WHERE, target: EXT.target });

function renderPage() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={queries}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[URL_]}>
            <HomeView />
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

const row = (name: string) => document.getElementById(`adk-fleet-matrix-row-${name}`);
const pick = (name: string) => screen.getByRole('checkbox', { name: `Select ${name}` }) as HTMLInputElement;
const bar = () => document.getElementById('adk-fleet-bulk');
const barText = () => bar()?.textContent ?? '';
const pickAll = () => screen.getByRole('checkbox', { name: /Select the \d+ agents? shown/ }) as HTMLInputElement;
const confirmDialog = () => document.getElementById('adk-fleet-bulk-confirm');
const dialogText = () => confirmDialog()?.textContent ?? '';

/** Manager's table once its checkboxes are drawn. */
async function managerTable(first = 'ivy') {
  setAccMode('manager');
  renderPage();
  await waitFor(() => expect(row(first)).toBeTruthy());
  await waitFor(() => expect(document.getElementById(`adk-fleet-matrix-pick-${first}`)).toBeTruthy());
}
const buttonOf = (name: string) => within(bar()!).getByRole('button', { name });
async function pickThenWait(...names: string[]) {
  for (const n of names) fireEvent.click(pick(n));
  await waitFor(() => expect(document.getElementById('adk-fleet-bulk-checking')).toBeNull());
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  restoreViewport();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('who sees the checkboxes', () => {
  it('shows an admin one for each of their own agents, labelled by the agent, and none for another person’s, a team agent or the fleet', async () => {
    serve();
    await managerTable();

    expect(pick('ivy')).toBeTruthy();
    expect(pick('ash')).toBeTruthy();
    expect(pick('oak')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Select bob' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select nightly' })).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    expect(pickAll().getAttribute('aria-label')).toBe('Select the 3 agents shown that you can change');
  });

  it('shows a member none, and reads no agent’s list for them', async () => {
    const client = serve({}, ROWS, memberLists);
    setAccMode('manager');
    renderPage();
    await waitFor(() => expect(row('ivy')).toBeTruthy());
    await waitFor(() => expect(client.listAgentActions).toHaveBeenCalledWith('fleet-ns', expect.anything(), expect.anything()));

    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(vi.mocked(client.listAgentActions).mock.calls.map((c) => c[0])).toEqual(['fleet-ns']);
  });

  it('shows none in Builder, where an agent’s actions are its own', async () => {
    serve();
    setAccMode('builder');
    renderPage();
    await waitFor(() => expect(row('ivy')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 50));

    expect(screen.queryAllByRole('checkbox')).toEqual([]);
  });
});

describe('the bar', () => {
  it('counts the picks, reads only the picked agents’ lists, and offers Suspend, End and Clear selection', async () => {
    const client = serve();
    await managerTable();
    expect(bar()).toBeNull();

    fireEvent.click(pick('ivy'));
    fireEvent.click(pick('oak'));
    await waitFor(() => expect(buttonOf('End')).toBeTruthy());

    expect(within(bar()!).getByRole('status').textContent).toBe('2 selected');
    expect(buttonOf('Suspend')).toBeTruthy();
    expect(buttonOf('Clear selection')).toBeTruthy();
    expect(bar()!.getAttribute('role')).toBe('toolbar');
    const asked = vi.mocked(client.listAgentActions).mock.calls.map((c) => c[0]);
    expect(new Set(asked)).toEqual(new Set(['fleet-ns', 'ivy', 'oak']));
  });

  it('offers only End when no picked agent is awake', async () => {
    serve();
    await managerTable();

    await pickThenWait('oak');

    expect(within(bar()!).queryByRole('button', { name: 'Suspend' })).toBeNull();
    expect(buttonOf('End')).toBeTruthy();
  });

  it('says how many picks the filters hide', async () => {
    serve({}, [...ROWS.slice(0, 1), agent('ivy', { attention: '1 approval waiting' }), agent('ash')]);
    await managerTable();
    await pickThenWait('ash');
    expect(document.getElementById('adk-fleet-bulk-hidden')).toBeNull();

    // The Health filter's words follow the Status vocabulary: never "Needs attention".
    // The page filters are quiet menu buttons (FleetMatrixFilterControls): open Health, pick With issues.
    fireEvent.click(document.getElementById('adk-fleet-matrix-health-filter')!);
    const withIssues = await waitFor(() => document.getElementById('adk-fleet-matrix-health-filter-option-attention')!);
    expect(withIssues.textContent).toContain('With issues');
    fireEvent.click(withIssues);

    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-hidden')?.textContent).toBe('1 hidden by filters'));
    expect(barText()).toContain('1 selected');
  });

  it('clears every pick with Clear selection and with Escape', async () => {
    serve();
    await managerTable();
    await pickThenWait('ivy', 'ash');

    fireEvent.click(buttonOf('Clear selection'));
    expect(bar()).toBeNull();
    expect(pick('ivy').checked).toBe(false);

    fireEvent.click(pick('ivy'));
    fireEvent.keyDown(pick('ivy'), { key: 'Escape' });
    expect(bar()).toBeNull();
    expect(pick('ivy').checked).toBe(false);
  });
});

describe('selecting', () => {
  it('picks every agent that can be picked among those shown from the header, with a mixed state in between', async () => {
    serve();
    await managerTable();

    fireEvent.click(pickAll());
    expect(['ivy', 'ash', 'oak'].map((n) => pick(n).checked)).toEqual([true, true, true]);
    expect(barText()).toContain('3 selected');
    expect(pickAll().checked).toBe(true);

    fireEvent.click(pick('ash'));
    expect(pickAll().checked).toBe(false);
    expect(pickAll().indeterminate).toBe(true);

    fireEvent.click(pickAll());
    expect(pick('ash').checked).toBe(true);
    fireEvent.click(pickAll());
    expect(bar()).toBeNull();
  });

  it('toggles with the keyboard and never opens the agent', async () => {
    serve();
    await managerTable();
    const before = screen.getByTestId('where').textContent;

    const box = pick('ivy');
    box.focus();
    fireEvent.click(box);
    fireEvent.keyDown(box, { key: ' ' });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(box.checked).toBe(true);
    expect(screen.getByTestId('where').textContent).toBe(before);
  });
});

describe('Suspend', () => {
  it('lists only the awake agents, says the extension’s wording once and how many it skips, and runs nothing on Cancel', async () => {
    const client = serve();
    await managerTable();
    await pickThenWait('ivy', 'ash', 'oak');

    fireEvent.click(buttonOf('Suspend'));

    await waitFor(() => expect(confirmDialog()).toBeTruthy());
    expect(within(confirmDialog()!).getByRole('heading').textContent).toBe('Suspend 2 agents?');
    expect(dialogText()).toContain('ivy, ash.');
    expect(dialogText()).not.toContain('oak');
    expect(dialogText().match(/Each keeps its workspace and conversation and wakes on its next request\./g)).toHaveLength(1);
    expect(dialogText()).toContain('Suspend isn’t offered for 1 selected agent right now, so it is skipped.');
    expect(document.getElementById('adk-fleet-bulk-confirm-confirm')?.textContent).toBe('Suspend 2');

    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-cancel')!);
    await waitFor(() => expect(confirmDialog()).toBeNull());
    expect(client.runAgentAction).not.toHaveBeenCalled();
    expect(barText()).toContain('3 selected');
  });

  it('runs the single-agent action on each awake agent, shows progress, and ends in one line with the done picks cleared', async () => {
    const gates: Record<string, () => void> = {};
    const run = vi.fn<Run>((name, action) => new Promise((resolve) => (gates[name] = () => resolve(ok(name, action)))));
    serve({ runAgentAction: run });
    await managerTable();
    await pickThenWait('ivy', 'ash', 'oak');
    fireEvent.click(buttonOf('Suspend'));
    await waitFor(() => expect(confirmDialog()).toBeTruthy());

    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);

    await waitFor(() => expect(barText()).toContain('Suspending 0 of 2'));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run).toHaveBeenCalledWith('ivy', 'suspend', {}, { target: EXT.target, fleet: FLEET_WHERE }, undefined, { confirmed: false });
    expect(run).toHaveBeenCalledWith('ash', 'suspend', {}, { target: EXT.target, fleet: FLEET_WHERE }, undefined, { confirmed: false });
    expect(buttonOf('Suspend').hasAttribute('disabled')).toBe(true);
    expect(pick('oak').disabled).toBe(true);
    // Escape leaves the picks alone while it runs.
    fireEvent.keyDown(document.getElementById('adk-fleet-bulk')!, { key: 'Escape' });
    expect(barText()).toContain('Suspending 0 of 2');
    await act(async () => gates.ivy());
    await waitFor(() => expect(barText()).toContain('Suspending 1 of 2'));
    await act(async () => gates.ash());

    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-result')?.textContent).toContain('Suspend: done for 2 agents.'));
    // The agents that were suspended are no longer picked; the one that was skipped stays.
    expect(pick('ivy').checked).toBe(false);
    expect(pick('oak').checked).toBe(true);
    expect(barText()).toContain('1 selected');
  });
});

describe('End', () => {
  it('is a danger confirm that names the agents, says what it deletes and the spend against the budgets', async () => {
    serve();
    await managerTable();
    await pickThenWait('ivy', 'oak');

    fireEvent.click(buttonOf('End'));

    await waitFor(() => expect(confirmDialog()).toBeTruthy());
    expect(within(confirmDialog()!).getByRole('heading').textContent).toBe('End 2 agents?');
    expect(dialogText()).toContain('ivy, oak.');
    expect(dialogText()).toContain('This deletes their workspaces and conversations. It can’t be undone.');
    expect(dialogText()).toContain('Together they have spent $0.27 of $5.00 in budgets.');
    const confirm = document.getElementById('adk-fleet-bulk-confirm-confirm')!;
    expect(confirm.textContent).toBe('End 2');
    // The kit destructive variant fills it with the error role, with no tonal override to beat.
    expect(confirm.className).toContain('bg-ui-error');
    expect(confirm.className).not.toContain('!bg-ui-error');
  });

  it('runs End on each agent with the person’s confirmation', async () => {
    const run = vi.fn<Run>(async (name, action) => ok(name, action));
    serve({ runAgentAction: run });
    await managerTable();
    await pickThenWait('ivy', 'oak');
    fireEvent.click(buttonOf('End'));
    await waitFor(() => expect(confirmDialog()).toBeTruthy());

    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);

    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-result')?.textContent).toContain('End: done for 2 agents.'));
    expect(run.mock.calls.map((c) => [c[0], c[1], c[5]])).toEqual(expect.arrayContaining([['ivy', 'end', { confirmed: true }], ['oak', 'end', { confirmed: true }]]));
    expect(bar()).toBeNull();
  });
});

describe('a run', () => {
  const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];

  it('goes three agents at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    const open: (() => void)[] = [];
    const run = vi.fn<Run>(async (name, action) => {
      peak = Math.max(peak, ++inFlight);
      await new Promise<void>((resolve) => open.push(resolve));
      inFlight--;
      return ok(name, action);
    });
    serve({ runAgentAction: run }, [ROWS[0], ...many.map((n) => agent(n))], (n) => (n === 'fleet-ns' ? doc(n, MEMBER_PAUSE) : doc(n, SUSPEND, endFor(n))));
    await managerTable('a1');
    fireEvent.click(pickAll());
    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-checking')).toBeNull());
    fireEvent.click(buttonOf('Suspend'));
    await waitFor(() => expect(confirmDialog()).toBeTruthy());
    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);

    await waitFor(() => expect(run).toHaveBeenCalledTimes(3));
    expect(inFlight).toBe(3);
    for (let i = 0; i < 7; i++) {
      await waitFor(() => expect(open.length).toBeGreaterThan(i));
      await act(async () => open[i]());
    }
    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-result')?.textContent).toContain('done for 7 agents'));
    expect(peak).toBe(3);
    expect(run).toHaveBeenCalledTimes(7);
  });

  it('lists each agent that failed with the hub’s reason, keeps it picked, and clears the rest', async () => {
    const run = vi.fn<Run>(async (name, action) => {
      if (name === 'ash') throw new HubError('you can act only on your own agents; ash is not yours', 403, 'forbidden');
      return ok(name, action);
    });
    serve({ runAgentAction: run });
    await managerTable();
    await pickThenWait('ivy', 'ash');
    fireEvent.click(buttonOf('Suspend'));
    await waitFor(() => expect(confirmDialog()).toBeTruthy());

    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);

    const result = await waitFor(() => {
      const el = document.getElementById('adk-fleet-bulk-result');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(result.getAttribute('role')).toBe('alert');
    expect(result.textContent).toContain('Suspend ran for 1 of 2 agents. These didn’t:');
    const items = within(result).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toBe('ash: You can’t Suspend ash. you can act only on your own agents; ash is not yours');
    expect(pick('ash').checked).toBe(true);
    expect(pick('ivy').checked).toBe(false);
    expect(barText()).toContain('1 selected');

    fireEvent.click(document.getElementById('adk-fleet-bulk-dismiss')!);
    expect(document.getElementById('adk-fleet-bulk-result')).toBeNull();
  });

  it('reads the rows and the agents’ lists again after it', async () => {
    const client = serve();
    await managerTable();
    await pickThenWait('ivy');
    const listed = vi.mocked(client.listAgents).mock.calls.length;
    fireEvent.click(buttonOf('End'));
    await waitFor(() => expect(confirmDialog()).toBeTruthy());

    fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);

    await waitFor(() => expect(document.getElementById('adk-fleet-bulk-result')).toBeTruthy());
    await waitFor(() => expect(vi.mocked(client.listAgents).mock.calls.length).toBeGreaterThan(listed));
  });

  it('reads the agents again as often for three agents as for one', async () => {
    const reads = async (...names: string[]) => {
      const client = serve();
      await managerTable();
      await pickThenWait(...names);
      const listed = vi.mocked(client.listAgents).mock.calls.length;
      fireEvent.click(buttonOf('End'));
      await waitFor(() => expect(confirmDialog()).toBeTruthy());
      fireEvent.click(document.getElementById('adk-fleet-bulk-confirm-confirm')!);
      await waitFor(() => expect(document.getElementById('adk-fleet-bulk-result')).toBeTruthy());
      await waitFor(() => expect(vi.mocked(client.listAgents).mock.calls.length).toBeGreaterThan(listed));
      await new Promise((r) => setTimeout(r, 50));
      const after = vi.mocked(client.listAgents).mock.calls.length - listed;
      cleanup();
      resetAccModeForTests();
      return after;
    };
    const one = await reads('ivy');
    expect(await reads('ivy', 'ash', 'oak')).toBe(one);
  });
});

describe('the rows', () => {
  it('are not links, keep their row role, and only the row itself opens the agent on Enter', async () => {
    serve();
    await managerTable();
    const ivy = row('ivy')!;

    expect(ivy.getAttribute('role')).toBeNull();
    expect(ivy.hasAttribute('aria-label')).toBe(false);
    expect(within(ivy).getByText('ivy')).toBeTruthy();
    const before = screen.getByTestId('where').textContent;
    fireEvent.keyDown(pick('ivy'), { key: 'Enter' });
    expect(screen.getByTestId('where').textContent).toBe(before);
    fireEvent.keyDown(ivy, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toBe(before));
  });

  it('mark a picked agent as selected', async () => {
    serve();
    await managerTable();
    await pickThenWait('ivy');

    expect(row('ivy')!.getAttribute('aria-selected')).toBe('true');
    expect(row('ash')!.getAttribute('aria-selected')).toBe('false');
  });

  it('say, above the table, that other people’s agents are stopped from the extension’s page', async () => {
    serve();
    await managerTable();

    expect(document.getElementById('adk-fleet-matrix-bulk-others')?.textContent).toContain('extension’s page');
  });
});

describe('on a phone', () => {
  it('keeps the checkboxes and the bar, which wraps', async () => {
    mockViewport(412);
    serve();
    await managerTable();

    await pickThenWait('ivy');

    expect(bar()!.className).toContain('flex-wrap');
    expect(pick('ivy').checked).toBe(true);
  });
});
