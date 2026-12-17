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

// NN20 (B2): a stage page with no `?app=` shows All agents, never a silent first agent; a row opens that agent in the
// same section. `useAdkParams` no longer falls back to the first agent `adk web` lists.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';
import { keys, useParams } from '../../core/state.ts';
import { StageAll } from '../../../features/fleet/StageAll.tsx';
import {
  ACC_HV2_FLEET_EMPTY_TITLE,
  ADK_HOME_LOADING,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_SESSIONS,
  ADK_NAV_TRACES,
} from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const row = (agent: string): AgentRow => ({ agent, env: 'dev', target: 'cloud_run', where: 'p / r', state: 'serving', you_can: ['view'], stage: 'Dev' });

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
};

const mount = (entry: string, rows: AgentRow[] = ['billing_assistant', 'gear_advisor'].map(row)) => {
  testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }) });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            {[ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, `/agents/:app${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`].map((path) => (
              <Route
                key={path}
                path={path}
                element={
                  <StageAll id="adk-deployments" title={ADK_NAV_DEPLOYMENTS} route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}>
                    <p data-testid="agent-page" />
                  </StageAll>
                }
              />
            ))}
            {[ROUTES.DEV_TOOLS_ADK_TRACES, `/agents/:app${ROUTES.DEV_TOOLS_ADK_TRACES}`].map((path) => (
              <Route
                key={path}
                path={path}
                element={
                  <StageAll id="adk-traces" title={ADK_NAV_TRACES} route={ROUTES.DEV_TOOLS_ADK_TRACES}>
                    <p data-testid="agent-page" />
                  </StageAll>
                }
              />
            ))}
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

describe('stage pages open on All agents (NN20)', () => {
  it('renders DeploymentsPick at /deployments recent-first and opens the clicked agent here', async () => {
    mount(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, [
      row('billing_assistant'),
      { ...row('gear_advisor'), state: 'failed', attention: true },
    ]);
    expect(screen.queryByTestId('agent-page')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(ADK_NAV_DEPLOYMENTS);
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-table-row-gear_advisor')).toBeTruthy());
    const ordered = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr [data-agent-name]')].map((n) => n.textContent);
    expect(ordered).toEqual(['billing_assistant', 'gear_advisor']);
    fireEvent.click(document.getElementById('adk-deployments-pick-table-row-gear_advisor')!);
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    expect(screen.getByTestId('agent-page')).toBeTruthy();
  });

  it('renders TracesPick at /traces and opens the clicked agent here', async () => {
    mount(ROUTES.DEV_TOOLS_ADK_TRACES);
    expect(screen.queryByTestId('agent-page')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(ADK_NAV_TRACES);
    await waitFor(() => expect(document.getElementById('adk-traces-pick-table-row-billing_assistant')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-traces-pick-table-row-billing_assistant')!);
    expect(screen.getByTestId('where').textContent).toBe(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    expect(screen.getByTestId('agent-page')).toBeTruthy();
  });

  it('shows the agent page while the URL names an agent', () => {
    mount(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    expect(screen.getByTestId('agent-page')).toBeTruthy();
    expect(document.querySelector('[data-acc-stage-all]')).toBeNull();
  });

  it('has no first-agent fallback: with no agent in the path the agent is empty even when adk web lists agents', () => {
    const client = new QueryClient();
    client.setQueryData(keys.apps, ['billing_assistant', 'gear_advisor']);
    const { result } = renderHook(() => useParams(), {
      wrapper: ({ children }) => (
        <PlatformQueryProvider client={testHubClient} queryClient={client}>
          <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_TRACES]}>{children}</MemoryRouter>
        </PlatformQueryProvider>
      ),
    });
    expect(result.current.apps).toEqual(['billing_assistant', 'gear_advisor']);
    expect(result.current.app).toBe('');
  });

  it('shows loading and never shows the empty state while StageAllFallback agents read is pending', async () => {
    clearAgentsListCache();
    const pendingClient = createFakeHubClient({ transport: 'http', listAgents: () => new Promise(() => {}) });
    testHubClient = pendingClient;
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/sessions']}>
            <Routes>
              <Route
                path="/sessions"
                element={
                  <StageAll id="adk-sessions" title={ADK_NAV_SESSIONS} route="/sessions">
                    <p data-testid="agent-page" />
                  </StageAll>
                }
              />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-sessions-all-loading')).toBeTruthy());
    expect(screen.getByRole('status', { name: ADK_HOME_LOADING })).toBeTruthy();
    expect(document.getElementById('adk-sessions-all-empty')).toBeNull();
    expect(screen.queryByText(ACC_HV2_FLEET_EMPTY_TITLE)).toBeNull();
  });
});
