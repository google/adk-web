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
 * Going to a resolved place (Oct 22, problem 7): reads live `HubClient` agents (`useHubAgents`) and `useAccMode()`,
 * navigates with `useAdkNavigate`, and remembers the place in `askHistory.ts`.
 */
import { useCallback, useMemo } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import type { AgentRow } from '../../hub/index.ts';
import { ROUTES, stripAgent } from '../../routes.ts';
import { isNoAgentRoute, useApp, useAppNavigate, useCloudStatus } from '../../platform/core/state.ts';
import { isExtensionsHostMounted, openAccExtensions } from '../../platform/extensions/drawerStore.ts';
import { canonicalExtensionId } from '../../platform/extensions/marketplace.ts';
import { useExtensionEntries } from '../../platform/extensions/useExtensionEntries.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { recordAccRecent, recordAccVisit, useRecent, useVisitTimes } from '../../platform/navigation/pins.ts';
import { extensionVisitKey, viewVisitKey } from '../../platform/navigation/scope.ts';
import { recentFirst } from '../../platform/navigation/recent.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { useMode } from '../../platform/shared/mode.ts';
import { askAgentsFromRows } from '../../platform/ask/askFilters.ts';
import { rememberAskPlace, recentAskAgents, useAskRecents } from './askHistory.ts';
import { isAskPathAllowedInMode, type AskContext, type AskResult } from './askResolver.ts';

const NO_ROWS: readonly AgentRow[] = [];

/** The resolver's context for this page: live `HubClient` agents, extension entries, current mode + read-only lock, and scope. */
export function useAskContext(scopeOverride?: string | null): AskContext {
  const hub = useHubAgents({ includeUnlisted: false });
  const { mode } = useMode();
  const { canWrite } = useCapabilities();
  const readOnly = !canWrite;
  const extensionEntries = useExtensionEntries();
  const recents = useAskRecents();
  const navRecent = useRecent();
  const visitAt = useVisitTimes();
  const location = useLocation();
  const app = useApp() || undefined;
  const rows = hub.data?.rows ?? NO_ROWS;
  // Only to tell which agents are yours (the "owner is me" chip); it filters nothing.
  const email = useCloudStatus().data?.account ?? undefined;

  return useMemo(() => {
    const fleet = askAgentsFromRows(rows, email);
    const nonSample = fleet.agents.filter((a) => !a.isSample).map((a) => a.name);
    const realAgents = nonSample.length > 0 ? nonSample : fleet.agents.map((a) => a.name);
    const listedNames = new Set(fleet.agents.map((a) => a.name));
    const realSet = new Set(realAgents);
    const visited = [...navRecent, ...recentAskAgents(recents)].filter(
      (a, i, all) => listedNames.has(a) && all.indexOf(a) === i,
    );
    const byActivity = recentFirst(
      fleet.agents.filter((a) => realSet.has(a.name)),
      visitAt,
    ).map((a) => a.name);
    const recentAgents = [...visited, ...byActivity].filter((a, i, all) => all.indexOf(a) === i);
    const stage = app ? stripAgent(location.pathname) : '';
    const currentAgentPath =
      app &&
      stage &&
      !isNoAgentRoute(stage) &&
      stage !== ROUTES.DEV_TOOLS_ADK_HOME &&
      stage !== ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW
        ? stage
        : undefined;
    return {
      fleet,
      mode,
      readOnly,
      realAgents,
      currentAgent: app,
      currentAgentPath,
      scope: scopeOverride === null ? undefined : (scopeOverride ?? app),
      recentAgents,
      extensionEntries,
    };
  }, [rows, email, mode, readOnly, app, location.pathname, recents, navRecent, visitAt, scopeOverride, extensionEntries]);
}

/** The app's base for absolute links: the page's URL up to the hash router's `#`. */
export function useAskHref() {
  return useCallback((path: string) => {
    return `${window.location.origin}${window.location.pathname}#${path}`;
  }, []);
}

export function useAskGo() {
  const adkNavigate = useAppNavigate();
  const navigate = useNavigate();
  const location = useLocation();
  const { mode } = useMode();
  const href = useAskHref();
  const from = location.pathname + location.search;

  const go = useCallback(
    (r: AskResult): { from: string } | null => {
      if (r.copyOnly || !r.route) return null;
      if (r.path && !isAskPathAllowedInMode(r.path, mode)) return null;
      if (r.agent) recordAccRecent(r.agent);
      if (
        r.route === ROUTES.DEV_TOOLS_ADK_HOME &&
        r.query.view &&
        r.query.view !== 'agents' &&
        r.query.view !== 'fleet' &&
        r.query.view !== 'builder' &&
        r.query.view !== 'manager'
      ) {
        // The tab is the URL (`/?view=<id>`): the navigation below opens it, with no active-view store to set.
        recordAccVisit(viewVisitKey(r.query.view));
      } else if (r.route === ROUTES.DEV_TOOLS_ADK_FLEET) {
        recordAccVisit('view:fleet');
      }
      if (!r.agentSwitch) {
        rememberAskPlace({
          title: r.title,
          path: r.path,
          route: r.route,
          query: r.query,
          icon: r.icon,
          cli: r.cli,
          agent: r.agent,
        });
      }
      const drawer = matchPath('/extensions/:extension?', r.route);
      // A command that names an extension opens its details page (the drawer has no details level).
      if (drawer?.params.extension) {
        const canonical = canonicalExtensionId(drawer.params.extension);
        recordAccVisit(extensionVisitKey(canonical));
        adkNavigate(`/extensions/${encodeURIComponent(canonical)}`, { ...r.query, app: '' });
        return { from };
      }
      if (drawer && isExtensionsHostMounted()) {
        openAccExtensions({ agent: r.query.app || null });
        return { from };
      }
      adkNavigate(r.route, r.query);
      return { from };
    },
    [adkNavigate, from, mode],
  );

  /** Back to a page this layer left, exactly as it was (path and query). */
  const undo = useCallback((to: string) => navigate(to), [navigate]);

  return { go, undo, href, here: from };
}
