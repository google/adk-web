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

// The ADK routes after the Oct 20 redesign (decision 3): `/` opens Home,
// the removed Agents and Experiments pages redirect where their content went, and Overview is the agent's own page.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';

const page = (name: string) => () => <div data-testid="page">{name}</div>;
vi.mock('../../../features/playground/PlaygroundView.tsx', () => ({ PlaygroundView: page('playground') }));
vi.mock('../../../features/deployments/DeploymentsView.tsx', () => ({ DeploymentsView: page('deployments') }));
vi.mock('../../../features/evals/runs/EvalRunsView.tsx', () => ({ EvalRunsView: page('eval-runs') }));
vi.mock('../../../features/evals/datasets/DatasetsView.tsx', () => ({ DatasetsView: page('datasets') }));
vi.mock('../../../features/monitoring/MonitoringView.tsx', () => ({ MonitoringView: page('monitoring') }));
vi.mock('../../../features/home/HomeView.tsx', () => ({ HomeView: page('home') }));
vi.mock('../../../features/agent/overview/AgentOverviewPage.tsx', () => ({ AgentOverviewPage: page('overview') }));
vi.mock('../../../features/extensions/ExtensionsHubView.tsx', () => ({ ExtensionsPage: page('extensions') }));
vi.mock('../../../features/fleet/FleetPage.tsx', () => ({ FleetPage: page('fleet') }));
vi.mock('../../../features/fleet/identity/NewAgentPage.tsx', () => ({ NewAgentPage: page('new-agent') }));

const { AppRoutes } = await import('../../../app/Routes.tsx');
const { resetAccModeForTests, setAccMode } = await import('../../shared/mode.ts');

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

const renderAt = (entry: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const shown = async () => (await screen.findByTestId('page')).textContent;
const where = () => screen.getByTestId('where').textContent;

afterEach(() => {
  resetAccModeForTests();
  cleanup();
});

describe('ADK routes', () => {
  it('opens Home at /', async () => {
    renderAt('/');
    expect(await shown()).toBe('home');
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
  });

  it('gives the agent its Overview page (#165)', async () => {
    renderAt(`/agents/gear_advisor`);
    expect(await shown()).toBe('overview');
    expect(where()).toBe(`/agents/gear_advisor`);
  });

  it('opens Extensions at /extensions and sends unknown pages, old prefixed URLs and retired pages to Home', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_EXTENSIONS);
    expect(await shown()).toBe('extensions');
    cleanup();
    for (const path of ['/no/such/page', '/ge-web/dev-tools/adk/playground', '/settings', '/sessions', '/agents']) {
      renderAt(path);
      expect(await shown()).toBe('home');
      expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
      cleanup();
    }
  });

  it('opens Home for Overview when no agent is named (it would load forever)', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW);
    expect(await shown()).toBe('home');
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
  });
});

describe('ADK routes by mode (M4, A29)', () => {
  it('opens Home at bare Home regardless of stored mode, and keeps ?view=fleet on Home', async () => {
    setAccMode('manager');
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(await shown()).toBe('home');
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    cleanup();
    renderAt(`${ROUTES.DEV_TOOLS_ADK_HOME}?view=fleet`);
    expect(await shown()).toBe('home');
    expect(where()).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}?view=fleet`);
  });

  it('preserves query params on unified Home and serves agent Overview under an agent', async () => {
    setAccMode('manager');
    renderAt(`${ROUTES.DEV_TOOLS_ADK_HOME}?mode=admin`);
    expect(await shown()).toBe('home');
    expect(where()).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}?mode=admin`);
    cleanup();
    renderAt(`/agents/gear_advisor`);
    expect(await shown()).toBe('overview');
  });

  it("routes Fleet to the Fleet page and a fleet's own page to Home's view of it (M13)", async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(await shown()).toBe('fleet');
    cleanup();
    renderAt('/groups/substrate/acme');
    expect(await shown()).toBe('home');
  });
});

describe('landing redirects keep the query', () => {
  it.each(['builder', 'manager'] as const)('in %s mode: unknown page, and no-agent Overview', async (mode) => {
    setAccMode(mode);
    const landing = ROUTES.DEV_TOOLS_ADK_HOME;
    for (const path of ['/no/such/page', '/overview']) {
      renderAt(`${path}?x=1`);
      await waitFor(() => expect(where()).toBe(`${landing}?x=1`));
      cleanup();
    }
  });
});
