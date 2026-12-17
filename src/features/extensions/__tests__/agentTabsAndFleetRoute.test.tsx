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

// Per-agent native vs extension-supplied tab rules:
//   - Traces is native for every agent; Eval runs opens for any agent with eval data (ADK or Harbor / route 6);
//   - ADK-only tabs (Playground, Datasets, Deployments, Sessions, Logs, Monitoring) apply only to ADK agents;
//   - the old fleet row route (`/fleet`) is gone: a fleet opens on the Fleet page filtered to it.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { agentModulesFor } from '../../../platform/navigation/modules.ts';
import {
  refreshAgentTabHubRows,
  resetAgentTabRulesForTests,
  setAgentEvalDataOverride,
  setAgentTabHubRows,
} from '../../../platform/extensions/agentTabRules.ts';
import { extensionModulesFor } from '../testing/nav.ts';
import { extensionTabRoute } from '../../../platform/extensions/routes.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { defaultExtensionSpecs } from '../../../platform/extensions/index.ts';
import { fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';

const leaf = (name: string) => () => <div data-testid="page">{name}</div>;
vi.mock('../../playground/PlaygroundView.tsx', () => ({ PlaygroundView: leaf('playground') }));
vi.mock('../../deployments/DeploymentsView.tsx', () => ({ DeploymentsView: leaf('deployments') }));
vi.mock('../../evals/runs/EvalRunsView.tsx', () => ({ EvalRunsView: leaf('eval-runs') }));
vi.mock('../../evals/datasets/DatasetsView.tsx', () => ({ DatasetsView: leaf('datasets') }));
vi.mock('../../../platform/core/sessions/SessionsView.tsx', () => ({ AdkSessionsView: leaf('sessions') }));
vi.mock('../../traces/run/TracesRoute.tsx', () => ({ TracesRoute: leaf('traces') }));
vi.mock('../../../platform/core/logs/LogsView.tsx', () => ({ AdkLogsView: leaf('logs') }));
vi.mock('../../monitoring/MonitoringView.tsx', () => ({ MonitoringView: leaf('monitoring') }));
vi.mock('../../home/HomeView.tsx', () => ({ HomeView: leaf('home') }));

const { AppRoutes } = await import('../../../app/Routes.tsx');

const FLEET_WHERE = 'trailhead-prod / us-central1-a / acli / platform-fleet';

const SAMPLE_ROWS: AgentRow[] = [
  {
    agent: 'billing_assistant',
    target: 'local',
    where: './agents/billing_assistant',
    state: 'linked',
    you_can: ['build', 'eval', 'deploy'],
    stage: 'Prod',
  },
  {
    agent: 'platform-fleet',
    target: 'substrate',
    where: FLEET_WHERE,
    state: '2 agents (1 awake)',
    you_can: ['view'],
    stage: 'Prod',
  },
  {
    agent: 'pr-triage',
    target: 'substrate',
    where: FLEET_WHERE,
    state: 'awake',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    harness: 'claude-code',
    attention: 'Waiting for approval: push to main',
  },
  {
    agent: 'dep-bumper',
    target: 'substrate',
    where: FLEET_WHERE,
    state: 'suspended',
    you_can: ['view'],
    stage: 'Prod',
    harness: 'claude-code',
  },
];

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

let testHubClient: HubClient | undefined;

function renderAt(entry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  resetAgentTabRulesForTests();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
});

describe('the old fleet row route', () => {
  it('is gone: Home filtered to a fleet is the page a fleet opens', () => {
    renderAt(fleetGroupPath({ fleet: FLEET_WHERE, target: 'substrate' }));
    expect(screen.getByTestId('page').textContent).toBe('home');
  });

  it('sends the old /fleet/<name> page to unified Home, not a blank page', async () => {
    renderAt('/fleet/platform-fleet');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(document.getElementById('adk-fleet-row-page')).toBeNull();
  });

  it('has no fleet row page at /fleet?fleet=<name> either', () => {
    renderAt('/fleet?fleet=platform-fleet');
    expect(document.getElementById('adk-fleet-row-page')).toBeNull();
  });
});

describe('per-agent native and extension-supplied tabs (#43 Option B, #38, #29)', () => {
  it('gives ADK agents all native tabs, non-ADK agents with eval data Eval + Traces, and non-ADK without eval data Traces only', () => {
    const adkIds = agentModulesFor({
      app: 'billing_assistant',
      hubRows: SAMPLE_ROWS,
      hasEvalData: true,
    })
      .filter((m) => m.group !== 'global')
      .map((m) => m.id);
    expect(adkIds).toEqual(['overview', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring']);

    const nonAdkWithEval = agentModulesFor({
      app: 'pr-triage',
      hubRows: SAMPLE_ROWS,
      hasEvalData: true,
    })
      .filter((m) => m.group !== 'global')
      .map((m) => m.id);
    // Overview is every agent's (#4b).
    expect(nonAdkWithEval).toEqual(['overview', 'eval-runs', 'traces']);

    const nonAdkNoEval = agentModulesFor({
      app: 'dep-bumper',
      hubRows: SAMPLE_ROWS,
      hasEvalData: false,
    })
      .filter((m) => m.group !== 'global')
      .map((m) => m.id);
    expect(nonAdkNoEval).toEqual(['overview', 'traces']);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('wires resolveExtensionTabs into adkAgentModulesFor and extensionModulesFor when replaces is set', () => {
    const baseSubstrate = defaultExtensionSpecs().find((e) => e.id === 'ax-substrate')!;
    const customSpecs: ExtensionSpec[] = [
      {
        ...baseSubstrate,
        enabled: true,
        installed: true,
        installs: [{ name: 'ax-substrate', source: baseSubstrate.packageSource, ref: 'v0.3.1', sha: '0'.repeat(40), scope: 'project', project: 'pr-triage' }],
        tabs: [
          {
            id: 'session',
            title: 'Session',
            description: 'Live actor session',
            group: 'build',
            icon: 'terminal',
            route: extensionTabRoute('ax-substrate', 'session'),
            replaces: 'playground',
          },
          {
            id: 'traj',
            title: 'Trajectories',
            description: 'Protected traces replacement attempt',
            group: 'operate',
            icon: 'timeline',
            route: extensionTabRoute('ax-substrate', 'traj'),
            replaces: 'traces',
          },
        ],
      },
    ];

    const nativeModules = agentModulesFor({
      app: 'pr-triage',
      hubRows: SAMPLE_ROWS,
      hasEvalData: true,
      specs: customSpecs,
    }).filter((m) => m.group !== 'global');
    expect(nativeModules.map((m) => `${m.id}:${m.label}`)).toEqual(['overview:Overview', 'playground:Session', 'eval-runs:Evaluations', 'traces:Traces']);
    expect(nativeModules[1].route).toBe(extensionTabRoute('ax-substrate', 'session'));

    // `session` won `replaces: 'playground'`, while `traj` (`replaces: 'traces'`) was rejected by the guard and added alongside.
    const extModules = extensionModulesFor(customSpecs, 'pr-triage', ['ax-substrate']).filter(
      (m) => m.group !== 'global',
    );
    expect(extModules.map((m) => `${m.id}:${m.label}`)).toEqual(['traj:Trajectories']);
  });

  it('enforces #43 Option B on AdkRoutes: Traces always, Eval runs when eval data exists, ADK-only routes say they have nothing, in place', async () => {
    const fake = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: SAMPLE_ROWS, notes: [] }),
    });
    testHubClient = fake;
    await refreshAgentTabHubRows(fake);
    setAgentTabHubRows(SAMPLE_ROWS, { client: fake });
    setAgentEvalDataOverride('pr-triage', true);
    setAgentEvalDataOverride('dep-bumper', false);

    // Non-ADK agent WITH eval data: Traces and Eval runs both open; ADK-only routes redirect to Traces.
    renderAt(`/agents/pr-triage${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    expect((await screen.findByTestId('page')).textContent).toBe('eval-runs');
    expect(screen.getByTestId('where').textContent).toBe(`/agents/pr-triage${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    cleanup();

    for (const adkOnly of [
      ROUTES.DEV_TOOLS_ADK_INSPECTOR,
      ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
      ROUTES.DEV_TOOLS_ADK_DATASETS,
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      ROUTES.DEV_TOOLS_ADK_MONITORING,
    ]) {
      renderAt(`/agents/pr-triage${adkOnly}`);
      await waitFor(() => expect(document.querySelector('[id^="acc-not-for-agent-"]')).toBeTruthy());
      expect(screen.getByTestId('where').textContent).toBe(`/agents/pr-triage${adkOnly}`);
      expect(screen.queryByTestId('page')).toBeNull();
      cleanup();
    }

    // Non-ADK agent WITHOUT eval data: Traces opens; Eval runs says it has nothing.
    renderAt(`/agents/dep-bumper${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    expect((await screen.findByTestId('page')).textContent).toBe('traces');
    cleanup();

    renderAt(`/agents/dep-bumper${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    await waitFor(() => expect(document.getElementById('acc-not-for-agent-eval-runs-state')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe(`/agents/dep-bumper${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
  });

  it('tells a Playground link for a no-endpoint agent that it has none, and offers its Eval runs', async () => {
    const noneEvals: AgentRow = { agent: 'jobs', env: 'dev', target: 'none', where: 'acme-dev', state: 'Eval results only', you_can: ['view'], stage: 'Build', has_evals: true, has_traces: false };
    const client = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [noneEvals], notes: [] }) });
    testHubClient = client;
    await refreshAgentTabHubRows(client);
    setAgentTabHubRows([noneEvals], { client });

    renderAt(`/agents/jobs${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    await waitFor(() => expect(document.getElementById('acc-not-for-agent-playground-state')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe(`/agents/jobs${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
  });
});
