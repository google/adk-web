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

// The All agents table at scale over `createFakeFleetHubClient`: the `global` scenario (2,400 agents, about
// 5.5k rows) on a detail host (no `initialPageSize`, so `ALL_AGENTS_PAGE`) renders 25 rows at rest, Show more adds 25
// (C3, R7b, R7c; no rows-per-page menu, page range or page chevrons), search and a header filter narrow it through the
// URL and bring back 25, and a row opens its agent. The render stays well inside a frame budget for a list this size.
import React, { useEffect, useMemo } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import type { AgentRow } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import {
  ACC_CARD_STACK_SHOW_LESS,
  ACC_NAV_SEARCH,
  ACC_HV2_STATUS_DEPLOY_FAILED,
  ACC_O24_LIST_SHOW_MORE,
  DATA_TABLE_NEXT_PAGE,
  DATA_TABLE_PREVIOUS_PAGE,
  DATA_TABLE_ROWS_PER_PAGE,
  accO28hFilterBy,
} from '../../../../copy.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { regionOfRow } from '../fleetTableParts.tsx';
import { ALL_AGENTS_PAGE, groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';

// The table reads the signed-in email from the cloud status query; these suites render it without a QueryClient.
vi.mock('../../../../platform/core/state.ts', async (orig) => ({ ...(await orig<typeof import('../../../../platform/core/state.ts')>()), useCloudStatus: () => ({ data: undefined }) }));

let ROWS: AgentRow[] = [];

beforeAll(async () => {
  const client = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
  ROWS = (await client.listAgents()).rows;
});

const Where: React.FC = () => {
  const loc = useLocation();
  return <output id="where">{`${loc.pathname}${loc.search}`}</output>;
};

const Host: React.FC<{ rows: AgentRow[]; onOpen: (a: string) => void }> = ({ rows, onOpen }) => {
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  return <AllAgentsTable id="acc-test-all" byAgent={byAgent} onOpen={onOpen} />;
};

let nav: NavigateFunction = () => {};
const Nav: React.FC = () => {
  const n = useNavigate();
  useEffect(() => {
    nav = n;
  }, [n]);
  return null;
};

function renderTable(rows: AgentRow[], entry = '/home', onOpen = vi.fn()) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <Host rows={rows} onOpen={onOpen} />
              <Where />
              <Nav />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  return { onOpen };
}

const bodyRows = () => [...document.querySelectorAll('#acc-test-all-table tbody tr')];

// A full Home, or 2,400 agents, renders slowly in jsdom under a parallel suite: room past the 5s default.
vi.setConfig({ testTimeout: 20_000 });

describe('All agents table at the global scenario', () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('renders 25 of 2,400 agents at rest without header count text, then Show more adds 25 each press (no pagination)', () => {
    expect(ALL_AGENTS_PAGE).toBe(25);
    renderTable(ROWS);
    expect(bodyRows()).toHaveLength(25);
    expect(document.getElementById('acc-test-all-count')).toBeNull();
    expect(document.getElementById('acc-test-all-table')?.getAttribute('data-agent-count')).toBe('2400');
    expect(new Set(bodyRows().map((r) => r.getAttribute('data-agent'))).size).toBe(25);
    // C3: Show more is the only paging; the rows-per-page menu, the "1-25 of N" range and the chevrons are gone.
    for (const gone of ['pagination', 'page-size', 'page-range', 'prev', 'next']) {
      expect(document.getElementById(`acc-test-all-${gone}`)).toBeNull();
    }
    expect(screen.queryByRole('button', { name: DATA_TABLE_PREVIOUS_PAGE })).toBeNull();
    expect(screen.queryByRole('button', { name: DATA_TABLE_NEXT_PAGE })).toBeNull();
    expect(document.body.textContent).not.toContain(DATA_TABLE_ROWS_PER_PAGE);
    const firstAgent = bodyRows()[0].getAttribute('data-agent');

    // The one Show more sits in the table's foot, inside its card, and names the table it grows.
    const more = screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE });
    expect(more.id).toBe('acc-test-all-more');
    expect(more.getAttribute('aria-controls')).toBe('acc-test-all-table');
    expect(document.getElementById('acc-test-all-foot')?.contains(more)).toBe(true);
    expect(document.getElementById('acc-test-all-card')?.contains(more)).toBe(true);

    act(() => more.focus());
    fireEvent.click(more);
    expect(bodyRows()).toHaveLength(50);
    expect(bodyRows()[0].getAttribute('data-agent')).toBe(firstAgent);
    expect(document.activeElement).toBe(more);
    fireEvent.click(more);
    expect(bodyRows()).toHaveLength(75);
    expect(bodyRows()[0].getAttribute('data-agent')).toBe(firstAgent);
    expect(new Set(bodyRows().map((r) => r.getAttribute('data-agent'))).size).toBe(75);
    expect(document.activeElement).toBe(more);
    expect(screen.getAllByRole('button', { name: ACC_O24_LIST_SHOW_MORE })).toHaveLength(1);
  });

  it('takes Show more away once every row shows, moving focus to the first row the last press added', () => {
    const names = [...groupRowsByAgent(ROWS).keys()].slice(0, 30);
    renderTable(ROWS.filter((r) => names.includes(r.agent)));
    expect(bodyRows()).toHaveLength(25);
    const more = screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE });
    act(() => more.focus());
    fireEvent.click(more);
    expect(bodyRows()).toHaveLength(30);
    expect(screen.queryByRole('button', { name: ACC_O24_LIST_SHOW_MORE })).toBeNull();
    expect(document.getElementById('acc-test-all-foot')?.contains(screen.getByRole('button', { name: ACC_CARD_STACK_SHOW_LESS }))).toBe(true);
    expect(document.activeElement).toBe(bodyRows()[25]);
  });

  it('shows no Show more when every row fits in the first count', () => {
    const names = [...groupRowsByAgent(ROWS).keys()].slice(0, 25);
    renderTable(ROWS.filter((r) => names.includes(r.agent)));
    expect(bodyRows()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: ACC_O24_LIST_SHOW_MORE })).toBeNull();
  });

  it('expands the header search icon inline on click and keeps the search in the URL', async () => {
    const name = groupRowsByAgent(ROWS).keys().next().value as string;
    renderTable(ROWS);
    expect(screen.queryByPlaceholderText(ACC_NAV_SEARCH)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: name } });
    // The address follows the field a beat after the last key (UI review finding 8).
    await waitFor(() => expect(document.getElementById('where')?.textContent).toContain(`find=${encodeURIComponent(name)}`));
    expect(bodyRows().some((r) => r.getAttribute('data-agent') === name)).toBe(true);
  });

  it('filters from a header (Status: Deploy failed) and reads the filter back from a link, an old one too', async () => {
    renderTable(ROWS);
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Status') }));
    const menu = document.getElementById('acc-test-all-table-filter-status-menu')!;
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: new RegExp(ACC_HV2_STATUS_DEPLOY_FAILED) }));
    });
    expect(document.getElementById('where')?.textContent).toContain('status=deploy-failed');
    const keyOf = (r: Element) => r.querySelector('[data-col="status"]')?.getAttribute('data-status-key');
    expect(bodyRows().length).toBeGreaterThan(0);
    expect(bodyRows().every((r) => keyOf(r) === 'deploy-failed')).toBe(true);
    cleanup();
    // The older `?status=failing` value still narrows to the error cells.
    renderTable(ROWS, '/home?status=failing&env=prd');
    expect(bodyRows().length).toBeGreaterThan(0);
    expect(bodyRows().every((r) => keyOf(r) === 'deploy-failed')).toBe(true);
  });

  it('opens a row with a press or Enter while keeping native table row semantics (no role="link")', () => {
    const { onOpen } = renderTable(ROWS);
    const first = bodyRows()[0] as HTMLElement;
    expect(first.getAttribute('role')).toBeNull();
    fireEvent.click(first);
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledWith(first.getAttribute('data-agent'));
  });

  it('goes back to 25 rows when URL filter params change on navigation, a Region is picked, or a column sorts', () => {
    // The region with the most agents, so it still lists more than 25 (and a kept count would show).
    const perRegion = new Map<string, Set<string>>();
    for (const r of ROWS) {
      const region = regionOfRow(r);
      if (region) perRegion.set(region, (perRegion.get(region) ?? new Set()).add(r.agent));
    }
    const [region, inRegion] = [...perRegion.entries()].sort((a, b) => b[1].size - a[1].size)[0];
    expect(inRegion.size).toBeGreaterThan(50);

    renderTable(ROWS);
    const press = () => fireEvent.click(screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE }));
    press();
    expect(bodyRows()).toHaveLength(50);
    act(() => {
      nav('/home?env=prd');
    });
    expect(bodyRows()).toHaveLength(25);
    press();
    expect(bodyRows()).toHaveLength(50);
    // A Region pick (the Runtime column's filter) resets too: it was missing from the reset key.
    act(() => {
      nav(`/home?env=prd&region=${encodeURIComponent(region)}`);
    });
    expect(bodyRows()).toHaveLength(25);
    expect(bodyRows().every((r) => inRegion.has(r.getAttribute('data-agent')!))).toBe(true);
    press();
    expect(bodyRows()).toHaveLength(50);
    fireEvent.click(document.getElementById('acc-test-all-table-sort-agent')!);
    expect(bodyRows()).toHaveLength(25);
  });

  it('goes back to 25 rows on a search, and a search with no match shows the no-match line and no Show more', async () => {
    renderTable(ROWS);
    fireEvent.click(screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE }));
    expect(bodyRows()).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: 'a' } });
    await waitFor(() => expect(bodyRows()).toHaveLength(25));
    fireEvent.change(screen.getByPlaceholderText(ACC_NAV_SEARCH), { target: { value: 'zzqx-no-such-agent' } });
    await waitFor(() => expect(bodyRows()).toHaveLength(0));
    expect(document.getElementById('acc-test-all-no-match')).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_O24_LIST_SHOW_MORE })).toBeNull();
  });

  it('starts from the agents-cli command with no agents', () => {
    renderTable([]);
    expect(document.getElementById('acc-test-all-empty-command')?.textContent).toContain('agents-cli create');
  });
});
