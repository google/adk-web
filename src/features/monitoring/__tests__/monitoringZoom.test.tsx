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

// Monitoring reads one agent: the
// agent in ?app=, only its deployments, no scope picker and no all-agents or
// pinned zoom, even when an old link still carries ?scope=all.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { MonitoringView } from '../MonitoringView.tsx';
import { ADK_MONITORING_UNMEASURED_TITLE } from '../../../copy.ts';
import { AGENTS, getOperateHubClient, operateCalls, renderOperate, resetOperateBackend, stubOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';

const byId = (id: string) => document.getElementById(id);
const metricsCalls = () => operateCalls.filter((c) => c.kind === 'metrics');
const OWN_ENVS = ['run', 'engine', 'canary'] as const;

describe('Monitoring is one agent only', () => {
  beforeEach(() => stubOperateBackend());
  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  for (const app of AGENTS)
    it(`reads only ${app}'s deployments`, async () => {
      renderOperate(`/agents/${app}/monitoring`, <MonitoringView />);
      await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
      expect(metricsCalls().length).toBeGreaterThan(0);
      for (const call of metricsCalls()) {
        expect(call.agent).toBe(app);
        expect(OWN_ENVS).toContain(call.env);
        for (const other of AGENTS.filter((a) => a !== app)) expect(call.deploymentId).not.toContain(other);
      }
      expect(byId('adk-monitoring-env')).toBeTruthy();
    });

  it('has no scope picker and ignores an old ?scope=all link', async () => {
    renderOperate('/agents/gear_advisor/monitoring?scope=all', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
    expect(byId('adk-monitoring-scope')).toBeNull();
    expect(byId('adk-monitoring-fleet-summary')).toBeNull();
    for (const call of metricsCalls()) {
      expect(call.agent).toBe('gear_advisor');
      expect(OWN_ENVS).toContain(call.env);
      for (const other of AGENTS.filter((a) => a !== 'gear_advisor')) expect(call.deploymentId).not.toContain(other);
    }
  });

  it('never picks another agent named in ?deployment=', async () => {
    renderOperate('/agents/billing_assistant/monitoring?deployment=gear_advisor-run', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
    for (const call of metricsCalls()) expect(call.deploymentId).not.toContain('gear_advisor');
  });

  it('says production is unmeasured, with no sample tokens or spend, when the hub serves no metrics', async () => {
    stubOperateBackend({
      getAgentMetrics: async (agent, opts) => ({
        schema: 'deployment-metrics/v1',
        agent,
        range: (opts?.range ?? '1d') as '1d',
        start: '',
        end: '',
        bucket_seconds: 900,
        summaries: [],
        charts: [],
      }),
    });
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-unmeasured')).toBeTruthy());
    expect(byId('adk-monitoring-unmeasured')!.textContent).toContain(ADK_MONITORING_UNMEASURED_TITLE);
    expect(byId('adk-monitoring-summary-tokens')).toBeNull();
    expect(byId('adk-monitoring-summary-spend')).toBeNull();
  });

  it('shows the skeleton, not the unmeasured state, while the turn charts read', async () => {
    let metricsRead = 0;
    stubOperateBackend({
      getAgentMetrics: async (agent, opts) => {
        metricsRead++;
        return {
          schema: 'deployment-metrics/v1',
          agent,
          range: (opts?.range ?? '1d') as '1d',
          start: '',
          end: '',
          bucket_seconds: 900,
          summaries: [],
          charts: [],
        };
      },
    });
    let release!: () => void;
    const client = getOperateHubClient();
    const base = client.getTraceSeries.bind(client);
    client.getTraceSeries = async (...args) => {
      await new Promise<void>((r) => void (release = r));
      return base(...args);
    };
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(metricsRead).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(byId('adk-monitoring-unmeasured')).toBeNull();
    expect(document.querySelector('[role="status"]')).toBeTruthy();
    release();
    await waitFor(() => expect(byId('adk-monitoring-unmeasured') ?? byId('adk-monitoring-turns')).toBeTruthy());
  });
});
