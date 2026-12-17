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
 * Monitoring's Security incidents chart and the Builder Key metrics rows that land on an agent's Monitoring
 * (the footer items take the user to the Error table in the agent's Monitoring tab, and Security incidents is one
 * of the charts, like the Tokens chart): the open incidents as a chart after Tokens on the turns' buckets, the live hub's gap said in
 * the plot, and Error rate, p95 latency and Security incidents rows opening the agent's own Monitoring on the chart their
 * card measures.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { withHubOverrides, type HubClient, type SecurityIncident, type SecurityIncidentsDoc, type TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { FleetKeyMetricsSection } from '../../metrics/KeyMetricsSection.tsx';
import { resetKeyMetricsForTests } from '../../../platform/shared/keyMetricsStore.ts';
import { resetAccSpotPending } from '../../../ui/shared/Spot.tsx';
import { VIZ_SERIES } from '../../../ui/shared/dataviz/viz.ts';
import { MonitoringView } from '../MonitoringView.tsx';
import { incidentsChart, incidentsSpotStrip } from '../monitoringIncidents.ts';
import { ACC_KM_GAP_INCIDENTS, ACC_MON_INCIDENTS_FAILED, ACC_MON_INCIDENTS_NONE } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
function renderAt(path: string, client: HubClient, ui: React.ReactNode) {
  testHubClient = client;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const card = () => document.getElementById('adk-monitoring-turns-chart-incidents');

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAccModeForTests();
  resetKeyMetricsForTests();
  resetAccSpotPending();
});
afterEach(() => {
  cleanup();
  resetAccSpotPending();
  testHubClient = undefined;
});

describe('Monitoring: the Security incidents chart', () => {
  it('follows Tokens among the turn charts, with the open count, severity and newest in its takeaway', async () => {
    renderAt('/agents/order_workflow/monitoring', createFakeFleetHubClient({ scenario: 'small' }), <MonitoringView />);
    await waitFor(() => expect(card()).toBeTruthy(), { timeout: 10_000 });
    expect(card()!.textContent).toMatch(/2 open, high severity, newest \d+ hours? ago/);
    // One connected group with the other turn charts, right after Tokens.
    const charts = [...document.querySelectorAll('[id^="adk-monitoring-turns-chart-"]')].map((e) => e.id).filter((id) => !/-title$/.test(id));
    expect(charts.slice(-2)).toEqual(['adk-monitoring-turns-chart-tokens', 'adk-monitoring-turns-chart-incidents']);
    expect(card()!.closest('[data-acc-columns]')).toBe(document.getElementById('adk-monitoring-turns-chart-tokens')!.closest('[data-acc-columns]'));
  });

  it('hides unconfigured Security incidents at rest and surfaces it on ?spot=monitoring:incidents', async () => {
    const unconfiguredClient = withHubOverrides(createFakeFleetHubClient({ scenario: 'small' }), {
      listSecurityIncidents: async (agent) => ({ schema: 'security-incidents/v1', agent, env: null, reported: false, incidents: [] }),
    });
    renderAt('/agents/order_workflow/monitoring', unconfiguredClient, <MonitoringView />);
    await waitFor(() => expect(document.getElementById('adk-monitoring-turns-chart-tokens')).toBeTruthy(), { timeout: 10_000 });
    expect(card()).toBeNull();

    cleanup();
    renderAt('/agents/order_workflow/monitoring?spot=monitoring:incidents', unconfiguredClient, <MonitoringView />);
    await waitFor(() => expect(card()).toBeTruthy(), { timeout: 10_000 });
  });

  it('lands on the chart when ?spot=monitoring:incidents arrives: the fill alone, its description naming the newest finding', async () => {
    renderAt('/agents/order_workflow/monitoring?spot=monitoring:incidents', createFakeFleetHubClient({ scenario: 'small' }), <MonitoringView />);
    const landed = await waitFor(
      () => {
        const el = document.querySelector('[data-acc-spot="monitoring:incidents"][data-acc-spot-landed]');
        expect(el).toBeTruthy();
        return el!;
      },
      { timeout: 10_000 },
    );
    expect(landed.querySelector('#adk-monitoring-turns-chart-incidents')).toBeTruthy();
    // The words are never drawn: they are the landed card's description.
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
    const desc = document.getElementById(landed.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(desc).toContain('2 open security incidents');
    expect(desc).toContain('Newest: Prompt injection attempt');
  });

  it('keeps the chart on an agent with none, saying so', async () => {
    renderAt('/agents/billing_assistant/monitoring', createFakeFleetHubClient({ scenario: 'small' }), <MonitoringView />);
    await waitFor(() => expect(card()?.textContent).toContain(ACC_MON_INCIDENTS_NONE), { timeout: 10_000 });
  });
});

describe('incidentsChart', () => {
  const HOUR = 3_600_000;
  const NOW = Date.parse('2026-11-17T16:30:00Z');
  const turns = {
    schema: 'trace-series/v1',
    agent: 'a',
    source: 'bigquery',
    since: new Date(NOW - 4 * HOUR).toISOString(),
    until: new Date(NOW).toISOString(),
    bucket_seconds: 3600,
    tokens: true,
    complete: true,
    // Four whole hours: 13:00, 14:00, 15:00 and 16:00 (now is 16:30).
    buckets: [3, 2, 1, 0].map((h) => ({
      start: new Date(Math.floor(NOW / HOUR) * HOUR - h * HOUR).toISOString(),
      turns: 1,
      errors: 0,
      p50_ms: null,
      p95_ms: null,
      input_tokens: 0,
      output_tokens: 0,
    })),
  } as TraceSeriesDoc;
  const incident = (id: string, severity: SecurityIncident['severity'], hoursAgo: number): SecurityIncident => ({
    id,
    title: `Finding ${id}`,
    category: 'prompt_injection',
    source: 'model_armor',
    severity,
    env: 'prod',
    detected_at: new Date(NOW - hoursAgo * HOUR).toISOString(),
  });
  const doc = (incidents: SecurityIncident[], reported = true): SecurityIncidentsDoc => ({ schema: 'security-incidents/v1', agent: 'a', env: 'prod', reported, incidents });

  it('draws the incidents open at each bucket, stacked by severity worst first in the blue family', () => {
    // Medium since yesterday, critical since 15:00 (1.5 hours before 16:30).
    const { chart, takeaway, inks } = incidentsChart({ doc: doc([incident('1', 'medium', 30), incident('2', 'critical', 1.5)]), failed: false }, turns, NOW);
    expect(chart.kind).toBe('bars');
    expect(chart.series.map((s) => s.name)).toEqual(['Critical', 'Medium']);
    expect(chart.series[0].points.map((p) => p.value)).toEqual([0, 0, 1, 1]);
    expect(chart.series[1].points.map((p) => p.value)).toEqual([1, 1, 1, 1]);
    expect(inks).toEqual({ Critical: VIZ_SERIES[0], Medium: VIZ_SERIES[1] });
    expect(chart.error).toBeUndefined();
    expect(takeaway).toBe('2 open, newest 2 hours ago');
  });

  it('names a shared severity, says none open as a reading, and no source or a failed read as a gap', () => {
    expect(incidentsChart({ doc: doc([incident('1', 'high', 3)]), failed: false }, turns, NOW).takeaway).toBe('1 open, high severity, detected 3 hours ago');
    const none = incidentsChart({ doc: doc([]), failed: false }, turns, NOW);
    expect(none.chart.error).toBe(ACC_MON_INCIDENTS_NONE);
    expect(none.chart.series[0].points.every((p) => p.value === 0)).toBe(true);
    const unreported = incidentsChart({ doc: doc([], false), failed: false }, turns, NOW);
    expect(unreported.chart.error).toBe(ACC_KM_GAP_INCIDENTS);
    expect(unreported.takeaway).toBeUndefined();
    expect(unreported.chart.series[0].points.every((p) => p.value === undefined)).toBe(true);
    expect(incidentsChart({ failed: true }, turns, NOW).chart.error).toBe(ACC_MON_INCIDENTS_FAILED);
  });

  it('gives the landing a callout for every state', () => {
    expect(incidentsSpotStrip({ doc: doc([incident('1', 'high', 3)]), failed: false })).toEqual({ title: '1 open security incident', fact: 'Finding 1' });
    expect(incidentsSpotStrip({ doc: doc([]), failed: false })).toEqual({ title: ACC_MON_INCIDENTS_NONE });
    expect(incidentsSpotStrip({ doc: doc([], false), failed: false })).toEqual({ title: ACC_KM_GAP_INCIDENTS });
    expect(incidentsSpotStrip({ failed: true })).toEqual({ title: ACC_MON_INCIDENTS_FAILED });
    expect(incidentsSpotStrip({ failed: false })).toBeUndefined();
  });
});

describe('Builder Key metrics: agent rows act on the agent', () => {
  it('opens Error rate, p95 latency and Security incidents rows on the agent’s Monitoring, landed on the card’s chart', async () => {
    setAccMode('builder');
    const base = createFakeFleetHubClient({ scenario: 'small' });
    const steadyP95 = new Map<string, number>();
    const client = withHubOverrides(base, {
      getTraceSeries: async (agent, q) => {
        const series = await base.getTraceSeries(agent, q);
        if (!steadyP95.has(agent)) {
          const first = series.buckets.find((b) => b.p95_ms !== null)?.p95_ms;
          if (typeof first === 'number') steadyP95.set(agent, first);
        }
        const fixed = steadyP95.get(agent);
        if (fixed === undefined) return series;
        return {
          ...series,
          buckets: series.buckets.map((b) => (b.turns > 0 && b.p95_ms !== null ? { ...b, p95_ms: fixed } : b)),
        };
      },
    });
    const rows = (await client.listAgents()).rows;
    renderAt('/', client, <FleetKeyMetricsSection id="acc-home-kpis" mode="builder" rows={rows} />);
    const spotOf: Record<string, string> = { errors: 'monitoring:error-rate', latency: 'monitoring:latency', incidents: 'monitoring:incidents' };
    for (const key of Object.keys(spotOf)) {
      await waitFor(() => expect(document.querySelectorAll(`#acc-home-kpis-${key} a[data-acc-footer-agent]`).length).toBeGreaterThan(0), { timeout: 15_000 });
    }
    for (const [key, spot] of Object.entries(spotOf)) {
      // The figure still opens the fleet view.
      const hero = document.querySelector<HTMLAnchorElement>(`#acc-home-kpis-${key} [data-acc-status-link]`);
      if (hero) expect(new URL(hero.getAttribute('href')!, 'http://acc.test').pathname).not.toContain('/agents/');
      for (const row of document.querySelectorAll<HTMLAnchorElement>(`#acc-home-kpis-${key} a[data-acc-footer-agent]`)) {
        const url = new URL(row.getAttribute('href')!, 'http://acc.test');
        expect(`${key}: ${url.pathname}`).toBe(`${key}: /agents/${row.getAttribute('data-acc-footer-agent')}/monitoring`);
        expect(url.searchParams.get('spot')).toBe(spot);
        expect(url.searchParams.get('agent')).toBeNull();
      }
    }
  }, 30_000);
});
