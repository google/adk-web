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
 * A stage page with no agent in scope: every Builder section
 * opens on All agents at its bare route, never on a silent first agent. Deployments and Traces show
 * attention-sorted Pick tables (`DeploymentsPick`, `TracesPick`); any other route keeps `AllAgentsTable` as fallback.
 * `PlaygroundPick`, `InspectorPick`, and `MonitoringPick` are re-exported for other mounts.
 */
import React, { useCallback, useMemo } from 'react';
import { ROUTES } from '../../routes.ts';
import { useAppNavigate, useApp } from '../../platform/core/state.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { ExtensionReadError } from '../../platform/extensions/ExtensionReadError.tsx';
import { ErrorState, PageFrame } from '../../platform/shared/PageFrame.tsx';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { useExtensionColumns } from '../../platform/extensions/extensionColumns.ts';
import { AllAgentsTable, useAgentsTableSkeleton } from './tables/AllAgentsTable.tsx';
import { groupRowsByAgent } from '../../platform/fleet/allAgentsModel.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { useScopeLabel } from '../../platform/navigation/scope.ts';
import {
  DeploymentsPick,
  InspectorPick,
  MonitoringPick,
  PlaygroundPick,
  TracesPick,
} from '../navigation/SectionPicks.tsx';
import type { AgentRow, AgentsList } from '../../hub/index.ts';
import { ACC_HV2_FLEET_EMPTY_BODY, ACC_HV2_FLEET_EMPTY_COMMAND, ACC_HV2_FLEET_EMPTY_TITLE, ADK_FLEET_HUB_ERROR, ADK_HOME_LOADING } from '../../copy.ts';

export { DeploymentsPick, InspectorPick, MonitoringPick, PlaygroundPick, TracesPick };

const NO_ROWS: readonly AgentRow[] = [];

const StageAllFallback: React.FC<{ id: string; title: string; route: string }> = ({ id, title, route }) => {
  const hub = useHubAgents();
  const navigate = useAppNavigate();
  const scopeLabel = useScopeLabel();
  const rows = hub.data?.rows ?? NO_ROWS;
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  const extensionColumns = useExtensionColumns();
  const retryHub = useCallback(() => {
    void hub.refetch();
  }, [hub]);
  // The agents table it will draw, as its skeleton: the same title and columns.
  const agentsSkeleton = useAgentsTableSkeleton(`${id}-agents`, 'builder');
  const stageSource = useMemo<AsyncSource<AgentsList, Error>>(
    () => ({
      data: hub.data,
      isPending: !hub.data && !hub.error,
      isFetching: hub.isFetching,
      streaming: hub.extensionsPending,
      error: hub.error,
      partialError: hub.extensionsError,
      unread: hub.unread,
      retry: retryHub,
      isEmpty: (list) => list.rows.length === 0,
    }),
    [hub.data, hub.error, hub.isFetching, hub.extensionsPending, hub.extensionsError, hub.unread, retryHub],
  );
  return (
    <PageFrame id={id} title={title} scopeLabel={scopeLabel || undefined}>
      <div data-acc-stage-all="">
        <AsyncSurface
          id={id}
          source={stageSource}
          resetKey={route}
          loading={{
            id: `${id}-loading`,
            shape: 'table',
            label: ADK_HOME_LOADING,
            nested: true,
            table: agentsSkeleton,
          }}
          error={(err, retry) => (
            <ErrorState
              id={`${id}-error`}
              message={fill(ADK_FLEET_HUB_ERROR, { message: err instanceof Error ? err.message : String(err) })}
              onRetry={retry}
            />
          )}
          unread={(unread, retry) => (
            <ExtensionReadError id={`${id}-unread`} unread={unread} onRetry={retry ?? retryHub} />
          )}
          empty={{
            id: `${id}-empty`,
            scene: 'agents',
            scope: 'page',
            title: ACC_HV2_FLEET_EMPTY_TITLE,
            body: ACC_HV2_FLEET_EMPTY_BODY,
            command: ACC_HV2_FLEET_EMPTY_COMMAND,
          }}
        >
          {() => (
            <AllAgentsTable
              id={`${id}-agents`}
              byAgent={byAgent}
              extensionColumns={extensionColumns}
              onOpen={(agent, repo) => navigate(route, { app: agent, repo: repo ?? '' })}
            />
          )}
        </AsyncSurface>
      </div>
    </PageFrame>
  );
};

const StageAllAgents: React.FC<{ id: string; title: string; route: string }> = ({ id, title, route }) => {
  if (route === ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) return <DeploymentsPick />;
  if (route === ROUTES.DEV_TOOLS_ADK_TRACES) return <TracesPick />;
  return <StageAllFallback id={id} title={title} route={route} />;
};

/** The section's agent page while the URL names an agent; else its All view (`StageAllAgents`). */
export const StageAll: React.FC<{ id: string; title: string; route: string; children: React.ReactNode }> = ({ id, title, route, children }) => {
  return useApp() ? <>{children}</> : <StageAllAgents id={`${id}-all`} title={title} route={route} />;
};
