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

import React, { useMemo, useState } from 'react';
import { VizSkeletonPill } from '../../ui/shared/dataviz/VizParts.tsx';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { SegmentedSwitch } from '../../ui/shared/SegmentedSwitch.tsx';
import { StatusBadge } from '../../ui/foundation/StatusBadge.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../ui/shared/table/Table.tsx';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { ACC_ROW_FOCUS } from '../../ui/shared/hoverInk.ts';
import { sampleDataHoverOf } from '../../platform/metrics/readout/provenanceHover.ts';
import { compactNumber } from '../../platform/core/format.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { ScrollX, PageStatusMark, PillSelect, type PageStatusTone } from '../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../platform/shared/TableSection.tsx';
import {
  NO_EVAL,
  fleetLifecycle,
  remoteEvalFact,
  type FleetAgent,
  type FleetEvalFact,
  type FleetGateKind,
  type FleetTarget,
} from '../../platform/fleet/fleetModel.ts';
import { agentEnvironments, type AgentEnvironmentBinding, type EnvironmentTier,
} from '../../hub/fixtureEnvironments.ts';
import { usePrefetchIntent } from '../../platform/prefetch/prefetch.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import {
  extensionAttentionByAgent,
  extensionRowByAgent,
  hubAttentionByAgent,
  isTeamRow,
  rowDetailsLine,
  rowDetailsTitle,
  stageByAgent,
} from '../../platform/core/extensionRowsModel.ts';
import { FleetExtensionRows } from './extensionRows/FleetExtensionRows.tsx';
import { FleetMap } from './map/FleetMap.tsx';
import { findFleetGroup, fleetGroupRows, type FleetGroupKey } from '../../platform/fleet/fleetGroupModel.ts';
import { useFleetBulk } from './extensionRows/FleetBulk.tsx';
import { formatMetricValue, metricBreakdown, metricCell, metricTitle, narrowMetrics, rowMetrics, windowMetric,
} from '../../platform/metrics/metricsModel.ts';
import { formatEvalSummaryScore } from '../../platform/evals/evalVerdict.ts';
import { useHubMetrics, useHubMetricsPending, useHubMetricsUnread, useMetricColumns } from '../../platform/metrics/useHubMetrics.ts';
import { ExtensionReadError } from '../../platform/extensions/ExtensionReadError.tsx';
import { useFiringAlertsByAgent } from '../../platform/signals/index.ts';
import {
  ACC_AGENT_DEPLOY_STOPPED,
  ADK_DEPLOY_STATE_FAILED,
  ADK_DEPLOY_STATE_LIVE,
  ADK_DEPLOY_STATE_UNKNOWN,
  ADK_DEPLOY_STATE_UPDATING,
  ADK_FLEET_COL_AGENT,
  ADK_FLEET_COL_ENVIRONMENTS,
  ADK_FLEET_COL_EVAL,
  ADK_FLEET_COL_PROD,
  ADK_FLEET_COL_SPEND,
  ADK_FLEET_COL_SPEND_SAMPLE,
  ADK_FLEET_COL_STAGE,
  ADK_FLEET_COL_STAGE_REACHED,
  ADK_FLEET_HUB_ERROR,
  ADK_FLEET_ROW_LABEL_GATE,
  ADK_FLEET_ROW_LABEL_JOIN,
  ADK_FLEET_ROW_LABEL_STAGE,
  ADK_FLEET_EXT_ROW_LABEL_FLAGGED,
  ADK_FLEET_EXT_ROW_LABEL_KIND,
  ADK_FLEET_EXT_ROW_LABEL_REASON,
  ADK_FLEET_EXT_TEAM_TAG,
  ADK_FLEET_STAGE_UNKNOWN,
  ADK_FLEET_EMPTY_FILTER,
  accFleetEnvsDetail,
  ADK_FLEET_ENVS_TITLE,
  ADK_FLEET_ENV_NOT_DEPLOYED,
  ADK_FLEET_FILTER_ENV_ALL,
  ACC_OVERVIEW_ENV_DEV,
  ACC_OVERVIEW_ENV_PROD,
  ACC_OVERVIEW_ENV_STAGING,
  ADK_FLEET_FILTER_HEALTH_ALL,
  ADK_FLEET_FILTER_HEALTH_ATTENTION,
  ADK_FLEET_FILTER_HEALTH_HEALTHY,
  ADK_FLEET_NO_EVAL,
  ADK_FLEET_REQUESTS_DETAIL,
  ADK_FLEET_REQUESTS_TITLE,
  ADK_FLEET_SLO_ALERTING,
  ADK_FLEET_SLO_DETAIL,
  ADK_FLEET_SLO_DETAIL_OK,
  ADK_FLEET_SLO_HEALTHY,
  ADK_FLEET_SLO_TITLE,
  ADK_DATA_UNMEASURED,
  ACC_METRIC_UNREAD,
  accExtensionUnread,
  ADK_FLEET_SPEND_DETAIL,
  ADK_FLEET_SPEND_TITLE,
  ADK_HOME_GATE_DEPLOY_FAILED,
  ADK_HOME_GATE_NOT_DEPLOYED,
  ADK_HOME_GATE_NO_EVAL,
  ADK_HOME_GATE_REGRESSED,
  ADK_DATA_G_SERVING,
  ADK_FLEET_RECONCILE_DENIED,
  ADK_FLEET_RECONCILE_DRIFTED,
  ADK_FLEET_RECONCILE_HINT_DENIED,
  ADK_FLEET_RECONCILE_HINT_DRIFTED,
  ADK_FLEET_RECONCILE_NOT_FOUND,
  ADK_FLEET_RECONCILE_OK,
  ADK_FLEET_RECONCILE_UNVERIFIED,
  ACC_METRIC_TO_DATE,
  ACC_BULK_OTHERS,
  accBulkAllLabel,
  accBulkRowLabel,
  ADK_FLEET_FILTER_ENV_LABEL,
  ADK_FLEET_FILTER_HEALTH_LABEL,
} from '../../copy.ts';
import { ACC_FLEET_MATRIX_TITLE, accFleetMatrixCount } from '../../copy/sdkTable.ts';
import { ACC_TILES_FLEET_SUMMARY } from '../../copy/sdkTiles.ts';
import { EvalScoreCell } from './tables/EvalScoreCell.tsx';

const ID = 'adk-fleet-matrix';

type EnvFilter = 'all' | EnvironmentTier;
type HealthFilter = 'all' | 'attention' | 'healthy';

const GATE_LABEL: Record<FleetGateKind, string> = {
  'no-eval': ADK_HOME_GATE_NO_EVAL,
  regressed: ADK_HOME_GATE_REGRESSED,
  'not-deployed': ADK_HOME_GATE_NOT_DEPLOYED,
  'deploy-failed': ADK_HOME_GATE_DEPLOY_FAILED,
  'rolling-out': ADK_DEPLOY_STATE_UPDATING,
  'revision-ahead': ADK_HOME_GATE_NOT_DEPLOYED,
  'error-alert': ADK_DEPLOY_STATE_FAILED,
  stopped: ACC_AGENT_DEPLOY_STOPPED,
  unknown: ADK_DEPLOY_STATE_UNKNOWN,
  serving: ADK_DATA_G_SERVING,
};

const ENV_TONE: Record<AgentEnvironmentBinding['state'], PageStatusTone> = {
  ready: 'positive',
  updating: 'busy',
  failed: 'error',
  'not-deployed': 'neutral',
};

/**
 * A row's accessible name: a native agent's stage and lifecycle gate, or for an agent an extension serves (which has no
 * gate) its extension, stage, state and the attention the extension reports. An unknown stage or state is left out.
 */
function rowLabel(agent: FleetAgent, stage: string | null, gate: FleetGateKind, attention: string | true | undefined): string {
  const lead = [agent.app, ...(stage ? [fill(ADK_FLEET_ROW_LABEL_STAGE, { stage })] : [])];
  const rest = !agent.extension
    ? [fill(ADK_FLEET_ROW_LABEL_GATE, { gate: GATE_LABEL[gate] })]
    : [
        ...(agent.state ? [agent.state] : []),
        ...(attention === undefined ? [] : [attention === true ? ADK_FLEET_EXT_ROW_LABEL_FLAGGED : fill(ADK_FLEET_EXT_ROW_LABEL_REASON, { reason: attention })]),
      ];
  const kind = agent.extension ? [fill(ADK_FLEET_EXT_ROW_LABEL_KIND, { extension: agent.extension })] : [];
  return [lead[0], ...kind, ...lead.slice(1), ...rest].join(ADK_FLEET_ROW_LABEL_JOIN);
}

const formatUsd = (usd: number) => (usd >= 100 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`);

const RECONCILE_WORD: Record<NonNullable<AgentEnvironmentBinding['reconcile']>, string> = {
  ok: ADK_FLEET_RECONCILE_OK,
  drifted: ADK_FLEET_RECONCILE_DRIFTED,
  unverified: ADK_FLEET_RECONCILE_UNVERIFIED,
  denied: ADK_FLEET_RECONCILE_DENIED,
  not_found: ADK_FLEET_RECONCILE_NOT_FOUND,
};

/**
 * The Environments column's most content width, px: the baseline's 235px column with its 12px cell padding, so the
 * project after each pill (FT-05) never widens the matrix past the baseline's width and cuts the Stage column (review
 * wave3-sweep S3-03). A longer project ends in an ellipsis, whole in the truncation tooltip.
 */
export const ENV_COLUMN_CAP = 211;

const EnvironmentPill: React.FC<{ env: AgentEnvironmentBinding; alerting: boolean; app: string }> = ({ env, alerting, app }) => {
  const denied = env.reconcile === 'denied';
  const tone: PageStatusTone = denied ? 'warning' : env.tier === 'prod' && alerting ? 'error' : ENV_TONE[env.state];
  const stateWord =
    env.state === 'not-deployed'
      ? ADK_FLEET_ENV_NOT_DEPLOYED
      : env.state === 'failed'
        ? ADK_DEPLOY_STATE_FAILED
        : env.state === 'updating'
          ? ADK_DEPLOY_STATE_UPDATING
          : ADK_DEPLOY_STATE_LIVE;
  // A disagreement between the manifest and the control plane is named on the pill, never hidden.
  const flagged = env.reconcile && env.reconcile !== 'ok' ? env.reconcile : null;
  const hint =
    flagged === 'drifted'
      ? ADK_FLEET_RECONCILE_HINT_DRIFTED
      : flagged === 'denied'
        ? ADK_FLEET_RECONCILE_HINT_DENIED.replace('{project}', env.gcpProjectId)
        : null;
  const envName = envLabelOf(env.id);
  // The Label pill: on-surface-low, Body S in primary ink, one line, with its status dot, so it
  // never wraps and no text is under 13px or in the code face. The GCP project follows it on the same line in Body M
  // muted ink; the column stops at the baseline's width
  // (`ENV_COLUMN_CAP`), so a long project is cut and the kit's truncation tooltip holds it whole with its region,
  // revision, state and any reconcile hint. No native `title`.
  const where = `${env.gcpProjectId} (${env.region})${env.revision && !denied ? `, ${env.revision.slice(0, 7)}` : ''}`;
  return (
    <span data-env={env.id} className="inline-flex min-w-0 max-w-full items-center gap-2">
      <StatusBadge
        variant="label"
        data-env-pill={env.id}
        className="shrink-0 gap-1.5 whitespace-nowrap"
        label={
          <>
            <span
              aria-hidden
              className={cn(
                'size-2 shrink-0 rounded-full',
                tone === 'positive' && 'bg-ui-positive',
                tone === 'error' && 'bg-ui-error',
                tone === 'warning' && 'bg-ui-warning',
                tone === 'busy' && 'bg-ui-on-surface-variant animate-pulse motion-reduce:animate-none',
                tone === 'neutral' && 'bg-ui-on-surface-variant',
              )}
            />
            <span>{envName}</span>
            {flagged && <span>{RECONCILE_WORD[flagged]}</span>}
          </>
        }
      />
      <TruncatedText
        id={`${ID}-row-${app}-env-${env.id}-project`}
        text={env.gcpProjectId}
        tip={[where, denied ? RECONCILE_WORD.denied : stateWord, hint].filter(Boolean).join(', ')}
        className="body-medium text-ui-on-surface-variant"
      />
    </span>
  );
};

/** The Fleet matrix's page filters: what the page shows, so they sit in the page header. */
export interface FleetMatrixFilters {
  env: EnvFilter;
  health: HealthFilter;
  setEnv: (env: EnvFilter) => void;
  setHealth: (health: HealthFilter) => void;
}

/** The page's filter state: the page that draws the matrix holds it, so its header can draw the controls. */
export function useFleetMatrixFilters(): FleetMatrixFilters {
  const [env, setEnv] = useState<EnvFilter>('all');
  const [health, setHealth] = useState<HealthFilter>('all');
  return { env, health, setEnv, setHealth };
}

/**
 * The page filters as quiet menu buttons (the page header's controls, as the Traces Environment picker): Environment
 * and Health, with the words the switches had. They filter the matrix and the Extension rows table together.
 */
export const FleetMatrixFilterControls: React.FC<{
  filters: FleetMatrixFilters;
}> = ({ filters }) => (
  <>
    <PillSelect<EnvFilter>
      id={`${ID}-env-filter`}
      label={ADK_FLEET_FILTER_ENV_LABEL}
      compact
      value={filters.env}
      onChange={filters.setEnv}
      options={[
        { value: 'all', label: ADK_FLEET_FILTER_ENV_ALL },
        { value: 'prod', label: ACC_OVERVIEW_ENV_PROD },
        { value: 'staging', label: ACC_OVERVIEW_ENV_STAGING },
        { value: 'dev', label: ACC_OVERVIEW_ENV_DEV },
      ]}
    />
    <PillSelect<HealthFilter>
      id={`${ID}-health-filter`}
      label={ADK_FLEET_FILTER_HEALTH_LABEL}
      compact
      value={filters.health}
      onChange={filters.setHealth}
      options={[
        { value: 'all', label: ADK_FLEET_FILTER_HEALTH_ALL },
        { value: 'attention', label: ADK_FLEET_FILTER_HEALTH_ATTENTION },
        { value: 'healthy', label: ADK_FLEET_FILTER_HEALTH_HEALTHY },
      ]}
    />
  </>
);

export interface FleetMatrixProps {
  agents: FleetAgent[];
  evals: Record<string, FleetEvalFact | undefined>;
  onNavigateTarget: (target: FleetTarget) => void;
  /** Lists only this extension fleet's agents and rows (a fleet's own page), with no fleet map. */
  group?: FleetGroupKey;
  /**
   * The page filters, when the page draws them in its header (`FleetMatrixFilterControls`, `useFleetMatrixFilters`).
   * Without them the matrix holds its own and draws the controls above its table header.
   */
  filters?: FleetMatrixFilters;
}

/**
 * Deterministic cross-agent & multi-project Fleet Matrix for Team Leads and
 * Platform Operators (Option 2A on Home). Shows 7d fleet spend & tokens,
 * cross-project environment rollout badges (`1..N` configurable environments
 * per logical agent), latest eval pass rates, 24h error rates & p95 latency,
 * and lifecycle gates.
 *
 * Stage vocabulary: this view shows
 * both, under different names. "Stage" is where an agent is, the furthest
 * place reached (Build, Dev, Staging, Prod: `stage` on agents-list/v1, section
 * 4.2.2), on every row, extension rows included. "Lifecycle gate" is what to do
 * next (Home's gate phrase from `fleetLifecycle`), only on native rows, where
 * core holds the eval and deployment facts it needs. The gate cell no longer
 * leads with Build/Evaluate/Ship/Operate, so "Build" means one thing here.
 *
 * Below the native table, extension fleets and unlisted rows from the hub
 * (`AdkFleetExtensionRows`).
 */
export const FleetMatrix: React.FC<FleetMatrixProps> = ({ agents: allAgents, evals, onNavigateTarget, group, filters: pageFilters }) => {
  const ownFilters = useFleetMatrixFilters();
  const filters = pageFilters ?? ownFilters;
  const envFilter = filters.env;
  const healthFilter = filters.health;
  const hub = useHubAgents();
  // Home's list reads each row's eval runs once it is on screen; any row reads its Overview when the pointer rests on it.
  const intent = usePrefetchIntent({ visible: !group });
  const allRows = useMemo(() => hub.data?.rows ?? [], [hub.data]);
  const hubRows = useMemo(() => (group ? fleetGroupRows(allRows, group) : allRows), [allRows, group]);
  const agents = useMemo(() => {
    if (!group) return allAgents;
    const mine = new Set(hubRows.map((r) => r.agent));
    return allAgents.filter((a) => a.extension && mine.has(a.app));
  }, [allAgents, group, hubRows]);
  // The agents the table lists, so Extension rows shows only the group rows and what the table couldn't place.
  const listedApps = useMemo(() => new Set(agents.map((a) => a.app)), [agents]);
  const hubStage = useMemo(() => stageByAgent(hubRows), [hubRows]);
  const hubAttention = useMemo(() => hubAttentionByAgent(hubRows), [hubRows]);
  const extensionAttention = useMemo(() => extensionAttentionByAgent(hubRows), [hubRows]);
  const extensionRows = useMemo(() => extensionRowByAgent(hubRows), [hubRows]);
  // Extension metrics (`metrics/v1`): on a fleet's own page, only that fleet's share.
  const allMetrics = useHubMetrics();
  const metricsPending = useHubMetricsPending();
  const groupExtension = group ? hubRows[0]?.extension : undefined;
  const metrics = useMemo(
    () => (allMetrics && group ? narrowMetrics(allMetrics, (s) => s.fleet === group.fleet && s.extension === groupExtension) : allMetrics),
    [allMetrics, group, groupExtension],
  );
  const spendMetric = windowMetric(metrics, 'usd', 'spend');
  // Sources and fleets the hub could not read: on a fleet's own page, only that fleet's.
  const ofGroup = (u: { source: string; fleet?: string | null }) => !group || (u.fleet === group.fleet && u.source === groupExtension);
  const metricsUnread = useHubMetricsUnread().filter(ofGroup);
  const rowsUnread = hub.unread.filter(ofGroup);
  const columns = useMetricColumns(metrics, metricsPending, !group);

  const alerts = useFiringAlertsByAgent();
  const rows = useMemo(
    () =>
      agents.map((agent) => {
        const ev = evals[agent.app] ?? (agent.local ? NO_EVAL : remoteEvalFact(agent));
        const gate = fleetLifecycle(agent, ev);
        // A firing Cloud Monitoring alert on the agent: the prod pill and the SLO count turn error.
        const alerting = alerts.has(agent.app);
        const envs = agentEnvironments(agent, false);
        // An agent an extension serves has none of core's facts: only its extension's own attention counts (#5).
        const attention = agent.extension ? extensionAttention[agent.app] : undefined;
        // Core's own error/regression signals, plus what the hub reports on this agent's rows (34-generative-home.md follow-up 1).
        const needsAttention = agent.extension
          ? attention !== undefined
          : alerting || agent.attention.length > 0 || gate.kind === 'regressed' || (hubAttention[agent.app]?.length ?? 0) > 0;
        return { agent, ev, gate, alerting, envs, needsAttention, attention, stage: hubStage[agent.app] ?? null };
      }),
    [agents, evals, hubStage, hubAttention, extensionAttention, alerts],
  );

  const filteredRows = useMemo(
    () =>
      rows.filter((r) => {
        if (envFilter !== 'all' && !r.envs.some((e) => e.tier === envFilter && e.state !== 'not-deployed')) return false;
        if (healthFilter === 'attention' && !r.needsAttention) return false;
        if (healthFilter === 'healthy' && r.needsAttention) return false;
        return true;
      }),
    [rows, envFilter, healthFilter],
  );

  // Manager lets the person pick their agents here and suspend or end them together (`FleetBulk`).
  const visibleAgents = useMemo(() => filteredRows.map((r) => r.agent.app), [filteredRows]);
  const bulk = useFleetBulk({
    fleetRow: group ? (findFleetGroup(allRows, group)?.fleetRow ?? null) : null,
    rows: hubRows,
    visible: visibleAgents,
  });
  const pickableShown = visibleAgents.filter(bulk.pickable);
  const pickedShown = pickableShown.filter((a) => bulk.selected.has(a)).length;

  const totals = useMemo(() => {
    const hasCost = agents.some((a) => a.production.cost7d !== null);
    const hasTokens = agents.some((a) => a.production.tokens7d !== null);
    const cost7d = hasCost ? agents.reduce((sum, a) => sum + (a.production.cost7d ?? 0), 0) : null;
    const tokens7d = hasTokens ? agents.reduce((sum, a) => sum + (a.production.tokens7d ?? 0), 0) : null;
    const runs7d = agents.reduce((sum, a) => sum + a.production.runs7d, 0);
    const liveCount = agents.filter((a) => a.status === 'live' || a.status === 'updating').length;
    const alertingAgents = rows.filter((r) => r.alerting).map((r) => r.agent);
    const allEnvs = rows.flatMap((r) => r.envs.filter((e) => e.state !== 'not-deployed'));
    const uniqueProjects = new Set(allEnvs.map((e) => e.gcpProjectId)).size;
    return {
      // Nothing measured (no metrics route over HTTP): the cards say unmeasured rather than $0.
      measured: agents.some((a) => a.production.measured),
      cost7d,
      tokens7d,
      runs7d,
      liveCount,
      alertingAgents,
      activeEnvCount: allEnvs.length,
      uniqueProjects,
    };
  }, [agents, rows]);
  const samplesOn = __ACC_DEMO__ && totals.cost7d !== null;
  const spendHover = samplesOn ? sampleDataHoverOf('data-acc-fleet-spend-hovercard') : undefined;

  type Row = (typeof rows)[number];
  const matrixColumns: TableColumn<Row>[] = [
    ...(bulk.enabled
      ? [
          {
            key: 'pick',
            fixed: true,
            name: accBulkAllLabel(pickableShown.length),
            label: (
              <Checkbox
                id={`${ID}-pick-all`}
                size="s"
                checked={pickableShown.length > 0 && pickedShown === pickableShown.length}
                indeterminate={pickedShown > 0 && pickedShown < pickableShown.length}
                disabled={pickableShown.length === 0 || bulk.running}
                aria-label={accBulkAllLabel(pickableShown.length)}
                onChange={(on) => bulk.setAll(pickableShown, on)}
              />
            ),
          } satisfies TableColumn<Row>,
        ]
      : []),
    { key: 'agent', label: ADK_FLEET_COL_AGENT },
    // The project id after each pill is cut at the baseline's column width (FT-05, review wave3-sweep S3-03).
    { key: 'envs', label: ADK_FLEET_COL_ENVIRONMENTS, shrink: true, cap: ENV_COLUMN_CAP },
    { key: 'eval', label: ADK_FLEET_COL_EVAL },
    { key: 'prod', label: ADK_FLEET_COL_PROD },
    // Extension metrics replace the sample column with a Spend and a Tokens column (`metricColumns`).
    ...(columns.length
      ? columns.map((c) => ({
          key: `metric-${c.unit}`,
          label: c.title,
          numeric: true,
        }))
      : [
          {
            key: 'spend',
            label: samplesOn ? ADK_FLEET_COL_SPEND_SAMPLE : ADK_FLEET_COL_SPEND,
            numeric: true,
          },
        ]),
    { key: 'stage', label: ADK_FLEET_COL_STAGE_REACHED },
    { key: 'gate', label: ADK_FLEET_COL_STAGE },
    { key: 'open', label: '', fixed: true },
  ];
  // No sort and no resize edge: the matrix had none, and a move onto the kit adds no control.
  const table = useTable<Row>({
    id: `${ID}-table`,
    columns: matrixColumns,
    rows: filteredRows,
    measureRows: rows,
    rowKey: (r) => r.agent.app,
    measureKey: (r) => `${r.agent.app}|${r.envs.length}|${metricsPending ? 1 : 0}|${metrics ? 1 : 0}`,
    initialSort: null,
    resize: false,
  });
  const { tableRef } = table;

  const renderRow = (r: Row, divider: boolean) => {
    const { agent, ev, gate, alerting, envs, attention, stage } = r;
    const target: FleetTarget = { page: 'overview', app: agent.app };
    // An extension's agent: its row's details as a secondary line and tooltip, and a team agent's tag.
    const extRow = agent.extension ? extensionRows[agent.app] : undefined;
    const detailsLine = extRow ? rowDetailsLine(extRow) : null;
    const passPct = ev.latest ? formatEvalSummaryScore(ev.latest.passRate, ev.latest.scoreFormat) : null;
    // The score opens its run, so the row holds a control.
    const runLink = Boolean(passPct && ev.source !== 'none' && ev.latest?.id);
    const deltaText =
      ev.latest?.delta !== null && ev.latest?.delta !== undefined && ev.latest.delta !== 0
        ? ev.latest.scoreFormat?.kind === 'score'
          ? `${ev.latest.delta > 0 ? '+' : ''}${(ev.latest.delta / 100).toFixed(2)}`
          : `${ev.latest.delta > 0 ? '+' : ''}${ev.latest.delta} pts`
        : null;
    const errPct = agent.production.measured ? `${(agent.production.errorRate * 100).toFixed(1)}%` : null;
    const p95Sec = agent.production.measured ? `${(agent.production.p95Ms / 1000).toFixed(1)}s` : null;
    const cells: Record<string, React.ReactNode> = {
      pick: bulk.pickable(agent.app) && (
        <Checkbox
          id={`${ID}-pick-${agent.app}`}
          size="s"
          checked={bulk.selected.has(agent.app)}
          disabled={bulk.running}
          aria-label={accBulkRowLabel(agent.app)}
          onChange={(on) => bulk.toggle(agent.app, on)}
        />
      ),
      agent: (
        <>
          <span className="text-ui-on-surface">{agent.app}</span>
          {agent.team && <span className="pl-2 text-ui-on-surface">{agent.team}</span>}
          {agent.extension && <StatusBadge variant="label" label={agent.extension} className="ml-2" />}
          {extRow && isTeamRow(extRow) && <StatusBadge variant="label" label={ADK_FLEET_EXT_TEAM_TAG} className="ml-2" />}
          {extRow && detailsLine && (
            <span
              id={`${ID}-row-${agent.app}-details`}
              title={rowDetailsTitle(extRow)}
              className="block max-w-[320px] truncate body-medium text-ui-on-surface"
            >
              {detailsLine}
            </span>
          )}
        </>
      ),
      envs: (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          {envs.map((env) => (
            <EnvironmentPill key={env.id} env={env} alerting={alerting} app={agent.app} />
          ))}
        </div>
      ),
      eval: passPct ? (
        <span className="inline-flex items-center gap-1.5">
          <EvalScoreCell id={`${ID}-row-${agent.app}-eval`} app={agent.app} fact={ev} />
          {deltaText && (
            // The change's tone sits on its arrow, the amount in ink.
            <span className="inline-flex items-center gap-1 text-ui-on-surface">
              <Icon size={16} aria-hidden="true" className={(ev.latest?.delta ?? 0) < 0 ? 'text-ui-error' : 'text-ui-positive'}>
                {(ev.latest?.delta ?? 0) < 0 ? 'arrow_downward' : 'arrow_upward'}
              </Icon>
              {deltaText}
            </span>
          )}
        </span>
      ) : (
        // An extension's agent with no eval runs: a quiet dash, not ADK's "No eval".
        <span className="text-ui-on-surface">{agent.extension ? ADK_DATA_UNMEASURED : ADK_FLEET_NO_EVAL}</span>
      ),
      prod:
        errPct && p95Sec ? (
          <span className="inline-flex items-center gap-1.5">
            <PageStatusMark tone={alerting ? 'error' : 'positive'} label={`${errPct} err`} />
            <span className="text-ui-on-surface">{`p95 ${p95Sec}`}</span>
          </span>
        ) : (
          // No metrics route serves a deployed agent yet: unmeasured, not undeployed. An extension's agent: its row's state.
          <span className="text-ui-on-surface">
            {agent.extension
              ? (agent.state ?? ADK_DATA_UNMEASURED)
              : agent.status === 'local'
                ? ADK_FLEET_ENV_NOT_DEPLOYED
                : agent.status === 'stopped'
                  ? ACC_AGENT_DEPLOY_STOPPED
                  : agent.status === 'unknown'
                    ? ADK_DEPLOY_STATE_UNKNOWN
                    : ADK_DATA_UNMEASURED}
          </span>
        ),
      spend: (() => {
        const hasTokens = agent.production.tokens7d !== null && agent.production.tokens7d > 0;
        const hasCost = agent.production.cost7d !== null && agent.production.cost7d > 0;
        if (metricsPending && !hasTokens && !hasCost) return <VizSkeletonPill />;
        if (hasTokens && agent.production.cost7d !== null) {
          return <span className="text-ui-on-surface">{`${compactNumber(agent.production.tokens7d!)}, ${formatUsd(agent.production.cost7d)}`}</span>;
        }
        if (hasTokens) return <span className="text-ui-on-surface">{compactNumber(agent.production.tokens7d!)}</span>;
        if (hasCost) return <span className="text-ui-on-surface">{formatUsd(agent.production.cost7d!)}</span>;
        return <span className="text-ui-on-surface">{ADK_DATA_UNMEASURED}</span>;
      })(),
      stage: <span className="text-ui-on-surface">{stage ?? ADK_FLEET_STAGE_UNKNOWN}</span>,
      // The gate reads core's eval and deployment facts, which an extension's agent doesn't have.
      gate: <span className="text-ui-on-surface">{agent.extension ? ADK_DATA_UNMEASURED : GATE_LABEL[gate.kind]}</span>,
      open: (
        <Icon size={20} className="text-ui-on-surface">
          chevron_right
        </Icon>
      ),
    };
    for (const c of columns) {
      const cell = metrics ? metricCell(rowMetrics(metrics, extRow ?? { agent: agent.app }), c.unit, metrics.window) : null;
      cells[`metric-${c.unit}`] = cell ? (
        <span id={`${ID}-row-${agent.app}-metric-${c.unit}`} title={cell.title} className="text-ui-on-surface">
          {cell.text}
          {cell.toDate && <span className="pl-1">{ACC_METRIC_TO_DATE}</span>}
        </span>
      ) : metricsPending ? (
        <VizSkeletonPill />
      ) : (
        <span className="text-ui-on-surface">{'\u2013'}</span>
      );
    }
    return (
      <DataTableRow
        key={agent.app}
        {...intent({ agent: agent.app })}
        id={`${ID}-row-${agent.app}`}
        className={cn('cursor-pointer', ACC_ROW_FOCUS)}
        onClick={() => onNavigateTarget(target)}
        selected={bulk.selected.has(agent.app)}
        divider={divider}
        onKeyDown={(e) => {
          // A checkbox in the row takes its own keys.
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onNavigateTarget(target);
          }
        }}
        tabIndex={0}
        // A row with a control in it (a checkbox, its score's run link) is not a link (a control inside a link): its
        // cells keep their row.
        role={bulk.enabled || runLink ? undefined : 'link'}
        aria-label={bulk.enabled || runLink ? undefined : rowLabel(agent, stage, gate.kind, attention)}
      >
        {table.columns.map((c) => (
          <DataTableCell
            key={c.key}
            data-col={c.key}
            numeric={c.numeric}
            className={c.numeric ? 'whitespace-nowrap tabular-nums' : 'whitespace-nowrap'}
            // A pick is not the row's own click or Enter, so it must not open the agent; the arrows still reach the table.
            onClick={c.key === 'pick' ? (e) => e.stopPropagation() : undefined}
            onKeyDown={c.key === 'pick' ? (e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation() : undefined}
          >
            {cells[c.key]}
          </DataTableCell>
        ))}
      </DataTableRow>
    );
  };

  return (
    <div id={ID} className="flex flex-col gap-6">
      {rowsUnread.length > 0 && <ExtensionReadError id={`${ID}-unread`} unread={rowsUnread} onRetry={() => void hub.refetch()} scope="inline" />}
      {/* 1. Fleet Summary Scorecards */}
      {/* One subject, one connected group of tiles: 4px seams, corners by place. */}
      <TileGroup id={`${ID}-summary`} label={ACC_TILES_FLEET_SUMMARY}>
        <TileGroupTile
          id={`${ID}-card-spend`}
          title={spendMetric && metrics ? metricTitle(spendMetric, metrics.window) : ADK_FLEET_SPEND_TITLE}
          {...(spendMetric || (metricsPending && !totals.measured) || !(totals.measured && totals.cost7d !== null && spendHover?.bullets)
            ? {}
            : {
                figure: <span className={ACC_CARD_FIGURE}>{formatUsd(totals.cost7d!)}</span>,
                figureProps: { id: `${ID}-card-spend-figure` },
                hover: {
                  title: ADK_FLEET_SPEND_TITLE,
                  bullets: spendHover.bullets,
                  marker: spendHover.marker,
                },
              })}
        >
          {!spendMetric && metricsUnread.length ? (
            <>
              <span id={`${ID}-card-spend-total`} className={ACC_CARD_FIGURE}>
                {ACC_METRIC_UNREAD}
              </span>
              <span id={`${ID}-card-spend-unread`} className={cn('mt-auto min-w-0', ACC_CARD_MUTED)}>
                <TruncatedText text={accExtensionUnread([...new Set(metricsUnread.map((u) => u.label ?? u.source))])} focusable={false} />
              </span>
            </>
          ) : spendMetric && metrics ? (
            <>
              <span id={`${ID}-card-spend-total`} className={ACC_CARD_FIGURE}>
                {spendMetric.total === null ? ADK_DATA_UNMEASURED : formatMetricValue(spendMetric.total, 'usd')}
              </span>
              <span id={`${ID}-card-spend-breakdown`} className={cn('mt-auto min-w-0', ACC_CARD_MUTED)}>
                <TruncatedText text={metricBreakdown(spendMetric)} focusable={false} />
              </span>
            </>
          ) : metricsPending && !totals.measured ? (
            <span id={`${ID}-card-spend-pending`} role="status" className={ACC_CARD_FIGURE}>
              <VizSkeletonPill />
            </span>
          ) : (
            <>
              {!(totals.measured && totals.cost7d !== null && spendHover?.bullets) && (
                <span className={ACC_CARD_FIGURE}>{totals.measured && totals.cost7d !== null ? formatUsd(totals.cost7d) : ADK_DATA_UNMEASURED}</span>
              )}
              {totals.measured && totals.tokens7d !== null && (
                <span id={`${ID}-card-spend-tokens`} className={cn('mt-auto', ACC_CARD_MUTED)}>
                  {fill(ADK_FLEET_SPEND_DETAIL, { tokens: compactNumber(totals.tokens7d) })}
                </span>
              )}
            </>
          )}
        </TileGroupTile>

        <TileGroupTile id={`${ID}-card-requests`} title={ADK_FLEET_REQUESTS_TITLE}>
          {metricsPending && !totals.measured ? (
            <span id={`${ID}-card-requests-pending`} role="status" className={ACC_CARD_FIGURE}>
              <VizSkeletonPill />
            </span>
          ) : (
            <span className={ACC_CARD_FIGURE}>{totals.measured ? compactNumber(totals.runs7d) : ADK_DATA_UNMEASURED}</span>
          )}
          <span className={cn('mt-auto', ACC_CARD_MUTED)}>{fill(ADK_FLEET_REQUESTS_DETAIL, { live: String(totals.liveCount), total: String(agents.length),
            })}</span>
        </TileGroupTile>

        <TileGroupTile id={`${ID}-card-slo`} title={ADK_FLEET_SLO_TITLE}>
          <span className="flex items-center gap-2">
            {totals.alertingAgents.length > 0 ? (
              <PageStatusMark tone="error" label={fill(ADK_FLEET_SLO_ALERTING, { count: String(totals.alertingAgents.length),
                })} />
            ) : (
              <PageStatusMark tone="positive" label={ADK_FLEET_SLO_HEALTHY} />
            )}
          </span>
          <span className={cn('mt-auto', ACC_CARD_MUTED)}>
            {totals.alertingAgents.length > 0
              ? fill(ADK_FLEET_SLO_DETAIL, { app: totals.alertingAgents.map((a) => a.app).join(', '),
                })
              : ADK_FLEET_SLO_DETAIL_OK}
          </span>
        </TileGroupTile>

        <TileGroupTile id={`${ID}-card-envs`} title={ADK_FLEET_ENVS_TITLE}>
          <span className={ACC_CARD_FIGURE}>{totals.uniqueProjects}</span>
          <span className={cn('mt-auto', ACC_CARD_MUTED)}>
            {accFleetEnvsDetail(totals.uniqueProjects, totals.activeEnvCount)}
          </span>
        </TileGroupTile>
      </TileGroup>

      {/* 1b. Fleet map, by lifecycle or by deployment: across fleets, so not on one fleet's page */}
      {!group && <FleetMap agents={agents} evals={evals} />}

      {/* 2. The page filters belong in the page header (`filters` + `FleetMatrixFilterControls`). A host that
          passes none (a test, a page not moved yet) keeps the old switches here, above the table's header. */}
      {!pageFilters && (
        <div id={`${ID}-filters`} className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedSwitch
          id={`${ID}-env-filter`}
          label={ADK_FLEET_FILTER_ENV_LABEL}
          value={envFilter}
          onChange={(v) => filters.setEnv(v as EnvFilter)}
          options={[
            { id: 'all', label: ADK_FLEET_FILTER_ENV_ALL },
            { id: 'prod', label: ACC_OVERVIEW_ENV_PROD },
            { id: 'staging', label: ACC_OVERVIEW_ENV_STAGING },
            { id: 'dev', label: ACC_OVERVIEW_ENV_DEV },
          ]}
        />
        <SegmentedSwitch
          id={`${ID}-health-filter`}
          label={ADK_FLEET_FILTER_HEALTH_LABEL}
          value={healthFilter}
          onChange={(v) => filters.setHealth(v as HealthFilter)}
          options={[
            { id: 'all', label: ADK_FLEET_FILTER_HEALTH_ALL },
            { id: 'attention', label: ADK_FLEET_FILTER_HEALTH_ATTENTION },
            { id: 'healthy', label: ADK_FLEET_FILTER_HEALTH_HEALTHY },
          ]}
        />
      </div>
      )}

      {/* 3. Cross-Project Agent & Environment Matrix Table: the Home agents table's treatment. */}
      <div className="flex flex-col gap-3" onKeyDown={bulk.onKeyDown}>
      {bulk.enabled && (
        <p id={`${ID}-bulk-others`} className="body-small text-ui-on-surface-variant">
          {ACC_BULK_OTHERS}
        </p>
      )}
      {bulk.bar}
      <TableSection id={`${ID}-section`} title={ACC_FLEET_MATRIX_TITLE} count={filteredRows.length} countLabel={accFleetMatrixCount}>
          <SectionCard id={`${ID}-card`} innerClassName="flex flex-col">
            <ScrollX>
        <table ref={tableRef} id={`${ID}-table`} aria-labelledby={`${ID}-section-title`} {...tableLayout(table.widths)}>
          <ColGroup columns={table.widths} />
                <TableHead id={`${ID}-table`} table={table}
          />
          <tbody>
            {table.rows.map((r, i) => renderRow(r, i < table.rows.length - 1))}
          </tbody>
        </table>
      </ScrollX>
      {/* A filter that matches nothing keeps the head; its line sits under the table, inside the card (rule 4). */}
      {filteredRows.length === 0 && (
        <p id={`${ID}-no-match`} className="py-3 body-medium text-ui-on-surface-variant">{ADK_FLEET_EMPTY_FILTER}</p>
      )}
          </SectionCard>
        </TableSection>
      </div>
      {bulk.dialog}

      {/* 4. Extension fleets and unlisted rows from the hub */}
      {hub.error ? (
        <p id={`${ID}-hub-error`} className="body-small text-ui-on-surface-variant">
          {fill(ADK_FLEET_HUB_ERROR, { message: hub.error instanceof Error ? hub.error.message : String(hub.error),
          })}
        </p>
      ) : (
        <>
          {/* The full list failed after the fast rows: they stay, with the reason as a note. */}
          {hub.extensionsError && (
            <p id={`${ID}-hub-error`} className="body-small text-ui-on-surface-variant">
              {fill(ADK_FLEET_HUB_ERROR, {
                message: hub.extensionsError instanceof Error ? hub.extensionsError.message : String(hub.extensionsError),
              })}
            </p>
          )}
          <FleetExtensionRows rows={hubRows} notes={hub.data?.notes ?? []} tier={envFilter} health={healthFilter} listed={listedApps} />
        </>
      )}
    </div>
  );
};
