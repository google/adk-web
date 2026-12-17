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

import { useCallback, useMemo } from 'react';
import { ROUTES } from '../../routes.ts';
import { useActivityFeed } from '../../hub/activityStore.ts';
import type { AgentRow, SignalRecord } from '../../hub/types.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { agentGroupsOf, groupRowsByAgent, type AgentGroup } from '../../platform/fleet/allAgentsModel.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { recordAccRecent, recordAccVisit, useRecent, useVisitTimes } from '../../platform/navigation/pins.ts';
import { extensionVisitKey, viewVisitKey } from '../../platform/navigation/scope.ts';
import { useSignals } from '../../platform/signals/index.ts';
import { useViews } from '../../platform/views/index.ts';
import { useExtensionCatalog } from '../extensions/index.ts';
import { cliIntentOf } from './cliIntent.ts';
import {
  buildUnifiedSearchState,
  rankZeroQueryAgents,
  type UnifiedSearchItem,
  type UnifiedSearchState,
} from './unifiedSearch.ts';
import { useAskContext, useAskGo } from './useAskGo.ts';
import type { AskContext } from './askResolver.ts';

const NO_ROWS: readonly AgentRow[] = [];
const NO_SIGNALS: readonly SignalRecord[] = [];

export interface UseUnifiedSearchOptions {
  readonly scopeOverride?: string | null;
  readonly query: string;
}

export interface UnifiedSearchHookResult extends UnifiedSearchState {
  readonly askCtx: AskContext;
  readonly quickJumpAgents: readonly AgentGroup[];
  readonly activateItem: (
    item: UnifiedSearchItem,
    callbacks?: { onClose?: () => void; onResetQuery?: () => void },
  ) => void;
  readonly openAgentGroup: (
    group: AgentGroup,
    callbacks?: { onClose?: () => void; onResetQuery?: () => void },
  ) => void;
}

/**
 * Single consolidated search hook backing both HomeAgentSearch and CommandBar.
 * Reads only warm/cached queries (never triggers per-agent deployments, traces, or extension-status waterfalls).
 */
export function useUnifiedSearch({
  scopeOverride,
  query,
}: UseUnifiedSearchOptions): UnifiedSearchHookResult {
  const navigate = useAppNavigate();
  const askCtx = useAskContext(scopeOverride);
  const { go } = useAskGo();
  const hub = useHubAgents({ includeUnlisted: false });
  const signalsQuery = useSignals({ view: 'attention' });
  const activity = useActivityFeed();
  const catalog = useExtensionCatalog();
  const views = useViews();
  const visitTimes = useVisitTimes();
  const recentOrder = useRecent();

  const rows = hub.data?.rows ?? NO_ROWS;
  const groups = useMemo(() => agentGroupsOf(groupRowsByAgent(rows)), [rows]);

  const signalRows = signalsQuery.data?.signals ?? NO_SIGNALS;
  const signalsByAgent = useMemo(() => {
    const map = new Map<string, SignalRecord[]>();
    for (const signal of signalRows) {
      if (!signal.agent) continue;
      const list = map.get(signal.agent);
      if (list) list.push(signal);
      else map.set(signal.agent, [signal]);
    }
    return map;
  }, [signalRows]);

  const cliIntent = useMemo(() => cliIntentOf(activity.rows), [activity.rows]);

  const ownedAgents = useMemo(() => {
    const set = new Set<string>();
    for (const agent of askCtx.fleet.agents) {
      if (agent.ownedByMe) set.add(agent.name);
    }
    return set;
  }, [askCtx.fleet.agents]);

  const customViews = useMemo(() => views.filter((v) => v.category === 'custom'), [views]);
  const pinnedExtensionIds = useMemo(
    () => new Set(catalog.pinned.map((e) => e.id)),
    [catalog.pinned],
  );

  const state = useMemo(
    () =>
      buildUnifiedSearchState({
        query,
        askCtx,
        groups,
        signalsByAgent,
        cliIntent,
        visitTimes,
        recentOrder,
        ownedAgents,
        customViews,
        installedExtensions: catalog.installed,
        pinnedExtensionIds,
        notices: catalog.notices,
      }),
    [
      query,
      askCtx,
      groups,
      signalsByAgent,
      cliIntent,
      visitTimes,
      recentOrder,
      ownedAgents,
      customViews,
      catalog.installed,
      pinnedExtensionIds,
      catalog.notices,
    ],
  );

  const quickJumpAgents = useMemo(
    () =>
      rankZeroQueryAgents({
        groups,
        visitTimes,
        recentOrder,
        cliIntent,
        ownedAgents,
        limit: 3,
      }),
    [groups, visitTimes, recentOrder, cliIntent, ownedAgents],
  );

  const openAgentGroup = useCallback(
    (group: AgentGroup, callbacks?: { onClose?: () => void; onResetQuery?: () => void }) => {
      callbacks?.onClose?.();
      callbacks?.onResetQuery?.();
      recordAccRecent(group.agent);
      navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: group.agent, repo: group.repo ?? '' });
    },
    [navigate],
  );

  const activateItem = useCallback(
    (item: UnifiedSearchItem, callbacks?: { onClose?: () => void; onResetQuery?: () => void }) => {
      if (item.askResult?.copyOnly) {
        go(item.askResult);
        return;
      }
      callbacks?.onClose?.();
      callbacks?.onResetQuery?.();

      if (item.viewId) {
        // The tab is the URL (`/?view=<id>`): the navigation opens it, with no active-view store to set.
        recordAccVisit(viewVisitKey(item.viewId));
        navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '', scope: '', view: item.viewId });
        return;
      }

      if (item.kind === 'extension' && item.extensionId) {
        recordAccVisit(extensionVisitKey(item.extensionId));
        navigate(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(item.extensionId)}`, {
          app: '',
        });
        return;
      }

      if (item.askResult) {
        if (item.kind === 'agent' && item.agent && item.repo) {
          recordAccRecent(item.agent);
          navigate(item.askResult.route, { ...item.askResult.query, repo: item.repo });
          return;
        }
        go(item.askResult);
        return;
      }

      if (item.kind === 'agent' && item.agent) {
        recordAccRecent(item.agent);
        navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: item.agent, repo: item.repo ?? '' });
      }
    },
    [go, navigate],
  );

  return {
    ...state,
    askCtx,
    quickJumpAgents,
    activateItem,
    openAgentGroup,
  };
}
