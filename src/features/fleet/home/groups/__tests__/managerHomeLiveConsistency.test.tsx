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
 * Verifies Manager Home and Overview KPIs over live-shaped `HubClient` fixtures anchored on 2026-11-27:
 * 1. Chart x-axes end on the current hub window (Nov 27), never hardcoded Nov 13, and use real row/signal timestamps.
 * 2. Eval coverage headline, caption, and chart agree from one owner even when `fleet-metrics/v1` omits `eval_coverage`.
 * 3. Key metrics Tokens and Estimated spend share `fleet-metrics/v1` with Cost & usage (zero per-agent `trace-series` fan-out),
 *    suppress misleading sub-cent spend delta spikes (`19860.3%`), and keep provenance in hover with clean inline spacing.
 * 4. Security incidents KPI on Overview and Home reads `/api/v1/signals` (`osv` CVE counts) and only shows the gap when unconfigured.
 */
import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { MotionGlobalConfig } from 'framer-motion';
import { ThemeProvider } from '../../../../../contexts/ThemeContext.tsx';
import {
  ACC_KM_GAP_INCIDENTS,
  ACC_KM_GAP_VULNERABILITIES,
  ACC_KM_VULNERABILITIES,
  accAgentsExtrasNote,
  accAgentsUnregisteredNote,
  accFoldedMapAttention,
} from '../../../../../copy.ts';
import { ACC_MM_COST_NO_MTD } from '../../../../../copy/managerMetrics.ts';
import { ROUTES } from '../../../../../routes.ts';
import { AppRoutes } from '../../../../../app/Routes.tsx';
import { clearAgentsListCache, type AgentRow, type EvalRunSummaryDoc, type FleetMetricsDoc, type HubClient, type SignalsDoc, type SourceStatusDoc } from '../../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import { resetHomeGroupStores } from '../../../../../platform/fleet/homeGroupStores.ts';
import { resetKeyMetricsForTests } from '../../../../../platform/shared/keyMetricsStore.ts';
import { resetAccModeForTests, setAccMode } from '../../../../../platform/shared/mode.ts';
import { PlatformQueryProvider } from '../../../../../platform/query/index.ts';
import { AgentKeyMetricsSection } from '../../../../metrics/KeyMetricsSection.tsx';
import { overviewFactsOf, type OverviewFacts } from '../../../../../platform/fleet/agentOverviewModel.ts';
import { StatusCard } from '../../../../../platform/shared/calm/StatusCard.tsx';
import { fleetMetricsQuery } from '../../../../../platform/metrics/readout/index.ts';
import { fleetKpiCatalog } from '../../../../../platform/metrics/fleetKpis.ts';
import { agentKpiCatalog } from '../../../../../platform/metrics/overviewMetrics.ts';
import { saveAccTeam, reloadAccTeams } from '../../../../../platform/navigation/scopeGroups.ts';
import { ManagerHomeProvider, useBuildManagerHomeData, useManagerHomeData } from '../../managerHomeContext.tsx';
import { fleetMapGroupCount, fleetMapGroupSummary } from '../FleetMapGroup.tsx';
import { buildInventoryStatuses } from '../inventoryModel.ts';
import { InventoryCloudDetail, InventoryInDevDetail, InventoryProjectsDetail } from '../inventoryDetails.tsx';
import { KeyMetricsGroupBody } from '../KeyMetricsGroup.tsx';
import { KpisActiveDetail, KpisIncidentsDetail } from '../kpisDetails.tsx';
import { buildGovernanceModel } from '../governanceModel.ts';
import { managerNavSignals } from '../../../manager/managerSignals.ts';

let widthDescriptor: PropertyDescriptor | undefined;
beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1104 });
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAgentsListCache();
  resetAccModeForTests();
  resetKeyMetricsForTests();
  resetHomeGroupStores();
});

afterEach(() => {
  cleanup();
  resetAccModeForTests();
  resetHomeGroupStores();
});

const ManagerKpisAddon: React.FC = () => {
  const data = useBuildManagerHomeData({ openAgent: () => undefined, openAgentIn: () => undefined });
  return (
    <ManagerHomeProvider value={data}>
      <KeyMetricsGroupBody />
    </ManagerHomeProvider>
  );
};

function renderManagerHome(client: HubClient, { withManagerKpis = false }: { withManagerKpis?: boolean } = {}) {
  setAccMode('manager');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_FLEET]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
          {withManagerKpis && <ManagerKpisAddon />}
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

describe('Manager Home live-hub consistency on 2026-11-27', () => {
  it('anchors charts on Nov 27, unifies Eval coverage without fleet eval_coverage, and unifies Tokens + Spend on fleet-metrics/v1', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'pirate-r7b-86cf',
        env: 'dev',
        target: 'cloud_run',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Dev',
        tier: 'dev',
        you_can: ['view', 'chat'],
        create_time: '2026-11-27T22:48:00Z',
        update_time: '2026-11-27T22:48:00Z',
      },
      {
        agent: 'acc-design-agent',
        env: 'dev',
        target: 'agent_runtime',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Dev',
        tier: 'dev',
        you_can: ['view', 'chat'],
        create_time: '2026-11-24T00:51:11Z',
        update_time: '2026-11-24T00:58:33Z',
      },
      {
        agent: 'demo-adk-tools',
        env: 'prod',
        target: 'agent_runtime',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Prod',
        tier: 'prod',
        you_can: ['view', 'chat'],
        create_time: '2026-11-06T10:01:20Z',
        update_time: '2026-11-06T11:09:13Z',
      },
    ];

    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T22:50:00Z',
      end: '2026-11-27T22:50:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 3,
          basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
          coverage: { measured: 3, in_scope: 3 },
          breakdown: [
            { key: 'prod', label: 'prod', value: 1, share: 0.333333 },
            { key: 'dev', label: 'dev', value: 2, share: 0.666667 },
          ],
        },
        {
          id: 'requests',
          label: 'Requests',
          unit: 'count',
          kind: 'count',
          value: 35,
          previous_value: 20,
          delta: 15,
          basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
          coverage: { measured: 3, in_scope: 3 },
        },
        {
          id: 'error_rate',
          label: 'Error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: 0,
          previous_value: 0,
          delta: 0,
          basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
          coverage: { measured: 3, in_scope: 3 },
        },
        {
          id: 'turn_latency_p95',
          label: 'p95 latency',
          unit: 'ms',
          kind: 'percentile',
          value: 7016.3,
          previous_value: null,
          delta: null,
          basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
          coverage: { measured: 2, in_scope: 3 },
        },
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'flow',
          value: 2234,
          previous_value: 1482,
          delta: 752,
          basis: { kind: 'measured', source: 'bigquery', label: 'Tokens · BigQuery' },
          coverage: { measured: 2, in_scope: 3 },
        },
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 0.79,
          // Sub-cent prior ($0.004) must NOT produce a 19,860.3% headline spike.
          previous_value: 0.004,
          delta: 0.786,
          basis: {
            kind: 'estimated',
            source: 'cloudbilling_catalog',
            label: 'Estimated · list price',
            caveats: ['Priced from bundled fallback cache.', '7 of 10 turns priced.'],
          },
          coverage: { measured: 2, in_scope: 3 },
        },
      ],
      agents: [
        {
          agent: 'acc-design-agent',
          env: 'dev',
          target: 'agent_runtime',
          values: {
            tokens: { value: 0, basis: { kind: 'measured', source: 'cloud_trace' } },
            spend: { value: 0.78, basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' } },
          },
        },
        {
          agent: 'pirate-r7b-86cf',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 2234, basis: { kind: 'measured', source: 'bigquery' } },
            spend: { value: 0.01, basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' } },
          },
        },
      ],
      notes: [],
    };

    const signals: SignalsDoc = {
      schema: 'signals/v1',
      signals: [
        {
          id: 'deploy:pirate-r7b-86cf:dev',
          agent: 'pirate-r7b-86cf',
          env: 'dev',
          category: 'deploy',
          kind: 'deploy.failed',
          severity: 'high',
          title: 'Deploy failed',
          reason: 'Deployment failed',
          source: 'deploy',
          first_seen: '2026-11-25T10:00:00Z',
          last_seen: '2026-11-27T10:00:00Z',
          state: 'open',
          admitted_to_attention: true,
          links: {},
        },
        {
          id: 'osv:pirate-r7b-86cf:abc',
          agent: 'pirate-r7b-86cf',
          category: 'security',
          kind: 'osv.lockfile_cves',
          severity: 'high',
          title: '2 high fixable CVEs in uv.lock',
          reason: '2 fixable vulnerabilities',
          evidence: { metric: 'fixable_cves', value: 2, threshold: 'high' },
          source: 'osv',
          first_seen: '2026-11-27T12:00:00Z',
          last_seen: '2026-11-27T12:00:00Z',
          state: 'open',
          admitted_to_attention: false,
          links: {},
        },
      ],
      sources: [
        { source: 'deploy', category: 'deploy', status: 'ready', count: 1 },
        { source: 'osv', category: 'security', status: 'ready', count: 1 },
      ],
      notes: [],
    };

    const evals = {
      schema: 'eval-runs-summary/v1',
      agents: [
        {
          schema: 'eval-runs-list/v1',
          agent: 'pirate-r7b-86cf',
          runs: [{ run_id: 'run-20261127-1', passed: 3, total: 3, created_at: '2026-11-27T22:30:00Z' }],
          gates: [],
          notes: [],
        },
      ],
      errors: [],
      notes: [],
    } as unknown as EvalRunSummaryDoc;

    const getTraceSeriesSpy = vi.fn();
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      getFleetMetrics: async () => fleetMetrics,
      listSignals: async () => signals,
      summarizeEvalRuns: async () => evals,
      getTraceSeries: getTraceSeriesSpy,
    });

    renderManagerHome(client, { withManagerKpis: true });

    // 1. Key metrics reads directly from fleet-metrics/v1 (zero per-agent trace-series fan-out).
    await waitFor(
      () => {
        expect(document.getElementById('acc-manager-home-kpis-tokens')?.textContent).toContain('2,234');
        expect(document.getElementById('acc-g2-spend')?.textContent).toContain('$0.79');
        expect(document.getElementById('acc-g3-issues-chart')).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    expect(getTraceSeriesSpy).not.toHaveBeenCalled();

    const spendKpi = document.getElementById('acc-manager-home-kpis-spend')!;
    expect(spendKpi.textContent).toContain('$0.79');
    expect(spendKpi.textContent).not.toContain('19860');
    expect(spendKpi.textContent).not.toContain('List price');

    // Cost & usage agrees with Key metrics on 7d Spend ($0.79) and keeps Month to date honest.
    const costSpend = document.getElementById('acc-g2-spend')!;
    expect(costSpend.textContent).toContain('$0.79');
    expect(costSpend.textContent).not.toContain('No spend data');
    const costMtd = document.getElementById('acc-g2-spend-mtd')!;
    expect(costMtd.textContent).toContain(ACC_MM_COST_NO_MTD);

    // 2. Eval coverage headline, caption, and chart all agree (1 of 3 = 33%, never — or 0%).
    await waitFor(() => expect(document.getElementById('acc-g1-eval-coverage')?.textContent).toContain('33%'));
    const evalCard = document.getElementById('acc-g1-eval-coverage')!;
    expect(evalCard.textContent).toContain('1 evaluated');
    const invChart = document.getElementById('acc-g1-deployed-chart')!;
    expect(invChart.textContent).toContain('33% covered');
    expect(invChart.textContent).toContain('Production');
    expect(invChart.textContent).toContain('Development');
    expect(invChart.textContent).not.toContain('Nov 27');
    expect(invChart.textContent).not.toContain('0% covered');
    const invReadout = document.getElementById('acc-g1-deployed-chart-readout')!;
    expect(invReadout.textContent).toContain('33% eval coverage');

    // 3. Active issues chart runs Nov 21 .. Nov 27 (never Nov 7 .. Nov 13).
    const issuesChart = document.getElementById('acc-g3-issues-chart')!;
    expect(issuesChart.textContent).toContain('Nov 21');
    expect(issuesChart.textContent).toContain('Nov 27');
    expect(issuesChart.textContent).not.toContain('Nov 13');
    expect(issuesChart.textContent).not.toContain('Nov 7');
  });

  it('shows 100% eval coverage consistently on a local-only evaluated agent (no — headline and no 0% chart)', async () => {
    const localRow: AgentRow = {
      agent: 'pirate-r7b-86cf',
      target: 'local',
      where: '/tmp/pirate-r7b-86cf',
      repo: '/tmp/pirate-r7b-86cf',
      state: 'linked',
      stage: 'Build',
      you_can: ['view', 'chat', 'eval', 'deploy'],
    };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T22:23:00Z',
      end: '2026-11-27T22:23:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 0,
          basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
          coverage: { measured: 1, in_scope: 1 },
          breakdown: [],
        },
      ],
      agents: [],
      notes: [],
    };
    const evals = {
      schema: 'eval-runs-summary/v1',
      agents: [
        {
          schema: 'eval-runs-list/v1',
          agent: 'pirate-r7b-86cf',
          runs: [{ run_id: 'run-local-1', passed: 2, total: 2, created_at: '2026-11-27T22:19:00Z' }],
          gates: [],
          notes: [],
        },
      ],
      errors: [],
      notes: [],
    } as unknown as EvalRunSummaryDoc;

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localRow], notes: [] }),
      getFleetMetrics: async () => fleetMetrics,
      summarizeEvalRuns: async () => evals,
    });

    renderManagerHome(client);

    await waitFor(() => expect(document.getElementById('acc-g1-eval-coverage')?.textContent).toContain('100%'), {
      timeout: 10_000,
    });
    expect(document.getElementById('acc-g1-eval-coverage')?.textContent).toContain('1 evaluated');
    expect(document.getElementById('acc-g1-deployed-chart')?.textContent).toContain('100% covered');
    expect(document.getElementById('acc-g1-deployed-chart')?.textContent).toContain('Local');
    expect(document.getElementById('acc-g1-deployed-chart')?.textContent).not.toContain('Nov 27');
    expect(document.getElementById('acc-g1-deployed-chart-readout')?.textContent).toContain('100% eval coverage');
  });

  it('counts only live serving rows in Inventory & quality (matching Active deployments) and labels missing and eval-only agents', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'live-dev-a',
        env: 'dev',
        target: 'cloud_run',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Dev',
        tier: 'dev',
        you_can: ['view', 'chat'],
        create_time: '2026-11-27T10:00:00Z',
      },
      {
        agent: 'live-dev-b',
        env: 'dev',
        target: 'agent_runtime',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Dev',
        tier: 'dev',
        you_can: ['view', 'chat'],
        create_time: '2026-11-26T10:00:00Z',
      },
      {
        agent: 'missing-prod',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-dev / us-central1',
        project: 'acme-dev',
        state: 'missing',
        state_kind: 'missing',
        stage: 'Prod',
        tier: 'prod',
        you_can: ['view'],
      },
      {
        agent: 'eval-only-bot',
        env: 'dev',
        target: 'none',
        where: 'acme-dev',
        project: 'acme-dev',
        state: 'Eval results only',
        state_kind: 'not-deployed',
        stage: 'Dev',
        has_evals: true,
        you_can: ['view', 'eval'],
      },
    ];
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T22:50:00Z',
      end: '2026-11-27T22:50:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 2,
          basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
          coverage: { measured: 4, in_scope: 4 },
          breakdown: [{ key: 'dev', label: 'dev', value: 2, share: 1 }],
        },
      ],
      agents: [],
      notes: [],
    };
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      getFleetMetrics: async () => fleetMetrics,
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    });

    renderManagerHome(client, { withManagerKpis: true });

    await waitFor(
      () => {
        expect(document.getElementById('acc-g1-agents')?.textContent).toContain('0 Production, 2 Staging & development, 1 missing, 1 eval-only');
        expect(document.getElementById('acc-g1-deployed-chart-readout')?.textContent).toContain('2 cloud agents deployed (0 production, 2 staging & development)');
      },
      { timeout: 10_000 },
    );
    expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('2');
    expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('in 1 env');
  });
});

describe('Security incidents KPI from /api/v1/signals (P7)', () => {
  const localRow: AgentRow = {
    agent: 'pirate-r7e',
    target: 'local',
    where: '/tmp/pirate-r7e',
    repo: '/tmp/pirate-r7e',
    state: 'linked',
    stage: 'Build',
    you_can: ['view', 'chat', 'eval', 'deploy'],
  };
  const facts: OverviewFacts = {
    agent: 'pirate-r7e',
    rows: [localRow],
    runs: [],
    revision: null,
    revisionEnv: null,
  };

  function renderOverviewKpis(client: HubClient) {
    setAccMode('builder');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter>
            <AgentKeyMetricsSection id="overview-kpis" sources={{ facts, graph: null, summaries: [] }} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
  }

  it('does not count OSV vulnerabilities as Security incidents; routes OSV to Vulnerabilities and SCC to Security incidents using /api/v1/sources feeds', async () => {
    const osvSignal = {
      id: 'osv:pirate-r7e:7a7c',
      agent: 'pirate-r7e',
      category: 'security' as const,
      kind: 'osv.lockfile_cves',
      class: 'vulnerability' as const,
      severity: 'high' as const,
      title: '2 high fixable CVEs in uv.lock',
      reason: 'Lockfile has 2 fixable vulnerabilities.',
      evidence: { metric: 'fixable_cves', value: 2, threshold: 'high' },
      source: 'osv',
      first_seen: '2026-11-27T23:00:58Z',
      last_seen: '2026-11-27T23:00:58Z',
      state: 'open' as const,
      admitted_to_attention: false,
      links: { console_url: 'https://osv.dev/vulnerability/GHSA-6655-6qjp-jx7x' },
    };
    const sccIncidentSignal = {
      id: 'scc:pirate-r7e:threat-1',
      agent: 'pirate-r7e',
      category: 'security' as const,
      kind: 'scc.finding',
      class: 'threat' as const,
      severity: 'high' as const,
      title: 'Suspicious egress burst',
      reason: 'SCC detected anomalous outbound traffic.',
      source: 'scc',
      first_seen: '2026-11-27T23:05:00Z',
      last_seen: '2026-11-27T23:05:00Z',
      state: 'open' as const,
      admitted_to_attention: true,
      links: {},
    };

    const osvOnlySources: SourceStatusDoc = {
      schema: 'source-status/v1',
      sources: [
        { id: 'osv', label: 'OSV', category: 'security', status: 'ready', feeds: ['vulnerable_agents', 'lockfile_cves'], requirements: [] },
        { id: 'scc', label: 'Security Command Center', category: 'security', status: 'needs_setup', feeds: ['security_incidents', 'threat_findings', 'vulnerable_agents'], requirements: [] },
        { id: 'agent_anomaly_detection', label: 'Agent Anomaly Detection', category: 'security', status: 'needs_setup', feeds: ['security_incidents', 'agent_anomalies'], requirements: [] },
      ],
      notes: [],
    };
    const osvSignalsDoc: SignalsDoc = {
      schema: 'signals/v1',
      signals: [osvSignal],
      sources: [
        { source: 'osv', category: 'security', status: 'ready', count: 1 },
        { source: 'scc', category: 'security', status: 'needs_setup', count: 0 },
      ],
      notes: [],
    };

    // 1. With only OSV ready, Overview Security incidents keeps the gap (never counts lockfile CVEs as incidents),
    // while Overview Vulnerabilities reports 2.
    const osvClient = createFakeHubClient({
      transport: 'http',
      listSignals: async () => osvSignalsDoc,
      listSources: async () => osvOnlySources,
    });
    const osvRender = renderOverviewKpis(osvClient);
    await waitFor(() => expect(document.getElementById('overview-kpis-incidents')?.textContent).toContain(ACC_KM_GAP_INCIDENTS));
    expect(document.getElementById('overview-kpis-incidents')?.textContent).not.toContain('2');
    osvRender.unmount();

    const osvCatalog = agentKpiCatalog({
      sources: { facts, graph: null, summaries: [] },
      signals: osvSignalsDoc,
      sourcesStatus: osvOnlySources,
    });
    expect(osvCatalog.find((e) => e.key === 'incidents')?.status.detail).toBe(ACC_KM_GAP_INCIDENTS);
    const vulnCard = osvCatalog.find((e) => e.key === 'vulnerabilities')?.status;
    expect(vulnCard).toMatchObject({
      title: ACC_KM_VULNERABILITIES,
      value: '2',
      detail: 'Lockfile CVEs (uv.lock)',
      link: expect.objectContaining({ href: 'https://osv.dev/vulnerability/GHSA-6655-6qjp-jx7x', label: '2 high fixable CVEs in uv.lock' }),
    });
    expect(vulnCard?.hover?.bullets?.map((b) => b.text)).toEqual([
      '2 high fixable CVEs in uv.lock',
      'OSV',
      'Lockfile has 2 fixable vulnerabilities.',
    ]);
    // Signal reason uses the reason slot (never coverage), and external link relies on native <a target=_blank> (no window.open).
    expect(vulnCard?.hover?.bullets?.map((b) => b.attr)).toEqual([
      'data-acc-readout-counts',
      'data-acc-readout-basis',
      'data-acc-readout-reason',
    ]);
    expect(vulnCard?.link?.onOpen).toBeUndefined();

    // 2. When SCC (feeds: security_incidents) is ready, Security incidents counts ONLY incident signals (1),
    // never adding OSV's 2 CVEs; Vulnerabilities keeps OSV's 2.
    const sccReadySources: SourceStatusDoc = {
      schema: 'source-status/v1',
      sources: [
        { id: 'osv', label: 'OSV', category: 'security', status: 'ready', feeds: ['vulnerable_agents', 'lockfile_cves'], requirements: [] },
        { id: 'scc', label: 'Security Command Center', category: 'security', status: 'ready', feeds: ['security_incidents', 'threat_findings', 'vulnerable_agents'], requirements: [] },
      ],
      notes: [],
    };
    const bothSignalsDoc: SignalsDoc = {
      schema: 'signals/v1',
      signals: [osvSignal, sccIncidentSignal],
      sources: [
        { source: 'osv', category: 'security', status: 'ready', count: 1 },
        { source: 'scc', category: 'security', status: 'ready', count: 1 },
      ],
      notes: [],
    };
    const sccRender = renderOverviewKpis(
      createFakeHubClient({
        transport: 'http',
        listSignals: async () => bothSignalsDoc,
        listSources: async () => sccReadySources,
      }),
    );
    await waitFor(() => expect(document.getElementById('overview-kpis-incidents')?.textContent).toContain('1'));
    expect(document.getElementById('overview-kpis-incidents')?.textContent).not.toContain(ACC_KM_GAP_INCIDENTS);
    sccRender.unmount();

    const fleet = fleetKpiCatalog({ rows: [localRow], servingRows: 0, signals: bothSignalsDoc, sourcesStatus: sccReadySources });
    expect(fleet.find((e) => e.key === 'incidents')?.status.value).toBe('1');
    expect(fleet.find((e) => e.key === 'incidents')?.status.footer?.rows[0]).toMatchObject({ label: 'pirate-r7e', value: '1' });

    // 3. When SCC is ready with 0 incidents, Security incidents shows 0 (not the gap).
    const cleanSccRender = renderOverviewKpis(
      createFakeHubClient({
        transport: 'http',
        listSignals: async () => ({ schema: 'signals/v1', signals: [osvSignal], sources: [{ source: 'scc', category: 'security', status: 'ready', count: 0 }], notes: [] }),
        listSources: async () => sccReadySources,
      }),
    );
    await waitFor(() => expect(document.getElementById('overview-kpis-incidents')?.textContent).toContain('0'));
    expect(document.getElementById('overview-kpis-incidents')?.textContent).not.toContain(ACC_KM_GAP_INCIDENTS);
    cleanSccRender.unmount();

    // 4. When no vulnerability scanner is ready, Vulnerabilities shows its gap.
    const noVulnCatalog = agentKpiCatalog({
      sources: { facts, graph: null, summaries: [] },
      signals: { schema: 'signals/v1', signals: [], sources: [], notes: [] },
      sourcesStatus: { schema: 'source-status/v1', sources: [{ id: 'osv', label: 'OSV', category: 'security', status: 'needs_setup', feeds: ['vulnerable_agents', 'lockfile_cves'], requirements: [] }], notes: [] },
    });
    expect(noVulnCatalog.find((e) => e.key === 'vulnerabilities')?.status.detail).toBe(ACC_KM_GAP_VULNERABILITIES);

    // 5. When /api/v1/sources fails, Security incidents falls back to known incident sources (scc / agent_anomaly_detection)
    // and still excludes vulnerability signals (OSV).
    const erroredSourcesRender = renderOverviewKpis(
      createFakeHubClient({
        transport: 'http',
        listSignals: async () => bothSignalsDoc,
        listSources: async () => {
          throw new Error('sources unavailable');
        },
      }),
    );
    await waitFor(() => expect(document.getElementById('overview-kpis-incidents')?.textContent).toContain('1'));
    expect(document.getElementById('overview-kpis-incidents')?.textContent).not.toContain(ACC_KM_GAP_INCIDENTS);
    erroredSourcesRender.unmount();

    // 6. Vulnerabilities link allows only console.cloud.google.com and osv.dev (rejects untrusted hosts).
    const untrustedCatalog = agentKpiCatalog({
      sources: { facts, graph: null, summaries: [] },
      signals: { ...osvSignalsDoc, signals: [{ ...osvSignal, links: { console_url: 'https://evil.example/vuln' } }] },
      sourcesStatus: osvOnlySources,
    });
    expect(untrustedCatalog.find((e) => e.key === 'vulnerabilities')?.status.link).toBeUndefined();
    const consoleCatalog = agentKpiCatalog({
      sources: { facts, graph: null, summaries: [] },
      signals: { ...osvSignalsDoc, signals: [{ ...osvSignal, links: { console_url: 'https://console.cloud.google.com/security/command-center' } }] },
      sourcesStatus: osvOnlySources,
    });
    expect(consoleCatalog.find((e) => e.key === 'vulnerabilities')?.status.link?.href).toBe('https://console.cloud.google.com/security/command-center');
  });
});

describe('StatusCard inline change, spacing, and external link rel', () => {
  it('keeps shrink-0 on inline change beside detail and sets rel="noopener noreferrer" on external links', () => {
    render(
      <StatusCard
        frame="cell"
        status={{
          id: 'test-spend',
          title: 'Estimated spend, 7 days',
          value: '$0.79',
          change: { direction: 'up', tone: 'neutral', amount: '25.0%', basis: 'vs prior 7 days', label: 'Up 25.0% vs prior 7 days' },
          detail: 'List price',
          link: { href: 'https://osv.dev/vulnerability/GHSA-6655-6qjp-jx7x', label: 'Open', onOpen: () => {} },
        }}
      />,
    );
    const subs = document.querySelectorAll('#test-spend [data-acc-status-sub]');
    expect(subs).toHaveLength(2);
    expect(subs[0].className).toContain('shrink-0');
    expect(subs[1].textContent).toBe('List price');
    const anchor = document.querySelector<HTMLAnchorElement>('#test-spend [data-acc-status-link]')!;
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor.getAttribute('target')).toBe('_blank');
  });

  it('fetches 1-agent /fleet/metrics on direct Manager Overview load so Tokens and Spend populate without visiting Home', async () => {
    setAccMode('manager');
    const getFleetMetrics = vi.fn(async (): Promise<FleetMetricsDoc> => ({
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'count',
          value: 2086,
          basis: { kind: 'measured', source: 'bigquery' },
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 0.0105,
          basis: { kind: 'estimated', source: 'bigquery' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'pirate-r11',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 2086, basis: { kind: 'measured', source: 'bigquery' } },
            spend: { value: 0.0105, basis: { kind: 'estimated', source: 'bigquery' } },
          },
        },
      ],
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      getFleetMetrics,
      getTraceSeries: async () => ({
        schema: 'trace-series/v1',
        agent: 'pirate-r11',
        env: 'dev',
        source: 'bigquery',
        since: '2026-11-21T00:00:00Z',
        until: '2026-11-28T00:00:00Z',
        bucket_seconds: 86400,
        tokens: true,
        complete: true,
        buckets: [],
      }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Even when Home already cached a team-filtered / capped fleet-metrics doc lacking `pirate-r11`,
    // Manager Overview must still fetch 1-agent `/fleet/metrics` for this agent.
    qc.setQueryData<FleetMetricsDoc>(fleetMetricsQuery({ range: '7d' }, client).queryKey, {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [],
      agents: [{ agent: 'other-team-agent', env: 'dev', target: 'cloud_run', values: {} }],
      notes: [],
    });
    const row: AgentRow = {
      agent: 'pirate-r11',
      env: 'dev',
      target: 'cloud_run',
      where: 'proj / us-central1',
      state: 'serving',
      state_kind: 'serving',
      stage: 'Dev',
      you_can: ['view'],
    };
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <AgentKeyMetricsSection
            id="mgr-direct-overview"
            agent="pirate-r11"
            sources={{
              facts: overviewFactsOf('pirate-r11', [row], null),
              graph: null,
              summaries: [],
            }}
          />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(getFleetMetrics).toHaveBeenCalledWith({ range: '7d', agent: ['pirate-r11'] }, expect.anything()));
    await waitFor(() => expect(document.getElementById('mgr-direct-overview-tokens')?.textContent).toContain('2,086'));
    expect(document.getElementById('mgr-direct-overview-spend')?.textContent).toContain('$0.011');
    expect(document.getElementById('mgr-direct-overview-spend')?.textContent).not.toContain('Spend is not on the hub yet');
  });

  it('scopes Manager Home KPIs to the active team filter without firing duplicate unscoped fleet-metrics, signals, or sources requests', async () => {
    setAccMode('manager');
    reloadAccTeams();
    const teamId = saveAccTeam('Payments', ['proj-pay']);

    const rows: AgentRow[] = [
      {
        agent: 'pay-bot',
        env: 'prod',
        target: 'cloud_run',
        project: 'proj-pay',
        where: 'proj-pay / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
      },
      {
        agent: 'org-bot',
        env: 'prod',
        target: 'cloud_run',
        project: 'proj-org',
        where: 'proj-org / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
      },
    ];
    const teamDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        { id: 'tokens', label: 'Tokens', unit: 'tokens', kind: 'count', value: 100, basis: { kind: 'measured', source: 'bigquery' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'spend', label: 'Estimated spend', unit: 'usd', kind: 'flow', value: 0.05, basis: { kind: 'estimated', source: 'bigquery' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 10, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'error_rate', label: 'Error rate', unit: 'ratio', kind: 'ratio', value: 0.1, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 1, in_scope: 1 } },
      ],
      agents: [
        {
          agent: 'pay-bot',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: { value: 100, basis: { kind: 'measured', source: 'bigquery' } },
            spend: { value: 0.05, basis: { kind: 'estimated', source: 'bigquery' } },
            requests: { value: 10, basis: { kind: 'measured', source: 'cloud_monitoring' } },
            error_rate: { value: 0.1, basis: { kind: 'measured', source: 'cloud_monitoring' } },
          },
        },
      ],
      notes: [],
    };
    const orgDoc: FleetMetricsDoc = {
      ...teamDoc,
      metrics: [
        { id: 'tokens', label: 'Tokens', unit: 'tokens', kind: 'count', value: 987_700, basis: { kind: 'measured', source: 'bigquery' }, coverage: { measured: 2, in_scope: 2 } },
        { id: 'spend', label: 'Estimated spend', unit: 'usd', kind: 'flow', value: 50.05, basis: { kind: 'estimated', source: 'bigquery' }, coverage: { measured: 2, in_scope: 2 } },
        { id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 99_000, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 2, in_scope: 2 } },
        { id: 'error_rate', label: 'Error rate', unit: 'ratio', kind: 'ratio', value: 0.01, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 2, in_scope: 2 } },
      ],
    };

    const getFleetMetrics = vi.fn(async (query?: { project?: string; agent?: readonly string[] }) =>
      query?.project === 'proj-pay' && query?.agent?.length === 1 && query.agent[0] === 'pay-bot' ? teamDoc : orgDoc,
    );
    const listSignals = vi.fn(async (): Promise<SignalsDoc> => ({
      schema: 'signals/v1',
      signals: [],
      sources: [],
      notes: [],
    }));
    const listSources = vi.fn(async (): Promise<SourceStatusDoc> => ({
      schema: 'source-status/v1',
      sources: [],
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      getFleetMetrics,
      listSignals,
      listSources,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const Probe: React.FC = () => {
      const data = useManagerHomeData();
      const val = (k: string) => data.kpis.find((e) => e.key === k)?.status.value ?? '';
      return (
        <div>
          <span data-testid="team-tokens">{val('tokens')}</span>
          <span data-testid="team-spend">{val('spend')}</span>
          <span data-testid="team-requests">{val('requests')}</span>
          <span data-testid="team-errors">{val('errors')}</span>
        </div>
      );
    };
    const Harness: React.FC = () => {
      const data = useBuildManagerHomeData({ openAgent: () => {}, openAgentIn: () => {} });
      return (
        <ManagerHomeProvider value={data}>
          <Probe />
        </ManagerHomeProvider>
      );
    };

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={[`/?scope=group:${teamId}`]}>
            <Harness />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.querySelector('[data-testid="team-tokens"]')?.textContent).toBe('100'));
    expect(document.querySelector('[data-testid="team-spend"]')?.textContent).toBe('$0.050');
    expect(document.querySelector('[data-testid="team-requests"]')?.textContent).toBe('10');
    expect(document.querySelector('[data-testid="team-errors"]')?.textContent).toBe('10%');

    // Every fleet-metrics, signals, and sources read stays scoped to the active team (zero duplicate unscoped reads).
    expect(getFleetMetrics).toHaveBeenCalledTimes(1);
    expect(getFleetMetrics).toHaveBeenCalledWith({ range: '7d', project: 'proj-pay', agent: ['pay-bot'] }, expect.anything());
    expect(listSignals).toHaveBeenCalledTimes(1);
    expect(listSignals).toHaveBeenCalledWith({ view: 'all', project: 'proj-pay' }, expect.anything());
    expect(listSources).toHaveBeenCalledTimes(1);
    expect(listSources).toHaveBeenCalledWith({ project: 'proj-pay' }, expect.anything());
  });

  it('keeps every Manager mode card, folded summary, and detail table count mutually consistent on a mixed fleet', async () => {
    const rows: AgentRow[] = [
      // 1. Live prod core agent (with a firing alert)
      {
        agent: 'prod-bot',
        env: 'prod',
        target: 'cloud_run',
        where: 'proj-main / us-central1',
        project: 'proj-main',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view', 'chat'],
        registered: true,
        model: 'gemini-2.5-pro',
      },
      // 2. Non-prod serving core agent (in development + cloud)
      {
        agent: 'dev-bot',
        env: 'dev',
        target: 'cloud_run',
        where: 'proj-dev / us-central1',
        project: 'proj-dev',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Dev',
        you_can: ['view', 'chat'],
        registered: true,
        model: 'gemini-2.5-flash',
      },
      // 3. Missing-prod agent (NOT serving, so in development, NOT cloud)
      {
        agent: 'missing-prod-bot',
        env: 'prod',
        target: 'cloud_run',
        where: 'proj-main / us-central1',
        project: 'proj-main',
        state: 'missing',
        state_kind: 'missing',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
      },
      // 4. Local-only agent (in development, NOT cloud)
      {
        agent: 'local-only-bot',
        target: 'local',
        where: '/tmp/local-only-bot',
        state: 'linked',
        state_kind: 'local',
        stage: 'Build',
        you_can: ['view', 'chat'],
        registered: false,
      },
      // 5. Eval-only agent (target: 'none', in development, NOT cloud)
      {
        agent: 'eval-only-bot',
        target: 'none',
        where: 'proj-eval',
        project: 'proj-eval',
        state: 'eval results only',
        state_kind: 'not-deployed',
        stage: 'Build',
        you_can: ['view'],
        registered: true,
      },
      // 6. Extension serving agent (cloud agent, excluded from core Active deployments)
      {
        agent: 'ext-actor',
        env: 'prod',
        target: 'agent_runtime',
        extension: 'actor_pool',
        where: 'proj-ext / us-central1',
        project: 'proj-ext',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
      },
      // 7. Unregistered catalog agent deployed to TWO environments (must count as 1 shadow agent, not 2)
      {
        agent: 'unreg-multi-env',
        env: 'dev',
        target: 'cloud_run',
        where: 'proj-dev / us-central1',
        project: 'proj-dev',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Dev',
        you_can: ['view'],
        registered: false,
      },
      {
        agent: 'unreg-multi-env',
        env: 'prod',
        target: 'cloud_run',
        where: 'proj-main / us-central1',
        project: 'proj-main',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: false,
      },
      // 8. Unlisted shadow service in a shadow-only project (must NOT inflate Projects detail above Projects card)
      {
        agent: 'rogue-svc',
        env: 'prod',
        target: 'cloud_run',
        where: 'proj-shadow-only / us-central1',
        project: 'proj-shadow-only',
        state: 'unlisted',
        state_kind: 'unlisted',
        stage: 'Prod',
        you_can: ['view'],
      },
    ];

    const signalsDoc: SignalsDoc = {
      schema: 'signals/v1',
      signals: [
        {
          id: 'alert-prod-bot',
          agent: 'prod-bot',
          env: 'prod',
          category: 'reliability',
          kind: 'cloud-monitoring.alert',
          severity: 'high',
          title: '5xx spike on prod-bot',
          reason: 'Error rate exceeded 5%',
          source: 'cloud_monitoring',
          first_seen: '2026-11-27T10:00:00Z',
          last_seen: '2026-11-27T10:05:00Z',
          state: 'open',
          admitted_to_attention: true,
          links: {},
        },
        {
          id: 'osv-prod-bot',
          agent: 'prod-bot',
          category: 'security',
          kind: 'osv.lockfile_cves',
          class: 'vulnerability',
          severity: 'high',
          title: '3 fixable CVEs in uv.lock',
          reason: 'OSV lockfile scan',
          evidence: { metric: 'fixable_cves', value: 3, threshold: 'high' },
          source: 'osv',
          first_seen: '2026-11-27T09:00:00Z',
          last_seen: '2026-11-27T09:00:00Z',
          state: 'open',
          admitted_to_attention: false,
          links: {},
        },
        {
          id: 'scc-prod-bot',
          agent: 'prod-bot',
          category: 'security',
          kind: 'scc.finding',
          class: 'threat',
          severity: 'high',
          title: 'Anomalous outbound call',
          reason: 'SCC threat finding',
          source: 'scc',
          first_seen: '2026-11-27T09:30:00Z',
          last_seen: '2026-11-27T09:30:00Z',
          state: 'open',
          admitted_to_attention: true,
          links: {},
        },
      ],
      sources: [
        { source: 'cloud_monitoring', category: 'reliability', status: 'ready', count: 1 },
        { source: 'osv', category: 'security', status: 'ready', count: 1 },
        { source: 'scc', category: 'security', status: 'ready', count: 1 },
      ],
      notes: [],
    };
    const sourcesDoc: SourceStatusDoc = {
      schema: 'source-status/v1',
      sources: [
        { id: 'osv', label: 'OSV', category: 'security', status: 'ready', feeds: ['vulnerable_agents', 'lockfile_cves'], requirements: [] },
        { id: 'scc', label: 'Security Command Center', category: 'security', status: 'ready', feeds: ['security_incidents', 'threat_findings'], requirements: [] },
      ],
      notes: [],
    };

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listSignals: async () => signalsDoc,
      listSources: async () => sourcesDoc,
      getFleetMetrics: async () => ({
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '2026-11-20T00:00:00Z',
        end: '2026-11-27T00:00:00Z',
        metrics: [],
        agents: [],
        notes: [],
      }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    let capturedData: ReturnType<typeof useBuildManagerHomeData> | null = null;
    const Probe: React.FC = () => {
      const data = useManagerHomeData();
      React.useEffect(() => {
        capturedData = data;
      });
      return (
        <div>
          <InventoryCloudDetail />
          <InventoryInDevDetail />
          <InventoryProjectsDetail />
          <KpisActiveDetail />
          <KpisIncidentsDetail />
        </div>
      );
    };
    const Harness: React.FC = () => {
      const data = useBuildManagerHomeData({ openAgent: () => {}, openAgentIn: () => {} });
      return (
        <ManagerHomeProvider value={data}>
          <Probe />
        </ManagerHomeProvider>
      );
    };

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter>
            <Harness />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(capturedData?.agentGroups.length).toBe(7));
    await waitFor(() => expect(capturedData?.signals).toBeTruthy());
    await waitFor(() => expect(capturedData?.sourcesStatus).toBeTruthy());

    const data = capturedData!;
    const inv = buildInventoryStatuses(data);

    // 1. Fleet map has all 8 squares (7 listed + 1 unlisted); Inventory Agents focuses on the 6 core listed agents and discloses ext-actor + 1 discovered.
    expect(fleetMapGroupCount(data)).toBe(8);
    expect(inv.get('agents')?.value).toBe('6');
    expect(inv.get('agents')?.detail).toBe(accAgentsExtrasNote(1, 1));

    // 2. Folded Fleet map attention reflects firing Cloud Monitoring alerts from signals/v1 (prod-bot + missing-prod-bot = 2).
    expect(fleetMapGroupSummary(data)).toBe(accFoldedMapAttention(2));

    // 3. Cloud agents card (3 serving core agents: prod-bot, dev-bot, unreg-multi-env; excludes ext-actor) matches InventoryCloudDetail rows and Active deployments.
    expect(inv.get('cloud')?.value).toBe('3');
    expect(document.querySelectorAll('#acc-detail-inventory-cloud-table tbody tr')).toHaveLength(3);

    // 4. In development card (4: dev-bot, missing-prod-bot, local-only-bot, eval-only-bot) matches InventoryInDevDetail rows
    //    AND its footer accounts for missing + eval-only agents so counts sum to 4.
    expect(inv.get('in-dev')?.value).toBe('4');
    expect(inv.get('in-dev')?.footerChart?.caption).toContain('1 missing');
    expect(inv.get('in-dev')?.footerChart?.caption).toContain('1 eval-only');
    expect(document.querySelectorAll('#acc-detail-inventory-in-dev-table tbody tr')).toHaveLength(4);

    // 5. Projects card (3 core projects: proj-main, proj-dev, proj-eval; excludes extension-only proj-ext and shadow-only) matches InventoryProjectsDetail rows.
    expect(inv.get('projects')?.value).toBe('3');
    expect(document.querySelectorAll('#acc-detail-inventory-projects-table tbody tr')).toHaveLength(3);

    // 6. Active deployments card (3 serving core agents: prod-bot, dev-bot, unreg-multi-env; excludes ext-actor)
    //    matches KpisActiveDetail rows exactly.
    expect(data.kpis.find((k) => k.key === 'active')?.status.value).toBe('3');
    expect(document.querySelectorAll('#acc-detail-kpis-active-table tbody tr')).toHaveLength(3);

    // 7. Security incidents card (1 SCC threat, NOT OSV CVEs) matches KpisIncidentsDetail rows exactly.
    expect(data.kpis.find((k) => k.key === 'incidents')?.status.value).toBe('1');
    const incidentRows = document.querySelectorAll('#acc-detail-kpis-incidents-table tbody tr');
    expect(incidentRows).toHaveLength(1);
    expect(document.getElementById('acc-detail-kpis-incidents-table')?.textContent).toContain('Anomalous outbound call');
    expect(document.getElementById('acc-detail-kpis-incidents-table')?.textContent).not.toContain('3 fixable CVEs');

    // 8. Governance Shadow agents deduplicates multi-env unregistered agents (2 distinct: unreg-multi-env + rogue-svc),
    //    matching managerNavSignals.
    const gov = buildGovernanceModel(data);
    expect(gov.shadows).toHaveLength(2);
    expect(gov.statuses.get('shadow')?.value).toBe('2');
    expect(managerNavSignals(rows, null, signalsDoc.signals).shadowAgents).toBe(2);
  });

  it('reconciles Fleet map count with Inventory Agents without double-counting an agent that has both listed and unlisted rows', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'refund-helper',
        target: 'cloud_run',
        env: 'dev',
        where: 'proj-main / us-central1',
        state: 'serving',
        state_kind: 'serving',
        you_can: ['view', 'chat'],
        stage: 'Dev',
        model: 'gemini-2.5-pro',
      },
      // Same agent name also surfaced as an unlisted row (e.g. second uncataloged service)
      {
        agent: 'refund-helper',
        target: 'cloud_run',
        where: 'proj-main / us-east1',
        state: 'unlisted',
        state_kind: 'unlisted',
        you_can: ['view'],
        stage: 'Dev',
      },
      // Genuine unregistered agent
      {
        agent: 'stray-agent',
        target: 'cloud_run',
        where: 'proj-main / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        you_can: ['view'],
        stage: 'Dev',
      },
      // Non-agent service that must be excluded from both Fleet map and Inventory Agents
      {
        agent: 'billing-api',
        target: 'cloud_run',
        where: 'proj-main / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        other_service: true,
        you_can: ['view'],
        stage: 'Dev',
      },
    ];
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let capturedData: ReturnType<typeof useBuildManagerHomeData> | null = null;
    const Probe: React.FC = () => {
      const data = useManagerHomeData();
      React.useEffect(() => {
        capturedData = data;
      });
      return null;
    };
    const Harness: React.FC = () => {
      const data = useBuildManagerHomeData({ openAgent: () => {}, openAgentIn: () => {} });
      return (
        <ManagerHomeProvider value={data}>
          <Probe />
        </ManagerHomeProvider>
      );
    };

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter>
            <Harness />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(capturedData?.agentGroups.length).toBe(1));
    const data = capturedData!;
    const inv = buildInventoryStatuses(data);

    // 1 listed (refund-helper) + 1 distinct unlisted (stray-agent) = 2 squares; billing-api excluded.
    expect(fleetMapGroupCount(data)).toBe(2);
    expect(inv.get('agents')?.value).toBe('1');
    expect(inv.get('agents')?.detail).toBe(accAgentsUnregisteredNote(1));
  });

  it('keeps Active deployments live while /fleet/metrics is pending and keeps Key metrics intact when hovering an agent in Fleet map', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'refund-helper',
        target: 'cloud_run',
        env: 'dev',
        tier: 'dev',
        where: 'proj-main / us-central1',
        project: 'proj-main',
        state: 'serving',
        state_kind: 'serving',
        you_can: ['view', 'chat'],
        stage: 'Dev',
        model: 'gemini-2.5-pro',
      },
    ];
    let resolveFleetMetrics!: (doc: FleetMetricsDoc) => void;
    const pendingFleetMetrics = new Promise<FleetMetricsDoc>((resolve) => {
      resolveFleetMetrics = resolve;
    });
    const settledFleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens, 7 days',
          unit: 'tokens',
          kind: 'flow',
          value: 7799,
          previous_value: null,
          basis: { kind: 'measured', source: 'cloud_trace', label: 'Traces' },
          coverage: { measured: 1, in_scope: 1 },
          by_model: [{ key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 7799 }],
        },
        {
          id: 'spend',
          label: 'Estimated spend, 7 days',
          unit: 'usd',
          kind: 'flow',
          value: 0.057,
          previous_value: null,
          basis: { kind: 'estimated', source: 'cloud_trace', label: 'List price' },
          coverage: { measured: 1, in_scope: 1 },
          by_model: [{ key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 0.057 }],
        },
      ],
      agents: [
        {
          agent: 'refund-helper',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 7799, basis: { kind: 'measured', source: 'cloud_trace', label: 'Traces' } },
            spend: { value: 0.057, basis: { kind: 'estimated', source: 'cloud_trace', label: 'List price' } },
          },
        },
      ],
      notes: [],
    };
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      getFleetMetrics: () => pendingFleetMetrics,
    });

    renderManagerHome(client, { withManagerKpis: true });

    // While /fleet/metrics is still in flight, Active deployments already renders from rows (not '—').
    await waitFor(() => expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('1'));
    expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('Development');

    // Once /fleet/metrics settles, Tokens and Estimated spend populate too.
    resolveFleetMetrics(settledFleetMetrics);
    await waitFor(() => expect(document.getElementById('acc-manager-home-kpis-tokens')?.textContent).toContain('7,799'));
    expect(document.getElementById('acc-manager-home-kpis-spend')?.textContent).toContain('$0.057');
    expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('1');

    // Hovering refund-helper in the Fleet map opens its hover card without clearing any Key metrics card.
    const tile = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-agent-id="refund-helper"]');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.pointerOver(tile, { clientX: 10, clientY: 10 });
    await waitFor(() => expect(document.querySelector('[data-fleet-hovercard]')?.textContent).toContain('refund-helper'));
    expect(document.getElementById('acc-manager-home-kpis-tokens')?.textContent).toContain('7,799');
    expect(document.getElementById('acc-manager-home-kpis-spend')?.textContent).toContain('$0.057');
    expect(document.getElementById('acc-manager-home-kpis-active')?.textContent).toContain('1');
  });
});
