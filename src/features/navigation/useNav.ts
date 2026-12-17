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
 * The nav hooks for the mode nav (`useAccModeNav`, `useAccNavMode`).
 * The left panel renders only at the `'agent'` level; while leaving an agent page
 * (fading out in `AdkRoutes`), it holds the shown page (`accShownPage.ts`) so rows never jump during the fade.
 */
import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { announceNavReselect } from '../../ui/navigation-rail/navRailReselect.ts';
import { useAppNavigate, useRowScope } from '../../platform/core/state.ts';
import { hubAgent } from '../../platform/fleet/agentOverviewQueries.ts';
import { extensionAgentRow } from '../../platform/fleet/agentOverviewModel.ts';
import { agentPanelNavModules, coreAgentRow } from '../../platform/extensions/extensionEntries.ts';
import {
  useAgentBoundExtensions,
  useDecoratedAgentPanels,
  useExtensionEntries,
  useExtensionHooks,
  useExtensionStaticPanels,
} from '../../platform/extensions/useExtensionEntries.ts';
import { useExtensions } from '../../platform/extensions/index.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { usePrefetchIntent } from '../../platform/prefetch/prefetch.ts';
import { modeNavFor, type NavItem } from './navModel.ts';
import { modeOfPath, useMode, type Mode } from '../../platform/shared/mode.ts';
import { openAccCommandBar } from '../../platform/ask/askBarStore.ts';
import { ACC_PANEL_OPEN_STATE } from '../../platform/navigation/cameFrom.ts';
import { levelFor } from './level.ts';
import { agentOfPath } from '../../routes.ts';
import { useShownPage } from '../../platform/navigation/shownPage.ts';
import { useStageFacts } from './useStageFacts.ts';

/**
 * The mode the nav draws on `path`: the page's own mode when it has one, so a deep link draws its mode on the
 * first frame (`AdkRoutes` records the visit just after), else the snapshot's (the visit's or the stored one). An agent's
 * pages (`/agents/<app>/...`) have none, so they keep the mode on screen.
 */
export function useNavMode(path: string): Mode {
  const { mode } = useMode();
  return modeOfPath(path) ?? mode;
}

/**
 * The mode nav for the page on screen (`accModeNavFor`) and what a row does. Keeps the agent across stage switches
 * and reselects the active stage cleanly. `extensionOrder` is the installed extensions' canonical ids in the drawer's
 * order (`useExtensionCatalog().installedIds`), which the agent panel's Extensions group follows; the shell's `ModeNav`
 * passes it, since this feature does not read the extensions feature itself.
 */
export function useModeNav({ extensionOrder }: { extensionOrder?: readonly string[] } = {}) {
  const location = useLocation();
  const shown = useShownPage();
  const urlPath = location.pathname;
  const shownPath = shown ? shown.pathname : urlPath;
  const shownSearch = shown ? shown.search : location.search;
  const mode = useNavMode(urlPath);
  const holdShown =
    levelFor({ path: urlPath, search: location.search, mode }) !== 'agent' &&
    levelFor({ path: shownPath, search: shownSearch, mode }) === 'agent';
  const path = holdShown ? shownPath : urlPath;
  const search = holdShown ? shownSearch : location.search;
  const app = agentOfPath(path);
  const activeMode = useNavMode(path);
  const agent = hubAgent(app);
  const isAgentLevel = Boolean(agent) && levelFor({ path, search, mode: activeMode }) === 'agent';
  const scope = useRowScope();
  const hub = useHubAgents({ unlistedIfMissing: isAgentLevel ? agent : '' });
  const entries = useExtensionEntries();
  const extensions = useExtensions();
  const agentRows = useMemo(
    () => (isAgentLevel ? (hub.data?.rows ?? []).filter((r) => r.agent === agent) : []),
    [isAgentLevel, hub.data, agent],
  );
  const ownerRow = useMemo(() => (isAgentLevel ? extensionAgentRow(agentRows, scope) : null), [isAgentLevel, agentRows, scope]);
  const coreRow = useMemo(
    () => (isAgentLevel && !ownerRow ? coreAgentRow(agentRows, scope) : null),
    [isAgentLevel, ownerRow, agentRows, scope],
  );
  const sessionHooks = useExtensionHooks(isAgentLevel && (Boolean(ownerRow) || Boolean(coreRow)));
  const ownerExt = ownerRow?.extension ?? ownerRow?.target ?? '';
  const ownerDeclaredHooks = ownerExt && sessionHooks ? sessionHooks[ownerExt] : undefined;
  const ownerSupportsPanels = Boolean(ownerRow) && (!ownerDeclaredHooks || ownerDeclaredHooks.includes('panels'));

  const boundState = useAgentBoundExtensions(agent, agentRows, isAgentLevel && Boolean(coreRow || ownerRow));
  const staticPanels = useExtensionStaticPanels(isAgentLevel && Boolean(coreRow || ownerRow));
  const staticBoundPanels = useMemo(() => {
    const out = [];
    for (const ext of boundState.boundExts) {
      const declared = staticPanels[ext];
      if (!declared?.length) continue;
      for (const panel of declared) {
        if (panel.placement.mode === 'agent') out.push(panel);
      }
    }
    return out;
  }, [boundState.boundExts, staticPanels]);
  const hasUncoveredBoundExt = boundState.boundExts.some((ext) => !(staticPanels[ext]?.length));
  const panelsRow = ownerRow ?? coreRow;
  const shouldReadPanels = Boolean(panelsRow) && (ownerSupportsPanels || hasUncoveredBoundExt);
  const panelsState = useDecoratedAgentPanels(panelsRow, shouldReadPanels);
  const mergedPanels = useMemo(() => {
    if (staticBoundPanels.length === 0) return panelsState.panels;
    if (panelsState.panels.length === 0) return staticBoundPanels;
    const seen = new Set(panelsState.panels.map((p) => `${p.extension}:${p.id}`));
    return [
      ...panelsState.panels,
      ...staticBoundPanels.filter((p) => !seen.has(`${p.extension}:${p.id}`)),
    ];
  }, [panelsState.panels, staticBoundPanels]);
  const panelModules = useMemo(
    () =>
      agentPanelNavModules({
        agent,
        panels: mergedPanels,
        entries,
        specs: extensions,
        ownerRow,
      }),
    [agent, mergedPanels, entries, extensions, ownerRow],
  );

  // Both modes: the agent panel is one list. Each read waits for what it needs, so a
  // stage draws off only once its answer is known (until then every row is on): the core stages on the hub list (and, for
  // an extension agent, the hooks its extension declares), Eval runs of an extension agent on a hub that reports no hooks
  // also on the eval read, Capabilities and Instances on a harness probe that a page has already started (the nav never
  // starts one).
  const stageFacts = useStageFacts(app).facts;
  const evalFacts = useStageFacts(app, { stage: 'eval-runs' }).facts;
  const probedFacts = useStageFacts(app, { probe: 'passive' }).facts;
  const [settled, setSettled] = useState(probedFacts);
  if (probedFacts && probedFacts !== settled && probedFacts.isAdk && !probedFacts.noEndpoint) setSettled(probedFacts);
  const archetypeFacts = probedFacts ?? settled;
  const nav = modeNavFor({
    mode: activeMode,
    path,
    app,
    search,
    facts: stageFacts,
    evalFacts,
    archetypeFacts,
    panelModules,
    extensionOrder,
  });
  const navigate = useAppNavigate();
  const open = useCallback(
    (item: Pick<NavItem, 'route' | 'query' | 'selected' | 'action'>) => {
      if (item.action === 'search') return openAccCommandBar();
      if (!item.route) return;
      if (item.selected) announceNavReselect(item.route);
      navigate(item.route, item.query ?? { app }, { state: ACC_PANEL_OPEN_STATE });
    },
    [navigate, app],
  );
  const prefetch = usePrefetchIntent();
  const intent = useCallback((item: NavItem) => prefetch(app && item.route && !item.externalLink ? { agent: app } : null), [prefetch, app]);
  return { nav, app, open, intent };
}
