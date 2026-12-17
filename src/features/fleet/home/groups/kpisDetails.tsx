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
 * Key metrics (`kpis.*`) second-level detail subpages reached from Manager Home's top `Key metrics` cards.
 */
import React, { useMemo } from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_KM_ACTIVE,
  ACC_KM_F_NO_DEPLOYMENTS,
  ACC_KM_F_NO_INCIDENTS,
  ACC_KM_INCIDENTS,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_MGR_COL_TEAM,
  ACC_COL_REVISION,
  ACC_G4_COL_PROJECT,
  ACC_G4_COL_RUNTIME,
  ACC_OPEN_IN,
  ACC_COL_ENVIRONMENTS,
  ACC_SEARCH_DEPLOYMENTS,
  ACC_SEARCH_METRICS,
  ADK_NAV_DEPLOYMENTS,
} from '../../../../copy.ts';
import { ACC_MM_COL_FINDING, accMmSecurityNotSetUp } from '../../../../copy/managerMetrics.ts';
import { ROUTES } from '../../../../routes.ts';
import { activeDeploymentRevisionOf, envKeyOf, envLabelOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { scopeProjectOf, useTeams } from '../../../../platform/navigation/scopeGroups.ts';
import { isServingRow } from '../../../../platform/metrics/fleetKpis.ts';
import { securityIncidentsFromSignals } from '../../../../platform/signals/securityIncidents.ts';
import { TruncatedText } from '../../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { agentTeamOf } from '../../manager/managerModel.ts';
import { runtimeLabelOfGroup } from '../../tables/CatalogCells.tsx';
import { FactAgent, FactOwner, FactText, HomeFactTable, type HomeFactColumn } from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { HubUnreportedCard } from './HubUnreported.tsx';

interface ActiveDeploymentRow {
  agent: string;
  envList: readonly string[];
  environments: string;
  runtime: string;
  project: string;
  revision: string;
  owner: string | null;
}

const ACTIVE_COLUMNS: readonly HomeFactColumn<ActiveDeploymentRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-kpi-active-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'environments',
    label: ACC_COL_ENVIRONMENTS,
    shrink: true,
    value: (r) => r.environments,
    facet: {
      param: 'env',
      normalize: (raw) => envLabelOf(envKeyOf(raw)),
      values: (r) => r.envList,
      order: ['Production', 'Staging', 'Development'],
    },
    cell: (r) => <FactText text={r.environments} />,
  },
  {
    key: 'runtime',
    label: ACC_G4_COL_RUNTIME,
    shrink: true,
    value: (r) => r.runtime,
    facet: {
      param: 'runtime',
      values: (r) => (r.runtime ? [r.runtime] : []),
    },
    cell: (r) => <FactText text={r.runtime} />,
  },
  {
    key: 'project',
    label: ACC_G4_COL_PROJECT,
    shrink: true,
    value: (r) => r.project,
    facet: {
      param: 'project',
      values: (r) => (r.project ? [r.project] : []),
    },
    cell: (r) => <FactText text={r.project || ACC_AGENT_STAT_NONE} />,
  },
  {
    key: 'revision',
    label: ACC_COL_REVISION,
    shrink: true,
    floor: 120,
    value: (r) => r.revision,
    cell: (r) =>
      r.revision ? (
        // The row is the Tab stop; the Deployments page it opens lists the revision whole.
        <TruncatedText text={r.revision} focusable={false} />
      ) : (
        <FactText text={ACC_AGENT_STAT_NONE} />
      ),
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

export const KpisActiveDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const rows = useMemo<ActiveDeploymentRow[]>(() => {
    const out: ActiveDeploymentRow[] = [];
    for (const g of data.agentGroups) {
      // Matches Key metrics `Active deployments` (`activeDeploymentsOf`): serving listed core deployments only.
      const serving = g.rows.filter((r) => isServingRow(r) && r.extension === undefined);
      if (serving.length === 0) continue;
      const envs = [...new Set(serving.map((r) => (r.env ? envLabelOf(envKeyOf(r.env)) : r.stage)))];
      const proj = serving.map((r) => scopeProjectOf(r)).find(Boolean) ?? '';
      const rev = activeDeploymentRevisionOf(serving) ?? '';
      out.push({
        agent: g.agent,
        envList: envs,
        environments: envs.join(', '),
        runtime: runtimeLabelOfGroup(g),
        project: proj,
        revision: rev,
        owner: data.scope.ownersByAgent.get(g.agent) ?? null,
      });
    }
    return out.sort((a, b) => a.agent.localeCompare(b.agent));
  }, [data.agentGroups, data.scope.ownersByAgent]);

  return (
    <HomeFactTable
      id="acc-detail-kpis-active"
      label={ACC_KM_ACTIVE}
      columns={ACTIVE_COLUMNS}
      rows={rows}
      rowKey={(r) => r.agent}
      initialSort={{ key: 'agent', descending: false }}
      open={{
        label: () => ACC_OPEN_IN(ADK_NAV_DEPLOYMENTS),
        onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, r.agent),
      }}
      empty={ACC_KM_F_NO_DEPLOYMENTS}
      loading={!data.scope.hub.data && !data.scope.hub.error}
      search={{
        placeholder: ACC_SEARCH_DEPLOYMENTS,
        text: (r) => `${r.agent} ${r.environments} ${r.runtime} ${r.project} ${r.revision} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};

// A Key metrics card's breakdown (Tokens, Spend, Requests, Errors, Latency) is `KpisBreakdownDetail` (`kpisBreakdownDetail.tsx`).

interface SecurityIncidentRow {
  key: string;
  agent: string;
  finding: string;
  team: string;
  owner: string | null;
}

const INCIDENT_COLUMNS: readonly HomeFactColumn<SecurityIncidentRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-kpi-incident-${r.key}`} name={r.agent} />,
  },
  {
    key: 'finding',
    label: ACC_MM_COL_FINDING,
    fill: true,
    floor: 240,
    value: (r) => r.finding,
    cell: (r) => <FactText text={r.finding} />,
  },
  {
    key: 'team',
    label: ACC_MGR_COL_TEAM,
    shrink: true,
    value: (r) => r.team,
    cell: (r) => <FactText text={r.team} />,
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

/**
 * Security incidents drill-down matching Key metrics' `Security incidents` card (`securityIncidentsFromSignals`):
 * lists active incident signals only (never vulnerability scanner findings like OSV or Artifact Analysis).
 */
export const KpisIncidentsDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const savedTeams = useTeams();
  const summary = useMemo(
    () =>
      securityIncidentsFromSignals(
        data.signals,
        data.sourcesStatus,
        new Set(data.scope.byAgent.keys()),
      ),
    [data.signals, data.sourcesStatus, data.scope.byAgent],
  );
  const unreadyIncidentSources = useMemo(
    () =>
      (data.sourcesStatus?.sources ?? []).filter(
        (s) =>
          s.feeds.includes('security_incidents') &&
          (s.status === 'needs_setup' || s.status === 'no_access'),
      ),
    [data.sourcesStatus],
  );
  const rows = useMemo<SecurityIncidentRow[]>(
    () =>
      summary.signals.map((sig) => ({
        key: sig.id,
        agent: sig.agent,
        finding: sig.title,
        team: agentTeamOf(data.scope.byAgent.get(sig.agent) ?? [], savedTeams).label,
        owner: data.scope.ownersByAgent.get(sig.agent) ?? null,
      })),
    [summary.signals, data.scope.byAgent, data.scope.ownersByAgent, savedTeams],
  );

  if (!summary.configured && unreadyIncidentSources.length === 0) {
    return <HubUnreportedCard id="acc-detail-kpis-incidents" />;
  }

  return (
    <HomeFactTable
      id="acc-detail-kpis-incidents"
      label={ACC_KM_INCIDENTS}
      columns={INCIDENT_COLUMNS}
      rows={rows}
      rowKey={(r) => r.key}
      initialSort={{ key: 'agent', descending: false }}
      open={{
        label: (r) => r.agent,
        onOpen: (r) => data.openAgent(r.agent),
      }}
      empty={
        rows.length === 0 && unreadyIncidentSources.length > 0
          ? accMmSecurityNotSetUp(unreadyIncidentSources.map((entry) => entry.label))
          : ACC_KM_F_NO_INCIDENTS
      }
      search={{
        placeholder: ACC_SEARCH_METRICS,
        text: (r) => `${r.agent} ${r.finding} ${r.team} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};
