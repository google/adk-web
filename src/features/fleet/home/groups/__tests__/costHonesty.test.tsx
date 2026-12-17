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
 * Verifies Cost & usage honesty over `fleet-metrics/v1` and `signals/v1`:
 * - Spend (range flow) and Month to date (stock) carry explicit basis + coverage + window in their hover cards
 * - Retires "Run spend" and "Spend to date" headline labels
 * - Agents with spend and no `budget.breach` signal / configured budget keep Limit breaches unreported
 * - `budget.breach` and `spend.spike` signals drive Limit breaches and Usage spikes
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../../../../contexts/ThemeContext.tsx';
import type {
  AgentRow,
  FleetMetricsDoc,
  MetricBasis,
  SignalRecord,
  SignalsDoc,
  SourceQueryDoc,
} from '../../../../../hub/types.ts';
import {
  ACC_AGENT_STAT_NONE,
  ACC_COST_ESTIMATE_NOTE,
  ACC_COST_NO_BUDGETS,
} from '../../../../../copy.ts';
import {
  ACC_MM_BILLING_RECONCILE_TITLE,
  ACC_MM_COST_LIMITS_SETUP,
  ACC_MM_COST_MODELS_FILTER_HINT,
  ACC_MM_COST_MTD_TITLE,
  ACC_MM_COST_SPEND_TITLE,
  ACC_MM_COST_SPIKES_SETUP,
} from '../../../../../copy/managerMetrics.ts';
import { ManagerHomeProvider, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { CostGroupBody } from '../CostGroup.tsx';
import { CostLimitsDetail, CostSpendDetail, CostSpikesDetail } from '../costDetails.tsx';
import { COST_DEFAULT_KEYS, buildCostModel, costGroupSummary } from '../costModel.ts';

afterEach(cleanup);

const makeRow = (agent: string, model?: string): AgentRow => ({
  agent,
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  project: 'acme-prod',
  env: 'prod',
  state: 'serving',
  stage: 'Prod',
  you_can: ['view'],
  ...(model ? { model } : {}),
});

function homeData(
  agents: readonly [string, readonly AgentRow[]][],
  fleetMetrics: FleetMetricsDoc | null = null,
  signals: SignalsDoc | null = null,
  extras: Partial<ManagerHomeData> = {},
): ManagerHomeData {
  const byAgent = new Map(agents);
  const ownersByAgent = new Map<string, string | null>(
    agents.map(([name]) => [name, null]),
  );
  return {
    scope: { byAgent, ownersByAgent },
    kpis: [],
    fleetMetrics,
    signals,
    openAgentIn: () => {},
    ...extras,
  } as unknown as ManagerHomeData;
}

const renderCostView = (data: ManagerHomeData, node: React.ReactNode) =>
  render(
    <ThemeProvider>
      <MemoryRouter>
        <ManagerHomeProvider value={data}>{node}</ManagerHomeProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );

describe('Manager Cost & usage over fleet-metrics/v1 and signals/v1', () => {
  it('leaves high-spend agents unflagged and limits unreported when no budget source or breach signal exists', () => {
    const basis: MetricBasis = { kind: 'estimated', source: 'catalog', label: 'Estimated · list price' };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Spend',
          unit: 'usd',
          kind: 'flow',
          value: 780,
          basis,
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'spend_mtd',
          label: 'Month to date',
          unit: 'usd',
          kind: 'stock',
          value: 1420,
          basis: { kind: 'estimated', source: 'catalog', label: 'Estimated · month to date' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'research_synthesizer',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: { value: 780, basis },
            spend_mtd: { value: 1420, basis },
          },
        },
      ],
      notes: [],
    };
    const data = homeData([['research_synthesizer', [makeRow('research_synthesizer', 'gemini-2.5-pro')]]], fleetMetrics);

    const model = buildCostModel(data);
    expect(model.measured).toHaveLength(1);
    expect(model.measured[0]).toMatchObject({
      agent: 'research_synthesizer',
      model: 'gemini-2.5-pro',
      spendUsd: 780,
      spendMtdUsd: 1420,
    });
    expect(model.breaches).toEqual([]);

    const spendCard = model.statuses.get('spend')!;
    expect(spendCard.title).toBe(ACC_MM_COST_SPEND_TITLE);
    expect(spendCard.title).not.toMatch(/Spend to date|Run spend/);
    expect(spendCard.value).toBe('$780');
    // The basis, coverage and window are in the hover card, never under the figure.
    expect(spendCard.detail).toBeUndefined();
    expect(spendCard.hover?.meta).toBe('Last 7 days');
    expect(spendCard.hover?.bullets?.map((b) => b.text)).toEqual(['Estimated · list price', '1 of 1 agent measured']);

    const mtdCard = model.statuses.get('spend-mtd')!;
    expect(mtdCard.title).toBe(ACC_MM_COST_MTD_TITLE);
    expect(mtdCard.value).toBe('$1,420');
    expect(mtdCard.detail).toBeUndefined();
    expect(mtdCard.hover?.bullets?.map((b) => b.text)).toEqual(['Estimated · month to date', '1 of 1 agent measured']);

    const limits = model.statuses.get('limits')!;
    expect(limits.value).toBe(ACC_AGENT_STAT_NONE);
    expect(limits.footerChart).toBeUndefined();
    expect(limits.footer?.rows).toEqual([]);
    expect(limits.footer?.empty).toBe(ACC_COST_NO_BUDGETS);

    expect(costGroupSummary(data)).toBe('Spend $780, Month to date $1,420');

    renderCostView(data, <CostSpendDetail />);
    const spendTable = document.getElementById('acc-detail-cost-spend-table')!;
    expect(spendTable.textContent).toContain('research_synthesizer');
    expect(spendTable.textContent).toContain('$780');
    expect(spendTable.textContent).toContain('$1,420');
    expect(spendTable.textContent).not.toContain('Spend to date');
    expect(spendTable.textContent).not.toContain('$500');
    expect(document.getElementById('acc-detail-cost-spend-note')?.textContent).toBe(ACC_COST_ESTIMATE_NOTE);
    cleanup();

    renderCostView(data, <CostLimitsDetail />);
    expect(document.getElementById('acc-detail-cost-limits-unreported')).toBeTruthy();
    expect(document.getElementById('acc-detail-cost-limits-table')).toBeNull();
  });

  it('drives Limit breaches and Usage spikes from signals/v1 (budget.breach, spend.spike)', () => {
    const signalsList: SignalRecord[] = [
      {
        id: 'budget:budgeted_over:mtd',
        agent: 'budgeted_over',
        env: 'prod',
        category: 'cost',
        kind: 'budget.breach',
        severity: 'high',
        title: 'Monthly budget exceeded ($600.00 / $400.00)',
        reason: 'Month-to-date spend ($600.00) exceeded the $400.00 monthly budget.',
        evidence: { metric: 'spend_mtd', value: 600, threshold: 400 },
        links: { fix_route: '/agents/budgeted_over/monitoring' },
        source: 'budget',
        first_seen: '2026-11-22T00:00:00Z',
        last_seen: '2026-11-23T00:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
      {
        id: 'spend-spike:spiky_bot',
        agent: 'spiky_bot',
        env: 'prod',
        category: 'cost',
        kind: 'spend.spike',
        severity: 'high',
        title: '24h spend spike ($48.00 vs $10.00/day avg)',
        reason: 'Last 24 h spend ($48.00) exceeded 3x the 7-day daily average.',
        evidence: { metric: 'spend_24h', value: 48, threshold: 30, detail: '7-day daily avg $10.00/day (4.8x)' },
        links: { fix_route: '/agents/spiky_bot/monitoring' },
        source: 'spend_spike',
        first_seen: '2026-11-23T00:00:00Z',
        last_seen: '2026-11-23T00:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
    ];
    const signals: SignalsDoc = {
      schema: 'signals/v1',
      signals: signalsList,
      sources: [
        { source: 'budget', category: 'cost', status: 'ready', count: 1 },
        { source: 'spend_spike', category: 'cost', status: 'ready', count: 1 },
      ],
      notes: [],
    };
    const data = homeData(
      [
        ['budgeted_over', [makeRow('budgeted_over')]],
        ['spiky_bot', [makeRow('spiky_bot')]],
      ],
      null,
      signals,
    );

    const model = buildCostModel(data);
    expect(model.breaches.map((b) => b.agent)).toEqual(['budgeted_over']);
    expect(model.spikes.map((s) => s.agent)).toEqual(['spiky_bot']);
    expect(model.statuses.get('limits')?.value).toBe('1');
    expect(model.statuses.get('spikes')?.value).toBe('1');

    renderCostView(data, <CostLimitsDetail />);
    const limitsTable = document.getElementById('acc-detail-cost-limits-table')!;
    expect(limitsTable.textContent).toContain('budgeted_over');
    expect(limitsTable.textContent).toContain('$600');
    expect(limitsTable.textContent).toContain('$400');
    // The table is the list: no signal cards repeat its rows, and Manager answers nothing.
    expect(document.getElementById('acc-detail-cost-limits-signals')).toBeNull();
    expect(document.querySelector('[data-acc-signal-row]')).toBeNull();
    cleanup();

    renderCostView(data, <CostSpikesDetail />);
    const spikesTable = document.getElementById('acc-detail-cost-spikes-table')!;
    expect(spikesTable.textContent).toContain('spiky_bot');
    expect(spikesTable.textContent).toContain('$48');
    expect(document.getElementById('acc-detail-cost-spikes-signals')).toBeNull();
    expect(document.querySelector('[data-acc-signal-row]')).toBeNull();
  });

  it('builds Spend by model from fleet-metrics by_model when row.model is absent, and falls back to Model not recorded', () => {
    const basis: MetricBasis = { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' };
    const withByModel: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 0.0172,
          basis,
          coverage: { measured: 1, in_scope: 1 },
          by_model: [{ key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 0.0172, share: 1 }],
        },
      ],
      agents: [
        {
          agent: 'pirate-r8-b386',
          env: 'dev',
          target: 'cloud_run',
          values: {
            spend: {
              value: 0.0172,
              basis,
              by_model: [{ key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 0.0172, share: 1 }],
            },
          },
        },
      ],
      notes: [],
    };
    const model = buildCostModel(homeData([['pirate-r8-b386', [makeRow('pirate-r8-b386')]]], withByModel));
    expect(model.modelBars.map((b) => b.label)).toEqual(['gemini-2.5-flash-lite']);
    expect(model.measured[0]?.model).toBe('gemini-2.5-flash-lite');

    const withoutModel: FleetMetricsDoc = {
      ...withByModel,
      metrics: [{ ...withByModel.metrics[0], by_model: undefined }],
      agents: [{ ...withByModel.agents[0], values: { spend: { value: 0.0172, basis } } }],
    };
    const fallback = buildCostModel(homeData([['pirate-r8-b386', [makeRow('pirate-r8-b386')]]], withoutModel));
    expect(fallback.modelBars.map((b) => b.label)).toEqual(['Model not recorded']);
    expect(fallback.modelBars[0]?.unattributed).toBe(true);
    expect(fallback.measured[0]?.model).toBe('Model not recorded');

    // When total spend includes non-trace/unattributed spend beyond by_model, add an explicit residual bar so shares sum to 100%.
    const withUnattributed: FleetMetricsDoc = {
      ...withByModel,
      metrics: [
        {
          ...withByModel.metrics[0],
          value: 10,
          by_model: [{ key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 6, share: 1 }],
        },
      ],
    };
    const partial = buildCostModel(homeData([['pirate-r8-b386', [makeRow('pirate-r8-b386')]]], withUnattributed));
    expect(partial.modelBars.map((b) => [b.label, b.value, Boolean(b.unattributed)])).toEqual([
      ['gemini-2.5-flash-lite', '$6.00 (60%)', false],
      ['Other / not attributed', '$4.00 (40%)', true],
    ]);

    // Tiny non-zero model shares format as (<1%), never (0%), while unattributed stays flagged.
    const withTinyShares: FleetMetricsDoc = {
      ...withByModel,
      metrics: [
        {
          ...withByModel.metrics[0],
          value: 1.01,
          by_model: [
            { key: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen', value: 0.024, share: 0.6 },
            { key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 0.0023, share: 0.4 },
          ],
        },
      ],
    };
    const tiny = buildCostModel(homeData([['pirate-r8-b386', [makeRow('pirate-r8-b386')]]], withTinyShares));
    expect(tiny.modelBars.map((b) => [b.label, b.value, Boolean(b.unattributed)])).toEqual([
      ['gemini-4-hydrogen', '$0.024 (2%)', false],
      ['claude-sonnet-5-5', '$0.0023 (<1%)', false],
      ['Other / not attributed', '$0.98 (97%)', true],
    ]);
  });

  it('says in the Month to date hover card why the hub left it unmeasured', () => {
    const caveat = 'Month-to-date spend is not computed on the team instance yet.';
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend_mtd',
          label: 'Month to date',
          unit: 'usd',
          kind: 'stock',
          value: null,
          basis: { kind: 'unmeasured', source: 'cloud_trace', label: 'Month to date · Cloud Trace', caveats: [caveat] },
          coverage: { measured: 0, in_scope: 1 },
        },
      ],
      agents: [],
      notes: [],
    };
    const mtdCard = buildCostModel(homeData([['quiet', [makeRow('quiet')]]], fleetMetrics)).statuses.get('spend-mtd')!;
    expect(mtdCard.value).toBe(ACC_AGENT_STAT_NONE);
    expect(mtdCard.hover?.bullets?.map((b) => b.text)).toEqual(['Unmeasured: Month to date · Cloud Trace', caveat]);
  });

  it('supplements partial fleet by_model with row.model for unattributed agents and excludes local rows on deployed fleets', () => {
    const deployedA: AgentRow = { ...makeRow('agent-a'), model: 'gemini-3.8-flash' };
    const deployedB: AgentRow = { ...makeRow('agent-b'), model: 'gemini-2.5-pro' };
    const localOnly: AgentRow = {
      ...makeRow('local-bot'),
      env: 'local',
      target: 'local',
      state: 'linked',
      state_kind: 'local',
      stage: 'Build',
      model: 'gemini-2.5-flash-lite',
    };

    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 2.0,
          basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' },
          coverage: { measured: 2, in_scope: 2 },
          // Only agent-a had trace-level by_model; agent-b ($1.20) has row.model; $0.40 is truly unattributed.
          by_model: [{ key: 'gemini-3.8-flash', label: 'gemini-3.8-flash', value: 0.4, share: 1 }],
        },
      ],
      agents: [
        {
          agent: 'agent-a',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: {
              value: 0.4,
              basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' },
              by_model: [{ key: 'gemini-3.8-flash', label: 'gemini-3.8-flash', value: 0.4, share: 1 }],
            },
          },
        },
        {
          agent: 'agent-b',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: {
              value: 1.2,
              basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' },
            },
          },
        },
        // Local-only agent included in fleetMetrics.agents[] by hub, must NOT leak into deployed spend rollups/footer.
        {
          agent: 'local-bot',
          env: 'local',
          target: 'local',
          values: {
            spend: {
              value: 5.0,
              basis: { kind: 'estimated', source: 'local', label: 'Estimated · list price' },
              by_model: [{ key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 5.0, share: 1 }],
            },
          },
        },
      ],
      notes: [],
    };

    const model = buildCostModel(
      homeData(
        [
          ['agent-a', [deployedA]],
          ['agent-b', [deployedB]],
          ['local-bot', [localOnly]],
        ],
        fleetMetrics,
      ),
    );

    // Local-only agent is excluded from deployed measured list & footer count (matches 2 measured in coverage).
    expect(model.measured.map((m) => m.agent)).toEqual(['agent-b', 'agent-a']);
    expect(model.statuses.get('spend')?.footerChart?.caption).toContain('2 agents');

    // Both gemini-2.5-pro (from agent-b row.model) and gemini-3.8-flash (from trace by_model) appear;
    // only the remaining $0.40 becomes Other / not attributed, and local-bot's model never leaks in.
    expect(model.modelBars.map((b) => [b.label, b.value, Boolean(b.unattributed)])).toEqual([
      ['gemini-2.5-pro', '$1.20 (60%)', false],
      ['gemini-3.8-flash', '$0.40 (20%)', false],
      ['Other / not attributed', '$0.40 (20%)', true],
    ]);
  });

  it('surfaces caveats, daily spend trend, partial denominators, MTD elapsed rate, token cache hit %, billing reconciliation, and setup guidance', () => {
    const caveat = 'Unpriced models in window: gemini-4-custom.';
    const basis: MetricBasis = {
      kind: 'estimated',
      source: 'cloudbilling_catalog',
      label: 'Estimated · list price',
      caveats: [caveat],
    };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 150,
          previous_value: 100,
          delta: 50,
          basis,
          coverage: { measured: 1, in_scope: 4 },
          series: [
            { start: '2026-11-17T00:00:00Z', value: 20 },
            { start: '2026-11-19T00:00:00Z', value: 50 },
            { start: '2026-11-22T00:00:00Z', value: 80 },
          ],
        },
        {
          id: 'spend_mtd',
          label: 'Month to date',
          unit: 'usd',
          kind: 'stock',
          value: 460,
          basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · month to date', caveats: [caveat] },
          coverage: { measured: 1, in_scope: 4 },
        },
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'flow',
          value: 50_000,
          basis: { kind: 'measured', source: 'bigquery', label: 'Tokens · BigQuery' },
          coverage: { measured: 1, in_scope: 4 },
          breakdown: [
            { key: 'uncached_input', label: 'Uncached input', value: 18_000, share: 0.36 },
            { key: 'cached_input', label: 'Cached input', value: 22_000, share: 0.44 },
            { key: 'output', label: 'Output', value: 10_000, share: 0.2 },
          ],
        },
      ],
      agents: [
        {
          agent: 'triage_bot',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: { value: 150, basis },
            spend_mtd: { value: 460, basis },
            tokens: {
              value: 50_000,
              basis: { kind: 'measured', source: 'bigquery' },
              breakdown: [
                { key: 'uncached_input', label: 'Uncached input', value: 18_000, share: 0.36 },
                { key: 'cached_input', label: 'Cached input', value: 22_000, share: 0.44 },
                { key: 'output', label: 'Output', value: 10_000, share: 0.2 },
              ],
            },
          },
        },
      ],
      notes: [],
    };
    const billingQuery: SourceQueryDoc = {
      schema: 'source-query/v1',
      source: 'cloud_billing_export',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      measures: [
        {
          id: 'project_vertex_spend',
          label: 'Project Vertex spend',
          unit: 'usd',
          kind: 'flow',
          value: 162.5,
          basis: { kind: 'reported', source: 'cloud_billing_export', caveats: ['$12.50 in Vertex AI billed spend lacks `adk_agent` labels.'] },
        },
        {
          id: 'agent_billed_spend',
          label: 'Agent billed spend',
          unit: 'usd',
          kind: 'flow',
          value: 150,
          basis: { kind: 'reported', source: 'cloud_billing_export' },
        },
      ],
      notes: [],
    };
    const data = homeData(
      [['triage_bot', [makeRow('triage_bot', 'gemini-2.5-flash')]]],
      fleetMetrics,
      null,
      {
        kpis: [
          {
            key: 'tokens',
            status: {
              id: 'k-tokens',
              title: 'Tokens',
              value: '50K',
              series: { values: [10_000, 15_000, 25_000], points: ['d1', 'd2', 'd3'], label: 'Tokens' },
            },
          },
        ],
        billingQuery,
      },
    );

    const model = buildCostModel(data);
    const spend = model.statuses.get('spend')!;
    expect(spend.change?.direction).toBe('up');
    expect(spend.change?.tone).toBe('neutral');
    expect(spend.change?.amount).toBe('50.0%');
    expect(spend.footerChart?.kind).toBe('line');
    expect(spend.footerChart?.points).toHaveLength(3);
    expect(spend.footerChart?.caption).toBe('1 of 4 agents, top agent 100%');
    expect(spend.hover?.bullets?.some((b) => b.attr === 'data-acc-readout-caveat' && b.text === caveat)).toBe(true);

    const mtd = model.statuses.get('spend-mtd')!;
    expect(mtd.footerChart?.caption).toBe('$20.00/day avg, 1 of 4 agents');
    expect(mtd.hover?.bullets?.some((b) => b.attr === 'data-acc-readout-caveat' && b.text === caveat)).toBe(true);

    const tokens = model.statuses.get('tokens')!;
    expect(tokens.footerChart?.caption).toBe('55% cached input');

    renderCostView(data, <CostSpendDetail />);
    const reconcile = document.getElementById('acc-detail-cost-billing-reconcile')!;
    expect(reconcile.textContent).toContain(ACC_MM_BILLING_RECONCILE_TITLE);
    expect(reconcile.textContent).toContain('$150');
    expect(reconcile.textContent).toContain('$163');
    expect(document.getElementById('acc-detail-cost-spend-table')!.textContent).toContain('50K');
    expect(document.getElementById('acc-detail-cost-spend-table')!.textContent).toContain('55%');
    cleanup();

    renderCostView(data, <CostLimitsDetail />);
    expect(document.getElementById('acc-detail-cost-limits-unreported')?.textContent).toBe(ACC_MM_COST_LIMITS_SETUP);
    cleanup();

    renderCostView(data, <CostSpikesDetail />);
    expect(document.getElementById('acc-detail-cost-spikes')?.textContent).toBe(ACC_MM_COST_SPIKES_SETUP);
  });

  it('withholds cache-hit % when fleet or agent token breakdowns mix 2-way and 3-way rows', () => {
    const basis: MetricBasis = { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' };
    const mixedMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 40,
          basis,
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'flow',
          value: 20_000,
          basis: { kind: 'measured', source: 'bigquery', label: 'Tokens · BigQuery' },
          coverage: { measured: 1, in_scope: 1 },
          breakdown: [
            { key: 'input', label: 'Input', value: 6_000, share: 0.3 },
            { key: 'cached_input', label: 'Cached input', value: 8_000, share: 0.4 },
            { key: 'output', label: 'Output', value: 6_000, share: 0.3 },
          ],
        },
      ],
      agents: [
        {
          agent: 'mixed_bot',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: { value: 25, basis },
            tokens: {
              value: 12_000,
              basis: { kind: 'measured', source: 'bigquery' },
              breakdown: [
                { key: 'uncached_input', label: 'Uncached input', value: 4_000, share: 0.33 },
                { key: 'cached_input', label: 'Cached input', value: 4_000, share: 0.33 },
                { key: 'output', label: 'Output', value: 4_000, share: 0.34 },
              ],
            },
          },
        },
        {
          agent: 'mixed_bot',
          env: 'staging',
          target: 'cloud_run',
          values: {
            spend: { value: 15, basis },
            tokens: {
              value: 8_000,
              basis: { kind: 'measured', source: 'bigquery' },
              breakdown: [
                { key: 'input', label: 'Input', value: 5_000, share: 0.625 },
                { key: 'output', label: 'Output', value: 3_000, share: 0.375 },
              ],
            },
          },
        },
      ],
      notes: [],
    };
    const data = homeData(
      [['mixed_bot', [makeRow('mixed_bot', 'gemini-2.5-flash')]]],
      mixedMetrics,
      null,
      {
        kpis: [
          {
            key: 'tokens',
            status: {
              id: 'k-tokens',
              title: 'Tokens',
              value: '20K',
              detail: '20K in range',
              series: { values: [5_000, 7_000, 8_000], points: ['d1', 'd2', 'd3'], label: 'Tokens' },
            },
          },
        ],
      },
    );
    const model = buildCostModel(data);
    expect(model.measured[0]?.cacheHitPct).toBeNull();
    expect(model.statuses.get('tokens')?.footerChart?.caption).toBe('20K in range');
  });

  it('defaults Cost & usage to Tokens instead of Limit breaches and renders top-aligned interactive Spend by model', () => {
    expect(COST_DEFAULT_KEYS).toEqual(['spend', 'spend-mtd', 'spikes', 'tokens']);

    const basis: MetricBasis = { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 53.5,
          basis,
          coverage: { measured: 2, in_scope: 2 },
          by_model: [
            { key: 'gemini-3.8-flash', label: 'gemini-3.8-flash', value: 52.43, share: 0.98 },
            { key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 1.07, share: 0.02 },
          ],
        },
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'flow',
          value: 18_400_000,
          basis: { kind: 'measured', source: 'bigquery', label: 'Tokens · BigQuery' },
          coverage: { measured: 2, in_scope: 2 },
        },
      ],
      agents: [
        {
          agent: 'triage_bot',
          env: 'prod',
          target: 'cloud_run',
          values: { spend: { value: 52.43, basis } },
        },
        {
          agent: 'summary_bot',
          env: 'prod',
          target: 'cloud_run',
          values: { spend: { value: 1.07, basis } },
        },
      ],
      notes: [],
    };
    const data = homeData(
      [
        ['triage_bot', [makeRow('triage_bot', 'gemini-3.8-flash')]],
        ['summary_bot', [makeRow('summary_bot', 'claude-sonnet-5-5')]],
      ],
      fleetMetrics,
    );

    const Where: React.FC = () => {
      const loc = useLocation();
      return <span data-testid="where">{`${loc.pathname}${loc.search}`}</span>;
    };

    const { getByTestId } = renderCostView(
      data,
      <>
        <CostGroupBody />
        <Where />
      </>,
    );

    expect(document.getElementById('acc-g2-tokens')).toBeTruthy();
    expect(document.getElementById('acc-g2-limits')).toBeNull();

    const tailCard = document.querySelector<HTMLElement>('[data-acc-status-tail-card]')!;
    expect(tailCard.textContent).toContain('2 models');
    expect(tailCard.textContent).toContain(ACC_MM_COST_MODELS_FILTER_HINT);
    const tailBody = tailCard.querySelector<HTMLElement>('[data-acc-status-tail-body]')!;
    expect(tailBody.className).not.toContain('mt-auto');
    const tailCaption = tailCard.querySelector<HTMLElement>('[data-acc-status-tail-caption]')!;
    expect(tailCaption.className).toContain('mt-auto');

    const modelBtn = Array.from(tailCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('gemini-3.8-flash'),
    )!;
    expect(modelBtn).toBeTruthy();
    fireEvent.click(modelBtn);
    expect(getByTestId('where').textContent).toContain('/fleet-detail/cost/spend');
    expect(getByTestId('where').textContent).toContain('search=gemini-3.8-flash');
  });

  it('uses neutral tone for Spend change and suppresses it when previous_value < 0.01', () => {
    const basis: MetricBasis = { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' };
    const makeMetrics = (previousValue: number): FleetMetricsDoc => ({
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 10,
          previous_value: previousValue,
          basis,
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [{ agent: 'triage_bot', env: 'prod', target: 'cloud_run', values: { spend: { value: 10, basis } } }],
      notes: [],
    });

    const suppressed = buildCostModel(homeData([['triage_bot', [makeRow('triage_bot')]]], makeMetrics(0.005)));
    expect(suppressed.statuses.get('spend')?.change).toBeUndefined();

    const neutralDown = buildCostModel(homeData([['triage_bot', [makeRow('triage_bot')]]], makeMetrics(20)));
    expect(neutralDown.statuses.get('spend')?.change).toMatchObject({
      direction: 'down',
      tone: 'neutral',
      amount: '50.0%',
    });

    const atThreshold = buildCostModel(homeData([['triage_bot', [makeRow('triage_bot')]]], makeMetrics(0.01)));
    expect(atThreshold.statuses.get('spend')?.change?.tone).toBe('neutral');
  });
});
