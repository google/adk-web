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

// The ask layer: ⌘K AccCommandBar wired to HubClient (`useHubAgents`), `AccMode`, real `agents-cli` commands,
// and UI kit overlay elevation + scrim.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { resetAccModeForTests, setAccHostOverride, setAccMode } from '../../../platform/shared/mode.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { clearAccRecentVisits, recordAccRecent, reloadAccNavLists } from '../../../platform/navigation/pins.ts';
import { AskHost } from '../AskHost.tsx';
import { openAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { clearAskRecents, rememberAskPlace } from '../askHistory.ts';

const APPS = ['billing_assistant', 'gear_advisor', 'support_agent'];
const row = (agent: string): AgentRow => ({
  agent,
  env: 'dev',
  target: 'cloud_run',
  where: 'p / r',
  state: 'serving',
  you_can: ['view', 'eval', 'deploy', 'chat'],
  stage: 'Dev',
});

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{decodeURIComponent(l.pathname + l.search)}</output>;
};
const where = () => screen.getByTestId('where').textContent ?? '';

let testHubClient: HubClient = createFakeHubClient({ transport: 'http' });

const renderAt = (entry: string, page: React.ReactNode = null) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  setAgentsListForTests({ schema: 'agents-list/v1', rows: APPS.map(row) }, { client: testHubClient, queryClient: client });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="*" element={page} />
        </Routes>
        <AskHost />
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  window.localStorage.clear();
  reloadAccNavLists();
  clearAccRecentVisits();
  clearAskRecents();
  resetAccModeForTests();
  testHubClient = createFakeHubClient({ transport: 'http' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetAccModeForTests();
});

describe('⌘K command bar', () => {
  it('opens on ⌘K anywhere, resolves HubClient agents + Traces, and navigates on Enter', async () => {
    renderAt('/fleet');
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = screen.getByRole('combobox') as HTMLInputElement;
    expect(input.placeholder).toBe('Search');
    expect(screen.getByRole('dialog', { name: 'Go to' })).toBeTruthy();
    fireEvent.change(input, { target: { value: 'failed billing sessions yesterday' } });
    const top = screen.getAllByRole('option')[0];
    expect(top.textContent).toContain('billing_assistant, Traces, Failed, Yesterday');
    expect(top.getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(top.id);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('/agents/billing_assistant/traces?ask=outcome%3Aerror%2Ctime%3Ayesterday')).toBeTruthy();
    expect(within(dialog).getByText('$ agents-cli ui')).toBeTruthy();
    expect(document.querySelector('[data-acc-ask-scrim]')?.className).toContain('bg-ui-black/20');
    expect(dialog.className).toContain('shadow-ui-2');
    for (const line of dialog.querySelectorAll('code')) expect(line.className).not.toContain('truncate');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(where()).toBe('/agents/billing_assistant/traces?ask=outcome:error,time:yesterday');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('moves with arrows, narrows to a HubClient agent with Tab, widens with Backspace, and closes on Escape', async () => {
    renderAt('/fleet');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'logs' } });
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(options[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(options[0].getAttribute('aria-selected')).toBe('true');

    fireEvent.change(input, { target: { value: 'supp' } });
    const agentRow = screen
      .getAllByRole('option')
      .findIndex((o) => o.querySelector('span.truncate')?.textContent === 'support_agent');
    expect(agentRow).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < agentRow; i++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(document.querySelector('[data-o22-mark="ask-a-2"]')?.textContent).toContain('In support_agent');
    expect((input as HTMLInputElement).value).toBe('');
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.queryByText('In support_agent')).toBeNull();

    fireEvent.change(input, { target: { value: 'monitoring' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('copies real agents-cli commands via ⌘⇧C and respects remote read-only lock', () => {
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    act(() => setAccHostOverride('remote'));
    renderAt('/fleet');
    act(() => openAccCommandBar());
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'deploy billing' } });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Read-only: copies the command/)).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(write).toHaveBeenCalledWith('agents-cli deploy');
    expect(where()).toBe('/fleet');
    fireEvent.change(input, { target: { value: 'billing logs' } });
    fireEvent.keyDown(input, { key: 'C', metaKey: true, shiftKey: true });
    expect(write).toHaveBeenCalledWith('agents-cli deployments logs --agent billing_assistant');
  });

  it('removes Saved views and ⌘↵ New tab, always surfaces Recent agents, keeps the active agent tab on switch, and stays within the current mode', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    act(() => {
      recordAccRecent('support_agent');
      recordAccRecent('gear_advisor');
      recordAccRecent('billing_assistant');
      rememberAskPlace({
        title: 'Over budget',
        path: '/fleet?focus=cost',
        route: '/fleet',
        query: { focus: 'cost' },
        icon: 'attach_money',
      });
    });

    renderAt('/agents/billing_assistant/playground?session=s1');
    act(() => openAccCommandBar());
    const dialog = screen.getByRole('dialog', { name: 'Go to' });
    // No Saved views group and no New tab hint in the footer; in-agent surfaces stages + Switch agent + Views.
    expect(within(dialog).queryByText('Saved views')).toBeNull();
    expect(within(dialog).queryByText('New tab')).toBeNull();
    expect(within(dialog).getByRole('group', { name: 'In billing_assistant' })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Switch agent' })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Views' })).toBeTruthy();

    // Switch agent surfaces other recent agents first (excluding current billing_assistant).
    const switchGroup = within(dialog).getByRole('group', { name: 'Switch agent' });
    const recentLabels = within(switchGroup)
      .getAllByRole('option')
      .map((o) => o.querySelector('span.truncate')?.textContent);
    expect(recentLabels).toEqual(['gear_advisor', 'support_agent']);
    expect(within(dialog).queryByText('Over budget')).toBeNull();

    // ⌘Enter does not open a new tab; picking gear_advisor switches within Playground (dropping ?session=s1).
    const input = within(dialog).getByRole('combobox');
    const allOptions = within(dialog).getAllByRole('option');
    const gearIdx = allOptions.findIndex((o) => o.querySelector('span.truncate')?.textContent === 'gear_advisor');
    expect(gearIdx).toBeGreaterThan(0);
    for (let i = 0; i < gearIdx; i++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(openSpy).not.toHaveBeenCalled();
    expect(where()).toBe('/agents/gear_advisor/playground');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Explicitly asking for Overview lands on the agent's Overview page.
    act(() => openAccCommandBar());
    const input2 = screen.getByRole('combobox');
    fireEvent.change(input2, { target: { value: 'support_agent overview' } });
    fireEvent.keyDown(input2, { key: 'Enter' });
    expect(where()).toBe('/agents/support_agent');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // In Manager mode, Builder-only recents are filtered out and search stays in Manager.
    cleanup();
    act(() => {
      setAccMode('manager');
      rememberAskPlace({
        title: 'Home',
        path: '/?ask=env%3Aprod',
        route: '/',
        query: { ask: 'env:prod' },
        icon: 'home',
      });
    });
    renderAt('/fleet');
    act(() => openAccCommandBar());
    const mgrDialog = screen.getByRole('dialog', { name: 'Go to' });
    expect(within(mgrDialog).queryByText('Home')).toBeNull();
    const mgrInput = within(mgrDialog).getByRole('combobox');
    fireEvent.change(mgrInput, { target: { value: 'my agents' } });
    fireEvent.keyDown(mgrInput, { key: 'Enter' });
    expect(where()).toBe('/fleet?ask=owner:me');
  });
});
