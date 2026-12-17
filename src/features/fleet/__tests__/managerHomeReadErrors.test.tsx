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

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import type { AgentRow, EvalRunSummaryDoc, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { FleetPage } from '../FleetPage.tsx';
import { UnifiedHome } from '../../home/UnifiedHome.tsx';
import { ManagerHomeDetailPage } from '../home/detail/ManagerHomeDetailPage.tsx';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.setConfig({ testTimeout: 20_000 });

const ROWS: AgentRow[] = [
  {
    agent: 'billing_assistant',
    env: 'prd',
    stage: 'Prod',
    target: 'cloud_run',
    where: 'acme-prod / us-central1',
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view'],
  },
];

function renderManagerRoute(path: string, client: HubClient) {
  testHubClient = client;
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {/* `/fleet` opens Home's Manager tab (`/?view=manager`). */}
          <Route path="/fleet" element={<FleetPage />} />
          <Route path="/" element={<UnifiedHome />} />
          <Route path="/fleet-detail/:group/:detail" element={<ManagerHomeDetailPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

describe('Manager Home read errors', () => {
  beforeEach(() => {
    clearAgentsListCache();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    testHubClient = undefined;
  });

  it('shows an inline ErrorState with Refresh on Manager Home when fleetMetrics, signals, sources, or eval summaries fail', async () => {
    let failMetrics = true;
    let failSignals = true;
    let failSources = true;
    let failEvals = true;

    const getFleetMetrics = vi.fn(async () => {
      if (failMetrics) throw new Error('fleet metrics 503');
      return {
        schema: 'fleet-metrics/v1' as const,
        range: '7d' as const,
        start: '2026-11-01T00:00:00Z',
        end: '2026-11-08T00:00:00Z',
        metrics: [],
        agents: [],
        notes: [],
      };
    });
    const listSignals = vi.fn(async () => {
      if (failSignals) throw new Error('signals 502');
      return { schema: 'signals/v1' as const, signals: [], sources: [], notes: [] };
    });
    const listSources = vi.fn(async () => {
      if (failSources) throw new Error('sources 500');
      return { schema: 'source-status/v1' as const, sources: [], notes: [] };
    });
    const summarizeEvalRuns = vi.fn(async () => {
      if (failEvals) throw new Error('eval summary 504');
      return { schema: 'eval-runs-summary/v1' as const, agents: [], errors: [] };
    });

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
      getFleetMetrics,
      listSignals,
      listSources,
      summarizeEvalRuns,
    });

    renderManagerRoute('/fleet', client);

    const alert = await waitFor(() => {
      const el = document.getElementById('acc-fleet-read-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.getAttribute('data-sdk-variant')).toBe('inline');
    expect(alert.textContent).toContain('fleet metrics');
    expect(alert.textContent).toContain('signals');
    expect(alert.textContent).toContain('data sources');
    expect(alert.textContent).toContain('eval summaries');

    failMetrics = false;
    failSignals = false;
    failSources = false;
    failEvals = false;

    fireEvent.click(document.getElementById('acc-fleet-read-error-retry')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-read-error')).toBeNull());
    expect(getFleetMetrics.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(listSignals.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(listSources.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(summarizeEvalRuns.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows ErrorState with Refresh on Inventory evals and below-baseline detail pages when summarizeEvalRuns fails', async () => {
    let failEvals = true;
    const summarizeEvalRuns = vi.fn(async () => {
      if (failEvals) throw new Error('eval summary timeout');
      return {
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: [
          {
            schema: 'eval-runs-list/v1' as const,
            agent: 'billing_assistant',
            notes: [],
            runs: [
              {
                run_id: 'r1',
                engine: 'agents-cli',
                state: 'COMPLETED',
                verdict: 'PASS',
                created_at: '2026-11-08T00:00:00Z',
                dataset: { id: 'smoke', name: 'smoke' },
                counts: { total: 4, passed: 4, failed: 0 },
              },
            ],
          },
        ],
      } as unknown as EvalRunSummaryDoc;
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
      summarizeEvalRuns,
    });

    renderManagerRoute('/fleet-detail/inventory/evals', client);
    const evalsAlert = await waitFor(() => {
      const el = document.getElementById('acc-detail-inventory-evals-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(evalsAlert.getAttribute('role')).toBe('alert');
    expect(evalsAlert.textContent).toContain('eval summary timeout');

    cleanup();
    renderManagerRoute('/fleet-detail/inventory/below-baseline', client);
    const belowAlert = await waitFor(() => {
      const el = document.getElementById('acc-detail-inventory-below-baseline-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(belowAlert.getAttribute('role')).toBe('alert');
    expect(belowAlert.textContent).toContain('eval summary timeout');

    failEvals = false;
    fireEvent.click(document.getElementById('acc-detail-inventory-below-baseline-error-retry')!);
    await waitFor(() => expect(document.getElementById('acc-detail-inventory-below-baseline-error')).toBeNull());
  });
});
