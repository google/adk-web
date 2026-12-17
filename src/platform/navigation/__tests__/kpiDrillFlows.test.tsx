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
 * End-to-end flow & invariant tests for the table card and the KPI drill filters:
 *
 * 1. Builder Home `Active deployments` hero & environment footer rows (`Production`, `Staging`, `Development`)
 *    connect coherently into `DeploymentsPick` with active column header filters (`AccHeaderFilter` `[data-filtered]`),
 *    and `DeploymentsPick` renders search in the page header outside `#adk-deployments-pick-card`.
 * 2. Builder Home `Error rate` / `p95 latency` / `Requests` sort `MonitoringPick` by the matching column,
 *    and `Tokens` / `Spend` model rows filter `AllAgentsTable` by the `Model` column facet.
 * 3. Manager Home `KeyMetricsGroup`, `Inventory`, and `Governance` cards link to explicit column-filtered
 *    table states (`?env=`, `?stage=`, `?model=`, `?project=`), including approved models in `GovernanceModelsDetail`.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow, HubClient, HubSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests, setAccMode } from '../../shared/mode.ts';
import { FleetKeyMetricsSection } from '../../../features/metrics/KeyMetricsSection.tsx';
import { resetKeyMetricsForTests } from '../../shared/keyMetricsStore.ts';
import { AllAgentsTable } from '../../../features/fleet/tables/AllAgentsTable.tsx';
import { groupRowsByAgent } from '../../fleet/allAgentsModel.ts';
import { KeyMetricsGroupBody } from '../../../features/fleet/home/groups/KeyMetricsGroup.tsx';
import { buildInventoryCardItems } from '../../../features/fleet/home/groups/inventoryModel.ts';
import { buildGovernanceModel } from '../../../features/fleet/home/groups/governanceModel.ts';
import { ManagerHomeDetailPage } from '../../../features/fleet/home/detail/ManagerHomeDetailPage.tsx';
import { ManagerHomeProvider, useBuildManagerHomeData } from '../../../features/fleet/home/managerHomeContext.tsx';
import { DeploymentsPick, MonitoringPick } from '../../../features/navigation/SectionPicks.tsx';
import { ACC_SCALE_DETAIL_MODEL, ACC_SCALE_DETAIL_OWNER, ACC_SCALE_DETAIL_SPEND, ACC_SCALE_OWNER_YOU } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const SESSION: HubSession = {
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  email: 'builder@example.com',
  catalog_projects: ['proj-alpha', 'proj-beta'],
  capabilities: { cloud_writes: true },
  notes: [],
};

const agentRow = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  where: 'proj-alpha / us-central1',
  env: 'prd',
  stage: 'Prod',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  model: 'gemini-2.5-pro',
  registered: true,
  details: [
    { label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU },
    { label: ACC_SCALE_DETAIL_MODEL, value: 'gemini-2.5-pro' },
    { label: ACC_SCALE_DETAIL_SPEND, value: '$120' },
  ],
  ...over,
});

const SAMPLE_ROWS: AgentRow[] = [
  agentRow('prod_alpha', { env: 'prd', stage: 'Prod' }),
  agentRow('prod_beta', {
    env: 'prd',
    stage: 'Prod',
    model: 'claude-3-5-sonnet',
    details: [
      { label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU },
      { label: ACC_SCALE_DETAIL_MODEL, value: 'claude-3-5-sonnet' },
      { label: ACC_SCALE_DETAIL_SPEND, value: '$340' },
    ],
  }),
  agentRow('dev_only_bot', { env: 'dev', stage: 'Dev' }),
  agentRow('canary_bot', { env: 'dev', stage: 'Dev' }),
  agentRow('canary_bot', { env: 'stg', stage: 'Staging', state: 'failed', state_kind: 'failed', attention: 'Canary failed' }),
  agentRow('failed_deploy_bot', { env: 'stg', stage: 'Staging', state: 'failed', state_kind: 'failed', attention: 'Deploy failed' }),
];

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const ManagerHarness: React.FC<{ children: (data: ReturnType<typeof useBuildManagerHomeData>) => React.ReactNode }> = ({ children }) => {
  const data = useBuildManagerHomeData({
    openAgent: () => undefined,
    openAgentIn: () => undefined,
  });
  return <ManagerHomeProvider value={data}>{children(data)}</ManagerHomeProvider>;
};

function makeClient(rows: readonly AgentRow[] = SAMPLE_ROWS): HubClient {
  return createFakeHubClient({
    transport: 'http',
    getSession: async () => SESSION,
    listSignals: async () => ({
      schema: 'signals/v1',
      signals: [
        {
          id: 'gov-model:prod_beta',
          agent: 'prod_beta',
          env: 'prd',
          category: 'governance',
          kind: 'model.unapproved',
          severity: 'medium',
          title: 'Unapproved model claude-3-5-sonnet',
          reason: 'Model outside policy',
          evidence: { metric: 'model', value: 'claude-3-5-sonnet' },
          links: {},
          source: 'governance',
          first_seen: '2026-11-20T00:00:00Z',
          last_seen: '2026-11-20T00:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
      ],
      sources: [],
      notes: [],
    }),
    listAgents: async () => ({ schema: 'agents-list/v1', rows: [...rows] }),
    getTraceSeries: async (agent, q) => ({
      schema: 'trace-series/v1',
      agent,
      env: q?.env ?? 'prd',
      source: 'cloud_trace',
      since: '',
      until: '',
      bucket_seconds: 86_400,
      tokens: true,
      complete: true,
      buckets: [
        {
          // A day ago, so the bucket stays inside Key metrics' 7-day window (`kpiWindows`) whenever the test runs.
          start: new Date(Date.now() - 86_400_000).toISOString(),
          turns: agent === 'prod_beta' ? 200 : 100,
          errors: agent === 'prod_beta' ? 20 : 1,
          p50_ms: 120,
          p95_ms: agent === 'prod_alpha' ? 2400 : 300,
          input_tokens: 4000,
          output_tokens: 1000,
        },
      ],
    }),
    summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
  });
}

function renderApp(initial: string, client: HubClient) {
  testHubClient = client;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const byAgent = groupRowsByAgent(SAMPLE_ROWS);
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[initial]}>
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <FleetKeyMetricsSection id="acc-home-kpis" mode="builder" rows={SAMPLE_ROWS} />
                  <AllAgentsTable id="acc-home-all" byAgent={byAgent} variant="builder" onOpen={() => undefined} />
                  <Where />
                </>
              }
            />
            <Route
              path="/deployments"
              element={
                <>
                  <DeploymentsPick />
                  <Where />
                </>
              }
            />
            <Route
              path="/monitoring"
              element={
                <>
                  <MonitoringPick />
                  <Where />
                </>
              }
            />
            <Route
              path="/fleet"
              element={
                <ManagerHarness>
                  {() => (
                    <>
                      <KeyMetricsGroupBody />
                      <Where />
                    </>
                  )}
                </ManagerHarness>
              }
            />
            <Route
              path="/fleet-detail/:group/:detail"
              element={
                <>
                  <ManagerHomeDetailPage />
                  <Where />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAccModeForTests();
  resetKeyMetricsForTests();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('Builder Home -> filtered Pick & Agents table flows (`[kpi drill filters]`, `[table card alone]`)', () => {
  it('clicking Production footer row on Active deployments opens DeploymentsPick filtered to Production with active column filter and table-only card', async () => {
    setAccMode('builder');
    renderApp(`${ROUTES.DEV_TOOLS_ADK_HOME}`, makeClient());

    await waitFor(() => expect(document.querySelector('#acc-home-kpis-active [data-acc-footer-link]')).toBeTruthy());
    const prodLink = [...document.querySelectorAll<HTMLAnchorElement>('#acc-home-kpis-active [data-acc-footer-link]')].find((a) =>
      a.textContent?.includes('Production'),
    )!;
    // The hero's own page, narrowed to the row, with no status param: the environment
    // alone lands on exactly the agents the row counts.
    const prodHref = prodLink.getAttribute('href') ?? '';
    expect(prodHref).toContain('/deployments?');
    const prodQuery = new URLSearchParams(prodHref.slice(prodHref.indexOf('?')));
    expect(prodQuery.get('env')).toBe('Production');
    expect(prodQuery.get('status')).toBeNull();

    fireEvent.click(prodLink);
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-table')).toBeTruthy());

    // Beside Key metrics the table wears its own header: the title and its total, and the
    // search icon on the header's line, outside `#adk-deployments-pick-card`; no count line in the card.
    const card = document.getElementById('adk-deployments-pick-card')!;
    expect(document.getElementById('adk-deployments-pick-count')).toBeNull();
    const header = document.getElementById('adk-deployments-pick-agents')!;
    expect(header.contains(card)).toBe(true);
    expect(document.getElementById('adk-deployments-pick-agents-title')?.textContent).toBeTruthy();
    const searchToggle = document.getElementById('adk-deployments-pick-search-toggle');
    expect(searchToggle).toBeTruthy();
    expect(card.contains(searchToggle)).toBe(false);
    expect(header.querySelector('[data-table-section-actions]')?.contains(searchToggle)).toBe(true);

    // Environments column header filter is active (`data-filtered`) and filters out `dev_only_bot` & `failed_deploy_bot`.
    const envFilterBtn = document.getElementById('adk-deployments-pick-table-filter-envs')!;
    expect(envFilterBtn.hasAttribute('data-filtered')).toBe(true);
    const renderedAgents = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')].map((tr) =>
      tr.getAttribute('data-agent'),
    );
    expect(renderedAgents).toEqual(['prod_alpha', 'prod_beta']);

    // Clicking `Failed deploys` KPI card on DeploymentsPick updates filter to `status=failed`.
    const failedHero = document.querySelector<HTMLAnchorElement>('#adk-deployments-pick-kpis-failed [data-acc-status-link]')!;
    fireEvent.click(failedHero);
    await waitFor(() => {
      const agentsNow = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')].map((tr) =>
        tr.getAttribute('data-agent'),
      );
      expect(agentsNow).toEqual(['canary_bot', 'failed_deploy_bot']);
    });
    expect(document.getElementById('adk-deployments-pick-table-filter-status')?.hasAttribute('data-filtered')).toBe(true);
  });

  it('scopes DeploymentsPick status to the picked environment so Active deployments counts match row-for-row across multi-env agents', async () => {
    setAccMode('builder');
    // `canary_bot` is serving in Dev and failed in Staging: Active deployments hero = 4 (`prod_alpha`, `prod_beta`, `dev_only_bot`, `canary_bot`),
    // Development footer = 2 (`dev_only_bot`, `canary_bot` both Live in Dev), Staging = 0 (both Staging rows failed).
    const view = renderApp(`${ROUTES.DEV_TOOLS_ADK_HOME}`, makeClient());
    await waitFor(() => expect(document.querySelector('#acc-home-kpis-active [data-acc-status-link]')).toBeTruthy());
    const activeHero = document.querySelector<HTMLAnchorElement>('#acc-home-kpis-active [data-acc-status-link]')!;
    expect(activeHero.textContent).toContain('4');

    // The hero opens Deployments on every environment it counts, never a status list.
    const heroHref = activeHero.getAttribute('href') ?? '';
    const heroQuery = new URLSearchParams(heroHref.slice(heroHref.indexOf('?')));
    expect(heroQuery.get('env')?.split(',')).toEqual(['Production', 'Development']);
    expect(heroQuery.get('status')).toBeNull();

    fireEvent.click(activeHero);
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-table')).toBeTruthy());
    const heroAgents = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')].map((tr) => tr.getAttribute('data-agent'));
    expect(heroAgents).toHaveLength(4);
    expect(heroAgents).toContain('canary_bot');
    // The pick's first card is Home's Active deployments: same title, figure and detail.
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-kpis-active')?.textContent).toContain('4'));
    expect(document.getElementById('adk-deployments-pick-kpis-active')?.textContent).toContain('in 2 envs');
    view.unmount();

    // Arriving at `/deployments?env=Development&status=live,updating` shows both Dev-serving agents as `Live`.
    renderApp(`${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?env=Development&status=live,updating`, makeClient());
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-table')).toBeTruthy());
    const devRows = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')];
    expect(devRows.map((r) => r.getAttribute('data-agent'))).toEqual(['canary_bot', 'dev_only_bot']);
    expect(devRows.map((r) => r.querySelector('[data-col="status"]')?.textContent?.trim())).toEqual(['Live', 'Live']);
  });

  it('clicking Error rate hero opens MonitoringPick sorted descending by Error rate, and Spend model row filters AllAgentsTable by Model', async () => {
    setAccMode('builder');
    const view = renderApp(`${ROUTES.DEV_TOOLS_ADK_HOME}`, makeClient());

    await waitFor(() => expect(document.querySelector('#acc-home-kpis-errors [data-acc-status-link]')).toBeTruthy());
    const errHero = document.querySelector<HTMLAnchorElement>('#acc-home-kpis-errors [data-acc-status-link]')!;
    // The agents the figure adds up (above 0 requests), sorted by Error rate.
    expect(errHero.getAttribute('href')).toContain('/monitoring?traffic=active&sort=errorRate');

    fireEvent.click(errHero);
    await waitFor(() =>
      expect(document.querySelector('#adk-monitoring-pick-table tbody tr[data-agent="prod_beta"] [data-col="errorRate"]')?.textContent).toBe('10%'),
    );
    expect(document.querySelector('#adk-monitoring-pick-table th[data-col="errorRate"]')?.getAttribute('aria-sort')).toBe('descending');
    const monOrder = [...document.querySelectorAll('#adk-monitoring-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(monOrder[0]).toBe('prod_beta');
    view.unmount();

    // Arriving at `/home?model=claude-3-5-sonnet&sort=spend` surfaces the Model column with active filter and filters to `prod_beta`.
    renderApp(`${ROUTES.DEV_TOOLS_ADK_HOME}?model=claude-3-5-sonnet&sort=spend`, makeClient());
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    expect(document.getElementById('acc-home-all-table-filter-model')).toBeTruthy();
    const filteredAgents = [...document.querySelectorAll('#acc-home-all-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(filteredAgents).toEqual(['prod_beta']);
  });
});

describe('Manager Home -> filtered detail table flows (`[kpi drill filters]`)', () => {
  it('links Manager Active deployments Production row to env-filtered KpisActiveDetail, stage bars to stage-filtered AllAgentsTable, and unapproved model rows to GovernanceModelsDetail', async () => {
    setAccMode('manager');
    const client = makeClient();
    const view = renderApp(`${ROUTES.DEV_TOOLS_ADK_FLEET}`, client);

    await waitFor(() => expect(document.querySelector('#acc-manager-home-kpis-active [data-acc-footer-link]')).toBeTruthy());
    const prodLink = [...document.querySelectorAll<HTMLAnchorElement>('#acc-manager-home-kpis-active [data-acc-footer-link]')].find((a) =>
      a.textContent?.includes('Production'),
    )!;
    expect(prodLink.getAttribute('href')).toContain('/fleet-detail/kpis/active');
    expect(prodLink.getAttribute('href')).toContain('env=Production');

    fireEvent.click(prodLink);
    await waitFor(() => expect(document.getElementById('acc-detail-kpis-active-table')).toBeTruthy());
    expect(document.getElementById('acc-detail-kpis-active-filter-environments')?.hasAttribute('data-filtered')).toBe(true);
    const activeRows = [...document.querySelectorAll('#acc-detail-kpis-active-table tbody tr')].map((r) => r.id);
    expect(activeRows).toEqual(['acc-detail-kpis-active-row-prod_alpha', 'acc-detail-kpis-active-row-prod_beta']);
    view.unmount();

    // Verify Inventory stagePoints use `stage=` (recognized by AllAgentsTable), Governance footer rows use `model=` for unapproved models, and Governance modelBars track approved + unapproved models.
    let capturedInvStages: string[] = [];
    let capturedGovFooterModels: string[] = [];
    let capturedGovMixModels: string[] = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    testHubClient = client;
    const probe = render(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[`${ROUTES.DEV_TOOLS_ADK_FLEET}`]}>
          <ManagerHarness>
            {(data) => {
              const inv = buildInventoryCardItems(data);
              const agentsCard = inv.find((i) => i.key === 'agents')!;
              capturedInvStages = (agentsCard.status.footerChart?.points ?? []).map((p) => p.to?.query?.stage ?? '');
              const gov = buildGovernanceModel(data);
              const modelsCard = gov.items.find((i) => i.key === 'models')!;
              capturedGovFooterModels = (modelsCard.status.footer?.rows ?? []).map((r) => r.to?.query?.model ?? '');
              capturedGovMixModels = gov.modelBars.map((b) => b.id);
              return null;
            }}
          </ManagerHarness>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(capturedInvStages).toEqual(['Build', 'Dev', 'Staging', 'Prod']));
    expect(capturedGovFooterModels).toEqual(['claude-3-5-sonnet']);
    expect(capturedGovMixModels).toContain('gemini-2.5-pro');
    expect(capturedGovMixModels).toContain('claude-3-5-sonnet');
    probe.unmount();

    // Drilling into an approved model (`?view=governance.models&model=gemini-2.5-pro`) shows its Approved row instead of an empty table!
    const govApproved = renderApp(`/fleet-detail/governance/models?model=gemini-2.5-pro`, client);
    await waitFor(() => expect(document.getElementById('acc-detail-governance-models-table')).toBeTruthy());
    expect(document.getElementById('acc-detail-governance-models-filter-model')?.hasAttribute('data-filtered')).toBe(true);
    expect(screen.getByText('prod_alpha')).toBeTruthy();
    expect(screen.getByText('dev_only_bot')).toBeTruthy();
    govApproved.unmount();

    // Opening `?view=governance.models` without `?model=` defaults Policy filter to `Not approved` (`prod_beta` only).
    renderApp(`/fleet-detail/governance/models`, client);
    await waitFor(() => expect(document.getElementById('acc-detail-governance-models-table')).toBeTruthy());
    expect(document.getElementById('acc-detail-governance-models-filter-policy')?.hasAttribute('data-filtered')).toBe(true);
    expect(screen.getByText('prod_beta')).toBeTruthy();
    expect(screen.queryByText('prod_alpha')).toBeNull();
  });
});
