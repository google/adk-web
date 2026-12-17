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

// Every Builder stage route decides from the one rule: a page that has nothing for the agent in the URL shows the shared
// state (no redirect, the URL stays) with Clear filter; agents it applies to get their page.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { ADK_NAV_INSTANCES } from '../../../copy.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAgentTabRulesForTests, setAgentEvalDataOverride } from '../../extensions/agentTabRules.ts';
import { registerArchetype, resetArchetypeProbes, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import { type StageId } from '../rowApplies.ts';
import { StageGuard } from '../../../features/navigation/NotForAgent.tsx';

import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const { leaf } = vi.hoisted(() => ({ leaf: (name: string) => () => <div data-testid="page">{name}</div> }));
vi.mock('../../../features/playground/PlaygroundView.tsx', () => ({ PlaygroundView: leaf('playground') }));
vi.mock('../../../features/inspector/InspectorView.tsx', () => ({ InspectorView: leaf('inspector') }));
vi.mock('../../../features/deployments/DeploymentsView.tsx', () => ({ DeploymentsView: leaf('deployments') }));
vi.mock('../../../features/evals/runs/EvalRunsView.tsx', () => ({ EvalRunsView: leaf('eval-runs') }));
vi.mock('../../../features/evals/datasets/DatasetsView.tsx', () => ({ DatasetsView: leaf('datasets') }));
vi.mock('../../../features/traces/run/TracesRoute.tsx', () => ({ TracesRoute: leaf('traces') }));
vi.mock('../../../features/monitoring/MonitoringView.tsx', () => ({ MonitoringView: leaf('monitoring') }));
vi.mock('../../../features/home/HomeView.tsx', () => ({ HomeView: leaf('home') }));
vi.mock('../../../features/agent/overview/AgentOverviewPage.tsx', () => ({ AgentOverviewPage: leaf('overview') }));

const { AppRoutes } = await import('../../../app/Routes.tsx');

const ROUTE = {
  inspector: ROUTES.DEV_TOOLS_ADK_INSPECTOR,
  playground: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  'eval-runs': ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  datasets: ROUTES.DEV_TOOLS_ADK_DATASETS,
  deployments: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  traces: ROUTES.DEV_TOOLS_ADK_TRACES,
  monitoring: ROUTES.DEV_TOOLS_ADK_MONITORING,
} as const satisfies Partial<Record<StageId, string>>;
type GuardedStageId = keyof typeof ROUTE;

const FLEET = 'trailhead / us-central1-a / acli / team';
const EVAL_ONLY: AgentRow = { agent: 'coder_agent', env: 'dev', target: 'none', where: 'acme-dev', state: 'Eval results only', you_can: ['view'], stage: 'Build', has_evals: true, has_traces: false };
const EXTENSION: AgentRow = { agent: 'elia', target: 'substrate', kind: 'actor', fleet: FLEET, where: FLEET, state: 'awake', you_can: ['view', 'chat'], stage: 'Prod', harness: 'claude-code', extension: 'substrate', extension_label: 'Substrate' };
const DEPLOYED: AgentRow = { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' };
const LOCAL: AgentRow = { agent: 'billing', target: 'local', where: 'agents/billing', state: 'linked', you_can: ['build', 'eval', 'deploy'], stage: 'Build' };
const ROWS = [EVAL_ONLY, EXTENSION, DEPLOYED, LOCAL];

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

const wrap = (children: React.ReactNode, entry: string) => (
  <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[entry]}>
      {children}
      <Where />
    </MemoryRouter>
  </PlatformQueryProvider>
);

const renderAt = (entry: string) =>
  render(
    wrap(
      <Routes>
        <Route path="/*" element={<AppRoutes />} />
      </Routes>,
      entry,
    ),
  );

const where = () => screen.getByTestId('where').textContent;
const stateOf = (stage: StageId) => document.getElementById(`acc-not-for-agent-${stage}-state`);

beforeEach(() => {
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
  const client = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }) });
  testHubClient = client;
  setAgentEvalDataOverride('coder_agent', true);
  for (const app of ['elia', 'demo_tools', 'billing']) setAgentEvalDataOverride(app, false);
  // None of them runs a local probe unless a test registers one.
  for (const app of ['coder_agent', 'elia', 'demo_tools', 'billing']) setAppHasLocalRepo(app, false);
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
});

const ALL = Object.keys(ROUTE) as GuardedStageId[];

describe('a stage with nothing for the agent says so, in place', () => {
  const cases: { agent: string; applies: GuardedStageId[]; runsOn: string; body?: null }[] = [
    { agent: 'coder_agent', applies: ['eval-runs'], runsOn: 'No endpoint' },
    { agent: 'elia', applies: ['traces'], runsOn: 'Substrate' },
    {
      agent: 'demo_tools',
      applies: ['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'],
      runsOn: 'Cloud Run',
      body: null,
    },
  ];

  it.each(cases)('$agent: every stage that does not apply names the agent and what runs it, with Clear filter', async ({ agent, applies, runsOn }) => {
    for (const stage of ALL.filter((s) => !applies.includes(s))) {
      const entry = `/agents/${agent}${ROUTE[stage]}`;
      renderAt(entry);
      await waitFor(() => expect(stateOf(stage)).toBeTruthy());
      // No redirect: the URL is the one asked for, and the stage's page never mounted.
      expect(where()).toBe(entry);
      expect(screen.queryByTestId('page')).toBeNull();
      const state = stateOf(stage)!;
      expect(state.textContent).toMatch(new RegExp(`^.+ isn’t available for ${agent} \\(${runsOn}\\)`));
      const buttons = state.querySelectorAll('button');
      expect(buttons).toHaveLength(1);
      expect(buttons[0].textContent).toBe('Clear filter');
      cleanup();
    }
  });

  it('Clear filter stays on the stage and drops the agent, keeping the other query keys', async () => {
    renderAt(`/agents/coder_agent${ROUTE.datasets}?scope=group:team-a`);
    await waitFor(() => expect(stateOf('datasets')).toBeTruthy());
    fireEvent.click(stateOf('datasets')!.querySelector('button')!);
    await waitFor(() => expect(where()).not.toContain('/agents/'));
    expect(where()).toContain(ROUTES.DEV_TOOLS_ADK_DATASETS);
    expect(where()).toContain('scope=group');
  });

  it('fires no read for a stage the agent does not have', async () => {
    const reads: string[] = [];
    const spy = (name: string) => async () => (reads.push(name), { schema: 'x', rows: [], runs: [], traces: [], datasets: [], revisions: [], logs: [], notes: [] } as never);
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
      listTraces: spy('listTraces'),
      listLogs: spy('listLogs'),
      listRevisions: spy('listRevisions'),
      listEvalDatasets: spy('listEvalDatasets'),
      getTraceSeries: spy('getTraceSeries'),
    } as never);
    testHubClient = client;
    for (const stage of ['traces', 'deployments', 'datasets', 'monitoring'] as const) {
      renderAt(`/agents/coder_agent${ROUTE[stage]}`);
      await waitFor(() => expect(stateOf(stage)).toBeTruthy());
      cleanup();
    }
    expect(reads).toEqual([]);
  });

  it('has no command, permission or raw error text', async () => {
    for (const [agent, stage] of [['coder_agent', 'traces'], ['coder_agent', 'inspector'], ['elia', 'deployments']] as const) {
      renderAt(`/agents/${agent}${ROUTE[stage]}`);
      await waitFor(() => expect(stateOf(stage)).toBeTruthy());
      const state = stateOf(stage)!;
      expect(state.querySelector('[data-adk-command]')).toBeNull();
      expect(state.textContent).not.toMatch(/agents-cli|permission|access|role|denied|404|BigQuery|unreachable|actor/i);
      cleanup();
    }
  });
});

describe('an agent the stage applies to gets its page', () => {
  it.each([
    ['billing', ['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'] as GuardedStageId[]],
    ['demo_tools', ['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'] as GuardedStageId[]],
    ['elia', ['traces'] as GuardedStageId[]],
    ['coder_agent', ['eval-runs'] as GuardedStageId[]],
  ])('%s', async (agent, stages) => {
    for (const stage of stages) {
      const entry = `/agents/${agent}${ROUTE[stage]}`;
      renderAt(entry);
      expect((await screen.findByTestId('page')).textContent).toBe(stage);
      expect(where()).toBe(entry);
      cleanup();
    }
  });

  it('opens every stage as before with no agent in scope', async () => {
    renderAt(ROUTE.datasets);
    expect((await screen.findByTestId('page')).textContent).toBe('datasets');
  });
});

describe('no flash before the facts are loaded', () => {
  it('shows a loading state, never the page, the shared state or a redirect, until the hub rows are in', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => {
        await gate;
        return { schema: 'agents-list/v1', rows: ROWS, notes: [] };
      },
    });
    resetAgentTabRulesForTests();
    testHubClient = client;
    setAgentEvalDataOverride('coder_agent', true);
    const entry = `/agents/coder_agent${ROUTE.datasets}`;
    render(
      wrap(
        <Routes>
          <Route
            path="/agents/:app/datasets"
            element={
              <StageGuard stage="datasets">
                <div data-testid="page">datasets</div>
              </StageGuard>
            }
          />
        </Routes>,
        entry,
      ),
    );
    await waitFor(() => expect(document.getElementById('acc-stage-datasets-loading-state')).toBeTruthy());
    expect(document.querySelector('[data-async-surface="acc-stage-datasets"][data-async-state="loading"]')).toBeTruthy();
    expect(screen.queryByTestId('page')).toBeNull();
    expect(stateOf('datasets')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(where()).toBe(entry);
    await act(async () => release());
    await waitFor(() => expect(stateOf('datasets')).toBeTruthy());
    expect(screen.queryByTestId('page')).toBeNull();
    expect(where()).toBe(entry);
  });
});

describe('slow reads do not hold a page that does not need them', () => {
  const hang = (extra: Record<string, unknown>) => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
      ...extra,
    } as never);
    resetAgentTabRulesForTests();
    testHubClient = client;
  };

  it('opens the Playground of a local agent and Datasets of a Cloud Run agent while the eval-runs read never answers', async () => {
    hang({ listEvalRuns: () => new Promise(() => {}) });
    renderAt(`/agents/billing${ROUTE.playground}`);
    expect((await screen.findByTestId('page', undefined, { timeout: 1500 })).textContent).toBe('playground');
    cleanup();
    renderAt(`/agents/demo_tools${ROUTE.datasets}`);
    expect((await screen.findByTestId('page', undefined, { timeout: 1500 })).textContent).toBe('datasets');
  });

  const withHangingProbe = (fn: () => Promise<void>) => async () => {
    const unregister = registerArchetype({
      id: 'hanging-probe-test',
      label: 'Hanging Probe',
      claims: () => false,
      probe: {
        detect: () => new Promise(() => {}),
        subscribe: () => () => {},
        getRevision: () => 0,
        isAnswered: () => false,
      },
    });
    try {
      await fn();
    } finally {
      unregister();
    }
  };

  it('opens Deployments of a local agent without waiting for the runtime probe', withHangingProbe(async () => {
    const base = createFakeHubClient({ transport: 'http' });
    hang({
      runtime: (target: Parameters<typeof base.runtime>[0]) => ({
        ...base.runtime(target),
        request: () => new Promise(() => {}),
      }),
    });
    resetArchetypeProbes();
    renderAt(`/agents/billing${ROUTE.deployments}`);
    expect((await screen.findByTestId('page', undefined, { timeout: 1500 })).textContent).toBe('deployments');
  }));

  it('still waits for the probe on Instances, a page whose rule reads it', withHangingProbe(async () => {
    const base = createFakeHubClient({ transport: 'http' });
    hang({
      runtime: (target: Parameters<typeof base.runtime>[0]) => ({
        ...base.runtime(target),
        request: () => new Promise(() => {}),
      }),
    });
    resetArchetypeProbes();
    render(
      wrap(
        <Routes>
          <Route
            path="/agents/:app/guard"
            element={
              <StageGuard stage="instances" label={ADK_NAV_INSTANCES} probe>
                <div data-testid="page">instances</div>
              </StageGuard>
            }
          />
        </Routes>,
        '/agents/billing/guard',
      ),
    );
    await waitFor(() => expect(document.getElementById('acc-stage-instances-loading-state')).toBeTruthy());
    expect(document.querySelector('[data-async-surface="acc-stage-instances"][data-async-state="loading"]')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('page')).toBeNull();
    expect(stateOf('instances')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  }));
});
