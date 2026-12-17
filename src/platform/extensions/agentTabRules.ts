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
 * Per-agent native vs extension-supplied tab resolution:
 *
 * - Native for every agent (never replaceable): `overview` and `traces`, plus `eval-runs` when the agent has eval data from any
 *   source (ADK eval sets / runs or Harbor / route-6 run bundles). An extension's agent follows the hooks its extension
 *   declares instead (`declaredHooks.ts`): `traces` for Traces, `evals` for Eval runs.
 * - Native for ADK agents only: `playground`, `datasets`, `deployments`, `sessions`, `logs`, `monitoring`.
 * - Which extension serves an agent: the hub row's non-core `target`, else its runtime driver field (`harness`), else
 *   the native `adk` extension. Core never names an extension by id; matching against installed manifests uses generic
 *   target/command/tab tokens until the contract has an explicit `serves` field.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { agentsListQuery, hubQueryClient, hubQueryClientFor, isFixtureTransport, type AgentRow, type AgentsList, type HubClient } from '../../hub/index.ts';
import { fixtureAgentEvals } from '../evals/evalsFixture.ts';
import { getAgentEvalRuns } from '../evals/evalsSource.ts';
import { hubAgent, overviewEvalsQuery } from '../fleet/agentOverviewQueries.ts';
import { loadFleetAgents } from '../fleet/useHubAgents.ts';
import {
  useHubClient,
  useHubQueryClient,
} from '../query/index.ts';
import { isExtensionRow, isUnlisted } from '../core/extensionRowsModel.ts';
import {
  NATIVE_ADK_EXTENSION,
  nativeAgentTabs,
  resolveExtensionTabs,
  type PublishedAgentTabId,
  type SourcedExtTabEntry,
} from './replacesGuard.ts';
import { installFor, type ExtensionSpec, type ExtensionTabSpec } from './spec.ts';
import { useDeclaredHooks, type DeclaredHooks } from './declaredHooks.ts';
import { agentInList } from '../fleet/agentScope.ts';
import { defaultExtensionSpecs, useExtensions } from './ExtensionHostProvider.tsx';

/** What the tab rules know besides the agents list (which is `agentsListQuery`, the entry every page reads). */
interface TabRulesSnapshot {
  evalPresence: ReadonlyMap<string, boolean>;
  evalOverrides: ReadonlyMap<string, boolean>;
}

const evalLoadsInFlight = new Map<string, Promise<boolean>>();

let snapshot: TabRulesSnapshot = {
  evalPresence: new Map(),
  evalOverrides: new Map(),
};

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = (): TabRulesSnapshot => snapshot;

/** The agents list the tab rules read (`agentsListQuery`). */
const tabRowsQuery = (client: HubClient) => agentsListQuery(client);
const NO_ROWS: readonly AgentRow[] = [];
/** The rows the list holds now, without a call. */
const peekTabRows = (client: HubClient): readonly AgentRow[] =>
  hubQueryClientFor(client).getQueryData<AgentsList>(tabRowsQuery(client).queryKey)?.rows ?? NO_ROWS;

/** Test seam: override whether `app` has eval data (`null` clears the override). */
export function setAgentEvalDataOverride(app: string, hasEvalData: boolean | null): void {
  const next = new Map(snapshot.evalOverrides);
  if (hasEvalData === null) next.delete(app);
  else next.set(app, hasEvalData);
  snapshot = { ...snapshot, evalOverrides: next };
  notify();
}

/** Test seam: synchronously seed hub rows without waiting on async `listAgents()`. */
export function setAgentTabHubRows(
  rows: readonly AgentRow[],
  opts: { client: HubClient; queryClient?: QueryClient },
): void {
  const key = tabRowsQuery(opts.client).queryKey;
  const doc = { schema: 'agents-list/v1', rows: [...rows] } as AgentsList;
  if (opts.queryClient) opts.queryClient.setQueryData<AgentsList>(key, doc);
  if (opts.queryClient !== hubQueryClient()) hubQueryClient().setQueryData<AgentsList>(key, doc);
}

export function resetAgentTabRulesForTests(): void {
  evalLoadsInFlight.clear();
  snapshot = {
    evalPresence: new Map(),
    evalOverrides: new Map(),
  };
  notify();
}

/** The tab rules' agents list, read now (shared with every page's read); a failed read leaves the rows it had. */
export async function refreshAgentTabHubRows(client: HubClient, signal?: AbortSignal): Promise<readonly AgentRow[]> {
  try {
    return (await loadFleetAgents(client, signal)).rows;
  } catch {
    return peekTabRows(client);
  }
}

async function refreshAgentEvalPresence(
  client: HubClient,
  app: string,
  signal?: AbortSignal,
  queryClient?: QueryClient,
): Promise<boolean> {
  if (!app) return false;
  if (snapshot.evalPresence.has(app)) return snapshot.evalPresence.get(app)!;
  const existing = evalLoadsInFlight.get(app);
  if (existing) return existing;
  // The run list is enough to know whether the agent has eval data; per-run detail would re-scan the results location.
  // Share the query cache entry with `overviewEvalsQuery` so lazy-loaded overview chunks don't re-fetch `/evals/runs`.
  const readPresence =
    !signal && queryClient && !isFixtureTransport(client)
      ? queryClient
          .ensureQueryData({ ...overviewEvalsQuery(hubAgent(app), client), revalidateIfStale: false })
          .then((doc) => doc.runs.length > 0)
      : getAgentEvalRuns(client, app, { signal }).then((evals) => evals.count > 0);
  const run = readPresence
    .catch(() => false)
    .then((present) => {
      const next = new Map(snapshot.evalPresence);
      next.set(app, present);
      snapshot = { ...snapshot, evalPresence: next };
      notify();
      return present;
    })
    .finally(() => {
      evalLoadsInFlight.delete(app);
    });
  evalLoadsInFlight.set(app, run);
  return run;
}

function specMatchesToken(spec: ExtensionSpec, token: string): boolean {
  if (spec.id === token || spec.id.endsWith(`-${token}`) || spec.name === token || spec.name.endsWith(`-${token}`)) {
    return true;
  }
  if (spec.tabs.some((t) => t.id === token)) return true;
  return Object.keys(spec.commands ?? {}).some((c) => c === token || c.startsWith(`${token}-`));
}

export function agentDriverAndServing(
  app: string,
  hubRows: readonly AgentRow[],
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): { driver: string; servingExtensions: string[] } {
  if (!app) return { driver: NATIVE_ADK_EXTENSION, servingExtensions: [NATIVE_ADK_EXTENSION] };
  const rows = hubRows.filter((r) => r.agent === app && !isUnlisted(r));
  const extRow = rows.find(isExtensionRow);
  const driverRow = rows.find((r) => Boolean(r.harness && r.harness !== NATIVE_ADK_EXTENSION && !r.harness.startsWith(`${NATIVE_ADK_EXTENSION}-`)));
  if (!extRow && !driverRow) {
    return { driver: NATIVE_ADK_EXTENSION, servingExtensions: [NATIVE_ADK_EXTENSION] };
  }
  const driver = driverRow?.harness ?? extRow?.target ?? NATIVE_ADK_EXTENSION;
  const tokens = [...new Set([extRow?.target, driver].filter((t): t is string => Boolean(t && t !== NATIVE_ADK_EXTENSION)))];
  const matchedIds = specs
    .filter((spec) => spec.enabled && tokens.some((tok) => specMatchesToken(spec, tok)))
    .map((spec) => spec.id);
  const servingExtensions = [...new Set([...matchedIds, ...tokens])];
  return {
    driver,
    servingExtensions: servingExtensions.length > 0 ? servingExtensions : [driver],
  };
}

function sourcedTabEntriesFor(
  app: string | undefined,
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): SourcedExtTabEntry[] {
  const entries: SourcedExtTabEntry[] = [];
  for (const spec of specs) {
    if (!spec.tabs.length) continue;
    const inst = installFor(spec, app);
    if (!inst) continue;
    for (const tab of spec.tabs) {
      entries.push({
        extension: spec.id,
        scope: inst.scope,
        id: tab.id,
        title: tab.title,
        group: tab.group,
        ...(tab.replaces ? { replaces: tab.replaces } : {}),
      });
    }
  }
  return entries;
}

export interface AgentTabState {
  app: string;
  driver: string;
  isAdk: boolean;
  hasEvalData: boolean;
  ready: boolean;
  /** The hub's rows have loaded (or failed to); `ready` also waits for the agent's eval presence. */
  hubLoaded: boolean;
  /** The name of the extension whose row serves the agent (`row.extension`, else its target); empty for a core agent. */
  extension: string;
  /** Every listed row of this agent has `target: 'none'` (no endpoint). */
  noEndpoint: boolean;
  /** The extension's declared hooks decided `allowedNativeTabs`, so no eval read is needed for them. */
  hooksKnown: boolean;
  /** The session has answered what the extensions declare (or the read failed): an extension agent's tabs are final. */
  hooksSettled: boolean;
  servingExtensions: string[];
  allowedNativeTabs: PublishedAgentTabId[];
  playgroundReplacement?: SourcedExtTabEntry;
  playgroundReplacementSpec?: ExtensionTabSpec;
  addedExtensionTabs: SourcedExtTabEntry[];
  notes: string[];
  /** Fallback route (`/traces`, `/overview` with no Traces, or winning `replaces: 'playground'` tab). */
  fallbackRoute: string;
}

// The eval fixture exists only in demo builds (`__ACC_DEMO__`); the ternary lets the hub build drop it.
const hasSyncFixtureEvalData = (app: string): boolean => (__ACC_DEMO__ ? hasFixtureEvals(app) : false);

function hasFixtureEvals(app: string): boolean {
  if (!app) return false;
  const fixture = fixtureAgentEvals(app, null);
  return fixture.runs.length > 0;
}

export function resolveAgentTabState(opts: {
  app: string;
  hubRows?: readonly AgentRow[];
  hasEvalData?: boolean;
  specs?: readonly ExtensionSpec[];
  /** What the session lists each extension as declaring; unset: the tabs follow eval data alone. */
  hooks?: DeclaredHooks | null;
}): Omit<AgentTabState, 'ready' | 'hubLoaded' | 'hooksSettled'> {
  const specs = opts.specs ?? defaultExtensionSpecs();
  const rows = opts.hubRows ?? NO_ROWS;
  const { driver, servingExtensions } = agentDriverAndServing(opts.app, rows, specs);
  const mine = opts.app ? rows.filter((r) => r.agent === opts.app && !isUnlisted(r)) : [];
  const override = snapshot.evalOverrides.get(opts.app);
  const hasEvalData =
    override !== undefined
      ? override
      : (opts.hasEvalData ?? (mine.some((r) => r.has_evals === true) || snapshot.evalPresence.get(opts.app) === true || hasSyncFixtureEvalData(opts.app)));
  const noEndpoint =
    mine.length > 0 && mine.every((r) => r.target === 'none')
      ? {
          hasEvals: mine.some((r) => r.has_evals === true),
          hasTraces: mine.some((r) => r.has_traces === true),
        }
      : undefined;
  const extRow = mine.find(isExtensionRow);
  const extension = extRow ? (extRow.extension ?? extRow.target) : '';
  const declared = extension ? opts.hooks?.[extension] : undefined;
  const allowedNativeTabs = nativeAgentTabs({ driver, hasEvalData, noEndpoint, hooks: declared });
  const resolved = resolveExtensionTabs(sourcedTabEntriesFor(opts.app || undefined, specs), { servingExtensions });
  const playgroundReplacement = resolved.replacements.playground;
  const playgroundReplacementSpec = playgroundReplacement
    ? specs.find((s) => s.id === playgroundReplacement.extension)?.tabs.find((t) => t.id === playgroundReplacement.id)
    : undefined;
  // An agent with no Traces (no-endpoint without traces) falls back to its Overview.
  const hasTraces = allowedNativeTabs.includes('traces');
  const fallbackRoute = playgroundReplacementSpec?.route ?? (hasTraces ? ROUTES.DEV_TOOLS_ADK_TRACES : ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW);

  return {
    app: opts.app,
    driver,
    isAdk: driver === NATIVE_ADK_EXTENSION,
    extension,
    noEndpoint: Boolean(noEndpoint),
    hooksKnown: !!declared,
    hasEvalData,
    servingExtensions,
    allowedNativeTabs,
    playgroundReplacement,
    playgroundReplacementSpec,
    addedExtensionTabs: resolved.added,
    notes: resolved.notes,
    fallbackRoute,
  };
}

/**
 * `scope` is the URL's row scope (`useAdkRowScope`), so a finished run's link that names a listed fleet counts as listed,
 * as `AgentGate` counts it. The agent's own reads (its eval runs) wait until the list holds it: a name the gate refuses
 * reads nothing.
 */
export function useAgentTabState(app: string, scope?: { fleet: string | null; target: string | null }): AgentTabState {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const extensions = useExtensions();
  const declared = useDeclaredHooks();
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  // The agents list every page reads; the tab rules ask for it only with an agent in scope.
  const list = useQuery({ ...tabRowsQuery(client), enabled: !!app, retry: false, refetchOnWindowFocus: false }, queryClient);
  const hubRows = list.data?.rows ?? NO_ROWS;
  const hubLoaded = list.status !== 'pending';
  const admitted = !!app && hubLoaded && agentInList(hubRows, app, scope);

  useEffect(() => {
    if (admitted && !snap.evalOverrides.has(app) && !snap.evalPresence.has(app)) {
      void refreshAgentEvalPresence(client, app, undefined, queryClient);
    }
  }, [client, queryClient, app, admitted, snap.evalOverrides, snap.evalPresence]);

  const hasEvalData =
    snap.evalOverrides.get(app) ??
    (snap.evalPresence.get(app) === true || hasSyncFixtureEvalData(app));

  const ready = !app || (hubLoaded && (snap.evalOverrides.has(app) || snap.evalPresence.has(app)));

  return useMemo(
    () => ({
      ...resolveAgentTabState({
        app,
        hubRows,
        hasEvalData,
        specs: extensions,
        hooks: declared.hooks,
      }),
      ready,
      hubLoaded,
      hooksSettled: declared.settled,
    }),
    [app, hubRows, hasEvalData, extensions, ready, hubLoaded, declared.hooks, declared.settled],
  );
}
