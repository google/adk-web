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
 * A metric card's footer item opens the page its figure opens, narrowed to the item
 * (the figure's view, with the sort or filter selected). Every Manager Home card's rows and bars route to
 * the card's own detail view with one filter that view declares (`HOME_DETAILS[].filters`), and the view narrows by it.
 */
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../../routes.ts';
import type { HubClient } from '../../../../../hub/index.ts';
import { withHubOverrides } from '../../../../../hub/overrides.ts';
import { createFakeFleetHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import type { StatusFooterTarget } from '../../../../../platform/shared/calm/statusFooterRows.tsx';
import { resetAccModeForTests, setAccMode } from '../../../../../platform/shared/mode.ts';
import { overviewKeyMetricsStore, resetKeyMetricsForTests } from '../../../../../platform/shared/keyMetricsStore.ts';
import { ManagerHomeDetailPage } from '../../detail/ManagerHomeDetailPage.tsx';
import { homeDetailOf, type HomeDetailMeta } from '../../../../../platform/fleet/homeDetails.ts';
import { ManagerHomeProvider, useBuildManagerHomeData, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { KeyMetricsGroupBody } from '../KeyMetricsGroup.tsx';
import type { ManagerDomainCardItem } from '../ManagerDomainCardsSection.tsx';
import { buildCostModel } from '../costModel.ts';
import { buildGovernanceModel } from '../governanceModel.ts';
import { buildInventoryCardItems } from '../inventoryModel.ts';
import { useIssuesModel } from '../issuesModel.ts';

import { PlatformQueryProvider } from '../../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
// Read from the active clock so KeyMetricsGroupBody's 7-day kpiWindows() stays populated under clock shifts.
const NOW = Date.now();
const BASE_KEYS = new Set(['app', 'tab', 'view']);

/** The filters a detail view declares (`HOME_DETAILS[].filters`). */
const filtersOf = (view: string | null): readonly string[] => (homeDetailOf(view) as HomeDetailMeta | null)?.filters ?? [];

let cards: ManagerDomainCardItem[] = [];

const CardsProbe: React.FC<{ data: ManagerHomeData; onCards: (items: ManagerDomainCardItem[]) => void }> = ({ data, onCards }) => {
  const issues = useIssuesModel(data);
  const items = [...buildInventoryCardItems(data), ...buildCostModel(data).items, ...issues.items, ...buildGovernanceModel(data).items];
  useEffect(() => onCards(items));
  return null;
};

const ManagerHarness: React.FC<{ children: (data: ManagerHomeData) => React.ReactNode }> = ({ children }) => {
  const data = useBuildManagerHomeData({ openAgent: () => undefined, openAgentIn: () => undefined });
  return <ManagerHomeProvider value={data}>{children(data)}</ManagerHomeProvider>;
};

function renderAt(initial: string, client: HubClient, page: React.ReactNode) {
  testHubClient = client;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[initial]}>
          <Routes>
            <Route path="/fleet" element={page} />
            <Route path="/fleet-detail/:group/:detail" element={<ManagerHomeDetailPage />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

/** A card's footer targets: its chart's bars and points, then its rows. A row naming an agent with no target fails. */
function targetsOf(item: ManagerDomainCardItem): StatusFooterTarget[] {
  const rows = item.status.footer?.rows ?? [];
  expect(rows.filter((r) => r.agent && !r.to).map((r) => `${item.key}: ${r.label}`)).toEqual([]);
  return [...(item.status.footerChart?.points ?? []), ...rows].flatMap((p) => (p.to ? [p.to] : []));
}

/** The view (from the path, as `view`) and the filters of an `href` a footer row or hero link carries. */
function hrefQuery(href: string | null): URLSearchParams {
  const hash = (href ?? '').slice((href ?? '').indexOf('#') + 1);
  const query = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
  const detail = /^\/fleet-detail\/([^/?]+)\/([^/?]+)/.exec(hash);
  if (detail) query.set('view', `${detail[1]}.${detail[2]}`);
  return query;
}

beforeEach(() => {
  window.localStorage.clear();
  resetAccModeForTests();
  resetKeyMetricsForTests();
  setAccMode('manager');
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  cards = [];
});

describe('footer items open the hero view, narrowed (`[footer item drill]`)', () => {
  it('routes every Manager Home section card bar and row to its own detail view with one declared filter', async () => {
    const baseClient = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    const client = withHubOverrides(baseClient, {
      listAgents: async (opts, signal) => {
        const doc = await baseClient.listAgents(opts, signal);
        return {
          ...doc,
          rows: doc.rows.map((r, i) => ({
            ...r,
            model: r.model ?? (i % 4 === 0 ? 'claude-sonnet-4' : 'gemini-2.5-pro'),
            identity: r.identity ?? (r.env === 'prod' && i % 3 === 0 ? '123456789012-compute@developer.gserviceaccount.com' : 'agent-sa@acme-prod.iam.gserviceaccount.com'),
            registered: r.registered ?? (r.state !== 'unlisted'),
          })),
        };
      },
      listSignals: async (query, signal) => {
        const doc = await baseClient.listSignals(query, signal);
        const firstAgent = doc.signals[0]?.agent ?? 'billing_assistant';
        const spike = {
          id: `spend-spike:${firstAgent}`,
          agent: firstAgent,
          env: 'prd',
          category: 'cost' as const,
          kind: 'spend.spike',
          severity: 'high' as const,
          title: '24h spend spike ($48.00 vs $10.00/day avg)',
          reason: 'Last 24 h spend exceeded 3x average.',
          evidence: { metric: 'spend_24h', value: 48, threshold: 30 },
          links: {},
          source: 'spend_spike',
          first_seen: new Date(NOW).toISOString(),
          last_seen: new Date(NOW).toISOString(),
          state: 'open' as const,
          admitted_to_attention: true,
        };
        return {
          ...doc,
          signals: [...doc.signals, spike],
          sources: [...doc.sources, { source: 'spend_spike', category: 'cost' as const, status: 'ready' as const, count: 1 }],
        };
      },
    });
    renderAt(`${ROUTES.DEV_TOOLS_ADK_FLEET}`, client, <ManagerHarness>
        {(data) => (
          <CardsProbe
            data={data}
            onCards={(items) => {
              cards = items;
            }}
          />
        )}
      </ManagerHarness>);
    await waitFor(() => expect(cards.find((c) => c.key === 'security')?.status.footer?.rows.length).toBeGreaterThan(0), {
      timeout: 15_000,
    });

    let narrowed = 0;
    const agentViews = new Set<string>();
    for (const item of cards) {
      if (item.to) {
        for (const to of targetsOf(item)) {
          expect(`${item.key} -> ${to.route}`).toBe(`${item.key} -> ${item.to.route}`);
          const filters = Object.keys(to.query ?? {}).filter((k) => !BASE_KEYS.has(k) && k !== 'focus' && to.query?.[k]);
          if (filters.length > 0) narrowed += 1;
        }
        continue;
      }
      const view = item.view!;
      const declared = filtersOf(view);
      for (const to of targetsOf(item)) {
        expect(`${item.key} -> ${to.route}`).toBe(`${item.key} -> ${ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL}`);
        expect(`${item.key} -> ${to.query?.view}`).toBe(`${item.key} -> ${view}`);
        const filters = Object.keys(to.query ?? {}).filter((k) => !BASE_KEYS.has(k) && to.query?.[k]);
        for (const key of filters) expect(`${view} declares ${key}`).toBe(declared.includes(key) ? `${view} declares ${key}` : 'undeclared');
        if (filters.length > 0) narrowed += 1;
        if (filters.includes('agent')) agentViews.add(view);
      }
    }
    // Population floor: the enterprise sample narrows dozens of bars, agents in Cost, Issues and Governance among them.
    expect(narrowed).toBeGreaterThan(20);
    expect([...agentViews].sort()).toEqual(expect.arrayContaining(['cost.spend', 'cost.spikes', 'governance.identity', 'issues.security']));
  }, 30_000);

  it('opens Key metrics footer rows on the view the figure opens, agent rows included', async () => {
    overviewKeyMetricsStore('manager').set(['tokens', 'spend', 'active', 'errors', 'latency', 'requests']);
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    renderAt(`${ROUTES.DEV_TOOLS_ADK_FLEET}`, client, <ManagerHarness>{() => <KeyMetricsGroupBody />}</ManagerHarness>);
    await waitFor(() => expect(document.querySelectorAll('#acc-manager-home-kpis [data-acc-footer-link]').length).toBeGreaterThan(8), {
      timeout: 15_000,
    });

    let agentRows = 0;
    for (const hero of document.querySelectorAll<HTMLAnchorElement>('#acc-manager-home-kpis [data-acc-status-link]')) {
      const card = hero.closest('li') ?? hero.parentElement!;
      const view = hrefQuery(hero.getAttribute('href')).get('view');
      expect(view).toBeTruthy();
      for (const row of card.querySelectorAll<HTMLAnchorElement>('[data-acc-footer-link]')) {
        const q = hrefQuery(row.getAttribute('href'));
        expect(`${row.textContent} -> ${q.get('view')}`).toBe(`${row.textContent} -> ${view}`);
        const filters = [...q.keys()].filter((k) => !BASE_KEYS.has(k));
        expect(filters).toHaveLength(1);
        expect(filtersOf(view)).toContain(filters[0]);
        if (row.hasAttribute('data-acc-footer-agent')) {
          expect(q.get('agent')).toBe(row.getAttribute('data-acc-footer-agent'));
          agentRows += 1;
        }
      }
    }
    expect(agentRows).toBeGreaterThan(0);
  }, 30_000);

  it('narrows a detail table to the agent a footer item names, shown in the Agent header only while set', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    const rows = (await client.listAgents()).rows;
    const agent = rows.find((r) => r.target !== 'local')!.agent;

    const narrowed = renderAt(`/fleet-detail/cost/spend?agent=${agent}`, client, null);
    await waitFor(() => expect(document.getElementById('acc-detail-cost-spend-table')).toBeTruthy(), { timeout: 15_000 });
    const shown = [...document.querySelectorAll('#acc-detail-cost-spend-table tbody tr')].map((r) => r.id);
    expect(shown).toEqual([`acc-detail-cost-spend-row-${agent}`]);
    const funnel = document.querySelector('#acc-detail-cost-spend-table [data-header-filter="agent"]');
    expect(funnel?.hasAttribute('data-filtered')).toBe(true);
    narrowed.unmount();

    renderAt(`/fleet-detail/cost/spend`, client, null);
    await waitFor(() => expect(document.getElementById('acc-detail-cost-spend-table')).toBeTruthy(), { timeout: 15_000 });
    expect(document.querySelectorAll('#acc-detail-cost-spend-table tbody tr').length).toBeGreaterThan(1);
    expect(document.querySelector('#acc-detail-cost-spend-table [data-header-filter="agent"]')).toBeNull();
  }, 30_000);
});
