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
 * Guards missing deployments across Deployments, Home, and Needs attention:
 * - Deployments detail surfaces the 502 hub error message ("Cloud Run service '...' was not found.").
 * - One unified label ("Deployment missing") is used for `state: 'missing'` across Home, Needs attention, and Deployments.
 * - `/revisions?env=dev` is deduped via the shared `hubKeys.revisions` query key and brief error cache (1 call across list -> detail -> back -> detail).
 */
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { REVISIONS_ERROR_CACHE_MS, clearHubClientCaches, type AgentRow, type SignalRecord } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { agentGroupsOf, groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import { fleetAgentsFromHubRows } from '../../../platform/fleet/fleetModel.ts';
import { productionCell } from '../../../platform/fleet/homeFacts.ts';
import { ACC_BREADCRUMB_BACK_ID } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import { CrumbBack } from '../../../ui/shared/testing/crumbBack.tsx';
import { ACC_HV2_STATUS_DEPLOY_MISSING, ADK_DEPLOY_STATE_MISSING } from '../../../copy.ts';
import { statusSummaryOf } from '../../fleet/tables/statusCauses.ts';
import { classifyAttentionSignal } from '../../../platform/signals/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';

import { HubError, PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const RAW_502 =
  "agents-cli deployments revisions --agent pirate-agent --environment dev --json: ❌ Error: Cloud Run service 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180' was not found.";
const CLEAN_502 =
  "Cloud Run service 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180' was not found.";

const MISSING_ROWS: AgentRow[] = [
  {
    agent: 'pirate-agent',
    target: 'local',
    where: '/tmp/work/pirate-agent',
    state: 'linked',
    state_kind: 'local',
    you_can: ['build', 'eval', 'deploy'],
    stage: 'Build',
  },
  {
    agent: 'pirate-agent',
    env: 'dev',
    target: 'cloud_run',
    where: 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180',
    state: 'missing',
    state_kind: 'missing',
    you_can: ['view'],
    stage: 'Dev',
    url: 'https://pirate-dogfood-4180-123456789012.us-central1.run.app',
    update_time: '2026-11-25T17:13:02Z',
    attention: 'Deployment missing in Cloud Run',
  },
];

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Missing deployment error surfacing, unified label, and revisions dedupe (#1919)', () => {
  it('uses one label ("Deployment missing") across Home table, Needs attention (signals & hub rows), and Deployments', () => {
    expect(ACC_HV2_STATUS_DEPLOY_MISSING).toBe(ADK_DEPLOY_STATE_MISSING);

    const byAgent = groupRowsByAgent(MISSING_ROWS);
    const [group] = agentGroupsOf(byAgent);
    const summary = statusSummaryOf(group);
    expect(summary.word).toBe(ADK_DEPLOY_STATE_MISSING);
    expect(summary.key).toBe('deployment-missing');
    expect(summary.severity).toBe('error');

    const signal: SignalRecord = {
      id: 'sig-missing-1',
      agent: 'pirate-agent',
      env: 'dev',
      category: 'deploy',
      kind: 'deploy.missing',
      severity: 'high',
      title: 'pirate-agent (dev) deploy is missing',
      reason: 'Deployment missing in Cloud Run',
      links: { fix_route: '/agents/pirate-agent/deployments' },
      source: 'deploy',
      first_seen: '2026-11-25T17:13:02Z',
      last_seen: '2026-11-27T12:00:00Z',
      state: 'open',
      admitted_to_attention: true,
    };
    expect(classifyAttentionSignal(signal)).toBe('deploy-missing');

    // Home productionCell also uses Deployment missing (never "Deploy failed").
    const [fleetAgent] = fleetAgentsFromHubRows(byAgent);
    expect(productionCell(fleetAgent, false, Date.now()).text).toBe(ADK_DEPLOY_STATE_MISSING);
  });

  it('shows Deployment missing, surfaces the 502 error on Deployments detail, and dedupes /revisions?env=dev to one call', async () => {
    const listRevisions = vi.fn(async () => {
      throw new HubError(RAW_502, 502, 'command_failed');
    });
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: MISSING_ROWS, notes: [] }),
        listRevisions,
      });

    // Use a default QueryClient (same as main.tsx: default retry=3, staleTime=0) to prove query options suppress retries.
    const qc = new QueryClient();
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <MemoryRouter initialEntries={[`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`]}>
            <Routes>
              <Route
                path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`}
                element={
                  <>
                    <DeploymentsView />
                    <CrumbBack />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const row = await waitFor(() => {
      const el = document.getElementById('adk-deployment-pirate-agent-dev');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(row.querySelector('[data-col="status"]')?.textContent).toBe(ADK_DEPLOY_STATE_MISSING);
    await waitFor(() => expect(listRevisions).toHaveBeenCalledTimes(1));

    // Drill into detail: shares the cached error without firing a second /revisions call.
    fireEvent.click(row.querySelector('td')!);
    await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(CLEAN_502));
    expect(document.querySelector('[data-deployment-facts]')?.textContent).toContain(ADK_DEPLOY_STATE_MISSING);

    // Back to table and open detail again: still 1 total /revisions call.
    fireEvent.click(document.getElementById(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(document.getElementById('adk-deployment-pirate-agent-dev')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-deployment-pirate-agent-dev')!.querySelector('td')!);
    await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(CLEAN_502));
    expect(listRevisions).toHaveBeenCalledTimes(1);
  });

  it('refetches /revisions on remount after the 15s negative-cache window expires (and after explicit invalidation)', async () => {
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      let attempt = 0;
      const listRevisions = vi.fn(async (agent: string) => {
        attempt += 1;
        if (attempt === 1) throw new HubError(RAW_502, 502, 'command_failed');
        return {
          schema: 'revisions/v1' as const,
          agent,
          env: 'dev',
          current: 'pirate-00001-abc',
          revisions: [{ id: 'pirate-00001-abc', state: 'ready' as const, created: '2026-11-27T12:00:00Z' }],
          traffic: [{ revision: 'pirate-00001-abc', percent: 100 }],
          notes: [],
        };
      });
      const fakeClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: MISSING_ROWS, notes: [] }),
        listRevisions,
      });
      testHubClient = fakeClient;

      const qc = new QueryClient();
      const mountDetail = () =>
        render(
          <ThemeProvider>
            <PlatformQueryProvider client={testHubClient} queryClient={qc}>
              <MemoryRouter initialEntries={[`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?deployment=pirate-agent-dev`]}>
                <Routes>
                  <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`} element={<DeploymentsView />} />
                </Routes>
              </MemoryRouter>
            </PlatformQueryProvider>
          </ThemeProvider>,
        );

      // 1st mount: fails with 502, cached for 15s.
      const first = mountDetail();
      await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(CLEAN_502));
      expect(listRevisions).toHaveBeenCalledTimes(1);
      first.unmount();

      // Remount within 15s: served from negative cache with zero extra hub calls.
      now += REVISIONS_ERROR_CACHE_MS - 1_000;
      const withinWindow = mountDetail();
      await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(CLEAN_502));
      expect(listRevisions).toHaveBeenCalledTimes(1);
      withinWindow.unmount();

      // Remount after the 15s window: refetches and recovers when the service is back.
      now += 2_000;
      const afterWindow = mountDetail();
      await waitFor(() => expect(document.querySelector('[data-revision-detail="pirate-00001-abc"]')).toBeTruthy());
      expect(listRevisions).toHaveBeenCalledTimes(2);
      expect(document.querySelector('[data-deploy-live-error]')).toBeNull();

      // Explicit invalidation (as CloudConnectionCard / NewDeployDialog do) triggers a fresh read under hubKeys.revisionsAll.
      clearHubClientCaches(fakeClient, qc);
      await waitFor(() => expect(listRevisions).toHaveBeenCalledTimes(3));
      afterWindow.unmount();
    } finally {
      nowSpy.mockRestore();
    }
  });
});
