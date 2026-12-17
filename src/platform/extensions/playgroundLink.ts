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
 * Where an extension agent's Playground opens: the route 13 tab its serving extension marks
 * `replaces: playground`. The nav's Playground row and the run page's Playground button open it in a new browser tab
 * under the tab's title (a non-ADK agent's interactive tab uses the extension's title). The extension's page sits
 * on another origin behind IAP, so ACC links to it and never frames it.
 *
 * - A tab with an https `url` opens that page.
 * - A tab that names an `action` instead runs that action as the person (route 18) and opens the link its result
 *   carries, so a Substrate agent opens its live UI in one click with no console page between. The click opens an ACC
 *   tab at once, so no popup blocker stops it, and that tab runs the action (`adk/actionTab/`). ACC offers it only when
 *   route 17 lists the action for the person, with a link result and nothing to ask first: someone else's agent, and
 *   the team instance when its hub runs none of that extension's actions, get no Playground link.
 *
 * The hub already drops a claim from an extension that doesn't serve the agent (`hub/tabs.py`); the same guard runs
 * here (`resolveExtensionTabs`). An http or other non-https URL, or a tab whose local server must start first, never
 * opens. An agent with no extension row (ADK) is never asked, so its Playground stays ACC's own.
 */
import { useEffect, useEffectEvent, useMemo } from 'react';
import { useOptionalSnackbar } from '../../contexts/SnackbarContext.tsx';
import type { AgentRow } from '../../hub/index.ts';
import type { TabsHookEntry } from '../fleet/fleetTabsSource.ts';
import { useAgentTabs, useHubAgents } from '../fleet/useHubAgents.ts';
import { useAgentActionRunner } from '../fleet/AgentActions.tsx';
import { isHttpsUrl, needsDialog } from '../fleet/agentActionsModel.ts';
import { isExtensionAgentRow } from '../core/extensionRowsModel.ts';
import { resolveExtensionTabs } from './replacesGuard.ts';

/** The serving extension's Playground: a page to open, or an action whose result link opens. */
export type PlaygroundLink = { title: string; url: string; action?: undefined } | { title: string; action: string; url?: undefined };

/** The serving extension's tab that replaces `playground` (an https page or an action), or null to keep ACC's own. */
export function playgroundLinkFor(entries: readonly TabsHookEntry[], servingExtensions: readonly string[]): PlaygroundLink | null {
  // Route 13 has resolved scope already, so every entry reaches the guard at one scope.
  const sourced = entries.map((e) => ({ ...e, extension: e.extension ?? '', scope: 'user' as const }));
  const winner = resolveExtensionTabs(sourced, { servingExtensions }).replacements.playground;
  const entry = winner && entries.find((e) => (e.extension ?? '') === winner.extension && e.id === winner.id);
  if (!entry || entry.startable) return null;
  if (entry.action) return { title: entry.title, action: entry.action };
  if (!entry.url || !isHttpsUrl(entry.url)) return null;
  return { url: entry.url, title: entry.title };
}

/** An extension agent's Playground, ready to open from a click. */
interface PlaygroundOpener {
  title: string;
  /** Opens it in a new browser tab; call it inside the click. */
  open: () => void;
  /** True while the action that returns the link runs. */
  opening: boolean;
}

export interface PlaygroundState {
  /** Null keeps no Playground link: the extension claims none, or the person may not run its action. */
  opener: PlaygroundOpener | null;
  /** True for an agent an extension serves: ACC's own Playground is not its Playground. */
  served: boolean;
  /**
   * True while ACC still reads whether a row the person may chat with (`you_can: chat`) has a Playground: the nav
   * holds its place.
   */
  pending: boolean;
}

/** `app`'s Playground when an extension serves it (its agent row in route 1). */
export function usePlayground(app: string): PlaygroundState {
  const { data } = useHubAgents({ includeUnlisted: false });
  const row = useMemo<AgentRow | null>(() => data?.rows.find((r) => r.agent === app && isExtensionAgentRow(r)) ?? null, [data, app]);
  const tabs = useAgentTabs(row);
  // The hub stamps the owner of an extension target as `extension`; it is the one extension that serves the row.
  const link = useMemo(() => (row && tabs.data ? playgroundLinkFor(tabs.data, [row.extension ?? row.target]) : null), [row, tabs.data]);
  const runner = useAgentActionRunner(link?.action ? row : null, 'acc-playground');
  const action = link?.action ? runner.actions.find((a) => a.id === link.action && a.result === 'url' && !needsDialog(a)) : undefined;
  useOutcomeNotice(runner.outcome);

  const chats = !!row?.you_can.includes('chat');
  if (!link) return { opener: null, served: !!row, pending: chats && tabs.isPending };
  if (link.url !== undefined) return { opener: { title: link.title, open: () => openInNewTab(link.url), opening: false }, served: true, pending: false };
  if (!action) return { opener: null, served: true, pending: chats && runner.status === 'loading' };
  return { opener: { title: link.title, open: () => runner.choose(action), opening: runner.running === action.id }, served: true, pending: false };
}

/** Says what happened when no tab opened for the action (the browser blocked it), or the action failed here. */
function useOutcomeNotice(outcome: ReturnType<typeof useAgentActionRunner>['outcome']): void {
  const snackbar = useOptionalSnackbar();
  const showNotice = useEffectEvent((text: string) => {
    snackbar?.showSnackbar(text, { twoLine: true });
  });
  useEffect(() => {
    if (!outcome || outcome.opened) return;
    showNotice(outcome.text);
  }, [outcome]);
}

/** Opens a Playground link the way an external page opens from ACC: a new tab with no opener or referrer. */
function openInNewTab(url: string): void {
  if (isHttpsUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
}
