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
 * Group 3 (`Active issues`) model backed by `signals/v1`, `fleet-metrics/v1`, and `source-status/v1`:
 * - `Alerts firing`: active firing alerts & failed/missing deploys from `signals/v1` (no `alertKindOf` regexes)
 * - `Errors & latency`: `error_rate` + `turn_latency_p95` (latency is turn latency) from `fleet-metrics/v1` with explicit basis & coverage
 * - `Vulnerable agents`: active security signals from `signals/v1`, surfacing inline `Not set up`
 *   state & setup action instead of `0` when `scc` / `artifact_analysis` is `needs_setup` / `no_access`.
 */
import { useState } from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_F_FIRING,
  ACC_HUB_FOOTER_NONE,
  ACC_ISSUES_F_HEALTH,
  ACC_ISSUES_F_SECURITY,
  ACC_ISSUES_HEALTH,
  ACC_ISSUES_NO_SECURITY,
  ACC_ISSUES_SECURITY,
  ACC_KPI_FIRING,
  ACC_MGR_ALERTS_STATE_FAILED,
  ACC_MGR_ALERTS_STATE_FIRING,
  ACC_NO_FIRING,
  ADK_DEPLOY_STATE_MISSING,
  accFoldedIssues,
  accFooterFiring,
  accFooterHealth,
} from '../../../../copy.ts';
import {
  ACC_MM_ISSUES_NO_HEALTH,
  ACC_MM_SEC_SOURCE_AGENT_ANOMALY,
  ACC_MM_SEC_SOURCE_ARTIFACT_ANALYSIS,
  ACC_MM_SEC_SOURCE_MODEL_ARMOR,
  ACC_MM_SEC_SOURCE_OSV,
  ACC_MM_SEC_SOURCE_SCC,
  ACC_MM_SEC_SOURCE_SDP,
  ACC_MM_SECURITY_SETUP_CAPTION,
  accMmP95,
} from '../../../../copy/managerMetrics.ts';
import {
  ACC_SOURCES_HOW_TO_SET_UP,
  ACC_SOURCES_NOT_SET_UP,
  ACC_SOURCES_SET_UP,
  accSourcesSetupActionAria,
} from '../../../../copy/sources.ts';
import { isSelfServeRequirement } from '../../../sources/index.ts';
import type {
  FleetMetric,
  SignalRecord,
  SourceStatusEntry,
} from '../../../../hub/types.ts';
import {
  displayLatencyIdOf,
  formatReadoutBasis,
  formatReadoutValue,
  formatReadoutWindow,
  hasExplicitBasis,
  metricProvenanceOf,
  provenanceHoverOf,
} from '../../../../platform/metrics/readout/index.ts';
import { envKeyOf, envLabelOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { useTeams } from '../../../../platform/navigation/scopeGroups.ts';
import type { Status, StatusFooterChartPoint } from '../../../../platform/shared/calm/StatusCard.tsx';
import { ROUTES } from '../../../../routes.ts';
import { agentTeamOf } from '../../manager/managerModel.ts';
import {
  firingAlertSignals,
  isActiveSignal,
  securitySignals,
} from '../../manager/managerSignals.ts';
import type { ManagerHomeData } from '../managerHomeContext.tsx';
import type { ManagerDomainCardItem } from './ManagerDomainCardsSection.tsx';
import { unreported } from './unreported.ts';

export const ISSUES_KPI_STORE_KEY = 'acc.managerHome.g3';
export const ISSUES_DEFAULT_KEYS = ['firing', 'health', 'security'] as const;

type IssueAlertKind = 'error-rate' | 'deploy-failed' | 'runtime-attention';

export interface IssueQueueItem {
  key: string;
  agent: string;
  env: string;
  kind: IssueAlertKind;
  task: string;
  severity: 'error' | 'warning';
  detail: string;
  owner: string | null;
  team: string;
  signal: SignalRecord;
}

/** An agent with an active reliability signal (error rate or latency breach). */
export interface IssueHealthEntry {
  key: string;
  agent: string;
  env: string;
  detail: string;
  owner: string | null;
  team: string;
  signal: SignalRecord;
}

export interface IssueSecurityEntry {
  agent: string;
  count: number;
  owner: string | null;
  team: string;
  signals: SignalRecord[];
}

export interface IssuesDailyBucket {
  label: string;
  critical: number;
  warning: number;
  security: number;
  total: number;
}

const SECURITY_SOURCE_LABELS: Readonly<Record<string, string>> = {
  scc: ACC_MM_SEC_SOURCE_SCC,
  security_command_center: ACC_MM_SEC_SOURCE_SCC,
  artifact_analysis: ACC_MM_SEC_SOURCE_ARTIFACT_ANALYSIS,
  osv: ACC_MM_SEC_SOURCE_OSV,
  agent_anomaly_detection: ACC_MM_SEC_SOURCE_AGENT_ANOMALY,
  model_armor: ACC_MM_SEC_SOURCE_MODEL_ARMOR,
  sensitive_data_protection: ACC_MM_SEC_SOURCE_SDP,
};

export function securitySourceLabelOf(source: string): string {
  return SECURITY_SOURCE_LABELS[source] ?? source;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function classifySignal(signal: SignalRecord): IssueAlertKind {
  if (signal.category === 'deploy') return 'deploy-failed';
  if (signal.evidence?.metric === 'error_rate') return 'error-rate';
  return 'runtime-attention';
}

function unreadySecuritySourcesOf(data: ManagerHomeData): {
  unready: SourceStatusEntry[];
  hasAnySource: boolean;
} {
  const byId = new Map<string, SourceStatusEntry>();
  let hasAnySource = false;

  for (const entry of data.sourcesStatus?.sources ?? []) {
    if (entry.category !== 'security') continue;
    hasAnySource = true;
    if (entry.status === 'needs_setup' || entry.status === 'no_access') {
      byId.set(entry.id, entry);
    }
  }

  for (const summary of data.signals?.sources ?? []) {
    if (summary.category !== 'security') continue;
    hasAnySource = true;
    if ((summary.status === 'needs_setup' || summary.status === 'no_access') && !byId.has(summary.source)) {
      byId.set(summary.source, {
        id: summary.source,
        label: SECURITY_SOURCE_LABELS[summary.source] ?? summary.source,
        category: 'security',
        status: summary.status,
        feeds: [],
        requirements: [],
        ...(summary.note ? { note: summary.note } : {}),
      });
    }
  }

  return { unready: [...byId.values()], hasAnySource };
}

function scopedFleetMetric(
  data: ManagerHomeData,
  metricId: 'error_rate' | 'turn_error_rate' | 'turn_latency_p95' | 'latency_p95' | 'active_deployments',
): FleetMetric | null {
  if (data.scope.team && data.scope.byAgent.size === 0) return null;
  const fm = data.fleetMetrics;
  if (!fm) return null;
  return fm.metrics.find((m) => m.id === metricId) ?? null;
}

export function useIssuesModel(
  data: ManagerHomeData,
  opts?: { readOnly?: boolean; onOpenSourceSetup?: (entry: SourceStatusEntry) => void },
): {
  items: ManagerDomainCardItem[];
  statuses: Map<string, Status>;
  queue: IssueQueueItem[];
  healthEntries: IssueHealthEntry[];
  healthMeasured: boolean;
  securityEntries: IssueSecurityEntry[];
  securityMeasured: boolean;
  unreadySecuritySources: SourceStatusEntry[];
  securitySignalList: SignalRecord[];
  dailyBuckets: IssuesDailyBucket[];
  alertThreshold: number;
  criticalNow: number;
  warningNow: number;
  securityNow: number;
} {
  const savedTeams = useTeams();
  const [fallbackNow] = useState(() => Date.now());
  const { scope, signals } = data;
  const scopedAgents = scope.team || scope.byAgent.size > 0 ? new Set(scope.byAgent.keys()) : undefined;
  const allSignals = signals?.signals ?? [];

  const firing = firingAlertSignals(allSignals, scopedAgents);
  const queue: IssueQueueItem[] = firing
    .map((sig) => {
      const kind = classifySignal(sig);
      const envName = sig.env ? envLabelOf(envKeyOf(sig.env)) : ACC_AGENT_STAT_NONE;
      const agentRows = scope.byAgent.get(sig.agent) ?? [];
      return {
        key: sig.id,
        agent: sig.agent,
        env: envName,
        kind,
        task: sig.kind === 'deploy.missing' ? ADK_DEPLOY_STATE_MISSING : kind === 'deploy-failed' ? ACC_MGR_ALERTS_STATE_FAILED : ACC_MGR_ALERTS_STATE_FIRING,
        severity: (sig.severity === 'critical' || sig.severity === 'high' ? 'error' : 'warning') as 'error' | 'warning',
        detail: sig.title,
        owner: scope.ownersByAgent.get(sig.agent) ?? null,
        team: agentTeamOf(agentRows, savedTeams).label,
        signal: sig,
      };
    })
    .sort((a, b) => a.agent.localeCompare(b.agent) || a.key.localeCompare(b.key));

  const criticalNow = queue.filter((q) => q.severity === 'error').length;
  const warningNow = queue.filter((q) => q.severity === 'warning').length;
  const errorRateNow = queue.filter((q) => q.kind === 'error-rate').length;

  const healthSignals = allSignals.filter(
    (s) =>
      (!scopedAgents || scopedAgents.has(s.agent)) &&
      isActiveSignal(s) &&
      s.category === 'reliability',
  );
  const healthEntries: IssueHealthEntry[] = healthSignals.map((sig) => ({
    key: sig.id,
    agent: sig.agent,
    env: sig.env ? envLabelOf(envKeyOf(sig.env)) : ACC_AGENT_STAT_NONE,
    detail: sig.title,
    owner: scope.ownersByAgent.get(sig.agent) ?? null,
    team: agentTeamOf(scope.byAgent.get(sig.agent) ?? [], savedTeams).label,
    signal: sig,
  }));
  const healthAgents = new Set(healthEntries.map((e) => e.agent)).size;

  const secSignals = securitySignals(allSignals, scopedAgents);
  const secByAgent = new Map<string, SignalRecord[]>();
  for (const sig of secSignals) {
    const arr = secByAgent.get(sig.agent) ?? [];
    arr.push(sig);
    secByAgent.set(sig.agent, arr);
  }
  const securityEntries: IssueSecurityEntry[] = [...secByAgent.entries()]
    .map(([agent, sigs]) => ({
      agent,
      count: sigs.length,
      owner: scope.ownersByAgent.get(agent) ?? null,
      team: agentTeamOf(scope.byAgent.get(agent) ?? [], savedTeams).label,
      signals: sigs,
    }))
    .sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent));
  const securityNow = securityEntries.length;

  const { unready: unreadySecuritySources, hasAnySource: hasSecuritySource } = unreadySecuritySourcesOf(data);
  const securityNeedsSetup = securityNow === 0 && unreadySecuritySources.length > 0;
  const securityMeasured = Boolean(signals && (securityNow > 0 || (hasSecuritySource && unreadySecuritySources.length === 0)));

  // Errors & latency from `fleet-metrics/v1` (`error_rate` + hub-selected `display_latency_id`, matching Builder Home;
  // in a local-only workspace with 0 active deployments, fall back to local-session `turn_error_rate` just like Builder Home).
  const activeMetric = scopedFleetMetric(data, 'active_deployments');
  const localOnlyWorkspace = activeMetric?.value === 0;
  const rawErrMetric = scopedFleetMetric(data, 'error_rate');
  const localTurnErrMetric =
    localOnlyWorkspace && (!rawErrMetric || rawErrMetric.value === null)
      ? scopedFleetMetric(data, 'turn_error_rate')
      : null;
  const errMetric =
    localTurnErrMetric && localTurnErrMetric.basis.source === 'local' && localTurnErrMetric.value !== null
      ? localTurnErrMetric
      : rawErrMetric;
  const displayLatencyId = displayLatencyIdOf(data.fleetMetrics);
  const latMetric = scopedFleetMetric(data, displayLatencyId);
  const healthMeasured = Boolean(errMetric && errMetric.value !== null);

  // 7-day daily breakdown derived from `signals/v1` timestamps (`first_seen`), anchored on the current hub window end.
  const parsedEnd = data.fleetMetrics?.end ? Date.parse(data.fleetMetrics.end) : NaN;
  const anchorRaw = Number.isFinite(parsedEnd) ? parsedEnd : fallbackNow;
  const anchorDate = new Date(anchorRaw);
  const anchorDayStart = Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), anchorDate.getUTCDate());
  const totalOpenNow = criticalNow + warningNow + securityNow;
  const dailyBuckets: IssuesDailyBucket[] = Array.from({ length: 7 }, (_, d) => {
    const dayStartMs = anchorDayStart - (6 - d) * DAY_MS;
    const dayEndMs = dayStartMs + DAY_MS - 1;
    const label = SHORT_DATE.format(dayStartMs);
    if (d === 6 || totalOpenNow === 0) {
      return {
        label,
        critical: criticalNow,
        warning: warningNow,
        security: securityNow,
        total: totalOpenNow,
      };
    }
    const critical = queue.filter((q) => q.severity === 'error' && Date.parse(q.signal.first_seen) <= dayEndMs).length;
    const warning = queue.filter((q) => q.severity === 'warning' && Date.parse(q.signal.first_seen) <= dayEndMs).length;
    const security = new Set(secSignals.filter((s) => Date.parse(s.first_seen) <= dayEndMs).map((s) => s.agent)).size;
    return {
      label,
      critical,
      warning,
      security,
      total: critical + warning + security,
    };
  });

  const alertThreshold = Math.max(3, Math.ceil((totalOpenNow || 2) * 1.25));

  // 1. Alerts firing card (`acc-g3-firing`)
  const firingPoints: StatusFooterChartPoint[] = dailyBuckets.map((b) => ({
    label: b.label,
    value: b.critical + b.warning,
    tip: `${b.label}: ${(b.critical + b.warning).toLocaleString('en-US')}`,
    to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'issues.firing' } },
  }));
  const firingBase: Status = {
    id: 'acc-g3-firing',
    title: ACC_KPI_FIRING,
    value: queue.length.toLocaleString('en-US'),
    detail: queue.length === 0 ? ACC_NO_FIRING : undefined,
    footerChart: {
      label: ACC_F_FIRING,
      kind: 'bars',
      points: firingPoints,
      lead: 'last',
      caption: accFooterFiring(errorRateNow, queue.length - errorRateNow),
    },
  };
  const firingStatus = signals ? firingBase : unreported(firingBase);

  // 2. Errors & latency card (`acc-g3-health`)
  const errSeries = errMetric?.series?.filter((pt) => pt.value !== null) ?? [];
  const healthPoints: StatusFooterChartPoint[] = errSeries.map((pt) => ({
    label: pt.start.slice(5, 10),
    value: pt.value ?? 0,
    tip: pt.start.slice(0, 10),
    to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'issues.health' } },
  }));
  const errBasisText = errMetric && hasExplicitBasis(errMetric.basis) ? formatReadoutBasis(errMetric.basis).text : null;
  const p95Text = latMetric && latMetric.value !== null ? formatReadoutValue(latMetric.value, 'ms') : null;
  // How the error rate was measured goes in the hover card, never under the figure. The p95
  // stays on the figure's line: it is the card's second figure, not provenance.
  const errRange = data.fleetMetrics?.range ?? '7d';

  const healthDetail = healthMeasured && p95Text ? accMmP95(p95Text) : undefined;

  const healthBase: Status = {
    id: 'acc-g3-health',
    title: ACC_ISSUES_HEALTH,
    value: errMetric && errMetric.value !== null ? formatReadoutValue(errMetric.value, 'ratio') : ACC_AGENT_STAT_NONE,
    detail: healthDetail,
    hover:
      healthMeasured && errMetric
        ? provenanceHoverOf({ window: formatReadoutWindow(errRange), ...metricProvenanceOf(errMetric, errRange) })
        : undefined,
    footerChart: {
      label: ACC_ISSUES_F_HEALTH,
      kind: 'line',
      points: healthPoints,
      reference: 0.05,
      overIsBad: true,
      caption: healthMeasured
        ? accFooterHealth(healthAgents, errMetric?.coverage.in_scope || scope.listedAgents.length)
        : ACC_MM_ISSUES_NO_HEALTH,
      unreported: !healthMeasured,
    },
  };
  const healthStatus: Status = healthMeasured
    ? healthBase
    : {
        ...unreported(healthBase),
        hover: errMetric && errBasisText ? provenanceHoverOf({ basis: errBasisText }) : undefined,
        footerChart: {
          ...unreported(healthBase).footerChart!,
          // How the rate was measured stays in the hover card, never in the rest caption.
          caption: ACC_HUB_FOOTER_NONE,
        },
      };

  // 3. Vulnerable agents card (`acc-g3-security`)
  const securityBase: Status = {
    id: 'acc-g3-security',
    title: ACC_ISSUES_SECURITY,
    value: securityNow.toLocaleString('en-US'),
    footer: {
      label: ACC_ISSUES_F_SECURITY,
      kind: 'list',
      rows: securityEntries.slice(0, 3).map((e) => ({
        label: e.agent,
        value: e.count.toLocaleString('en-US'),
        tone: 'bad' as const,
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'issues.security', agent: e.agent } },
      })),
      empty: ACC_ISSUES_NO_SECURITY,
    },
  };
  const primaryUnreadySecurity = unreadySecuritySources[0];
  const hasSelfServeSecurity = primaryUnreadySecurity
    ? primaryUnreadySecurity.requirements.some((r) => !r.satisfied && isSelfServeRequirement(r))
    : false;
  const securityStatus: Status = securityNeedsSetup
    ? (() => {
        const base = unreported(securityBase);
        return {
          ...base,
          detail: ACC_SOURCES_NOT_SET_UP,
          ...(primaryUnreadySecurity && opts?.onOpenSourceSetup
            ? {
                detailAction: {
                  id: 'acc-g3-security-setup',
                  label: hasSelfServeSecurity && !opts.readOnly ? ACC_SOURCES_SET_UP : ACC_SOURCES_HOW_TO_SET_UP,
                  ariaLabel: accSourcesSetupActionAria(primaryUnreadySecurity.label),
                  onClick: () => opts.onOpenSourceSetup!(primaryUnreadySecurity),
                },
              }
            : {}),
          footer: {
            ...base.footer!,
            empty: ACC_MM_SECURITY_SETUP_CAPTION,
          },
        };
      })()
    : securityMeasured
      ? securityBase
      : unreported(securityBase);

  const items: ManagerDomainCardItem[] = [
    { key: 'firing', view: 'issues.firing', status: firingStatus },
    { key: 'health', view: 'issues.health', status: healthStatus },
    { key: 'security', view: 'issues.security', status: securityStatus },
  ];

  const statuses = new Map<string, Status>(items.map((item) => [item.key, item.status]));

  return {
    items,
    statuses,
    queue,
    healthEntries,
    healthMeasured,
    securityEntries,
    securityMeasured,
    unreadySecuritySources,
    securitySignalList: secSignals,
    dailyBuckets,
    alertThreshold,
    criticalNow,
    warningNow,
    securityNow,
  };
}

export function issuesGroupSummary(data: ManagerHomeData): string | null {
  const { scope, signals } = data;
  if (!signals) return null;
  const scopedAgents = scope.team || scope.byAgent.size > 0 ? new Set(scope.byAgent.keys()) : undefined;
  const firing = firingAlertSignals(signals.signals, scopedAgents);
  const failedDeployCount = firing.filter((s) => s.category === 'deploy').length;
  if (firing.length === 0 && failedDeployCount === 0) return null;
  return accFoldedIssues(firing.length, failedDeployCount);
}
