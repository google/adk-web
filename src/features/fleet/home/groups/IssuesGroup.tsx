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
 * Group 3 (`Active issues`) body & shared detail queue table:
 * renders 3 chart-footer cards (`Alerts firing`, `Errors & latency`, `Vulnerable agents`) backed by
 * `signals/v1` and `fleet-metrics/v1`, inline `Not set up` action on `Vulnerable agents` + a single
 * quiet `/sources` line when a security source (`scc`, `artifact_analysis`) needs setup, and `IssuesSeverityChart`.
 */
import React, { useMemo, useState } from 'react';
import {
  ACC_GROUP_ISSUES,
  ACC_HV2_ATTENTION_COL_DETAILS,
  ACC_HV2_ATTENTION_COL_TASK,
  ACC_HV2_MESSAGE_OWNER,
  ACC_ISSUES_CHART_TITLE,
  ACC_ISSUES_SEARCH,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_MGR_COL_TEAM,
  ACC_NO_FIRING,
  ACC_OPEN_IN,
  ADK_NAV_DEPLOYMENTS,
  accMgrCopyCommandAria,
  accMgrLogsCmd,
  accMgrMessageOwnerAria,
  accQueueAllIssues,
} from '../../../../copy.ts';
import { useCapabilities } from '../../../../platform/shared/capabilitiesStore.ts';
import { SourceSetupDialog, SourcesSetupAction } from '../../../sources/index.ts';
import { ownerEmailOf, ownerMailtoHref } from '../../manager/managerModel.ts';
import {
  FactAgent,
  FactMuted,
  FactOwner,
  FactState,
  FactText,
  HomeFactTable,
  type HomeFactAction,
  type HomeFactColumn,
} from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { useSectionDomId } from '../../../../platform/views/sectionScope.ts';
import { IssuesSeverityChart } from './IssuesSeverityChart.tsx';
import { ManagerDomainCardsSection } from './ManagerDomainCardsSection.tsx';
import {
  ISSUES_DEFAULT_KEYS,
  ISSUES_KPI_STORE_KEY,
  useIssuesModel,
  type IssueQueueItem,
} from './issuesModel.ts';

const COLUMNS: readonly HomeFactColumn<IssueQueueItem>[] = [
  {
    key: 'task',
    label: ACC_HV2_ATTENTION_COL_TASK,
    shrink: true,
    value: (r) => r.task,
    facet: {
      param: 'task',
      values: (r) => [r.task],
    },
    cell: (r) => <FactState word={r.task} tone={r.severity} />,
  },
  {
    key: 'details',
    label: ACC_HV2_ATTENTION_COL_DETAILS,
    fill: true,
    floor: 200,
    value: (r) => r.detail,
    cell: (r) => <FactText text={r.detail} />,
  },
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    shrink: true,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-issues-agent-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    shrink: true,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
  {
    key: 'team',
    label: ACC_MGR_COL_TEAM,
    shrink: true,
    value: (r) => r.team,
    facet: {
      param: 'team',
      values: (r) => (r.team ? [r.team] : []),
    },
    cell: (r) => <FactMuted text={r.team} />,
  },
];

export const IssuesQueueTable: React.FC<{
  id: string;
  queue: readonly IssueQueueItem[];
  initialSearch?: string;
  withDetailLink?: boolean;
}> = ({ id, queue, initialSearch, withDetailLink = false }) => {
  const { openAgent } = useManagerHomeData();

  const actions = (row: IssueQueueItem): HomeFactAction[] => {
    const cmd = accMgrLogsCmd(row.agent);
    const email = ownerEmailOf(row.owner);
    const out: HomeFactAction[] = [
      {
        id: `${id}-copy-${row.agent}`,
        icon: 'content_copy',
        label: accMgrCopyCommandAria(row.agent, cmd),
        onClick: () => void navigator.clipboard?.writeText(cmd),
      },
    ];
    if (email) {
      out.push({
        id: `${id}-mail-${row.agent}`,
        icon: 'mail',
        label: accMgrMessageOwnerAria(email, row.agent) || ACC_HV2_MESSAGE_OWNER,
        onClick: () => window.location.assign(ownerMailtoHref(email, row.task, row.agent, row.detail)),
      });
    }
    return out;
  };

  return (
    <HomeFactTable
      id={id}
      label={ACC_GROUP_ISSUES}
      columns={COLUMNS}
      rows={queue}
      rowKey={(r) => r.key}
      initialSort={{ key: 'task', descending: false }}
      open={{
        label: () => ACC_OPEN_IN(ADK_NAV_DEPLOYMENTS),
        onOpen: (r) => openAgent(r.agent),
      }}
      actions={actions}
      empty={ACC_NO_FIRING}
      search={{
        placeholder: ACC_ISSUES_SEARCH,
        text: (r) => `${r.agent} ${r.detail} ${r.owner ?? ''} ${r.team}`,
        initial: initialSearch,
      }}
      detail={
        withDetailLink
          ? { view: 'issues.firing', label: accQueueAllIssues }
          : undefined
      }
    />
  );
};

export const IssuesGroupBody: React.FC = () => {
  const data = useManagerHomeData();
  // The Data sources action's id follows the section's scope (code review #4): Manager's own on the Manager tab.
  const sourcesId = useSectionDomId('acc-g3-security-sources');
  const { canWrite } = useCapabilities();
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const {
    items,
    dailyBuckets,
    alertThreshold,
    criticalNow,
    warningNow,
    securityNow,
    unreadySecuritySources,
  } = useIssuesModel(data, {
    readOnly: !canWrite,
    onOpenSourceSetup: (entry) => setActiveSourceId(entry.id),
  });
  const project = data.sourcesStatus?.project ?? (data.scope.team?.projects.length === 1 ? data.scope.team.projects[0] : null);
  const activeSource = useMemo(
    () => (activeSourceId ? (unreadySecuritySources.find((entry) => entry.id === activeSourceId) ?? null) : null),
    [activeSourceId, unreadySecuritySources],
  );

  const chart = (
    <IssuesSeverityChart
      buckets={dailyBuckets}
      alertThreshold={alertThreshold}
      criticalNow={criticalNow}
      warningNow={warningNow}
      securityNow={securityNow}
    />
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ManagerDomainCardsSection
        id="acc-manager-home-issues"
        headerLead={<SourcesSetupAction id={sourcesId} count={unreadySecuritySources.length} />}
        sectionTitle={ACC_GROUP_ISSUES}
        storeKey={ISSUES_KPI_STORE_KEY}
        items={items}
        defaults={ISSUES_DEFAULT_KEYS}
        tail={chart}
        tailLabel={ACC_ISSUES_CHART_TITLE}
      />
      {activeSource && (
        <SourceSetupDialog
          open
          onClose={() => setActiveSourceId(null)}
          entry={activeSource}
          project={project}
          onCheckAgain={data.refreshSources}
        />
      )}
    </div>
  );
};

export { issuesGroupSummary } from './issuesModel.ts';
