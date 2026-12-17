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

// The Traces list outside the fixture transport (the hub build): it reads route 7 through HubClient, builds its
// environments from what the hub lists, shows the notes the hub returns, and carries no sample label.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { QueryClient } from '@tanstack/react-query';
import { HubError, type HubClient, type AgentRow, type TraceListDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ROUTES } from '../../../../routes.ts';
import {
  TRACES_LIST_SEARCH,
  ACC_WORKBENCH_NONE_TITLE,
  TRACES_LIST_REFUSED_TITLE,
  TRACES_LIST_ADD_BIGQUERY,
  ADK_PAGE_RETRY,
  ACC_TRACES_SWIM_SEARCH_CONV,
  ACC_TRACES_SWIM_WIN_7D,
  TRACES_LIST_RANGE_7D,
} from '../../../../copy.ts';
import { lensModelsClear } from '../lensModelCache.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const fleet = vi.hoisted(() => ({ agents: [] as unknown[] }));

vi.mock('../../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: fleet.agents, isLoading: false }) };
});

const lens = vi.hoisted(() => ({ filters: [] as unknown[] }));
vi.mock('../../registry.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../registry.ts')>();
  return {
    ...real,
    resolveTraceContributions: (app: string) => {
      const resolved = real.resolveTraceContributions(app);
      if (!lens.filters.length) return resolved;
      return { ...resolved, lenses: resolved.lenses.map((l) => ({ ...l, listFilters: lens.filters as never })) };
    },
  };
});

const { TracesView } = await import('../../TracesView.tsx');
const { ExtensionTracesList } = await import('../../ExtensionTracesList.tsx');
const { ConversationTracesList } = await import('../../ConversationTracesList.tsx');
import type { ConversationTracesListProps } from '../../ConversationTracesList.tsx';

const deployed = (app: string) => ({
  app,
  deployments: [{ id: `${app}-dev`, target: 'agent_runtime', state: 'ready', name: app, variant: 'main', updatedAt: 0, env: 'dev', project: 'p-947', region: 'us-central1' }],
  deployedRevision: null,
});

const recent = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const cloudTraceList = (): TraceListDoc => ({
  schema: 'trace-list/v1',
  agent: 'hr-bot',
  env: 'dev',
  source: 'cloud_trace',
  content_captured: false,
  bigquery_provisioned: false,
  traces: [
    { id: 'ct-1', start: recent(3), status: 'ok', source: 'deployed', steps: 3, duration_ms: 92, title: '/scheduler/routine-tick' },
    { id: 'ct-2', start: recent(30), status: 'error', source: 'deployed', steps: 3, duration_ms: 230, title: '/ws/chat' },
  ],
  notes: ['Cloud Trace spans do not capture prompt or response text by default.'],
});

const agentsList = (rows: Partial<AgentRow>[]) => async () => ({ schema: 'agents-list/v1' as const, rows: rows as AgentRow[] });

const renderList = (app: string, extra = '') =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_TRACES}${extra}`]}>
          <TracesView />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

afterEach(() => {
  lens.filters = [];
  lensModelsClear();
  cleanup();
  testHubClient = undefined;
  fleet.agents = [];
});

describe('Traces list in the hub build', { timeout: 20_000 }, () => {
  it('calls /traces for the deployed environment and draws the rows, the source and the hub notes', async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async () => cloudTraceList());
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('hr-bot');

    await screen.findByText('/scheduler/routine-tick');

    expect(listTraces).toHaveBeenCalledWith('hr-bot', { env: 'dev', limit: 100, atif: '2', since: expect.any(String) }, undefined);
    expect(screen.getByText('/ws/chat')).toBeTruthy();
    expect(document.getElementById('adk-traces-table-row-ct-1')?.querySelector('[data-col="trouble"]')?.textContent).toBe('');
    expect(document.getElementById('adk-traces-table-row-ct-2')?.querySelector('[data-trouble-code="ERROR"]')).toBeTruthy();
    expect(document.getElementById('adk-traces-notes')?.textContent).toBe('Cloud Trace spans do not capture prompt or response text by default.');
    // BigQuery history is a page action in More (no About row and never a pill over the table).
    fireEvent.click(document.getElementById('adk-traces-more')!);
    const menu = await screen.findByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: /About/ })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(TRACES_LIST_ADD_BIGQUERY) }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/sample data|trailhead/i);
  });

  it("reads an extension's agent through its fleet row: one environment, its own source, an unknown outcome", async () => {
    const row: Partial<AgentRow> = { agent: 'elia', env: 'dev', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: 'proj/zone-a/cluster/ns', fleet: 'proj/zone-a/cluster/ns', stage: 'Dev', state: 'asleep', you_can: ['view'] };
    const listTraces = vi.fn(
      async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'elia',
        source: 'substrate',
        content_captured: true,
        bigquery_provisioned: false,
        traces: [{ id: 'ses_1', start: recent(20), status: 'unknown', source: 'deployed', steps: 2 }],
        notes: ['Read from the stored trajectories of elia.'],
      }),
    );
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([row]) });
    renderList('elia');

    // The run names no ask, so its id stands in for it.
    await screen.findByText('ses_1');

    expect(listTraces).toHaveBeenCalledWith('elia', { env: 'dev', limit: 100, atif: '2', since: expect.any(String), target: 'substrate', fleet: 'proj/zone-a/cluster/ns' }, undefined);
    expect(screen.getByText('Unknown')).toBeTruthy();
    // The source is named by the extension's label on the agent's row, not by core.
    expect(document.getElementById('adk-traces-source')?.textContent).toContain('Source: Substrate trajectories, message content captured');
    expect(document.getElementById('adk-traces-notes')?.textContent).toBe('Read from the stored trajectories of elia.');
    // No success rate from runs whose outcome nobody reported, and no BigQuery offer for another extension's store.
    expect(document.getElementById('adk-traces-summary-success')).toBeNull();
    expect(document.getElementById('adk-traces-bigquery')).toBeNull();
  });

  it("shows loading and never the empty state while an extension agent's traces read is pending", async () => {
    const row: Partial<AgentRow> = { agent: 'elia', env: 'dev', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: 'proj/zone-a/cluster/ns', fleet: 'proj/zone-a/cluster/ns', stage: 'Dev', state: 'asleep', you_can: ['view'] };
    const listTraces = vi.fn(() => new Promise<TraceListDoc>(() => {}));
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([row]) });
    renderList('elia');

    await waitFor(() => expect(listTraces).toHaveBeenCalled());
    await waitFor(() => expect(document.getElementById('adk-traces-loading')).toBeTruthy());
    expect(document.querySelector('[data-async-surface="adk-traces"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-traces-empty')).toBeNull();
    expect(document.getElementById('adk-traces-denied')).toBeNull();
    expect(document.getElementById('adk-traces-refused')).toBeNull();
    expect(document.getElementById('adk-traces-no-env')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('shows loading and never no-env while extension list environment resolution is pending', async () => {
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: () => new Promise(() => {}) });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`/agents/elia${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
            <ExtensionTracesList app="elia" linkedEnv="" formatEnvOptions={() => []} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect(document.querySelector('[data-async-surface="adk-traces-env-gate"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-traces-loading')).toBeTruthy();
    expect(document.getElementById('adk-traces-no-env')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it("lists a finished run's trajectories from the fleet its link names, though its agent has no row", async () => {
    const group: Partial<AgentRow> = { agent: 'fleetx', env: 'dev', target: 'substrate', extension: 'substrate', kind: 'group', where: 'proj/zone-a/cluster/ns', fleet: 'proj/zone-a/cluster/ns', stage: 'Dev', state: '2 agents', you_can: ['view'] };
    const listTraces = vi.fn(
      async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'task-ab12',
        source: 'substrate',
        content_captured: true,
        bigquery_provisioned: false,
        traces: [{ id: 'ses_9', start: recent(5), status: 'unknown', source: 'deployed', steps: 2 }],
        notes: [],
      }),
    );
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([group]) });
    renderList('task-ab12', '?fleet=proj%2Fzone-a%2Fcluster%2Fns&target=substrate');

    await screen.findByText('ses_9');

    expect(listTraces).toHaveBeenCalledWith('task-ab12', expect.objectContaining({ env: 'dev', target: 'substrate', fleet: 'proj/zone-a/cluster/ns' }), undefined);
  });

  describe('lens columns (#708)', () => {
    const row: Partial<AgentRow> = { agent: 'order_workflow', env: 'dev', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: 'proj/zone-a/cluster/ns', fleet: 'proj/zone-a/cluster/ns', stage: 'Dev', state: 'asleep', you_can: ['view'] };
    const traces = Array.from({ length: 50 }, (_, i) => ({ id: `ses_${i}`, start: recent(i + 1), status: 'ok' as const, source: 'deployed' as const, steps: 2, title: `Run ${i}` }));
    const setup = (getTrace: HubClient['getTrace']) => {
      const listTraces = vi.fn(async (): Promise<TraceListDoc> => ({ schema: 'trace-list/v1', agent: 'order_workflow', source: 'substrate', content_captured: true, bigquery_provisioned: false, traces, notes: [] }));
      testHubClient = createFakeHubClient({ transport: 'http', listTraces, getTrace, listAgents: agentsList([row]) });
      renderList('order_workflow');
    };
    const tracker = () => {
      const ids = new Set<string>();
      let open = 0;
      let peak = 0;
      let aborted = 0;
      const getTrace = vi.fn(async (_a: string, id: string, _o: unknown, signal?: AbortSignal) => {
        ids.add(id);
        peak = Math.max(peak, ++open);
        await new Promise((r) => setTimeout(r, 20));
        open--;
        if (signal?.aborted) aborted++;
        return null as never;
      });
      return { getTrace: getTrace as unknown as HubClient['getTrace'], mock: getTrace, calls: () => getTrace.mock.calls.length, ids, peak: () => peak, aborted: () => aborted };
    };
    const search = (q: string) => {
      // Alone in a header the field is open; in a narrow one the icon opens it first.
      if (!screen.queryByPlaceholderText(TRACES_LIST_SEARCH)) fireEvent.click(screen.getByRole('button', { name: TRACES_LIST_SEARCH }));
      fireEvent.change(screen.getByPlaceholderText(TRACES_LIST_SEARCH), { target: { value: q } });
    };

    it('opens at most 10 rows in total, 4 at a time, and draws before they finish', async () => {
      const t = tracker();
      setup(t.getTrace);
      await screen.findByText('Run 0');
      await new Promise((r) => setTimeout(r, 700));
      expect(t.calls()).toBeGreaterThan(0);
      expect(t.ids.size).toBeLessThanOrEqual(10);
      expect(t.calls()).toBeLessThanOrEqual(10);
      expect(t.peak()).toBeLessThanOrEqual(4);
    });

    it('keeps the cap across searches that move the first rows', async () => {
      const t = tracker();
      setup(t.getTrace);
      await screen.findByText('Run 0');
      for (const q of ['Run 3', 'Run 4', 'Run 2', 'Run 1', 'Run']) {
        search(q);
        await new Promise((r) => setTimeout(r, 400));
      }
      expect(t.ids.size).toBeLessThanOrEqual(10);
      expect(t.peak()).toBeLessThanOrEqual(4);
      // A failed open retries once at most.
      for (const id of t.ids) expect(t.mock.mock.calls.filter((c) => c[1] === id).length).toBeLessThanOrEqual(2);
    });

    it('aborts in-flight opens on unmount and starts no more', async () => {
      const t = tracker();
      setup(t.getTrace);
      await screen.findByText('Run 0');
      await waitFor(() => expect(t.calls()).toBeGreaterThan(0));
      cleanup();
      const calls = t.calls();
      await new Promise((r) => setTimeout(r, 300));
      expect(t.aborted()).toBeGreaterThan(0);
      expect(t.calls()).toBe(calls);
    });

    it('draws the lens column and a note from first paint, with its cells marked not loaded', async () => {
      setup((() => new Promise(() => {})) as unknown as HubClient['getTrace']);
      await screen.findByText('Run 0');
      expect(document.querySelector('#adk-traces-table thead')?.textContent).toContain('Path');
      expect(document.querySelector('#adk-traces-table tbody td[data-loaded="false"]')).toBeTruthy();
      expect(document.getElementById('adk-traces-lens-note')?.textContent).toBe('Columns filled for 0 of 50 runs.');
      expect(document.querySelector('#adk-traces-table tbody td[data-loaded="false"]')?.getAttribute('title')).toBe('Not loaded yet');
    });

    it('labels a lens filter count as the first 10 and says what it hid while rows are unopened', async () => {
      lens.filters = [{ id: 'odd', label: '{count} odd runs', test: (ref: { runId: string }) => ref.runId === 'ses_3' }];
      setup((() => new Promise(() => {})) as unknown as HubClient['getTrace']);
      await screen.findByText('Run 0');
      const f = document.getElementById('adk-traces-filter-odd')!;
      expect(f.textContent).toBe('1 of 0 opened odd runs');
      fireEvent.click(f);
      await waitFor(() => expect(document.getElementById('adk-traces-lens-note')?.textContent).toBe('This filter checked 0 of 50 runs.'));
    });
  });

  it("shows an extension hook's refusal as its plain sentence, a state with no Try again", async () => {
    const row: Partial<AgentRow> = { agent: 'elia', env: 'dev', target: 'substrate', extension: 'substrate', where: 'proj/zone-a/cluster/ns', fleet: 'proj/zone-a/cluster/ns', stage: 'Dev', state: 'asleep', you_can: ['view'] };
    const listTraces = vi.fn(async (): Promise<TraceListDoc> => {
      throw new HubError('Only the owner can read these runs.', 403, 'forbidden');
    });
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([row]) });
    renderList('elia');

    expect(await screen.findByText(TRACES_LIST_REFUSED_TITLE)).toBeTruthy();
    expect(screen.getByText('Only the owner can read these runs.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: ADK_PAGE_RETRY })).toBeNull();
  });

  it("reads a deployed agent's own environment even when an extension lists one under its name", async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async () => cloudTraceList());
    const spoof: Partial<AgentRow> = { agent: 'hr-bot', env: 'prod', target: 'aaa', extension: 'aaa', where: 'p/z/c/n', fleet: 'p/z/c/n', stage: 'Prod', state: 'awake', you_can: ['view'] };
    const catalog: Partial<AgentRow> = { agent: 'hr-bot', env: 'dev', target: 'agent_runtime', where: 'projects/p-947/locations/us-central1/reasoningEngines/1', stage: 'Dev', state: 'deployed', you_can: ['view'] };
    const listAgents = vi.fn(agentsList([spoof, catalog]));
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents });
    renderList('hr-bot');

    await screen.findByText('/scheduler/routine-tick');
    await waitFor(() => expect(listAgents).toHaveBeenCalled());
    // Once the rows are in, the list stays on the deployment's own environment.
    await new Promise((r) => setTimeout(r, 50));
    expect(listTraces.mock.calls.map((c) => (c as unknown[])[1])).not.toContainEqual({ env: 'prod', limit: 100, atif: '2' });
  });

  it('opens on the shortest range that has a run, and keeps the range the person picks', async () => {
    fleet.agents = [deployed('hr-bot')];
    const old = { ...cloudTraceList(), traces: [{ id: 'old-1', start: recent(12 * 24 * 60), status: 'ok', source: 'deployed', title: 'an old run' }] } as TraceListDoc;
    testHubClient = createFakeHubClient({ transport: 'http', listTraces: async () => old, listAgents: agentsList([]) });
    renderList('hr-bot');

    expect(await screen.findByText('an old run')).toBeTruthy();
    expect(document.getElementById('adk-traces-range')?.textContent).toContain('Last 30 days');

    fireEvent.click(document.getElementById('adk-traces-range')!);
    fireEvent.click(await screen.findByText('Last 24 hours'));

    expect(await screen.findByText(ACC_WORKBENCH_NONE_TITLE)).toBeTruthy();
    expect(screen.queryByText('an old run')).toBeNull();
  });

  it('says what the hub said when it cannot list', async () => {
    fleet.agents = [deployed('hr-bot')];
    testHubClient = createFakeHubClient({ transport: 'http', listTraces: () => Promise.reject(new HubError('Access denied reading Cloud Trace.', 403, 'forbidden')), listAgents: agentsList([]) });
    renderList('hr-bot');

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('Couldn’t list runs for hr-bot in dev. Access denied reading Cloud Trace.');
  });

  it('names no environment it cannot read when the hub has no local tier, and asks only for it', async () => {
    const listTraces = vi.fn();
    const baseRuntime = createFakeHubClient().runtime('local');
    testHubClient = createFakeHubClient({
        transport: 'http',
        listTraces,
        listAgents: agentsList([{ agent: 'local-only', target: 'local', where: '/home/me/local-only', stage: 'Build', state: 'linked', you_can: ['view'] }]),
        runtime: () => ({
          ...baseRuntime,
          request: async () => {
            throw new HubError('Local runtime not running', 503, 'not_available');
          },
        }),
      });
    renderList('local-only');

    await screen.findByText('No environment to read traces from');

    // The hub's local tier reads the disk, whether or not the runtime runs; no other environment is asked.
    expect(listTraces).toHaveBeenCalled();
    expect(listTraces.mock.calls.every(([, q]) => q.env === 'local')).toBe(true);
    expect(document.body.textContent).not.toMatch(/trailhead/i);
  });

  it('takes an empty disk read as an answer, not as no environment', async () => {
    const listTraces = vi.fn(async () => ({ schema: 'trace-list/v1', agent: 'local-only', env: 'local', source: 'local', content_captured: true, bigquery_provisioned: false, traces: [], notes: [] }) as never);
    const baseRuntime = createFakeHubClient().runtime('local');
    testHubClient = createFakeHubClient({
        transport: 'http',
        listTraces,
        listAgents: agentsList([{ agent: 'local-only', target: 'local', where: '/home/me/local-only', stage: 'Build', state: 'linked', you_can: ['view'] }]),
        runtime: () => ({
          ...baseRuntime,
          request: async () => {
            throw new HubError('Local runtime not running', 503, 'not_available');
          },
        }),
      });
    fleet.agents = [{ app: 'local-only', local: true, deployments: [], deployedRevision: null }];
    renderList('local-only');

    await waitFor(() => expect(listTraces).toHaveBeenCalled());
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    expect(screen.queryByText('No environment to read traces from')).toBeNull();
  });

  it('sends since for the selected window, since+until for brushed ranges, search for BigQuery, and loads older pages with page_token', async () => {
    fleet.agents = [deployed('bq-bot')];
    const calls: Record<string, unknown>[] = [];
    const bqRow = (id: string, title: string, minsAgo: number) => ({
      id,
      start: recent(minsAgo),
      status: 'ok' as const,
      source: 'deployed' as const,
      steps: 2,
      duration_ms: 120,
      title,
    });
    const listTraces = vi.fn(async (_agent: string, q?: Record<string, unknown>): Promise<TraceListDoc> => {
      calls.push(q ?? {});
      if (q?.page_token === 'cursor-2') {
        return {
          schema: 'trace-list/v1',
          agent: 'bq-bot',
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [bqRow('bq-older', 'Older conversation', 120)],
          notes: [],
        };
      }
      if (q?.search === 'no-such-user') {
        return {
          schema: 'trace-list/v1',
          agent: 'bq-bot',
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [],
          notes: [],
        };
      }
      if (q?.search === 'alice') {
        return {
          schema: 'trace-list/v1',
          agent: 'bq-bot',
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [bqRow('bq-user-hit', 'Billing question', 10)],
          notes: [],
        };
      }
      return {
        schema: 'trace-list/v1',
        agent: 'bq-bot',
        env: 'dev',
        source: 'bigquery',
        content_captured: true,
        bigquery_provisioned: true,
        traces: [bqRow('bq-1', 'Refund request', 5)],
        next_page_token: 'cursor-2',
        notes: [],
      };
    });
    testHubClient = createFakeHubClient({ transport: 'http', listTraces: listTraces as HubClient['listTraces'], listAgents: agentsList([]) });
    renderList('bq-bot');

    await screen.findByText('Refund request');

    // Initial 30d window sends `since` (~30 days ago) and no `until`.
    expect(typeof calls[0].since).toBe('string');
    expect(calls[0].until).toBeUndefined();
    const initialAgeDays = (Date.now() - Date.parse(String(calls[0].since))) / 86_400_000;
    expect(initialAgeDays).toBeGreaterThan(29.5);
    expect(initialAgeDays).toBeLessThan(30.5);

    // Paging: clicking Load older runs sends page_token and appends page 2, clearing the truncation note.
    const loadMore = await screen.findByRole('button', { name: /Load older runs/i });
    fireEvent.click(loadMore);
    await screen.findByText('Older conversation');
    expect(calls.some((c) => c.page_token === 'cursor-2')).toBe(true);
    expect(screen.queryByRole('button', { name: /Load older runs/i })).toBeNull();
    expect(document.getElementById('adk-traces-notes')).toBeNull();

    // Switching window to 7d re-queries with a ~7d `since`.
    fireEvent.click(document.getElementById('adk-traces-range')!);
    fireEvent.click(await screen.findByRole('option', { name: ACC_TRACES_SWIM_WIN_7D }));
    await waitFor(() => {
      const latest = calls.at(-1);
      const ageDays = (Date.now() - Date.parse(String(latest?.since))) / 86_400_000;
      expect(ageDays).toBeGreaterThan(6.5);
      expect(ageDays).toBeLessThan(7.5);
    });

    // BigQuery search sends `search` and keeps rows matched by server-side fields (e.g. user_id).
    const searchBtn = document.getElementById('adk-traces-table-search-toggle') ?? screen.queryByRole('button', { name: ACC_TRACES_SWIM_SEARCH_CONV });
    if (searchBtn) fireEvent.click(searchBtn);
    const searchInput = await screen.findByPlaceholderText(ACC_TRACES_SWIM_SEARCH_CONV);
    fireEvent.change(searchInput, { target: { value: 'alice' } });
    await screen.findByText('Billing question');
    expect(calls.some((c) => c.search === 'alice')).toBe(true);

    // Zero-hit server search keeps the table & search input mounted so the user can clear it.
    fireEvent.change(searchInput, { target: { value: 'no-such-user' } });
    await screen.findByText(ACC_WORKBENCH_NONE_TITLE);
    expect(document.getElementById('adk-traces-empty')).toBeNull();
    expect(screen.getByPlaceholderText(ACC_TRACES_SWIM_SEARCH_CONV)).toBeTruthy();
  });

  it('sends both since and until when a custom brushed range (?from=&to=) is active', async () => {
    fleet.agents = [deployed('hr-bot')];
    const fromMs = Date.now() - 4 * 86_400_000;
    const toMs = Date.now() - 2 * 86_400_000;
    const listTraces = vi.fn(async (): Promise<TraceListDoc> => ({
      ...cloudTraceList(),
      traces: [{ id: 'ct-mid', start: new Date(fromMs + 3_600_000).toISOString(), status: 'ok', source: 'deployed', steps: 2, duration_ms: 80, title: 'Mid-window ask' }],
    }));
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('hr-bot', `?from=${fromMs}&to=${toMs}`);

    await screen.findByText('Mid-window ask');

    expect(listTraces).toHaveBeenCalledWith(
      'hr-bot',
      expect.objectContaining({
        env: 'dev',
        since: new Date(fromMs).toISOString(),
        until: new Date(toMs).toISOString(),
      }),
      undefined,
    );
  });

  it('does not resend search to Cloud Trace after an unfiltered list confirms Cloud Trace', async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async () => cloudTraceList());
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('hr-bot');

    await screen.findByText('/scheduler/routine-tick');
    expect(listTraces).toHaveBeenCalledTimes(1);

    const searchBtn = document.getElementById('adk-traces-table-search-toggle') ?? screen.queryByRole('button', { name: ACC_TRACES_SWIM_SEARCH_CONV });
    if (searchBtn) fireEvent.click(searchBtn);
    const searchInput = await screen.findByPlaceholderText(ACC_TRACES_SWIM_SEARCH_CONV);
    fireEvent.change(searchInput, { target: { value: 'chat' } });

    await waitFor(() => expect(screen.queryByText('/scheduler/routine-tick')).toBeNull());
    expect(screen.getByText('/ws/chat')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 350));
    expect(listTraces).toHaveBeenCalledTimes(1);
  });

  it('sends a 30d since for ExtensionTracesList and reads nothing new when a narrower range is picked', async () => {
    const row: Partial<AgentRow> = {
      agent: 'elia',
      env: 'dev',
      target: 'substrate',
      extension: 'substrate',
      extension_label: 'Substrate',
      where: 'proj/zone-a/cluster/ns',
      fleet: 'proj/zone-a/cluster/ns',
      stage: 'Dev',
      state: 'asleep',
      you_can: ['view'],
    };
    const calls: Record<string, unknown>[] = [];
    const listTraces = vi.fn(async (_agent: string, q?: Record<string, unknown>): Promise<TraceListDoc> => {
      calls.push(q ?? {});
      return {
        schema: 'trace-list/v1',
        agent: 'elia',
        source: 'substrate',
        content_captured: true,
        bigquery_provisioned: false,
        traces: [{ id: 'ses_1', start: recent(20), status: 'unknown', source: 'deployed', steps: 2 }],
        notes: [],
      };
    });
    testHubClient = createFakeHubClient({ transport: 'http', listTraces: listTraces as HubClient['listTraces'], listAgents: agentsList([row]) });
    renderList('elia');

    await screen.findByText('ses_1');
    expect(typeof calls[0].since).toBe('string');
    const initialAgeDays = (Date.now() - Date.parse(String(calls[0].since))) / 86_400_000;
    expect(initialAgeDays).toBeGreaterThan(29.5);
    expect(initialAgeDays).toBeLessThan(30.5);

    fireEvent.click(document.getElementById('adk-traces-range')!);
    fireEvent.click(await screen.findByRole('option', { name: TRACES_LIST_RANGE_7D }));
    expect(screen.getByText('ses_1')).toBeTruthy();
    expect(calls).toHaveLength(1);
  });

  it('reads a revisited list from the cache: the key names the window, not the mount time', async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async () => cloudTraceList());
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = () => (
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={client}>
          <MemoryRouter initialEntries={[`/agents/hr-bot${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
            <TracesView />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>
    );

    const first = render(view());
    await screen.findByText('/scheduler/routine-tick');
    first.unmount();
    await new Promise((r) => setTimeout(r, 5));
    render(view());

    expect(screen.getByText('/scheduler/routine-tick')).toBeTruthy();
    expect(listTraces).toHaveBeenCalledTimes(1);
  });

  it('stops sending search once a searched read names Cloud Trace (an Ask or ?q= deep link)', async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async () => cloudTraceList());
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('hr-bot', '?q=chat');

    await screen.findByText('/ws/chat');
    expect(listTraces).toHaveBeenNthCalledWith(1, 'hr-bot', expect.objectContaining({ search: 'chat' }), undefined);
    await waitFor(() => expect(listTraces).toHaveBeenCalledTimes(2));
    expect(listTraces).toHaveBeenNthCalledWith(2, 'hr-bot', expect.not.objectContaining({ search: expect.anything() }), undefined);

    fireEvent.change(screen.getByPlaceholderText(ACC_TRACES_SWIM_SEARCH_CONV), { target: { value: 'ws/chat' } });
    await new Promise((r) => setTimeout(r, 350));
    expect(listTraces).toHaveBeenCalledTimes(2);
    expect(screen.getByText('/ws/chat')).toBeTruthy();
  });

  it('renders both the empty state and the scan-cap fallback note when BigQuery 30d returns no traces', async () => {
    fleet.agents = [deployed('bq-bot')];
    const fallbackNote = 'Showing the last 7 days because the 30-day BigQuery query exceeded the scan cap.';
    const listTraces = vi.fn(
      async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'bq-bot',
        env: 'dev',
        source: 'bigquery',
        content_captured: true,
        bigquery_provisioned: true,
        traces: [],
        notes: [fallbackNote],
      }),
    );
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('bq-bot');

    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    expect(document.getElementById('adk-traces-notes')?.textContent).toContain(fallbackNote);
    expect(document.getElementById('adk-traces-histogram')).toBeNull();
    expect(document.getElementById('adk-traces-table')).toBeNull();
  });

  it('renders the empty state and the NO_CONTENT note for an empty Cloud Trace list without falling through to the histogram or table', async () => {
    fleet.agents = [deployed('hr-bot')];
    const listTraces = vi.fn(async (): Promise<TraceListDoc> => ({ ...cloudTraceList(), traces: [] }));
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('hr-bot');

    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    expect(document.getElementById('adk-traces-notes')?.textContent).toContain(
      'Cloud Trace spans do not capture prompt or response text by default.',
    );
    expect(document.getElementById('adk-traces-histogram')).toBeNull();
    expect(document.getElementById('adk-traces-table')).toBeNull();
  });

  it('renders the empty state without notes when an empty list carries no notes', async () => {
    fleet.agents = [deployed('bq-bot')];
    const listTraces = vi.fn(
      async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'bq-bot',
        env: 'dev',
        source: 'bigquery',
        content_captured: true,
        bigquery_provisioned: true,
        traces: [],
        notes: [],
      }),
    );
    testHubClient = createFakeHubClient({ transport: 'http', listTraces, listAgents: agentsList([]) });
    renderList('bq-bot');

    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    expect(document.getElementById('adk-traces-notes')).toBeNull();
  });

  it('does not leak stale notes into denied, refused, or no-env empty states', () => {
    const baseProps: ConversationTracesListProps = {
      app: 'bq-bot',
      env: { id: 'dev', tier: 'dev', gcpProjectId: 'p-947', region: 'us-central1', target: 'agent_runtime', revision: null, state: 'ready' },
      activeEnvId: 'dev',
      envOptions: [{ value: 'dev', label: 'Dev' }],
      onEnvChange: () => {},
      sourceInfo: { kind: 'bigquery', label: 'BigQuery', icon: 'database', project: 'p-947', agentSlug: 'bq-bot', table: 'p-947.t.events' },
      sqlQuery: 'SELECT 1',
      wireMeta: { source: 'bigquery', contentCaptured: true, bigQueryProvisioned: true, notes: ['Stale scan-cap fallback note'] },
      wireRefused: null,
      wireIsError: false,
      wireErrorMsg: '',
      firstLoad: false,
      noEnvInHub: false,
      onRetryWire: () => {},
      timeWindow: '30d',
      windowed: false,
      onWindowChange: () => {},
      onBrushWindow: () => {},
      onResetWindow: () => {},
      histogramBuckets: [],
      allRows: [],
      windowRows: [],
      filteredRows: [],
      facets: { anyTrouble: 0, noTrouble: 0, troubles: new Map(), agents: new Map(), tools: new Map() },
      picks: { troubles: new Set(), agents: new Set(), tools: new Set() },
      onPick: () => {},
      query: '',
      onQueryChange: () => {},
      nowMs: Date.now(),
      onClearFilters: () => {},
      onOpenRow: () => {},
      sqlOpen: false,
      onSqlOpenChange: () => {},
      bqDialogOpen: false,
      onBqDialogOpenChange: () => {},
      onBqProvisioned: () => {},
    };
    const renderDirect = (overrides: Partial<ConversationTracesListProps>) =>
      render(
        <ThemeProvider>
          <PlatformQueryProvider
            client={createFakeHubClient({ transport: 'http' })}
            queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
          >
            <MemoryRouter initialEntries={[`/agents/bq-bot${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
              <ConversationTracesList {...baseProps} {...overrides} />
            </MemoryRouter>
          </PlatformQueryProvider>
        </ThemeProvider>,
      );

    renderDirect({ env: { ...baseProps.env!, reconcile: 'denied' } });
    expect(document.getElementById('adk-traces-denied')).toBeTruthy();
    expect(document.getElementById('adk-traces-notes')).toBeNull();
    cleanup();

    renderDirect({ wireRefused: 'Only the owner can read these runs.' });
    expect(document.getElementById('adk-traces-refused')).toBeTruthy();
    expect(document.getElementById('adk-traces-notes')).toBeNull();
    cleanup();

    renderDirect({ env: undefined, activeEnvId: '', envOptions: [], noEnvInHub: true });
    expect(document.getElementById('adk-traces-no-env')).toBeTruthy();
    expect(document.getElementById('adk-traces-notes')).toBeNull();
  });

  it('reuses the initial since anchor across pagination pages even as the clock advances', async () => {
    fleet.agents = [deployed('bq-bot')];
    let fakeNow = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    const calls: Record<string, unknown>[] = [];
    const listTraces = vi.fn(async (_agent: string, q?: Record<string, unknown>): Promise<TraceListDoc> => {
      calls.push(q ?? {});
      if (q?.page_token === 'cursor-2') {
        return {
          schema: 'trace-list/v1',
          agent: 'bq-bot',
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [{ id: 'bq-2', start: recent(120), status: 'ok', source: 'deployed', steps: 2, duration_ms: 120, title: 'Older trace' }],
          notes: [],
        };
      }
      return {
        schema: 'trace-list/v1',
        agent: 'bq-bot',
        env: 'dev',
        source: 'bigquery',
        content_captured: true,
        bigquery_provisioned: true,
        traces: [{ id: 'bq-1', start: recent(5), status: 'ok', source: 'deployed', steps: 2, duration_ms: 120, title: 'Newer trace' }],
        next_page_token: 'cursor-2',
        notes: [],
      };
    });
    try {
      testHubClient = createFakeHubClient({ transport: 'http', listTraces: listTraces as HubClient['listTraces'], listAgents: agentsList([]) });
      renderList('bq-bot');
      await screen.findByText('Newer trace');
      expect(calls).toHaveLength(1);

      fakeNow += 45_000;
      fireEvent.click(await screen.findByRole('button', { name: /Load older runs/i }));
      await screen.findByText('Older trace');
      expect(calls).toHaveLength(2);
      expect(calls[1].page_token).toBe('cursor-2');
      expect(calls[1].since).toBe(calls[0].since);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe('Traces list under the fixture transport', { timeout: 20_000 }, () => {
  it('keeps the sample runs and never calls the hub routes', async () => {
    const listTraces = vi.fn();
    testHubClient = createFakeHubClient({ listTraces });
    renderList('order_workflow');

    await screen.findByRole('table');

    expect(document.getElementById('adk-traces-source')?.textContent).toContain('sample data');
    expect(listTraces).not.toHaveBeenCalled();
  });
});
