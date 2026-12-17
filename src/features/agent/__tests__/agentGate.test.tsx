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

// An agent outside the person's list gets one plain state on every page of it, whatever the deep link.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { ACC_AGENT_LIST_FAILED, ACC_AGENT_NOT_FOUND_BODY, ACC_AGENT_NOT_FOUND_TITLE, ADK_PAGE_RETRY } from '../../../copy.ts';
import type { AgentRow, ListAgentsOptions } from '../../../hub/index.ts';
import { clearAgentsListCache } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { useModeNav } from '../../navigation/useNav.ts';
import { resetAgentTabRulesForTests } from '../../../platform/extensions/agentTabRules.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const page = (name: string) => () => <div data-testid="page">{name}</div>;
vi.mock('../../traces/run/TracesRoute.tsx', () => ({ TracesRoute: page('traces') }));
vi.mock('../overview/AgentOverviewPage.tsx', () => ({ AgentOverviewPage: page('overview') }));
vi.mock('../../../platform/core/logs/LogsView.tsx', () => ({ AdkLogsView: page('logs') }));
vi.mock('../../home/HomeView.tsx', () => ({ HomeView: page('home') }));

const { AppRoutes } = await import('../../../app/Routes.tsx');

const row = (agent: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({ agent, target: 'cloud_run', where: 'p/r/x', you_can: ['view'], state: 'live', stage: 'Dev', ...extra }) as AgentRow;

const NavProbe: React.FC = () => {
  const { app, nav } = useModeNav();
  // The mode nav is a fixed tree: it never lists an agent, and none of its rows carries the agent's name.
  const names = nav.groups.flatMap((g) => g.items).some((i) => !!i.agent || (!!app && i.label.includes(app)));
  return <output data-testid="nav">{String(names)}</output>;
};

function renderAt(entry: string, rows: AgentRow[], unread: { source: string; label?: string; fleet?: string | null; reason: string }[] = []) {
  clearAgentsListCache();
  testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows, unread }) as never });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
        <NavProbe />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('an agent outside the person’s list', () => {
  it.each([ROUTES.DEV_TOOLS_ADK_HOME, ROUTES.DEV_TOOLS_ADK_TRACES])(
    'shows one not found state at %s, with nothing of the agent and no command line',
    async (route) => {
      renderAt(`/agents/elia${route}?env=dev&trace=ses_1`, [row('mine')]);
      expect(await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeTruthy();
      expect(screen.getByText(ACC_AGENT_NOT_FOUND_BODY)).toBeTruthy();
      expect(screen.queryByTestId('page')).toBeNull();
      expect(document.body.textContent).not.toMatch(/elia|agents-cli/);
    },
  );

  it('leaves the mode nav as it is, with no agent name', async () => {
    renderAt(`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`, [row('mine')]);
    await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE);
    expect(screen.getByTestId('nav').textContent).toBe('false');
  });

  it('opens the page for an agent the list holds, an extension’s included', async () => {
    renderAt(`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`, [row('elia', { target: 'fleetext', extension: 'fleetext', fleet: 'p/z/c/n', where: 'p/z/c/n' })]);
    expect((await screen.findByTestId('page')).textContent).toBe('traces');
  });

  it('shows the extension’s read error, not a guess, while one of its fleets could not be read', async () => {
    renderAt(`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`, [row('mine')], [{ source: 'fleetext', label: 'Fleet Ext', fleet: null, reason: 'timed out' }]);
    expect(await screen.findByText(/Fleet Ext/)).toBeTruthy();
    expect(screen.queryByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeNull();
  });

  it('opens a finished run’s link: its agent is unlisted, but the URL names a fleet the list holds', async () => {
    const fleetRow = row('fleet', { target: 'fleetext', extension: 'fleetext', kind: 'fleet', fleet: 'p/z/c/n', where: 'p/z/c/n' });
    renderAt(`/agents/task-ab12${ROUTES.DEV_TOOLS_ADK_TRACES}?fleet=p%2Fz%2Fc%2Fn&target=fleetext`, [row('mine'), fleetRow]);
    expect((await screen.findByTestId('page')).textContent).toBe('traces');
  });

  it.each([
    ['a fleet the list does not hold', 'fleet=p%2Fz%2Fc%2Fx&target=fleetext'],
    ['a core target', 'fleet=p%2Fz%2Fc%2Fn&target=cloud_run'],
    ['no target', 'fleet=p%2Fz%2Fc%2Fn'],
  ])('still shows not found when the URL names %s', async (_name, query) => {
    const fleetRow = row('fleet', { target: 'fleetext', extension: 'fleetext', kind: 'fleet', fleet: 'p/z/c/n', where: 'p/z/c/n' });
    renderAt(`/agents/task-ab12${ROUTES.DEV_TOOLS_ADK_TRACES}?${query}`, [row('mine'), fleetRow]);
    expect(await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeTruthy();
  });

  it('shows the read error with Refresh, not not found, when the full list failed after the core rows', async () => {
    clearAgentsListCache();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (opts?: ListAgentsOptions) => {
          opts?.onRows?.([row('mine')], { source: 'local', status: 'ok', notes: [] });
          await Promise.resolve();
          throw new Error('boom');
        },
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
          <NavProbe />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect(await screen.findByText(ACC_AGENT_LIST_FAILED)).toBeTruthy();
    expect(screen.getByRole('button', { name: ADK_PAGE_RETRY })).toBeTruthy();
    expect(screen.queryByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeNull();
  });

  it('reads nothing of an agent the list does not hold (#1234 A2)', async () => {
    clearAgentsListCache();
    resetAgentTabRulesForTests();
    // Every hub call that names the agent, whatever the method.
    const named: string[] = [];
    const base = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [row('mine')] }) as never });
    testHubClient = new Proxy(base, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver) as unknown;
          if (typeof value !== 'function') return value;
          return (...args: unknown[]) => {
            if (JSON.stringify(args.filter((a) => !(a instanceof AbortSignal))).includes('elia')) named.push(String(prop));
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE);
    await new Promise((r) => setTimeout(r, 20));
    // Only the gate's own one search names it: nothing of the agent is read.
    expect(named).toEqual(['searchAgents']);
  });

  it('reads an admitted agent’s eval runs once the list holds it', async () => {
    clearAgentsListCache();
    resetAgentTabRulesForTests();
    const listEvalRuns = vi.fn(async () => ({ schema: 'eval-run-list/v1', runs: [] }) as never);
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [row('elia')] }) as never, listEvalRuns });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await screen.findByTestId('page');
    await vi.waitFor(() => expect(listEvalRuns.mock.calls.map((c) => (c as unknown[])[0])).toContain('elia'));
  });

  it('lets in an agent the list misses but Agent Registry search finds, after one search (#1233)', async () => {
    clearAgentsListCache();
    const searchAgents = vi.fn(async () => ({ schema: 'agents-list/v1', rows: [row('elia', { where: 'p/me-west1/x' })] }) as never);
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [row('mine')] }) as never, searchAgents });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect((await screen.findByTestId('page')).textContent).toBe('traces');
    expect(searchAgents).toHaveBeenCalledTimes(1);
    expect(searchAgents.mock.calls[0]).toEqual(expect.arrayContaining(['elia']));
  });

  it('says not found when search finds nothing either', async () => {
    clearAgentsListCache();
    const searchAgents = vi.fn(async () => ({ schema: 'agents-list/v1', rows: [] }) as never);
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [row('mine')] }) as never, searchAgents });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect(await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeTruthy();
    expect(searchAgents).toHaveBeenCalledTimes(1);
  });

  it('leaves Home, which names no agent, alone', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME, [row('mine')]);
    expect((await screen.findByTestId('page')).textContent).toBe('home');
  });
});
