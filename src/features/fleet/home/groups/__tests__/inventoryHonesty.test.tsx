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
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ACC_INV_CHART_TITLE } from '../../../../../copy.ts';
import { ROUTES } from '../../../../../routes.ts';
import type { AgentRow, FleetMetricsDoc } from '../../../../../hub/types.ts';
import { groupRowsByAgent, listedGroupsOf } from '../../../../../platform/fleet/allAgentsModel.ts';
import type { AllAgentsEvalRow } from '../../../../../platform/fleet/allAgentsRunsModel.ts';
import { DEFAULT_PERCENT_SCORE_FORMAT } from '../../../../../platform/evals/evalVerdict.ts';
import { isManagerListedRow } from '../../../manager/managerSignals.ts';
import type { ManagerScopeState } from '../../../manager/managerModel.ts';
import { ManagerHomeProvider, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { InventoryDeploymentsChart } from '../InventoryDeploymentsChart.tsx';
import {
  buildInventoryCardItems,
  buildInventoryEnvironmentCoverage,
  buildInventoryStatuses,
  inventoryGroupSummary,
} from '../inventoryModel.ts';

const NOW = Date.now();
const DAY_MS = 24 * 60 * 60 * 1000;

let widthDescriptor: PropertyDescriptor | undefined;
beforeAll(() => {
  widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1104 });
});
afterAll(() => {
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

function makeEvalRow(partial: Partial<AllAgentsEvalRow> & { agent: string }): AllAgentsEvalRow {
  return {
    targetName: 'suite-a',
    datasetName: 'dataset-a',
    datasetId: 'ds-1',
    experiment: null,
    engine: 'adk',
    graded: true,
    scoreFormat: DEFAULT_PERCENT_SCORE_FORMAT,
    env: 'prd',
    envLabel: 'Prod',
    envs: ['prd'],
    score: 0.9,
    baselineScore: 0.85,
    baselineName: null,
    lastRunAt: NOW - DAY_MS,
    latestRunId: 'run-1',
    runCount: 2,
    belowGate: false,
    regressed: false,
    rowAttention: null,
    status: 'passing',
    reason: null,
    recent: [],
    agentRows: [],
    ...partial,
  };
}

function makeHomeData(
  rows: readonly AgentRow[],
  opts: {
    fleetMetrics?: FleetMetricsDoc | null;
    evalRows?: readonly AllAgentsEvalRow[];
    hasAnyEval?: boolean;
    trend?: ManagerHomeData['evalModel']['trend'];
  } = {},
): ManagerHomeData {
  const listedRows = rows.filter(isManagerListedRow);
  const byAgent = groupRowsByAgent(listedRows);
  const agentGroups = listedGroupsOf(byAgent);
  const evalRows = opts.evalRows ?? [];
  const coveredCount = evalRows.filter((r) => r.status !== 'no-eval').length;
  const passingCount = evalRows.filter((r) => r.status === 'passing').length;
  const failingCount = evalRows.filter((r) => r.status === 'failing').length;
  const regressedCount = evalRows.filter((r) => r.status === 'regressed').length;
  const scope = {
    allRows: rows,
    scopedRows: rows,
    listedRows,
    byAgent,
    allAgentsByAgent: groupRowsByAgent(rows),
    listedAgents: [...byAgent.keys()],
    ownersByAgent: new Map<string, string>(),
  } as unknown as ManagerScopeState;
  return {
    scope,
    agentGroups,
    kpis: [],
    evals: {},
    fleetMetrics: opts.fleetMetrics ?? null,
    evalModel: {
      rows: [...evalRows],
      evaluatedRows: evalRows.filter((r) => r.status !== 'no-eval'),
      uncoveredRows: evalRows.filter((r) => r.status === 'no-eval'),
      totalAgents: agentGroups.length,
      coveredAgents: coveredCount,
      uncoveredAgents: Math.max(0, agentGroups.length - coveredCount),
      coverageRatio: agentGroups.length > 0 ? coveredCount / agentGroups.length : null,
      meanScore: null,
      failingCount,
      regressedCount,
      failingOrRegressedCount: failingCount + regressedCount,
      passingCount,
      finishedCount: 0,
      trend: opts.trend ?? [],
      hasAnyEval: opts.hasAnyEval ?? evalRows.some((r) => r.status !== 'no-eval'),
      envs: [],
      summariesByAgent: {},
      failedSummaryAgents: [],
      partialError: null,
      isLoading: false,
      isSummaryLoading: false,
      error: null,
      refetch: () => {},
    },
    openAgent: () => {},
    openAgentIn: () => {},
  } as unknown as ManagerHomeData;
}

describe('Inventory honesty and unified 30d passing eval_coverage', () => {
  afterEach(() => {
    cleanup();
  });

  it('unifies Eval coverage headline, summary, and environment chart on fleet-metrics eval_coverage', () => {
    const rows: AgentRow[] = [
      { agent: 'prod_covered', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
      { agent: 'stg_failing', env: 'staging', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Staging' },
      { agent: 'dev_covered', env: 'dev', target: 'agent_runtime', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
      { agent: 'local_uncovered', target: 'local', where: '/tmp/local_uncovered', state: 'linked', you_can: ['view'], stage: 'Build' },
    ];
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: new Date(NOW - 7 * DAY_MS).toISOString(),
      end: new Date(NOW).toISOString(),
      metrics: [
        {
          id: 'eval_coverage',
          label: 'Eval coverage',
          unit: 'ratio',
          kind: 'ratio',
          value: 0.5,
          previous_value: null,
          delta: null,
          basis: { kind: 'measured', source: 'eval', label: 'Passing eval runs (30d)' },
          coverage: { measured: 2, in_scope: 4 },
          source_id: 'eval',
        },
      ],
      agents: [
        { agent: 'prod_covered', env: 'prod', target: 'cloud_run', values: { eval_coverage: { value: 1, basis: { kind: 'measured', source: 'eval' } } } },
        { agent: 'stg_failing', env: 'staging', target: 'cloud_run', values: { eval_coverage: { value: 0, basis: { kind: 'measured', source: 'eval' } } } },
        { agent: 'dev_covered', env: 'dev', target: 'agent_runtime', values: { eval_coverage: { value: 1, basis: { kind: 'measured', source: 'eval' } } } },
        { agent: 'local_uncovered', env: null, target: 'local', values: { eval_coverage: { value: 0, basis: { kind: 'measured', source: 'eval' } } } },
      ],
      notes: [],
    };

    const data = makeHomeData(rows, { fleetMetrics, evalRows: [], hasAnyEval: false });
    const statuses = buildInventoryStatuses(data);
    const evalCard = statuses.get('eval-coverage')!;
    expect(evalCard.value).toBe('50%');
    expect(evalCard.hover?.bullets?.map((b) => b.text)).toContain('2 of 4 agents covered');
    expect(evalCard.footerChart?.caption).toBe('2 evaluated, 2 passing');
    expect(inventoryGroupSummary(data)).toBe('4 agents, 50% eval coverage');

    const envCov = buildInventoryEnvironmentCoverage(data, NOW);
    expect(envCov.buckets).toEqual([
      { key: 'prod', label: 'Production', covered: 1, uncovered: 0, total: 1, evalPct: 100 },
      { key: 'staging', label: 'Staging', covered: 0, uncovered: 1, total: 1, evalPct: 0 },
      { key: 'dev', label: 'Development', covered: 1, uncovered: 0, total: 1, evalPct: 100 },
      { key: 'local', label: 'Local', covered: 0, uncovered: 1, total: 1, evalPct: 0 },
    ]);

    render(
      <ManagerHomeProvider value={data}>
        <InventoryDeploymentsChart />
      </ManagerHomeProvider>,
    );

    const card = document.getElementById('acc-g1-deployed-chart-card')!;
    expect(card.textContent).toContain(ACC_INV_CHART_TITLE);
    const svg = document.getElementById('acc-g1-deployed-chart')!;
    expect(svg.textContent).toContain('Production');
    expect(svg.textContent).toContain('Staging');
    expect(svg.textContent).toContain('Development');
    expect(svg.textContent).toContain('Local');
    expect(svg.textContent).toContain('50% covered');
    expect(svg.textContent).not.toMatch(/\bDec\s+\d+\b|\bNov\s+\d+\b/);

    const readout = document.getElementById('acc-g1-deployed-chart-readout')!;
    expect(readout.textContent).not.toContain('·');

    fireEvent.keyDown(svg, { key: 'Home' });
    expect(readout.textContent).toContain('Production: 1 agent (1 passing evals, 0 not covered), 100% eval coverage');
    expect(readout.textContent).not.toContain('·');
  });

  it('enforces 30-day passing semantics on evalModel fallback when fleet-metrics omits eval_coverage', () => {
    const rows: AgentRow[] = [
      { agent: 'fresh_passing', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
      { agent: 'failing_recent', env: 'staging', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Staging' },
      { agent: 'stale_passing', env: 'dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
    ];
    const evalRows = [
      makeEvalRow({ agent: 'fresh_passing', status: 'passing', lastRunAt: NOW - 5 * DAY_MS }),
      makeEvalRow({ agent: 'failing_recent', status: 'failing', lastRunAt: NOW - DAY_MS }),
      makeEvalRow({ agent: 'stale_passing', status: 'passing', lastRunAt: NOW - 45 * DAY_MS }),
    ];

    const data = makeHomeData(rows, { evalRows, hasAnyEval: true });
    const statuses = buildInventoryStatuses(data);
    // Only fresh_passing (1 of 3 = 33%) satisfies 30-day passing coverage.
    expect(statuses.get('eval-coverage')?.value).toBe('33%');
    expect(inventoryGroupSummary(data)).toBe('3 agents, 33% eval coverage');

    const envCov = buildInventoryEnvironmentCoverage(data, NOW);
    expect(envCov.buckets.map((b) => [b.label, b.covered, b.uncovered])).toEqual([
      ['Production', 1, 0],
      ['Staging', 0, 1],
      ['Development', 0, 1],
      ['Local', 0, 0],
    ]);
  });

  it('uses Hub eval_coverage breakdown for local passing agents while matching core universe across cards and chart', () => {
    const rows: AgentRow[] = [
      { agent: 'dev_cloud', env: 'dev', target: 'cloud_run', project: 'proj-one', where: 'projects/proj-one/locations/us-central1/services/dev_cloud', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
      { agent: 'dev_missing', env: 'dev', target: 'cloud_run', project: 'proj-one', where: 'projects/proj-one/locations/us-central1/services/dev_missing', state: 'missing', state_kind: 'missing', you_can: ['view'], stage: 'Dev' },
      { agent: 'local_pass', target: 'local', repo: '/tmp/r1', where: '/tmp/r1', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Build' },
      { agent: 'dup_local', target: 'local', repo: '/tmp/dup1', where: '/tmp/dup1', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Build' },
      { agent: 'dup_local', target: 'local', repo: '/tmp/dup2', where: '/tmp/dup2', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Build' },
      { agent: 'eval_rec', target: 'none', project: 'proj-one', where: 'proj-one', state: 'Eval results only', state_kind: 'not-deployed', you_can: ['view'], stage: 'Build' },
      // Extension actor with slash-separated where (no spaces) and discovered service
      { agent: 'ax_actor', kind: 'actor', target: 'ax', extension: 'ax', env: 'dev', where: 'proj-one/us-central1-a/fleet/ax', state: 'ready', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
      { agent: 'shadow_svc', env: 'prod', target: 'cloud_run', project: 'proj-one', where: 'proj-one / us-central1', state: 'unlisted', state_kind: 'unlisted', you_can: ['view'], stage: 'Prod' },
    ];
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: new Date(NOW - 7 * DAY_MS).toISOString(),
      end: new Date(NOW).toISOString(),
      metrics: [
        {
          id: 'eval_coverage',
          label: 'Eval coverage',
          unit: 'ratio',
          kind: 'ratio',
          value: 0.2,
          previous_value: null,
          delta: null,
          basis: { kind: 'measured', source: 'eval', label: 'Eval runs (30d passing)' },
          coverage: { measured: 5, in_scope: 5 },
          breakdown: [{ key: 'local_pass', label: 'local_pass', value: 1 }],
          source_id: 'eval',
        },
      ],
      agents: [
        { agent: 'dev_cloud', env: 'dev', target: 'cloud_run', values: { eval_coverage: { value: 0, basis: { kind: 'measured', source: 'eval' } } } },
      ],
      notes: [],
    };

    const data = makeHomeData(rows, { fleetMetrics, evalRows: [], hasAnyEval: false });
    const statuses = buildInventoryStatuses(data);

    // Core listed universe is 5 unique agents (extension actor disclosed in subtitle, dup_local counted once)
    expect(statuses.get('agents')?.value).toBe('5');
    expect(statuses.get('agents')?.detail).toBe('1 in extensions, 1 discovered');
    expect(statuses.get('cloud')?.value).toBe('1');
    expect(statuses.get('projects')?.value).toBe('1');
    expect(statuses.get('projects')?.detail).toBeUndefined();
    expect(statuses.get('projects')?.footerChart?.caption).toBe('3 cloud agents in 1 project');

    // Hub breakdown credits local_pass even though fleetMetrics.agents only carries dev_cloud
    expect(statuses.get('eval-coverage')?.value).toBe('20%');
    expect(statuses.get('eval-coverage')?.footerChart?.caption).toBe('1 evaluated, 1 passing');
    expect(inventoryGroupSummary(data)).toBe('5 agents, 20% eval coverage');

    const trendData = makeHomeData(rows, {
      fleetMetrics,
      evalRows: [],
      hasAnyEval: true,
      trend: [
        { day: 'Dec 14', startMs: NOW - 3 * DAY_MS, meanScore: 0.8, runCount: 2, regressedRuns: 0 },
        { day: 'Dec 15', startMs: NOW - 2 * DAY_MS, meanScore: 0.85, runCount: 3, regressedRuns: 0 },
        { day: 'Dec 16', startMs: NOW - DAY_MS, meanScore: 0.9, runCount: 4, regressedRuns: 0 },
      ],
    });
    const evalItem = buildInventoryCardItems(trendData).find((item) => item.key === 'eval-coverage')!;
    expect(evalItem.view).toBeUndefined();
    expect(evalItem.to).toEqual({ route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, query: { app: '', tab: '' } });
    expect(evalItem.status.footerChart?.points.map((pt) => pt.to)).toEqual([
      { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, query: { app: '', tab: '' } },
      { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, query: { app: '', tab: '' } },
      { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, query: { app: '', tab: '' } },
    ]);

    const envCov = buildInventoryEnvironmentCoverage(data, NOW);
    expect(envCov.latestDeployed).toBe(1);
    expect(envCov.buckets).toEqual([
      { key: 'prod', label: 'Production', covered: 0, uncovered: 0, total: 0, evalPct: null },
      { key: 'staging', label: 'Staging', covered: 0, uncovered: 0, total: 0, evalPct: null },
      { key: 'dev', label: 'Development', covered: 0, uncovered: 2, total: 2, evalPct: 0 },
      { key: 'local', label: 'Local', covered: 1, uncovered: 1, total: 2, evalPct: 50 },
      { key: 'other', label: 'Eval only', covered: 0, uncovered: 1, total: 1, evalPct: 0 },
    ]);
  });
});
