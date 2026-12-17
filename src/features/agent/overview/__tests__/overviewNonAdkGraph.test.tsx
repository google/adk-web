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

/**
 * Guards Overview and `buildGraph` runtime probing:
 * - Overview renders no graph section by design, so opening Overview never probes `/list-apps`
 *   or `/app-info` (saving a local startup or Cloud Run cold start on every open).
 * - `buildGraph` (used by Inspect and Playground) skips `/app-info` on explicit non-ADK rows
 *   and still probes ADK and unknown-metadata rows (e.g. `hub add <resource>` without `--framework`).
 */
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import {
  clearAgentsListCache,
  clearHubClientCaches,
  type AgentRow,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import {
  buildGraph,
  clearRuntimeAppNameCache,
  rowsAdvertiseAdkAppInfo,
} from '../../../../platform/core/runtimeScope.ts';
import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';
import type { AdkAppGraph } from '../../../../platform/core/adkTypes.ts';
import { keys } from '../../../../platform/core/state.ts';
import { overviewKeyMetricsStore } from '../../../../platform/shared/keyMetricsStore.ts';
import { AgentOverviewPage } from '../AgentOverviewPage.tsx';

const LANGGRAPH_ROW: AgentRow = {
  agent: 'demo-langgraph',
  env: 'dev',
  target: 'cloud_run',
  where: 'projects/acme-dev/locations/us-central1/services/demo-langgraph',
  state: 'deployed',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  project: 'acme-dev',
  framework: 'custom',
  protocols: ['a2a'],
  url: 'https://demo-langgraph-123.us-central1.run.app',
  active_revision: 'demo-langgraph-00005-shx',
  lifecycle: {
    stage: 'Ship',
    entered_at: '2026-11-06T11:11:09Z',
    gates: [],
    blockers: [],
    next_action: { label: 'Run evals', route: 'eval-runs' },
    loop: { closes: { done: false, evidence: null }, lap: 0 },
  },
};

const ADK_DEPLOYED_ROW: AgentRow = {
  agent: 'pirate-r10',
  env: 'dev',
  target: 'cloud_run',
  where: 'projects/acme-dev/locations/us-central1/services/pirate-r10-dev',
  state: 'deployed',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  project: 'acme-dev',
  framework: 'google-adk',
  protocols: ['adk', 'a2a'],
  url: 'https://pirate-r10-dev-123.us-central1.run.app',
  active_revision: 'pirate-r10-dev-00001-xcg',
  lifecycle: {
    stage: 'Ship',
    entered_at: '2026-11-28T04:40:59Z',
    gates: [],
    blockers: [],
    next_action: { label: 'Run evals', route: 'eval-runs' },
    loop: { closes: { done: false, evidence: null }, lap: 0 },
  },
};

const ADK_LOCAL_ROW: AgentRow = {
  agent: 'pirate-r10',
  target: 'local',
  where: '/tmp/work/pirate-r10',
  state: 'not deployed',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
  framework: 'google-adk',
  lifecycle: {
    stage: 'Evaluate',
    entered_at: '2026-11-28T04:40:59Z',
    gates: [],
    blockers: [],
    next_action: { label: 'Deploy to dev', route: 'deployments' },
    loop: { closes: { done: false, evidence: null }, lap: 0 },
  },
};

let activeQc: QueryClient | null = null;
let testHubClient: HubClient | undefined;

function renderOverview(app: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  activeQc = qc;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_HOME}`]}>
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_HOME}`} element={<AgentOverviewPage />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

afterEach(async () => {
  cleanup();
  if (activeQc) {
    await activeQc.cancelQueries();
    activeQc.clear();
    activeQc = null;
  }
  clearRuntimeAppNameCache();
  clearAgentsListCache();
  clearHubClientCaches();
  testHubClient = undefined;
});

describe('Overview drops /app-info probe and buildGraph guards explicit non-ADK rows', () => {
  it('rowsAdvertiseAdkAppInfo skips only explicit non-ADK rows and allows ADK and unknown-metadata rows', () => {
    expect(rowsAdvertiseAdkAppInfo([LANGGRAPH_ROW])).toBe(false);
    expect(rowsAdvertiseAdkAppInfo([{ ...LANGGRAPH_ROW, protocols: undefined, framework: 'custom' }])).toBe(false);
    expect(rowsAdvertiseAdkAppInfo([ADK_DEPLOYED_ROW])).toBe(true);
    expect(rowsAdvertiseAdkAppInfo([{ ...ADK_DEPLOYED_ROW, protocols: undefined, framework: 'google-adk' }])).toBe(true);
    // Unknown metadata (e.g. `hub add <resource>` without `--framework`, or older records) keeps probing in buildGraph.
    expect(rowsAdvertiseAdkAppInfo([{ ...LANGGRAPH_ROW, protocols: undefined, framework: undefined }])).toBe(true);
  });

  it('never probes /list-apps or /app-info when opening Overview of local ADK, deployed ADK, or non-ADK agents', async () => {
    for (const row of [ADK_LOCAL_ROW, ADK_DEPLOYED_ROW, LANGGRAPH_ROW]) {
      const getAppInfo = vi.fn(async () => ({ name: 'app', rootAgentName: row.agent, agents: {} }));
      const listRuntimeApps = vi.fn(async () => ['app']);
      testHubClient = createFakeHubClient({
          transport: 'http',
          listAgents: async () => ({ schema: 'agents-list/v1', rows: [row], notes: [] }),
          listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: row.agent, runs: [], notes: [] }),
          listRevisions: async () => ({
            schema: 'revisions/v1',
            agent: row.agent,
            env: row.env ?? 'dev',
            ...(row.active_revision ? { current: row.active_revision } : {}),
            traffic: [],
            revisions: [],
          }),
          getAppInfo,
          listRuntimeApps,
          listApps: listRuntimeApps,
        });

      renderOverview(row.agent);

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: row.agent })).toBeTruthy();
      });
      expect(getAppInfo).not.toHaveBeenCalled();
      expect(listRuntimeApps).not.toHaveBeenCalled();

      cleanup();
      if (activeQc) {
        await activeQc.cancelQueries();
        activeQc.clear();
        activeQc = null;
      }
      clearRuntimeAppNameCache();
      clearAgentsListCache();
      clearHubClientCaches();
    }
  });

  it('buildGraph skips explicit non-ADK rows and still probes ADK and unknown-metadata rows', async () => {
    const unknownRow: AgentRow = {
      ...ADK_DEPLOYED_ROW,
      agent: 'legacy-adk',
      framework: undefined,
      protocols: undefined,
    };
    const getAppInfo = vi.fn(async (_target, appName: string) => ({
      name: appName,
      rootAgentName: 'legacy_adk',
      agents: { legacy_adk: { name: 'legacy_adk', tools: [] } },
    }));
    const listRuntimeApps = vi.fn(async () => ['app']);
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [LANGGRAPH_ROW, unknownRow], notes: [] }),
      getAppInfo,
      listRuntimeApps,
      listApps: listRuntimeApps,
    });
    // Warm agents list cache (as the app shell does before Inspect/Playground opens).
    await import('../../../../hub/index.ts').then((m) => m.readAgentsList(client));

    // Explicit non-ADK row short-circuits without hitting the runtime.
    const nonAdkGraph = await buildGraph(client, 'demo-langgraph', 'dev');
    expect(nonAdkGraph.note).toBe('unavailable');
    expect(getAppInfo).not.toHaveBeenCalled();
    expect(listRuntimeApps).not.toHaveBeenCalled();

    // Unknown-metadata row still probes /app-info so older or `hub add` records keep their graph.
    const unknownGraph = await buildGraph(client, 'legacy-adk', 'dev');
    expect(unknownGraph.note).toBeUndefined();
    expect(unknownGraph.root_agent.name).toBe('legacy_adk');
    expect(getAppInfo).toHaveBeenCalledTimes(1);
  });

  it('reactively updates Overview model and tools KPI tiles when Inspect/Playground caches the graph later', async () => {
    const store = overviewKeyMetricsStore('builder', 'pirate-r10');
    store.set(['model', 'tools']);
    const getAppInfo = vi.fn(async () => ({ name: 'app', rootAgentName: 'pirate_r10', agents: {} }));
    const listRuntimeApps = vi.fn(async () => ['app']);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [ADK_DEPLOYED_ROW], notes: [] }),
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: 'pirate-r10', runs: [], notes: [] }),
        listRevisions: async () => ({
          schema: 'revisions/v1',
          agent: 'pirate-r10',
          env: 'dev',
          current: 'pirate-r10-dev-00001-xcg',
          traffic: [],
          revisions: [],
        }),
        getAppInfo,
        listRuntimeApps,
        listApps: listRuntimeApps,
      });

    try {
      renderOverview('pirate-r10');

      await waitFor(() => {
        expect(document.getElementById('agent-kpis-model')).toBeTruthy();
        expect(document.getElementById('agent-kpis-tools')).toBeTruthy();
      });
      expect(getAppInfo).not.toHaveBeenCalled();
      expect(document.getElementById('agent-kpis-tools')?.textContent).toContain('–');

      // Inspect or Playground populates `keys.graph(app)` later; passive subscription updates Overview without a fetch.
      const cachedGraph: AdkAppGraph = {
        name: 'pirate-r10',
        root_agent: {
          name: 'pirate_r10',
          model: 'gemini-2.5-flash-lite',
          tools: [{ name: 'translate_to_pirate' }, { name: 'check_compass' }],
        },
      };
      act(() => {
        activeQc!.setQueryData(keys.graph('pirate-r10'), cachedGraph);
      });

      await waitFor(() => {
        expect(document.getElementById('agent-kpis-model')?.textContent).toContain('gemini-2.5-flash-lite');
        expect(document.getElementById('agent-kpis-tools')?.textContent).toContain('2');
      });
      expect(getAppInfo).not.toHaveBeenCalled();
    } finally {
      store.reset();
    }
  });

  it('reactively updates Overview Build KPI tiles when Inspect/Playground caches an env-scoped graph key for a deployed-only agent', async () => {
    const store = overviewKeyMetricsStore('builder', 'cloud-only');
    store.set(['model', 'tools']);

    const getAppInfo = vi.fn(async () => ({ name: 'app', rootAgentName: 'cloud_only', agents: {} }));
    const listRuntimeApps = vi.fn(async () => ['app']);
    const deployedRow: AgentRow = {
      agent: 'cloud-only',
      env: 'prod',
      target: 'cloud_run',
      where: 'proj / us-central1',
      state: 'serving',
      stage: 'Prod',
      you_can: ['view'],
    };

    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [deployedRow], notes: [] }),
      listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: 'cloud-only', runs: [], notes: [] }),
      listRevisions: async () => ({
        schema: 'revisions/v1',
        agent: 'cloud-only',
        env: 'prod',
        current: 'cloud-only-prod-00001-abc',
        traffic: [],
        revisions: [],
      }),
      getAppInfo,
      listRuntimeApps,
      listApps: listRuntimeApps,
    });

    try {
      renderOverview('cloud-only');

      await waitFor(() => {
        expect(document.getElementById('agent-kpis-model')).toBeTruthy();
        expect(document.getElementById('agent-kpis-tools')).toBeTruthy();
      });
      expect(getAppInfo).not.toHaveBeenCalled();
      expect(document.getElementById('agent-kpis-tools')?.textContent).toContain('–');

      const cachedGraph: AdkAppGraph = {
        name: 'cloud-only',
        root_agent: {
          name: 'cloud_only',
          model: 'gemini-2.5-pro',
          tools: [{ name: 'search_docs' }, { name: 'file_ticket' }, { name: 'notify' }],
        },
      };
      act(() => {
        activeQc!.setQueryData([...keys.graph('cloud-only'), 'prod'], cachedGraph);
      });

      await waitFor(() => {
        expect(document.getElementById('agent-kpis-model')?.textContent).toContain('gemini-2.5-pro');
        expect(document.getElementById('agent-kpis-tools')?.textContent).toContain('3');
      });
      expect(getAppInfo).not.toHaveBeenCalled();
    } finally {
      store.reset();
    }
  });
});
