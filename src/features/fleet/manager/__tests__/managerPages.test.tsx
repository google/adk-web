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
 * Manager Home integration tests over scenario and fake Hub clients:
 * - Renders the 6 Manager groups with no approvals section and `HomeTickRail`.
 * - Surfaces real Hub metrics (`Inventory & quality`, single-counted `Spend to date`, `Failed deploys`,
 *   Hub issue queue with CLI/mailto follow-ups, `Shadow agents`, `Unapproved models`) and renders
 *   `"Not reported by the hub"` (`unreported` / `HubUnreportedCard`) everywhere else without projections.
 * - Verifies team scoping (`?scope=group:<id>`) and all 10 `fleet-detail?view=` routes.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AgentRow, EvalRunSummaryDoc, FleetMetricsDoc, HubClient, SignalsDoc, SourceStatusDoc } from '../../../../hub/index.ts';
import { clearAgentsListCache } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ROUTES } from '../../../../routes.ts';
import { pointer, press } from '../../../../sdk/testing/input.ts';
import {
  ACC_CARD_MODAL_ADD_SUBMIT,
  ACC_MGR_HOME_EMPTY_TITLE,
  ACC_HV2_STATUS_UNLISTED,
  ACC_EVAL_VERDICT_FAILING,
  ACC_GROUP_COST,
  ACC_GROUP_GOVERNANCE,
  ACC_GROUP_INVENTORY,
  ACC_GROUP_ISSUES,
  ACC_HOME_RAIL,
  ACC_KM_TITLE,
  ACC_HUB_FOOTER_NONE,
  ACC_SCALE_DETAIL_OWNER,
  ACC_STAGE_KPI_EVAL_COVERAGE,
  ACC_STAGE_KPI_SHADOW,
  ADK_FLEET_MAP_TITLE,
  ADK_HOME_LOADING,
  REGISTER_BUTTON,
  REGISTER_TITLE,
} from '../../../../copy.ts';
import { ACC_MM_COST_MTD_TITLE, ACC_MM_COST_SPEND_TITLE } from '../../../../copy/managerMetrics.ts';
import { ACC_SOURCES_PAGE_TITLE } from '../../../../copy/sources.ts';
import { AppRoutes } from '../../../../app/Routes.tsx';
import { ACC_TEAMS_KEY, reloadAccTeams } from '../../../../platform/navigation/scopeGroups.ts';
import { resetAccModeForTests, setAccMode } from '../../../../platform/shared/mode.ts';
import { resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.UTC(2026, 10, 12, 12);

const Where: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

function renderManagerRoute(entry: string, client?: HubClient) {
  clearAgentsListCache();
  const hub = client ?? createFakeFleetHubClient({ scenario: 'growing', now: NOW });
  testHubClient = hub;
  setAccMode('manager');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Where />
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  reloadAccTeams();
  resetAccModeForTests();
  resetHomeGroupStores();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  reloadAccTeams();
  testHubClient = undefined;
  resetAccModeForTests();
  resetHomeGroupStores();
});

describe('Manager Home six groups and Hub honesty (`D1`-`D4`)', () => {
  it('renders the six groups and HomeTickRail with no approvals section above them (`[approvals in attention]`)', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'checkout_bot',
            target: 'substrate',
            extension: 'substrate',
            extension_label: 'Substrate',
            fleet: 'p/z/c/n',
            where: 'acme-prod / us-central1',
            env: 'prod',
            state: 'waiting for approval',
            attention: 'Approve deploy',
            approvals_waiting: 1,
            stage: 'Prod',
            you_can: ['view', 'approve'],
            details: [{ label: ACC_SCALE_DETAIL_OWNER, value: 'ada@example.com' }],
          } as AgentRow,
        ],
        notes: [],
      }),
      listAgentActions: async () => ({
        schema: 'agent-actions/v1',
        agent: 'checkout_bot',
        actions: [
          {
            id: 'approve-1',
            title: 'Approve deploy',
            destructive: false,
            result: 'state',
            kind: 'approval',
            extension: 'substrate',
            params: [{ name: 'decision', label: 'Decision', type: 'choice', choices: ['allow', 'deny'] }],
            waiting: [{ id: 'req-1', title: 'Approve deploy', since: NOW - 60_000 }],
          },
        ],
        notes: [],
      }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    });

    const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1440 });
    try {
      renderManagerRoute(ROUTES.DEV_TOOLS_ADK_FLEET, client);

      await screen.findByText(ACC_GROUP_GOVERNANCE, { selector: 'h2' }, { timeout: 15_000 });
      // No standalone approvals section and Needs attention is sidelined under _internal/attention/.
      expect(document.getElementById('acc-home-needs-you')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Approvals waiting for you' })).toBeNull();
      expect(document.querySelector('[data-home-groups] [data-attention-kind="approval"]')).toBeNull();
      expect(document.getElementById('acc-home-attention')).toBeNull();
      expect(document.querySelector('[data-home-groups] > section, [data-home-groups] > div')?.id).not.toBe('acc-home-needs-you');

      // Fleet overview holds all six groups with Key metrics first.
      expect(document.getElementById('acc-home-group-kpis')).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ACC_KM_TITLE })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ADK_FLEET_MAP_TITLE })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ACC_GROUP_INVENTORY })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ACC_GROUP_COST })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ACC_GROUP_ISSUES })).toBeTruthy();
      expect(screen.getByRole('heading', { level: 2, name: ACC_GROUP_GOVERNANCE })).toBeTruthy();

      await waitFor(() => {
        const rail = screen.getByRole('navigation', { name: ACC_HOME_RAIL });
        const labels = [...rail.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));
        // Key metrics shows its empty state (hidden header) when no fleet metrics or sources exist, so 5 visible sections sit on the rail.
        expect(labels).toEqual([
          ADK_FLEET_MAP_TITLE,
          ACC_GROUP_INVENTORY,
          ACC_GROUP_COST,
          ACC_GROUP_ISSUES,
          ACC_GROUP_GOVERNANCE,
        ]);
      });
    } finally {
      if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  }, 30_000);

  it('renders hub-fact Spend and Month to date without projections, source setup card for needs_setup security, and Hub signal facts', async () => {
    const mailAssign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, assign: mailAssign },
      configurable: true,
    });

    const rows: AgentRow[] = [
      {
        agent: 'alpha_bot',
        target: 'cloud_run',
        env: 'dev',
        where: 'acme-dev / us-central1',
        state: 'failed',
        state_kind: 'failed',
        attention: 'Error rate 8% over 5% alert',
        stage: 'Prod',
        registered: true,
        model: 'claude-sonnet-4',
        you_can: ['view'],
        details: [
          { label: ACC_SCALE_DETAIL_OWNER, value: 'owner-alpha@example.com' },
        ],
      },
      {
        agent: 'alpha_bot',
        target: 'cloud_run',
        env: 'prod',
        where: 'acme-prod / us-central1',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Prod',
        registered: true,
        model: 'claude-sonnet-4',
        you_can: ['view'],
      },
      {
        agent: 'rogue_service',
        target: 'cloud_run',
        env: 'prod',
        where: 'acme-prod / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        stage: 'Prod',
        registered: false,
        you_can: [],
      },
    ];

    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-05T12:00:00Z',
      end: '2026-11-12T12:00:00Z',
      metrics: [
        {
          id: 'eval_coverage',
          label: 'Eval coverage',
          kind: 'ratio',
          unit: 'ratio',
          value: 1,
          basis: { kind: 'measured', source: 'eval-runs', label: 'evaluated on serving revision within 30d' },
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'spend',
          label: 'Spend',
          kind: 'flow',
          unit: 'usd',
          value: 600,
          basis: { kind: 'measured', source: 'cloud-billing', label: 'billed cost (Cloud Billing export)' },
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'spend_mtd',
          label: 'Month to date',
          kind: 'stock',
          unit: 'usd',
          value: 1850,
          basis: { kind: 'measured', source: 'cloud-billing', label: 'month-to-date billed cost' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [],
      notes: [],
    };

    const signalsDoc: SignalsDoc = {
      schema: 'signals/v1',
      sources: [],
      signals: [
        {
          id: 'sig-alert-1',
          source: 'cloud-monitoring',
          category: 'reliability',
          kind: 'cloud-monitoring.alert',
          severity: 'high',
          state: 'open',
          title: 'Error rate 8% over 5% alert',
          reason: 'alpha_bot error rate exceeded threshold',
          agent: 'alpha_bot',
          env: 'dev',
          first_seen: '2026-11-12T11:00:00Z',
          last_seen: '2026-11-12T11:55:00Z',
          links: {},
          admitted_to_attention: true,
        },
        {
          id: 'sig-model-1',
          source: 'model-governance',
          category: 'governance',
          kind: 'model.unapproved',
          severity: 'medium',
          state: 'open',
          title: 'Unapproved model claude-sonnet-4',
          reason: 'alpha_bot uses unapproved model claude-sonnet-4',
          agent: 'alpha_bot',
          env: 'dev',
          first_seen: '2026-11-12T10:00:00Z',
          last_seen: '2026-11-12T11:50:00Z',
          links: {},
          admitted_to_attention: true,
        },
      ],
      notes: [],
    };

    const sourceStatus: SourceStatusDoc = {
      schema: 'source-status/v1',
      sources: [
        {
          id: 'scc',
          label: 'Security Command Center',
          category: 'security',
          status: 'needs_setup',
          feeds: ['Vulnerable agents'],
          requirements: [
            {
              kind: 'api',
              id: 'scc-api',
              label: 'Enable SCC API',
              satisfied: false,
              who: 'project_admin',
              how: { command: 'gcloud services enable securitycenter.googleapis.com' },
            },
          ],
          note: 'Enable SCC API to track vulnerable agents.',
        },
      ],
      notes: [],
    };

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      getFleetMetrics: async () => fleetMetrics,
      listSignals: async () => signalsDoc,
      listSources: async () => sourceStatus,
      summarizeEvalRuns: async (): Promise<EvalRunSummaryDoc> =>
        ({
          schema: 'eval-runs-summary/v1',
          agents: [
            {
              schema: 'eval-runs-list/v1',
              agent: 'alpha_bot',
              runs: [
                {
                  run_id: 'r1',
                  engine: 'agents-cli',
                  state: 'COMPLETED',
                  counts: { total: 10, passed: 3, failed: 7, errored: 0, infra_excluded: 0 },
                  metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 0.3 }],
                  created_at: '2026-11-11T00:00:00Z',
                },
              ],
              notes: [],
            },
          ],
          errors: [],
          notes: [],
        }) as unknown as EvalRunSummaryDoc,
    });

    renderManagerRoute(ROUTES.DEV_TOOLS_ADK_FLEET, client);
    await screen.findByText(ACC_GROUP_GOVERNANCE, { selector: 'h2' }, { timeout: 15_000 });

    // Inventory & quality: 3 default cards (Agents = 1, unlisted rows not counted, Eval coverage, Projects) with chart footers, deployed chart, no inline table or FleetUnlisted
    expect(document.getElementById('acc-fleet-unlisted')).toBeNull();
    await waitFor(() => expect(document.getElementById('acc-g1-agents')?.textContent).toMatch(/Agents\D*1(?!\d)/));
    expect(document.getElementById('acc-g1-eval-coverage')?.textContent).toContain(ACC_STAGE_KPI_EVAL_COVERAGE);
    // What the share counts is in the card's hover card, not under the figure.
    expect(document.getElementById('acc-g1-eval-coverage')?.textContent).not.toContain('agent covered');
    expect(document.getElementById('acc-g1-projects')?.textContent).toContain('2');
    expect(document.getElementById('acc-g1-cloud')).toBeNull();
    expect(document.getElementById('acc-fleet-all-table')).toBeNull();
    expect(document.getElementById('acc-g1-deployed-chart-card')).toBeTruthy();
    expect(document.getElementById('acc-manager-home-inventory-edit')).toBeTruthy();
    expect(document.querySelectorAll('#acc-home-group-inventory [data-acc-status-footer-chart]')).toHaveLength(3);

    // Cost & usage: Spend (range flow) + Month to date (stock), limits/spikes from signals/v1, NO projection
    const spendCard = document.getElementById('acc-g2-spend')!;
    expect(spendCard.textContent).toContain(ACC_MM_COST_SPEND_TITLE);
    expect(spendCard.textContent).toContain('$600');
    expect(spendCard.textContent).not.toContain('$1,200');
    const mtdCard = document.getElementById('acc-g2-spend-mtd')!;
    expect(mtdCard.textContent).toContain(ACC_MM_COST_MTD_TITLE);
    expect(mtdCard.textContent).toContain('$1,850');
    expect(document.getElementById('acc-g2-tokens')).toBeTruthy();
    expect(document.getElementById('acc-g2-limits')).toBeNull();
    expect(document.getElementById('acc-g2-spikes')?.textContent).toContain(ACC_HUB_FOOTER_NONE);
    expect(document.getElementById('acc-manager-home-cost-edit')).toBeTruthy();
    expect(screen.queryByText(/month-end projection/i)).toBeNull();

    // Active issues: Alerts firing from signals/v1 + inline Not set up & quiet /sources line when scc is needs_setup
    expect(document.getElementById('acc-g3-failed-deploys')).toBeNull();
    expect(document.getElementById('acc-g3-queue-table')).toBeNull();
    expect(document.getElementById('acc-g3-firing')?.textContent).toContain('1');
    expect(document.getElementById('acc-g3-health')?.textContent).toContain(ACC_HUB_FOOTER_NONE);
    expect(document.getElementById('acc-g3-security-not-ready')).toBeNull();
    expect(document.getElementById('acc-g3-security')?.textContent).toContain('Not set up');
    // The Data sources action sits on the Issues title line, never as a footer under the cards.
    const sourcesAction = document.getElementById('acc-g3-security-sources');
    expect(sourcesAction?.getAttribute('aria-label')).toBe('Data sources: 1 needs setup');
    expect(sourcesAction?.closest('[data-home-group-end]')).toBeTruthy();
    expect(document.querySelector('[data-sources-need-setup-line]')).toBeNull();
    expect(document.getElementById('acc-g3-issues-chart-card')).toBeTruthy();
    expect(document.getElementById('acc-manager-home-issues-edit')).toBeTruthy();
    expect(document.querySelectorAll('#acc-home-group-issues [data-acc-status-footer-chart]')).toHaveLength(2);
    expect(document.querySelector('#acc-g3-security [data-acc-status-footer]')).toBeTruthy();
    expect(document.querySelector('#acc-g3-security [data-acc-status-footer-chart]')).toBeNull();

    // Governance: Shadow agents, No agent identity, Unapproved models + Model mix
    expect(document.getElementById('acc-g4-traffic')).toBeNull();
    expect(document.getElementById('acc-g4-shadow')?.textContent).toContain(ACC_STAGE_KPI_SHADOW);
    expect(document.getElementById('acc-g4-shadow')?.textContent).toContain('1');
    expect(document.getElementById('acc-g4-models')?.textContent).toContain('1');
    expect(document.getElementById('acc-g4-identity')?.textContent).toContain(ACC_HUB_FOOTER_NONE);
    expect(document.getElementById('acc-g4-model-mix')?.textContent).toContain('claude-sonnet-4');
    expect(document.getElementById('acc-manager-home-governance-edit')).toBeTruthy();

    // Clicking the Agents key number switches to Home's All agents tab (`inventory.agents` detail page retired).
    const agentsLink = document.querySelector<HTMLElement>('#acc-g1-agents [data-acc-status-link]')!;
    expect(agentsLink).toBeTruthy();
    fireEvent.click(agentsLink);
    await waitFor(
      () =>
        expect(screen.getByTestId('where').textContent).toBe('/?view=agents'),
      { timeout: 15_000 },
    );
    await waitFor(
      () => expect(screen.getByRole('tab', { name: 'All agents' }).getAttribute('aria-selected')).toBe('true'),
      { timeout: 15_000 },
    );
    await waitFor(() => expect(document.getElementById('acc-home-all-register')).toBeTruthy(), {
      timeout: 15_000,
    });
    // Unregistered rows appear by default with Unregistered status and no Show unregistered toggle.
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    const rogueRow = document.querySelector('#acc-home-all-table tr[data-agent="rogue_service"]');
    expect(rogueRow?.querySelector('[data-col="status"]')?.getAttribute('data-status')).toBe('unlisted');
    expect(rogueRow?.querySelector('[data-col="status"] [data-health-words]')?.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    const registerBtn = document.getElementById('acc-home-all-register')!;
    expect(registerBtn.getAttribute('aria-label')).toBe(REGISTER_BUTTON);
    expect(registerBtn.textContent).toContain('playlist_add');
    fireEvent.click(registerBtn);
    await waitFor(() => expect(screen.getByRole('heading', { name: REGISTER_TITLE })).toBeTruthy());
  }, 30_000);

  it('shows 0 open issues in Active issues chart when hub has zero firing/failed rows', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'healthy_bot',
            target: 'cloud_run',
            env: 'prod',
            where: 'acme-prod / us-central1',
            state: 'deployed',
            state_kind: 'serving',
            stage: 'Prod',
            you_can: ['view'],
          },
        ],
        notes: [],
      }),
      listSignals: async () => ({ schema: 'signals/v1', sources: [], signals: [], notes: [] }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    });

    renderManagerRoute(ROUTES.DEV_TOOLS_ADK_FLEET, client);
    await screen.findByText(ACC_GROUP_ISSUES, { selector: 'h2' }, { timeout: 15_000 });
    expect(document.getElementById('acc-g3-issues-chart-card')?.textContent).toContain('0 active issues');
    expect(document.getElementById('acc-g3-queue-table')).toBeNull();
  }, 30_000);

  it('mounts DataSourcesPage at /sources', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listSources: async () => ({
        schema: 'source-status/v1',
        sources: [
          {
            id: 'scc',
            label: 'Security Command Center',
            category: 'security',
            status: 'ready',
            feeds: ['Vulnerable agents'],
            requirements: [],
          },
        ],
        notes: [],
      }),
    });

    renderManagerRoute('/sources', client);
    await screen.findByRole('heading', { level: 1, name: ACC_SOURCES_PAGE_TITLE }, { timeout: 15_000 });
    expect(await screen.findByText('Security Command Center', {}, { timeout: 15_000 })).toBeTruthy();
  });
});

describe('Manager team scoping (`?scope=group:<id>`) and detail views (`[home details]`)', () => {
  it('narrows Manager Home and detail subpages to the saved team projects and updates scopeLabel', async () => {
    window.localStorage.setItem(
      ACC_TEAMS_KEY,
      JSON.stringify([{ id: 'alpha', name: 'Alpha Team', projects: ['alpha-prod'] }]),
    );
    reloadAccTeams();

    const rows: AgentRow[] = [
      {
        agent: 'alpha_agent',
        target: 'cloud_run',
        env: 'prod',
        where: 'alpha-prod / us-central1',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
      },
      {
        agent: 'beta_agent',
        target: 'cloud_run',
        env: 'prod',
        where: 'beta-prod / us-central1',
        state: 'deployed',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
      },
    ];

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    });

    renderManagerRoute(`/fleet-detail/inventory/cloud?scope=group:alpha`, client);
    await waitFor(() => expect(document.getElementById('acc-detail-inventory-cloud-table')).toBeTruthy(), {
      timeout: 15_000,
    });
    const table = document.getElementById('acc-detail-inventory-cloud-table')!;
    expect(table.textContent).toContain('alpha_agent');
    expect(table.textContent).not.toContain('beta_agent');
    expect(document.querySelector('[data-adk-page-scope]')?.textContent).toContain('Alpha Team');
  }, 30_000);

  it('renders eval results, and redirects unknown views to /fleet', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'eval_bot',
            target: 'cloud_run',
            env: 'prod',
            where: 'p / us-central1',
            state: 'deployed',
            state_kind: 'serving',
            stage: 'Prod',
            you_can: ['view'],
          },
        ],
        notes: [],
      }),
      summarizeEvalRuns: async () =>
        ({
          schema: 'eval-runs-summary/v1',
          agents: [
            {
              schema: 'eval-runs-list/v1',
              agent: 'eval_bot',
              runs: [
                {
                  run_id: 'e1',
                  engine: 'agents-cli',
                  state: 'COMPLETED',
                  verdict: 'FAIL',
                  eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
                  counts: { total: 10, passed: 1, failed: 9, errored: 0, infra_excluded: 0 },
                  metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', threshold: 0.9, mean: 0.1 }],
                  created_at: '2026-11-11T00:00:00Z',
                },
              ],
              notes: [],
            },
          ],
          errors: [],
          notes: [],
        }) as unknown as EvalRunSummaryDoc,
    });

    renderManagerRoute(`/fleet-detail/inventory/evals`, client);
    await waitFor(() => expect(document.getElementById('acc-detail-inventory-evals-table')).toBeTruthy());
    // A failing run reads Failing, never "Below gate".
    expect(document.getElementById('acc-detail-inventory-evals-table')!.textContent).toContain(ACC_EVAL_VERDICT_FAILING);
    expect(document.getElementById('acc-detail-inventory-evals-table')!.textContent).not.toContain('Below gate');
    cleanup();

    renderManagerRoute(`/fleet-detail/inventory/agents`, client);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'), {
      timeout: 15_000,
    });
    cleanup();

    renderManagerRoute(`/fleet-detail/unknown/view`, client);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'), {
      timeout: 15_000,
    });
  }, 30_000);

  it('shows loading and never shows the empty state on a detail page while agents read is pending', async () => {
    const pendingClient = createFakeHubClient({
      transport: 'http',
      listAgents: () => new Promise(() => {}),
    });
    renderManagerRoute('/fleet-detail/inventory/cloud', pendingClient);
    await waitFor(() => expect(document.getElementById('acc-home-detail-inventory-cloud-loading')).toBeTruthy());
    expect(screen.getByRole('status', { name: ADK_HOME_LOADING })).toBeTruthy();
    expect(document.getElementById('acc-home-detail-inventory-cloud-empty')).toBeNull();
    expect(screen.queryByText(ACC_MGR_HOME_EMPTY_TITLE)).toBeNull();
  });
});

// Cost & usage keeps its rows and ends its Edit dialog with "Add custom module"; the
// leaf adds a module that shows in the section, reads the section's own spend, has a row in the dialog that unchecks,
// and survives a reload.
describe('Cost & usage custom modules (`[pick order]`, The Add custom module slot)', () => {
  const basis = { kind: 'measured' as const, source: 'cloud-billing', label: 'billed cost (Cloud Billing export)' };
  const fleetMetrics: FleetMetricsDoc = {
    schema: 'fleet-metrics/v1',
    range: '7d',
    start: '2026-11-05T12:00:00Z',
    end: '2026-11-12T12:00:00Z',
    metrics: [{ id: 'spend', label: 'Spend', kind: 'flow', unit: 'usd', value: 600, basis, coverage: { measured: 2, in_scope: 2 } }],
    agents: [
      { agent: 'billing_bot', env: 'prod', values: { spend: { value: 400, basis, by_model: [{ key: 'pro', label: 'gemini-pro', value: 300 }, { key: 'flash', label: 'gemini-flash', value: 100 }] } } },
      { agent: 'triage_bot', env: 'prod', values: { spend: { value: 200, basis, by_model: [{ key: 'pro', label: 'gemini-pro', value: 150 }, { key: 'flash', label: 'gemini-flash', value: 50 }] } } },
    ],
    notes: [],
  };
  const serving = (agent: string): AgentRow => ({
    agent,
    target: 'cloud_run',
    env: 'prod',
    where: 'acme-prod / us-central1',
    state: 'deployed',
    state_kind: 'serving',
    stage: 'Prod',
    registered: true,
    you_can: ['view'],
  });
  const client = () =>
    createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [serving('billing_bot'), serving('triage_bot')], notes: [] }),
      getFleetMetrics: async () => fleetMetrics,
      listSignals: async () => ({ schema: 'signals/v1', sources: [], signals: [], notes: [] }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [], notes: [] }),
    });
  const enterCostInlineEdit = async () => {
    const edit = await waitFor(() => {
      const el = document.getElementById('acc-manager-home-cost-edit');
      expect(el).toBeTruthy();
      return el!;
    }, { timeout: 15_000 });
    fireEvent.click(edit);
    await waitFor(() => expect(document.getElementById('cost-save')).toBeTruthy());
  };
  const moduleCard = () => document.querySelector<HTMLElement>('#acc-home-group-cost [id^="custom-cm-spend-by-model-"]');

  it('edits Cost & usage inline, adds "Spend by model" via the tail Ghost Card modal, keeps it on reload, and deletes inline', async () => {
    const view = renderManagerRoute('/?view=fleet', client());
    await screen.findByText(ACC_GROUP_COST, { selector: 'h2' }, { timeout: 15_000 });
    await waitFor(() => expect(document.getElementById('acc-g2-spend')?.textContent).toContain('$600'), { timeout: 15_000 });

    await enterCostInlineEdit();
    expect(document.getElementById('cost-cancel')).toBeTruthy();
    expect(document.getElementById('cost-yaml')).toBeNull();
    expect(document.getElementById('cost-reset')).toBeNull();
    const ghost = document.getElementById('acc-manager-home-cost-ghost-card')!;
    expect(ghost).toBeTruthy();
    fireEvent.click(ghost);

    const breakdownTrigger = await waitFor(() => {
      const el = document.getElementById('acc-manager-home-cost-card-modal-breakdown');
      expect(el).toBeTruthy();
      return el!;
    });
    const run = (step: () => Promise<void>) => act(step);
    await act(async () => breakdownTrigger.focus());
    await press(document, 'ArrowDown', run);
    await pointer(screen.getByRole('option', { name: /^Model$/ }), {}, run);
    const preview = () => document.querySelector<HTMLElement>('#acc-manager-home-cost-card-modal [data-card-config-preview]');
    await waitFor(() => expect(preview()?.textContent).toContain('$600'), { timeout: 15_000 });
    expect(preview()?.textContent).toContain('gemini-pro');
    fireEvent.click(screen.getByRole('button', { name: ACC_CARD_MODAL_ADD_SUBMIT }));

    // The module shows in Cost & usage, on the section's own figure and the same models as its Spend by model chart.
    await waitFor(() => expect(moduleCard()).toBeTruthy(), { timeout: 15_000 });
    const card = moduleCard()!;
    expect(card.textContent).toContain('Spend by model');
    expect(card.textContent).toContain('$600');
    expect(card.textContent).toContain('gemini-pro');
    expect(card.querySelector('[data-acc-status-footer-chart="bars"]')).toBeTruthy();
    expect(card.textContent).toContain('$450');
    expect(document.getElementById('acc-g2-models')?.textContent).toContain('gemini-pro');
    expect(JSON.parse(window.localStorage.getItem('acc.managerHome.g2.custom') ?? '[]')).toHaveLength(1);
    fireEvent.click(document.getElementById('cost-save')!);
    await waitFor(() => expect(document.getElementById('cost-save')).toBeNull());

    // A reload keeps it.
    view.unmount();
    renderManagerRoute('/?view=fleet', client());
    await screen.findByText(ACC_GROUP_COST, { selector: 'h2' }, { timeout: 15_000 });
    await waitFor(() => expect(moduleCard()?.textContent).toContain('Spend by model'), { timeout: 15_000 });

    // Re-entering inline edit lets the person delete the custom card inline (Cancel reverts, Save keeps).
    await enterCostInlineEdit();
    const deleteBtn = moduleCard()!.querySelector<HTMLButtonElement>('[data-card-delete-action]')!;
    expect(deleteBtn).toBeTruthy();
    fireEvent.click(deleteBtn);
    await waitFor(() => expect(moduleCard()).toBeNull());
    fireEvent.click(document.getElementById('cost-cancel')!);
    await waitFor(() => expect(moduleCard()).toBeTruthy());

    await enterCostInlineEdit();
    fireEvent.click(moduleCard()!.querySelector<HTMLButtonElement>('[data-card-delete-action]')!);
    await waitFor(() => expect(moduleCard()).toBeNull());
    fireEvent.click(document.getElementById('cost-save')!);
  }, 60_000);
});
