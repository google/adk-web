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
 * Single owner of cache-domain invalidation across ACC: maps `ActivityAffect` domains (plus Cloud connection switches
 * and eval writes) to their TanStack Query keys so UI mutations and the Hub SSE feed invalidate through one path.
 */
import type { QueryClient } from '@tanstack/react-query';
import {
  AGENT_RUNTIME_SESSION_KEY_PREFIXES,
  AGENT_TRACES_KEY_PREFIXES,
  beginLocalInvalidation,
  consumeLocalInvalidation,
  markLocalInvalidation,
  type ActivityAffect,
  type LocalInvalidationHandle,
} from '../../hub/activityFeed.ts';
import { clearHubClientCaches, clearRevisionsErrorCache } from '../../hub/hubCaches.ts';
import { hubClientId, hubKeys, hubQueryClient, queryClientsFor, type HubClient } from '../../hub/index.ts';
import { keys as adkKeys } from '../core/state.ts';
import { EVAL_ALL_SUMMARY_KEY } from '../fleet/allAgentsRunsModel.ts';
import { FLEET_EVAL_SUMMARY_KEY } from '../fleet/useFleetEvals.tsx';
import { clearPersistedQueryCache } from './queryPersistence.ts';

const SESSION_DERIVED_KEYS: readonly (readonly unknown[])[] = [
  hubKeys.sessionAll,
  ['adk', 'projects'],
  ['adk', 'nav', 'extension-hooks'],
  ['adk', 'nav', 'extension-entries'],
  ['adk', 'extensions', 'binding-hooks', 'raw'],
  ['adk', 'nav', 'extension-panels'],
];

const CLOUD_EXTRA_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['acc', 'sources'],
  ['traces', 'run'],
  FLEET_EVAL_SUMMARY_KEY,
  EVAL_ALL_SUMMARY_KEY,
  ['agent-evals'],
  ['agent-eval-runs'],
  ['eval-run'],
  ['eval-trajectory'],
];

export const AGENT_EVAL_DATASET_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['hub', 'eval-datasets'],
  ['hub', 'eval-dataset'],
  ['adk', 'eval-dataset'],
  ['adk', 'eval-datasets-summary'],
  ['adk', 'eval-run-dialog', 'datasets'],
];

export const AGENT_EVAL_RUNS_LIST_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['hub', 'eval-runs'],
  ['agent-eval-runs'],
  ['agent-evals'],
];

const AGENT_EVAL_NON_RUNS_LIST_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['eval-run'],
  ['eval-trajectory'],
  ...AGENT_EVAL_DATASET_KEY_PREFIXES,
  ['hub', 'eval-metrics'],
  ['hub', 'eval-labels'],
  ['hub', 'eval-experiments'],
  ['hub', 'eval-experiment'],
  ['adk', 'eval-run-dialog', 'runs'],
];

export const AGENT_EVAL_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ...AGENT_EVAL_RUNS_LIST_KEY_PREFIXES,
  ...AGENT_EVAL_NON_RUNS_LIST_KEY_PREFIXES,
];

export type EvalInvalidationScope = 'all' | 'post-runs-refresh' | 'datasets' | 'experiments' | 'labels';

export type { LocalInvalidationHandle };

/**
 * Suppress this tab's own Hub SSE `invalidated` echo while a scoped local write is in flight so narrow `evalScope`
 * invalidations are not pre-empted by a broad SSE `evalScope: 'all'` refetch before the HTTP response returns.
 */
export function beginLocalWrite(
  affects: readonly ActivityAffect[],
  agents?: readonly string[],
): LocalInvalidationHandle {
  return beginLocalInvalidation(affects, agents);
}

/**
 * Record local invalidation after a write or job settle, returning any `${domain}:${agent}` keys whose matching Hub
 * SSE `invalidated` event already arrived moments earlier (and arming the short trailing-SSE dedupe window for the
 * rest).
 */
export function claimLocalInvalidation(
  affects: readonly ActivityAffect[],
  agents?: readonly string[],
): ReadonlySet<string> {
  return markLocalInvalidation(affects, agents);
}

export interface InvalidateDomainsOptions {
  agents?: readonly string[];
  /** Marks local invalidation so trailing Hub SSE echoes do not double-refetch this tab. */
  local?: boolean;
  /** Pre-opened handle from `beginLocalWrite` for mutations whose Hub SSE echo may arrive before the HTTP response. */
  localWrite?: LocalInvalidationHandle;
  /** Pre-claimed SSE dedupe set from `claimLocalInvalidation` when the caller inspects it before invalidating. */
  alreadyInvalidatedBySse?: ReadonlySet<string>;
  /** Filters out domains recently invalidated locally in this tab (used for Hub SSE events). */
  dedupeLocal?: boolean;
  catchUp?: boolean;
  /** Narrow `'evals'` invalidations from dataset, label, saved-experiment, or post-refresh mutations. */
  evalScope?: EvalInvalidationScope;
  extraKeys?: readonly (readonly unknown[])[];
}

function evalPrefixesFor(scope: EvalInvalidationScope): readonly (readonly unknown[])[] {
  if (scope === 'post-runs-refresh') return AGENT_EVAL_NON_RUNS_LIST_KEY_PREFIXES;
  if (scope === 'datasets') return AGENT_EVAL_DATASET_KEY_PREFIXES;
  if (scope === 'experiments') return [['hub', 'eval-experiments']];
  if (scope === 'labels') return [['hub', 'eval-labels']];
  return AGENT_EVAL_KEY_PREFIXES;
}

export function queryKeysForAffects(
  hubClient: HubClient,
  affects: readonly ActivityAffect[],
  agents: readonly string[] | undefined,
  dedupeLocal = false,
  catchUp = false,
  evalScope: EvalInvalidationScope = 'all',
  alreadyInvalidatedBySse?: ReadonlySet<string>,
): (readonly unknown[])[] {
  if (affects.length === 0) return [];
  const now = dedupeLocal ? Date.now() : 0;
  const keys: (readonly unknown[])[] = [];
  const added = new Set<string>();
  const add = (key: readonly unknown[]) => {
    const id = JSON.stringify(key);
    if (added.has(id)) return;
    added.add(id);
    keys.push(key);
  };
  const activeAgentsFor = (domain: ActivityAffect): readonly string[] | null => {
    if (alreadyInvalidatedBySse && alreadyInvalidatedBySse.size > 0) {
      if (agents && agents.length > 0) {
        return agents.filter(
          (agent) => !alreadyInvalidatedBySse.has(`${domain}:${agent}`) && !alreadyInvalidatedBySse.has(`${domain}:*`),
        );
      }
      return alreadyInvalidatedBySse.has(`${domain}:*`) ? [] : null;
    }
    if (!dedupeLocal) return agents && agents.length > 0 ? agents : null;
    if (agents && agents.length > 0) {
      return agents.filter((agent) => !consumeLocalInvalidation(domain, agent, now));
    }
    return consumeLocalInvalidation(domain, undefined, now) ? [] : null;
  };
  for (const domain of affects) {
    const remainingAgents = activeAgentsFor(domain);
    if (remainingAgents !== null && remainingAgents.length === 0) continue;
    switch (domain) {
      case 'fleet':
      case 'lifecycle': {
        add(hubKeys.agentsList.all);
        add(adkKeys.apps);
        if (remainingAgents !== null) {
          const clientId = hubClientId(hubClient);
          for (const agent of remainingAgents) {
            clearRevisionsErrorCache(hubClient, agent);
            add(adkKeys.deployments(agent));
            add(hubKeys.revisionsForAgent(agent));
            add(hubKeys.runtimeReachabilityForAgent(clientId, agent));
          }
        } else {
          clearRevisionsErrorCache(hubClient);
          add(['adk', 'deployments']);
          add(hubKeys.revisionsAll);
          add(hubKeys.runtimeReachabilityAll);
        }
        break;
      }
      case 'evals': {
        if (evalScope === 'all' || evalScope === 'post-runs-refresh') {
          add(FLEET_EVAL_SUMMARY_KEY);
          add(EVAL_ALL_SUMMARY_KEY);
        }
        const prefixes = evalPrefixesFor(evalScope);
        if (remainingAgents !== null) {
          for (const agent of remainingAgents) {
            for (const prefix of prefixes) add([...prefix, agent]);
          }
        } else {
          for (const prefix of prefixes) add(prefix);
        }
        break;
      }
      case 'traces': {
        add(hubKeys.fleetMetricsAll);
        // Background `eval.run` emits `evals` + `traces` for ephemeral eval trials without mutating user chat sessions.
        const prefixes =
          catchUp || !affects.includes('evals')
            ? [...AGENT_TRACES_KEY_PREFIXES, ...AGENT_RUNTIME_SESSION_KEY_PREFIXES]
            : AGENT_TRACES_KEY_PREFIXES;
        if (remainingAgents !== null) {
          for (const agent of remainingAgents) {
            for (const prefix of prefixes) add([...prefix, agent]);
          }
        } else {
          for (const prefix of prefixes) add(prefix);
        }
        break;
      }
      case 'signals':
        add(hubKeys.signalsAll);
        break;
      case 'fleet_metrics':
        add(hubKeys.fleetMetricsAll);
        break;
      case 'session':
        for (const prefix of SESSION_DERIVED_KEYS) add(prefix);
        break;
      case 'info':
        add(hubKeys.infoAll);
        break;
    }
  }
  return keys;
}

function targetQueryClients(activeClient: QueryClient | undefined): QueryClient[] {
  const shared = hubQueryClient();
  return activeClient && activeClient !== shared ? [activeClient, shared] : [shared];
}

function awaitInFlightQueryKeys(
  keys: readonly (readonly unknown[])[],
  activeClient: QueryClient | undefined,
): Promise<void> {
  if (keys.length === 0) return Promise.resolve();
  const pending: Promise<void>[] = [];
  for (const qc of targetQueryClients(activeClient)) {
    const cache = qc.getQueryCache();
    for (const queryKey of keys) {
      for (const query of cache.findAll({ queryKey, fetchStatus: 'fetching' })) {
        if (query.promise) {
          pending.push(query.promise.then(() => undefined, () => undefined));
        }
      }
    }
  }
  return pending.length > 0 ? Promise.all(pending).then(() => undefined) : Promise.resolve();
}

export function flushQueryKeys(
  keys: readonly (readonly unknown[])[],
  activeClient: QueryClient | undefined,
): Promise<void> {
  if (keys.length === 0) return Promise.resolve();
  const clients = targetQueryClients(activeClient);
  const pending: Promise<void>[] = [];
  // Invalidate each prefix across all target clients in declared order so underlying cache keys
  // (e.g. `['hub', 'eval-runs']`) are marked stale before derived queries (`['agent-evals']`) refetch.
  for (const queryKey of keys) {
    for (const qc of clients) pending.push(qc.invalidateQueries({ queryKey }));
  }
  return Promise.all(pending).then(() => undefined);
}

/** Invalidate query keys owned by `affects`, sharing one mapping across UI mutations and SSE activity updates. */
export function invalidateDomains(
  qc: QueryClient | undefined,
  hub: HubClient,
  affects: readonly ActivityAffect[],
  options: InvalidateDomainsOptions = {},
): Promise<void> {
  if (options.localWrite) {
    options.localWrite.commit();
  }
  const alreadyInvalidatedBySse =
    options.alreadyInvalidatedBySse ??
    (options.local && !options.localWrite ? markLocalInvalidation(affects, options.agents) : undefined);
  const evalScope = options.evalScope ?? 'all';
  const catchUp = options.catchUp ?? false;
  const dedupeLocal = options.dedupeLocal ?? false;
  const keys = queryKeysForAffects(
    hub,
    affects,
    options.agents,
    dedupeLocal,
    catchUp,
    evalScope,
    alreadyInvalidatedBySse,
  );
  const allKeys = options.extraKeys?.length ? [...keys, ...options.extraKeys] : keys;
  if (!alreadyInvalidatedBySse || alreadyInvalidatedBySse.size === 0) {
    return flushQueryKeys(allKeys, qc);
  }
  const activeKeySet = new Set(keys.map((k) => JSON.stringify(k)));
  const suppressedKeys = queryKeysForAffects(
    hub,
    affects,
    options.agents,
    false,
    catchUp,
    evalScope,
  ).filter((k) => !activeKeySet.has(JSON.stringify(k)));
  return Promise.all([flushQueryKeys(allKeys, qc), awaitInFlightQueryKeys(suppressedKeys, qc)]).then(
    () => undefined,
  );
}

/** Single-owner invalidation after Cloud sign-in, auth recovery, or project/region connect mutations. */
export function invalidateCloudConnection(
  qc: QueryClient,
  hub: HubClient,
  options?: { preserveSession?: boolean },
): void {
  const preserveSession = Boolean(options?.preserveSession);
  markLocalInvalidation(['fleet', 'session', 'signals', 'fleet_metrics', 'evals', 'traces']);
  clearPersistedQueryCache();
  clearHubClientCaches(hub, { queryClient: qc, preserveSession });

  const handledByHubClear = new Set<unknown>(['agents-list', 'revisions', 'runtime-reachability', 'session']);
  const hubFilter = (query: { queryKey: readonly unknown[] }) =>
    query.queryKey[0] === 'hub' && !handledByHubClear.has(query.queryKey[1]);

  for (const target of queryClientsFor(hub, qc)) {
    target.removeQueries({ predicate: hubFilter, type: 'inactive' });
    void target.invalidateQueries({ predicate: hubFilter });
    target.removeQueries({ queryKey: ['adk'], type: 'inactive' });
    void target.invalidateQueries({ queryKey: ['adk'] });
    for (const queryKey of CLOUD_EXTRA_KEY_PREFIXES) {
      target.removeQueries({ queryKey, type: 'inactive' });
      void target.invalidateQueries({ queryKey });
    }
  }
}

/** Invalidate session and project search caches after pinning/unpinning without reloading the fleet. */
export function invalidatePinnedProjects(
  qc: QueryClient,
  hub: HubClient,
  options?: { preserveSession?: boolean },
): void {
  markLocalInvalidation(['session']);
  for (const target of queryClientsFor(hub, qc)) {
    if (!options?.preserveSession) {
      void target.invalidateQueries({ queryKey: hubKeys.sessionAll });
    }
    void target.invalidateQueries({ queryKey: ['adk', 'projects'] });
  }
}
