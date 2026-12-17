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

// The Agents table on a view pages the product's way: 10 rows at
// first, a centred Show more in the table's foot under them, each press adds 10 with the first row kept and focus on
// Show more, and a search, a column filter or a sort brings back 10. No rows-per-page menu, page range or chevrons. On
// Home's Builder tab, the section's count stays the unfiltered total after Show more.
import React, { useEffect, useMemo } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache } from '../../../../hub/agentsList.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import { resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';
import { clearViewLayout, resetViewLayoutStoresForTests } from '../../../../platform/views/index.ts';
import { setAccMode } from '../../../../platform/shared/mode.ts';
import { resetAttentionDone } from '../../../../platform/fleet/attentionDone.ts';
import {
  ACC_CARD_STACK_SHOW_LESS,
  ACC_HV2_STATUS_DEPLOY_FAILED,
  ACC_NAV_SEARCH,
  ACC_O24_LIST_SHOW_MORE,
  DATA_TABLE_NEXT_PAGE,
  DATA_TABLE_PREVIOUS_PAGE,
  DATA_TABLE_ROWS_PER_PAGE,
  accO28hFilterBy,
} from '../../../../copy.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { UnifiedHome } from '../../../home/UnifiedHome.tsx';

// The table reads the signed-in email from the cloud status query; the view-host suite renders it without a QueryClient.
vi.mock('../../../../platform/core/state.ts', async (orig) => ({
  ...(await orig<typeof import('../../../../platform/core/state.ts')>()),
  useCloudStatus: () => ({ data: undefined }),
}));

// A full Home, or 2,400 agents, renders slowly in jsdom under a parallel suite: room past the 5s default.
vi.setConfig({ testTimeout: 30_000 });

let ROWS: AgentRow[] = [];
beforeAll(async () => {
  ROWS = (await createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) }).listAgents()).rows;
});

let nav: NavigateFunction = () => {};
const Nav: React.FC = () => {
  const n = useNavigate();
  useEffect(() => {
    nav = n;
  }, [n]);
  return null;
};

/** A view's Agents section passes `initialPageSize={10}` (`OperationalBlock.tsx` `EngagedAgentsTable`). */
const ViewHost: React.FC<{ rows: AgentRow[] }> = ({ rows }) => {
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  return <AllAgentsTable id="acc-view-all" byAgent={byAgent} onOpen={() => {}} initialPageSize={10} />;
};

function renderView(rows: AgentRow[] = ROWS) {
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <ViewHost rows={rows} />
              <Nav />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const rowsOf = (table: string) => [...document.querySelectorAll(`#${table} tbody tr`)];
const agentOf = (r: Element) => r.getAttribute('data-agent');
const showMore = () => screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE });
const showLess = () => screen.getByRole('button', { name: ACC_CARD_STACK_SHOW_LESS });
const noShowMore = () => expect(screen.queryByRole('button', { name: ACC_O24_LIST_SHOW_MORE })).toBeNull();

describe('Agents table on a view: 10 rows, then Show more adds 10', () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('shows 10 rows and one centred Show more under them, with no rows-per-page menu, page range or chevrons', () => {
    renderView();
    expect(rowsOf('acc-view-all-table')).toHaveLength(10);
    const more = showMore();
    // Centred in the table's foot (`TableFoot`'s action slot), inside the table's card, right after the rows.
    const foot = document.getElementById('acc-view-all-foot')!;
    expect(foot.hasAttribute('data-acc-table-foot')).toBe(true);
    expect(more.parentElement?.className).toContain('justify-center');
    expect(more.closest('.col-start-2')?.className).toContain('justify-center');
    expect(document.getElementById('acc-view-all-card')?.contains(foot)).toBe(true);
    const table = document.getElementById('acc-view-all-table')!;
    expect(table.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(more.getAttribute('aria-controls')).toBe('acc-view-all-table');
    // Shared progressive pagination controls in the table's footer (`Show more` then quiet `Show less`).
    expect(more.getAttribute('data-sdk-part')).toBe('progressive-show-more');
    expect(more.querySelector('span')?.textContent).toBe(ACC_O24_LIST_SHOW_MORE);
    expect(more.querySelector('[aria-hidden]')?.textContent).toBe('expand_more');
    // C3: Show more is the only paging.
    expect(document.body.textContent).not.toContain(DATA_TABLE_ROWS_PER_PAGE);
    expect(document.body.textContent).not.toMatch(/\b1-10 of\b/);
    expect(screen.queryByRole('button', { name: DATA_TABLE_PREVIOUS_PAGE })).toBeNull();
    expect(screen.queryByRole('button', { name: DATA_TABLE_NEXT_PAGE })).toBeNull();
    expect(foot.querySelector('[role="combobox"], [aria-haspopup="listbox"]')).toBeNull();
  });

  it('adds 10 rows on each press (20, then 30), keeps the first row, and keeps focus on Show more', () => {
    renderView();
    const first = agentOf(rowsOf('acc-view-all-table')[0]);
    const firstTen = rowsOf('acc-view-all-table').map(agentOf);
    const more = showMore();
    act(() => more.focus());
    fireEvent.click(more);
    expect(rowsOf('acc-view-all-table')).toHaveLength(20);
    expect(rowsOf('acc-view-all-table').slice(0, 10).map(agentOf)).toEqual(firstTen);
    expect(document.activeElement).toBe(more);
    fireEvent.click(more);
    expect(rowsOf('acc-view-all-table')).toHaveLength(30);
    expect(agentOf(rowsOf('acc-view-all-table')[0])).toBe(first);
    expect(new Set(rowsOf('acc-view-all-table').map(agentOf)).size).toBe(30);
    expect(document.activeElement).toBe(more);
    // The table's own total does not change with what shows.
    expect(document.getElementById('acc-view-all-table')?.getAttribute('data-agent-count')).toBe('2400');
  });

  it('swaps Show more for quiet Show less once every row shows, moving focus to the first added row, and Show less collapses back to 10', () => {
    const names = [...groupRowsByAgent(ROWS).keys()].slice(0, 15);
    renderView(ROWS.filter((r) => names.includes(r.agent)));
    expect(rowsOf('acc-view-all-table')).toHaveLength(10);
    const more = showMore();
    act(() => more.focus());
    fireEvent.click(more);
    expect(rowsOf('acc-view-all-table')).toHaveLength(15);
    noShowMore();
    expect(document.activeElement).toBe(rowsOf('acc-view-all-table')[10]);
    const less = showLess();
    expect(less.getAttribute('data-sdk-part')).toBe('progressive-show-less');
    fireEvent.click(less);
    expect(rowsOf('acc-view-all-table')).toHaveLength(10);
    expect(document.activeElement).toBe(showMore());
  });

  it('brings back 10 rows on a search; a search with no match shows the no-match line and no Show more', async () => {
    renderView();
    fireEvent.click(showMore());
    expect(rowsOf('acc-view-all-table')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    // The search writes the address a beat after the last key (UI review finding 8), so the rows follow then.
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: 'a' } });
    await waitFor(() => expect(rowsOf('acc-view-all-table')).toHaveLength(10));
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: 'zzqx-no-such-agent' } });
    await waitFor(() => expect(rowsOf('acc-view-all-table')).toHaveLength(0));
    expect(document.getElementById('acc-view-all-no-match')).toBeTruthy();
    noShowMore();
    // Clearing the search is one more change: 10 rows, never the count shown before the search.
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: '' } });
    await waitFor(() => expect(rowsOf('acc-view-all-table')).toHaveLength(10));
  });

  it('brings back 10 rows on a column filter and on a sort', async () => {
    renderView();
    fireEvent.click(showMore());
    fireEvent.click(showMore());
    expect(rowsOf('acc-view-all-table')).toHaveLength(30);
    fireEvent.click(document.getElementById('acc-view-all-table-sort-agent')!);
    expect(rowsOf('acc-view-all-table')).toHaveLength(10);
    fireEvent.click(showMore());
    expect(rowsOf('acc-view-all-table')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Status') }));
    const menu = document.getElementById('acc-view-all-table-filter-status-menu')!;
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: new RegExp(ACC_HV2_STATUS_DEPLOY_FAILED) }));
    });
    const left = rowsOf('acc-view-all-table').length;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(10);
    // A URL filter from a link (navigation) resets as well.
    act(() => nav('/home'));
    fireEvent.click(showMore());
    expect(rowsOf('acc-view-all-table')).toHaveLength(20);
    act(() => nav('/home?env=prd'));
    expect(rowsOf('acc-view-all-table')).toHaveLength(10);
  });
});

describe("Home's Builder tab: Agents takes 10 rows and Show more, and its count stays the total", () => {
  const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;
  beforeEach(() => {
    clearAgentsListCache();
    resetAttentionDone();
    resetHomeGroupStores();
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetViewLayoutStoresForTests();
    setAccMode('builder');
  });
  afterEach(() => {
    cleanup();
    resetHomeGroupStores();
    clearViewLayout('agents');
  });

  it('shows 10 rows, adds 10 per press, and keeps the Agents count at the unfiltered total', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={[`${HOME}?view=agents`]}>
            <Routes>
              <Route path={HOME} element={<UnifiedHome />} />
              <Route path="*" element={<p>navigated</p>} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 20_000 });
    const figure = () => document.querySelector('#acc-home-group-agents-count [aria-hidden="true"]')?.textContent;
    // The sample fleet (`/sample/`, the enterprise scenario): 360 agents.
    await waitFor(() => expect(figure()).toBe('360'), { timeout: 20_000 });
    const total = Number(document.getElementById('acc-home-all-table')?.getAttribute('data-agent-count'));
    expect(total).toBe(360);
    expect(rowsOf('acc-home-all-table')).toHaveLength(10);
    const more = document.getElementById('acc-home-all-more')!;
    expect(more.querySelector('span')?.textContent).toBe(ACC_O24_LIST_SHOW_MORE);
    fireEvent.click(more);
    expect(rowsOf('acc-home-all-table')).toHaveLength(20);
    fireEvent.click(more);
    expect(rowsOf('acc-home-all-table')).toHaveLength(30);
    expect(figure()).toBe('360');
  });
});
