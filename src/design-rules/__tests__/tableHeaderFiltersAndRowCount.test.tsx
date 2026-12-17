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

// Guards `[table header filters only]` (`rules/table-treatment.md` rule 2) and `[table row count]`
// (`rules/table-treatment.md` rule 1, `rules/section-count.md` rules 3 & 6):
// 1. Every filter for a table lives in the column header it filters (`TableColumn.filter` / `HeaderFilter` /
//    `FleetFilterHead`). Never place a filter toggle (such as "Show unregistered (N)"), chip bar, or quick-filter
//    button in a table header.
// 2. The count shown in a table header simply shows the number of rows currently in the table (including unregistered
//    rows and following active column filters and search; 0 draws nothing).
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import type { AgentRow } from '../../hub/types.ts';
import { createFakeHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { groupRowsByAgent } from '../../platform/fleet/allAgentsModel.ts';
import { setAccMode } from '../../platform/shared/mode.ts';
import { resetHomeGroupStores } from '../../platform/fleet/homeGroupStores.ts';
import { resetAttentionDone } from '../../platform/fleet/attentionDone.ts';
import { resetAllStoredStates } from '../../platform/storage/index.ts';
import { ROUTES } from '../../routes.ts';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import { Table } from '../../sdk/patterns/table/Table.tsx';
import { tableTreatment } from '../../sdk/patterns/table/treatment.ts';
import { TableDemo } from '../../sdk/gallery/demos/table.demo.tsx';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { AllAgentsTable } from '../../features/fleet/tables/AllAgentsTable.tsx';
import { UnifiedHome } from '../../features/home/UnifiedHome.tsx';
import {
  ACC_HV2_STATUS_UNLISTED,
  SDK_DEMO_TABLE_COL_AGENT,
  SDK_DEMO_TABLE_SECTION,
  SDK_DEMO_TABLE_STATUS_FAILED,
  SDK_TABLE_COUNT_MISMATCH,
  accO28hFilterBy,
} from '../../copy.ts';
import { PRODUCT_ROOTS, SRC, readSource, sourceFiles } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

const row = (agent: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({
    agent,
    target: 'cloud_run',
    where: 'acme / us-central1',
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view'],
    stage: 'Prod',
    ...extra,
  }) as AgentRow;

const MIXED_ROWS: AgentRow[] = [
  row('billing'),
  row('support'),
  row('stray-cr', {
    state: 'unlisted',
    state_kind: 'unlisted',
    url: 'projects/acme/locations/us-central1/services/stray-cr',
  }),
  row('stray-ae', {
    target: 'agent_runtime',
    state: 'unlisted',
    state_kind: 'unlisted',
    url: 'projects/acme/locations/us-central1/reasoningEngines/42',
  }),
];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAllStoredStates();
  clearAgentsListCache();
  resetHomeGroupStores();
  resetAttentionDone();
  setAccMode('builder');
  setSdkStrict(false);
});

afterEach(() => {
  cleanup();
  setSdkStrict(false);
  vi.restoreAllMocks();
});

describe('[table header filters only] every table filter lives in its column header', () => {
  it('passes tableTreatment on SDK TableDemo and fails if a filter toggle is injected into the table header', () => {
    render(
      <ThemeProvider>
        <TableDemo />
      </ThemeProvider>,
    );
    const clean = checkTreatment(document.body, tableTreatment);
    expect(clean.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);

    // Mutation proof: injecting a filter toggle button into the table header fails the SDK contract.
    const header = document.getElementById('sdk-demo-table-header')!;
    const rogue = document.createElement('button');
    rogue.type = 'button';
    rogue.setAttribute('aria-pressed', 'false');
    rogue.setAttribute('data-unregistered-toggle', '');
    header.appendChild(rogue);

    const broken = checkTreatment(document.body, tableTreatment);
    expect(broken.passed).toBe(false);
    expect(broken.failures.map((f) => f.id)).toContain('table/header/id');
  });

  it('no product table source file renders a Show unregistered toggle or HeaderEndControl', () => {
    const tableFiles = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ }).filter(
      (f) => !/__tests__/.test(f.abs) && /<table[\s>]|<TableSection\b|<Table\b/.test(readSource(f.abs)),
    );
    expect(tableFiles.length).toBeGreaterThanOrEqual(20);

    const offenders = tableFiles
      .filter((f) => /data-unregistered-toggle|accShowUnregisteredLabel|<HeaderEndControl\b/.test(f.text))
      .map((f) => rel(f.abs));
    expect(offenders, 'table files must filter through column headers, never header toggle buttons').toEqual([]);
  });

  it('AllAgentsTable shows all agents with no Show unregistered button and filters Unregistered via the Status column header', async () => {
    render(
      <ThemeProvider>
        <PlatformQueryProvider queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-guard-agents" byAgent={groupRowsByAgent(MIXED_ROWS)} onOpen={vi.fn()} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    expect(document.querySelector('[data-unregistered-toggle]')).toBeNull();
    expect(screen.queryByRole('button', { name: /show unregistered/i })).toBeNull();

    const visibleAgents = () =>
      [...document.querySelectorAll('#acc-guard-agents-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(visibleAgents()).toEqual(['billing', 'support', 'stray-ae', 'stray-cr']);

    // Filter via the Status column header to Unregistered.
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Status') }));
    const menu = document.getElementById('acc-guard-agents-table-filter-status-menu')!;
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: new RegExp(ACC_HV2_STATUS_UNLISTED) }));
    });
    expect(visibleAgents()).toEqual(['stray-ae', 'stray-cr']);
  });
});

describe('[table row count] the number in a table header simply shows the rows in the table', () => {
  it('SDK Table defaults its header count to rows.length, updates on filter, and catches stale pre-filter counts', async () => {
    render(
      <ThemeProvider>
        <TableDemo />
      </ThemeProvider>,
    );
    const countText = () => document.querySelector('#sdk-demo-table-count [aria-hidden="true"]')?.textContent;
    expect(countText()).toBe('5');

    // Filtering via the Status column header updates the header count to match the table rows.
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Status') }));
    const menu = await screen.findByRole('menu');
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: new RegExp(SDK_DEMO_TABLE_STATUS_FAILED) }));
    });
    expect(document.querySelectorAll('#sdk-demo-table-table tbody tr')).toHaveLength(1);
    expect(countText()).toBe('1');
    expect(checkTreatment(document.body, tableTreatment).failures).toEqual([]);
    cleanup();

    // Mutation proof 1: strict mode rejects an explicit count that disagrees with rows.length.
    setSdkStrict(true);
    expect(() =>
      render(
        <Table
          id="sdk-mismatch"
          title={SDK_DEMO_TABLE_SECTION}
          count={5}
          columns={[{ key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r }]}
          rows={['alpha']}
          rowKey={(r) => r}
          resize={false}
        />,
      ),
    ).toThrow(SDK_TABLE_COUNT_MISMATCH);
    setSdkStrict(false);
    cleanup();

    // Mutation proof 2: even outside strict mode, tableTreatment fails when the header count disagrees with rows.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <Table
        id="sdk-stale-count"
        title={SDK_DEMO_TABLE_SECTION}
        count={5}
        columns={[{ key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r }]}
        rows={['alpha']}
        rowKey={(r) => r}
        resize={false}
      />,
    );
    const broken = checkTreatment(document.body, tableTreatment);
    expect(broken.passed).toBe(false);
    expect(broken.failures.map((f) => f.id)).toContain('table/header/id');
    warn.mockRestore();
  });

  it('Builder Home Agents header count matches all rows in the table and follows column header filters and search', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: MIXED_ROWS }),
    });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`${ROUTES.DEV_TOOLS_ADK_HOME}?view=agents`]}>
            <Routes>
              <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    const countText = () => document.querySelector('#acc-home-group-agents-count [aria-hidden="true"]')?.textContent ?? null;
    const rowCount = () => document.querySelectorAll('#acc-home-all-table tbody tr').length;

    // Unfiltered: all 4 rows (2 registered + 2 unregistered) are in the table and the header says 4.
    // Builder Home's Agents table omits the duplicate inline search icon (Home has the hero/bar Search field).
    expect(document.querySelector('[data-unregistered-toggle]')).toBeNull();
    expect(document.getElementById('acc-home-all-search-toggle')).toBeNull();
    expect(rowCount()).toBe(4);
    expect(countText()).toBe('4');

    // Filter Status -> Unregistered via the column header: 2 rows in table, header updates to 2.
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Status') }));
    const statusMenu = document.getElementById('acc-home-all-table-filter-status-menu')!;
    await act(async () => {
      fireEvent.click(within(statusMenu).getByRole('menuitemcheckbox', { name: new RegExp(ACC_HV2_STATUS_UNLISTED) }));
    });
    await waitFor(() => expect(rowCount()).toBe(2));
    expect(countText()).toBe('2');

    // Narrow further with Runtime -> Cloud Run: 1 row in table, header updates to 1.
    fireEvent.click(screen.getByRole('button', { name: accO28hFilterBy('Runtime') }));
    const runtimeMenu = document.getElementById('acc-home-all-table-filter-runtime-menu')!;
    await act(async () => {
      fireEvent.click(within(runtimeMenu).getByRole('menuitemcheckbox', { name: /Cloud Run/ }));
    });
    await waitFor(() => expect(rowCount()).toBe(1));
    expect(countText()).toBe('1');

    // Filters with 0 matches (?find= with no match): 0 rows in table, header count draws nothing, and Clear restores 4.
    cleanup();
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`${ROUTES.DEV_TOOLS_ADK_HOME}?view=agents&find=no-such-agent-xyz`]}>
            <Routes>
              <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    await waitFor(() => expect(rowCount()).toBe(0));
    expect(countText()).toBeNull();

    // Clear restores all 4 rows and header count 4.
    fireEvent.click(document.getElementById('acc-home-all-clear')!);
    await waitFor(() => expect(rowCount()).toBe(4));
    expect(countText()).toBe('4');
  });
});
