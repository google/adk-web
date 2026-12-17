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

// Component tests for Stage 1 (Histogram, Toolbar, Sortable Table) + Stage 2 (Chronological Waterfall & Transcript/Span Inspector):
//   - Verifies `seeded` defaults to false (zero seeded rows in default/hub builds).
//   - Stage 1: Volume & Trouble histogram + window brush/reset, Search conversations, Quick filter (`?failed=1`),
//     Views (`Slow > 10s`), Columns toggle, `<> SQL` modal, Telemetry source pill (`Local · adk web`, `Cloud Trace`
//     -> `BigQueryDialog`), sortable conversation table (blank `Trouble` when healthy), and row click -> Stage 2 keeping URL filters.
//   - Stage 2: `‹ Traces` back link, `‹ n of M ›` + `J`/`K` stepping, header `Copy JSON` / `Download` /
//     `View logs` -> `/deployments?view=logs`, resizable Left Waterfall (`conversation` -> `turn 1`,
//     `turn 2` -> ungrouped chronological `llm` & `tool` spans, chevron collapse, smart bar labels, zoom/reset, span search) +
//     Right Chronological Transcript & Span Inspector (`Transcript | Input | Output | Attributes`, `Input | Output |
//     Attributes | Schema` on `tool` spans, `← conversation` jump), Cloud Trace `HubClient.getTrace` Stage 2 load,
//     and `?atif=<runId>:<trajectoryId>` eval trajectory Stage 2 load.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { HubError, type AgentRow, type HubClient, type TraceListDoc, type TrajectoryDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { TracesView, localTierPollMs } from '../TracesView.tsx';
import { tracesSkeletonTable } from '../TracesTable.tsx';
import { CrumbBack } from '../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import {
  ACC_INSPECTOR_OPEN_PLAYGROUND,
  ACC_INSPECTOR_TRACES_EMPTY_TITLE,
  ACC_TRACES_MAKE_EVAL,
  ACC_TRACES_SWIM_SEARCH_CONV,
  ACC_TRACES_SWIM_SQL_TITLE,
  ACC_TRACES_CONVERSATIONS_TITLE,
  ACC_TRACES_FILTER_ANY_TROUBLE,
  ACC_AGENTS_COLS_EDIT,
  TRACES_LIST_ADD_BIGQUERY,
  ADK_NAV_TRACES,
  BUTTON_DONE,
  TRACES_LIST_BIGQUERY_TITLE,
  accTracesSwimReadout,
} from '../../../copy.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
// The cloud and BigQuery documents are ATIF as they arrive: nothing reads a session's spans for them.
const spanFetch = vi.hoisted(() => vi.fn());
vi.mock('../adkSessions.ts', async (importActual) => {
  const actual = await importActual<typeof import('../adkSessions.ts')>();
  return { ...actual, getSessionTrace: (...args: Parameters<typeof actual.getSessionTrace>) => (spanFetch(...args), actual.getSessionTrace(...args)) };
});

// Read from the active clock so AdkTracesView's rolling 30-day window stays populated under clock shifts.
const NOW = Math.floor(Date.now() / 1000);

const BILLING_SESSIONS = [
  { id: 's1', appName: 'billing_assistant', userId: 'user', state: {}, lastUpdateTime: NOW },
  { id: 's2', appName: 'billing_assistant', userId: 'user', state: {}, lastUpdateTime: NOW - 300 },
];

const S1_DETAIL = {
  ...BILLING_SESSIONS[0],
  events: [
    {
      id: 'u1',
      invocationId: 'e-963c10c3-9852-46be-b21a-870dd3ef21a3',
      author: 'user',
      timestamp: NOW - 9,
      content: { role: 'user', parts: [{ text: 'Show my charges from the last month' }] },
    },
    {
      id: 'm1',
      invocationId: 'e-963c10c3-9852-46be-b21a-870dd3ef21a3',
      author: 'billing_assistant',
      timestamp: NOW - 6,
      content: { role: 'model', parts: [{ text: 'You have two charges totaling $42.00.' }] },
      usageMetadata: { promptTokenCount: 620, candidatesTokenCount: 24, totalTokenCount: 644 },
    },
  ],
};

const S2_DETAIL = {
  ...BILLING_SESSIONS[1],
  events: [
    {
      id: 'u2',
      invocationId: 'e-older-inv',
      author: 'user',
      timestamp: NOW - 310,
      content: { role: 'user', parts: [{ text: 'Check invoice INV-2042' }] },
    },
    {
      id: 't2',
      invocationId: 'e-older-inv',
      author: 'billing_assistant',
      timestamp: NOW - 308,
      content: { role: 'model', parts: [{ functionCall: { id: 'c2', name: 'lookup_invoice', args: { id: 'INV-2042' } } }] },
      usageMetadata: { promptTokenCount: 510, candidatesTokenCount: 18, totalTokenCount: 528 },
    },
    {
      id: 'r2',
      invocationId: 'e-older-inv',
      author: 'billing_assistant',
      timestamp: NOW - 307,
      content: { role: 'user', parts: [{ functionResponse: { id: 'c2', name: 'lookup_invoice', response: { status: 'paid' } } }] },
    },
  ],
};

const CLOUD_TRAJECTORY: TrajectoryDoc = {
  schema_version: 'ATIF-v1.8',
  session_id: 'ct-101',
  agent: { name: 'support_bot', version: '', model_name: 'gemini-2.5-flash' },
  steps: [
    {
      step_id: 1,
      source: 'user',
      message: 'Where is my package?',
      timestamp: new Date((NOW - 120) * 1000).toISOString(),
      extra: { invocation_id: 'inv-ct-1' },
    },
    {
      step_id: 2,
      source: 'agent',
      message: '',
      timestamp: new Date((NOW - 118) * 1000).toISOString(),
      model_name: 'gemini-2.5-flash',
      tool_calls: [{ tool_call_id: 'tc-1', function_name: 'lookup_order', arguments: { order_id: 'ORD-8819' } }],
      observation: { results: [{ source_call_id: 'tc-1', content: '{"status":"in_transit"}' }] },
      extra: { invocation_id: 'inv-ct-1', author: 'support_bot' },
    },
    {
      step_id: 3,
      source: 'agent',
      message: 'Your parcel is currently in transit.',
      timestamp: new Date((NOW - 116) * 1000).toISOString(),
      model_name: 'gemini-2.5-flash',
      metrics: { prompt_tokens: 450, completion_tokens: 32 },
      extra: { invocation_id: 'inv-ct-1', author: 'support_bot' },
    },
  ],
};

const fleet = vi.hoisted(() => ({
  agents: [] as {
    app: string;
    deployments: {
      id: string;
      target: string;
      state: string;
      name: string;
      variant: string;
      updatedAt: number;
      env: string;
      project: string;
      region: string;
    }[];
    deployedRevision: string | null;
  }[],
}));

vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: fleet.agents, isLoading: false }) };
});

function stubLocalHub({
  sessions = BILLING_SESSIONS as unknown[],
  localApps = ['billing_assistant'],
  s2 = S2_DETAIL as unknown,
  agentRows = [
    ...localApps.map(
      (app): AgentRow => ({
        agent: app,
        target: 'local',
        where: `./agents/${app}`,
        stage: 'Build',
        state: 'linked',
        you_can: ['view'],
      }),
    ),
  ],
  unlistedAgentRows = [] as AgentRow[],
  transport = 'fixture' as 'fixture' | 'http',
  listTraces,
  getTrace,
  spans = [],
}: {
  sessions?: unknown[];
  localApps?: string[];
  s2?: unknown;
  agentRows?: AgentRow[];
  unlistedAgentRows?: AgentRow[];
  transport?: 'fixture' | 'http';
  listTraces?: HubClient['listTraces'];
  getTrace?: HubClient['getTrace'];
  /** What the local runtime returns for `/debug/trace/session/<id>` (the spans `adk web` keeps). */
  spans?: unknown[];
} = {}) {
  const base = createFakeHubClient();
  testHubClient = createFakeHubClient({
      transport,
      listAgents: async (opts) => ({
        schema: 'agents-list/v1',
        rows: opts && 'unlisted' in opts && opts.unlisted ? unlistedAgentRows : agentRows,
      }),
      ...(listTraces ? { listTraces } : {}),
      ...(getTrace ? { getTrace } : {}),
      runtime: (target) => ({
        ...base.runtime(target),
        request: (async (url: string) => {
          if (url.includes('/debug/trace/session/')) return spans;
          if (url.includes('/apps/billing_assistant/users/user/sessions/s1')) return S1_DETAIL;
          if (url.includes('/apps/billing_assistant/users/user/sessions/s2')) return s2;
          if (url.includes('/apps/billing_assistant/users/user/sessions')) return sessions;
          if (url.includes('/sessions')) return [];
          return base.runtime(target).request(url);
        }) as ReturnType<HubClient['runtime']>['request'],
      }),
    });
}

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

const renderView = (entry: string, ui: React.ReactNode = <TracesView seeded />) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path={ROUTES.DEV_TOOLS_ADK_TRACES} element={ui} />
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_TRACES}`} element={ui} />
            <Route path="*" element={null} />
          </Routes>
          <Where />
          <CrumbBack />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fleet.agents = [];
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  fleet.agents = [];
});

const byId = (id: string) => document.getElementById(id);
const waitForId = (id: string) =>
  waitFor(() => {
    const el = byId(id);
    if (!el) throw new Error(`waiting for #${id}`);
    return el;
  });
const where = () => screen.getByTestId('where').textContent ?? '';
const headCols = () => [...byId('adk-traces-table')!.querySelectorAll('thead th')].map((th) => th.getAttribute('data-col'));
/** The page's More menu, open: its rows' names. */
const openMore = async () => {
  fireEvent.click(byId('adk-traces-more')!);
  return within(await screen.findByRole('menu')).getAllByRole('menuitem').map((r) => r.textContent ?? '');
};

describe('AdkTracesView — Stage 1 (Traces List)', { timeout: 20_000 }, () => {
  it('defaults seeded to false so unseeded / hub builds never emit fake conversations', async () => {
    stubLocalHub({ sessions: [], localApps: [] });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    expect(await screen.findByText(ACC_INSPECTOR_TRACES_EMPTY_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ACC_INSPECTOR_OPEN_PLAYGROUND }));
    expect(where()).toMatch(/^\/agents\/billing_assistant\/playground$/);
  });

  it('hides Open Playground on empty Traces when Playground does not apply (view-only registered-no-record cloud agent)', async () => {
    fleet.agents = [
      {
        app: 'regional-support-cloud',
        deployments: [
          {
            id: 'dev',
            target: 'cloud_run',
            state: 'ready',
            name: 'regional-support-cloud',
            variant: 'main',
            updatedAt: 0,
            env: 'dev',
            project: 'acme',
            region: 'europe-west1',
          },
        ],
        deployedRevision: null,
      },
    ];
    stubLocalHub({
      transport: 'http',
      sessions: [],
      localApps: [],
      agentRows: [
        {
          agent: 'regional-support-cloud',
          env: 'dev',
          target: 'cloud_run',
          where: 'acme / europe-west1',
          stage: 'Dev',
          state: 'registered, no record',
          state_kind: 'unknown',
          you_can: ['view'],
        },
      ],
      listTraces: async () => ({
        schema: 'trace-list/v1',
        agent: 'regional-support-cloud',
        source: 'cloud_trace',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [],
        notes: [],
        telemetry: { state: 'enabled' },
      }),
    });
    renderView(`/agents/regional-support-cloud${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    expect(screen.queryByRole('button', { name: ACC_INSPECTOR_OPEN_PLAYGROUND })).toBeNull();
  });

  it('hides Open Playground on empty Traces for discovered (?unlisted=1) view-only agents', async () => {
    fleet.agents = [
      {
        app: 'ghost-cloud-agent',
        deployments: [
          {
            id: 'dev',
            target: 'cloud_run',
            state: 'ready',
            name: 'ghost-cloud-agent',
            variant: 'main',
            updatedAt: 0,
            env: 'dev',
            project: 'acme',
            region: 'us-central1',
          },
        ],
        deployedRevision: null,
      },
    ];
    stubLocalHub({
      transport: 'http',
      sessions: [],
      localApps: [],
      agentRows: [],
      unlistedAgentRows: [
        {
          agent: 'ghost-cloud-agent',
          env: 'dev',
          target: 'cloud_run',
          where: 'acme / us-central1',
          stage: 'Dev',
          state: 'unlisted',
          state_kind: 'unlisted',
          you_can: ['view'],
        },
      ],
      listTraces: async () => ({
        schema: 'trace-list/v1',
        agent: 'ghost-cloud-agent',
        source: 'cloud_trace',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [],
        notes: [],
        telemetry: { state: 'enabled' },
      }),
    });
    renderView(`/agents/ghost-cloud-agent${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    await waitFor(() => expect(screen.queryByRole('button', { name: ACC_INSPECTOR_OPEN_PLAYGROUND })).toBeNull());
  });

  it('renders the histogram, then the conversations table in the Home agents table treatment ([table treatment]): a table header with its total, filters in the Trouble and Agent heads, no toolbar or count line, blank Trouble when healthy', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    expect(screen.getByRole('heading', { level: 1, name: ADK_NAV_TRACES })).toBeTruthy();

    const table = await waitForId('adk-traces-table');
    expect(byId('adk-traces-kpis')).toBeNull();
    expect(screen.queryByRole('button', { name: /Make eval/i })).toBeNull();
    const histogram = byId('adk-traces-histogram')!;
    expect(histogram).toBeTruthy();
    expect(histogram.querySelectorAll('[data-bucket]').length).toBe(30);
    expect(histogram.querySelectorAll('[data-trouble-cap]').length).toBeGreaterThan(0);

    const cols = [...table.querySelectorAll('thead th')].map((th) => th.getAttribute('data-col'));
    expect(cols).toEqual(['when', 'asked', 'trouble', 'agent', 'turns', 'duration', 'tokens']);
    const filtered = [...table.querySelectorAll('thead th')]
      .filter((th) => th.querySelector('button[aria-label^="Filter by"]'))
      .map((th) => th.getAttribute('data-col'));
    expect(filtered).toEqual(['trouble', 'agent']);

    // The table header: "Conversations", the window's total, then search and edit columns; nothing between it and the card.
    const section = byId('adk-traces-conversations')!;
    expect(within(section).getByRole('heading', { name: ACC_TRACES_CONVERSATIONS_TITLE })).toBeTruthy();
    const rows = [...table.querySelectorAll<HTMLElement>('tbody tr')];
    expect(rows.length).toBeGreaterThan(30);
    expect(byId('adk-traces-conversations-count')?.textContent).toContain(String(rows.length));
    expect(byId('adk-traces-table-search-toggle')).toBeTruthy();
    expect(byId('adk-traces-table-edit')).toBeTruthy();
    expect(byId('adk-traces-toolbar')).toBeNull();
    expect(byId('adk-traces-table-count')).toBeNull();
    expect(byId('adk-traces-conversations-card')!.previousElementSibling?.hasAttribute('data-table-section-title-row')).toBe(true);
    const troubleIdx = cols.indexOf('trouble');
    const tokensIdx = cols.indexOf('tokens');

    // Healthy first row (`s1`) leaves Trouble blank.
    expect(rows[0].children[troubleIdx].textContent?.trim()).toBe('');
    expect(rows[0].children[tokensIdx].textContent).toContain('620 → 24');

    const brokenRow = rows.find((r) => Boolean(r.children[troubleIdx].textContent?.trim()));
    expect(brokenRow).toBeTruthy();
    expect(brokenRow!.children[troubleIdx].textContent).toMatch(/MAX_TOKENS|TIMEOUT|500 INTERNAL|TOOL_ERROR/);
  });

  it('keeps the histogram card as it was while a bar is hovered or focused, and floats the readout ([chart hover stable])', async () => {
    /** The bucket a bar stands for, read back from its accessible name ("Nov 1: 3 conversations, 1 with trouble"). */
    const readoutArgs = (el: HTMLElement): [string, number, number] => {
      const m = /^(.*): (\d+) conversations?(?:, (\d+) with trouble)?$/.exec(el.getAttribute('aria-label') ?? '')!;
      return [m[1], Number(m[2]), Number(m[3] ?? 0)];
    };
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    const histogram = await waitForId('adk-traces-histogram');
    const frame = () => [...histogram.children].map((c) => `${c.tagName}.${c.className}`).join(' | ');
    const rest = frame();
    const track = histogram.querySelector<HTMLElement>('[data-histogram-track]')!;
    const bar = histogram.querySelector<HTMLElement>('[data-bucket="12"]')!;

    fireEvent.pointerEnter(bar);
    expect(frame()).toBe(rest);
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe(accTracesSwimReadout(...readoutArgs(bar)));
    expect(histogram.contains(tip)).toBe(false);

    fireEvent.pointerLeave(track);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.focus(bar);
    expect(frame()).toBe(rest);
    expect((await screen.findByRole('tooltip')).textContent).toBe(accTracesSwimReadout(...readoutArgs(bar)));
    fireEvent.blur(bar);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(frame()).toBe(rest);
  });

  it('brushes the histogram to narrow from=/to= and resets the window', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    const histogram = await waitForId('adk-traces-histogram');

    const track = histogram.querySelector<HTMLElement>('[data-histogram-track]')!;
    const bar10 = histogram.querySelector<HTMLElement>('[data-bucket="10"]')!;
    const bar15 = histogram.querySelector<HTMLElement>('[data-bucket="15"]')!;
    fireEvent.pointerDown(bar10);
    fireEvent.pointerEnter(bar15);
    fireEvent.pointerUp(track);

    await waitFor(() => expect(where()).toMatch(/from=\d+&to=\d+/));
    const resetBtn = await waitForId('adk-traces-histogram-reset');
    fireEvent.click(resetBtn);
    await waitFor(() => expect(where()).not.toMatch(/from=|to=/));
  });

  it('filters from the column heads (?failed=1 is Any trouble), searches from the table header, edits columns, and keeps the range, SQL and BigQuery in the page header', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?failed=1`);
    const table = await waitForId('adk-traces-table');

    const troubleIdx = headCols().indexOf('trouble');
    const troubleRows = [...table.querySelectorAll<HTMLElement>('tbody tr')];
    expect(troubleRows.length).toBeGreaterThan(0);
    expect(troubleRows.every((r) => Boolean(r.children[troubleIdx].textContent?.trim()))).toBe(true);
    // The Trouble head holds the pick: its funnel counts it, and its menu has Any trouble checked.
    const funnel = table.querySelector<HTMLElement>('thead th[data-col="trouble"] button[aria-label^="Filter by"]')!;
    expect(funnel.querySelector('[data-filter-count]')?.textContent).toBe('1');
    fireEvent.click(funnel);
    const menu = await screen.findByRole('menu');
    const any = within(menu).getByRole('menuitemcheckbox', { name: new RegExp(ACC_TRACES_FILTER_ANY_TROUBLE) });
    expect(any.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(any);
    await waitFor(() => expect(where()).not.toContain('failed=1'));
    fireEvent.keyDown(menu, { key: 'Escape' });

    // Search is the table header's icon; it grows to a field.
    fireEvent.click(byId('adk-traces-table-search-toggle')!);
    const search = await screen.findByRole('searchbox', { name: ACC_TRACES_SWIM_SEARCH_CONV });
    fireEvent.change(search, { target: { value: 'lookup_invoice' } });
    await waitFor(() => expect(where()).toContain('q=lookup_invoice'));

    // Edit columns: the pick-and-order dialog drops Agent.
    fireEvent.click(screen.getByRole('button', { name: ACC_AGENTS_COLS_EDIT }));
    const dialog = await waitForId('adk-traces-table-dialog');
    fireEvent.click(byId('adk-traces-table-dialog-agent')!);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(headCols()).not.toContain('agent'));

    // The range is the page header's quiet menu.
    fireEvent.click(byId('adk-traces-range')!);
    fireEvent.click(await screen.findByText('Last 7 days'));
    await waitFor(() => expect(where()).toContain('window=7d'));

    // The SQL action lives in More, with no About row.
    const more = await openMore();
    expect(more.some((label) => /About/.test(label))).toBe(false);
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(ACC_TRACES_SWIM_SQL_TITLE) }));
    const sqlDialog = await screen.findByRole('dialog', { name: ACC_TRACES_SWIM_SQL_TITLE });
    expect(sqlDialog.textContent).toContain('SELECT');
    expect(sqlDialog.textContent).toContain('billing_assistant_telemetry');
    fireEvent.click(within(sqlDialog).getByRole('button', { name: BUTTON_DONE }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: ACC_TRACES_SWIM_SQL_TITLE })).toBeNull());

    cleanup();
    fleet.agents = [
      {
        app: 'support_bot',
        deployments: [
          {
            id: 'support_bot-dev',
            target: 'cloud_run',
            state: 'ready',
            name: 'support_bot',
            variant: 'main',
            updatedAt: NOW,
            env: 'dev',
            project: 'proj-demo',
            region: 'us-central1',
          },
        ],
        deployedRevision: 'rev1',
      },
    ];
    stubLocalHub({
      localApps: [],
      agentRows: [],
      transport: 'http',
      listTraces: async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'support_bot',
        env: 'dev',
        source: 'cloud_trace',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [{ id: 'ct-101', start: new Date((NOW - 120) * 1000).toISOString(), status: 'ok', source: 'deployed', steps: 3, duration_ms: 420, title: 'Where is my package?' }],
        notes: [],
      }),
    });
    renderView(`/agents/support_bot${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table');
    const beforeMore = await openMore();
    expect(beforeMore.some((label) => /About/.test(label))).toBe(false);
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(TRACES_LIST_ADD_BIGQUERY) }));
    const bqDialog = await screen.findByRole('dialog');
    expect(bqDialog.textContent).toContain(TRACES_LIST_BIGQUERY_TITLE.split('{env}').join('dev'));
    expect(bqDialog.textContent).toContain('agents-cli hub add --catalog-project proj-demo --telemetry-dataset <dataset> <resource>');
    fireEvent.click(byId('adk-traces-bigquery-dialog-done')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const afterMore = await openMore();
    expect(afterMore.some((label) => label.includes(TRACES_LIST_ADD_BIGQUERY))).toBe(false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });

  it('keeps the head and its filters when nothing matches, with Clear filters under it', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?q=zz-nothing-zz`);
    const table = await waitForId('adk-traces-table');
    await waitForId('adk-traces-conversations-no-match');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(table.querySelectorAll('thead th').length).toBeGreaterThan(0);
    fireEvent.click(byId('adk-traces-conversations-clear')!);
    await waitFor(() => expect(where()).not.toContain('q='));
    await waitFor(() => expect(table.querySelectorAll('tbody tr').length).toBeGreaterThan(0));
  });
});

describe('AdkTracesView — Stage 2 (the one trajectory view)', { timeout: 20_000 }, () => {
  const treeRows = () => [...document.querySelectorAll<HTMLElement>('[role="treegrid"] [role="row"][data-row]')];
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  });
  const waitForTree = () => waitFor(() => { if (!document.querySelector('[role="treegrid"]')) throw new Error('waiting for the trajectory view'); });

  it('opens a conversation as turns, agents and steps from its ATIF, with a clean header, actions and the eval case dialog', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?q=euros`);
    const table = await waitForId('adk-traces-table');
    const fxRow = await waitFor(() => {
      const row = [...table.querySelectorAll<HTMLElement>('tbody tr')].find((r) => r.textContent?.includes('Why is my invoice in euros when I paid in sterling?'));
      if (!row) throw new Error('waiting for seeded FX trace row');
      return row;
    });
    fireEvent.click(fxRow);
    await waitForTree();
    expect(where()).toContain('q=euros');
    expect(where()).toContain('session=');
    // The title is what was asked, with no pills and no line under it: the run's
    // details live in Run overview -> Run details. Download is the header's icon, View logs waits in More (no About).
    expect(document.querySelector('h1')?.textContent).toContain('Why is my invoice in euros when I paid in sterling?');
    expect(byId('adk-traces-view-kpis')!.textContent).toMatch(/Steps/);
    expect(byId('adk-traces-view-facts')).toBeNull();
    expect(document.querySelector('[id^="adk-traces-tag"]')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Run overview' })).getByText('Status')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' }).getAttribute('aria-haspopup')).toBe('menu');
    const detailMore = await openMore();
    expect(detailMore.some((label) => /About/.test(label))).toBe(false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(byId('adk-traces-view-detail-rd')!);
    expect(byId('adk-traces-view-detail-rd')!.parentElement!.textContent).toMatch(/Format.*ATIF/);

    // `Make an eval case` hands the trace over as a one-case dataset file (ACC never writes datasets).
    fireEvent.click(screen.getByRole('button', { name: ACC_TRACES_MAKE_EVAL }));
    const evalDialog = await waitForId('adk-traces-eval-case');
    expect(evalDialog.textContent).toContain('tests/eval/datasets/why-is-my-invoice-in-euros-when-i-paid-in-sterli.json');
    expect(evalDialog.textContent).toContain('"eval_cases"');
    fireEvent.click(byId('adk-traces-eval-case-close')!);
    await waitFor(() => expect(byId('adk-traces-eval-case')).toBeNull());

    // Two turns, steps from session events only: the order is kept and nothing is invented.
    const kinds = treeRows().map((r) => r.dataset.kind);
    expect(kinds.filter((k) => k === 'turn')).toHaveLength(2);
    const tools = treeRows().filter((r) => r.dataset.kind === 'tool').map((r) => ['check_refund_policy', 'lookup_order', 'open_claim'].find((n) => r.textContent?.includes(n)));
    expect(tools).toEqual(['check_refund_policy', 'lookup_order', 'check_refund_policy', 'open_claim', 'lookup_order']);

    // A tool call: arguments and result in the Tool tab, the step in the URL.
    fireEvent.click(treeRows().find((r) => r.dataset.kind === 'tool' && r.textContent?.includes('open_claim'))!);
    const detail = screen.getByRole('region', { name: 'Step details' });
    expect(within(detail).getByRole('tab', { name: 'Tool' }).getAttribute('aria-selected')).toBe('true');
    expect(detail.textContent).toContain('duplicate_fx_charge');
    await waitFor(() => expect(where()).toContain('node='));

    // A model call from events alone: the request it saw was not recorded, and the tab says so.
    fireEvent.click(treeRows().find((r) => r.dataset.kind === 'model')!);
    fireEvent.click(screen.getByRole('button', { name: 'System instruction' }));
    expect(within(screen.getByRole('region', { name: 'Step details' })).getByText('Not recorded')).toBeTruthy();

    // Search narrows the rows to matches and their parents: its icon opens the field.
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'open_claim' } });
    const kept = treeRows().filter((r) => r.dataset.kind === 'tool');
    expect(kept.map((r) => r.textContent)).toEqual([expect.stringContaining('open_claim')]);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: '' } });

    // The top bar's Back returns to Stage 1 keeping `q=euros`
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitForId('adk-traces-table');
    expect(where()).toContain('q=euros');
    expect(where()).not.toContain('session=');
  });

  it('has no previous or next trace arrows, steps through traces with J/K, links View logs (/deployments?view=logs), and loads Cloud Trace via HubClient.getTrace', async () => {
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`);
    await waitForTree();
    // The header has no previous and next trace arrows; Back returns to the list.
    expect(screen.queryByRole('button', { name: 'Previous trace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next trace' })).toBeNull();
    expect(byId('adk-traces-prev')).toBeNull();
    expect(byId('adk-traces-next')).toBeNull();
    expect(byId('adk-traces-position')).toBeNull();

    // J and K still walk the list's order, from the keyboard.
    fireEvent.keyDown(document.body, { key: 'j' });
    await waitFor(() => expect(where()).toContain('session=s2'));

    fireEvent.keyDown(document.body, { key: 'k' });
    await waitFor(() => expect(where()).toContain('session=s1'));

    fireEvent.keyDown(document.body, { key: 'j' });
    await waitFor(() => expect(where()).toContain('session=s2'));

    // Reopening a conversation lives in the Playground's Sessions, not on a trace.
    expect(screen.queryByRole('button', { name: 'Open in Playground' })).toBeNull();

    // Cloud Trace hub list -> click row -> `HubClient.getTrace` -> the view + View logs -> `/deployments?view=logs`
    cleanup();
    fleet.agents = [
      {
        app: 'support_bot',
        deployments: [{ id: 'support_bot-prod', target: 'cloud_run', state: 'ready', name: 'support_bot', variant: 'main', updatedAt: NOW, env: 'prod', project: 'proj-demo', region: 'us-central1' }],
        deployedRevision: 'rev1',
      },
    ];
    const getTrace = vi.fn(async () => CLOUD_TRAJECTORY);
    stubLocalHub({
      localApps: [],
      agentRows: [],
      transport: 'http',
      listTraces: async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'support_bot',
        env: 'prod',
        source: 'cloud_trace',
        content_captured: true,
        bigquery_provisioned: false,
        traces: [{ id: 'ct-101', start: new Date((NOW - 120) * 1000).toISOString(), status: 'ok', source: 'deployed', steps: 3, duration_ms: 4200, title: 'Where is my package?' }],
        notes: [],
      }),
      getTrace,
    });
    spanFetch.mockClear();
    renderView(`/agents/support_bot${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    fireEvent.click(await waitForId('adk-traces-table-row-ct-101'));

    await waitForTree();
    expect(getTrace).toHaveBeenCalledWith('support_bot', 'ct-101', { env: 'prod', atif: '2' }, undefined);
    expect(treeRows().map((r) => r.textContent).join(' ')).toContain('Where is my package?');
    expect(treeRows().some((r) => r.textContent?.includes('lookup_order'))).toBe(true);
    // ATIF only: the document is the whole input, no span or session read for it.
    expect(spanFetch).not.toHaveBeenCalled();

    fireEvent.click(byId('adk-traces-more')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'View logs' }));
    expect(where()).toMatch(/^\/agents\/[^/]+\/deployments\?/);
    expect(where()).toContain('deployment=support_bot-prod');
    expect(where()).toContain('view=logs');
    expect(where()).toContain('trace=ct-101');
    // The logs window is the run's own: 30s before it started to 30s after it ended.
    const startMs = (NOW - 120) * 1000;
    expect(where()).toContain(`from=${startMs - 30_000}`);
    expect(where()).toContain(`to=${startMs + 4200 + 30_000}`);

    // Explicit `&run=e-older-inv` deep link opens Stage 2 with that invocation's turn selected.
    cleanup();
    stubLocalHub();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s2&run=e-older-inv`);
    await waitForTree();
    expect(treeRows().find((r) => r.dataset.kind === 'turn' && r.getAttribute('aria-selected') === 'true')).toBeTruthy();
    expect(treeRows().map((r) => r.textContent).join(' ')).toContain('lookup_invoice');
  });

  it('reads a local session from its spans: their times and model, and every ask of a multi-run session', async () => {
    const span = (trace: string, startSec: number, ask: string, answer: string) => ({
      name: 'call_llm', span_id: `sp-${trace}`, trace_id: trace, parent_span_id: null, start_time: startSec * 1e9, end_time: (startSec + 1.5) * 1e9,
      attributes: {
        'gen_ai.request.model': 'gemini-span-model',
        'gcp.vertex.agent.llm_request': JSON.stringify({ model: 'gemini-span-model', contents: [{ role: 'user', parts: [{ text: ask }] }] }),
        'gcp.vertex.agent.llm_response': JSON.stringify({ content: { role: 'model', parts: [{ text: answer }] } }),
      },
    });
    const text = () => treeRows().map((r) => r.textContent).join(' | ');
    stubLocalHub({ transport: 'http', spans: [span('ta', NOW - 9, 'Show my charges from the last month', 'Two charges.')] });
    const first = renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, <TracesView />);
    await waitForTree();
    // One ask: the span's model name and its measured 1.50s.
    await waitFor(() => expect(text()).toContain('gemini-span-model'));
    expect(text()).toContain('1.50s');
    first.unmount();

    stubLocalHub({ transport: 'http', spans: [span('ta', NOW - 90, 'Where is order ORD-1001?', 'It ships Nov 14.'), span('tb', NOW - 9, 'Cancel order ORD-1002', 'It already shipped.')] });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, <TracesView />);
    await waitForTree();
    // Two asks: both are user rows, each call keeps its span time.
    await waitFor(() => expect(text()).toContain('Cancel order ORD-1002'));
    expect(text()).toContain('Where is order ORD-1001?');
    expect(treeRows().filter((r) => r.dataset.kind === 'user')).toHaveLength(2);
    expect((text().match(/1\.50s/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('says a trace could not be loaded, with Retry, when the read fails (not that it expired)', async () => {
    fleet.agents = [
      { app: 'support_bot', deployments: [{ id: 'support_bot-prod', target: 'cloud_run', state: 'ready', name: 'support_bot', variant: 'main', updatedAt: NOW, env: 'prod', project: 'proj-demo', region: 'us-central1' }], deployedRevision: 'rev1' },
    ];
    const getTrace = vi.fn(async () => {
      throw new Error('503');
    });
    stubLocalHub({ localApps: [], agentRows: [], transport: 'http', getTrace });
    renderView(`/agents/support_bot${ROUTES.DEV_TOOLS_ADK_TRACES}?trace=ct-101&env=prod`, <TracesView />);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this trace");
    expect(screen.queryByText("This trace isn't available")).toBeNull();
    const calls = getTrace.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(getTrace.mock.calls.length).toBeGreaterThan(calls));
  });

  it('shows loading and never the empty or expired state while a trace detail read is pending', async () => {
    fleet.agents = [
      { app: 'support_bot', deployments: [{ id: 'support_bot-prod', target: 'cloud_run', state: 'ready', name: 'support_bot', variant: 'main', updatedAt: NOW, env: 'prod', project: 'proj-demo', region: 'us-central1' }], deployedRevision: 'rev1' },
    ];
    const getTrace = vi.fn(() => new Promise<TrajectoryDoc>(() => {}));
    stubLocalHub({ localApps: [], agentRows: [], transport: 'http', getTrace });
    renderView(`/agents/support_bot${ROUTES.DEV_TOOLS_ADK_TRACES}?trace=ct-pending&env=prod`, <TracesView />);
    await waitForId('adk-traces-loading');
    expect(document.querySelector('[data-async-surface="adk-traces"][data-async-state="loading"]')).toBeTruthy();
    expect(byId('adk-traces-not-found')).toBeNull();
    expect(byId('adk-traces-refused')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('consumes ?ask=outcome:error,time:today while keeping Stage 1 histogram, the Trouble head holding Any trouble', async () => {
    const now = Date.now();
    fleet.agents = [
      {
        app: 'support_bot',
        deployments: [
          {
            id: 'support_bot-prod',
            target: 'cloud_run',
            state: 'ready',
            name: 'support_bot',
            variant: 'main',
            updatedAt: Math.floor(now / 1000),
            env: 'prod',
            project: 'proj-demo',
            region: 'us-central1',
          },
        ],
        deployedRevision: 'rev1',
      },
    ];
    stubLocalHub({
      localApps: [],
      agentRows: [],
      transport: 'http',
      listTraces: async (): Promise<TraceListDoc> => ({
        schema: 'trace-list/v1',
        agent: 'support_bot',
        env: 'prod',
        source: 'cloud_trace',
        content_captured: true,
        bigquery_provisioned: false,
        traces: [
          {
            id: 'ct-err-today',
            start: new Date(now - 60_000).toISOString(),
            status: 'error',
            source: 'deployed',
            steps: 2,
            duration_ms: 900,
            title: 'Refund failed today',
          },
          {
            id: 'ct-ok-today',
            start: new Date(now - 120_000).toISOString(),
            status: 'ok',
            source: 'deployed',
            steps: 1,
            duration_ms: 200,
            title: 'Order shipped today',
          },
          {
            id: 'ct-err-old',
            start: new Date(now - 5 * 86_400_000).toISOString(),
            status: 'error',
            source: 'deployed',
            steps: 2,
            duration_ms: 700,
            title: 'Older failure',
          },
        ],
        notes: [],
      }),
    });

    renderView(`/agents/support_bot${ROUTES.DEV_TOOLS_ADK_TRACES}?ask=outcome:error,time:today`, <TracesView />);
    await waitForId('adk-traces-histogram');
    await waitForId('adk-traces-table-row-ct-err-today');
    expect(byId('adk-traces-table-row-ct-ok-today')).toBeNull();
    expect(byId('adk-traces-table-row-ct-err-old')).toBeNull();
    const funnel = byId('adk-traces-table')!.querySelector('thead th[data-col="trouble"] button[aria-label^="Filter by"]');
    expect(funnel?.getAttribute('aria-label')).toContain(ACC_TRACES_FILTER_ANY_TROUBLE);
  });
});

describe('AdkTracesView: a local agent reads the hub\'s env=local tier (#752)', { timeout: 20_000 }, () => {
  const treeRows = () => [...document.querySelectorAll<HTMLElement>('[role="treegrid"] [role="row"][data-row]')];
  const waitForTree = () => waitFor(() => { if (!document.querySelector('[role="treegrid"]')) throw new Error('waiting for the trajectory view'); });
  const localDoc = (ids: string[]): TraceListDoc => ({
    schema: 'trace-list/v1',
    agent: 'billing_assistant',
    env: 'local',
    source: 'local',
    content_captured: true,
    bigquery_provisioned: false,
    traces: ids.map((id, i) => ({ id, start: new Date((NOW - 60 - i * 30) * 1000).toISOString(), status: 'ok', source: 'local', steps: 3, duration_ms: 2000, title: `Disk ask ${id}` })),
    notes: [],
  });
  const LOCAL_TRAJECTORY = {
    ...CLOUD_TRAJECTORY,
    session_id: 'disk-1',
    steps: (('steps' in CLOUD_TRAJECTORY ? CLOUD_TRAJECTORY.steps : []) as Record<string, unknown>[]).map((st, i) => (i === 0 ? { ...st, message: 'Disk ask disk-1' } : st)),
  } as unknown as TrajectoryDoc;

  it('lists and opens a session through env=local, never reading the runtime for it', async () => {
    const listTraces = vi.fn(async () => localDoc(['disk-1']));
    const getTrace = vi.fn(async () => LOCAL_TRAJECTORY);
    stubLocalHub({ transport: 'http', sessions: [], listTraces, getTrace });
    spanFetch.mockClear();
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    fireEvent.click(await waitForId('adk-traces-table-row-disk-1'));
    await waitForTree();
    expect(listTraces.mock.calls[0]).toEqual(['billing_assistant', expect.objectContaining({ env: 'local' }), undefined]);
    expect(getTrace).toHaveBeenCalledWith('billing_assistant', 'disk-1', expect.objectContaining({ env: 'local' }), undefined);
    expect(treeRows().map((r) => r.textContent).join(' ')).toContain('Disk ask disk-1');
    expect(spanFetch).not.toHaveBeenCalled();
  });

  it('falls back to the runtime sessions when the route refuses env=local', async () => {
    const listTraces = vi.fn(async () => {
      throw new HubError('env=local is not available on the team instance', 400, 'bad_param');
    });
    const getTrace = vi.fn(async () => LOCAL_TRAJECTORY);
    stubLocalHub({ transport: 'http', listTraces, getTrace });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    fireEvent.click(await waitForId('adk-traces-table-row-s1'));
    await waitForTree();
    expect(listTraces).toHaveBeenCalled();
    expect(getTrace).not.toHaveBeenCalled();
    expect(treeRows().map((r) => r.textContent).join(' ')).toContain('Show my charges from the last month');
  });

  it('falls back when an older hub answers env=local with another tier', async () => {
    const listTraces = vi.fn(async (): Promise<TraceListDoc> => ({ ...localDoc(['disk-1']), source: 'cloud_trace' }));
    stubLocalHub({ transport: 'http', listTraces });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-s1');
    expect(byId('adk-traces-table-row-disk-1')).toBeNull();
  });

  it('lands on the run from the Playground\'s Open full page (?session=)', async () => {
    const getTrace = vi.fn(async () => LOCAL_TRAJECTORY);
    stubLocalHub({ transport: 'http', sessions: [], listTraces: async () => localDoc(['disk-1']), getTrace });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=disk-1`, <TracesView />);
    await waitForTree();
    expect(getTrace).toHaveBeenCalledWith('billing_assistant', 'disk-1', expect.objectContaining({ env: 'local' }), undefined);
    expect(treeRows().map((r) => r.textContent).join(' ')).toContain('Disk ask disk-1');
  });

  it('keeps the hub\'s turns, tokens and errors on a row, and names the source Local files with no BigQuery SQL', async () => {
    const doc = localDoc(['disk-1']);
    doc.traces = doc.traces.map((t) => ({ ...t, steps: 11, turns: 3, input_tokens: 635, output_tokens: 40, errors: 1 }));
    doc.notes = ['Skipped bad.jsonl: not JSON.'];
    stubLocalHub({ transport: 'http', sessions: [], listTraces: async () => doc });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    const row = await waitForId('adk-traces-table-row-disk-1');
    const cols = [...byId('adk-traces-table')!.querySelectorAll('thead th')].map((th) => th.getAttribute('data-col'));
    expect(row.children[cols.indexOf('turns')].textContent).toBe('3');
    expect(row.children[cols.indexOf('tokens')].textContent).toContain('635 → 40');
    // Local file traces have no SQL, no BigQuery upgrade and no About action, so no More menu renders.
    expect(byId('adk-traces-more')).toBeNull();
    expect(byId('adk-traces-notes')?.textContent).toContain('Skipped bad.jsonl');
  });

  it('lists the runtime\'s sessions the disk lacks beside the disk\'s, one row per id', async () => {
    // s1 is on disk and in the runtime: one row, opened from the hub. s2 is only in the runtime.
    const getTrace = vi.fn(async () => LOCAL_TRAJECTORY);
    stubLocalHub({ transport: 'http', listTraces: async () => localDoc(['s1', 'disk-1']), getTrace });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-disk-1');
    await waitForId('adk-traces-table-row-s2');
    expect(document.querySelectorAll('[id="adk-traces-table-row-s1"]')).toHaveLength(1);
    expect(byId('adk-traces-table-row-s1')?.textContent).toContain('Disk ask s1');
    fireEvent.click(byId('adk-traces-table-row-s1')!);
    await waitForTree();
    expect(getTrace).toHaveBeenCalledWith('billing_assistant', 's1', expect.objectContaining({ env: 'local' }), undefined);
  });

  it('falls back when an older hub answers env=local with a 404', async () => {
    const listTraces = vi.fn(async () => {
      throw new HubError("Environment 'local' not found", 404, 'not_found');
    });
    stubLocalHub({ transport: 'http', listTraces });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-s1');
  });

  it('drops the local rows when the environment switches to a deployed one', async () => {
    fleet.agents = [
      { app: 'billing_assistant', deployments: [{ id: 'ba-prod', target: 'cloud_run', state: 'ready', name: 'billing_assistant', variant: 'main', updatedAt: NOW, env: 'prod', project: 'proj-demo', region: 'us-central1' }], deployedRevision: 'rev1' },
    ];
    const listTraces = vi.fn(async (_agent: string, q?: { env?: string }): Promise<TraceListDoc> =>
      q?.env === 'local'
        ? localDoc(['disk-1'])
        : { ...localDoc(['ct-9']), env: 'prod', source: 'cloud_trace', traces: [{ id: 'ct-9', start: new Date((NOW - 60) * 1000).toISOString(), status: 'ok', source: 'deployed', steps: 3, duration_ms: 900, title: 'Cloud ask' }] },
    );
    stubLocalHub({ transport: 'http', sessions: [], listTraces: listTraces as HubClient['listTraces'] });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-disk-1');
    fireEvent.click(byId('adk-traces-env')!);
    fireEvent.click(await screen.findByText('Production'));
    await waitForId('adk-traces-table-row-ct-9');
    expect(byId('adk-traces-table-row-disk-1')).toBeNull();
    const prodMore = await openMore();
    expect(prodMore.some((label) => label.includes(TRACES_LIST_ADD_BIGQUERY))).toBe(true);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });

  it('shows a turn that started after the page mounted (the time window follows the newest row)', async () => {
    const at = (ms: number, id: string): TraceListDoc['traces'][number] => ({ id, start: new Date(ms).toISOString(), status: 'ok', source: 'local', steps: 3, duration_ms: 900, title: `Ask ${id}` });
    const t = Date.now();
    let traces = [at(t - 60_000, 'old-1')];
    stubLocalHub({ transport: 'http', sessions: [], listTraces: async () => ({ ...localDoc([]), traces }) });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-old-1');
    traces = [at(t + 30_000, 'new-1'), ...traces];
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitForId('adk-traces-table-row-new-1');
  });

  it('holds the run page until the disk tier answers, with no runtime-then-disk flicker', async () => {
    let release: (d: TraceListDoc) => void = () => {};
    const listTraces = vi.fn(() => new Promise<TraceListDoc>((r) => { release = r; }));
    stubLocalHub({ transport: 'http', listTraces, getTrace: async () => LOCAL_TRAJECTORY });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, <TracesView />);
    await waitForId('adk-traces-loading');
    await new Promise((r) => setTimeout(r, 300));
    expect(document.querySelector('[role="treegrid"]')).toBeNull();
    await act(async () => release({ ...localDoc(['s1']), traces: localDoc(['s1']).traces }));
    await waitForTree();
  });

  it('does not extend the time window to a row dated far in the future', async () => {
    const t = Date.now();
    const at = (ms: number, id: string): TraceListDoc['traces'][number] => ({ id, start: new Date(ms).toISOString(), status: 'ok', source: 'local', steps: 3, duration_ms: 900, title: `Ask ${id}` });
    stubLocalHub({ transport: 'http', sessions: [], listTraces: async () => ({ ...localDoc([]), traces: [at(t - 60_000, 'now-1'), at(t + 365 * 86_400_000, 'skewed')] }) });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-now-1');
    expect(byId('adk-traces-table-row-skewed')).toBeNull();
  });

  it('opens a runtime-only session in the run page with no About action in More', async () => {
    stubLocalHub({ transport: 'http', listTraces: async () => localDoc(['disk-1']) });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, <TracesView />);
    await waitForTree();
    const more = await openMore();
    expect(more.some((label) => /About/.test(label))).toBe(false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });

  it('does not refetch on focus after a refusal', async () => {
    const refused = vi.fn(async () => {
      throw new HubError('env=local is not available on the team instance', 400, 'bad_param');
    });
    stubLocalHub({ transport: 'http', listTraces: refused });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-s1');
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('polls only a tier that answered as local, and not behind an open run', () => {
    expect(localTierPollMs('local', false)).toBe(10_000);
    expect(localTierPollMs('local', true)).toBe(false);
    expect(localTierPollMs('cloud_trace', false)).toBe(false);
    expect(localTierPollMs(undefined, false)).toBe(false);
  });

  it('asks again on the interval while the list is open, and never after a refusal', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      let ids = ['disk-1'];
      const listTraces = vi.fn(async () => localDoc(ids));
      stubLocalHub({ transport: 'http', sessions: [], listTraces });
      renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
      await waitForId('adk-traces-table-row-disk-1');
      ids = ['disk-2', 'disk-1'];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_500);
      });
      await waitForId('adk-traces-table-row-disk-2');
      cleanup();

      const refused = vi.fn(async () => {
        throw new HubError('env=local is not available on the team instance', 400, 'bad_param');
      });
      stubLocalHub({ transport: 'http', listTraces: refused });
      renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
      await waitForId('adk-traces-table-row-s1');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(35_000);
      });
      expect(refused).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a turn that ended after the list loaded once the window regains focus', async () => {
    let ids = ['disk-1'];
    stubLocalHub({ transport: 'http', sessions: [], listTraces: async () => localDoc(ids), getTrace: async () => LOCAL_TRAJECTORY });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table-row-disk-1');
    ids = ['disk-2', 'disk-1'];
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitForId('adk-traces-table-row-disk-2');
  });

  it('drops the Trouble column when every conversation in view is healthy, and keeps it when a Trouble filter applies', async () => {
    stubLocalHub({ transport: 'http' });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    const table = await waitForId('adk-traces-table');
    expect(headCols()).toEqual(['when', 'asked', 'agent', 'turns', 'duration', 'tokens']);
    // Agent and Asked cells both use TruncatedText.
    const firstRow = table.querySelector('tbody tr')!;
    expect(firstRow.querySelector('[data-col="asked"] [data-sdk-pattern="truncated-text"]')).toBeTruthy();
    expect(firstRow.querySelector('[data-col="agent"] [data-sdk-pattern="truncated-text"]')).toBeTruthy();

    cleanup();
    stubLocalHub({ transport: 'http' });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?failed=1`, <TracesView />);
    await waitForId('adk-traces-table');
    expect(headCols()).toContain('trouble');
  });

  it('keeps Trouble when actively sorted by it on a healthy window, omits Trouble from the default skeleton, and keeps Edit columns preview matching Save', async () => {
    // Default skeleton omits data-gated Trouble so healthy loads do not shift columns; opt-in keeps it for filtered/sorted loads.
    expect(tracesSkeletonTable().columns.map((c) => c.key)).not.toContain('trouble');
    expect(tracesSkeletonTable(true).columns.map((c) => c.key)).toContain('trouble');

    // Persisted sort on trouble keeps the Trouble column visible even when every row in view is healthy.
    window.sessionStorage.setItem('acc.table.sort.v1.adk-traces-table', JSON.stringify({ key: 'trouble', descending: false }));
    stubLocalHub({ transport: 'http' });
    renderView(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await waitForId('adk-traces-table');
    expect(headCols()).toContain('trouble');

    // Sorting by When clears the trouble sort and drops the empty Trouble column immediately.
    fireEvent.click(byId('adk-traces-table-sort-when')!);
    await waitFor(() => expect(headCols()).not.toContain('trouble'));

    // Edit columns preview on a healthy window stays consistent with Save (never flashes Trouble only to drop it on Save).
    fireEvent.click(screen.getByRole('button', { name: ACC_AGENTS_COLS_EDIT }));
    const dialog = await waitForId('adk-traces-table-dialog');
    fireEvent.click(byId('adk-traces-table-dialog-tools')!);
    expect(headCols()).not.toContain('trouble');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(headCols()).not.toContain('trouble'));
  });
});
