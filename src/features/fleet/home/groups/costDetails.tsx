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
 * Group 2 (`Cost & usage`) detail views (`cost.spend`, `cost.spikes`, `cost.limits`) reached via `fleet-detail/<group>/<detail>`.
 */
import React, { useMemo } from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_COST_BUDGET,
  ACC_COST_COL_ALLOWED,
  ACC_COST_COL_BASIS,
  ACC_COST_COL_LIMIT,
  ACC_COST_COL_NOW,
  ACC_COST_ESTIMATE_NOTE,
  ACC_COST_HINT_NOW,
  ACC_COST_NO_SPEND,
  ACC_COL_SPEND_DAY,
  ACC_DETAIL_LIMITS,
  ACC_DETAIL_SPIKES,
  ACC_G4_COL_MODEL,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_SEARCH_SPEND,
  ACC_SEARCH_SPIKES,
  ADK_NAV_MONITORING,
  accCostOpenAgent,
  accPickOpen,
} from '../../../../copy.ts';
import {
  ACC_MM_BILLING_AGENT_LABEL,
  ACC_MM_BILLING_ESTIMATED_LABEL,
  ACC_MM_BILLING_PROJECT_LABEL,
  ACC_MM_BILLING_RECONCILE_TITLE,
  ACC_MM_COST_COL_CACHE_HIT,
  ACC_MM_COST_COL_MTD,
  ACC_MM_COST_COL_TOKENS,
  ACC_MM_COST_LIMITS_SETUP,
  ACC_MM_COST_NO_BREACHES,
  ACC_MM_COST_NO_SPIKES,
  ACC_MM_COST_SPEND_TITLE,
  ACC_MM_COST_SPIKES_SETUP,
  ACC_MM_COST_SPIKE_COL_SIGNAL,
} from '../../../../copy/managerMetrics.ts';
import { formatReadoutBasis, formatReadoutValue } from '../../../../platform/metrics/readout/index.ts';
import { ROUTES } from '../../../../routes.ts';
import { SectionCard } from '../../../../ui/shared/calm/SectionCard.tsx';
import {
  FactAgent,
  FactCode,
  FactCount,
  FactMoney,
  FactMuted,
  FactOwner,
  FactPercent,
  FactText,
  HomeFactTable,
  type HomeFactColumn,
} from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import {
  buildCostModel,
  type CostBreachEntry,
  type CostMeasuredEntry,
  type UsageSpikeEntry,
} from './costModel.ts';
import { HubUnreportedCard } from './HubUnreported.tsx';

const SPEND_COLUMNS: readonly HomeFactColumn<CostMeasuredEntry>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-cost-spend-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'model',
    label: ACC_G4_COL_MODEL,
    shrink: true,
    value: (r) => r.model,
    facet: {
      param: 'model',
      values: (r) => (r.model ? [r.model] : []),
    },
    cell: (r) => <FactCode text={r.model} />,
  },
  {
    key: 'spend',
    label: ACC_MM_COST_SPEND_TITLE,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.spendUsd,
    cell: (r) => <FactMoney value={r.spendUsd} />,
  },
  {
    key: 'mtd',
    label: ACC_MM_COST_COL_MTD,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.spendMtdUsd,
    cell: (r) => <FactMoney value={r.spendMtdUsd} />,
  },
  {
    key: 'tokens',
    label: ACC_MM_COST_COL_TOKENS,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.tokens,
    cell: (r) => <FactCount value={r.tokens} compact />,
  },
  {
    key: 'cacheHit',
    label: ACC_MM_COST_COL_CACHE_HIT,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.cacheHitPct,
    cell: (r) => <FactPercent value={r.cacheHitPct !== null ? r.cacheHitPct / 100 : null} />,
  },
  {
    key: 'basis',
    label: ACC_COST_COL_BASIS,
    shrink: true,
    value: (r) => formatReadoutBasis(r.basis).text,
    cell: (r) => <FactMuted text={formatReadoutBasis(r.basis).text} />,
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    fill: true,
    floor: 140,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
];

const LIMIT_COLUMNS: readonly HomeFactColumn<CostBreachEntry>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-cost-limit-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'limit',
    label: ACC_COST_COL_LIMIT,
    shrink: true,
    value: () => ACC_COST_BUDGET,
    cell: () => <FactText text={ACC_COST_BUDGET} />,
  },
  {
    key: 'now',
    label: ACC_COST_COL_NOW,
    hint: ACC_COST_HINT_NOW,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.spendMtdUsd,
    cell: (r) => <FactMoney value={r.spendMtdUsd} />,
  },
  {
    key: 'allowed',
    label: ACC_COST_COL_ALLOWED,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.budgetUsd,
    cell: (r) => (r.budgetUsd !== null ? <FactMoney value={r.budgetUsd} /> : <FactText text={ACC_AGENT_STAT_NONE} />),
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    fill: true,
    floor: 140,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
];

export const CostSpendDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { measured, totalSpend } = useMemo(() => buildCostModel(data), [data]);
  if (measured.length === 0) {
    return <HubUnreportedCard id="acc-detail-cost-spend-unreported" />;
  }
  const hasEstimated = measured.some((e) => e.basis.kind === 'estimated');
  const projectBilled = data.billingQuery?.measures.find((m) => m.id === 'project_vertex_spend');
  const agentBilled = data.billingQuery?.measures.find((m) => m.id === 'agent_billed_spend');
  const showBillingStrip =
    projectBilled !== undefined && projectBilled.value !== null && Number.isFinite(projectBilled.value);
  const billingCaveats = [
    ...(projectBilled?.basis?.caveats ?? []),
    ...(agentBilled?.basis?.caveats ?? []),
  ].filter((c, idx, arr) => c.trim().length > 0 && arr.indexOf(c) === idx);
  return (
    <>
      {showBillingStrip && (
        <SectionCard id="acc-detail-cost-billing-reconcile" className="mb-4">
          <h3 className="title-small text-ui-on-surface mb-2">{ACC_MM_BILLING_RECONCILE_TITLE}</h3>
          <div className="flex flex-wrap gap-6 tabular-nums">
            <div>
              <div className="body-small text-ui-on-surface-variant">{ACC_MM_BILLING_ESTIMATED_LABEL}</div>
              <div className="title-small text-ui-on-surface">{formatReadoutValue(totalSpend, 'usd')}</div>
            </div>
            <div>
              <div className="body-small text-ui-on-surface-variant">{ACC_MM_BILLING_PROJECT_LABEL}</div>
              <div className="title-small text-ui-on-surface">{formatReadoutValue(projectBilled.value, 'usd')}</div>
            </div>
            {agentBilled && agentBilled.value !== null && Number.isFinite(agentBilled.value) && (
              <div>
                <div className="body-small text-ui-on-surface-variant">{ACC_MM_BILLING_AGENT_LABEL}</div>
                <div className="title-small text-ui-on-surface">{formatReadoutValue(agentBilled.value, 'usd')}</div>
              </div>
            )}
          </div>
          {billingCaveats.length > 0 && (
            <p className="mt-2 body-small text-ui-on-surface-variant">{billingCaveats.join(' ')}</p>
          )}
        </SectionCard>
      )}
      <HomeFactTable
        id="acc-detail-cost-spend"
        label={ACC_MM_COST_SPEND_TITLE}
        columns={SPEND_COLUMNS}
        rows={measured}
        rowKey={(r) => r.agent}
        initialSort={{ key: 'spend', descending: true }}
        open={{
          label: (r) => accCostOpenAgent(r.agent),
          onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, r.agent),
        }}
        empty={ACC_COST_NO_SPEND}
        search={{
          placeholder: ACC_SEARCH_SPEND,
          text: (r) => `${r.agent} ${r.model} ${r.owner ?? ''}`,
          initial: initialSearch,
        }}
      />
      {hasEstimated && (
        <p id="acc-detail-cost-spend-note" className="mt-3 body-small text-ui-on-surface-variant">
          {ACC_COST_ESTIMATE_NOTE}
        </p>
      )}
    </>
  );
};

const SPIKE_COLUMNS: readonly HomeFactColumn<UsageSpikeEntry>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-cost-spike-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'day',
    label: ACC_COL_SPEND_DAY,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.dayUsd,
    cell: (r) => <FactMoney value={r.dayUsd} />,
  },
  {
    key: 'threshold',
    label: ACC_COST_COL_ALLOWED,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.thresholdUsd,
    cell: (r) => <FactMoney value={r.thresholdUsd} />,
  },
  {
    key: 'signal',
    label: ACC_MM_COST_SPIKE_COL_SIGNAL,
    fill: true,
    floor: 200,
    value: (r) => r.detail,
    cell: (r) => <FactText text={r.detail} />,
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    fill: true,
    floor: 140,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
];

export const CostSpikesDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { spikes, spikesMeasured } = useMemo(() => buildCostModel(data), [data]);
  if (!spikesMeasured) return <HubUnreportedCard id="acc-detail-cost-spikes" message={ACC_MM_COST_SPIKES_SETUP} />;
  return (
    <HomeFactTable
      id="acc-detail-cost-spikes"
      label={ACC_DETAIL_SPIKES}
      columns={SPIKE_COLUMNS}
      rows={spikes}
      rowKey={(r) => r.signal.id}
      initialSort={{ key: 'day', descending: true }}
      open={{
        label: (r) => accPickOpen(r.agent, ADK_NAV_MONITORING),
        onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_MONITORING, r.agent),
      }}
      empty={ACC_MM_COST_NO_SPIKES}
      search={{
        placeholder: ACC_SEARCH_SPIKES,
        text: (r) => `${r.agent} ${r.detail} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};

export const CostLimitsDetail: React.FC = () => {
  const data = useManagerHomeData();
  const { breaches, breachesMeasured } = useMemo(() => buildCostModel(data), [data]);

  if (!breachesMeasured) {
    return <HubUnreportedCard id="acc-detail-cost-limits-unreported" message={ACC_MM_COST_LIMITS_SETUP} />;
  }

  return (
    <HomeFactTable
      id="acc-detail-cost-limits"
      label={ACC_DETAIL_LIMITS}
      columns={LIMIT_COLUMNS}
      rows={breaches}
      rowKey={(r) => r.signal.id}
      initialSort={{ key: 'now', descending: true }}
      open={{
        label: (r) => accCostOpenAgent(r.agent),
        onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, r.agent),
      }}
      empty={ACC_MM_COST_NO_BREACHES}
    />
  );
};
