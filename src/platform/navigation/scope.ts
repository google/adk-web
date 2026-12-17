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
 * The top bar's scope. The left nav is the stage, the top bar the scope, and both stick:
 *
 *   - Builder scopes to one agent (`/agents/<agent>/...`) or to All agents (no agent in the path).
 *   - Manager scopes to a team (`?scope=group:<id>`, `accScopeGroups.ts`) or to All watched projects (no `?scope=`).
 *   - A nav click keeps the scope: `useAdkNavigate` carries the agent and `scope` (`adkState.ts`).
 *   - A scope pick keeps the route: it navigates to the page on screen with the new scope, dropping the page's own
 *     parameters (a session, a deployment), since they belonged to the old scope.
 *
 * The page title's scope after its name ("Eval runs · all agents") is `useAccScopeLabel()`, passed to `AdkPage`'s
 * `scopeLabel` by each lane.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { matchPath, useLocation, useSearchParams } from 'react-router-dom';
import { ROUTES, agentOfPath, stripAgent } from '../../routes.ts';
import { extensionEntryRoute } from '../extensions/extensionEntries.ts';
import { canonicalExtensionId } from '../extensions/marketplace.ts';
import { extensionForTab } from '../extensions/routes.ts';
import { useExtensions } from '../extensions/index.ts';
import { isNoAgentRoute, useApp, useAppNavigate } from '../core/state.ts';
import { useMode } from '../shared/mode.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { recordAccRecent, recordAccVisit } from './pins.ts';
import { pinImplicitly } from './followPin.ts';
import { useTeams, type Team } from './scopeGroups.ts';

/** The URL key of a Manager scope: `?scope=group:<id>`. */
export const ACC_SCOPE_PARAM = 'scope';
const GROUP_PREFIX = 'group:';

export const groupScopeParam = (id: string) => `${GROUP_PREFIX}${id}`;

/** The team id a `?scope=` names, or null. */
export const parseAccScopeParam = (value: string | null): string | null =>
  value?.startsWith(GROUP_PREFIX) && value.length > GROUP_PREFIX.length ? value.slice(GROUP_PREFIX.length) : null;

export type Scope =
  | { kind: 'all-agents' }
  | { kind: 'agent'; app: string }
  | { kind: 'all-projects' }
  | { kind: 'team'; team: Team };

/** The scope the URL names, read for the mode on screen: Builder reads the path's agent, Manager `?scope=`. */
export function useScope(): Scope {
  const [params] = useSearchParams();
  const { mode } = useMode();
  const teams = useTeams();
  const app = useApp();
  const teamId = parseAccScopeParam(params.get(ACC_SCOPE_PARAM));
  return useMemo<Scope>(() => {
    if (mode === 'manager') {
      const team = teamId ? teams.find((t) => t.id === teamId) : undefined;
      return team ? { kind: 'team', team } : { kind: 'all-projects' };
    }
    return app ? { kind: 'agent', app } : { kind: 'all-agents' };
  }, [mode, app, teamId, teams]);
}

/** The scope's name: the agent's name, the team's name, or empty when unscoped (`all-agents` / `all-projects`). */
export function scopeLabel(scope: Scope): string {
  switch (scope.kind) {
    case 'agent':
      return scope.app;
    case 'team':
      return scope.team.name;
    case 'all-projects':
    default:
      return '';
  }
}

/**
 * `AdkPage`'s `scopeLabel` for the page on screen (T12). Empty while Builder breadcrumbs draw in the chrome band so
 * the title is the row's label alone. Manager and the phone bar keep the suffix.
 */
export function useScopeLabel(): string {
  const scope = useScope();
  const { mode } = useMode();
  const compact = useCompact();
  const pathname = useLocation().pathname;
  return mode === 'builder' && !compact && pageHasTabs(pathname) ? '' : scopeLabel(scope);
}

/** Pages that read no agent and draw no chrome strip (NN19): Extensions, the onboarding. */
const NO_TABS: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
  ROUTES.DEV_TOOLS_ADK_WELCOME,
];
export const pageHasTabs = (pathname: string): boolean => !NO_TABS.includes(pathname);

/** Picks a scope and keeps the page (T5, T11). `''` clears it: All agents, or All watched projects. */
export function useScopePick(): { pickAgent: (app: string) => void; pickTeam: (id: string) => void } {
  const navigate = useAppNavigate();
  const pathname = useLocation().pathname;
  const extensions = useExtensions();
  const pickAgent = useCallback(
    (app: string) => {
      // The stage stays, under the new agent or none; a page that is no agent's (an entry, a fleet group) opens the agent's Overview.
      const stage = stripAgent(pathname);
      if (app) pinImplicitly('pick');
      // An extension's hook page has no agent-less form: leaving the agent opens the extension's fleet entry.
      const ext = !app && agentOfPath(pathname) ? matchPath('/ext/:extension/:page', stage)?.params : undefined;
      if (ext?.extension && !extensions.some((e) => extensionForTab([e], { extension: ext.extension!, tab: ext.page! }))) {
        return navigate(extensionEntryRoute(ext.extension, 'builder'), { app: '' });
      }
      navigate(app && isNoAgentRoute(stage) ? ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW : stage, { app });
    },
    [navigate, pathname, extensions],
  );
  const pickTeam = useCallback((id: string) => navigate(pathname, { [ACC_SCOPE_PARAM]: id ? groupScopeParam(id) : '' }), [navigate, pathname]);
  return { pickAgent, pickTeam };
}

/** Visit key for a view in `acc.visitAt`. */
export const viewVisitKey = (id: string): string =>
  id === 'manager' || id === 'fleet' ? 'view:fleet' : id === 'builder' || id === 'agents' ? 'view:agents' : `view:${id}`;

/** Visit key for an extension in `acc.visitAt`. */
export const extensionVisitKey = (id: string): string => `ext:${canonicalExtensionId(id)}`;

/**
 * Remembers the agents, views, and extensions a person visits: each agent in the path lands in Recent, and views or
 * extensions record a timestamp in `acc.visitAt` for unified search ranking.
 */
export function useScopeMemory(enabled: boolean): void {
  const app = useApp();
  const location = useLocation();
  useEffect(() => {
    if (!enabled) return;
    if (app) {
      recordAccRecent(app);
      return;
    }
    const pathname = location.pathname;
    if (pathname === ROUTES.DEV_TOOLS_ADK_FLEET) {
      recordAccVisit('view:fleet');
      return;
    }
    if (pathname === ROUTES.DEV_TOOLS_ADK_HOME) {
      const viewId = new URLSearchParams(location.search).get('view');
      if (viewId && viewId !== 'agents' && viewId !== 'fleet' && viewId !== 'builder' && viewId !== 'manager') {
        recordAccVisit(viewVisitKey(viewId));
      }
      return;
    }
    const extMatch =
      matchPath('/extensions/:extension', pathname) ?? matchPath('/entry/:extension/:mode/:page?', pathname);
    if (extMatch?.params.extension) {
      recordAccVisit(extensionVisitKey(extMatch.params.extension));
    }
  }, [enabled, app, location.pathname, location.search]);
}
