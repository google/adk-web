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

// Operate → Traces list: runs come from the ATIF fixtures, varied per run id and analyzed, so a row
// and the run page it opens agree; the summary, outcome counts and failure patterns are computed once, in
// listModel; the table has no accordion, no Approve or Deny, and only the columns this agent's extensions declare.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROUTES } from '../../../../routes.ts';
import { agentEnvironments, type AgentEnvironmentBinding } from '../../../../hub/fixtureEnvironments.ts';
import type { ListColumn, ListFilter } from '../../../../platform/traces/contract.ts';
import { envTelemetry } from '../../tracesModel.ts';
import { failurePatterns, inRange, matchesSearch, outcomeCounts, quantile, runCost, summarizeRuns } from '../listModel.ts';
import { listSampleRuns, loadSampleRun, parseSampleRunId, type ListRun } from '../sampleRuns.ts';
import { TracesTable } from '../TracesListParts.tsx';
import { lensModelsClear } from '../lensModelCache.ts';
import { TracesSummary } from '../TracesSummary.tsx';
import {
  TRACES_LIST_REDACTED_MESSAGE,
  TRACES_LIST_WHAT_WENT_WRONG,
} from '../../../../copy.ts';

const contributions = vi.hoisted(() => ({ columns: [] as unknown[], filters: [] as unknown[], platformColumns: [] as unknown[], platformFilters: [] as unknown[] }));
vi.mock('../../registry.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../registry.ts')>();
  return {
    ...real,
    resolveTraceContributions: (app: string) => {
      const real0 = real.resolveTraceContributions(app);
      const resolved = contributions.platformColumns.length || contributions.platformFilters.length
        ? { ...real0, platform: [...real0.platform, { extensionId: 'test-platform', listColumns: contributions.platformColumns as ListColumn[], listFilters: contributions.platformFilters as ListFilter[] }] }
        : real0;
      if (!contributions.columns.length && !contributions.filters.length) return resolved;
      return {
        ...resolved,
        lenses: [
          {
            moduleId: 'test-lens',
            id: 'test',
            matches: () => true,
            palette: {},
            listColumns: contributions.columns as ListColumn[],
            listFilters: contributions.filters as ListFilter[],
          },
        ],
      };
    },
  };
});

vi.mock('../../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: [], isLoading: false }) };
});

// After the mocks: the view reads the registry and the fleet.
const { TracesView } = await import('../../TracesView.tsx');

const NOW = Date.UTC(2026, 9, 30, 15, 0, 0);
const envOf = (app: string, id: string) => agentEnvironments({ app, deployments: [], deployedRevision: null }).find((e) => e.id === id)!;
const runsOf = (app: string, env: AgentEnvironmentBinding) => listSampleRuns(app, env, envTelemetry(env, false, app), {}, NOW);

const LocationProbe: React.FC = () => {
  const l = useLocation();
  return <output id="location-probe">{`${l.pathname}${l.search}`}</output>;
};
const location = () => document.getElementById('location-probe')?.textContent;

const renderList = (app: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
      <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
        <TracesView />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const rowIds = () => [...document.querySelectorAll('#adk-traces-table tbody tr[role="link"]')].map((r) => r.id.replace('adk-traces-table-row-', ''));

/** The headers without the agent's platform columns (`platformSlots.test.ts` checks those). */
const withoutPlatform = async (app: string, headers: (string | null)[]) => {
  const { resolveTraceContributions } = await import('../../registry.ts');
  const platform = new Set(resolveTraceContributions(app).platform.flatMap((p) => (p.listColumns ?? []).map((c) => c.label)));
  return headers.filter((h) => !platform.has(h ?? ''));
};

beforeEach(() => {
  contributions.columns = [];
  contributions.filters = [];
  contributions.platformColumns = [];
  contributions.platformFilters = [];
  lensModelsClear();
});

afterEach(() => cleanup());

describe('Traces list: sample runs', () => {
  it('lists every ATIF-fixture agent deterministically, newest first, with run ids that name env, index and fixture', async () => {
    for (const app of ['llm_assistant', 'order_workflow', 'incident_hybrid', 'inventory_agent']) {
      const env = envOf(app, 'dev');
      const a = await runsOf(app, env);
      const b = await runsOf(app, env);
      expect(a.length).toBe(8);
      expect(a.map((r) => [r.ref.runId, r.outcome, runCost(r.model)])).toEqual(b.map((r) => [r.ref.runId, r.outcome, runCost(r.model)]));
      expect(parseSampleRunId(a[0].ref.runId)).toMatchObject({ envId: 'dev', k: 0 });
      const starts = a.map((r) => r.ref.startedAt!);
      expect([...starts].sort((x, y) => y - x)).toEqual(starts);
      expect(new Set(a.map((r) => runCost(r.model))).size).toBeGreaterThan(4);
    }
  });

  it('opens the same run a row shows: loadSampleRun returns identical numbers', async () => {
    const env = envOf('order_workflow', 'prod');
    const runs = await runsOf('order_workflow', env);
    for (const run of runs.slice(0, 6)) {
      const loaded = await loadSampleRun('order_workflow', run.ref.runId, {}, NOW);
      expect(loaded?.ref).toEqual(run.ref);
      expect(loaded?.model.summary).toEqual(run.model.summary);
    }
    expect(await loadSampleRun('order_workflow', 'nope', {}, NOW)).toBeNull();
    expect(await loadSampleRun('order_workflow', 'prod:0:llm_run.atif.json', {}, NOW)).toBeNull();
  });

  it('scales ATIF 2.0 final_metrics.total_duration_ms alongside start_time and end_time', async () => {
    const runs = await runsOf('llm_assistant', envOf('llm_assistant', 'prod'));
    const completed = runs.filter((r) => r.outcome === 'succeeded');
    expect(completed.length).toBeGreaterThan(2);
    const durations = new Set<number>();
    for (const run of completed) {
      const doc = run.model.native?.document as {
        start_time?: string;
        end_time?: string;
        final_metrics?: { total_duration_ms?: number };
      } | undefined;
      expect(doc?.final_metrics?.total_duration_ms).toBeTypeOf('number');
      const wallMs = Date.parse(doc!.end_time!) - Date.parse(doc!.start_time!);
      expect(Math.abs(doc!.final_metrics!.total_duration_ms! - wallMs)).toBeLessThanOrEqual(5);
      durations.add(doc!.final_metrics!.total_duration_ms!);
    }
    expect(durations.size).toBeGreaterThan(2);
  });

  it('keeps gates as facts: the newest gated run is waiting, the gate approved on the rest', async () => {
    const runs = await runsOf('order_workflow', envOf('order_workflow', 'prod'));
    expect(runs[0]).toMatchObject({ outcome: 'waiting', gate: { status: 'waiting', tool: 'issue_refund' } });
    expect(runs[0].gate?.waitedMs).toBeGreaterThan(0);
    expect(runs.some((r) => r.outcome === 'succeeded' && r.gate?.status === 'approved')).toBe(true);
    // An agent whose runs have no gate never waits.
    expect((await runsOf('llm_assistant', envOf('llm_assistant', 'prod'))).some((r) => r.outcome === 'waiting')).toBe(false);
  });

  it('ends a failed run on its failed tool call, with no reply after it', async () => {
    const runs = await runsOf('incident_hybrid', envOf('incident_hybrid', 'prod'));
    const failed = runs.filter((r) => r.outcome === 'failed');
    expect(failed.length).toBeGreaterThan(0);
    for (const r of failed) {
      expect(r.failure?.message).toMatch(/^Error: /);
      expect(r.model.steps[r.model.steps.length - 1].i).toBe(r.failure!.step);
      expect(r.model.steps[r.failure!.step].calls.some((c) => c.error && c.name === r.failure!.tool)).toBe(true);
    }
  });

  it('strips message text where the environment does not capture it, and nowhere else', async () => {
    const staging = await runsOf('inventory_agent', envOf('inventory_agent', 'staging'));
    expect(staging.length).toBeGreaterThan(0);
    expect(staging.every((r) => r.ask === null && r.firstTool === 'check_stock')).toBe(true);
    expect(staging[0].model.steps.filter((s) => s.message).every((s) => s.message === TRACES_LIST_REDACTED_MESSAGE)).toBe(true);
    // Redacted runs still finish: a reply was there, only its words are gone.
    expect(staging.some((r) => r.outcome === 'succeeded')).toBe(true);
    const dev = await runsOf('inventory_agent', envOf('inventory_agent', 'dev'));
    expect(dev.every((r) => r.ask && r.ask !== TRACES_LIST_REDACTED_MESSAGE)).toBe(true);
  });

  it('lists nothing for a denied project, an environment not deployed, or an agent without fixtures', async () => {
    expect(await runsOf('inventory_agent', envOf('inventory_agent', 'prod'))).toEqual([]);
    expect(await runsOf('gear_advisor', envOf('gear_advisor', 'dev'))).toEqual([]);
    expect(await runsOf('billing_assistant', envOf('billing_assistant', 'prod'))).toEqual([]);
  });
});

describe('Traces list: what it computes', () => {
  let runs: ListRun[];
  beforeEach(async () => {
    runs = await runsOf('incident_hybrid', envOf('incident_hybrid', 'prod'));
  });

  it('takes quantiles by nearest rank', () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([5, 1, 3], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 100], 0.95)).toBe(19);
  });

  it('windows by time range and summarizes the window with a series per tile', () => {
    const day = inRange(runs, '24h', NOW);
    const week = inRange(runs, '7d', NOW);
    expect(day.length).toBeGreaterThan(3);
    expect(week.length).toBeGreaterThan(day.length);
    const s = summarizeRuns(day, '24h', NOW);
    const counts = outcomeCounts(day);
    expect(s.runs).toBe(day.length);
    expect(s.finished).toBe(counts.succeeded + counts.failed);
    expect(s.successRate).toBeCloseTo(counts.succeeded / (counts.succeeded + counts.failed));
    expect(s.series.runs).toHaveLength(24);
    expect(s.series.runs.reduce((t, n) => t! + n!, 0)).toBe(day.length);
    expect(s.totalCost).toBeCloseTo(day.reduce((t, r) => t + runCost(r.model), 0));
    expect(s.cachedShare).toBeGreaterThan(0.5);
  });

  it('groups failed runs by the tool they failed on, most runs first', () => {
    const patterns = failurePatterns(runs, (tool) => `${tool} failed`);
    const failed = runs.filter((r) => r.outcome === 'failed');
    expect(patterns.reduce((t, p) => t + p.count, 0)).toBe(failed.length);
    expect(patterns.map((p) => p.count)).toEqual([...patterns.map((p) => p.count)].sort((a, b) => b - a));
    for (const p of patterns) {
      expect(p.runIds.every((id) => failed.find((r) => r.ref.runId === id)?.failure?.tool === p.label.replace(' failed', ''))).toBe(true);
    }
  });

  it('searches the ask, the tools and the failure', () => {
    const r = runs.find((x) => x.outcome === 'failed')!;
    expect(matchesSearch(r, 'SLO ALERT')).toBe(true);
    expect(matchesSearch(r, 'edit_file')).toBe(true);
    expect(matchesSearch(r, r.failure!.message.slice(7, 20))).toBe(true);
    expect(matchesSearch(r, 'no such thing')).toBe(false);
  });
});

describe('Operate → Traces list page', { timeout: 20_000 }, () => {
  it('draws the summary strip, outcome count filters and one-line rows that open the run page', async () => {
    renderList('order_workflow');
    await screen.findByRole('table');
    for (const tile of ['runs', 'success', 'cost', 'duration', 'tokens']) expect(document.getElementById(`adk-traces-summary-${tile}`)).toBeTruthy();
    // No accordion, no Approve or Deny, no expand buttons: a row is a link.
    expect(document.querySelector('[id^="adk-traces-approve"], [id^="adk-traces-deny"], [id^="adk-traces-expand"]')).toBeNull();
    expect(screen.queryByText('Approve')).toBeNull();

    const waiting = document.getElementById('adk-traces-filter-waiting')!;
    expect(waiting.textContent).toMatch(/^\d+ waiting for approval$/);
    const all = rowIds();
    fireEvent.click(waiting);
    expect(waiting.getAttribute('aria-pressed')).toBe('true');
    const onlyWaiting = rowIds();
    expect(onlyWaiting.length).toBe(Number(waiting.textContent!.split(' ')[0]));
    expect(onlyWaiting.length).toBeLessThan(all.length);
    fireEvent.click(waiting);
    expect(rowIds()).toEqual(all);

    fireEvent.click(document.getElementById(`adk-traces-table-row-${all[0]}`)!);
    expect(location()?.endsWith(`/agents/order_workflow${ROUTES.DEV_TOOLS_ADK_TRACES}?env=prod&trace=${encodeURIComponent(all[0])}`)).toBe(true);
  });

  it('lists what went wrong; a pattern filters the table to its runs', async () => {
    renderList('incident_hybrid');
    await screen.findByRole('table');
    fireEvent.click(document.getElementById('adk-traces-range')!);
    fireEvent.click(await screen.findByText('Last 7 days'));
    expect(screen.getByRole('heading', { name: TRACES_LIST_WHAT_WENT_WRONG })).toBeTruthy();
    const first = document.querySelector<HTMLButtonElement>('#adk-traces-pattern button')!;
    const count = Number(first.textContent!.match(/(\d+) runs?$/)![1]);
    fireEvent.click(first);
    expect(rowIds()).toHaveLength(count);
  });

  it('draws no failure section and no extension columns when there is nothing to show', async () => {
    renderList('inventory_agent');
    fireEvent.click(document.getElementById('adk-traces-env')!);
    fireEvent.click(await screen.findByText('Development'));
    await screen.findByRole('table');
    const headers = [...document.querySelectorAll('#adk-traces-table thead th')].map((th) => th.textContent);
    // Cache % is core: these runs measured cached tokens. Platform columns are tested alongside platformSlots.
    expect(await withoutPlatform('inventory_agent', headers)).toEqual(['Ask', 'Outcome', 'Steps', 'Duration', 'Cost', 'Cache %', 'When']);
  });

  it('adds only the columns and count filters the agent\'s extensions declare', async () => {
    contributions.columns = [
      { id: 'files', label: 'Files', align: 'end', cell: (_run: unknown, model: { summary: { steps: number } } | null) => (model ? String(model.summary.steps) : null) },
      // Declared but with nothing to say for any row in view: not drawn.
      { id: 'tests', label: 'Tests', cell: () => null },
    ];
    contributions.filters = [{ id: 'long', label: '{count} long runs', test: (_run: unknown, model: { summary: { steps: number } } | null) => (model?.summary.steps ?? 0) > 7 }];
    renderList('llm_assistant');
    await screen.findByRole('table');
    // A lens's columns draw from first paint, empty until trajectories open; a platform's only when a row has data.
    const headers = [...document.querySelectorAll('#adk-traces-table thead th')].map((th) => th.textContent);
    expect(await withoutPlatform('llm_assistant', headers)).toEqual(['Ask', 'Outcome', 'Steps', 'Duration', 'Cost', 'Cache %', 'Files', 'Tests', 'When']);
    await waitFor(() => expect(document.querySelector('#adk-traces-table tbody td[data-loaded="true"]')).toBeTruthy());
    // Once every opened row is empty for a lens column, it goes (strict gating); a column with values stays.
    await waitFor(() => expect(document.getElementById('adk-traces-lens-note')).toBeNull());
    await waitFor(() => expect(document.querySelector('#adk-traces-table thead')?.textContent).not.toContain('Tests'));
    expect(document.querySelector('#adk-traces-table thead')?.textContent).toContain('Files');
    const long = document.getElementById('adk-traces-filter-long')!;
    expect(long.textContent).toMatch(/^\d+ long runs$/);
    fireEvent.click(long);
    await waitFor(() => expect(rowIds().length).toBe(Number(long.textContent!.split(' ')[0])));
  });

  it.each(['order_workflow', 'llm_assistant'])('treats a platform column and filter as on main, on %s (#708)', async (app) => {
    contributions.platformColumns = [{ id: 'pcol', label: 'Plat', cell: () => 'P' }];
    contributions.platformFilters = [{ id: 'pflt', label: '{count} plat', test: () => true }];
    renderList(app);
    await screen.findByRole('table');
    await waitFor(() => expect(document.querySelector('#adk-traces-table thead')?.textContent).toContain('Plat'));
    await new Promise((r) => setTimeout(r, 600));
    const cell = [...document.querySelectorAll('#adk-traces-table tbody tr')][0].querySelectorAll('td');
    const plat = [...document.querySelectorAll('#adk-traces-table thead th')].findIndex((th) => th.textContent === 'Plat');
    expect(cell[plat].textContent).toBe('P');
    expect(cell[plat].hasAttribute('data-loaded')).toBe(false);
    expect(cell[plat].hasAttribute('title')).toBe(false);
    const f = document.getElementById('adk-traces-filter-pflt')!;
    expect(f.textContent).toMatch(/^\d+ plat$/);
    fireEvent.click(f);
    expect(document.getElementById('adk-traces-lens-note')).toBeNull();
  });

  it('aborts the old list load\'s opens when the environment changes (#708)', async () => {
    contributions.columns = [{ id: 'files', label: 'Files', cell: (_run: unknown, model: { summary: { steps: number } } | null) => (model ? String(model.summary.steps) : null) }];
    const abort = vi.spyOn(AbortController.prototype, 'abort');
    renderList('order_workflow');
    await waitFor(() => expect(document.querySelector('#adk-traces-table tbody td[data-loaded="true"]')).toBeTruthy());
    abort.mockClear();
    fireEvent.click(document.getElementById('adk-traces-env')!);
    fireEvent.click(await screen.findByText('Development'));
    await waitFor(() => expect(abort).toHaveBeenCalled());
    abort.mockRestore();
  });

  it('refills the lens column when the environment goes A to B to A (#708)', async () => {
    contributions.columns = [{ id: 'files', label: 'Files', cell: (_run: unknown, model: { summary: { steps: number } } | null) => (model ? String(model.summary.steps) : null) }];
    renderList('order_workflow');
    const filled = () => document.querySelector('#adk-traces-table tbody tr td[data-loaded="true"]');
    await waitFor(() => expect(filled()).toBeTruthy());
    for (const env of ['Development', 'Production']) {
      fireEvent.click(document.getElementById('adk-traces-env')!);
      fireEvent.click(await screen.findByRole('option', { name: env }).catch(() => screen.findByText(env)));
      await waitFor(() => expect(filled()).toBeTruthy());
    }
  });

  it('leaves Cache % out when no run measured cached tokens', async () => {
    const runs = (await runsOf('llm_assistant', envOf('llm_assistant', 'dev'))).slice(0, 2);
    render(<TracesTable id="t" runs={runs} columns={[]} showCache={false} now={NOW} onOpen={() => {}} />);
    expect([...document.querySelectorAll('#t thead th')].map((th) => th.textContent)).toEqual(['Ask', 'Outcome', 'Steps', 'Duration', 'Cost', 'When']);
    expect(document.querySelectorAll('#t tbody tr')).toHaveLength(2);
  });

  it('renders every fleet agent: a table where its runs load, else one empty or denied card, never Approve or Deny', async () => {
    const fleet = ['llm_assistant', 'order_workflow', 'incident_hybrid', 'pr_reviewer', 'inventory_agent'];
    for (const app of fleet) {
      renderList(app);
      await waitFor(() => expect(document.querySelector('#adk-traces-table, #adk-traces-empty, #adk-traces-denied')).toBeTruthy());
      expect(document.querySelectorAll('#adk-traces-table, #adk-traces-empty, #adk-traces-denied')).toHaveLength(1);
      expect(screen.queryByText('Approve')).toBeNull();
      expect(screen.queryByText('Deny')).toBeNull();
      if (document.getElementById('adk-traces-table')) {
        expect(rowIds().length).toBeGreaterThan(0);
        // One environment at a time.
        expect(new Set(rowIds().map((id) => parseSampleRunId(id)?.envId)).size).toBe(1);
      }
      cleanup();
    }
  });

  it('draws only the tiles with something to measure: no N/A figure', async () => {
    const empty = summarizeRuns([], '1h', NOW);
    render(<TracesSummary id="s" summary={empty} />);
    expect([...document.querySelectorAll('#s > div')].map((tile) => tile.id)).toEqual(['s-runs']);
    cleanup();
    const runs = await runsOf('order_workflow', envOf('order_workflow', 'dev'));
    const onlyWaiting = runs.filter((r) => r.outcome === 'waiting');
    render(<TracesSummary id="s" summary={summarizeRuns(onlyWaiting, '7d', NOW)} />);
    // Nothing finished, so no success rate; the rest still measure.
    expect([...document.querySelectorAll('#s > div')].map((tile) => tile.id)).toEqual(['s-runs', 's-cost', 's-duration', 's-tokens']);
  });

  it('shows the redacted ask where content is not captured', async () => {
    renderList('inventory_agent');
    fireEvent.click(document.getElementById('adk-traces-env')!);
    fireEvent.click(await screen.findByText('Staging'));
    await screen.findByRole('table');
    expect(document.getElementById('adk-traces-source')?.textContent).toContain('message content not captured');
    expect(document.querySelector('#adk-traces-table tbody tr')?.textContent).toContain('Content not captured (check_stock)');
  });
});
