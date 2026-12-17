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
 * A fleet's own page: ACC's Fleet page filtered to one extension group (`fleetGroupModel.ts` has the URL). The header
 * names the fleet with its extension's label as the tag, and its actions that name no entry (the others are in the
 * header of the extension's Builder or Manager entry): the one the extension marks primary is the header's button, the
 * rest are in More. Under it, a tab strip: Agents (the Fleet list of this fleet's agents, the default) and Eval runs
 * when the fleet has some (the eval runs page for the fleet). The fleet's own pages are its extension's entries.
 *
 * Reads stay bounded: the agents list is the fleet's shared read, the actions and eval runs lists are one read each,
 * and a tab's own reads (the agents' eval facts) run only while it is open.
 */
import React, { useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ExtensionReadError } from '../../../platform/extensions/ExtensionReadError.tsx';
import { ErrorState, PageFrame, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { SubTabs, subTabPanelProps } from '../../../platform/shared/SubTabs.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { EvalRunsReading, EvalRunsView } from '../../evals/runs/EvalRunsView.tsx';
import { useAgentEvalRuns } from '../../../platform/evals/evalsSource.ts';
import { useFleetEvals } from '../../../platform/fleet/useFleetEvals.tsx';
import { FleetMatrix, FleetMatrixFilterControls, useFleetMatrixFilters, type FleetMatrixFilters } from '../FleetMatrix.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { useFleet } from '../../../platform/fleet/fleetModel.ts';
import { AgentActionOutcome, NAV_STALE_MS, useAgentActionRunner, withActions } from '../../../platform/fleet/AgentActions.tsx';
import { agentActionsHeader } from '../../../platform/fleet/agentActionsHeader.tsx';
import { extensionLabelOf, fleetNameOf } from '../../../platform/core/extensionRowsModel.ts';
import { FLEET_GROUP_EVAL_RUNS, findFleetGroup, fleetGroupFromPath, fleetGroupPath, fleetGroupRows, fleetGroupTabs, type FleetGroupKey, type FleetGroupTab } from '../../../platform/fleet/fleetGroupModel.ts';
import {
  ACC_EMPTY_BACK_HOME,
  ACC_FLEET_GROUP_NOT_FOUND_TITLE,
  ACC_FLEET_GROUP_TAB_AGENTS,
  ADK_FLEET_ACTIONS_RETRY,
  ADK_FLEET_ACTIONS_UNAVAILABLE,
  ADK_FLEET_HUB_ERROR,
  ADK_FLEET_VIEW_LOADING,
  ADK_NAV_EVAL_RUNS,
  accFleetGroupNotFoundBody,
  accFleetGroupTabsAria,
} from '../../../copy.ts';

const ID = 'adk-fleet-group';

export const FleetGroupPage: React.FC<{ group: FleetGroupKey }> = ({ group }) => {
  const hub = useHubAgents();
  const navigate = useAppNavigate();
  const row = useMemo(() => findFleetGroup(hub.data?.rows ?? [], group)?.fleetRow ?? null, [hub.data, group]);
  const name = fleetNameOf(group.fleet);
  const retryHub = useCallback(() => {
    void hub.refetch();
  }, [hub]);

  const groupSource = useMemo<AsyncSource<AgentRow | null, Error>>(
    () => ({
      data: hub.data ? row : undefined,
      isPending: !hub.data && !hub.error,
      isFetching: hub.isFetching,
      streaming: hub.extensionsPending && !row,
      error: hub.error,
      partialError: hub.extensionsError,
      unread: hub.unread,
      retry: retryHub,
      isEmpty: (r) => r === null,
    }),
    [hub.data, row, hub.error, hub.isFetching, hub.extensionsPending, hub.extensionsError, hub.unread, retryHub],
  );

  const wrapPage = (node: React.ReactNode) => (
    <PageFrame id={ID} title={name}>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={ID}
      source={groupSource}
      resetKey={`${group.target}:${group.fleet}`}
      loading={{
        id: `${ID}-loading`,
        label: ADK_FLEET_VIEW_LOADING,
        wrap: wrapPage,
      }}
      error={(err, retry) =>
        wrapPage(
          <ErrorState
            id={`${ID}-error`}
            message={fill(ADK_FLEET_HUB_ERROR, { message: err instanceof Error ? err.message : String(err) })}
            onRetry={retry}
          />,
        )
      }
      unread={(unread, retry) =>
        wrapPage(<ExtensionReadError id={`${ID}-unread`} unread={unread} onRetry={retry ?? retryHub} />)
      }
      empty={{
        id: `${ID}-not-found`,
        scene: 'search',
        scope: 'page',
        title: ACC_FLEET_GROUP_NOT_FOUND_TITLE,
        body: accFleetGroupNotFoundBody(name),
        action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' }) },
      }}
      emptyWrap={(node) =>
        wrapPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            {node}
          </motion.div>,
        )
      }
    >
      {(readyRow) => (readyRow ? <FleetGroupView group={group} row={readyRow} /> : null)}
    </AsyncSurface>
  );
};

/** The page once the hub listed the fleet's own row. */
const FleetGroupView: React.FC<{ group: FleetGroupKey; row: AgentRow }> = ({ group, row }) => {
  const { pathname } = useLocation();
  const label = extensionLabelOf(row);
  // The nav's entries share the fleet's list; an action an entry shows stays in that entry's header.
  const navigate = useAppNavigate();
  const runner = useAgentActionRunner(row, `${ID}-actions`, { staleTime: NAV_STALE_MS });
  const header = agentActionsHeader(withActions(runner, (a) => !a.entry), ID);
  const evalRuns = useAgentEvalRuns(row.agent);
  // The matrix filters sit in the page header; the Agents tab's matrix and Extension rows read them.
  const matrixFilters = useFleetMatrixFilters();
  const tabs = useMemo(
    () =>
      fleetGroupTabs({
        agents: ACC_FLEET_GROUP_TAB_AGENTS,
        ...((evalRuns.data?.count ?? 0) > 0 ? { evalRuns: ADK_NAV_EVAL_RUNS } : {}),
      }).map((t) => ({ ...t, key: t.page ?? 'agents' })),
    [evalRuns.data?.count],
  );
  const asked = fleetGroupFromPath(pathname)?.page;
  // A page the URL names waits for the list that has it; one no list has (any more) opens Agents.
  const waiting = asked === FLEET_GROUP_EVAL_RUNS && evalRuns.isPending;
  const current = tabs.find((t) => t.page && t.page === asked) ?? tabs[0];
  // A tab keeps only the fleet in the URL: the eval runs page's own keys (`tab`, `run`, ...) stay behind.
  const open = (tab: FleetGroupTab) => navigate(fleetGroupPath(group, tab.page));

  const tabSource = useMemo<AsyncSource<FleetGroupTab, Error>>(
    () => ({
      data: waiting ? undefined : current,
      isPending: waiting,
      isFetching: asked === FLEET_GROUP_EVAL_RUNS && evalRuns.isFetching,
      error: null,
      isEmpty: () => false,
    }),
    [waiting, current, asked, evalRuns.isFetching],
  );

  return (
    <PageFrame
      id={ID}
      title={row.agent}
      tag={label}
      more={header.more}
      primary={header.primary}
      controls={current.page ? undefined : <FleetMatrixFilterControls filters={matrixFilters} />}
    >
      {runner.status === 'error' && (
        <p id={`${ID}-actions-error`} role="alert" title={runner.error} className="body-small text-ui-on-surface-variant">
          {ADK_FLEET_ACTIONS_UNAVAILABLE}{' '}
          <button id={`${ID}-actions-retry`} type="button" onClick={runner.retry} className={cn(ACC_TEXT_ACTION, '!h-6 mx-0 body-small')}>
            {ADK_FLEET_ACTIONS_RETRY}
          </button>
        </p>
      )}
      {runner.outcome && <AgentActionOutcome id={`${ID}-actions-outcome`} outcome={runner.outcome} />}
      <SubTabs id={ID} label={accFleetGroupTabsAria(row.agent)} tabs={tabs} current={current} onOpen={open} />
      <div {...subTabPanelProps(ID, tabs, current)} className="flex min-w-0 flex-col gap-6">
        <AsyncSurface
          id={`${ID}-tab-content`}
          source={tabSource}
          resetKey={`${row.agent}:${asked ?? 'agents'}`}
          loading={{
            id: `${ID}-loading-runs`,
            label: ADK_FLEET_VIEW_LOADING,
            // Only the Eval runs tab waits (on its list): the page it opens, reading, in its skeleton.
            wrap: () => <EvalRunsReading id={`${ID}-loading-runs`} app={row.agent} />,
          }}
          empty={{
            id: `${ID}-tab-empty`,
            scene: 'search',
            scope: 'section',
            title: ACC_FLEET_GROUP_NOT_FOUND_TITLE,
            body: accFleetGroupNotFoundBody(row.agent),
            action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' }) },
          }}
        >
          {(readyTab) =>
            readyTab.page === FLEET_GROUP_EVAL_RUNS ? (
              <EvalRunsView app={row.agent} />
            ) : (
              <AgentsTab group={group} filters={matrixFilters} />
            )
          }
        </AsyncSurface>
      </div>
      {runner.dialog}
    </PageFrame>
  );
};

/** Agents: the Fleet list of this fleet's agents, with their eval facts (read only while the tab is open). */
const AgentsTab: React.FC<{ group: FleetGroupKey; filters: FleetMatrixFilters }> = ({ group, filters }) => {
  const navigate = useAppNavigate();
  const hub = useHubAgents();
  const { agents } = useFleet({ includeMetrics: false });
  const apps = useMemo(() => {
    const mine = new Set(fleetGroupRows(hub.data?.rows ?? [], group).map((r) => r.agent));
    return agents.filter((a) => a.extension && mine.has(a.app)).map((a) => a.app);
  }, [hub.data, group, agents]);
  const { evals, probes } = useFleetEvals(apps);
  return (
    <>
      {probes}
      <FleetMatrix agents={agents} evals={evals} group={group} filters={filters} onNavigateTarget={(target) => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: target.app })} />
    </>
  );
};
