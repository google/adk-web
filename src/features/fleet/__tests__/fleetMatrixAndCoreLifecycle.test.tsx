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
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { FLEET_CLOUD_ONLY, buildFleet } from '../../../platform/fleet/fleetModel.ts';
import { LOCAL_APPS, family, fleetMetrics } from './fleetFixture.tsx';
import { MonitoringView } from '../../monitoring/MonitoringView.tsx';
import { DeploymentsView } from '../../deployments/DeploymentsView.tsx';
import { renderOperate, resetOperateBackend, stubOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';

const fleet = vi.hoisted(() => ({ agents: [] as ReturnType<typeof buildFleet>, isLoading: false }));
vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: fleet.agents, isLoading: fleet.isLoading }) };
});
vi.mock('../../traces/useSessionLists.ts', () => ({
  useSessionLists: () => ({
    billing_assistant: [{ id: 's1', app: 'billing_assistant', title: 'Show my charges', updated: '4m', lastUpdateTime: Date.now() / 1000 - 240 }],
  }),
}));

describe('Core ACC: Fleet matrix (Option 2A) & Multi-Environment Lifecycle', () => {
  beforeEach(() => {
    fleet.agents = buildFleet(LOCAL_APPS, [...LOCAL_APPS, ...FLEET_CLOUD_ONLY].flatMap(family), fleetMetrics());
    fleet.isLoading = false;
    stubOperateBackend();
  });

  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  it('Monitoring renders first-class Tokens and Estimated spend scorecards and derives Token volume chart', async () => {
    stubOperateBackend({ useDefaultMetrics: true });
    renderOperate('/agents/billing_assistant/monitoring', <MonitoringView />);
    await waitFor(() => expect(document.getElementById('adk-monitoring-summary-requests')).toBeTruthy());
    expect(document.getElementById('adk-monitoring-summary-tokens')?.textContent).toContain('Tokens');
    expect(document.getElementById('adk-monitoring-summary-spend')?.textContent).toContain('Estimated spend');
    const chart = fleetMetrics().billing_assistant!.day!.charts.find((c) => c.id === 'token-volume');
    expect(chart?.id).toBe('token-volume');
    expect(chart?.series.map((s) => s.name)).toEqual(['Prompt', 'Output']);
  });

  it('Deployments names each deployment’s environment in its row, and its endpoint on its page', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    const ROWS = '#adk-deployments-list-table [data-deployment-row]';
    await waitFor(() => expect(document.querySelector(ROWS)).toBeTruthy());
    const envs = [...document.querySelectorAll(`${ROWS} [data-col="deployment"]`)].map((el) => el.textContent ?? '');
    expect(envs).toEqual(expect.arrayContaining([expect.stringContaining('billing_assistant_run'), expect.stringContaining('billing_assistant_engine')]));
    // The landing is one line per deployment: the endpoint is an Overview fact.
    fireEvent.click(document.querySelector(ROWS)!);
    await waitFor(() => expect(document.querySelector('[data-deployment-facts]')).toBeTruthy());
    // The fact shows the endpoint; the kit tooltip names the whole resource when the fact shows a short locator, never a
    // native `title`.
    const endpoint = document.querySelector<HTMLElement>('[data-deployment-facts] [id$="-overview-endpoint"]')!;
    expect(endpoint.hasAttribute('title')).toBe(false);
    fireEvent.mouseEnter(endpoint);
    expect(`${endpoint.textContent} ${screen.queryByRole('tooltip')?.textContent ?? ''}`).toContain('projects/p/');
  });
});
