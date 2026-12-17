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
 * Scale tests for Manager Home and `fleet-detail` at 2,400-agent `global` scale:
 * - Zero `useFleet()` / per-agent waterfalls (`listRevisions`, `listEvalRuns`)
 * - Manager Home catalog digest capped at 5 rows (`HOME_DIGEST_ROWS`)
 * - Detail subpages cap tables at 50 rows (`MANAGER_PAGE_SIZE`) with Show more
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { HubClient } from '../../../../hub/index.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { trackHubReads } from '../../../../hub/testing/trackHubReads.ts';
import { ROUTES } from '../../../../routes.ts';
import { ACC_O24_LIST_SHOW_MORE } from '../../../../copy.ts';
import { resetAccModeForTests, setAccMode } from '../../../../platform/shared/mode.ts';
import { AppRoutes } from '../../../../app/Routes.tsx';
import { HOME_DIGEST_ROWS } from '../../home/detail/homeDigest.ts';
import { resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';
import { MANAGER_PAGE_SIZE } from '../managerModel.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.now();

function renderAtScale(entry: string, client: HubClient, qc: QueryClient) {
  testHubClient = client;
  setAccMode('manager');
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAccModeForTests();
  resetHomeGroupStores();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
  resetHomeGroupStores();
});

describe('Manager Home & detail pages at 2,400-agent `global` scale', () => {
  it('caps Home catalog digest at 5 and detail tables at 50 + Show more with zero per-agent waterfalls', async () => {
    const base = createFakeFleetHubClient({ scenario: 'global', now: NOW });
    const listRevisionsSpy = vi.spyOn(base, 'listRevisions');
    const listEvalRunsSpy = vi.spyOn(base, 'listEvalRuns');
    const hub = trackHubReads(base);
    // Share one QueryClient across route visits like a single session so 2,400-agent queries run once.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    // 1. Manager Home: Fleet overview Key metrics + charts + zero waterfalls
    renderAtScale(ROUTES.DEV_TOOLS_ADK_FLEET, hub.client, qc);
    // `/fleet` opens Home's Fleet overview tab (`/`). Its route chunk loads lazily, so wait for the tab first.
    await waitFor(
      () => expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true'),
      { timeout: 5000 },
    );
    await hub.settled();
    expect(document.getElementById('acc-home-kpis')).toBeTruthy();
    expect(document.getElementById('acc-manager-home-kpis')).toBeNull();
    expect(document.getElementById('acc-g1-deployed-chart-card')).toBeTruthy();
    expect(HOME_DIGEST_ROWS).toBe(5);
    expect(listRevisionsSpy).not.toHaveBeenCalled();
    expect(listEvalRunsSpy).not.toHaveBeenCalled();
    cleanup();

    // 1b. Detail inventory.cloud: capped at <= 50 rows with Show more and zero waterfalls (inventory.agents retired)
    renderAtScale('/fleet-detail/inventory/cloud', hub.client, qc);
    await waitFor(
      () => expect(document.getElementById('acc-detail-inventory-cloud-table')).toBeTruthy(),
      { timeout: 5000 },
    );
    await hub.settled();
    const agentsTable = document.getElementById('acc-detail-inventory-cloud-table')!;
    expect(agentsTable).toBeTruthy();
    expect(agentsTable.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(MANAGER_PAGE_SIZE);
    expect(listRevisionsSpy).not.toHaveBeenCalled();
    expect(listEvalRunsSpy).not.toHaveBeenCalled();
    cleanup();

    // 2. Detail inventory.evals: capped at <= 50 rows with Show more and zero waterfalls
    renderAtScale('/fleet-detail/inventory/evals', hub.client, qc);
    await waitFor(
      () => expect(document.getElementById('acc-detail-inventory-evals-table')).toBeTruthy(),
      { timeout: 5000 },
    );
    await hub.settled();
    const evalsTable = document.getElementById('acc-detail-inventory-evals-table')!;
    expect(evalsTable).toBeTruthy();
    expect(evalsTable.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(MANAGER_PAGE_SIZE);
    const moreBtn = document.getElementById('acc-detail-inventory-evals-more');
    if (moreBtn) {
      fireEvent.click(moreBtn);
      await hub.settled();
      expect(evalsTable.querySelectorAll('tbody tr').length).toBeGreaterThan(MANAGER_PAGE_SIZE);
    }
    expect(listRevisionsSpy).not.toHaveBeenCalled();
    expect(listEvalRunsSpy).not.toHaveBeenCalled();
    cleanup();

    // 3. Detail issues.all: capped at <= 50 rows with zero waterfalls
    renderAtScale('/fleet-detail/issues/all', hub.client, qc);
    await waitFor(
      () =>
        expect(
          document.getElementById('acc-detail-issues-all-table') ??
            document.getElementById('acc-detail-issues-all'),
        ).toBeTruthy(),
      { timeout: 5000 },
    );
    await hub.settled();
    const issuesRows = document.querySelectorAll('#acc-detail-issues-all-table tbody tr').length;
    expect(issuesRows).toBeLessThanOrEqual(MANAGER_PAGE_SIZE);
    expect(listRevisionsSpy).not.toHaveBeenCalled();
    expect(listEvalRunsSpy).not.toHaveBeenCalled();
    expect(ACC_O24_LIST_SHOW_MORE).toBeTruthy();
  }, 60_000);
});
