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

import { describe, expect, it } from 'vitest';
import type { FleetAgentMetricValue, FleetMetricsDoc, MetricBasis } from '../../../../hub/index.ts';
import { activeEnvFooterRows, activeEnvsOfFleetMetric } from '../../fleetKpis.ts';
import { agentReadingsOf, NO_AGENT_READINGS } from '../agentReadings.ts';

const TRACE: MetricBasis = { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' };
const v = (value: number | null, previous_value: number | null = null, extra: Partial<FleetAgentMetricValue> = {}): FleetAgentMetricValue => ({
  value,
  previous_value,
  basis: TRACE,
  ...extra,
});

const doc = (agents: FleetMetricsDoc['agents']): FleetMetricsDoc => ({
  schema: 'fleet-metrics/v1',
  range: '7d',
  start: '2026-11-16T12:00:00Z',
  end: '2026-11-23T12:00:00Z',
  metrics: [
    { id: 'turns', label: 'Turns', unit: 'count', kind: 'count', value: null, basis: TRACE, coverage: { measured: 0, in_scope: 0 } },
    { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: null, basis: TRACE, coverage: { measured: 0, in_scope: 0 } },
  ],
  agents,
  notes: [],
});

describe('agentReadingsOf', () => {
  it('takes one deployment for a percentile, Production first, with its trend and series', () => {
    const series = [{ start: '2026-11-22T12:00:00Z', value: 1200 }];
    const readings = agentReadingsOf(
      doc([
        { agent: 'alpha', env: 'dev', values: { turn_latency_p95: v(9000, 9000) } },
        { agent: 'alpha', env: 'prd', values: { turn_latency_p95: v(1200, 1000, { series }) } },
      ]),
    );

    expect(readings.get('alpha', 'turn_latency_p95')).toEqual({
      value: 1200,
      previous: 1000,
      deltaRatio: 0.2,
      basis: TRACE,
      env: 'prd',
      series,
    });
  });

  it('never averages a percentile: of two environments of the same rank it keeps the slower', () => {
    const readings = agentReadingsOf(
      doc([
        { agent: 'alpha', env: 'canary', values: { turn_latency_p95: v(800) } },
        { agent: 'alpha', env: 'eu-canary', values: { turn_latency_p95: v(2400) } },
      ]),
    );

    expect(readings.get('alpha', 'turn_latency_p95')?.value).toBe(2400);
  });

  it('adds a count up across deployments, and drops the trend when one has no prior window', () => {
    const readings = agentReadingsOf(
      doc([
        { agent: 'alpha', env: 'prod', values: { turns: v(10, 8) } },
        { agent: 'alpha', env: 'staging', values: { turns: v(5, null) } },
      ]),
    );

    expect(readings.get('alpha', 'turns')).toMatchObject({ value: 15, previous: null, deltaRatio: null, env: null, series: null });
  });

  it('has no reading for an agent the read did not measure, or no read at all', () => {
    const readings = agentReadingsOf(doc([{ agent: 'beta', env: 'prod', values: { turn_latency_p95: v(null) } }]));

    expect(readings.get('beta', 'turn_latency_p95')).toBeNull();
    expect(readings.get('gamma', 'turn_latency_p95')).toBeNull();
    expect(agentReadingsOf(undefined)).toBe(NO_AGENT_READINGS);
  });

  it('ranks custom environments directly from fleet-metrics/v1 agents[].tier and order', () => {
    const directDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '1d',
      start: '2026-11-26T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 4,
          previous_value: null,
          basis: { kind: 'measured', source: 'catalog' },
          coverage: { measured: 4, in_scope: 4 },
          breakdown: [
            { key: 'dev', label: 'dev', value: 1 },
            { key: 'qa', label: 'qa', value: 1 },
            { key: 'staging', label: 'staging', value: 1 },
            { key: 'eu-live', label: 'eu-live', value: 1 },
          ],
        },
        {
          id: 'turn_latency_p95',
          label: 'Latency',
          unit: 'ms',
          kind: 'percentile',
          value: 200,
          previous_value: null,
          basis: TRACE,
          coverage: { measured: 2, in_scope: 2 },
        },
      ],
      agents: [
        { agent: 'alpha', env: 'dev', tier: 'dev', order: 0, values: { turn_latency_p95: v(90) } },
        { agent: 'alpha', env: 'qa', tier: 'staging', order: 1, values: {} },
        { agent: 'alpha', env: 'staging', tier: 'staging', order: 2, values: {} },
        { agent: 'alpha', env: 'eu-live', tier: 'prod', order: 3, values: { turn_latency_p95: v(260) } },
      ],
      notes: [],
    };
    expect(agentReadingsOf(directDoc).get('alpha', 'turn_latency_p95')).toMatchObject({ env: 'eu-live', value: 260 });
    expect(activeEnvFooterRows(activeEnvsOfFleetMetric(directDoc.metrics[0], directDoc)).map((r) => r.label)).toEqual([
      'eu-live',
      'qa',
      'Staging',
    ]);
  });
});
