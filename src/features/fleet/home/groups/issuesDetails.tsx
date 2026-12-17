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
 * Group 3 (`Active issues`) detail views (`issues.firing`, `issues.health`, `issues.security`, `issues.all`)
 * reached via `fleet-detail/<group>/<detail>`.
 */
import React, { useMemo, useState } from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_ISSUES_HEALTH,
  ACC_ISSUES_NO_HEALTH,
  ACC_ISSUES_NO_SECURITY,
  ACC_ISSUES_SECURITY,
  ACC_MGR_ALERTS_COL_DETAIL,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_MGR_COL_TEAM,
  ACC_MONITORING_ALL_COL_ENV,
  ACC_OPEN_IN,
  ACC_SEARCH_METRICS,
  ADK_NAV_MONITORING,
} from '../../../../copy.ts';
import {
  ACC_MM_COL_FINDING,
  ACC_MM_COL_SOURCE,
  ACC_MM_SEC_CLI_LABEL,
  ACC_MM_SEC_FACT_LAST_SEEN,
  ACC_MM_SEC_FACT_TARGET,
  ACC_MM_SEC_LOADING_VULNS,
  ACC_MM_SEC_OPEN_AGENT,
  ACC_MM_SEC_OPEN_ARTIFACT_REGISTRY,
  ACC_MM_SEC_OPEN_CONSOLE,
  ACC_MM_SEC_OPEN_OSV,
  ACC_MM_SEC_PROMPT_LABEL,
  accMmSecCvss,
  accMmSecExpandAria,
  accMmSecFixPrompt,
  accMmSecSeverityLabel,
  accMmSecShowCommand,
  accMmSecVersionRange,
  accMmSecurityNotSetUp,
} from '../../../../copy/managerMetrics.ts';
import type { SignalRecord, SignalVulnerability } from '../../../../hub/types.ts';
import { relativeTime } from '../../../../platform/core/format.ts';
import { envKeyOf, envLabelOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { useTeams } from '../../../../platform/navigation/scopeGroups.ts';
import { CommandRow, PageStatusMark, type PageStatusTone } from '../../../../platform/shared/PageFrame.tsx';
import { useSignalDetail } from '../../../../platform/signals/index.ts';
import { ROUTES } from '../../../../routes.ts';
import { TruncatedText } from '../../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Icon } from '../../../../styles/Icons.tsx';
import { SkeletonLine } from '../../../../ui/feedback/Skeleton.tsx';
import { Fact, FactList } from '../../../../ui/shared/FactList.tsx';
import { ACC_TEXT_ACTION, ACC_TEXT_ACTION_SMALL } from '../../../../ui/shared/hoverInk.ts';
import { agentTeamOf } from '../../manager/managerModel.ts';
import {
  FactAgent,
  FactOwner,
  FactText,
  HomeFactTable,
  type HomeFactColumn,
} from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { HubUnreportedCard } from './HubUnreported.tsx';
import { IssuesQueueTable } from './IssuesGroup.tsx';
import { securitySourceLabelOf, useIssuesModel, type IssueHealthEntry } from './issuesModel.ts';

/** One open security finding: a row of the Security incidents detail. */
interface SecurityFindingRow {
  key: string;
  agent: string;
  env: string;
  sourceLabel: string;
  finding: string;
  team: string;
  owner: string | null;
  project: string | null;
  signal: SignalRecord;
}

const HEALTH_COLUMNS: readonly HomeFactColumn<IssueHealthEntry>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-issues-health-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'env',
    label: ACC_MONITORING_ALL_COL_ENV,
    shrink: true,
    value: (r) => r.env,
    cell: (r) => <FactText text={r.env} />,
  },
  {
    key: 'detail',
    label: ACC_MGR_ALERTS_COL_DETAIL,
    fill: true,
    floor: 220,
    value: (r) => r.detail,
    cell: (r) => <FactText text={r.detail} />,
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

const SECURITY_COLUMNS: readonly HomeFactColumn<SecurityFindingRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-issues-sec-${r.key}`} name={r.agent} />,
  },
  {
    key: 'env',
    label: ACC_MONITORING_ALL_COL_ENV,
    shrink: true,
    value: (r) => r.env,
    cell: (r) => <FactText text={r.env} />,
  },
  {
    key: 'source',
    label: ACC_MM_COL_SOURCE,
    shrink: true,
    value: (r) => r.sourceLabel,
    cell: (r) => <FactText text={r.sourceLabel} />,
  },
  {
    key: 'finding',
    label: ACC_MM_COL_FINDING,
    fill: true,
    floor: 220,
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

export const IssuesFiringDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { queue } = useIssuesModel(data);
  return <IssuesQueueTable id="acc-detail-issues-firing" queue={queue} initialSearch={initialSearch} />;
};

export const IssuesAllDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { queue } = useIssuesModel(data);
  if (queue.length === 0) return <HubUnreportedCard id="acc-detail-issues-all" />;
  return <IssuesQueueTable id="acc-detail-issues-all" queue={queue} initialSearch={initialSearch} />;
};

/** Every environment with an active reliability signal or threshold breach. */
export const IssuesHealthDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { healthEntries, healthMeasured } = useIssuesModel(data);
  if (!healthMeasured) {
    return <HubUnreportedCard id="acc-detail-issues-health" />;
  }
  return (
    <HomeFactTable
      id="acc-detail-issues-health"
      label={ACC_ISSUES_HEALTH}
      columns={HEALTH_COLUMNS}
      rows={healthEntries}
      rowKey={(r) => r.key}
      initialSort={{ key: 'agent', descending: false }}
      open={{
        label: () => ACC_OPEN_IN(ADK_NAV_MONITORING),
        onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_MONITORING, r.agent),
      }}
      empty={ACC_ISSUES_NO_HEALTH}
      search={{
        placeholder: ACC_SEARCH_METRICS,
        text: (r) => `${r.agent} ${r.env} ${r.detail} ${r.team} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};

const SAFE_CONSOLE_HOSTS = new Set(['console.cloud.google.com', 'osv.dev']);

function safeHttpsUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function safeConsoleUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && SAFE_CONSOLE_HOSTS.has(parsed.hostname) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function safeDomId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]+/g, '-');
}

function severityTone(severity: string): PageStatusTone {
  const normalized = severity.toLowerCase();
  if (normalized === 'critical' || normalized === 'high') return 'error';
  if (normalized === 'medium') return 'warning';
  return 'neutral';
}

function consoleLinkLabelOf(source: string): string {
  if (source === 'artifact_analysis') return ACC_MM_SEC_OPEN_ARTIFACT_REGISTRY;
  if (source === 'osv') return ACC_MM_SEC_OPEN_OSV;
  return ACC_MM_SEC_OPEN_CONSOLE;
}

const SecurityVulnerabilityRow: React.FC<{ vuln: SignalVulnerability }> = ({ vuln }) => {
  const advisoryUrl = safeHttpsUrl(vuln.advisory_url);
  const versionRange = accMmSecVersionRange(vuln.installed_version ?? null, vuln.fixed_version ?? null);
  return (
    <li className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <PageStatusMark tone={severityTone(vuln.severity)} label={accMmSecSeverityLabel(vuln.severity)} />
        {advisoryUrl ? (
          <a
            href={advisoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={ACC_TEXT_ACTION_SMALL}
          >
            <span>{vuln.id}</span>
            <Icon size={16} aria-hidden>open_in_new</Icon>
          </a>
        ) : (
          <span className="body-medium text-ui-on-surface">{vuln.id}</span>
        )}
        {typeof vuln.cvss === 'number' && Number.isFinite(vuln.cvss) && (
          <span className="body-small text-ui-on-surface-variant tabular-nums">{accMmSecCvss(vuln.cvss)}</span>
        )}
        <span className="body-medium text-ui-on-surface">{vuln.package}</span>
        {versionRange && (
          <span className="body-small text-ui-on-surface-variant">{versionRange}</span>
        )}
        {vuln.package_type && (
          <span className="body-small text-ui-on-surface-variant">{vuln.package_type}</span>
        )}
      </div>
      {(vuln.location || vuln.summary) && (
        <div className="flex flex-col gap-0.5 body-small text-ui-on-surface-variant">
          {vuln.location && <TruncatedText text={vuln.location} focusable={false} />}
          {vuln.summary && <p className="min-w-0 text-ui-on-surface-variant">{vuln.summary}</p>}
        </div>
      )}
    </li>
  );
};

const SecurityFindingDetail: React.FC<{
  row: SecurityFindingRow;
  onOpenAgent: (agent: string) => void;
}> = ({ row, onOpenAgent }) => {
  const sig = row.signal;
  const detailQuery = useSignalDetail(
    {
      id: sig.id,
      agent: row.agent,
      ...(row.project ? { project: row.project } : {}),
    },
    { enabled: true },
  );
  const vulnerabilities = detailQuery.data?.vulnerabilities ?? [];
  const notes = detailQuery.data?.notes ?? [];
  const target = sig.evidence?.detail ?? null;
  const seenAt = relativeTime(sig.last_seen ?? sig.first_seen);
  const consoleUrl = safeConsoleUrl(sig.links?.console_url);
  const domKey = safeDomId(row.key);
  const showCommand = accMmSecShowCommand(sig.id, row.agent, row.project);
  const fixPrompt = accMmSecFixPrompt({
    agent: row.agent,
    env: row.env,
    sourceLabel: row.sourceLabel,
    finding: row.finding,
    signalId: sig.id,
    project: row.project,
    vulnerabilities,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-ui-on-surface-low pb-3">
        <FactList layout="inline">
          <Fact label={ACC_MM_COL_SOURCE} data={row.sourceLabel}>{row.sourceLabel}</Fact>
          <Fact label={ACC_MONITORING_ALL_COL_ENV} data={row.env}>{row.env}</Fact>
          {target && (
            <Fact label={ACC_MM_SEC_FACT_TARGET} data={target}>
              <TruncatedText text={target} focusable={false} />
            </Fact>
          )}
          {seenAt && <Fact label={ACC_MM_SEC_FACT_LAST_SEEN} data={seenAt}>{seenAt}</Fact>}
        </FactList>
        <div className="flex flex-wrap items-center gap-4">
          <button
            id={`acc-issues-sec-open-${domKey}`}
            type="button"
            className={ACC_TEXT_ACTION}
            onClick={() => onOpenAgent(row.agent)}
          >
            {ACC_MM_SEC_OPEN_AGENT}
          </button>
          {consoleUrl && (
            <a
              id={`acc-issues-sec-console-${domKey}`}
              href={consoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={ACC_TEXT_ACTION}
            >
              <span>{consoleLinkLabelOf(sig.source)}</span>
              <Icon size={18} aria-hidden>open_in_new</Icon>
            </a>
          )}
        </div>
      </div>

      {detailQuery.isPending ? (
        <div role="status" aria-label={ACC_MM_SEC_LOADING_VULNS} className="flex flex-col gap-2">
          <span className="sr-only">{ACC_MM_SEC_LOADING_VULNS}</span>
          <SkeletonLine width="68%" className="body-small" />
          <SkeletonLine width="54%" className="body-small" delay={80} />
          <SkeletonLine width="62%" className="body-small" delay={160} />
        </div>
      ) : vulnerabilities.length > 0 ? (
        <ul className="divide-y divide-ui-on-surface-low">
          {vulnerabilities.map((vuln) => (
            <SecurityVulnerabilityRow
              key={`${vuln.id}:${vuln.package}:${vuln.installed_version ?? ''}:${vuln.location ?? ''}`}
              vuln={vuln}
            />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-1 body-small text-ui-on-surface-variant">
          {sig.reason && <p>{sig.reason}</p>}
          {notes.map((note, idx) => (
            <p key={`${idx}:${note}`}>{note}</p>
          ))}
          {detailQuery.isError && detailQuery.error.message && (
            <p>{detailQuery.error.message}</p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-ui-on-surface-low pt-3">
        <p className="body-small text-ui-on-surface-variant">{ACC_MM_SEC_PROMPT_LABEL}</p>
        <CommandRow
          id={`acc-issues-sec-prompt-${domKey}`}
          command={fixPrompt}
          tone="tonal"
          kind="prompt"
          agent={row.agent}
          source="security-signal"
        />
        <p className="body-small text-ui-on-surface-variant">{ACC_MM_SEC_CLI_LABEL}</p>
        <CommandRow
          id={`acc-issues-sec-cmd-${domKey}`}
          command={showCommand}
          tone="tonal"
          agent={row.agent}
          source="security-signal"
        />
      </div>
    </div>
  );
};

/**
 * Security incidents: one table, one row per open finding. No signal cards, no sub-header and
 * no source banners: a source that is not set up is named in the table's empty line, and set up from Data sources.
 */
export const IssuesSecurityDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const savedTeams = useTeams();
  const { securityEntries, securityMeasured, unreadySecuritySources } = useIssuesModel(data);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const rows = useMemo<SecurityFindingRow[]>(
    () =>
      securityEntries.flatMap((entry) => {
        const agentRows = data.scope.byAgent.get(entry.agent) ?? [];
        return entry.signals.map((sig) => {
          const sigEnvKey = sig.env ? envKeyOf(sig.env) : null;
          const envRows = sigEnvKey
            ? agentRows.filter((r) => r.env && envKeyOf(r.env) === sigEnvKey)
            : [];
          const env = sig.env ? envLabelOf(envKeyOf(sig.env)) : ACC_AGENT_STAT_NONE;
          const sourceLabel = securitySourceLabelOf(sig.source);
          const team = agentTeamOf(envRows.length > 0 ? envRows : agentRows, savedTeams).label;
          const project = envRows.find((r) => r.project)?.project ?? agentRows.find((r) => r.project)?.project ?? null;
          return {
            key: sig.id,
            agent: entry.agent,
            env,
            sourceLabel,
            finding: sig.title,
            team,
            owner: entry.owner,
            project,
            signal: sig,
          };
        });
      }),
    [data.scope.byAgent, savedTeams, securityEntries],
  );

  if (!securityMeasured && unreadySecuritySources.length === 0) {
    return <HubUnreportedCard id="acc-detail-issues-security" />;
  }

  return (
    <HomeFactTable
      id="acc-detail-issues-security"
      label={ACC_ISSUES_SECURITY}
      columns={SECURITY_COLUMNS}
      rows={rows}
      rowKey={(r) => r.key}
      initialSort={{ key: 'agent', descending: false }}
      expand={{
        isOpen: (r) => expandedId === r.key,
        onToggle: (r) => setExpandedId((cur) => (cur === r.key ? null : r.key)),
        label: (r) => accMmSecExpandAria(r.agent, r.finding),
        render: (r) => <SecurityFindingDetail row={r} onOpenAgent={data.openAgent} />,
      }}
      empty={
        rows.length === 0 && unreadySecuritySources.length > 0
          ? accMmSecurityNotSetUp(unreadySecuritySources.map((entry) => entry.label))
          : ACC_ISSUES_NO_SECURITY
      }
      search={{
        placeholder: ACC_SEARCH_METRICS,
        text: (r) => `${r.agent} ${r.env} ${r.sourceLabel} ${r.finding} ${r.team} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};
