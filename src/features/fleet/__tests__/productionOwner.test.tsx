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

// One owner for production numbers (design review r1, "Product" blocker: Home
// said 1.9% errors and p99 8.4 s while Monitoring said 3.0% and a p95 near 5 s).
// Home's production line and Monitoring's cards read the same metrics query, on
// the same deployment and range, so they quote the same error rate and p95.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { MonitoringView } from '../../monitoring/MonitoringView.tsx';
import { productionText } from '../../../platform/fleet/homeFacts.ts';
import { useFleet } from '../../../platform/fleet/fleetModel.ts';
import { fleetMetricCalls, renderAt, resetBackend, story, stubBackend } from './fleetFixture.tsx';

/** Home's production line for one agent, from the live fleet. */
const HomeLine: React.FC<{ app: string }> = ({ app }) => {
  const { agents, isLoading } = useFleet();
  const agent = agents.find((a) => a.app === app);
  return <output id="home-line">{isLoading || !agent ? '' : productionText(agent.production)}</output>;
};

const text = (id: string) => document.getElementById(id)?.textContent ?? '';

describe('Home and Monitoring read the same production numbers', () => {
  beforeEach(() => stubBackend(story));
  afterEach(() => {
    cleanup();
    resetBackend();
  });

  for (const app of ['billing_assistant', 'support_agent', 'inventory_agent'])
    it(`${app}: the same error rate and p95`, async () => {
      renderAt(
        `/agents/${app}/monitoring`,
        <>
          <MonitoringView />
          <HomeLine app={app} />
        </>,
      );
      await waitFor(() => expect(text('adk-monitoring-summary-errors')).toContain('% of requests'));
      await waitFor(() => expect(text('home-line')).not.toBe(''));
      // The card's last line is its detail ("1.2% of requests, last 24 hours").
      const detail = document.querySelector('#adk-monitoring-summary-errors > span:last-child')!.textContent!;
      const rate = detail.match(/^(\d+\.\d)% of requests/)![1];
      const p95 = text('adk-monitoring-summary-latency').match(/(\d+\.\d)\s*s/)![1];
      expect(text('home-line')).toBe(`${rate}% errors, p95 ${p95} s`);
      // One deployment, one range: the day Monitoring opens on (Home also reads 7 days for requests).
      const day = new Set(
        fleetMetricCalls
          .filter((c) => c.app === app && c.range === '1d')
          .map((c) => `${c.app}/${c.deploymentId}/${c.range}`),
      );
      expect(day.size).toBe(1);
    });

  it('useFleet({ app, includeMetrics: false }) makes zero per-agent /metrics calls across deployed agents', async () => {
    const ScopedProbe: React.FC = () => {
      const { agents, isLoading } = useFleet({ app: 'billing_assistant', includeMetrics: false });
      return <output id="scoped-probe">{isLoading ? 'loading' : agents.map((a) => `${a.app}:${a.deployments.length}`).join(',')}</output>;
    };
    renderAt('/agents/billing_assistant/traces', <ScopedProbe />);
    await waitFor(() => expect(text('scoped-probe')).toContain('billing_assistant:'));
    await new Promise((r) => setTimeout(r, 30));
    expect(fleetMetricCalls).toEqual([]);
  });
});
