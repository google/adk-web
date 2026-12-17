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

// All-agents Eval runs:
// - Shared `evalVerdictOf` / `agentEvalSummary` reading wire `eval_verdict` (no client-side recomputation)
// - Harbor runs included in `evalFactFromHubList` (`useFleetEvals.tsx`)
// - `evalVerdictOf` regression check
// - `AllAgentsRuns` at 2,400-agent `global` scale without `useFleet()`, excluding Substrate group rows,
//   with `AdkRangeMenu` (Last 7 days), `AdkEnvFilter`, 50 + Show more, and in-place `?app=` scoping
// - `summarizeAllAgentsEvals` and `useEvalRegressionBadge` APIs for `manager` and `navBadges`
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, EvalRunListDoc, EvalRunSummaryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ROUTES } from '../../../../routes.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { ACC_PINS_KEY, ACC_RECENT_KEY, reloadAccNavLists } from '../../../../platform/navigation/pins.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import { EvalRunsView } from '../EvalRunsView.tsx';
import { evalVerdictOf } from '../../../../platform/evals/evalVerdict.ts';
import {
  ALL_AGENTS_EVAL_PAGE_SIZE,
  ALL_AGENTS_EVAL_STATUS_RANK,
  buildAllAgentsEvalRows,
  groupEvalAgentRows,
  isEvalAgentRow,
  summarizeAllAgentsEvals,
  useEvalRegressionBadge,
  type AllAgentsEvalStatus,
} from '../../../../platform/fleet/allAgentsRunsModel.ts';
import {
  ACC_EVAL_ALL_LOADING,
  ACC_EVAL_ALL_SECTION,
  ACC_EVAL_START_TITLE,
  ACC_W3_KPI_EVALUATED_AGENTS,
} from '../../../../copy.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.now();
const byId = (id: string) => document.getElementById(id);

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

function renderEvalRuns(path: string, client: HubClient) {
  testHubClient = client;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={qc}>
      <MemoryRouter initialEntries={[path]}>
        <EvalRunsView />
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  resetAccModeForTests();
  window.localStorage.removeItem(ACC_PINS_KEY);
  window.localStorage.removeItem(ACC_RECENT_KEY);
  reloadAccNavLists();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('wire eval_verdict reading (D13 / G9)', () => {
  it('reads passing, below_gate, and regressed from wire eval_verdict and leaves runs without eval_verdict as finished', () => {
    const mk = (id: string, evalVerdict?: Record<string, unknown> | null, ago = 3_600_000) => ({
      run_id: id,
      engine: 'agents-cli',
      state: 'COMPLETED',
      created_at: new Date(NOW - ago).toISOString(),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 10, passed: 8, failed: 2, errored: 0, infra_excluded: 0 },
      ...(evalVerdict !== undefined ? { eval_verdict: evalVerdict } : {}),
    });
    const toDoc = (runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent: 'a', notes: [], runs }) as unknown as EvalRunListDoc;

    // Gate failure with no earlier pass -> below_gate -> failing (not regressed).
    expect(evalVerdictOf(toDoc([mk('r1', { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false })]))?.verdict).toBe('failing');
    // Pass-rate drop that still passes the gate -> passing.
    expect(evalVerdictOf(toDoc([mk('r2', { verdict: 'passing', baseline_run_id: 'r1', dataset_changed: false, all_crashed: false })]))?.verdict).toBe('passing');
    // Score-only or older CLI run without eval_verdict -> finished (no UI-computed verdict).
    expect(evalVerdictOf(toDoc([mk('r3'), mk('r0', null, 86_400_000)]))?.verdict).toBe('finished');
    // Regressed with wire baseline_run_id -> regressed referencing that baseline.
    const reg = evalVerdictOf(
      toDoc([
        mk('r4', { verdict: 'regressed', baseline_run_id: 'r0', dataset_changed: false, all_crashed: false }),
        mk('r0', { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false }, 86_400_000),
      ]),
    );
    expect(reg?.verdict).toBe('regressed');
    expect(reg?.baseline?.runId).toBe('r0');
  });
});

describe('Harbor runs in evalFactFromHubList (E23)', () => {
  it('includes graded and binary Harbor runs instead of dropping engine === harbor', () => {
    const gradedDoc: EvalRunListDoc = {
      schema: 'eval-runs-list/v1',
      agent: 'coder_agent',
      notes: [],
      runs: [
        {
          run_id: 'hb-2',
          engine: 'harbor',
          experiment: 'tb-fast60-v2',
          state: 'COMPLETED',
          verdict: 'FAIL',
          eval_verdict: { verdict: 'regressed', baseline_run_id: 'hb-1', dataset_changed: false, all_crashed: false },
          created_at: new Date(NOW - 3_600_000).toISOString(),
          finished_at: new Date(NOW - 1_800_000).toISOString(),
          dataset: { id: 'tb-fast60', name: 'terminal-bench-fast60' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.52 }],
          counts: { total: 60, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 60 },
        },
        {
          run_id: 'hb-1',
          engine: 'harbor',
          experiment: 'tb-fast60-v1',
          state: 'COMPLETED',
          verdict: 'PASS',
          eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
          created_at: new Date(NOW - 86_400_000).toISOString(),
          finished_at: new Date(NOW - 84_000_000).toISOString(),
          dataset: { id: 'tb-fast60', name: 'terminal-bench-fast60' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.80 }],
          counts: { total: 60, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 60 },
          labels: { baseline: 'true' },
        },
      ],
    } as unknown as EvalRunListDoc;

    const fact = evalFactFromHubList(gradedDoc);
    expect(fact.runs).toBe(2);
    expect(fact.latest?.id).toBe('hb-2');
    expect(fact.latest?.passRate).toBeCloseTo(0.52, 5);
    expect(fact.latest?.baselineId).toBe('hb-1');
    expect(fact.latest?.delta).toBe(-28);
    expect(fact.latest?.regressed).toBeGreaterThan(0);

    const binaryHarborDoc = {
      schema: 'eval-runs-list/v1',
      agent: 'swe_runner',
      notes: [],
      runs: [
        {
          run_id: 'hb-bin-1',
          engine: 'harbor',
          state: 'COMPLETED',
          created_at: new Date(NOW - 3_600_000).toISOString(),
          counts: { total: 20, passed: 15, failed: 5, errored: 0, infra_excluded: 0 },
        },
      ],
    } as unknown as EvalRunListDoc;
    const binFact = evalFactFromHubList(binaryHarborDoc);
    expect(binFact.runs).toBe(1);
    expect(binFact.latest?.passRate).toBeCloseTo(0.75, 5);
    expect(binFact.latest?.passed).toBe(15);
    expect(binFact.latest?.total).toBe(20);
  });
});

describe('evalVerdictOf regression (T8)', () => {
  it('flags an eval run list whose latest run carries wire eval_verdict regressed', () => {
    const regressedDoc = {
      schema: 'eval-runs-list/v1',
      agent: 'tax_estimator',
      notes: [],
      runs: [
        {
          run_id: 'r2',
          engine: 'agents-cli',
          state: 'COMPLETED',
          verdict: 'FAIL',
          eval_verdict: { verdict: 'regressed', baseline_run_id: 'r1', dataset_changed: false, all_crashed: false },
          created_at: new Date(NOW - 3_600_000).toISOString(),
          counts: { total: 40, passed: 26, failed: 14, errored: 0, infra_excluded: 0 },
          dataset: { id: 'smoke', name: 'smoke' },
        },
        {
          run_id: 'r1',
          engine: 'agents-cli',
          state: 'COMPLETED',
          verdict: 'PASS',
          eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
          created_at: new Date(NOW - 86_400_000).toISOString(),
          counts: { total: 40, passed: 36, failed: 4, errored: 0, infra_excluded: 0 },
          dataset: { id: 'smoke', name: 'smoke' },
          labels: { baseline: 'true' },
        },
      ],
    } as unknown as EvalRunListDoc;
    expect(evalVerdictOf(regressedDoc)?.verdict).toBe('regressed');
  });
});

describe('AllAgentsRuns at 2,400-agent global scale (E22, E24, E25, E28, E32)', () => {
  it('excludes Substrate group and non-agent rows, renders controls + 50 rows + Show more, and scopes in place on click', async () => {
    const substrateGroupRow: AgentRow = {
      agent: 'substrate',
      kind: 'group',
      extension: 'substrate',
      env: 'prd',
      stage: 'Prod',
      target: 'gke',
      where: 'proj-sub / us-central1',
      state: 'serving',
      you_can: ['view'],
    };
    const otherServiceRow: AgentRow = {
      agent: 'billing-webhook',
      other_service: true,
      env: 'prd',
      stage: 'Prod',
      target: 'cloud_run',
      where: 'proj-sub / us-central1',
      state: 'serving',
      you_can: ['view'],
    };

    expect(isEvalAgentRow(substrateGroupRow)).toBe(false);
    expect(isEvalAgentRow(otherServiceRow)).toBe(false);

    const listDeploymentsSpy = vi.fn(async () => ({
      schema: 'revisions/v1' as const,
      agent: '',
      env: 'prd',
      traffic: [],
      revisions: [],
    }));
    const client = createFakeFleetHubClient({
      scenario: 'global',
      now: NOW,
      overrides: { listRevisions: listDeploymentsSpy },
    });
    const origListAgents = client.listAgents.bind(client);
    const wrappedClient: HubClient = Object.assign(Object.create(client) as HubClient, {
      listAgents: async (query?: Parameters<HubClient['listAgents']>[0], signal?: AbortSignal) => {
        const res = await origListAgents(query, signal);
        return { ...res, rows: [substrateGroupRow, otherServiceRow, ...res.rows] };
      },
    });

    const grouped = groupEvalAgentRows([substrateGroupRow, otherServiceRow, ...(await origListAgents()).rows]);
    expect(grouped.has('substrate')).toBe(false);
    expect(grouped.has('billing-webhook')).toBe(false);
    // Every agent of the 2,400 but the unlisted services (no record, no evals) is an eval agent.
    expect(grouped.size).toBe(2400 - client.fleet.agents.filter((a) => a.envs.some((e) => e.state === 'unlisted')).length);

    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, wrappedClient);

    await waitFor(() => expect(byId('adk-eval-runs-all-table')).toBeTruthy(), { timeout: 10_000 });

    // Never calls per-agent listRevisions (useFleet() is never mounted here)
    expect(listDeploymentsSpy).not.toHaveBeenCalled();

    // Header scope label + Last 7 days range menu + All environments filter
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Evaluations');
    // The tabs name the scope, so the title is the row's label alone.
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toContain('all agents');
    // The table lists only agents with an eval run or gate, in the Key metrics card's words.
    expect(byId('adk-eval-runs-all-title')?.textContent).toBe(ACC_EVAL_ALL_SECTION);
    expect(ACC_EVAL_ALL_SECTION).toBe(ACC_W3_KPI_EVALUATED_AGENTS);
    expect(byId('adk-eval-runs-all-range')?.textContent).toContain('Last 7 days');
    expect(byId('adk-eval-runs-all-env')).toBeTruthy();

    const table = byId('adk-eval-runs-all-table')!;
    expect(table.getAttribute('data-rows')).toBe(String(ALL_AGENTS_EVAL_PAGE_SIZE));
    const total24h = Number(table.getAttribute('data-total') ?? '0');
    expect(total24h).toBeGreaterThan(ALL_AGENTS_EVAL_PAGE_SIZE);

    // No Substrate group row or other_service row in the table
    expect(byId('adk-eval-runs-all-row-substrate')).toBeNull();
    expect(byId('adk-eval-runs-all-row-billing-webhook')).toBeNull();

    // Sorted strictly by urgency: regressed > failing > passing
    const statuses = [...table.querySelectorAll<HTMLElement>('tbody tr[data-status]')].map(
      (tr) => tr.getAttribute('data-status') as AllAgentsEvalStatus,
    );
    for (let i = 1; i < statuses.length; i += 1) {
      expect(ALL_AGENTS_EVAL_STATUS_RANK[statuses[i]!]).toBeGreaterThanOrEqual(ALL_AGENTS_EVAL_STATUS_RANK[statuses[i - 1]!]);
    }

    // Show more expands to 100 rows
    fireEvent.click(byId('adk-eval-runs-all-more')!);
    expect(byId('adk-eval-runs-all-table')?.getAttribute('data-rows')).toBe(String(ALL_AGENTS_EVAL_PAGE_SIZE * 2));

    // Clicking the first row scopes `?app=<agent>` in place and renders the single-agent Eval runs page cleanly (no sample_agent error)
    const firstRow = table.querySelector<HTMLElement>('tbody tr[data-agent]')!;
    const pickedAgent = firstRow.getAttribute('data-agent')!;
    fireEvent.click(firstRow);

    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toContain(`/agents/${pickedAgent}`);
    });
    // D-K: the agent's tab names it, not the title.
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toContain(pickedAgent);
    expect(byId('adk-eval-runs-adk-web-error')).toBeNull();
    // All runs: one runs table per dataset the agent ran.
    const datasets = new Set(client.fleet.agents.find((a) => a.name === pickedAgent)?.runs.map((r) => r.dataset));
    await waitFor(() => {
      expect(document.querySelectorAll('table[id^="adk-eval-exp-table-"]')).toHaveLength(datasets.size);
    });
  }, 20_000);

  it('renders streamlined AdkEmptyState with agents-cli eval run command when no agent in the fleet has eval runs (E28)', async () => {
    const emptyClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'solo_agent', env: 'dev', stage: 'Dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] }],
      }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
    });
    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, emptyClient);

    const empty = await screen.findByText('Run your first evaluation');
    expect(empty).toBeTruthy();
    expect(byId('adk-eval-runs-all-empty')?.textContent).toContain('agents-cli eval run');
    expect(byId('adk-eval-runs-all-empty')?.querySelector('ol')).toBeNull();
  });

  it('shows loading and never the empty state while agents or eval summaries are pending', async () => {
    let releaseAgents: (v: { schema: 'agents-list/v1'; rows: AgentRow[] }) => void = () => {};
    let releaseSummaries: (v: { schema: 'eval-runs-summary/v1'; agents: EvalRunListDoc[]; errors: [] }) => void = () => {};
    const agentsPromise = new Promise<{ schema: 'agents-list/v1'; rows: AgentRow[] }>((r) => {
      releaseAgents = r;
    });
    const summariesPromise = new Promise<{ schema: 'eval-runs-summary/v1'; agents: EvalRunListDoc[]; errors: [] }>((r) => {
      releaseSummaries = r;
    });

    const pendingClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => agentsPromise,
      summarizeEvalRuns: async () => summariesPromise,
    });
    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, pendingClient);

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-eval-runs-all"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(byId('adk-eval-runs-all-loading')).toBeTruthy();
    expect(screen.getByText(ACC_EVAL_ALL_LOADING)).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_EVAL_START_TITLE)).toBeNull();

    releaseAgents({
      schema: 'agents-list/v1',
      rows: [{ agent: 'solo_agent', env: 'dev', stage: 'Dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] }],
    });
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-eval-runs-all"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_EVAL_START_TITLE)).toBeNull();

    releaseSummaries({ schema: 'eval-runs-summary/v1', agents: [], errors: [] });
    expect(await screen.findByText(ACC_EVAL_START_TITLE)).toBeTruthy();
    expect(byId('adk-eval-runs-all-empty')).toBeTruthy();
  });
});

describe('Shared rollups for manager (E33) and navBadges (M31)', () => {
  it('computes coverage ratio, failingOrRegressedCount, daily trend, and regression badge counts', async () => {
    const agentRows: AgentRow[] = [
      { agent: 'alpha', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'beta', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'gamma', env: 'dev', stage: 'Dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
    ];
    const summariesByAgent: Record<string, EvalRunListDoc> = {
      alpha: {
        schema: 'eval-runs-list/v1',
        agent: 'alpha',
        notes: [],
        runs: [
          {
            run_id: 'a2',
            engine: 'agents-cli',
            state: 'COMPLETED',
            verdict: 'FAIL',
            eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
            created_at: new Date(NOW - 3_600_000).toISOString(),
            counts: { total: 20, passed: 12, failed: 8, errored: 0, infra_excluded: 0 },
          },
        ],
      } as unknown as EvalRunListDoc,
      beta: {
        schema: 'eval-runs-list/v1',
        agent: 'beta',
        notes: [],
        runs: [
          {
            run_id: 'b1',
            engine: 'harbor',
            experiment: 'tb-1',
            state: 'COMPLETED',
            created_at: new Date(NOW - 7_200_000).toISOString(),
            metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.95 }],
            counts: { total: 40, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 40 },
          },
        ],
      } as unknown as EvalRunListDoc,
    };

    const built = buildAllAgentsEvalRows({ agentRows, summariesByAgent, now: NOW });
    const summary = summarizeAllAgentsEvals(built);
    expect(summary.totalAgents).toBe(3);
    expect(summary.coveredAgents).toBe(2);
    expect(summary.uncoveredAgents).toBe(1);
    expect(summary.coverageRatio).toBeCloseTo(2 / 3, 5);
    expect(summary.failingCount).toBe(1);
    expect(summary.passingCount).toBe(0);
    expect(summary.finishedCount).toBe(1);
    expect(summary.failingOrRegressedCount).toBe(1);
    expect(summary.trend.length).toBeGreaterThanOrEqual(1);

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agentRows }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: Object.values(summariesByAgent), errors: [] }),
    });
    testHubClient = client;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useEvalRegressionBadge({ rows: agentRows }), {
      wrapper: ({ children }) => <PlatformQueryProvider client={testHubClient} queryClient={qc}>{children}</PlatformQueryProvider>,
    });

    await waitFor(() => expect(result.current.hasRegression).toBe(true));
    expect(result.current.failingCount).toBe(1);
    expect(result.current.totalAttentionCount).toBe(1);
    expect(result.current.regressedAgents).toEqual(['alpha']);
  });

  it('shows ErrorState with Refresh instead of empty state when summarizeEvalRuns fails', async () => {
    const agentRows: AgentRow[] = [
      { agent: 'alpha', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
    ];
    let shouldFail = true;
    const summarizeEvalRuns = vi.fn(async () => {
      if (shouldFail) throw new Error('summary backend 503');
      return {
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: [
          {
            schema: 'eval-runs-list/v1' as const,
            agent: 'alpha',
            notes: [],
            runs: [
              {
                run_id: 'r1',
                engine: 'agents-cli',
                state: 'COMPLETED',
                verdict: 'PASS',
                created_at: new Date(NOW - 3_600_000).toISOString(),
                dataset: { id: 'smoke', name: 'smoke' },
                counts: { total: 4, passed: 4, failed: 0 },
              },
            ],
          },
        ],
      } as unknown as EvalRunSummaryDoc;
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agentRows }),
      summarizeEvalRuns,
    });

    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, client);

    const alert = await waitFor(() => {
      const el = byId('adk-eval-runs-all-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('summary backend 503');
    expect(screen.queryByText(ACC_EVAL_START_TITLE)).toBeNull();

    shouldFail = false;
    fireEvent.click(byId('adk-eval-runs-all-error-retry')!);
    await waitFor(() => expect(byId('adk-eval-runs-all-table')).toBeTruthy());
    expect(summarizeEvalRuns).toHaveBeenCalledTimes(2);
  });

  it('keeps loaded rows and shows inline partialError when one 100-agent chunk fails', async () => {
    const agentRows: AgentRow[] = Array.from({ length: 150 }, (_, i) => ({
      agent: `agent_${String(i).padStart(3, '0')}`,
      env: 'prd',
      stage: 'Prod',
      target: 'cloud_run',
      where: 'p / us-central1',
      state: 'serving',
      you_can: ['view'],
    }));
    let failSecondChunk = true;
    const summarizeEvalRuns = vi.fn(async (chunk: readonly string[]) => {
      if (failSecondChunk && chunk.includes('agent_100')) {
        throw new Error('chunk 2 timed out');
      }
      return {
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: chunk.slice(0, 2).map((agent) => ({
          schema: 'eval-runs-list/v1' as const,
          agent,
          notes: [],
          runs: [
            {
              run_id: `r-${agent}`,
              engine: 'agents-cli',
              state: 'COMPLETED',
              verdict: 'PASS',
              created_at: new Date(NOW - 3_600_000).toISOString(),
              dataset: { id: 'smoke', name: 'smoke' },
              counts: { total: 4, passed: 4, failed: 0 },
            },
          ],
        })),
      } as unknown as EvalRunSummaryDoc;
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agentRows }),
      summarizeEvalRuns,
    });

    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, client);

    await waitFor(() => expect(byId('adk-eval-runs-all-table')).toBeTruthy());
    expect(byId('adk-eval-runs-all-error')).toBeNull();
    expect(byId('adk-eval-runs-all-row-agent_000')).toBeTruthy();

    const partial = await waitFor(() => {
      const el = byId('adk-eval-runs-all-partial-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(partial.getAttribute('role')).toBe('alert');
    expect(partial.getAttribute('data-sdk-variant')).toBe('inline');
    expect(partial.textContent).toContain('agent_100');
    expect(partial.textContent).toContain('chunk 2 timed out');

    failSecondChunk = false;
    fireEvent.click(byId('adk-eval-runs-all-partial-error-retry')!);
    await waitFor(() => expect(byId('adk-eval-runs-all-partial-error')).toBeNull());
    expect(byId('adk-eval-runs-all-row-agent_100')).toBeTruthy();
  });

  it('surfaces per-agent errors in a 200 /evals/summary response as inline partialError naming those agents', async () => {
    const agentRows: AgentRow[] = [
      { agent: 'alpha', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'broken_bot', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
    ];
    let broken = true;
    const summarizeEvalRuns = vi.fn(
      async () =>
        ({
          schema: 'eval-runs-summary/v1' as const,
          errors: broken ? [{ agent: 'broken_bot', message: 'corrupt bundle' }] : [],
          agents: [
            {
              schema: 'eval-runs-list/v1' as const,
              agent: 'alpha',
              notes: [],
              runs: [
                {
                  run_id: 'r1',
                  engine: 'agents-cli',
                  state: 'COMPLETED',
                  verdict: 'PASS',
                  created_at: new Date(NOW - 3_600_000).toISOString(),
                  dataset: { id: 'smoke', name: 'smoke' },
                  counts: { total: 4, passed: 4, failed: 0 },
                },
              ],
            },
          ],
        }) as unknown as EvalRunSummaryDoc,
    );
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agentRows }),
      summarizeEvalRuns,
    });

    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, client);

    await waitFor(() => expect(byId('adk-eval-runs-all-row-alpha')).toBeTruthy());
    const partial = await waitFor(() => {
      const el = byId('adk-eval-runs-all-partial-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(partial.getAttribute('role')).toBe('alert');
    expect(partial.getAttribute('data-sdk-variant')).toBe('inline');
    expect(partial.textContent).toContain('broken_bot');
    expect(partial.textContent).toContain('corrupt bundle');

    broken = false;
    fireEvent.click(byId('adk-eval-runs-all-partial-error-retry')!);
    await waitFor(() => expect(byId('adk-eval-runs-all-partial-error')).toBeNull());
  });

  it('formats Likert 1..5, unit-bearing, and mixed-scale agents-cli scores without bogus >100% pass rates', async () => {
    const agentRows: AgentRow[] = [
      { agent: 'likert_bot', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'latency_bot', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'binary_bot', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
    ];
    const summariesByAgent: Record<string, EvalRunListDoc> = {
      likert_bot: {
        schema: 'eval-runs-list/v1',
        agent: 'likert_bot',
        notes: [],
        runs: [
          {
            run_id: 'r-likert',
            engine: 'agents-cli',
            state: 'COMPLETED',
            created_at: new Date(NOW - 3_600_000).toISOString(),
            dataset: { id: 'basic-dataset', name: 'Basic Dataset' },
            metrics: [
              { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 5.0, pass_rate: null, scale: [1.0, 5.0] },
            ],
            counts: { total: 4, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 4, graded: 4 },
          },
        ],
      } as unknown as EvalRunListDoc,
      latency_bot: {
        schema: 'eval-runs-list/v1',
        agent: 'latency_bot',
        notes: [],
        runs: [
          {
            run_id: 'r-lat',
            engine: 'agents-cli',
            state: 'COMPLETED',
            created_at: new Date(NOW - 3_600_000).toISOString(),
            dataset: { id: 'perf', name: 'Perf' },
            metrics: [{ name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', direction: 'lower', mean: 8.54, pass_rate: null, unit: 's' }],
            counts: { total: 2, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 2, graded: 2 },
          },
        ],
      } as unknown as EvalRunListDoc,
      binary_bot: {
        schema: 'eval-runs-list/v1',
        agent: 'binary_bot',
        notes: [],
        runs: [
          {
            run_id: 'r-bin',
            engine: 'agents-cli',
            state: 'COMPLETED',
            verdict: 'PASS',
            eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
            created_at: new Date(NOW - 3_600_000).toISOString(),
            dataset: { id: 'smoke', name: 'Smoke' },
            metrics: [{ name: 'accuracy', direction: 'higher', mean: 0.85 }],
            counts: { total: 20, passed: 17, failed: 3, errored: 0, infra_excluded: 0 },
          },
        ],
      } as unknown as EvalRunListDoc,
    };

    const built = buildAllAgentsEvalRows({ agentRows, summariesByAgent, now: NOW });
    const byAgent = new Map(built.map((r) => [r.agent, r]));
    expect(byAgent.get('likert_bot')?.scoreFormat).toEqual({ kind: 'score', unit: null, scale: [1, 5] });
    expect(byAgent.get('latency_bot')?.scoreFormat).toEqual({ kind: 'score', unit: 's', scale: null });
    expect(byAgent.get('binary_bot')?.scoreFormat.kind).toBe('percent');

    const fleetSummary = summarizeAllAgentsEvals(built);
    expect(fleetSummary.meanScore).toBeCloseTo(0.85, 5);

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agentRows }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: Object.values(summariesByAgent), errors: [] }),
    });
    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, client);

    await waitFor(() => expect(byId('adk-eval-runs-all-row-likert_bot')).toBeTruthy());
    expect(byId('adk-eval-runs-all-row-likert_bot')!.querySelector('[data-col="score"]')?.textContent).toBe('5/5');
    expect(byId('adk-eval-runs-all-row-latency_bot')!.querySelector('[data-col="score"]')?.textContent).toBe('8.54 s');
    expect(byId('adk-eval-runs-all-row-binary_bot')!.querySelector('[data-col="score"]')?.textContent).toBe('85%');
    // KPI average keeps comparable binary rows at 85% and never prints 500%.
    expect(byId('adk-eval-runs-all-kpis')?.textContent).toContain('85%');
    expect(document.body.textContent).not.toMatch(/\b\d{3,}%/);

    // Pure Likert fleet formats both the KPI card ("Average score") and row cell cleanly.
    cleanup();
    const likertOnlyClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [agentRows[0]!] }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [summariesByAgent.likert_bot], errors: [] }),
    });
    renderEvalRuns(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, likertOnlyClient);
    await waitFor(() => expect(byId('adk-eval-runs-all-row-likert_bot')).toBeTruthy());
    expect(byId('adk-eval-runs-all-kpis')?.textContent).toContain('Average score');
    expect(byId('adk-eval-runs-all-kpis')?.textContent).toContain('5/5');
    expect(document.body.textContent).not.toContain('500%');
  });
});
