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
 * The bodies of a view's operational sections and the data scopes a view's sections read, each self-contained so it
 * mounts in any view (`sectionRegistry.tsx`):
 *
 * - `ViewAgentsBody`: the agents table on `AllAgentsTable`, 10 rows first (`initialPageSize`), mounted lazily once its
 *   section nears the viewport (a skeleton until then), with the eval read's inline error.
 * - `ManagerScopeBoundary`: the Manager Home data (`useBuildManagerHomeData`) any Manager section body reads.
 *
 * A body never draws its own title line: its `HomeGroup` does, and the body's actions go there through
 * `HeaderControlSlot`.
 */
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ROUTES } from '../../routes.ts';
import type { AgentRow } from '../../hub/index.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { groupRowsByAgent } from '../../platform/fleet/allAgentsModel.ts';
import { isListedAgentRow } from '../../platform/fleet/fleetFacts.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { useHubClient } from '../../platform/query/PlatformQueryProvider.tsx';
import { useExtensionColumns } from '../../platform/extensions/extensionColumns.ts';
import { useAgentMetricColumns } from '../../platform/metrics/agentMetricColumns.ts';
import { ErrorState } from '../../platform/shared/ErrorState.tsx';
import { fill } from '../../platform/shared/evalFormat.ts';
import { TableSkeleton } from '../../sdk/patterns/table/Table.tsx';
import { envKeyOf } from '../../ui/shared/environment.ts';
import {
  AllAgentsTable,
  ManagerHomeProvider,
  useAgentEvalRead,
  useAgentsTableSkeleton,
  useBuildManagerHomeData,
} from '../fleet/index.ts';
import type { ViewScope } from '../../platform/views/index.ts';
import { ACC_PICK_AGENTS } from '../../copy.ts';
import { ACC_EVAL_SUMMARY_LOAD_FAILED, accEvalSummaryPartialFailed } from '../../copy/eval.ts';

const NO_ROWS: AgentRow[] = [];

/** The rows a view's scope keeps: its agents (all when none are named) in its environment. */
export function filterRowsByScope(rows: AgentRow[], scope: ViewScope): AgentRow[] {
  if (scope.agents.length === 0 && scope.env === 'all') return rows;
  const selected = scope.agents.length > 0 ? new Set(scope.agents) : null;
  return rows.filter((row) => {
    if (selected && !selected.has(row.agent)) return false;
    if (scope.env !== 'all' && (row.env ? envKeyOf(row.env) : '') !== scope.env) return false;
    return true;
  });
}

/**
 * The agents a view's Agents section lists, by agent, for its table and its title's count: every
 * agent, the unregistered ones once their slower read is in.
 */
export function useViewAgentGroups(scope: ViewScope) {
  const hub = useHubAgents();
  const rows = hub.data?.rows ?? NO_ROWS;
  const scoped = useMemo(() => filterRowsByScope(rows, scope), [rows, scope]);
  const byAgent = useMemo(() => groupRowsByAgent(scoped), [scoped]);
  return { hub, rows: scoped, byAgent };
}

const PendingAgentsSkeleton: React.FC<{ id: string }> = ({ id }) => {
  const skeleton = useAgentsTableSkeleton(id, 'builder', ACC_PICK_AGENTS);
  return <TableSkeleton id={`${id}-skeleton`} label={ACC_PICK_AGENTS} columns={skeleton.columns} rows={5} />;
};

const EngagedAgentsTable: React.FC<{ id: string; scope: ViewScope }> = ({ id, scope }) => {
  const navigate = useAppNavigate();
  const { hub, rows, byAgent } = useViewAgentGroups(scope);
  const listedApps = useMemo(
    () => [...byAgent].filter(([, rs]) => rs.some(isListedAgentRow)).map(([agent]) => agent),
    [byAgent],
  );
  const { evals, pending, error, failedAgents, retry } = useAgentEvalRead(listedApps, Boolean(hub.data));
  const metricColumns = useAgentMetricColumns(rows);
  const extensionColumns = useExtensionColumns();
  const onOpen = useCallback(
    (agent: string, repo?: string) => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: agent, repo: repo ?? '' }),
    [navigate],
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {error && (
        <ErrorState
          id={`${id}-evals-error`}
          scope="inline"
          nested
          message={
            failedAgents.length > 0
              ? accEvalSummaryPartialFailed(failedAgents, error.message)
              : fill(ACC_EVAL_SUMMARY_LOAD_FAILED, { message: error.message })
          }
          onRetry={retry}
        />
      )}
      <AllAgentsTable
        id={id}
        byAgent={byAgent}
        evals={evals}
        evalsPending={pending}
        metricColumns={metricColumns}
        extensionColumns={extensionColumns}
        onOpen={onOpen}
        title={ACC_PICK_AGENTS}
        titleHidden
        allowSearch={false}
        initialPageSize={10}
      />
    </div>
  );
};

/**
 * The Agents tables drawn now, by DOM id. A section that mounts while its own earlier copy is still drawn (the canvas
 * swaps its Home and Manager states: the new tree renders before the old one's cleanup) draws its table at once.
 */
const drawnAgentsTables = new Map<string, number>();

/**
 * The Agents tables drawn at least once for a hub client (the app's, for the page's life), by DOM id. A section that
 * comes back (the Undo of its delete, an unfold, a return to its view) draws its table at once: its room opens at the
 * table's height in the commit that starts the movement, so the table never grows from the skeleton's height in the
 * middle of the glide.
 */
const everDrawnAgentsTables = new WeakMap<object, Set<string>>();

/**
 * The Agents section's body. Its table mounts once the agents list has loaded and the section comes within 160px of the
 * viewport (a skeleton until then), so the sections above it and the search stay quick on a large fleet. A table that is
 * drawn draws at once in the copy that replaces it (`drawnAgentsTables`: the canvas swaps its Home and Manager states
 * when a view gains or loses its first Manager section), and in a later copy of the same section
 * (`everDrawnAgentsTables`), so the shorter skeleton never moves what stands under it.
 */
export const ViewAgentsBody: React.FC<{ id: string; scope: ViewScope }> = ({ id, scope }) => {
  const hubClient = useHubClient();
  const [engaged, setEngaged] = useState(
    () => (drawnAgentsTables.get(id) ?? 0) > 0 || (everDrawnAgentsTables.get(hubClient)?.has(id) ?? false),
  );
  useEffect(() => {
    if (!engaged) return undefined;
    const ever = everDrawnAgentsTables.get(hubClient) ?? new Set<string>();
    ever.add(id);
    everDrawnAgentsTables.set(hubClient, ever);
    drawnAgentsTables.set(id, (drawnAgentsTables.get(id) ?? 0) + 1);
    return () => {
      const left = (drawnAgentsTables.get(id) ?? 1) - 1;
      if (left > 0) drawnAgentsTables.set(id, left);
      else drawnAgentsTables.delete(id);
    };
  }, [engaged, id, hubClient]);
  const hostRef = useRef<HTMLDivElement>(null);
  // The table waits for the agents list: never an empty table before the read has settled (`REACT-RULES.md` 3).
  const listed = Boolean(useHubAgents().data);
  useEffect(() => {
    if (engaged || !listed) return undefined;
    if (typeof IntersectionObserver === 'function') {
      const el = hostRef.current;
      if (!el) return undefined;
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            obs.disconnect();
            startTransition(() => setEngaged(true));
          }
        },
        { rootMargin: '160px 0px' },
      );
      obs.observe(el);
      return () => obs.disconnect();
    }
    const timer = globalThis.setTimeout(() => startTransition(() => setEngaged(true)), 0);
    return () => globalThis.clearTimeout(timer);
  }, [engaged, listed]);
  return (
    <div ref={hostRef} data-home-agents-lazy={engaged ? 'ready' : 'pending'}>
      {engaged ? <EngagedAgentsTable id={id} scope={scope} /> : <PendingAgentsSkeleton id={id} />}
    </div>
  );
};

/** The Manager Home data a view's Manager sections read, in the environment `env` names (`?env=`, all when unset). */
export function useManagerScopeData(env?: string) {
  const navigate = useAppNavigate();
  const openAgent = useCallback(
    (agent: string, repo?: string) => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: agent, repo: repo ?? '' }),
    [navigate],
  );
  const openAgentIn = useCallback((route: string, agent: string) => navigate(route, { app: agent }), [navigate]);
  return useBuildManagerHomeData({ openAgent, openAgentIn, env });
}

/**
 * The Manager Home data for the Manager sections of a view (Fleet map, Key metrics, Inventory & quality, Cost & usage,
 * Active issues, Governance).
 */
export const ManagerScopeBoundary: React.FC<{ env?: string; children: React.ReactNode }> = ({ env, children }) => {
  const data = useManagerScopeData(env);
  return <ManagerHomeProvider value={data}>{children}</ManagerHomeProvider>;
};
