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
 * The Deployments page's one table: the agent's deployments in
 * promotion order, in the house table treatment on one section card right under the page
 * title, as the all-agents Deployments page lists agents. A row is one line: the deployment's service name and literal
 * environment pill, its state mark, its runtime, its region, the revision that takes the most traffic, and its last
 * deploy (with the Failed mark when that deploy failed), with Logs and Try it as the row's icon actions. A press on the
 * row (or Enter) opens the deployment. Each row is its own `<tbody>`, so a spot link (`deployments:prod`,
 * `deployments:failed`) lands its fill on the row.
 */
import React, { useCallback, useMemo } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { StatusBadge } from '../../ui/foundation/StatusBadge.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { Spot } from '../../ui/shared/Spot.tsx';
import type { SpotId } from '../../ui/shared/spot.ts';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../ui/shared/table/Table.tsx';
import type { TableSkeletonColumn } from '../../sdk/patterns/table/Table.tsx';
import { ROW_PRESS_GUARD } from '../../ui/shared/table/cellKeys.ts';
import { TARGET_LABEL, relativeTime } from '../../platform/core/format.ts';
import type { DeployHistoryEntry, Deployment, DeploymentLive } from '../../platform/core/adkTypes.ts';
import { ADK_SESSION_GLYPH } from '../../platform/core/glyphs.ts';
import { ROW_CLASS, useRowOpen } from '../../platform/evals/runsShared.tsx';
import { ScrollX, StateMark } from '../../platform/shared/PageFrame.tsx';
import { activeRevisionOf, lastDeployAtOf, type DeploymentCardRow } from './deploymentCardsModel.ts';
import { deploymentEnvOf, deploymentScopeResource } from '../../platform/core/runtimeScope.ts';
import { DeployStatus, deploymentLiveQueryOptions, deploysOf } from './deploymentParts.tsx';
import { classifyDeploymentState } from '../../platform/fleet/rowState.ts';
import { useHubClient } from '../../platform/query/index.ts';
import {
  ACC_AGENT_FACT_LAST_DEPLOY,
  ACC_AGENT_STAT_NONE,
  ACC_DEP_COL_ACTIONS,
  ACC_DEP_COL_DEPLOYMENT,
  ACC_DEP_COL_RUNTIME,
  ACC_DEP_TAB_LOGS,
  ACC_DEP_TABLE_ARIA,
  ADK_DEPLOY_REVISION,
  ADK_DEPLOY_TRY,
  LABEL_REGION,
  LABEL_STATUS,
  accDepOpenTitle,
  accDepRegionProjectTip,
} from '../../copy.ts';

const STATE_ORDER: Record<string, number> = { failed: 0, updating: 1 };

/** The live reads' answers alone: a module-level `combine`, so the list keeps its identity while no answer changes. */
const livesData = (results: readonly { data?: DeploymentLive }[]) => results.map((r) => r.data);

const timeOf = (v: string | number | null | undefined) => (v == null ? null : typeof v === 'number' ? v : Date.parse(v));

/**
 * The deployments table while the deployments load: `DeploymentsTable`'s
 * columns in its order, a bone in each cell; the row's actions come with the rows.
 */
export const DEPLOYMENTS_SKELETON_COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'deployment', label: ACC_DEP_COL_DEPLOYMENT, shrink: true, floor: 120, width: 88 },
  { key: 'status', label: LABEL_STATUS, width: 40 },
  { key: 'runtime', label: ACC_DEP_COL_RUNTIME, shrink: true, width: 104 },
  { key: 'region', label: LABEL_REGION, shrink: true, width: 96 },
  { key: 'revision', label: ADK_DEPLOY_REVISION, shrink: true, floor: 120, width: 24 },
  { key: 'last', label: ACC_AGENT_FACT_LAST_DEPLOY, width: 80 },
  { key: 'actions', label: ACC_DEP_COL_ACTIONS, numeric: true, fixed: true, bone: 'none' },
];

/** What a row reads from its live read and the deploy history. */
interface RowFact {
  revision: string | null;
  lastAt: string | number | null;
  lastFailed: boolean;
}
const NO_FACT: RowFact = { revision: null, lastAt: null, lastFailed: false };

const DeploymentRow: React.FC<{
  row: DeploymentCardRow;
  columns: readonly TableColumn<DeploymentCardRow>[];
  fact: RowFact;
  divider: boolean;
  onOpen: (d: Deployment) => void;
  onPrefetch?: (d: Deployment) => void;
  onOpenLogs: (d: Deployment) => void;
  onTry: (d: Deployment) => void;
}> = ({ row, columns, fact, divider, onOpen, onPrefetch, onOpenLogs, onTry }) => {
  const { deployment } = row;
  const id = `adk-deployment-${deployment.id}`;
  const open = useRowOpen(() => onOpen(deployment));
  return (
    <DataTableRow
      id={id}
      data-deployment-row={deployment.id}
      aria-label={accDepOpenTitle(row.envTag ? `${row.serviceName} (${row.envTag})` : row.serviceName)}
      divider={divider}
      onClick={open.onClick}
      onPointerEnter={() => onPrefetch?.(deployment)}
      {...open.props}
      onFocus={(e) => {
        open.props.onFocus(e);
        if (e.target === e.currentTarget) onPrefetch?.(deployment);
      }}
      className={ROW_CLASS}
    >
      {columns.map((c) => (
        <DataTableCell key={c.key} data-col={c.key} numeric={c.numeric} className="whitespace-nowrap">
          {c.key === 'deployment' ? (
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className={ACC_CELL_TRUNCATE}>{row.serviceName}</span>
              {row.envTag && <StatusBadge variant="label" label={row.envTag} className="shrink-0" />}
            </span>
          ) : c.key === 'status' ? (
            <StateMark state={deployment.state} stateKind={deployment.stateKind} rawState={deployment.deployState ?? deployment.rawState} />
          ) : c.key === 'runtime' ? (
            <span className={ACC_CELL_TRUNCATE}>{TARGET_LABEL[deployment.target]}</span>
          ) : c.key === 'region' ? (
            deployment.region && deployment.project ? (
              <Tooltip content={accDepRegionProjectTip(deployment.project)}>
                <span className={ACC_CELL_TRUNCATE}>{deployment.region}</span>
              </Tooltip>
            ) : (
              <span className={ACC_CELL_TRUNCATE}>{deployment.region || ACC_AGENT_STAT_NONE}</span>
            )
          ) : c.key === 'revision' ? (
            // The row is the Tab stop; the deployment it opens lists the revision whole.
            <TruncatedText text={fact.revision ?? ACC_AGENT_STAT_NONE} focusable={false} />
          ) : c.key === 'last' ? (
            <span data-last-deploy="" className="inline-flex items-center gap-2">
              {fact.lastFailed && <DeployStatus status="failed" />}
              <span>{relativeTime(fact.lastAt ?? undefined) || ACC_AGENT_STAT_NONE}</span>
            </span>
          ) : (
            <span data-deployment-actions="" className="-me-2 inline-flex items-center justify-end" {...ROW_PRESS_GUARD}>
              <HeaderIconButton id={`${id}-logs`} icon="description" label={ACC_DEP_TAB_LOGS} onClick={() => onOpenLogs(deployment)} />
              <HeaderIconButton
                id={`${id}-try`}
                icon={ADK_SESSION_GLYPH}
                label={ADK_DEPLOY_TRY}
                disabled={
                  deployment.state === 'failed' ||
                  deployment.optimistic ||
                  deployment.deployState === 'deploying' ||
                  deployment.rawState === 'deploying'
                }
                onClick={() => onTry(deployment)}
              />
            </span>
          )}
        </DataTableCell>
      ))}
    </DataTableRow>
  );
};

export const DeploymentsTable: React.FC<{
  id: string;
  app: string;
  rows: readonly DeploymentCardRow[];
  history: readonly DeployHistoryEntry[];
  spotsOf: (r: DeploymentCardRow) => SpotId[];
  onOpen: (d: Deployment) => void;
  onOpenLogs: (d: Deployment) => void;
  onTry: (d: Deployment) => void;
}> = ({ id, app, rows, history, spotsOf, onOpen, onOpenLogs, onTry }) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const allDeployments = useMemo(() => rows.map((r) => r.deployment), [rows]);
  // One live read per deployment when the list row lacks active revision, deploy time, or failure/transition details.
  const lives = useQueries({
    queries: rows.map((r) => {
      const newest = deploysOf(history, r.deployment.id)[0];
      const hasRevision = Boolean(activeRevisionOf(undefined, r.deployment));
      const hasLastAt = lastDeployAtOf(r, newest?.startedAt, undefined) != null;
      const kind = classifyDeploymentState({
        state: r.deployment.state,
        stateKind: r.deployment.stateKind,
      });
      const needsLiveDiagnostic =
        kind === 'missing' || kind === 'failed' || kind === 'updating' || kind === 'unknown';
      return {
        ...deploymentLiveQueryOptions(
          hub,
          app,
          r.deployment.id,
          deploymentEnvOf(app, r.deployment),
          deploymentScopeResource(r.deployment, allDeployments),
        ),
        enabled: !r.deployment.optimistic && (!hasRevision || !hasLastAt || needsLiveDiagnostic),
      };
    }),
    combine: livesData,
  });
  const prefetchDeployment = useCallback(
    (d: Deployment) => {
      if (d.optimistic) return;
      void queryClient.prefetchQuery(
        deploymentLiveQueryOptions(
          hub,
          app,
          d.id,
          deploymentEnvOf(app, d),
          deploymentScopeResource(d, allDeployments),
        ),
      );
    },
    [queryClient, hub, app, allDeployments],
  );
  const facts = useMemo(() => {
    const m = new Map<string, RowFact>();
    rows.forEach((r, i) => {
      const revisions = lives[i]?.revisions;
      const newest = deploysOf(history, r.deployment.id)[0];
      m.set(r.deployment.id, {
        revision: activeRevisionOf(revisions, r.deployment),
        lastAt: lastDeployAtOf(r, newest?.startedAt, revisions),
        lastFailed: (newest?.status ?? r.deployment.lastDeployStatus) === 'failed',
      });
    });
    return m;
  }, [rows, lives, history]);
  const factOf = (r: DeploymentCardRow) => facts.get(r.deployment.id) ?? NO_FACT;
  const order = useMemo(() => new Map(rows.map((r, i) => [r.deployment.id, i])), [rows]);
  const columns = useMemo<TableColumn<DeploymentCardRow>[]>(
    () => [
      { key: 'deployment', label: ACC_DEP_COL_DEPLOYMENT, shrink: true, floor: 120, compare: (a, b) => order.get(a.deployment.id)! - order.get(b.deployment.id)! },
      { key: 'status', label: LABEL_STATUS, compare: (a, b) => (STATE_ORDER[a.deployment.state ?? ''] ?? 2) - (STATE_ORDER[b.deployment.state ?? ''] ?? 2) },
      { key: 'runtime', label: ACC_DEP_COL_RUNTIME, shrink: true, value: (r) => TARGET_LABEL[r.deployment.target] },
      { key: 'region', label: LABEL_REGION, shrink: true, value: (r) => r.deployment.region || null },
      { key: 'revision', label: ADK_DEPLOY_REVISION, shrink: true, floor: 120, value: (r) => facts.get(r.deployment.id)?.revision ?? null },
      { key: 'last', label: ACC_AGENT_FACT_LAST_DEPLOY, descendingFirst: true, value: (r) => timeOf(facts.get(r.deployment.id)?.lastAt) },
      { key: 'actions', label: ACC_DEP_COL_ACTIONS, numeric: true, fixed: true },
    ],
    [order, facts],
  );
  const table = useTable({
    id: `${id}-table`,
    columns,
    rows,
    rowKey: (r) => r.deployment.id,
    measureKey: (r) =>
      `${r.deployment.id}|${r.serviceName}|${r.envTag ?? ''}|${r.deployment.region}|${r.deployment.state}|${r.deployment.stateKind ?? ''}|${r.deployment.deployState ?? ''}|${r.deployment.rawState ?? ''}|${factOf(r).revision ?? ''}|${factOf(r).lastFailed}|${relativeTime(factOf(r).lastAt ?? undefined)}`,
    initialSort: null,
  });
  const { tableRef } = table;
  return (
    <SectionCard id={`${id}-card`}>
      <ScrollX>
        <table ref={tableRef} id={`${id}-table`} aria-label={ACC_DEP_TABLE_ARIA} {...tableLayout(table.widths)}>
          <ColGroup columns={table.widths} />
          <TableHead id={`${id}-table`} table={table} />
          {table.rows.map((r, i) => (
            <Spot key={r.deployment.id} as="tbody" corner="row" id={spotsOf(r)}>
              <DeploymentRow
                row={r}
                columns={table.columns}
                fact={factOf(r)}
                divider={i < table.rows.length - 1}
                onOpen={onOpen}
                onPrefetch={prefetchDeployment}
                onOpenLogs={onOpenLogs}
                onTry={onTry}
              />
            </Spot>
          ))}
        </table>
      </ScrollX>
    </SectionCard>
  );
};
