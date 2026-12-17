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

// Home and Fleet read the extensions' metrics (`GET /api/v1/metrics`, metrics/v1): Home's Key metrics band adds the
// window's spend and tokens with each source's share, and its Agents table enriches the Spend column while keeping the
// 5-column layout (no Tokens column); Fleet's Spend card shows the merged total.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../query/index.ts';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow, FleetMetricsDoc, HubClient, MetricsDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { fleetGroupPath } from '../../fleet/fleetGroupModel.ts';
import { setAccMode } from '../../shared/mode.ts';
import { overviewKeyMetricsStore, resetKeyMetricsForTests } from '../../shared/keyMetricsStore.ts';
import { resetAccHoverForTests } from '../../../ui/shared/calm/hover.ts';
import { resetAttentionDone } from '../../fleet/attentionDone.ts';
import { HomeView } from '../../../features/home/HomeView.tsx';
import { BuilderKeyMetricsSection, FleetKeyMetricsSection } from '../../../features/metrics/KeyMetricsSection.tsx';
import { fleetKpiCatalog, metricsInScope } from '../fleetKpis.ts';
import { FAKE_FLEET, FLEET_WHERE, servedActions, servedMetrics, servedRows } from '../../core/__tests__/fixtures/fakeFleetExtension.ts';

const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;
const BUILDER_HOME = `${HOME}?view=agents`;

const web: AgentRow = {
  agent: 'web',
  env: 'prod',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
};

/** The fake fleet's metrics plus a billing extension's spend on the core agent `web`, merged as the hub merges them. */
function merged(): MetricsDoc {
  const fleet = servedMetrics(FAKE_FLEET);
  return {
    ...fleet,
    metrics: fleet.metrics.map((m) =>
      m.id === 'spend' ? { ...m, total: (m.total ?? 0) + 28.4, sources: [...m.sources, { extension: 'billing', label: 'Billing', fleet: null, total: 28.4 }] } : m,
    ),
    rows: [...fleet.rows, { agent: 'web', env: 'prod', extension: 'billing', fleet: null, values: { spend: 28.4 } }],
  };
}

function fleetDocWithSpend(): FleetMetricsDoc {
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
        value: 30.05,
        basis: { kind: 'reported', source: 'extensions', label: 'Fake Fleet · Billing' },
        coverage: { measured: 3, in_scope: 3 },
      },
    ],
    agents: [],
    notes: [],
  };
}

function renderHome(path: string, getMetrics = vi.fn(async () => merged()), over: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(FAKE_FLEET), web] }),
    getFleetMetrics: async () => fleetDocWithSpend(),
    ...over,
    listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
    getMetrics,
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={client} queryClient={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={HOME} element={<HomeView />} />
          <Route path="/groups/:target/:fleet/:page?" element={<HomeView />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
  return getMetrics;
}

const text = (selector: string) => document.querySelector(selector)?.textContent ?? '';

describe('metrics from extensions on Home and Fleet', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetKeyMetricsForTests();
    resetAccHoverForTests();
    resetAttentionDone();
    setAccMode('builder');
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    resetKeyMetricsForTests();
    resetAccHoverForTests();
  });

  it("renders fleet-metrics/v1 Spend on BuilderKeyMetricsSection as a calm StatusCard (basis on hover) and puts the window's spend over the rows' own in FleetKeyMetricsSection", async () => {
    const clientA = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(FAKE_FLEET), web] }),
      getFleetMetrics: async () => fleetDocWithSpend(),
    });
    render(
      <PlatformQueryProvider client={clientA} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <BuilderKeyMetricsSection id="acc-home-kpis" hideFooters />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const trigger = await waitFor(() => {
      expect(text('#acc-home-kpis-spend')).toContain('$30.05');
      const el = document.querySelector<HTMLElement>('#acc-home-kpis-spend [data-acc-status-hover-trigger="figure"]');
      expect(el).toBeTruthy();
      return el!;
    });
    const card = document.getElementById('acc-home-kpis-spend')!;
    expect(card.textContent).toContain('Spend');
    expect(card.querySelector('[data-acc-readout-basis]')).toBeNull();
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    const hoverEl = document.querySelector<HTMLElement>('[data-acc-status-hovercard]')!;
    expect(hoverEl).toBeTruthy();
    expect(hoverEl.querySelector('[data-acc-readout-window]')?.textContent).toBe('Last 7 days');
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toContain('Reported');

    cleanup();
    overviewKeyMetricsStore('builder').set(['tokens', 'spend', 'active', 'incidents']);
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(FAKE_FLEET), web] }),
      listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
      getMetrics: async () => merged(),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter>
          <FleetKeyMetricsSection id="acc-home-kpis" rows={[...servedRows(FAKE_FLEET), web]} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(text('#acc-home-kpis-spend')).toContain('Spend, 7 days'));
    await waitFor(() => expect(text('#acc-home-kpis-spend')).toContain('$30.05'));
    // The extension's tokens are an entry of their own, never the `tokens` card.
    expect(text('#acc-home-kpis-tokens')).toContain('Tokens, 7 days');
    expect(text('#acc-home-kpis-tokens')).not.toContain('5,100');
    // A running total and a count are not Key metrics cards.
    expect(document.getElementById('acc-home-kpis-wakes')).toBeNull();
    expect(document.getElementById('acc-home-kpis-runs')).toBeNull();
  });

  it("names every source's share on the spend card", () => {
    const doc = merged();
    const catalog = fleetKpiCatalog({ rows: [], servingRows: 0, metrics: doc, prefix: 'k' });
    const spend = catalog.find((e) => e.key === 'spend')!.status;
    expect(spend.details).toEqual([
      { label: 'Fake Fleet', value: '$1.65' },
      { label: 'Billing', value: '$28.40' },
    ]);
  });

  it("adds the extension's tokens as `ext-tokens` and never touches the `tokens` card, with or without a trace series", () => {
    const series = [{ target: { agent: 'web', env: 'prod' }, now: { schema: 'trace-series/v1', agent: 'web', env: 'prod', tokens: true, buckets: [{ turns: 3, errors: 0, input_tokens: 10, output_tokens: 5, p95_ms: 100 }] } as never, prior: null }];
    const without = fleetKpiCatalog({ rows: [], servingRows: 1, metrics: merged(), prefix: 'k' });
    const withSeries = fleetKpiCatalog({ rows: [], servingRows: 1, metrics: merged(), series, prefix: 'k' });
    const plain = fleetKpiCatalog({ rows: [], servingRows: 1, series, prefix: 'k' });
    for (const catalog of [without, withSeries]) expect(catalog.find((e) => e.key === 'ext-tokens')!.status).toMatchObject({ title: 'Tokens, 7 days', value: '5,100' });
    expect(withSeries.find((e) => e.key === 'tokens')).toEqual(plain.find((e) => e.key === 'tokens'));
    expect(without.find((e) => e.key === 'tokens')!.status.value).toBe('–');
  });

  it("narrows a team's metrics to the sources its rows hold", () => {
    const doc = merged();
    const fleetRow = servedRows(FAKE_FLEET).find((r) => r.fleet)!;
    expect(metricsInScope(doc, [web])!.metrics.find((m) => m.id === 'spend')!.sources.map((s) => s.label)).toEqual(['Billing']);
    expect(metricsInScope(doc, [fleetRow])!.metrics.find((m) => m.id === 'spend')!.sources.map((s) => s.label)).toEqual(['Fake Fleet']);
    expect(metricsInScope(doc, [{ ...web, agent: 'other', extension: 'else', fleet: 'x' }])).toBeNull();
    // With no extension in the team, Spend is its own, not another team's.
    const scoped = fleetKpiCatalog({ rows: [{ ...web, extension: 'else', fleet: 'x' }], servingRows: 0, metrics: metricsInScope(doc, [{ ...web, extension: 'else', fleet: 'x' }]), prefix: 'k' });
    expect(scoped.find((e) => e.key === 'spend')!.status.title).not.toContain('(7d)');
    expect(scoped.some((e) => e.key === 'ext-tokens')).toBe(false);
  });

  it("reads extension Spend onto Home's All agents table while keeping C5's 5-column layout (no Tokens column)", async () => {
    renderHome(BUILDER_HOME);

    await waitFor(() => expect(text('#acc-home-all-table-row-ivy [data-col="spend"]')).toBe('$1.25'));
    expect(text('#acc-home-all-table-row-web [data-col="spend"]')).toBe('$28.40');
    expect(text('#acc-home-all-table-row-oak [data-col="spend"]')).toBe('–');
    const headers = [...document.querySelectorAll('#acc-home-all-table th')].map((h) => h.textContent);
    expect(headers.some((h) => h?.endsWith('Spend, 7 days'))).toBe(true);
    expect(document.querySelector('#acc-home-all-table [data-col="tokens"]')).toBeNull();
  });

  it("shows only the fleet's share of the spend on its own page", async () => {
    renderHome(fleetGroupPath({ fleet: FLEET_WHERE, target: FAKE_FLEET.target }));
    await waitFor(() => expect(text('#adk-fleet-matrix-card-spend-total')).toBe('$1.65'));
    expect(text('#adk-fleet-matrix-card-spend-breakdown')).toBe('Fake Fleet $1.65');
  });

  it("titles Fleet's spend card with the metric's own label when no source sends a plain spend", async () => {
    const fleet = servedMetrics(FAKE_FLEET);
    const runSpend: MetricsDoc = {
      ...fleet,
      metrics: fleet.metrics.map((m) => (m.id === 'spend' ? { ...m, id: 'run_spend', label: 'Run spend' } : m)),
      rows: fleet.rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k === 'spend' ? 'run_spend' : k, v])) })),
    };
    renderHome(fleetGroupPath({ fleet: FLEET_WHERE, target: FAKE_FLEET.target }), vi.fn(async () => runSpend));

    await waitFor(() => expect(text('#adk-fleet-matrix-card-spend-total')).toBe('$1.65'));
    expect(text('#adk-fleet-matrix-card-spend h3')).toBe('Run spend, 7 days');
  });

  it("says Fleet's spend couldn't be read when the source that sends it failed, never –", async () => {
    const unread = [{ source: FAKE_FLEET.name, label: FAKE_FLEET.label, fleet: FLEET_WHERE, reason: 'its hook took longer than 20s.' }];
    renderHome(fleetGroupPath({ fleet: FLEET_WHERE, target: FAKE_FLEET.target }), vi.fn(async () => ({ schema: 'metrics/v1' as const, window: '7d' as const, metrics: [], rows: [], notes: [], unread })));

    await waitFor(() => expect(text('#adk-fleet-matrix-card-spend-total')).toBe('Couldn’t read'));
    expect(text('#adk-fleet-matrix-card-spend-unread')).toBe(`Couldn’t read ${FAKE_FLEET.label}`);
  });

  it("scopes Fleet health's Spend to the team's rows: a team without the fleet shows no other team's spend", async () => {
    overviewKeyMetricsStore('builder').set(['tokens', 'spend', 'active', 'incidents']);
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(FAKE_FLEET), web] }),
      listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
      getMetrics: async () => merged(),
    });
    const mount = (rows: AgentRow[]) =>
      render(
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter>
            <FleetKeyMetricsSection id="k" rows={rows} />
          </MemoryRouter>
        </PlatformQueryProvider>,
      );
    mount([web]);
    await waitFor(() => expect(text('#k-spend')).toContain('$28.40'));
    expect(text('#k-spend')).toContain('Spend, 7 days');
    cleanup();
    mount([{ ...web, agent: 'solo', extension: 'else', fleet: 'x' }]);
    await waitFor(() => expect(document.getElementById('k-spend')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 300));
    expect(text('#k-spend')).not.toContain('(7d)');
    expect(text('#k-spend')).not.toContain('$30.05');
  });

  it('hosts no extension action verbs on Home (moves them to top-bar dropdowns)', async () => {
    renderHome(BUILDER_HOME, undefined, { listAgentActions: async (agent: string) => servedActions(FAKE_FLEET, agent) });

    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 15_000 });
    expect(within((document.getElementById('acc-home-group-agents') ?? document.getElementById('acc-home-all-table')!.closest('section'))!).queryByRole('button', { name: 'Add an agent' })).toBeNull();
  });

  it('keeps Home as it was when no extension measures anything', async () => {
    renderHome(
      BUILDER_HOME,
      vi.fn(async () => ({ schema: 'metrics/v1' as const, window: '7d' as const, metrics: [], rows: [], notes: [] })),
      {
        getFleetMetrics: async () => ({
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T00:00:00Z',
          end: '2026-11-23T00:00:00Z',
          metrics: [],
          agents: [],
          notes: [],
        }),
      },
    );

    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    expect(document.getElementById('acc-home-kpis-spend')).toBeNull();
    expect(document.querySelector('[data-acc-metric-readout="spend"]')).toBeNull();
    expect(document.querySelector('#acc-home-all-table th[data-col="spend"]')?.textContent).not.toContain('(7d)');
    expect(document.querySelector('#acc-home-all-table [data-col="tokens"]')).toBeNull();
  });
});
