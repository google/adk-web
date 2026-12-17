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
 * One deployment's page body: the view tabs, Overview (the
 * default) and Logs, written to the URL's `view` as they switch, then the tab panel.
 */
import React from 'react';
import { SubTabs, subTabPanelProps, type SubTab } from '../../platform/shared/SubTabs.tsx';
import type { DeployHistoryEntry } from '../../platform/core/adkTypes.ts';
import type { DeploymentCardRow } from './deploymentCardsModel.ts';
import { DeploymentOverview } from './DeploymentOverview.tsx';
import { DeploymentLogs, type DeploymentLogsLink } from './logs/DeploymentLogs.tsx';
import type { DeploymentTab } from './logs/deploymentLogsModel.ts';
import { ACC_DEP_TAB_LOGS, ACC_DEP_TAB_OVERVIEW, ACC_DEP_TABS_LABEL } from '../../copy.ts';

const CANVAS_ID = 'adk-deployment-canvas';

interface DeploymentCanvasTab extends SubTab {
  key: DeploymentTab;
}

const TABS: readonly DeploymentCanvasTab[] = [
  { key: 'overview', title: ACC_DEP_TAB_OVERVIEW },
  { key: 'logs', title: ACC_DEP_TAB_LOGS },
];

export const DeploymentCanvas: React.FC<{
  app: string;
  row: DeploymentCardRow;
  resource?: string;
  showProject?: boolean;
  history: readonly DeployHistoryEntry[];
  tab: DeploymentTab;
  onTab: (tab: DeploymentTab) => void;
  onOpenLogs?: (revisionName?: string | null) => void;
  onDismissOptimistic?: () => void;
  logsLink: DeploymentLogsLink | null;
}> = ({ app, row, resource, showProject, history, tab, onTab, onOpenLogs, onDismissOptimistic, logsLink }) => {
  const { deployment } = row;
  const id = `adk-deployment-${deployment.id}`;
  const current = TABS.find((t) => t.key === tab) ?? TABS[0];
  return (
    <div id={CANVAS_ID} data-deployment-canvas={deployment.id} className="flex min-w-0 flex-col gap-6">
      <SubTabs id={`${id}-tabs`} label={ACC_DEP_TABS_LABEL} tabs={TABS} current={current} onOpen={(next) => onTab(next.key)} />
      <div {...subTabPanelProps(`${id}-tabs`, TABS, current)} data-deployment-tab={tab} className="min-w-0">
        {tab === 'overview' && (
          <DeploymentOverview
            app={app}
            row={row}
            resource={resource}
            showProject={showProject}
            history={history}
            onOpenLogs={onOpenLogs}
            onDismissOptimistic={onDismissOptimistic}
          />
        )}
        {tab === 'logs' && <DeploymentLogs key={JSON.stringify(logsLink)} app={app} deployment={deployment} resource={resource} link={logsLink} />}
      </div>
    </div>
  );
};
