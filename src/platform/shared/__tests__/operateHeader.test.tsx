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

// Deployments' Logs tab and Monitoring ask the hub for `since` and `until`, and stay scoped to the agent's deployments.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { DeploymentsView } from '../../../features/deployments/DeploymentsView.tsx';
import { MonitoringView } from '../../../features/monitoring/MonitoringView.tsx';
import { operateCalls, renderOperate, resetOperateBackend, stubOperateBackend } from './operateFixture.tsx';
import { ACC_O28S_RANGE_1D, ADK_METRICS_RANGE_7D } from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const calls = (kind: 'logs' | 'metrics') => operateCalls.filter((c) => c.kind === kind);
const last = (kind: 'logs' | 'metrics') => calls(kind).at(-1)!;
const windowMs = (c: { since?: string; until?: string }) => Date.parse(c.until!) - Date.parse(c.since!);
const HOUR = 3_600_000;

/** The header's controls, in DOM order, by their slot. */
const headerSlots = () =>
  [...document.querySelectorAll<HTMLElement>('[data-adk-header-controls] > [data-adk-header-slot]')].filter((el) => el.childElementCount > 0).map((el) => el.dataset.adkHeaderSlot);

describe('Operate pages: one header', () => {
  beforeEach(stubOperateBackend);
  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  it('Deployments Logs tab: time range drives since and until, and the page title names the deployment', async () => {
    renderOperate('/agents/billing_assistant/deployments?view=logs', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run-logs-row-billing_assistant-run-l1')).toBeTruthy());
    expect(document.querySelector('h1')!.textContent).toBe('billing_assistant_run');
    expect(windowMs(last('logs'))).toBe(HOUR);
    fireEvent.click(byId('adk-deployment-billing_assistant-run-logs-range')!);
    fireEvent.click(await screen.findByText(ACC_O28S_RANGE_1D));
    await waitFor(() => expect(windowMs(last('logs'))).toBe(24 * HOUR));
  });

  it('Monitoring: the range menu replaces the segmented range and drives the metrics read', async () => {
    renderOperate('/agents/billing_assistant/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
    expect(headerSlots()).toEqual(['icons', 'controls', 'environment', 'primary']);
    expect(byId('adk-monitoring-open-logs')).toBeTruthy();
    fireEvent.click(byId('adk-monitoring-range')!);
    fireEvent.click(await screen.findByText(ADK_METRICS_RANGE_7D));
    await waitFor(() => expect(last('metrics').range).toBe('7d'));
  });
});
