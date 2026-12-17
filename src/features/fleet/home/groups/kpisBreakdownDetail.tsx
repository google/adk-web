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
 * A Key metrics card's detail page (`kpis.tokens`, `kpis.spend`, `kpis.requests`, `kpis.errors`, `kpis.latency`): every row
 * behind the card's figure, from the card's own read and window (`KeyMetricsEntry.breakdown`).
 * The rows add up to the figure and the card's footer shows their top three, so a footer row narrows this table to rows
 * that add up to it. Tokens is one row per model the serving fleet runs, with how many of its agents the capped trace
 * read reached; the others are one row per agent, with the model it runs.
 */
import React from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_KM_COL_AGENTS_READ,
  ACC_KM_COL_SOURCE,
  ACC_KM_SEARCH_MODELS,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_G4_COL_MODEL,
  ACC_OPEN_IN,
  ACC_SEARCH_METRICS,
  ACC_SEARCH_SPEND,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_MONITORING,
  accKmAgentsRead,
  accKmReadHint,
} from '../../../../copy.ts';
import { ROUTES } from '../../../../routes.ts';
import type { KeyMetricsBreakdown, KeyMetricsBreakdownRow } from '../../../metrics/KeyMetricsSection.tsx';
import { FactAgent, FactCode, FactMuted, FactOwner, FactText, HomeFactTable, type HomeFactColumn } from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { HubUnreportedCard } from './HubUnreported.tsx';

/** The Key metrics cards whose detail lists the card's own rows. */
export type KpiBreakdownKey = 'tokens' | 'ext-tokens' | 'spend' | 'requests' | 'errors' | 'latency';

interface BreakdownTableRow extends KeyMetricsBreakdownRow {
  owner: string | null;
}

/** A catalog entry with no breakdown (a page that builds its own) lists its footer, top first. */
const footerBreakdown = (rows: readonly { label: string; value: string; agent?: string }[]): KeyMetricsBreakdown => ({
  by: rows.every((r) => !r.agent) ? 'model' : 'agent',
  rows: rows.map((r, i) => ({ label: r.label, value: r.value, amount: rows.length - i, ...(r.agent ? { agent: r.agent } : {}) })),
});

export const KpisBreakdownDetail: React.FC<{ metricKey: KpiBreakdownKey; initialSearch?: string }> = ({ metricKey, initialSearch }) => {
  const data = useManagerHomeData();
  const entry = data.kpis.find((e) => e.key === metricKey);
  const breakdown = entry?.breakdown ?? (entry?.status.footer?.rows.length ? footerBreakdown(entry.status.footer.rows) : undefined);
  if (!entry || entry.status.value === ACC_AGENT_STAT_NONE || !breakdown?.rows.length) {
    return <HubUnreportedCard id={`acc-detail-kpis-${metricKey}`} />;
  }

  const byModel = breakdown.by === 'model';
  const money = metricKey === 'spend';
  const rows: BreakdownTableRow[] = breakdown.rows.map((r) => ({ ...r, owner: r.agent ? (data.scope.ownersByAgent.get(r.agent) ?? null) : null }));
  const partial = breakdown.coverage && breakdown.coverage.read < breakdown.coverage.of ? breakdown.coverage : null;
  const readHint = partial ? accKmReadHint(partial.read, partial.of) : undefined;
  const withModel = !byModel && rows.some((r) => r.model);
  const withSource = !byModel && rows.some((r) => r.source);

  const columns: HomeFactColumn<BreakdownTableRow>[] = [
    byModel
      ? {
          key: 'model',
          label: ACC_G4_COL_MODEL,
          fill: true,
          floor: 180,
          value: (r) => r.label,
          facet: { param: 'model', values: (r) => [r.label] },
          cell: (r) => <FactCode text={r.label} />,
        }
      : {
          // `agent` takes the entry-only agent filter a footer row brings (`HOME_FACT_AGENT_PARAM`).
          key: 'agent',
          label: ACC_MGR_COL_AGENT,
          fill: true,
          floor: 180,
          value: (r) => r.label,
          cell: (r) => <FactAgent id={`acc-kpi-${metricKey}-${r.label}`} name={r.label} />,
        },
    ...(withModel
      ? [
          {
            key: 'run-model',
            label: ACC_G4_COL_MODEL,
            shrink: true,
            value: (r: BreakdownTableRow) => r.model ?? '',
            facet: { param: 'model', values: (r: BreakdownTableRow) => (r.model ? [r.model] : []) },
            cell: (r: BreakdownTableRow) => <FactCode text={r.model ?? ''} />,
          } satisfies HomeFactColumn<BreakdownTableRow>,
        ]
      : []),
    ...(byModel
      ? [
          {
            key: 'read',
            label: ACC_KM_COL_AGENTS_READ,
            ...(readHint ? { hint: readHint } : {}),
            numeric: true,
            descendingFirst: true,
            value: (r: BreakdownTableRow) => r.read ?? 0,
            cell: (r: BreakdownTableRow) => <FactText text={accKmAgentsRead(r.read ?? 0, r.agents ?? 0)} />,
          } satisfies HomeFactColumn<BreakdownTableRow>,
        ]
      : []),
    {
      key: 'value',
      label: entry.status.title,
      ...(readHint && !byModel ? { hint: readHint } : {}),
      numeric: true,
      descendingFirst: true,
      value: (r) => r.amount,
      cell: (r) => <FactText text={r.value} />,
    },
    ...(withSource
      ? [
          {
            key: 'source',
            label: ACC_KM_COL_SOURCE,
            shrink: true,
            value: (r: BreakdownTableRow) => r.source ?? '',
            cell: (r: BreakdownTableRow) => <FactMuted text={r.source ?? ''} />,
          } satisfies HomeFactColumn<BreakdownTableRow>,
        ]
      : []),
    ...(!byModel
      ? [
          {
            key: 'owner',
            label: ACC_MGR_COL_OWNER,
            fill: true,
            floor: 140,
            value: (r: BreakdownTableRow) => r.owner ?? '',
            cell: (r: BreakdownTableRow) => <FactOwner owner={r.owner} />,
          } satisfies HomeFactColumn<BreakdownTableRow>,
        ]
      : []),
  ];

  // Spend opens the agent where its deployments run, as Cost's tables do; usage and health open its Monitoring.
  const target = money || metricKey === 'ext-tokens' ? { route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, page: ADK_NAV_DEPLOYMENTS } : { route: ROUTES.DEV_TOOLS_ADK_MONITORING, page: ADK_NAV_MONITORING };
  return (
    <HomeFactTable
      id={`acc-detail-kpis-${metricKey}`}
      label={entry.status.title}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.label}
      initialSort={{ key: 'value', descending: true }}
      open={
        byModel
          ? undefined
          : {
              label: () => ACC_OPEN_IN(target.page),
              onOpen: (r) => {
                if (r.agent) data.openAgentIn(target.route, r.agent);
              },
            }
      }
      empty={entry.status.footer?.empty ?? ACC_AGENT_STAT_NONE}
      search={{
        placeholder: byModel ? ACC_KM_SEARCH_MODELS : money ? ACC_SEARCH_SPEND : ACC_SEARCH_METRICS,
        text: (r) => `${r.label} ${r.model ?? ''} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};
