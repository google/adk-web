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
 * Manager Home group: Key metrics.
 * Mounts `FleetKeyMetricsSection` (`mode="manager"`, team-narrowed) and summarizes leading metrics when folded.
 */
import React, { useCallback } from 'react';
import { ROUTES } from '../../../../routes.ts';
import type { StatusFooterRow } from '../../../../platform/shared/calm/StatusCard.tsx';
import { envKeyOf, envLabelOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { FleetKeyMetricsSection, foldedKeyMetricsLine, type KeyMetricsEntry } from '../../../metrics/KeyMetricsSection.tsx';
import { KEY_METRICS_DEFAULTS_BY_MODE, overviewKeyMetricsStore } from '../../../../platform/shared/keyMetricsStore.ts';
import { sectionKeyMetricsStore, useSectionDomId, type SectionScope } from '../../../../platform/views/sectionScope.ts';
import { useManagerDetailLinkBuilder } from '../detail/HomeDetailLink.tsx';
import { useManagerHomeData, type ManagerHomeData } from '../managerHomeContext.tsx';

const KPI_DETAIL_VIEW: Readonly<Record<string, string>> = {
  tokens: 'kpis.tokens',
  'ext-tokens': 'kpis.ext-tokens',
  spend: 'kpis.spend',
  active: 'kpis.active',
  incidents: 'kpis.incidents',
  requests: 'kpis.requests',
  errors: 'kpis.errors',
  latency: 'kpis.latency',
  'pass-rate': 'inventory.evals',
};

/** The view a Key metrics card's figure opens, and its footer rows too, narrowed. */
const kpiDetailViewOf = (key: string): string => KPI_DETAIL_VIEW[key] ?? 'kpis.active';

/**
 * The filter a card's footer row sets on its hero view: an agent row its agent, an
 * environment row its environment, a model row its model. A row with none keeps its own target.
 */
function footerFilterOf(key: string, row: StatusFooterRow): Record<string, string> | null {
  if (row.agent) return { agent: row.agent };
  if (key === 'active') return { env: envLabelOf(envKeyOf(row.label)) };
  if (key === 'tokens' || key === 'ext-tokens' || key === 'spend') return { model: row.label };
  return null;
}

/**
 * Each footer row opens the view the card's figure opens (`KPI_DETAIL_VIEW`), narrowed to the row:
 * "gemini-3.8-flash-lite" on Tokens opens `kpis.tokens&model=gemini-3.8-flash-lite`, never another page.
 */
function remapManagerKpiFooter(entry: KeyMetricsEntry): KeyMetricsEntry {
  if (!entry.status.footer?.rows.length) return entry;
  const view = kpiDetailViewOf(entry.key);
  const rows = entry.status.footer.rows.map((r) => {
    const filter = footerFilterOf(entry.key, r);
    return filter ? { ...r, to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view, ...filter } } } : r;
  });
  return { ...entry, status: { ...entry.status, footer: { ...entry.status.footer, rows } } };
}

export const KeyMetricsGroupBody: React.FC = () => {
  const { scope, fleetMetrics, fleetMetricsEnabled, signals } = useManagerHomeData();
  const linkFor = useManagerDetailLinkBuilder();
  const cardLink = useCallback(
    (entry: KeyMetricsEntry) => linkFor(kpiDetailViewOf(entry.key), entry.status.title),
    [linkFor],
  );
  const catalogTransform = useCallback(
    (catalog: KeyMetricsEntry[]) => catalog.map(remapManagerKpiFooter),
    [],
  );
  const narrowed = Boolean(scope.team || scope.envFilter);
  // Manager's own ids on the Manager tab; ids of its own anywhere else (code review #4).
  const id = useSectionDomId('acc-manager-home-kpis');
  return (
    <FleetKeyMetricsSection
      id={id}
      mode="manager"
      customModuleDefault="spend"
      maxColumns={3}
      catalogTransform={catalogTransform}
      cardLink={cardLink}
      // Only a team or environment filter narrows the metrics; unscoped reads what Home reads.
      rows={narrowed ? scope.listedRows : undefined}
      rowsPending={narrowed ? !scope.hub.data && !scope.hub.error : undefined}
      fleetMetrics={
        scope.envFilter
          ? { data: fleetMetrics ?? null, isPending: Boolean(fleetMetricsEnabled && fleetMetrics === undefined) }
          : undefined
      }
      signals={scope.envFilter ? { data: signals ?? null, isPending: signals === undefined } : undefined}
    />
  );
};

/** The folded line: the section's first two picked values, from its own pick list (its scope's in a view). */
export function keyMetricsGroupSummary({ kpis }: ManagerHomeData, scope: SectionScope | null = null): string | null {
  const keys = sectionKeyMetricsStore(overviewKeyMetricsStore('manager'), scope).get() ?? KEY_METRICS_DEFAULTS_BY_MODE.manager;
  return foldedKeyMetricsLine(keys, kpis);
}
