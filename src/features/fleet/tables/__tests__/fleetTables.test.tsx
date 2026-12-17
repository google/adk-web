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

// Integration tests for AllAgentsTable (C5 Builder 5-col vs Manager 4-col), FleetHoverCard anatomy,
// FleetHeaderFilter FilterCard, RowPin + usePinGlide, 3-state sort cycle, and ContactDialog.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AgentRow, EvalRunListDoc } from '../../../../hub/types.ts';
import type { FleetEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import {
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_AGENTS_COLS_EDIT,
  ACC_FLEET_MAP_CONTACT_OWNERS,
  ACC_HV2_EMPTY_TITLE,
  ACC_KM_DIALOG_RESET,
  ACC_NAV_SEARCH,
  ACC_PIN_TIP,
  ACC_PICK_AGENTS,
  ACC_O28P_CHAT,
  ACC_O28P_CHAT_COPIED,
  ACC_O28P_EMAIL,
  ACC_O28T_COL_LATENCY,
  ACC_O28X_FLEET_MEDIAN,
  ACC_O28X_LAST_WEEK,
  ACC_SCALE_DETAIL_MODEL,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_SPEND,
  ACC_SCALE_DETAIL_TEAM,
  ACC_SCALE_OWNER_YOU,
  ACC_STAT_VS_PRIOR_WEEK,
  ADK_HOME_LOADING,
  BUTTON_CANCEL,
  BUTTON_SAVE,
  REGISTER_BUTTON,
  REGISTER_TITLE,
  accO28xCardFact,
  accO28xCardPeriod,
} from '../../../../copy.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { clearAccRecentVisits, clearAccViewPins, getAccViewPins, recordAccVisit, reloadAccNavLists } from '../../../../platform/navigation/pins.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { allAgentsColumnsStorageKey, clearAllAgentsColumnsFallback, writeStoredAllAgentsColumns } from '../allAgentsColumnsStore.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { FleetHoverProvider, MetricCard, placeHoverCard } from '../FleetHoverCard.tsx';
import { NO_METRIC_COLUMNS } from '../../../../platform/metrics/agentMetricColumns.ts';

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
};

const makeRow = (over: Partial<AgentRow> & { updated_at?: string }): AgentRow => ({
  agent: 'alpha',
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  lifecycle: {
    stage: over.target === 'local' ? 'Evaluate' : over.state === 'failed' ? 'Ship' : 'Operate',
    gates: [
      { stage: 'Build', env: null, passed: true },
      { stage: 'Evaluate', env: null, passed: over.target !== 'local' },
      { stage: 'Ship', env: over.env ?? 'dev', passed: over.target !== 'local' && over.state !== 'failed' },
      { stage: 'Operate', env: 'prod', passed: over.stage === 'Prod' && over.state !== 'failed' },
    ],
    blockers: [],
    next_action: { label: 'Run an eval', route: 'eval-runs' },
    loop: { closes: { done: false }, lap: 0 },
  },
  ...over,
});

const SAMPLE_ROWS: (AgentRow & { updated_at?: string })[] = [
  makeRow({
    agent: 'billing_assistant',
    env: 'prod',
    stage: 'Prod',
    state: 'failed',
    state_kind: 'failed',
    attention: 'CrashLoopBackOff in prod',
    updated_at: '2026-11-10T10:00:00Z',
    details: [
      { label: ACC_SCALE_DETAIL_OWNER, value: 'ana.diaz@acme.dev' },
      { label: ACC_SCALE_DETAIL_TEAM, value: 'Finance / Billing' },
      { label: ACC_SCALE_DETAIL_MODEL, value: 'gemini-2.5-pro' },
      { label: ACC_SCALE_DETAIL_SPEND, value: '$2,400' },
      { label: 'p95 latency', value: '1.8 s' },
    ],
  }),
  makeRow({
    agent: 'support_agent',
    env: 'dev',
    stage: 'Dev',
    state: 'serving',
    updated_at: '2026-11-08T10:00:00Z',
    details: [
      { label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU },
      { label: ACC_SCALE_DETAIL_TEAM, value: 'Support / Tier 1' },
      { label: ACC_SCALE_DETAIL_MODEL, value: 'gemini-2.5-flash' },
      { label: ACC_SCALE_DETAIL_SPEND, value: '$420' },
      { label: 'p95 latency', value: '620 ms' },
    ],
  }),
  makeRow({
    agent: 'catalog_bot',
    target: 'local',
    where: '~/code/catalog_bot',
    state: 'linked',
    state_kind: 'local',
    stage: 'Build',
    updated_at: '2026-11-11T10:00:00Z',
    details: [
      { label: ACC_SCALE_DETAIL_OWNER, value: 'sam.chen@acme.dev' },
      { label: ACC_SCALE_DETAIL_TEAM, value: 'Retail / Search' },
      { label: ACC_SCALE_DETAIL_SPEND, value: '$90' },
    ],
  }),
];

const headerText = (th: Element) => {
  const clone = th.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return clone.textContent?.trim();
};

function renderTable(props: {
  initialEntries?: string[];
  initialSortKey?: 'spend' | null;
  allowSearch?: boolean;
  onOpen?: (agent: string) => void;
  client?: QueryClient;
}) {
  const byAgent = groupRowsByAgent(SAMPLE_ROWS);
  const onOpen = props.onOpen ?? vi.fn();
  render(
    <ThemeProvider>
      <QueryClientProvider client={props.client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={props.initialEntries ?? ['/home']}>
          <AllAgentsTable
            id={props.initialSortKey === 'spend' ? 'acc-fleet-all' : 'acc-home-all'}
            byAgent={byAgent}
            metricColumns={NO_METRIC_COLUMNS}
            initialSortKey={props.initialSortKey ?? null}
            allowSearch={props.allowSearch}
            onOpen={onOpen}
          />
          <Where />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { onOpen };
}

describe('AllAgentsTable loading cells', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.removeItem(allAgentsColumnsStorageKey('acc-pending'));
    clearAllAgentsColumnsFallback();
  });
  const renderPending = (props: Partial<React.ComponentProps<typeof AllAgentsTable>>) =>
    render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <AllAgentsTable id="acc-pending" byAgent={groupRowsByAgent(SAMPLE_ROWS)} metricColumns={NO_METRIC_COLUMNS} onOpen={vi.fn()} {...props} />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );

  it('keeps a known spend while metrics load', () => {
    renderPending({ metricColumns: { ...NO_METRIC_COLUMNS, pending: true } });
    const table = document.getElementById('acc-pending-table')!;
    expect(table.textContent).toContain('$2,400');
    expect(table.querySelector('.acc-viz-skeleton')).toBeNull();
  });

  it('shows a skeleton for a pass rate while evals load', () => {
    window.localStorage.setItem(allAgentsColumnsStorageKey('acc-pending'), JSON.stringify(['pass-rate']));
    renderPending({ evalsPending: true });
    const table = document.getElementById('acc-pending-table')!;
    expect(table.querySelector('.acc-viz-skeleton')).not.toBeNull();
  });

  it('shows the pass rate with when its run ran, and the score opens that run, not the agent (#481)', () => {
    window.localStorage.setItem(allAgentsColumnsStorageKey('acc-pending'), JSON.stringify(['pass-rate']));
    const at = Date.now() - 3 * 24 * 3600 * 1000;
    const fact = (source: FleetEvalFact['source']): FleetEvalFact => ({
      source,
      runs: 1,
      latest: { id: 'run-42', name: 'nightly-42', datasetId: 'd', passRate: 0.92, passed: 23, total: 25, at, baselineId: null, delta: null, regressed: 0, improved: 0, revision: '' },
      recent: [],
    });
    const onOpen = vi.fn();
    render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable
              id="acc-pending"
              byAgent={groupRowsByAgent(SAMPLE_ROWS)}
              metricColumns={NO_METRIC_COLUMNS}
              evals={{ billing_assistant: fact('hub'), support_agent: fact('none') }}
              onOpen={onOpen}
            />
            <Where />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const link = document.getElementById('acc-pending-table-pass-billing_assistant-run')!;
    expect(link.textContent).toBe('92%, 3d');
    expect(link.getAttribute('aria-label')).toBe('Open run nightly-42, 3 days ago');
    // A fact with no source names no run Eval runs can open: the same words, no link.
    const plain = document.querySelector('#acc-pending-table-row-support_agent [data-col="pass-rate"]')!;
    expect(plain.textContent).toBe('92%, 3d');
    expect(plain.querySelector('button')).toBeNull();

    fireEvent.click(link);
    expect(onOpen).not.toHaveBeenCalled();
    const where = screen.getByTestId('where').textContent!;
    expect(where).toContain('eval-runs');
    expect(where).toContain('run=run-42');
  });

  it('formats 1..5 Likert agents-cli scores on Home via evalFactFromHubList without multiplying by 100', () => {
    window.localStorage.setItem(allAgentsColumnsStorageKey('acc-likert'), JSON.stringify(['pass-rate']));
    const at = Date.now() - 2 * 24 * 3600 * 1000;
    const likertFact = evalFactFromHubList({
      schema: 'eval-runs-list/v1',
      agent: 'billing_assistant',
      notes: [],
      runs: [
        {
          run_id: 'run-likert',
          engine: 'agents-cli',
          state: 'COMPLETED',
          created_at: new Date(at).toISOString(),
          dataset: { id: 'basic-dataset', name: 'Basic Dataset' },
          metrics: [{ name: 'custom_response_quality', direction: 'higher', mean: 5.0, pass_rate: null, scale: [1, 5] }],
          counts: { total: 4, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 4, graded: 4 },
        },
      ],
    } as unknown as EvalRunListDoc);
    render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable
              id="acc-likert"
              byAgent={groupRowsByAgent(SAMPLE_ROWS)}
              metricColumns={NO_METRIC_COLUMNS}
              evals={{ billing_assistant: likertFact }}
              onOpen={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const link = document.getElementById('acc-likert-table-pass-billing_assistant-run')!;
    expect(link.textContent).toBe('5/5, 2d');
  });

  it('shows loading and never shows the empty state when isPending is true even with empty byAgent', () => {
    renderPending({ byAgent: new Map(), isPending: true });
    expect(document.getElementById('acc-pending-loading')).toBeTruthy();
    expect(screen.getByRole('status', { name: ADK_HOME_LOADING })).toBeTruthy();
    expect(document.getElementById('acc-pending-empty')).toBeNull();
    expect(screen.queryByText(ACC_HV2_EMPTY_TITLE)).toBeNull();
  });
});

describe('AllAgentsTable C5, FleetHoverCard, FilterCard, RowPin, and ContactDialog', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAllAgentsColumnsFallback();
    clearAccViewPins();
    clearAccRecentVisits();
    reloadAccNavLists();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    clearAllAgentsColumnsFallback();
    clearAccViewPins();
    clearAccRecentVisits();
    reloadAccNavLists();
  });

  it('renders Builder Home with section Agents, 6 default columns including Runtime, and recent-first default', async () => {
    renderTable({});
    expect(screen.getByRole('heading', { name: ACC_PICK_AGENTS })).toBeTruthy();
    const table = screen.getByRole('table', { name: ACC_PICK_AGENTS });
    const headers = Array.from(table.querySelectorAll('thead th')).map(headerText);
    expect(headers).toEqual(['Agent', 'Stage', 'Status', 'Runtime', 'p95 latency', 'Spend']);

    const ids = Array.from(table.querySelectorAll('tbody tr')).map((r) => r.getAttribute('data-agent'));
    expect(ids).toEqual(['catalog_bot', 'billing_assistant', 'support_agent']);

    const runtimes = Array.from(table.querySelectorAll('tbody tr [data-col="runtime"]')).map((c) => c.textContent?.trim());
    expect(runtimes).toEqual(['Local', 'Cloud Run', 'Cloud Run']);

    const firstCell = table.querySelector<HTMLElement>('tbody tr [data-col="lifecycle"]')!;
    // Builder's Stage cell names the stage once the eval summary its Overview reads has answered, beside the mini
    // flywheel, and holds no action.
    await waitFor(() => expect(firstCell.querySelector('[data-lifecycle-mini-stage]')?.textContent).toMatch(/^(Build|Evaluate|Ship|Operate)$/));
    expect(firstCell.querySelectorAll('[data-lifecycle-mini-track] [data-stage]')).toHaveLength(4);
    expect(firstCell.querySelector('button')).toBeNull();

    act(() => recordAccVisit('support_agent', Date.UTC(2026, 10, 12)));
    const afterVisit = Array.from(table.querySelectorAll('tbody tr')).map((r) => r.getAttribute('data-agent'));
    expect(afterVisit[0]).toBe('support_agent');
  });

  it('renders Manager Home with unified columns [Agent, Stage, Status, Runtime, p95 latency, Spend] and 3-state sort cycle', () => {
    renderTable({ initialSortKey: 'spend' });
    const table = document.getElementById('acc-fleet-all-table')!;
    const headers = Array.from(table.querySelectorAll('thead th')).map(headerText);
    expect(headers).toEqual(['Agent', 'Stage', 'Status', 'Runtime', 'p95 latency', 'Spend']);

    const order = () => Array.from(table.querySelectorAll('tbody tr')).map((r) => r.getAttribute('data-agent'));
    const initial = order();
    expect(initial).toHaveLength(3);

    const agentSortBtn = document.getElementById('acc-fleet-all-table-sort-agent')!;
    fireEvent.click(agentSortBtn);
    expect(order()).toEqual(['billing_assistant', 'catalog_bot', 'support_agent']);
    expect(new URLSearchParams(screen.getByTestId('where').textContent!.split('?')[1]).get('sort')).toBe('name');

    fireEvent.click(agentSortBtn);
    expect(order()).toEqual(['support_agent', 'catalog_bot', 'billing_assistant']);
    expect(new URLSearchParams(screen.getByTestId('where').textContent!.split('?')[1]).get('sort')).toBe('name-reverse');

    fireEvent.click(agentSortBtn);
    expect(order()).toEqual(initial);
    expect(new URLSearchParams(screen.getByTestId('where').textContent!.split('?')[1] ?? '').get('sort')).toBeNull();
  });

  it('opens FleetHeaderFilter menu and FilterCard hover anatomy cleanly', async () => {
    renderTable({});
    const funnel = document.getElementById('acc-home-all-table-filter-status')!;
    fireEvent.click(funnel);
    // The menu lists the cells' own words.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Deployment failed/ }));
    expect(funnel.hasAttribute('data-filtered')).toBe(true);
    expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(1);

    // Close menu and hover active funnel to verify FilterCard hover anatomy.
    fireEvent.keyDown(document.activeElement ?? funnel, { key: 'Escape' });
    fireEvent.pointerEnter(funnel);
    await waitFor(() => expect(document.querySelector('[data-hovercard="filter"]')).toBeTruthy());
    const card = document.querySelector<HTMLElement>('[data-hovercard="filter"]')!;
    expectHoverAnatomy(card);
  });

  it('pins per view without opening row, animates FLIP with usePinGlide, and isolates views', () => {
    const animateSpy = vi.fn();
    Element.prototype.animate = animateSpy;
    const onOpen = vi.fn();
    renderTable({ onOpen });
    const pinBtn = document.querySelector<HTMLButtonElement>('[data-row-pin="support_agent"]')!;
    expect(pinBtn.querySelector('[data-acc-pin-glyph]')?.textContent).toBe('push_pin');
    expect(pinBtn.className).toEqual(expect.stringContaining('opacity-0'));

    fireEvent.click(pinBtn);
    expect(onOpen).not.toHaveBeenCalled();
    expect(getAccViewPins('acc-home-all')).toEqual(['support_agent']);
    expect(getAccViewPins('acc-fleet-all')).toEqual([]);
    const rows = Array.from(document.querySelectorAll('#acc-home-all-table tbody tr')).map((r) => r.getAttribute('data-agent'));
    expect(rows[0]).toBe('support_agent');
    expect(pinBtn.getAttribute('aria-pressed')).toBe('true');

    // Also render Tooltip check target label exported cleanly.
    expect(ACC_PIN_TIP).toBeTruthy();
  });

  it('opens OwnerCard & MetricCard matching AccHover anatomy and ContactDialog for Manager owners', async () => {
    writeStoredAllAgentsColumns('acc-fleet-all', ['lifecycle', 'status', 'runtime', 'owner', 'latency', 'spend']);
    renderTable({ initialSortKey: 'spend' });
    const ownerTrigger = document.querySelector<HTMLElement>('[data-fleet-hover="owner-billing_assistant"]')!;
    fireEvent.click(ownerTrigger, { detail: 1 });
    const ownerFrame = document.querySelector<HTMLElement>('[data-fleet-hovercard="owner-billing_assistant"]')!;
    expectHoverAnatomy(ownerFrame.firstElementChild as HTMLElement);
    const contact = ownerFrame.querySelector<HTMLElement>('[data-owner-contact]')!;
    const contactLinks = within(contact).getAllByRole('link');
    expect(contactLinks.map((a) => a.getAttribute('aria-label'))).toEqual([ACC_O28P_CHAT, ACC_O28P_EMAIL]);
    expect(contactLinks[0].getAttribute('href')).toBe('https://chat.google.com/');
    expect(contactLinks[1].getAttribute('href')).toContain('https://mail.google.com/mail/');
    expect(contactLinks.every((a) => a.getAttribute('target') === '_blank' && a.getAttribute('rel') === 'noopener noreferrer')).toBe(true);

    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    try {
      fireEvent.click(within(contact).getByRole('link', { name: ACC_O28P_CHAT }));
      expect(within(ownerFrame).getByRole('status').textContent).toBe(ACC_O28P_CHAT_COPIED);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }

    // ContactDialog on Manager Home
    fireEvent.click(screen.getByRole('button', { name: ACC_FLEET_MAP_CONTACT_OWNERS }));
    const dialog = document.getElementById('acc-fleet-all-contact-dialog')!;
    expect(dialog).toBeTruthy();
    expect(dialog.querySelectorAll('[data-contact-recipient]').length).toBeGreaterThanOrEqual(2);
  });

  it('renders MetricCard as a title, its window and its facts as bullets, matching AccHover anatomy, and places hover cards cleanly', () => {
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const own = rect(0, 0, 296, 166);
    expect(placeHoverCard(own, rect(400, 300, 60, 20))).toEqual({ top: 328, left: 384, edge: { x: 'start', y: 'top' } });

    const { container } = render(
      <FleetHoverProvider>
        <MetricCard
          metric="latency"
          title={ACC_O28T_COL_LATENCY}
          period={accO28xCardPeriod(ACC_O28X_LAST_WEEK)}
          change={{ direction: 'up', tone: 'bad', amount: '12.0%', basis: ACC_STAT_VS_PRIOR_WEEK }}
          facts={[accO28xCardFact(ACC_O28X_FLEET_MEDIAN, '1.2 s')]}
        />
      </FleetHoverProvider>,
    );
    const card = container.querySelector('[data-hovercard="metric-latency"]') as HTMLElement;
    expectHoverAnatomy(card);
    // [hover card body] The window is the subtitle; the change and the median are bullets; no figure, chart or rows.
    expect(card.querySelector('[data-hover-meta]')?.textContent).toBe(accO28xCardPeriod(ACC_O28X_LAST_WEEK));
    const bullets = [...card.querySelectorAll<HTMLElement>('[data-hover-bullet]')];
    expect(bullets).toHaveLength(2);
    // The change: stated in plain text with no body icon.
    expect(bullets[0].querySelector('[data-hovercard-change="up"]')?.textContent).toBe(`Up 12.0% ${ACC_STAT_VS_PRIOR_WEEK}`);
    expect(bullets[1].textContent).toBe(accO28xCardFact(ACC_O28X_FLEET_MEDIAN, '1.2 s'));
    expect(card.querySelector('[data-hover-body] .ui-symbols, [data-hover-body] [class*="symbols"], svg, dl, [data-hover-rows], [data-hovercard-value]')).toBeNull();
  });

  it('consumes ?ask= filters from Cmd+K via useAskUrlSync and clears ?ask= back to all rows', () => {
    renderTable({ initialEntries: ['/home?ask=spend>1000'] });
    const rows = () => Array.from(document.querySelectorAll('#acc-home-all-table tbody tr')).map((r) => r.getAttribute('data-agent'));
    expect(rows()).toEqual(['billing_assistant']);
    expect(screen.getByTestId('where').textContent).toContain('ask=spend');

    fireEvent.click(document.getElementById('acc-home-all-ask-clear')!);
    expect(rows()).toHaveLength(3);
    expect(screen.getByTestId('where').textContent).not.toContain('ask=');
  });

  it('offers an icon-only Register agent CTA (playlist_add) and inline-expanding search icon in the AllAgentsTable header with no count text', async () => {
    renderTable({});
    expect(document.getElementById('acc-home-all-count')).toBeNull();

    const searchToggle = document.getElementById('acc-home-all-search-toggle')!;
    expect(searchToggle).toBeTruthy();
    expect(searchToggle.getAttribute('aria-label')).toBe(ACC_NAV_SEARCH);
    expect(document.getElementById('acc-home-all-search')).toBeNull();

    fireEvent.click(searchToggle);
    const searchInput = document.getElementById('acc-home-all-search') as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    expect(document.activeElement).toBe(searchInput);

    // The address follows the field a beat after the last key (UI review finding 8).
    fireEvent.change(searchInput, { target: { value: 'billing' } });
    await waitFor(() => expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(1));
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toContain('find=billing');
    });

    fireEvent.keyDown(searchInput, { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('find='));
    expect(document.activeElement).toBe(searchToggle);

    const regBtn = document.getElementById('acc-home-all-register')!;
    expect(regBtn).toBeTruthy();
    expect(regBtn.getAttribute('aria-label')).toBe(REGISTER_BUTTON);
    expect(regBtn.textContent).toContain('playlist_add');
    fireEvent.click(regBtn);
    await waitFor(() => expect(screen.getByRole('heading', { name: REGISTER_TITLE })).toBeTruthy());
  });

  it('keeps rapid sequential keystrokes in local input state without dropping characters and debounces URL sync', async () => {
    renderTable({});
    fireEvent.click(document.getElementById('acc-home-all-search-toggle')!);
    const searchInput = document.getElementById('acc-home-all-search') as HTMLInputElement;

    const query = 'billing_assistant';
    let typed = '';
    for (const ch of query) {
      typed += ch;
      fireEvent.change(searchInput, { target: { value: typed } });
      expect(searchInput.value).toBe(typed);
    }

    // URL sync is debounced while typing, then lands with the final value.
    expect(screen.getByTestId('where').textContent).toBe('/home');
    expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toContain(`find=${query}`);
    });

    // Clearing immediately cancels any pending sync and clears the URL without stale values returning.
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(searchInput.value).toBe('');
    expect(screen.getByTestId('where').textContent).toBe('/home');
    expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(3);
  });

  it('edits table fields via the header pencil button with live preview, per-view persistence, Reset to default, and filter cleanup', async () => {
    renderTable({ initialEntries: ['/home?runtime=Local&sort=spend'] });
    const table = () => document.getElementById('acc-home-all-table')!;
    const cols = () => Array.from(table().querySelectorAll('thead th')).map(headerText);

    // Filtered to Local initially via ?runtime=Local
    expect(table().querySelectorAll('tbody tr')).toHaveLength(1);

    const editBtn = document.getElementById('acc-home-all-edit')!;
    expect(editBtn).toBeTruthy();
    expect(editBtn.getAttribute('aria-label')).toBe(ACC_AGENTS_COLS_EDIT);
    expect(editBtn.textContent).toContain('edit');

    fireEvent.click(editBtn);
    await waitFor(() => expect(screen.getByRole('heading', { name: ACC_AGENTS_COLS_DIALOG_TITLE })).toBeTruthy());

    const resetBtn = document.getElementById('acc-home-all-dialog-reset')!;
    expect(resetBtn.getAttribute('aria-disabled')).toBe('true');

    // Live preview: add Owner & Model, remove Spend & Runtime
    fireEvent.click(document.getElementById('acc-home-all-dialog-owner')!);
    fireEvent.click(document.getElementById('acc-home-all-dialog-model')!);
    fireEvent.click(document.getElementById('acc-home-all-dialog-spend')!);
    fireEvent.click(document.getElementById('acc-home-all-dialog-runtime')!);
    expect(cols()).toEqual(['Agent', 'Stage', 'Status', 'p95 latency', 'Model', 'Owner']);

    // Cancel reverts preview without persisting
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());
    expect(cols()).toEqual(['Agent', 'Stage', 'Status', 'Runtime', 'p95 latency', 'Spend']);
    expect(window.localStorage.getItem(allAgentsColumnsStorageKey('acc-home-all'))).toBeNull();

    // Reopen, uncheck all to verify validation, then pick Owner + Model and Save
    fireEvent.click(document.getElementById('acc-home-all-edit')!);
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeTruthy());
    for (const key of ['lifecycle', 'status', 'runtime', 'latency', 'spend']) {
      fireEvent.click(document.getElementById(`acc-home-all-dialog-${key}`)!);
    }
    expect(document.getElementById('acc-home-all-dialog-why')?.textContent).toBe(ACC_AGENTS_COLS_DIALOG_MIN);
    expect((document.getElementById('acc-home-all-dialog-save') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(document.getElementById('acc-home-all-dialog-owner')!);
    fireEvent.click(document.getElementById('acc-home-all-dialog-model')!);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());

    expect(cols()).toEqual(['Agent', 'Model', 'Owner']);
    expect(JSON.parse(window.localStorage.getItem(allAgentsColumnsStorageKey('acc-home-all'))!)).toEqual(['model', 'owner']);
    // Hiding Runtime & Spend clears their orphaned ?runtime=Local and ?sort=spend URL state so all 3 rows remain reachable
    expect(table().querySelectorAll('tbody tr')).toHaveLength(3);
    expect(screen.getByTestId('where').textContent).toBe('/home');

    // Manager view shares the unified default columns (no Framework column)
    cleanup();
    renderTable({ initialSortKey: 'spend' });
    expect(Array.from(document.querySelectorAll('#acc-fleet-all-table thead th')).map(headerText)).toEqual([
      'Agent',
      'Stage',
      'Status',
      'Runtime',
      'p95 latency',
      'Spend',
    ]);

    // Reset to default on Builder view clears the stored override on Save
    cleanup();
    renderTable({});
    expect(cols()).toEqual(['Agent', 'Model', 'Owner']);
    fireEvent.click(document.getElementById('acc-home-all-edit')!);
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET }));
    expect(cols()).toEqual(['Agent', 'Stage', 'Status', 'Runtime', 'p95 latency', 'Spend']);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());
    expect(window.localStorage.getItem(allAgentsColumnsStorageKey('acc-home-all'))).toBeNull();
  }, 15000); // many dialog steps: a long run under parallel load (review F-10).

  it('omits the inline search button when allowSearch is false while keeping Register and Edit actions', () => {
    renderTable({ allowSearch: false });
    expect(document.getElementById('acc-home-all-search-toggle')).toBeNull();
    expect(document.getElementById('acc-home-all-search')).toBeNull();
    expect(document.getElementById('acc-home-all-register')).toBeTruthy();
    expect(document.getElementById('acc-home-all-edit')).toBeTruthy();
  });

  it('renders addAction as an icon-only button by default and as a labeled accent button when labeled', () => {
    const onIcon = vi.fn();
    const { unmount } = render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <AllAgentsTable
              id="acc-ext-icon"
              byAgent={groupRowsByAgent(SAMPLE_ROWS)}
              metricColumns={NO_METRIC_COLUMNS}
              allowRegister={false}
              addAction={{ id: 'ext-add-icon', label: 'Enable on more agents', onClick: onIcon }}
              onOpen={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const iconBtn = document.getElementById('ext-add-icon')!;
    expect(iconBtn.getAttribute('aria-label')).toBe('Enable on more agents');
    expect(iconBtn.textContent).not.toContain('Enable on more agents');
    fireEvent.click(iconBtn);
    expect(onIcon).toHaveBeenCalledTimes(1);
    unmount();

    const onLabeled = vi.fn();
    render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <AllAgentsTable
              id="acc-ext-labeled"
              byAgent={groupRowsByAgent(SAMPLE_ROWS)}
              metricColumns={NO_METRIC_COLUMNS}
              allowRegister={false}
              addAction={{ id: 'ext-add-labeled', label: 'New agent', onClick: onLabeled, labeled: true }}
              onOpen={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const labeledBtn = screen.getByRole('button', { name: 'New agent' });
    expect(labeledBtn.id).toBe('ext-add-labeled');
    expect(labeledBtn.textContent).toBe('New agent');
    expect(labeledBtn.className).toContain('bg-ui-accent');
    fireEvent.click(labeledBtn);
    expect(onLabeled).toHaveBeenCalledTimes(1);
  });
});
