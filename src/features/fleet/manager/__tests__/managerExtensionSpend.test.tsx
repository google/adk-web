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

// Manager spend & unread extension tests:
// - `buildManagerTeamSummaries` aggregates per-agent spend when passed from `fleet-metrics/v1`
// - `Cost & usage` reads `fleet-metrics/v1` (`Spend` and `Month to date`) and `signals/v1` (`budget.breach`)
// - Manager Home reports unread extension hooks with `Refresh` instead of an empty state
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, FleetMetricsDoc, HubClient, MetricsDoc, SignalRecord } from '../../../../hub/index.ts';
import { clearAgentsListCache } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { trackHubReads } from '../../../../hub/testing/trackHubReads.ts';
import { ROUTES } from '../../../../routes.ts';
import { resetAccModeForTests, setAccMode } from '../../../../platform/shared/mode.ts';
import { AppRoutes } from '../../../../app/Routes.tsx';
import { ManagerHomeProvider, useBuildManagerHomeData } from '../../home/managerHomeContext.tsx';
import { KeyMetricsGroupBody } from '../../home/groups/KeyMetricsGroup.tsx';
import { withMetricSpend } from '../../../../platform/metrics/fleetKpis.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { buildManagerTeamSummaries } from '../managerModel.ts';
import { overBudgetSignals } from '../managerSignals.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'p/z/c/n';
const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow =>
  ({
    agent,
    target: 'substrate',
    extension: 'substrate',
    extension_label: 'Substrate',
    fleet: FLEET,
    where: FLEET,
    kind: 'actor',
    env: 'dev',
    state: 'ready',
    stage: 'Dev',
    you_can: ['view'],
    ...over,
  }) as AgentRow;

const metrics = (toDate: Record<string, number>): MetricsDoc => ({
  schema: 'metrics/v1',
  window: '7d',
  metrics: [{ id: 'spend_to_date', label: 'Spend to date', unit: 'usd', aggregate: 'latest', total: null, sources: [{ extension: 'substrate', label: 'Substrate', fleet: FLEET, total: null }] }],
  rows: Object.entries(toDate).map(([agent, v]) => ({ agent, env: null, extension: 'substrate', fleet: FLEET, values: { spend_to_date: v } })),
  notes: [],
});

const fleetMetricsFor = (spendByAgent: Record<string, number>): FleetMetricsDoc => {
  const entries = Object.entries(spendByAgent);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  const basis = { kind: 'reported' as const, source: 'substrate', label: 'Reported · Substrate' };
  return {
    schema: 'fleet-metrics/v1',
    range: '7d',
    start: '2026-11-16T00:00:00Z',
    end: '2026-11-23T00:00:00Z',
    metrics: [
      {
        id: 'spend',
        label: 'Spend',
        unit: 'usd',
        kind: 'flow',
        value: total,
        basis,
        coverage: { measured: entries.length, in_scope: entries.length },
      },
      {
        id: 'spend_mtd',
        label: 'Month to date',
        unit: 'usd',
        kind: 'stock',
        value: total,
        basis,
        coverage: { measured: entries.length, in_scope: entries.length },
      },
    ],
    agents: entries.map(([agent, v]) => ({
      agent,
      env: 'dev',
      target: 'substrate',
      values: {
        spend: { value: v, basis },
        spend_mtd: { value: v, basis },
      },
    })),
    notes: [],
  };
};

describe('withMetricSpend & Manager team summaries', () => {
  it("gives an extension agent's row its running spend as the Estimated spend detail, and leaves a row that has one", () => {
    const own = row('own', { details: [{ label: 'Estimated spend', value: '$9' }] });
    const rows = [row('ivy'), own, row('oak'), { ...row('core'), extension: undefined, fleet: undefined } as AgentRow];
    const out = withMetricSpend(rows, metrics({ ivy: 1.25, own: 99 }));
    expect(out[0].details).toEqual([{ label: 'Estimated spend', value: '$1.25' }]);
    expect(out[1]).toBe(own);
    expect(out[2]).toBe(rows[2]);
    expect(out[3]).toBe(rows[3]);
    expect(withMetricSpend(rows, null)).toBe(rows);
  });

  it('aggregates Teams Spend from fleet-metrics spendByAgent and reads budget.breach signals', () => {
    const rows = [row('ivy'), row('oak')];
    const teams = buildManagerTeamSummaries(groupRowsByAgent(rows), [], new Map([['ivy', 40], ['oak', 2]]));
    expect(teams.map((t) => t.spendUsd)).toEqual([42]);

    const signals: SignalRecord[] = [
      {
        id: 'bud-ivy',
        agent: 'ivy',
        category: 'cost',
        kind: 'budget.breach',
        severity: 'high',
        title: 'Monthly budget exceeded',
        reason: 'MTD $40 > $10',
        evidence: { metric: 'spend_mtd', value: 40, threshold: 10 },
        links: {},
        source: 'budget',
        first_seen: '2026-11-20T00:00:00Z',
        last_seen: '2026-11-20T00:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
    ];
    expect(overBudgetSignals(signals).map((o) => o.agent)).toEqual(['ivy']);
  });
});

const client = (over: Partial<HubClient>, rows: AgentRow[], unread: unknown[] = []): HubClient =>
  createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows, unread }) as never,
    summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    ...over,
  });

function renderManager(route: string, hub: HubClient) {
  clearAgentsListCache();
  testHubClient = hub;
  setAccMode('manager');
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`${route}`]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => resetAccModeForTests());
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('Manager pages over fleet-metrics/v1 spend', () => {
  it('fills Cost & usage Spend and Month to date from fleet-metrics/v1', async () => {
    const hub = trackHubReads(
      client({ getFleetMetrics: async () => fleetMetricsFor({ ivy: 12.5 }) }, [row('ivy')]),
    );
    renderManager(ROUTES.DEV_TOOLS_ADK_FLEET, hub.client);

    await waitFor(
      () => expect(document.getElementById('acc-g2-spend')?.textContent).toContain('$12.5'),
      { timeout: 5000 },
    );
    await hub.settled();
    expect(document.getElementById('acc-g2-spend-mtd')?.textContent).toContain('$12.5');
  });
});

describe('Fleet health over all projects', () => {
  it('shows the same merged spend as Home, including a source with no fleet, when no team is set', async () => {
    const doc: MetricsDoc = {
      ...metrics({}),
      metrics: [{ id: 'spend', label: 'Spend', unit: 'usd', aggregate: 'sum', total: 5, sources: [{ extension: 'billing', label: 'Billing', fleet: null, total: 5 }] }],
    };
    const Harness: React.FC = () => {
      const data = useBuildManagerHomeData({ openAgent: () => undefined, openAgentIn: () => undefined });
      return (
        <ManagerHomeProvider value={data}>
          <KeyMetricsGroupBody />
        </ManagerHomeProvider>
      );
    };
    clearAgentsListCache();
    testHubClient = client({ getMetrics: async () => doc }, [row('ivy')]);
    setAccMode('manager');
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_FLEET]}>
          <Harness />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(document.getElementById('acc-manager-home-kpis-spend')?.textContent).toContain('$5.00'));
    expect(document.getElementById('acc-manager-home-kpis-spend')?.textContent).toContain('Spend, 7 days');
  });
});

describe('Manager pages and an extension the hub could not read', () => {
  const unread = [{ source: 'substrate', label: 'Substrate', fleet: null, reason: 'its hook took longer than 20s.' }];

  it.each([
    ['Fleet', ROUTES.DEV_TOOLS_ADK_FLEET, 'acc-manager-attention-unread'],
  ])('%s with no rows because the hook failed says so, never that there are no agents', async (_name, route, id) => {
    renderManager(route, client({}, [], unread));

    expect(await screen.findByText('Couldn’t read Substrate: its hook took longer than 20s.')).toBeTruthy();
    expect(document.getElementById(id)).toBeTruthy();
    expect(document.querySelector('[id$="-empty"]')).toBeNull();
  });

  it.each([
    ['Fleet', ROUTES.DEV_TOOLS_ADK_FLEET, 'acc-manager-attention-unread'],
  ])('%s says which extension it could not read, with Refresh', async (_name, route, id) => {
    renderManager(route, client({}, [row('ivy')], unread));

    expect((await screen.findByText('Couldn’t read Substrate: its hook took longer than 20s.')).closest(`#${id}`)).toBeTruthy();
    expect(document.getElementById(`${id}-retry`)).toBeTruthy();
    expect(document.getElementById('acc-home-attention-empty')).toBeNull();
  });
});
