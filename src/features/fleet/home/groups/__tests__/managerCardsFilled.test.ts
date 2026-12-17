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
 * Manager Home cards over Hub facts (`fleet-metrics/v1`, `signals/v1`, `AgentRow.identity` / `registered` / `model`):
 * - Usage spikes reads `signals/v1` (`spend.spike`)
 * - No agent identity reads `row.identity` (sorted by `fleet-metrics/v1` spend)
 * - Unapproved models reads `row.model` + `signals/v1` / `source-status/v1`
 * - Honest unreported cards when the hub reports neither.
 */
import { describe, expect, it } from 'vitest';
import { ACC_AGENT_STAT_NONE, ACC_HUB_FOOTER_NONE, ACC_KM_F_MODELS_SPEND } from '../../../../../copy.ts';
import type { AgentRow, FleetMetricsDoc, SignalsDoc, SourceStatusDoc } from '../../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import { isManagerListedRow } from '../../../manager/managerSignals.ts';
import type { ManagerScopeState } from '../../../manager/managerModel.ts';
import { drawableMetrics } from '../../../../../platform/metrics/metricsModel.ts';
import { fleetKpiCatalog } from '../../../../../platform/metrics/fleetKpis.ts';
import { groupRowsByAgent } from '../../../../../platform/fleet/allAgentsModel.ts';
import type { ManagerHomeData } from '../../managerHomeContext.tsx';
import { buildCostModel } from '../costModel.ts';
import { buildGovernanceModel, defaultIdentityOf } from '../governanceModel.ts';

const NOW = Date.parse('2026-11-16T12:00:00Z');

function homeData(
  rows: readonly AgentRow[],
  opts: { fleetMetrics?: FleetMetricsDoc | null; signals?: SignalsDoc | null; sourcesStatus?: SourceStatusDoc | null } = {},
): ManagerHomeData {
  const listedRows = rows.filter(isManagerListedRow);
  const scope = {
    allRows: rows,
    scopedRows: rows,
    listedRows,
    byAgent: groupRowsByAgent(listedRows),
    allAgentsByAgent: groupRowsByAgent(rows),
    ownersByAgent: new Map<string, string>(),
  } as unknown as ManagerScopeState;
  return {
    scope,
    agentGroups: [],
    kpis: [],
    evals: {},
    fleetMetrics: opts.fleetMetrics ?? null,
    signals: opts.signals ?? null,
    sourcesStatus: opts.sourcesStatus ?? null,
    openAgent: () => {},
    openAgentIn: () => {},
  } as unknown as ManagerHomeData;
}

const card = (
  items: {
    key: string;
    status: {
      value: string;
      detail?: string;
      footer?: { rows: readonly unknown[]; empty?: string };
      footerChart?: { points: readonly unknown[]; unreported?: boolean; caption: string };
    };
  }[],
  key: string,
) => items.find((i) => i.key === key)!.status;

describe('Manager Home cards on real Hub facts', () => {
  it('fills Usage spikes from signals/v1 (`spend.spike`) and No agent identity from `row.identity`', () => {
    const rows: AgentRow[] = [
      {
        agent: 'cart_recovery_agent',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        identity: '123456789012-compute@developer.gserviceaccount.com',
        registered: true,
        model: 'gemini-2.5-pro',
      },
      {
        agent: 'checkout_assistant',
        env: 'prod',
        target: 'agent_runtime',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        identity: 'checkout@acme-prod.iam.gserviceaccount.com',
        registered: true,
        model: 'claude-sonnet-4',
      },
    ];
    const signals: SignalsDoc = {
      schema: 'signals/v1',
      signals: [
        {
          id: 'spend-spike:cart_recovery_agent',
          agent: 'cart_recovery_agent',
          env: 'prod',
          category: 'cost',
          kind: 'spend.spike',
          severity: 'high',
          title: '24h spend spike ($42.00 vs $10.00/day avg)',
          reason: 'Last 24 h spend exceeded 3x average.',
          evidence: { metric: 'spend_24h', value: 42, threshold: 30, detail: '7-day daily avg $10.00/day (4.2x)' },
          links: {},
          source: 'spend_spike',
          first_seen: '2026-11-16T00:00:00Z',
          last_seen: '2026-11-16T12:00:00Z',
          state: 'open',
          admitted_to_attention: true,
        },
        {
          id: 'gov-model:checkout_assistant',
          agent: 'checkout_assistant',
          env: 'prod',
          category: 'governance',
          kind: 'model.unapproved',
          severity: 'medium',
          title: 'Unapproved model claude-sonnet-4',
          reason: 'Model outside approved policy',
          evidence: { metric: 'model', value: 'claude-sonnet-4' },
          links: {},
          source: 'governance',
          first_seen: '2026-11-16T00:00:00Z',
          last_seen: '2026-11-16T12:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
      ],
      sources: [
        { source: 'spend_spike', category: 'cost', status: 'ready', count: 1 },
      ],
      notes: [],
    };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-09T00:00:00Z',
      end: '2026-11-16T00:00:00Z',
      metrics: [],
      agents: [
        {
          agent: 'cart_recovery_agent',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend_mtd: { value: 320, basis: { kind: 'estimated', source: 'catalog' } },
          },
        },
      ],
      notes: [],
    };

    const data = homeData(rows, { fleetMetrics, signals });

    const spikes = card(buildCostModel(data).items, 'spikes');
    expect(spikes.value).toBe('1');
    expect(spikes.footerChart).toBeUndefined();
    expect(spikes.footer?.rows.length).toBe(1);

    const gov = buildGovernanceModel(data);
    const identity = card(gov.items, 'identity');
    expect(identity.value).toBe('1');
    expect(identity.detail).toMatch(/in production$/);
    expect(identity.footerChart).toBeUndefined();
    expect(identity.footer?.rows.length).toBe(1);
    expect(gov.identityGaps?.[0]?.spendUsd).toBe(320);

    const models = card(gov.items, 'models');
    expect(models.value).toBe('1');
    expect(gov.unapproved.map((u) => u.agent)).toEqual(['checkout_assistant']);
  });

  it("breaks the Key metrics Spend card down by model, as Tokens beside it", async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    const rows = (await client.listAgents()).rows;
    const week = drawableMetrics(await client.getMetrics('7d'));
    const spend = fleetKpiCatalog({ rows, servingRows: 0, metrics: week }).find((e) => e.key === 'spend')!.status;
    expect(spend.footer?.label).toBe(ACC_KM_F_MODELS_SPEND);
    expect(spend.footer?.rows).toHaveLength(3);
    for (const r of spend.footer!.rows) expect(r.value).toMatch(/^\$/);
  });

  it('fills every Cost and Governance card and Spend by model directly from the enterprise scenario client with no overrides', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    const [list, fleetMetrics, signals, sourcesStatus] = await Promise.all([
      client.listAgents(),
      client.getFleetMetrics({ range: '7d' }),
      client.listSignals({ view: 'all' }),
      client.listSources(),
    ]);
    const data = homeData(list.rows, { fleetMetrics, signals, sourcesStatus });
    const cost = buildCostModel(data);
    const gov = buildGovernanceModel(data);

    // Spend by model breaks down by real models from `row.model`, never falling back to 100% Unspecified model.
    expect(cost.modelBars.length).toBeGreaterThanOrEqual(3);
    expect(cost.modelBars.some((b) => b.label.startsWith('gemini-'))).toBe(true);
    expect(cost.modelBars[0]!.label).not.toBe('Unspecified model');

    for (const key of ['spend', 'spend-mtd']) {
      const c = card(cost.items, key);
      expect(c.value, key).not.toBe(ACC_AGENT_STAT_NONE);
      expect(c.footerChart?.unreported, key).toBeFalsy();
      expect(Number(c.value.replace(/[^0-9.]/g, '')), key).toBeGreaterThan(0);
    }

    for (const key of ['spikes', 'limits']) {
      const c = card(cost.items, key);
      expect(c.value, key).not.toBe(ACC_AGENT_STAT_NONE);
      expect(c.footer?.rows.length, key).toBeGreaterThan(0);
      expect(Number(c.value.replace(/[^0-9.]/g, '')), key).toBeGreaterThan(0);
    }

    for (const key of ['shadow', 'identity', 'models']) {
      const c = card(gov.items, key);
      expect(c.value, key).not.toBe(ACC_AGENT_STAT_NONE);
      expect(c.footer?.rows.length, key).toBeGreaterThan(0);
      expect(c.footerChart, key).toBeUndefined();
      expect(Number(c.value.replace(/[^0-9.]/g, '')), key).toBeGreaterThan(0);
    }
  });

  it('keeps cards unreported on a hub that reports neither signals nor row.identity', () => {
    const row: AgentRow = {
      agent: 'billing_assistant',
      env: 'prod',
      target: 'cloud_run',
      where: 'p / us-central1',
      state: 'serving',
      state_kind: 'serving',
      you_can: ['view'],
      stage: 'Prod',
    };
    const data = homeData([row]);
    const spikes = card(buildCostModel(data).items, 'spikes');
    expect(spikes.footer?.rows).toEqual([]);
    expect(spikes.footer?.empty).toBe(ACC_HUB_FOOTER_NONE);
    expect(card(buildGovernanceModel(data).items, 'identity').value).toBe(ACC_AGENT_STAT_NONE);
  });
});

describe('defaultIdentityOf', () => {
  it('names the runtime defaults and leaves an agent its own account', () => {
    expect(defaultIdentityOf('123456789012-compute@developer.gserviceaccount.com')).toBe('compute');
    expect(defaultIdentityOf('service-123456789012@gcp-sa-aiplatform-re.iam.gserviceaccount.com')).toBe('runtime');
    expect(defaultIdentityOf('checkout-assistant@cymbal-prod.iam.gserviceaccount.com')).toBeNull();
  });
});
