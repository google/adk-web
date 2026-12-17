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

// The actions on a Substrate agent's row (routes 17 and 18): buttons from the hub's list, a confirmation for a
// destructive one, a picker for choices, a new tab for a link, the message, the error words, and a hint instead of
// buttons on the team instance.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { HubError, fixtureSession, hubKeys, hubQueryClient, type HubClient, type AgentActionResult, type AgentActionSpec, type AgentActionsDoc, type AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { getAccModeSnapshot, refreshAccModeSession, resetAccModeForTests, setAccHostOverride, setAccMode, setAccModePageReadOnly, setAccModeVisit } from '../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { FleetExtensionRows } from '../extensionRows/FleetExtensionRows.tsx';
import { AgentActions } from '../../../platform/fleet/AgentActions.tsx';
import { sinceTime } from '../../../platform/core/format.ts';
import { ACC_ACTIONS_MANAGER_OFF, ACC_ACTIONS_MANAGER_OFF_HINT, ACC_ACTIONS_MANAGER_VISIT, ACC_ACTIONS_SWITCH_TO_BUILDER } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'proj/zone/cluster/ns';
const row: AgentRow = { agent: 'elia', target: 'substrate', extension: 'substrate', where: FLEET, fleet: FLEET, state: 'asleep', you_can: ['view'], stage: 'Dev' };

const spec = (over: Partial<AgentActionSpec>): AgentActionSpec => ({ extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'state', params: [], ...over });
const OPEN = spec({ result: 'url' });
const RESUME = spec({ id: 'resume', title: 'Resume' });
const END = spec({ id: 'end', title: 'End', destructive: true, confirm: 'End elia? This deletes its workspace and conversation.' });
const CONNECT = spec({
  id: 'connect-acp',
  title: 'Connect over ACP',
  result: 'info',
  info: {
    title: 'Connect over ACP',
    body: 'Drive elia from an editor that speaks the Agent Client Protocol.',
    blocks: [
      { label: 'Command', text: 'agents-cli substrate open elia --acp' },
      { label: 'Zed: settings.json', text: '{\n  "agent_servers": {}\n}' },
      { label: 'JetBrains: ~/.jetbrains/acp.json', text: '{\n  "agent_servers": {}\n}', note: 'In JetBrains, use AI Chat, then Add Custom Agent.' },
    ],
    notes: ['ACP shares this session with the agent\u2019s web UI.'],
  },
});
const APPROVE = spec({ id: 'approve', title: 'Approve', params: [{ name: 'approval', required: true, choices: ['ap-1', 'ap-2'] }] });

const doc = (...actions: AgentActionSpec[]): AgentActionsDoc => ({ schema: 'agent-actions/v1', agent: 'elia', actions, notes: [] });
const ok = (action: string, over: Partial<AgentActionResult> = {}): AgentActionResult => ({
  schema: 'agent-action-result/v1',
  agent: 'elia',
  extension: 'substrate',
  action,
  outcome: 'ok',
  message: `${action} done by the extension`,
  ...over,
});

type Run = HubClient['runAgentAction'];
type List = HubClient['listAgentActions'];

let client: QueryClient;

const mount = (actions: AgentActionSpec[], run: Run, list: List = vi.fn(async () => doc(...actions)), over: Partial<HubClient> = {}, forRow: AgentRow = row) => {
  testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: list, runAgentAction: run, ...over });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter><AgentActions id="acts" row={forRow} /></MemoryRouter>
    </PlatformQueryProvider>,
  );
  return list;
};

const open = vi.fn();
beforeEach(() => {
  localStorage.clear();
  open.mockReset();
  vi.stubGlobal('open', open);
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
  vi.unstubAllGlobals();
});

/** A dialog's pick (the filled box): the value it shows. */
const valueOf = (fieldId: string) => document.getElementById(`${fieldId}-value`)?.textContent ?? null;

/** The options a pick's menu offers, as [value, words]: opened, read, then closed with Escape on the menu. */
async function optionsOf(fieldId: string): Promise<[string, string][]> {
  fireEvent.click(document.getElementById(fieldId)!);
  const prefix = `${fieldId}-option-`;
  const items = await waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`)];
    if (!found.length) throw new Error(`no options for ${fieldId}`);
    return found;
  });
  // The words a person reads: the selected row's check glyph is decoration.
  const words = (el: HTMLElement) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    return copy.textContent ?? '';
  };
  const options = items.map((el): [string, string] => [el.id.slice(prefix.length), words(el)]);
  fireEvent.keyDown(items[0], { key: 'Escape' });
  await waitFor(() => expect(document.querySelector(`[id^="${prefix}"]`)).toBeNull());
  return options;
}

/** Picks `value` in a dialog's pick: opens its menu and presses the option. */
async function choose(fieldId: string, value: string) {
  fireEvent.click(document.getElementById(fieldId)!);
  fireEvent.click(
    await waitFor(() => {
      const el = document.getElementById(`${fieldId}-option-${value}`);
      if (!el) throw new Error(`no option ${value} in ${fieldId}`);
      return el;
    }),
  );
}

describe('agent actions on a row', () => {
  it("shows only the actions of the extension the row came from", async () => {
    mount([RESUME, spec({ extension: 'aaa', id: 'delete', title: 'Delete' })], vi.fn());

    expect(await screen.findByRole('button', { name: 'Resume elia' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete elia' })).toBeNull();
  });

  it('lists the actions the hub offers for the row’s fleet and runs a plain one at once', async () => {
    const run = vi.fn(async () => ok('resume', { state: 'awake' }));
    const list = mount([RESUME, END], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));

    expect(list).toHaveBeenCalledWith('elia', { target: 'substrate', fleet: FLEET }, expect.anything());
    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'resume', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    expect((await screen.findByRole('status')).textContent).toBe('resume done by the extension');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a result’s notice on its own line under the message', async () => {
    const notice = 'A newer build is available. Update keeps your files and conversations.';
    mount([RESUME], vi.fn(async () => ok('resume', { state: 'awake', notice })));

    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));

    expect((await screen.findByText('resume done by the extension')).id).toBe('acts-outcome');
    expect(screen.getByText(notice).id).toBe('acts-outcome-notice');
  });

  it('confirms a destructive action with the hub’s question, and runs nothing on Cancel', async () => {
    const run = vi.fn(async () => ok('end'));
    mount([RESUME, END], run);

    fireEvent.click(await screen.findByRole('button', { name: 'End elia' }));
    expect(await screen.findByText('End elia? This deletes its workspace and conversation.')).toBeTruthy();
    fireEvent.click(document.getElementById('acts-dialog-cancel')!);
    await waitFor(() => expect(screen.queryByText(/This deletes its workspace/)).toBeNull());
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'End elia' }));
    fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-confirm')!));
    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'end', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: true }));
  });

  it('asks for a choice before it runs: the picker holds the approval ids and the run sends the pick', async () => {
    const run = vi.fn(async () => ok('approve'));
    mount([APPROVE], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Approve elia' }));
    const confirm = await waitFor(() => document.getElementById('acts-dialog-confirm') as HTMLButtonElement);
    expect(confirm.disabled).toBe(true);
    // A required pick with no default of the hook's own waits for one: the field asks, and offers no "Default".
    expect(document.getElementById('acts-dialog-param-approval')?.getAttribute('aria-haspopup')).toBeTruthy();
    expect(valueOf('acts-dialog-param-approval')).toBe('Choose one');
    expect((await optionsOf('acts-dialog-param-approval')).map(([v]) => v)).toEqual(['ap-1', 'ap-2']);
    await choose('acts-dialog-param-approval', 'ap-2');
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'approve', { approval: 'ap-2' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
  });

  it('names what waits in an approval action’s picker and the decisions in words, and sends the ids', async () => {
    const run = vi.fn(async () => ok('approve', { state: 'allowed' }));
    const waiting = [
      { id: 'ap-1', title: 'Write REVIEW.md', since: 1762450000 },
      { id: 'ap-2', title: 'Run git push', since: 1762450100, detail: 'git push origin main', truncated: true },
    ];
    mount(
      [
        spec({
          id: 'approve',
          title: 'Approve',
          kind: 'approval',
          waiting,
          params: [
            { name: 'approval', required: true, choices: ['ap-1', 'ap-2'] },
            { name: 'decision', required: true, choices: ['allow', 'deny'] },
          ],
        }),
      ],
      run,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Approve elia' }));
    await waitFor(() => expect(document.getElementById('acts-dialog-param-approval')).toBeTruthy());
    expect(await optionsOf('acts-dialog-param-approval')).toEqual([
      ['ap-1', `Write REVIEW.md (waiting since ${sinceTime(1762450000)})`],
      ['ap-2', `Run git push (waiting since ${sinceTime(1762450100)})`],
    ]);
    expect((await optionsOf('acts-dialog-param-decision')).map(([, words]) => words)).toEqual(['Approve', 'Deny']);
    await choose('acts-dialog-param-approval', 'ap-2');
    // What the picked one would do, as Home's dialog shows it.
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('git push origin main')).toBeTruthy();
    expect(dialog.textContent).toContain('Allow approves all of it');
    await choose('acts-dialog-param-decision', 'deny');
    fireEvent.click(document.getElementById('acts-dialog-confirm')!);

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('elia', 'approve', { approval: 'ap-2', decision: 'deny' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }),
    );
  });

  it('asks for free text in a field with the hook’s limit and example, and sends what was typed', async () => {
    const run = vi.fn(async () => ok('note'));
    const NOTE = spec({
      id: 'note',
      title: 'Leave a note',
      params: [
        { name: 'note_text', required: true, text: true, max_length: 200, placeholder: 'What the next person should know' },
        { name: 'decision', choices: ['allow', 'deny'] },
      ],
    });
    mount([NOTE], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Leave a note elia' }));
    const confirm = await waitFor(() => document.getElementById('acts-dialog-confirm') as HTMLButtonElement);
    const field = screen.getByLabelText('note text') as HTMLInputElement;
    expect([field.type, field.maxLength, field.placeholder]).toEqual(['text', 200, 'What the next person should know']);
    // An optional pick leaves the choice to the extension: "Default" first, then the hook's choices.
    expect(valueOf('acts-dialog-param-decision')).toBe('Default');
    const decisions = await optionsOf('acts-dialog-param-decision');
    expect(decisions[0]).toEqual(['', 'Default']);
    expect(decisions).toHaveLength(3);
    // The params keep the hook's order: the text field, then the pick.
    expect([...document.querySelectorAll('#acts-dialog input, #acts-dialog [aria-haspopup]')].map((e) => e.id)).toEqual([
      'acts-dialog-param-note_text',
      'acts-dialog-param-decision',
    ]);
    expect(confirm.disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'Back at 2, ask Ana' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.submit(document.getElementById('acts-dialog')!);

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('elia', 'note', { note_text: 'Back at 2, ask Ana' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }),
    );
  });

  it('shows the hook’s hint under a text field, says inline what is wrong and holds the run until the value fits', async () => {
    const run = vi.fn(async () => ok('add-agent'));
    const hint = 'lowercase letters, digits and hyphens, up to 31 characters, starting with a letter or digit';
    const NEW = spec({
      id: 'add-agent',
      title: 'New agent',
      params: [{ name: 'name', required: true, text: true, max_length: 31, pattern: '[a-z0-9][a-z0-9-]{0,30}', hint }],
    });
    mount([NEW], run);

    fireEvent.click(await screen.findByRole('button', { name: 'New agent elia' }));
    const confirm = await waitFor(() => document.getElementById('acts-dialog-confirm') as HTMLButtonElement);
    const field = screen.getByLabelText('name') as HTMLInputElement;
    const help = () => document.getElementById('acts-dialog-param-name-help')!;
    // A lowercase phrase completing "must be ...": the line under the field starts it with a capital.
    expect(help().textContent).toBe('Lowercase letters, digits and hyphens, up to 31 characters, starting with a letter or digit');
    expect(field.getAttribute('aria-invalid')).toBeNull();

    fireEvent.change(field, { target: { value: 'My Agent' } });
    expect(help().textContent).toBe(`Must be ${hint}.`);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(confirm.disabled).toBe(true);
    fireEvent.submit(document.getElementById('acts-dialog')!);
    expect(run).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: 'my-agent' } });
    expect(help().textContent).toMatch(/^Lowercase letters/);
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'add-agent', { name: 'my-agent' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
  });

  it('opens an action with a link in a new ACC tab at the click, which runs it, and runs nothing here', async () => {
    const tab = { opener: 'set' as unknown, closed: false, close: vi.fn() };
    open.mockReturnValue(tab);
    const run = vi.fn(async () => ok('open', { url: 'https://console.example/s/abc', one_time: true }));
    mount([OPEN], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Open elia' }));

    expect(open).toHaveBeenCalledTimes(1);
    expect(new URL(open.mock.calls[0][0]).hash).toMatch(/^#\/open\?key=/);
    expect(tab.opener).toBeNull();
    expect((await screen.findByRole('status')).textContent).toBe('Opened a new tab for elia.');
    expect(run).not.toHaveBeenCalled();
  });

  it('ignores a second click on the same link action for a moment, then opens again', async () => {
    open.mockImplementation(() => ({ opener: 'set', closed: false }));
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    mount([OPEN], vi.fn());
    const button = await screen.findByRole('button', { name: 'Open elia' });

    fireEvent.click(button);
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_002_500);
    fireEvent.click(button);

    expect(open).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('asks before a destructive link action and opens no tab until confirmed', async () => {
    open.mockImplementation(() => ({ opener: 'set', closed: false }));
    const WIPE = spec({ id: 'wipe', title: 'Wipe', destructive: true, confirm: 'Wipe elia?', result: 'url' });
    mount([WIPE], vi.fn());

    fireEvent.click(await screen.findByRole('button', { name: 'Wipe elia' }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-confirm')!));

    expect(open).toHaveBeenCalledTimes(1);
    const stored = Object.keys(localStorage).filter((k) => k.startsWith('acc-action-tab:'));
    expect(JSON.parse(localStorage.getItem(stored[0])!)).toMatchObject({ action: 'wipe', confirmed: true });
  });

  it('reads the row again when the tab closes before it reports', async () => {
    const tab = { opener: 'set' as unknown, closed: false };
    open.mockReturnValue(tab);
    const list = mount([OPEN], vi.fn());
    fireEvent.click(await screen.findByRole('button', { name: 'Open elia' }));
    expect(list).toHaveBeenCalledTimes(1);

    tab.closed = true;

    await waitFor(() => expect(list).toHaveBeenCalledTimes(2), { timeout: 3000 });
  });

  it('reads the row again when the tab never reports, and stops listening when the row goes away', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open.mockImplementation(() => ({ opener: 'set', closed: false }));
    const list = mount([OPEN], vi.fn());
    const button = await screen.findByRole('button', { name: 'Open elia' });
    fireEvent.click(button);
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: 'Open elia' }));
    const key = Object.keys(localStorage).find((k) => k.startsWith('acc-action-tab:'))!.split(':')[1];
    cleanup();
    const name = `acc-action-tab-report:${key}`;
    const report = JSON.stringify({ opened: true, text: 'late', stale: false });
    localStorage.setItem(name, report);
    window.dispatchEvent(new StorageEvent('storage', { key: name, newValue: report }));

    // Nobody listens any more: the report stays for the next click to clear.
    expect(localStorage.getItem(name)).toBe(report);
    vi.useRealTimers();
  });

  it('says so when the browser blocked the new tab', async () => {
    open.mockReturnValue(null);
    const run = vi.fn<Run>();
    mount([OPEN], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Open elia' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Your browser blocked the new tab. Allow pop-ups for this site, then try again.');
    expect(run).not.toHaveBeenCalled();
  });

  it('opens a link an action returns without declaring one only when it is https', async () => {
    mount([RESUME], vi.fn<Run>().mockResolvedValueOnce(ok('resume', { url: 'https://console.example/s/1' })).mockResolvedValueOnce(ok('resume', { url: 'javascript:alert(1)' })));

    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://console.example/s/1', '_blank', 'noopener,noreferrer'));
    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/isn’t an https address/);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new HubError('Only the owner may.', 403, 'forbidden'), 'You can’t Resume elia. Only the owner may.'],
    [new HubError('elia is awake', 409, 'conflict'), 'elia changed before Resume could run. elia is awake'],
    [new HubError('console said no', 502, 'action_failed'), 'Resume failed. console said no'],
    [new HubError('x', 504, 'command_timeout'), 'Resume timed out. Check elia, then try again.'],
    [new HubError('x', 400, 'unknown_action'), 'elia no longer offers Resume. The actions are refreshed.'],
  ])('maps %o to a clear message', async (err, message) => {
    const run = vi.fn(async () => {
      throw err;
    });
    const list = mount([RESUME], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));

    expect((await screen.findByRole('alert')).textContent).toBe(message);
    // A conflict or an unknown action means the list is stale: it is read again.
    if (err.status === 409 || err.code === 'unknown_action') await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    else expect(list).toHaveBeenCalledTimes(1);
  });

  it('shows the hub’s note when it listed nothing, and reads again on Try again', async () => {
    const list = vi
      .fn<List>()
      .mockResolvedValueOnce({ ...doc(), notes: ['Skipped the actions of extension substrate: it took longer than 15s'] })
      .mockResolvedValueOnce(doc(OPEN));
    mount([], vi.fn<Run>(), list);

    expect((await screen.findByText(/Skipped the actions of extension substrate/)).textContent).toContain('took longer than 15s');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await screen.findByRole('button', { name: 'Open elia' });
  });

  it('says so when the list cannot be read', async () => {
    mount([], vi.fn<Run>(), vi.fn<List>().mockRejectedValue(new HubError('hub down', 500, 'command_failed')));

    expect(await screen.findByText('Actions unavailable')).toBeTruthy();
  });

  it('retries a failed list with Try again', async () => {
    const list = vi.fn<List>().mockRejectedValueOnce(new HubError('hub down', 500, 'command_failed')).mockResolvedValueOnce(doc(OPEN));
    mount([], vi.fn<Run>(), list);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await screen.findByRole('button', { name: 'Open elia' });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('shows the hub’s notes beside the actions it did list, with no retry', async () => {
    mount([], vi.fn<Run>(), vi.fn<List>().mockResolvedValue({ ...doc(OPEN), notes: ['Skipped the approvals of extension substrate.'] }));

    await screen.findByRole('button', { name: 'Open elia' });

    expect(screen.getByText(/Skipped the approvals/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('closes the dialog on Escape with no run, and a click inside it does not reach the row', async () => {
    const run = vi.fn<Run>();
    const rowClick = vi.fn();
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: async () => doc(END), runAgentAction: run });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <div onClick={rowClick}>
          <MemoryRouter><AgentActions id="acts" row={row} /></MemoryRouter>
        </div>
      </PlatformQueryProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'End elia' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(dialog);
    expect(rowClick).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(run).not.toHaveBeenCalled();
  });

  it('never runs more than three list reads at once', async () => {
    let inFlight = 0;
    let peak = 0;
    const list = vi.fn<List>(async (agent) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      return { ...doc(OPEN), agent };
    });
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: list });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {Array.from({ length: 9 }, (_, i) => (
          <MemoryRouter><AgentActions key={i} id={`a${i}`} row={{ ...row, agent: `agent-${i}` }} /></MemoryRouter>
        ))}
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Open agent-/ })).toHaveLength(9), { timeout: 3000 });

    expect(list).toHaveBeenCalledTimes(9);
    expect(peak).toBeLessThanOrEqual(3);
  });

  it('on the team instance shows the open-locally hint instead of buttons, and asks for nothing', async () => {
    setAccHostOverride('remote');
    const list = mount([OPEN, END], vi.fn<Run>());

    expect(await screen.findByText('Open locally to run actions')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  /** A team instance session naming `extensions`, read before the row mounts so it never starts as local. */
  const mountRemote = async (
    extensions: string[],
    actions: AgentActionSpec[],
    run: Run,
    list: List = vi.fn(async () => doc(...actions)),
    forRow: AgentRow = row,
  ): Promise<List> => {
    const base = await fixtureSession();
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgentActions: list,
      runAgentAction: run,
      getSession: async () => ({
        ...base,
        host: 'remote',
        credential_source: 'iap_user',
        capabilities: { cloud_writes: false, extension_actions: extensions },
      }),
    });
    await refreshAccModeSession(testHubClient);
    expect(getAccModeSnapshot().host).toBe('remote');
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter><AgentActions id="acts" row={forRow} /></MemoryRouter>
      </PlatformQueryProvider>,
    );
    return list;
  };

  it('on the team instance lists and runs the actions of an extension the session names, confirmed', async () => {
    const run = vi.fn(async () => ok('end'));
    const list = await mountRemote(['substrate'], [RESUME, END], run);

    fireEvent.click(await screen.findByRole('button', { name: 'End elia' }));
    fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-confirm')!));

    expect(list).toHaveBeenCalledWith('elia', { target: 'substrate', fleet: FLEET }, expect.anything());
    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'end', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: true }));
    expect(screen.queryByText('Open locally to run actions')).toBeNull();
    expect(getAccModeSnapshot().host).toBe('remote');
  });

  it('on the team instance shows the open-locally hint when the hub dropped every action as not remote', async () => {
    const skipped = (id: string) => `Skipped action ${id} of extension substrate: it does not run on the team instance.`;
    const list = vi.fn(async () => ({ ...doc(), notes: [skipped('open'), skipped('end')] }));
    await mountRemote(['substrate'], [], vi.fn<Run>(), list);

    expect(await screen.findByText('Open locally to run actions')).toBeTruthy();
    expect(screen.queryByText(/Skipped action/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['another note', ['Skipped the actions of extension substrate: the console timed out']],
    ['no note', []],
  ])('on the team instance keeps the hub answer when nothing was dropped as not remote: %s', async (_case, notes) => {
    await mountRemote(['substrate'], [], vi.fn<Run>(), vi.fn(async () => ({ ...doc(), notes })));

    await waitFor(() => expect(document.getElementById('acts')?.getAttribute('role')).not.toBe('status'));
    expect(screen.queryByText('Open locally to run actions')).toBeNull();
    for (const note of notes) expect(screen.getByText(new RegExp(note.slice(0, 20)))).toBeTruthy();
  });

  it('on the team instance keeps the open-locally hint for an extension the session does not name', async () => {
    const list = await mountRemote(['fakefleet'], [OPEN, END], vi.fn<Run>());

    expect(await screen.findByText('Open locally to run actions')).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
    expect(getAccModeSnapshot().host).toBe('remote');
  });

  it('reads no list and runs nothing on an agent row when Read-only lock is active, and says why', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    expect(getAccModeSnapshot().mode).toBe('manager');
    const list = mount([RESUME, spec({ id: 'pause', title: 'Pause', entry: 'manager' })], vi.fn<Run>());

    const line = await screen.findByText(ACC_ACTIONS_MANAGER_OFF);
    expect(line.getAttribute('title')).toBe(ACC_ACTIONS_MANAGER_OFF_HINT);
    expect(screen.queryByRole('button', { name: 'Resume elia' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause elia' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
  });

  it('on a row in a visit to a Builder page from Read-only Manager, offers Switch to Builder, which brings the actions back', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    act(() => setAccModeVisit('builder'));
    mount([RESUME], vi.fn<Run>());

    expect(await screen.findByText(ACC_ACTIONS_MANAGER_VISIT, { exact: false })).toBeTruthy();
    expect(screen.queryByText(ACC_ACTIONS_MANAGER_OFF)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER }));

    expect(await screen.findByRole('button', { name: 'Resume elia' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
  });

  it('moves focus to the first action once Switch to Builder shows them', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    act(() => setAccModeVisit('builder'));
    mount([RESUME], vi.fn<Run>());

    fireEvent.click(await screen.findByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER }));

    const resume = await screen.findByRole('button', { name: 'Resume elia' });
    await waitFor(() => expect(document.activeElement).toBe(resume));
  });

  it('offers no Switch to Builder on a Builder page that asks for read-only by its URL', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    act(() => {
      setAccModeVisit('builder');
      setAccModePageReadOnly(true);
    });
    mount([RESUME], vi.fn<Run>());

    expect(await screen.findByText(ACC_ACTIONS_MANAGER_OFF)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
  });

  describe('on a group row in Read-only Manager', () => {
    const GROUP: AgentRow = { ...row, agent: 'ns', kind: 'group', state: '2 agents (1 awake)' };
    const PAUSE = spec({ id: 'pause', title: 'Pause', destructive: true, confirm: 'Pause every agent?', entry: 'manager' });

    it('runs no unmarked or Builder action, and says why', async () => {
      setAccMode('manager');
      setSessionReadOnly(true);
      const list = mount([RESUME, spec({ id: 'builder-only', title: 'Build', entry: 'builder' })], vi.fn<Run>(), undefined, {}, GROUP);

      const line = await screen.findByText(ACC_ACTIONS_MANAGER_OFF);
      expect(line.getAttribute('title')).toBe(ACC_ACTIONS_MANAGER_OFF_HINT);
      expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Build/ })).toBeNull();
      expect(list).toHaveBeenCalled();
    });

    it('runs an action marked for Manager, with its confirmation when destructive, and no other', async () => {
      setAccMode('manager');
      setSessionReadOnly(true);
      const run = vi.fn(async () => ok('pause'));
      mount([RESUME, PAUSE], run, undefined, {}, GROUP);

      fireEvent.click(await screen.findByRole('button', { name: /Pause/ }));
      expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
      expect(screen.queryByText(ACC_ACTIONS_MANAGER_OFF)).toBeNull();
      expect(await screen.findByText('Pause every agent?')).toBeTruthy();
      expect(run).not.toHaveBeenCalled();
      fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-confirm')!));
      await waitFor(() => expect(run).toHaveBeenCalledWith('ns', 'pause', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: true }));
    });

    it('runs it on the team instance for an extension the session names', async () => {
      setAccMode('manager');
      setSessionReadOnly(true);
      await mountRemote(['substrate'], [PAUSE, RESUME], vi.fn<Run>(), undefined, GROUP);

      expect(await screen.findByRole('button', { name: /Pause/ })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
    });

    it('keeps it off on the team instance for an extension the session does not name', async () => {
      setAccMode('manager');
      setSessionReadOnly(true);
      const list = await mountRemote(['fakefleet'], [PAUSE], vi.fn<Run>(), undefined, GROUP);

      expect(await screen.findByText('Open locally to run actions')).toBeTruthy();
      expect(list).not.toHaveBeenCalled();
    });
  });

  it('does not let a click or a key on a button reach the row that opens the agent', async () => {
    const rowClick = vi.fn();
    const rowKey = vi.fn();
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: async () => doc(RESUME), runAgentAction: async () => ok('resume') });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <div onClick={rowClick} onKeyDown={rowKey}>
          <MemoryRouter><AgentActions id="acts" row={row} /></MemoryRouter>
        </div>
      </PlatformQueryProvider>,
    );

    const button = await screen.findByRole('button', { name: 'Resume elia' });
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.click(button);

    expect(rowClick).not.toHaveBeenCalled();
    expect(rowKey).not.toHaveBeenCalled();
  });

  it('draws nothing for a row with no fleet key', () => {
    testHubClient = createFakeHubClient({ transport: 'http' });
    const { container } = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient()}>
        <MemoryRouter><AgentActions id="b" row={{ ...row, fleet: undefined }} /></MemoryRouter>
      </PlatformQueryProvider>,
    );

    expect(container.textContent).toBe('');
  });

  it('asks the hook for a group row’s actions too, names the group in the dialog and reads the rows again after a run', async () => {
    const group: AgentRow = { ...row, agent: 'ns', kind: 'group', state: '2 agents (1 awake)' };
    const ADD = spec({ id: 'add-agent', title: 'New agent', result: 'state', params: [{ name: 'name', required: true, text: true }] });
    const run = vi.fn(async () => ok('add-agent'));
    const list = vi.fn(async () => doc(ADD));
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: list, runAgentAction: run });
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(hubQueryClient(), 'invalidateQueries');
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter><AgentActions id="acts" row={group} /></MemoryRouter>
      </PlatformQueryProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'New agent ns' }));
    expect(list).toHaveBeenCalledWith('ns', { target: 'substrate', fleet: FLEET }, expect.anything());
    expect(await screen.findByText('New agent in ns')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'pine' } });
    fireEvent.click(document.getElementById('acts-dialog-confirm')!);

    await waitFor(() => expect(run).toHaveBeenCalledWith('ns', 'add-agent', { name: 'pine' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all }));
  });
});

describe('agent actions in the extension rows table', () => {
  const Where: React.FC = () => <p id="at">{useLocation().pathname}</p>;

  it('puts each row’s own buttons on it, the fleet row’s too, and a button does not open the agent', async () => {
    const run = vi.fn(async () => ok('resume'));
    const ADD = spec({
      id: 'new-agent',
      title: 'New agent',
      result: 'url',
      presentation: { kind: 'route', route: 'new-agent', param_map: { template: 'template' } },
      params: [{ name: 'name', required: true, text: true }],
    });
    const list = vi.fn(async (agent: string) => (agent === 'ns' ? doc(ADD) : doc(RESUME)));
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: list, runAgentAction: run });
    const fleetRow: AgentRow = { agent: 'ns', target: 'substrate', where: FLEET, fleet: FLEET, kind: 'fleet', state: '1 agents (0 awake)', you_can: ['view'], stage: 'Dev' };
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/home']}>
          <FleetExtensionRows rows={[fleetRow, row]} tier="all" health="all" />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Resume elia' }));

    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(screen.getAllByRole('button', { name: /^Resume / })).toHaveLength(1);
    // The fleet row asks its own hook, with its own name, and shows what it lists.
    expect(await screen.findByRole('button', { name: 'New agent ns' })).toBeTruthy();
    expect(new Set(list.mock.calls.map((c) => (c as unknown[])[0]))).toEqual(new Set(['elia', 'ns']));
    // The fleet row's New agent opens the New agent modal over this page: not another page, not
    // the params dialog, and not the row's own agent.
    fireEvent.click(screen.getByRole('button', { name: 'New agent ns' }));
    await waitFor(() => expect(document.getElementById('adk-new-agent-dialog')).toBeTruthy());
    expect(document.getElementById('at')?.textContent).toBe('/home');
    expect(document.getElementById('acts-dialog-confirm')).toBeNull();
  });

  it('in a visit from Manager, Switch to Builder does not open the agent, by click or by Enter, and saves Builder', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    act(() => setAccModeVisit('builder'));
    testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: vi.fn(async () => doc(RESUME)) });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/home']}>
          <FleetExtensionRows rows={[row]} tier="all" health="all" />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const enter = await screen.findByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER });
    fireEvent.keyDown(enter, { key: 'Enter' });
    expect(document.getElementById('at')?.textContent).toBe('/home');
    fireEvent.click(enter);
    expect(document.getElementById('at')?.textContent).toBe('/home');
    expect(getAccModeSnapshot().storedMode).toBe('builder');
  });
});

describe('an info action (Connect over ACP)', () => {
  const writeText = vi.fn(async () => undefined);
  beforeEach(() => {
    writeText.mockClear();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  });

  it('is a button like any action, and opens the hub’s content in a dialog without calling route 18', async () => {
    const run = vi.fn();
    mount([OPEN, CONNECT], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Connect over ACP elia' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Connect over ACP' })).toBeTruthy();
    expect(within(dialog).getByText('Drive elia from an editor that speaks the Agent Client Protocol.')).toBeTruthy();
    // Each block is a labelled snippet; its note sits under it; the trailing notes close the dialog.
    expect(within(dialog).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual([
      'Command',
      'Zed: settings.json',
      'JetBrains: ~/.jetbrains/acp.json',
    ]);
    expect(within(dialog).getByRole('group', { name: 'Command' }).textContent).toContain('agents-cli substrate open elia --acp');
    expect(within(dialog).getByText('In JetBrains, use AI Chat, then Add Custom Agent.')).toBeTruthy();
    expect(within(dialog).getByText('ACP shares this session with the agent\u2019s web UI.')).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('copies each block’s own text, and only that', async () => {
    mount([CONNECT], vi.fn());
    fireEvent.click(await screen.findByRole('button', { name: 'Connect over ACP elia' }));
    const dialog = await screen.findByRole('dialog');

    const copies = within(dialog).getAllByRole('button', { name: 'Copy code' });
    expect(copies).toHaveLength(3);
    fireEvent.click(copies[0]);
    fireEvent.click(copies[1]);

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls).toEqual([['agents-cli substrate open elia --acp'], ['{\n  "agent_servers": {}\n}']]);
  });

  it('closes with Close and with Escape, and never runs the action', async () => {
    const run = vi.fn();
    mount([CONNECT], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Connect over ACP elia' }));
    fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-close')!));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Connect over ACP elia' }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(run).not.toHaveBeenCalled();
  });

  it('leaves no outcome line behind, as nothing ran', async () => {
    mount([CONNECT], vi.fn());
    fireEvent.click(await screen.findByRole('button', { name: 'Connect over ACP elia' }));
    fireEvent.click(await waitFor(() => document.getElementById('acts-dialog-close')!));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(screen.queryByRole('status')).toBeNull();
    expect(document.getElementById('acts-outcome')).toBeNull();
  });
});

describe('multi-choice params, choice warnings, and same-tab url actions', () => {
  const GRANT = spec({
    id: 'grant-google-access',
    title: 'Grant Google access',
    result: 'url',
    same_tab: true,
    params: [
      {
        name: 'presets',
        label: 'Presets',
        required: true,
        multi: true,
        choices: ['storage-read', 'bigquery-read', 'everything'],
        labels: { 'storage-read': 'Storage read', 'bigquery-read': 'BigQuery read', everything: 'Everything (gcloud)' },
        default: ['storage-read', 'bigquery-read'],
        warnings: { everything: 'Everything bypasses gateway budgets.' },
      },
    ],
  });

  const SAVE = spec({
    id: 'save-google-access',
    title: 'Save Google access',
    result: 'state',
    params: [
      {
        name: 'presets',
        label: 'Presets',
        required: false,
        multi: true,
        choices: ['storage-read', 'everything'],
        labels: { 'storage-read': 'Storage read', everything: 'Everything (gcloud)' },
        default: ['storage-read'],
        warnings: { everything: 'Everything bypasses gateway budgets.' },
      },
      { name: 'buckets', label: 'Buckets', text: true, required: false, default: 'b1' },
    ],
  });

  afterEach(() => {
    document.head.querySelectorAll('meta[name="referrer"]').forEach((m) => m.remove());
  });

  it('pre-checks default multi choices, shows warnings when selected, and navigates in the same tab for same_tab url actions', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const run = vi.fn(async () => ok('grant-google-access', { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1' }));
    mount([GRANT], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Grant Google access elia' }));
    const dialog = await screen.findByRole('dialog');
    const storage = within(dialog).getByRole('checkbox', { name: 'Storage read' }) as HTMLInputElement;
    const bq = within(dialog).getByRole('checkbox', { name: 'BigQuery read' }) as HTMLInputElement;
    const everything = within(dialog).getByRole('checkbox', { name: 'Everything (gcloud)' }) as HTMLInputElement;
    expect(storage.checked).toBe(true);
    expect(bq.checked).toBe(true);
    expect(everything.checked).toBe(false);
    expect(within(dialog).queryByText('Everything bypasses gateway budgets.')).toBeNull();

    // Selecting "everything" surfaces its warning.
    fireEvent.click(everything);
    expect(within(dialog).getByRole('status').textContent).toBe('Everything bypasses gateway budgets.');

    // Unchecking all disables the required submit button.
    fireEvent.click(storage);
    fireEvent.click(bq);
    fireEvent.click(everything);
    const confirm = document.getElementById('acts-dialog-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    // Re-checking storage and submitting calls route 18 and navigates the current tab (never window.open).
    fireEvent.click(storage);
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'grant-google-access', { presets: 'storage-read' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=s1'));
    expect(open).not.toHaveBeenCalled();
    expect(document.head.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
  });

  it('falls back to a new tab without leaving a referrer meta when a same_tab URL is not accounts.google.com or core clears same_tab', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const run = vi.fn(async () => ok('grant-google-access', { url: 'https://evil.example/oauth', same_tab: true }));
    mount([GRANT], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Grant Google access elia' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Grant Google access' }));

    await waitFor(() => expect(open).toHaveBeenCalledWith('https://evil.example/oauth', '_blank', 'noopener,noreferrer'));
    expect(assign).not.toHaveBeenCalled();
    expect(document.head.querySelector('meta[name="referrer"]')).toBeNull();
  });

  it('removes the referrer meta and falls back when same-tab navigation throws or url has credentials', async () => {
    const assign = vi.fn(() => {
      throw new Error('blocked');
    });
    vi.stubGlobal('location', { ...window.location, assign });
    const run = vi
      .fn()
      .mockResolvedValueOnce(ok('grant-google-access', { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1' }))
      .mockResolvedValueOnce(ok('grant-google-access', { url: 'https://user@accounts.google.com/o/oauth2/v2/auth?state=s2' }))
      .mockResolvedValueOnce(ok('grant-google-access', { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s3', same_tab: false }));
    mount([GRANT], run);

    for (const expectedUrl of [
      'https://accounts.google.com/o/oauth2/v2/auth?state=s1',
      'https://user@accounts.google.com/o/oauth2/v2/auth?state=s2',
      'https://accounts.google.com/o/oauth2/v2/auth?state=s3',
    ]) {
      fireEvent.click(await screen.findByRole('button', { name: 'Grant Google access elia' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Grant Google access' }));
      await waitFor(() => expect(open).toHaveBeenCalledWith(expectedUrl, '_blank', 'noopener,noreferrer'));
      expect(document.head.querySelector('meta[name="referrer"]')).toBeNull();
    }
  });

  it('allows unchecking all optional multi choices on Save and invalidates agent panels', async () => {
    const run = vi.fn(async () => ok('save-google-access'));
    mount([SAVE], run);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    fireEvent.click(await screen.findByRole('button', { name: 'Save Google access elia' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Storage read' }));
    const confirm = document.getElementById('acts-dialog-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'save-google-access', { buckets: 'b1' }, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub', 'agents', 'elia', 'panels'] });
  });
});

describe('unified Google access dialog and New agent Google access fields', () => {
  const googleAccessParams = (defaults: { storage?: string; bigquery?: string; other?: string; buckets?: string } = {}): AgentActionSpec['params'] => [
    {
      name: 'google_storage',
      label: 'Cloud Storage',
      required: false,
      choices: ['off', 'read', 'write'],
      labels: { off: 'Off', read: 'Read', write: 'Read and write' },
      default: defaults.storage ?? 'off',
    },
    {
      name: 'google_bigquery',
      label: 'BigQuery',
      required: false,
      choices: ['off', 'read', 'write'],
      labels: { off: 'Off', read: 'Read', write: 'Read and write' },
      default: defaults.bigquery ?? 'off',
    },
    {
      name: 'google_other',
      label: 'Other Google Cloud APIs and gcloud',
      required: false,
      choices: ['off', 'on'],
      labels: { off: 'Off', on: 'On' },
      default: defaults.other ?? 'off',
      warnings: { on: 'Bypasses gateway metering, budgets and caps.' },
    },
    {
      name: 'google_buckets',
      label: 'Cloud Storage buckets (optional, max 10)',
      required: false,
      text: true,
      max_length: 1024,
      placeholder: 'my-bucket, another-bucket',
      hint: 'comma-separated bucket names without gs://',
      enabled_when: { google_storage: ['read', 'write'], google_bigquery: ['off'], google_other: ['off'] },
      disabled_hint: 'Only available when Cloud Storage is on and BigQuery and Other Google Cloud APIs are off.',
      ...(defaults.buckets ? { default: defaults.buckets } : {}),
    },
  ];

  const GOOGLE_ACCESS = spec({
    id: 'google-access',
    title: 'Google access',
    result: 'url',
    same_tab: true,
    params: googleAccessParams({ storage: 'read', buckets: 'b1' }),
  });

  afterEach(() => {
    document.head.querySelectorAll('meta[name="referrer"]').forEach((m) => m.remove());
  });

  it('prefills current agent settings, toggles gateway warning and bucket enablement, omits disabled buckets on submit, and saves immediately without url', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const run = vi.fn(async () => ok('google-access'));
    mount([GOOGLE_ACCESS], run);
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    fireEvent.click(await screen.findByRole('button', { name: 'Google access elia' }));
    const dialog = await screen.findByRole('dialog');

    const buckets = within(dialog).getByLabelText('Cloud Storage buckets (optional, max 10)') as HTMLInputElement;

    // Explicit defaults omit the empty "Default" option and prefill from agent settings.
    expect((await optionsOf('acts-dialog-param-google_storage')).map(([, words]) => words)).toEqual(['Off', 'Read', 'Read and write']);
    expect(valueOf('acts-dialog-param-google_storage')).toBe('Read');
    expect(valueOf('acts-dialog-param-google_bigquery')).toBe('Off');
    expect(valueOf('acts-dialog-param-google_other')).toBe('Off');
    expect(buckets.value).toBe('b1');
    expect(buckets.disabled).toBe(false);
    expect(within(dialog).queryByText('Bypasses gateway metering, budgets and caps.')).toBeNull();

    // Turning Other Google Cloud APIs to On shows the gateway warning and disables buckets with a hint.
    await choose('acts-dialog-param-google_other', 'on');
    expect(within(dialog).getByRole('status').textContent).toBe('Bypasses gateway metering, budgets and caps.');
    expect(buckets.disabled).toBe(true);
    expect(document.getElementById('acts-dialog-param-google_buckets-help')?.textContent).toBe(
      'Only available when Cloud Storage is on and BigQuery and Other Google Cloud APIs are off.',
    );

    // Turning Other back Off re-enables buckets and preserves its value.
    await choose('acts-dialog-param-google_other', 'off');
    expect(within(dialog).queryByText('Bypasses gateway metering, budgets and caps.')).toBeNull();
    expect(buckets.disabled).toBe(false);
    expect(buckets.value).toBe('b1');

    // Turning BigQuery to Read disables buckets and omits google_buckets when submitted.
    await choose('acts-dialog-param-google_bigquery', 'read');
    expect(buckets.disabled).toBe(true);
    fireEvent.click(document.getElementById('acts-dialog-confirm')!);

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        'elia',
        'google-access',
        { google_storage: 'read', google_bigquery: 'read', google_other: 'off' },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
    expect(assign).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub', 'agents', 'elia', 'panels'] });
  });

  it('navigates same-tab to accounts.google.com when Google access needs OAuth consent', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const run = vi.fn(async () => ok('google-access', { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1', same_tab: true }));
    mount([GOOGLE_ACCESS], run);

    fireEvent.click(await screen.findByRole('button', { name: 'Google access elia' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Google access' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=s1'));
    expect(open).not.toHaveBeenCalled();
  });

  it('shows Google access fields defaulting to Off in New agent and enables buckets when Cloud Storage is picked', async () => {
    const NEW_AGENT = spec({
      id: 'add-agent',
      title: 'New agent',
      result: 'url',
      params: [
        { name: 'name', required: true, text: true },
        { name: 'template', required: true, choices: ['adk'], labels: { adk: 'ADK' } },
        ...googleAccessParams(),
      ],
    });
    const tab = { opener: 'set' as unknown, closed: false };
    open.mockReturnValue(tab);
    mount([NEW_AGENT], vi.fn(), undefined, undefined, { ...row, agent: 'ns', kind: 'group' });

    fireEvent.click(await screen.findByRole('button', { name: 'New agent ns' }));
    const dialog = await screen.findByRole('dialog');
    const nameField = within(dialog).getByLabelText('name') as HTMLInputElement;
    const buckets = within(dialog).getByLabelText('Cloud Storage buckets (optional, max 10)') as HTMLInputElement;

    expect(valueOf('acts-dialog-param-google_storage')).toBe('Off');
    expect(buckets.disabled).toBe(true);

    fireEvent.change(nameField, { target: { value: 'pine' } });
    await choose('acts-dialog-param-template', 'adk');
    await choose('acts-dialog-param-google_storage', 'read');
    expect(buckets.disabled).toBe(false);
    fireEvent.change(buckets, { target: { value: 'my-bucket' } });
    fireEvent.click(document.getElementById('acts-dialog-confirm')!);

    expect(open).toHaveBeenCalledTimes(1);
    const stored = Object.keys(localStorage).find((k) => k.startsWith('acc-action-tab:'))!;
    expect(JSON.parse(localStorage.getItem(stored)!)).toMatchObject({
      agent: 'ns',
      action: 'add-agent',
      params: { name: 'pine', template: 'adk', google_storage: 'read', google_bigquery: 'off', google_other: 'off', google_buckets: 'my-bucket' },
    });
  });

  it('shows disabled_hint under a choice param while disabled and clears it once enabled', async () => {
    const WORKSPACE_ACTION = spec({
      id: 'add-agent',
      title: 'New agent',
      result: 'url',
      params: [
        { name: 'name', required: true, text: true },
        { name: 'template', required: true, choices: ['adk', 'claude-code'], labels: { adk: 'ADK', 'claude-code': 'Claude Code' } },
        {
          name: 'workspace',
          label: 'Workspace storage',
          required: false,
          choices: ['snapshot', 'volume'],
          labels: { snapshot: 'Snapshot', volume: 'Persistent volume (10Gi, gVisor)' },
          enabled_when: { template: ['adk'] },
          disabled_hint: 'Only available for templates configured with workspace: optional',
          warnings: { volume: 'Runs on gVisor; first start takes ~12 s and fork is unavailable' },
        },
      ],
    });
    mount([WORKSPACE_ACTION], vi.fn(), undefined, undefined, { ...row, agent: 'ns', kind: 'group' });

    fireEvent.click(await screen.findByRole('button', { name: 'New agent ns' }));
    await screen.findByRole('dialog');

    // Before picking adk, workspace is disabled and shows disabled_hint.
    const wsBtn = document.getElementById('acts-dialog-param-workspace') as HTMLButtonElement;
    expect(wsBtn.disabled).toBe(true);
    expect(document.getElementById('acts-dialog-param-workspace-help')?.textContent).toBe(
      'Only available for templates configured with workspace: optional',
    );

    // Picking adk enables workspace and clears disabled_hint.
    await choose('acts-dialog-param-template', 'adk');
    expect(wsBtn.disabled).toBe(false);
    expect(document.getElementById('acts-dialog-param-workspace-help')).toBeNull();
  });
});
