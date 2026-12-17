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

// All-agents Datasets:
// - Worst-first sorting (regressed > failing > never-run > passing), each status from the one verdict (`evalVerdictOf`)
// - Bounds `listEvalDatasets` reads to <= `DATASETS_HUB_READ_CAP` (50) at 2,400-agent `global` scale
// - Excludes Substrate `kind: 'group'` and `other_service` rows
// - Renders `AdkRangeMenu` (Last 7 days), `AdkEnvFilter`, status chips, 50 + Show more, and scopes `?app=` on click
// - Renders streamlined `AdkEmptyState` with `agents-cli eval dataset list` command when empty
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, EvalRunListDoc, EvalRunSummaryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ROUTES } from '../../../../routes.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { ACC_PINS_KEY, ACC_RECENT_KEY, reloadAccNavLists } from '../../../../platform/navigation/pins.ts';
import { ALL_AGENTS_EVAL_PAGE_SIZE } from '../../../../platform/fleet/allAgentsRunsModel.ts';
import { ACC_DATASETS_ALL_LOADING, ACC_DATASETS_START_TITLE } from '../../../../copy/eval.ts';
import { DatasetsView } from '../DatasetsView.tsx';
import { DATASETS_HUB_READ_CAP, type AllAgentsDatasetStatus } from '../AllAgentsDatasets.tsx';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.now();
const byId = (id: string) => document.getElementById(id);

const STATUS_ORDER: Record<AllAgentsDatasetStatus, number> = {
  regressed: 0,
  failing: 1,
  'never-run': 2,
  passing: 3,
  finished: 4,
};

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

function renderDatasets(path: string, client: HubClient) {
  testHubClient = client;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={qc}>
      <MemoryRouter initialEntries={[path]}>
        <DatasetsView />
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

describe('AllAgentsDatasets at 2,400-agent global scale (E27, E32, GAP G10)', () => {
  it('caps listEvalDatasets calls to DATASETS_HUB_READ_CAP, excludes group rows, sorts attention first, and scopes in place', async () => {
    const scenarioClient = createFakeFleetHubClient({ scenario: 'global', now: NOW });
    const origListAgents = scenarioClient.listAgents.bind(scenarioClient);
    const listDatasetsSpy = vi.fn(async (agent: string) => ({
      schema: 'eval-dataset-list/v1' as const,
      agent,
      datasets: [],
      notes: [],
    }));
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

    const wrappedClient: HubClient = Object.assign(Object.create(scenarioClient) as HubClient, {
      listAgents: async (query?: Parameters<HubClient['listAgents']>[0], signal?: AbortSignal) => {
        const res = await origListAgents(query, signal);
        return { ...res, rows: [substrateGroupRow, ...res.rows] };
      },
      listEvalDatasets: listDatasetsSpy,
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, wrappedClient);

    await waitFor(() => expect(byId('adk-datasets-all-table')).toBeTruthy(), { timeout: 10_000 });

    // Never issues 2,400 serial or parallel per-agent listEvalDatasets calls
    expect(listDatasetsSpy.mock.calls.length).toBeLessThanOrEqual(DATASETS_HUB_READ_CAP);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Datasets');
    // D-K: the tabs name the scope, so the title is the row's label alone.
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toContain('all agents');
    expect(byId('adk-datasets-all-range')?.textContent).toContain('Last 7 days');
    expect(byId('adk-datasets-all-env')).toBeTruthy();

    const table = byId('adk-datasets-all-table')!;
    expect(table.getAttribute('data-rows')).toBe(String(ALL_AGENTS_EVAL_PAGE_SIZE));

    // No Substrate group row appears in the table
    const renderedAgents = [...table.querySelectorAll<HTMLElement>('tbody tr[data-agent]')].map((tr) =>
      tr.getAttribute('data-agent'),
    );
    expect(renderedAgents).not.toContain('substrate');

    // Worst-first order: regressed > failing > never-run > passing
    const statuses = [...table.querySelectorAll<HTMLElement>('tbody tr[data-status]')].map(
      (tr) => tr.getAttribute('data-status') as AllAgentsDatasetStatus,
    );
    for (let i = 1; i < statuses.length; i += 1) {
      expect(STATUS_ORDER[statuses[i]!]).toBeGreaterThanOrEqual(STATUS_ORDER[statuses[i - 1]!]);
    }

    // Show more reveals the next 50 rows
    fireEvent.click(byId('adk-datasets-all-more')!);
    expect(byId('adk-datasets-all-table')?.getAttribute('data-rows')).toBe(String(ALL_AGENTS_EVAL_PAGE_SIZE * 2));

    // Clicking a row scopes `?app=<agent>` in place and opens the single-agent Datasets page cleanly
    const firstRow = table.querySelector<HTMLElement>('tbody tr[data-agent]')!;
    const pickedAgent = firstRow.getAttribute('data-agent')!;
    fireEvent.click(firstRow);

    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toContain(`/agents/${pickedAgent}`);
    });
    // D-K: the agent's tab names it, not the title.
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toContain(pickedAgent);
  }, 20_000);

  it('sorts a failing dataset ahead of never-run and passing ones, words them as the verdict, and renders streamlined AdkEmptyState when empty (E27, E29)', async () => {
    const agents: AgentRow[] = [
      { agent: 'fresh_agent', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'failing_agent', env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
      { agent: 'untested_agent', env: 'dev', stage: 'Dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] },
    ];
    const twoHoursAgo = new Date(NOW - 2 * 3_600_000).toISOString();

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: agents }),
      summarizeEvalRuns: async () =>
        ({
          schema: 'eval-runs-summary/v1',
          errors: [],
          agents: [
            {
              schema: 'eval-runs-list/v1',
              agent: 'fresh_agent',
              env: 'prd',
              notes: [],
              runs: [
                {
                  run_id: 'f1',
                  engine: 'agents-cli',
                  state: 'COMPLETED',
                  verdict: 'PASS',
                  eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
                  created_at: twoHoursAgo,
                  dataset: { id: 'smoke', name: 'smoke' },
                  counts: { total: 10, passed: 10, failed: 0 },
                },
              ],
            },
            {
              schema: 'eval-runs-list/v1',
              agent: 'failing_agent',
              env: 'prd',
              notes: [],
              runs: [
                {
                  run_id: 's1',
                  engine: 'agents-cli',
                  state: 'COMPLETED',
                  verdict: 'FAIL',
                  eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
                  created_at: twoHoursAgo,
                  dataset: { id: 'regression_suite', name: 'regression_suite' },
                  counts: { total: 10, passed: 6, failed: 4 },
                },
            ],
          },
        ],
      }) as unknown as EvalRunSummaryDoc,
      listEvalDatasets: async () => ({ schema: 'eval-dataset-list/v1', agent: '', datasets: [], notes: [] }),
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);
    await waitFor(() => expect(byId('adk-datasets-all-table')).toBeTruthy());

    const rows = [...document.querySelectorAll<HTMLElement>('#adk-datasets-all-table tbody tr')];
    expect(rows.map((r) => `${r.getAttribute('data-agent')}:${r.getAttribute('data-status')}`)).toEqual([
      'failing_agent:failing',
      'untested_agent:never-run',
      'fresh_agent:passing',
    ]);
    expect(byId('adk-datasets-all-count')?.textContent).toBe('3');

    // Clicking the `Datasets` KPI hero filters to configured datasets (`?status=configured`) and presses matching status chips.
    const datasetsHero = document.querySelector<HTMLAnchorElement>('#adk-datasets-all-kpis-datasets [data-acc-status-link]')!;
    fireEvent.click(datasetsHero);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('status=configured'));
    const configuredRows = [...document.querySelectorAll<HTMLElement>('#adk-datasets-all-table tbody tr')];
    expect(configuredRows.map((r) => r.getAttribute('data-agent'))).toEqual(['failing_agent', 'fresh_agent']);
    // The status filter lives in the Status header, and the header count matches the 2 filtered rows.
    expect(byId('adk-datasets-all-chip-failing')).toBeNull();
    expect(byId('adk-datasets-all-table-filter-status')?.closest('th')).toBeTruthy();
    expect(byId('adk-datasets-all-table-filter-status')?.getAttribute('aria-label')).toBe('Filter by Status: Failing, Passing');
    expect(byId('adk-datasets-all-count')?.textContent).toBe('2');

    cleanup();

    const emptyClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [agents[2]!] }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      listEvalDatasets: async () => ({ schema: 'eval-dataset-list/v1', agent: 'untested_agent', datasets: [], notes: [] }),
    });
    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, emptyClient);

    expect(await screen.findByText('Create your first eval dataset')).toBeTruthy();
    expect(byId('adk-datasets-all-empty')?.textContent).toContain('agents-cli eval dataset list');
    expect(byId('adk-datasets-all-empty')?.querySelector('ol')).toBeNull();
  });

  it('shows loading and never the empty state while agents, eval summaries, or dataset reads are pending', async () => {
    let releaseAgents: (v: { schema: 'agents-list/v1'; rows: AgentRow[] }) => void = () => {};
    let releaseSummaries: (v: { schema: 'eval-runs-summary/v1'; agents: EvalRunListDoc[]; errors: [] }) => void = () => {};
    let releaseDatasets: (v: { schema: 'eval-dataset-list/v1'; agent: string; datasets: unknown[]; notes: [] }) => void = () => {};
    const agentsPromise = new Promise<{ schema: 'agents-list/v1'; rows: AgentRow[] }>((r) => {
      releaseAgents = r;
    });
    const summariesPromise = new Promise<{ schema: 'eval-runs-summary/v1'; agents: EvalRunListDoc[]; errors: [] }>((r) => {
      releaseSummaries = r;
    });
    const datasetsPromise = new Promise<{ schema: 'eval-dataset-list/v1'; agent: string; datasets: unknown[]; notes: [] }>((r) => {
      releaseDatasets = r;
    });

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => agentsPromise,
      summarizeEvalRuns: async () => summariesPromise,
      listEvalDatasets: async () => datasetsPromise as ReturnType<HubClient['listEvalDatasets']>,
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-datasets-all"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(byId('adk-datasets-all-loading')).toBeTruthy();
    expect(screen.getByText(ACC_DATASETS_ALL_LOADING)).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_DATASETS_START_TITLE)).toBeNull();

    releaseAgents({
      schema: 'agents-list/v1',
      rows: [{ agent: 'alpha', env: 'dev', stage: 'Dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] }],
    });
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-datasets-all"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_DATASETS_START_TITLE)).toBeNull();

    releaseSummaries({ schema: 'eval-runs-summary/v1', agents: [], errors: [] });
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-datasets-all"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_DATASETS_START_TITLE)).toBeNull();

    releaseDatasets({ schema: 'eval-dataset-list/v1', agent: 'alpha', datasets: [], notes: [] });
    expect(await screen.findByText(ACC_DATASETS_START_TITLE)).toBeTruthy();
    expect(byId('adk-datasets-all-empty')).toBeTruthy();
  });

  it('merges pre-fix stem-keyed runs into the declared dataset row instead of duplicating rows', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'pirate-eval2', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] }],
      }),
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'pirate-eval2',
        datasets: [
          { id: 'pirate-agent-eval', name: 'pirate-agent-eval', format: 'agents-cli', path: 'tests/eval/datasets/basic-dataset.json', version: 'a'.repeat(12), case_count: 19, tags: [] },
        ],
        notes: [],
      }),
      summarizeEvalRuns: async () => ({
        schema: 'eval-runs-summary/v1',
        agents: [
          {
            schema: 'eval-runs-list/v1',
            agent: 'pirate-eval2',
            runs: [
              {
                run_id: 'r-old',
                state: 'COMPLETED',
                created_at: new Date(Date.now() - 3600_000).toISOString(),
                dataset: { id: 'basic-dataset', name: 'basic-dataset' },
                metrics: [{ name: 'quality', threshold: 0.8, mean: 0.9, pass_rate: 1 }],
                counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0 },
              },
            ],
            notes: [],
          } as unknown as EvalRunListDoc,
        ],
        errors: [],
      }),
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);
    expect(await screen.findByText('pirate-agent-eval')).toBeTruthy();
    expect(byId('adk-datasets-all-count')?.textContent).toBe('1');
    expect(screen.queryByText('basic-dataset')).toBeNull();
  });

  it('merges pre-branch spaced-name runs into the canonical dataset row via name and aliases', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'pirate-eval2', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] }],
      }),
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'pirate-eval2',
        datasets: [
          {
            id: 'basic-dataset',
            name: 'Pirate agent eval',
            format: 'agents-cli',
            path: 'tests/eval/datasets/basic-dataset.json',
            version: 'a'.repeat(12),
            aliases: ['Pirate agent eval'],
            case_count: 19,
            tags: [],
          },
        ],
        notes: [],
      }),
      summarizeEvalRuns: async () => ({
        schema: 'eval-runs-summary/v1',
        agents: [
          {
            schema: 'eval-runs-list/v1',
            agent: 'pirate-eval2',
            runs: [
              {
                run_id: 'r-spaced',
                state: 'COMPLETED',
                created_at: new Date(Date.now() - 3600_000).toISOString(),
                dataset: { id: 'Pirate agent eval', name: 'Pirate agent eval' },
                metrics: [{ name: 'quality', threshold: 0.8, mean: 0.9, pass_rate: 1 }],
                counts: { total: 19, passed: 19, failed: 0, errored: 0, infra_excluded: 0 },
              },
            ],
            notes: [],
          } as unknown as EvalRunListDoc,
        ],
        errors: [],
      }),
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);
    expect(await screen.findByText('Pirate agent eval')).toBeTruthy();
    expect(byId('adk-datasets-all-count')?.textContent).toBe('1');
  });

  it('shows ErrorState with Refresh when summarizeEvalRuns fails instead of empty state', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'alpha', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] }],
      }),
      summarizeEvalRuns: async () => {
        throw new Error('eval summary down');
      },
      listEvalDatasets: async () => ({ schema: 'eval-dataset-list/v1', agent: 'alpha', datasets: [], notes: [] }),
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);
    const alert = await waitFor(() => {
      const el = byId('adk-datasets-all-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('eval summary down');
    expect(screen.queryByText(ACC_DATASETS_START_TITLE)).toBeNull();
  });

  it('shows ErrorState with Refresh when listEvalDatasets fails for all agents, and inline error on partial failure', async () => {
    let failAlpha = true;
    const listEvalDatasets = vi.fn(async (agent: string) => {
      if (agent === 'alpha' && failAlpha) throw new Error('datasets backend 500');
      return {
        schema: 'eval-dataset-list/v1' as const,
        agent,
        datasets: [{ id: 'smoke', name: 'smoke', format: 'agents-cli' as const, path: 'evals/smoke.json', version: 'a'.repeat(12), case_count: 3, tags: [] }],
        notes: [],
      };
    });

    const singleAgentClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'alpha', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] }],
      }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      listEvalDatasets,
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, singleAgentClient);
    const alert = await waitFor(() => {
      const el = byId('adk-datasets-all-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('datasets backend 500');
    expect(screen.queryByText(ACC_DATASETS_START_TITLE)).toBeNull();

    failAlpha = false;
    fireEvent.click(byId('adk-datasets-all-error-retry')!);
    expect(await screen.findByText('smoke')).toBeTruthy();
    cleanup();

    failAlpha = true;
    const partialClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          { agent: 'alpha', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] },
          { agent: 'beta', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] },
        ],
      }),
      summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      listEvalDatasets,
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, partialClient);
    await waitFor(() => expect(byId('adk-datasets-all-table')).toBeTruthy());
    const partialAlert = await waitFor(() => {
      const el = byId('adk-datasets-all-partial-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(partialAlert.getAttribute('role')).toBe('alert');
    expect(partialAlert.getAttribute('data-sdk-variant')).toBe('inline');
    expect(partialAlert.textContent).toContain('datasets backend 500');

    failAlpha = false;
    fireEvent.click(byId('adk-datasets-all-partial-error-retry')!);
    await waitFor(() => expect(byId('adk-datasets-all-partial-error')).toBeNull());
  });

  it('surfaces per-agent errors from 200 /evals/summary as inline partialError on AllAgentsDatasets', async () => {
    let broken = true;
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          { agent: 'alpha', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] },
          { agent: 'broken_bot', env: 'dev', stage: 'Dev', target: 'local', where: 'local', state: 'serving', you_can: ['view'] },
        ],
      }),
      summarizeEvalRuns: async () => ({
        schema: 'eval-runs-summary/v1',
        errors: broken ? [{ agent: 'broken_bot', message: 'corrupt bundle' }] : [],
        agents: [],
      }),
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: agent === 'alpha' ? [{ id: 'smoke', name: 'smoke', format: 'agents-cli', path: 'evals/smoke.json', version: 'a'.repeat(12), case_count: 3, tags: [] }] : [],
        notes: [],
      }),
    });

    renderDatasets(ROUTES.DEV_TOOLS_ADK_DATASETS, client);
    await waitFor(() => expect(byId('adk-datasets-all-table')).toBeTruthy());
    const partial = await waitFor(() => {
      const el = byId('adk-datasets-all-partial-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(partial.getAttribute('role')).toBe('alert');
    expect(partial.getAttribute('data-sdk-variant')).toBe('inline');
    expect(partial.textContent).toContain('broken_bot');
    expect(partial.textContent).toContain('corrupt bundle');

    broken = false;
    fireEvent.click(byId('adk-datasets-all-partial-error-retry')!);
    await waitFor(() => expect(byId('adk-datasets-all-partial-error')).toBeNull());
  });
});
