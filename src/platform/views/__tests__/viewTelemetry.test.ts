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
import type { SourceQueryDoc } from '../../../hub/index.ts';
import { ROUTES } from '../../../routes.ts';
import {
  projectSourceQueryReading,
  resolveHubQueryTarget,
} from '../../datasources/index.ts';
import { resolveMeterProgress } from '../../../features/views/widgets/A2uiCardWidgets.tsx';
import { agentDrillTarget } from '../viewTelemetry.ts';

describe('viewTelemetry & open data source projection', () => {
  it('routes agent drill-in by metric domain including extension cost measures', () => {
    expect(agentDrillTarget('error_rate', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_TRACES,
      params: { app: 'alpha_agent', status: 'error' },
    });
    expect(agentDrillTarget('failed_requests', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_TRACES,
      params: { app: 'alpha_agent', status: 'error' },
    });
    expect(agentDrillTarget('spend', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_MONITORING,
      params: { app: 'alpha_agent' },
    });
    expect(agentDrillTarget('run_spend', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_MONITORING,
      params: { app: 'alpha_agent' },
    });
    expect(agentDrillTarget('pass_rate', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      params: { app: 'alpha_agent' },
    });
    expect(agentDrillTarget('active_issues', 'alpha_agent')).toEqual({
      route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      params: { app: 'alpha_agent' },
    });
  });

  it('normalizes legacy saved-view aliases to canonical hub targets', () => {
    expect(resolveHubQueryTarget('core.telemetry', 'spend')).toEqual({ source: 'fleet_metrics', measure: 'spend' });
    expect(resolveHubQueryTarget('fleet_metrics', 'pass_rate')).toEqual({ source: 'core.evals', measure: 'pass_rate' });
    expect(resolveHubQueryTarget('fleet_metrics', 'eval_coverage')).toEqual({ source: 'core.evals', measure: 'eval_coverage' });
    expect(resolveHubQueryTarget('fleet_metrics', 'active_agents')).toEqual({ source: 'fleet_metrics', measure: 'active_deployments' });
    expect(resolveHubQueryTarget('signals', 'open_signals')).toEqual({ source: 'core.signals', measure: 'active_issues' });
    expect(resolveHubQueryTarget('agents', 'active_agents')).toEqual({ source: 'core.agents', measure: 'deployed_agents' });
    expect(resolveHubQueryTarget('core.inventory', 'fleet_coverage')).toEqual({ source: 'core.agents', measure: 'eval_coverage' });
  });

  it('projects additive and non-additive source-query/v1 readings with preserved shares, agent ids, and formatted series', () => {
    const doc: SourceQueryDoc = {
      schema: 'source-query/v1',
      source: 'fleet_metrics',
      range: '7d',
      start: '2026-11-27T00:00:00Z',
      end: '2026-12-04T00:00:00Z',
      group_by: 'agent',
      measures: [
        {
          id: 'spend',
          label: 'Spend',
          unit: 'usd',
          kind: 'flow',
          value: 100,
          previous_value: 80,
          delta: 20,
          basis: { kind: 'estimated', source: 'catalog', label: 'Estimated · list price' },
          series: [
            { start: '2026-12-02T00:00:00Z', value: 45 },
            { start: '2026-12-03T00:00:00Z', value: 55 },
          ],
          buckets: [
            { key: 'alpha_agent', label: 'Alpha', value: 60, share: 0.6, agent: 'alpha_agent', env: 'prod' },
            { key: 'beta_agent', label: 'Beta', value: 25, share: 0.25, agent: 'beta_agent', env: 'staging' },
            { key: 'gamma_agent', label: 'Gamma', value: 15, share: 0.15, agent: 'gamma_agent', env: 'dev' },
          ],
        },
        {
          id: 'error_rate',
          label: 'Error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: 0.04,
          basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Cloud Monitoring' },
          buckets: [
            { key: 'alpha_agent', label: 'Alpha', value: 0.05, agent: 'alpha_agent' },
            { key: 'beta_agent', label: 'Beta', value: 0.02, agent: 'beta_agent' },
          ],
        },
      ],
      notes: [],
    };

    const spendReading = projectSourceQueryReading(doc, {
      source: 'fleet_metrics',
      measure: 'spend',
      groupBy: 'agent',
      limit: 2,
      scope: { '@path': '/scope' },
    })!;
    expect(spendReading.hasValue).toBe(true);
    expect(spendReading.isAdditive).toBe(true);
    expect(spendReading.upIsGood).toBe(false);
    expect(spendReading.series?.[0]?.displayValue).toBe('$45.00');
    // Server share preserved even when sliced to top-2 (0.60, not 60/85 = 0.706!).
    expect(spendReading.breakdown).toHaveLength(2);
    expect(spendReading.breakdown?.[0]).toMatchObject({
      label: 'Alpha',
      agent: 'alpha_agent',
      env: 'prod',
      share: 0.6,
    });
    expect(spendReading.totalItems).toBe(3);

    const errReading = projectSourceQueryReading(doc, {
      source: 'fleet_metrics',
      measure: 'error_rate',
      groupBy: 'agent',
      scope: { '@path': '/scope' },
    })!;
    expect(errReading.isAdditive).toBe(false);
    expect(errReading.breakdown?.[0]?.share).toBeUndefined();
    expect(errReading.breakdown?.[0]?.agent).toBe('alpha_agent');
  });

  it('scales ratio meters (0..1) to percentage points and auto-scales scalar meters cleanly', () => {
    expect(resolveMeterProgress(0.85, '%')).toEqual({ pct: 85, targetLabel: 'Target 100%' });
    expect(resolveMeterProgress(0.85, '%', 90)).toEqual({ pct: 94, targetLabel: 'Target 90%' });
    expect(resolveMeterProgress(0.85, '%', 0.9)).toEqual({ pct: 94, targetLabel: 'Target 90%' });
    const usdAuto = resolveMeterProgress(40, 'usd');
    expect(usdAuto.pct).toBeGreaterThan(50);
    expect(usdAuto.pct).toBeLessThanOrEqual(100);
    expect(usdAuto.targetLabel).toContain('$');
  });
});
