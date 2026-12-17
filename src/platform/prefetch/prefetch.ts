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
 * Reads ahead of a click, so the page a person is about to open finds its answers in the cache. `prefetchPolicy.ts`
 * says what, when and how many; this module runs it:
 *
 *   - `usePrefetchIntent()` gives a row its handlers: resting the pointer or keyboard focus on it for
 *     `PREFETCH_POLICY.dwellMs` reads what its page reads (an agent's Overview, tabs and Eval runs, a fleet's tab strip).
 *     With `visible`, an agent row also gets its eval runs list once it is on screen: from the fleet's eval summary
 *     when that has answered for the agent (no request), else one read, after the summary has settled.
 *   - `usePrefetchNavigation()` (the ADK's routes) drops queued reads when the page or the agent changes, and cancels a
 *     running one that started before and that no page picked up.
 *
 * Every read is the page's own query (`fetchQuery` with its options), so React Query dedupes it against the page and
 * against another prefetch, and the hub's caches and single-flight do the rest. At most `PREFETCH_POLICY.concurrency`
 * run at once: a row the person rests on goes first and replaces the queued reads of the row before it, and Home's reads
 * leave it one slot. Reads that start an extension's hook (tabs, panels, a panel's body) also wait for one of the few
 * hook slots the actions lists use (`oneOfFew`). A failed prefetch is dropped: the page reads for itself.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { hashKey, useQueryClient, type FetchQueryOptions, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { agentsListQuery, hubKeys, type AgentPanelEntry, type AgentRow, type AgentsList, type EvalRunListDoc, type ExtensionBindingsDoc } from '../../hub/index.ts';
import { useHubClient, useHubQueryClient, type HubClient } from '../query/index.ts';
import { extensionAgentRow, revisionEnvOf } from '../fleet/agentOverviewModel.ts';
import { coreAgentRow } from '../extensions/extensionEntries.ts';
import { hubAgent, overviewEvalsQuery, overviewRevisionsQuery } from '../fleet/agentOverviewQueries.ts';
import { agentPanelQuery, agentPanelsQuery, overviewFirstPanels } from '../extensions/agentPanelsSource.ts';
import { agentEvalRunsKey, agentEvalsKey, primeAgentEvals, shareAgentEvals } from '../evals/evalsSource.ts';
import { agentTabsQuery } from '../fleet/useHubAgents.ts';
import { oneOfFew } from '../fleet/hookSlots.ts';
import { findFleetGroup, type FleetGroupKey } from '../fleet/fleetGroupModel.ts';
import { FLEET_EVAL_SUMMARY_KEY, fleetEvalDocOf } from '../fleet/useFleetEvals.tsx';
import type { PrefetchIntent, PrefetchProps, PrefetchSubject } from './prefetchIntent.ts';
import { PREFETCH_POLICY, type PrefetchRead } from './prefetchPolicy.ts';

export type RouteChunkKind = 'agent' | 'fleet';
let routeChunkPreloader: ((kind: RouteChunkKind) => void) | null = null;

/** Registers a callback invoked when row hover/focus dwell fires, so destination route chunks preload early. */
export function registerRouteChunkPreloader(fn: (kind: RouteChunkKind) => void): void {
  routeChunkPreloader = fn;
}

/**
 * Handlers that read ahead for a row: `intent(subject)` for each row (`null` gives none). With `visible`, an agent row on
 * screen also reads `PREFETCH_POLICY.homeRow`.
 */
export function usePrefetchIntent({ visible = false }: { visible?: boolean } = {}): PrefetchIntent {
  const client = useQueryClient();
  const hub = useHubClient();
  const hubQc = useHubQueryClient();
  const hubRef = useRef({ hub, hubQc });
  useLayoutEffect(() => {
    hubRef.current = { hub, hubQc };
  }, [hub, hubQc]);
  const [rows] = useState(() => new RowIntents(client, hubRef, visible));
  // A row on screen may take its eval runs from the fleet's summary, so it waits while that is on its way. Only such a
  // list watches the cache, and without rendering: a hover-only list (the nav) does neither.
  useEffect(() => {
    if (!visible) return;
    const update = () => rows.setSummaryBusy(client.isFetching({ queryKey: FLEET_EVAL_SUMMARY_KEY }) > 0);
    update();
    return client.getQueryCache().subscribe(update);
  }, [client, rows, visible]);
  useEffect(() => () => rows.dispose(), [rows]);
  return rows.intent;
}

const SHELL_SHARED_HUB_ROOTS = new Set(['session', 'info', 'agents-list', 'sources']);
const SHELL_SHARED_ADK_ROOTS = new Set(['hub-extensions', 'extensions']);

function isShellSharedQuery(key: QueryKey): boolean {
  const ns = key[0];
  const root = typeof key[1] === 'string' ? key[1] : '';
  if (ns === 'hub') return SHELL_SHARED_HUB_ROOTS.has(root);
  if (ns === 'adk') return SHELL_SHARED_ADK_ROOTS.has(root);
  return false;
}

/** Cancels in-flight page-owned queries captured at navigation whose observers unmounted and that are not managed by Prefetcher. */
function cancelOrphanedPageQueries(
  client: QueryClient,
  prefetcher: Prefetcher,
  inFlightAtNav: ReadonlySet<string>,
): void {
  for (const query of client.getQueryCache().getAll()) {
    if (query.state.fetchStatus !== 'fetching' || query.getObserversCount() > 0) continue;
    if (!inFlightAtNav.has(query.queryHash)) continue;
    if (isShellSharedQuery(query.queryKey) || prefetcher.tracksKey(query.queryKey)) continue;
    void client.cancelQueries({ queryKey: query.queryKey, exact: true });
  }
}

/**
 * Drops queued reads when the page or the agent (in the path) changes, not on a change inside the page, and after
 * `orphanGraceMs` cancels a read that started before and that no page picked up.
 */
export function usePrefetchNavigation(): void {
  const client = useQueryClient();
  const { pathname } = useLocation();
  const where = pathname;
  const last = useRef(where);
  // A layout effect, so the reads the next page's own effects queue are not the ones dropped.
  useLayoutEffect(() => {
    if (last.current === where) return;
    last.current = where;
    const prefetcher = prefetcherOf(client);
    const inFlightAtNav = new Set(
      client
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.fetchStatus === 'fetching')
        .map((q) => q.queryHash),
    );
    prefetcher.navigated();
    const timer = setTimeout(() => {
      prefetcher.cancelOrphans();
      cancelOrphanedPageQueries(client, prefetcher, inFlightAtNav);
    }, PREFETCH_POLICY.orphanGraceMs);
    return () => clearTimeout(timer);
  }, [client, where]);
}

// ── What a subject reads ────────────────────────────────────────────────────

/** A read: the page's query options, the reads that need its answer, and the other keys that wait on it. */
interface Task {
  key: QueryKey;
  fetch: (client: QueryClient) => Promise<unknown>;
  then?: (data: unknown) => Task[];
  /** Queries that share this read while it runs (`shareAgentEvals`): it is cancelled only when none is watched. */
  shared?: readonly QueryKey[];
  /** The QueryClient that holds `key`, when not the page's: the hub's shared reads (`hubQueryClient`). */
  client?: QueryClient;
}

/** The page's query; `hook` reads (they start an extension's hook) wait for one of the few hook slots too. */
function read<T, K extends QueryKey>(options: FetchQueryOptions<T, Error, T, K>, then?: (data: T) => Task[], { hook = false } = {}): Task {
  const { queryFn } = options;
  const limited: FetchQueryOptions<T, Error, T, K> =
    hook && typeof queryFn === 'function' ? { ...options, queryFn: (context) => oneOfFew(() => Promise.resolve(queryFn(context))) } : options;
  return { key: options.queryKey, fetch: (client) => client.fetchQuery(limited), then: then as Task['then'] };
}

const subjectId = (s: PrefetchSubject) => ('agent' in s ? `agent:${hubAgent(s.agent)}` : `fleet:${s.fleet.target}:${s.fleet.fleet}`);

/**
 * The agents list every page reads (`agentsListQuery`, in the hub's QueryClient): the cached one when there is one. Its
 * follow-ups get the rows.
 */
function agentsListTask(hub: HubClient, hubQc: QueryClient, then: (rows: AgentRow[]) => Task[]): Task {
  const options = agentsListQuery(hub);
  return {
    key: options.queryKey,
    client: hubQc,
    fetch: () => hubQc.fetchQuery(options),
    then: (data) => then((data as AgentsList).rows),
  };
}

/** The subject's reads: the agents list first (the cached one when there is one), which says which of the others apply. */
function tasksFor(client: QueryClient, hub: HubClient, hubQc: QueryClient, subject: PrefetchSubject, reads: readonly PrefetchRead[]): Task[] {
  return [
    agentsListTask(hub, hubQc, (rows) =>
      'agent' in subject ? agentTasks(client, hub, hubAgent(subject.agent), rows, reads) : fleetTasks(hub, subject.fleet, rows, reads),
    ),
  ];
}

function cachedBoundPanelIds(client: QueryClient, agent: string): string[] {
  const panels = new Set<string>();
  for (const [key, data] of client.getQueriesData<ExtensionBindingsDoc>({ queryKey: ['hub', 'extension-bindings'] })) {
    // Only read unfiltered extension-level binding docs (`['hub', 'extension-bindings', ext, '']`).
    if (!data || key[3] !== '') continue;
    for (const binding of data.bindings ?? []) {
      if (binding.agent === agent && binding.panel) panels.add(binding.panel);
    }
  }
  return [...panels];
}

function agentTasks(client: QueryClient, hub: HubClient, agent: string, all: readonly AgentRow[], reads: readonly PrefetchRead[]): Task[] {
  const rows = all.filter((r) => r.agent === agent);
  if (!rows.length) return [];
  const ext = extensionAgentRow(rows);
  const core = ext ? null : coreAgentRow(rows);
  // Core has no revisions of an agent an extension serves, and no tabs or panels of one it deploys.
  const env = ext ? null : revisionEnvOf(rows);
  const has = (r: PrefetchRead) => reads.includes(r);
  const bodies = (panels: AgentPanelEntry[]) => (ext ? overviewFirstPanels(panels).map((p) => read(agentPanelQuery(ext, p.id, hub), undefined, { hook: true })) : []);
  const boundPanelTasks =
    has('panels') && core
      ? cachedBoundPanelIds(client, agent).map((panelId) => read(agentPanelQuery(core, panelId, hub), undefined, { hook: true }))
      : [];
  return [
    ...(has('eval-runs') ? [evalRunsTask(hub, agent)] : []),
    ...(has('revisions') && env ? [read(overviewRevisionsQuery(agent, env, undefined, hub))] : []),
    ...(has('tabs') && ext ? [read(agentTabsQuery(ext, hub), undefined, { hook: true })] : []),
    ...(has('panels') && ext ? [read(agentPanelsQuery(ext, hub), bodies, { hook: true })] : []),
    ...boundPanelTasks,
  ];
}

function fleetTasks(hub: HubClient, key: FleetGroupKey, rows: readonly AgentRow[], reads: readonly PrefetchRead[]): Task[] {
  const row = findFleetGroup(rows, key)?.fleetRow;
  if (!row) return [];
  return reads.includes('eval-runs') ? [evalRunsTask(hub, row.agent)] : [];
}

/**
 * The Overview's eval runs list. The Eval runs page and a fleet's tab strip read the same route under their own keys:
 * they share this read while it runs, and take the answer the cache holds.
 */
function evalRunsTask(hub: HubClient, agent: string): Task {
  const task = read(overviewEvalsQuery(agent, hub));
  return {
    ...task,
    shared: [agentEvalRunsKey(agent, null), agentEvalsKey(agent, null)],
    fetch: (c) => {
      const list = task.fetch(c) as Promise<EvalRunListDoc>;
      shareAgentEvals(c, hub, agent, list);
      return list;
    },
  };
}

/**
 * A row on screen: its eval runs list from the fleet's summary when that has it; nothing when the summary answered
 * without the agent; else the reads themselves.
 */
function homeRowTasks(client: QueryClient, hub: HubClient, hubQc: QueryClient, app: string): Task[] {
  const agent = hubAgent(app);
  const reads = PREFETCH_POLICY.homeRow as readonly PrefetchRead[];
  const summary = reads.includes('eval-runs') ? fleetEvalDocOf(client, agent) : null;
  if (!summary) return tasksFor(client, hub, hubQc, { agent }, reads);
  if (summary !== 'unlisted') {
    const key = hubKeys.evalRuns(agent);
    if ((client.getQueryState(key)?.dataUpdatedAt ?? 0) < summary.updatedAt) client.setQueryData(key, summary.doc, { updatedAt: summary.updatedAt });
    primeAgentEvals(client, hub, agent, summary.doc, summary.updatedAt);
  }
  const rest = reads.filter((r) => r !== 'eval-runs');
  return rest.length ? tasksFor(client, hub, hubQc, { agent }, rest) : [];
}

// ── Running them ────────────────────────────────────────────────────────────

type Priority = 'intent' | 'idle';
interface Queued {
  task: Task;
  hash: string;
  priority: Priority;
  subject: string;
}
interface Running {
  task: Task;
  priority: Priority;
  /** The navigation it started under. */
  generation: number;
}

/** The queue of one QueryClient: at most `concurrency` reads at once, intent before idle. */
class Prefetcher {
  private queue: Queued[] = [];
  private readonly running = new Map<string, Running>();
  /** The subject the person rested on last: its reads replace the queued reads of any other. */
  private latestIntent: string | null = null;
  /** Bumped by each navigation: work begun before it doesn't go on after. */
  generation = 0;

  constructor(private readonly client: QueryClient) {}

  add(tasks: readonly Task[], priority: Priority, subject: string): void {
    if (priority === 'intent') {
      this.latestIntent = subject;
      this.queue = this.queue.filter((q) => q.priority !== 'intent' || q.subject === subject);
    }
    for (const task of tasks) this.offer(task, priority, subject);
    this.pump();
  }

  navigated(): void {
    this.generation += 1;
    this.queue = [];
  }

  tracksKey(key: QueryKey): boolean {
    const hash = hashKey(key);
    if (this.running.has(hash)) return true;
    for (const { task } of this.running.values()) {
      if (task.shared?.some((sharedKey) => hashKey(sharedKey) === hash)) return true;
    }
    return false;
  }

  /** Cancels each read begun before the last navigation that nothing watches: not its query, nor one sharing it. */
  cancelOrphans(): void {
    for (const { task, generation } of this.running.values()) {
      const client = task.client ?? this.client;
      const watched = (key: QueryKey) => (client.getQueryCache().find({ queryKey: key, exact: true })?.getObserversCount() ?? 0) > 0;
      if (generation >= this.generation || [task.key, ...(task.shared ?? [])].some(watched)) continue;
      void client.cancelQueries({ queryKey: task.key, exact: true });
    }
  }

  /**
   * Queues `task`; one that something reads by the time its turn comes is skipped then (`pump`), and `fetchQuery`
   * answers a fresh one from the cache, asking nothing. Its follow-ups go ahead at once on any answer the cache holds,
   * so a stale agents list doesn't hold up the reads it names.
   */
  private offer(task: Task, priority: Priority, subject: string): void {
    const data = (task.client ?? this.client).getQueryData(task.key);
    if (data !== undefined) for (const next of followUps(task, data)) this.offer(next, priority, subject);
    const item = { task, hash: hashKey(task.key), priority, subject };
    const firstIdle = this.queue.findIndex((q) => q.priority === 'idle');
    if (priority === 'intent' && firstIdle >= 0) this.queue.splice(firstIdle, 0, item);
    else this.queue.push(item);
  }

  /** Starts queued reads while a slot is free; Home's reads leave the last slot to a row the person rests on. */
  private pump(): void {
    while (this.running.size < PREFETCH_POLICY.concurrency && this.queue.length) {
      const idle = [...this.running.values()].filter((r) => r.priority === 'idle').length;
      const at = this.queue[0].priority === 'intent' || idle < PREFETCH_POLICY.concurrency - 1 ? 0 : this.queue.findIndex((q) => q.priority === 'intent');
      if (at < 0) return;
      const { task, hash, priority, subject } = this.queue.splice(at, 1)[0];
      // Something reads it already (a page, or this queue): no slot for it.
      if ((task.client ?? this.client).getQueryState(task.key)?.fetchStatus === 'fetching') continue;
      const generation = this.generation;
      this.running.set(hash, { task, priority, generation });
      task
        .fetch(this.client)
        .then(
          (data) => {
            const current = generation === this.generation && (priority === 'idle' || subject === this.latestIntent);
            if (current) for (const next of followUps(task, data)) this.offer(next, priority, subject);
          },
          // A failed or cancelled read is dropped: the page reads for itself.
          () => undefined,
        )
        .finally(() => {
          this.running.delete(hash);
          this.pump();
        });
    }
  }
}

/** The reads that need `data`; none when working them out fails, and the page reads for itself. */
function followUps(task: Task, data: unknown): Task[] {
  try {
    return task.then?.(data) ?? [];
  } catch {
    return [];
  }
}

const prefetchers = new WeakMap<QueryClient, Prefetcher>();
function prefetcherOf(client: QueryClient): Prefetcher {
  let prefetcher = prefetchers.get(client);
  if (!prefetcher) {
    prefetcher = new Prefetcher(client);
    prefetchers.set(client, prefetcher);
  }
  return prefetcher;
}

/** One list's rows: a dwell timer per row, and (with `visible`) one observer that reads each agent row once on screen. */
class RowIntents {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly handlers = new Map<string, PrefetchProps>();
  private observer: IntersectionObserver | null = null;
  private readonly agentOf = new Map<Element, string>();
  private readonly waiting = new Set<string>();
  private summaryBusy = false;

  constructor(
    private readonly client: QueryClient,
    private readonly hubRef: { readonly current: { hub: HubClient; hubQc: QueryClient } },
    private readonly visible: boolean,
  ) {}

  intent = (subject: PrefetchSubject | null): Partial<PrefetchProps> => {
    if (!subject) return {};
    const id = subjectId(subject);
    let handlers = this.handlers.get(id);
    if (!handlers) {
      handlers = this.handlersFor(id, subject);
      this.handlers.set(id, handlers);
    }
    return handlers;
  };

  setSummaryBusy(busy: boolean): void {
    this.summaryBusy = busy;
    if (busy) return;
    const apps = [...this.waiting];
    this.waiting.clear();
    for (const app of apps) this.onScreen(app);
  }

  /** Stops the dwell timers; each row's ref stops watching it. */
  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private handlersFor(id: string, subject: PrefetchSubject): PrefetchProps {
    const rest = () => {
      if (this.timers.has(id)) return;
      const generation = prefetcherOf(this.client).generation;
      const timer = setTimeout(() => {
        this.timers.delete(id);
        const prefetcher = prefetcherOf(this.client);
        // A click that navigated before the dwell ended: the page reads for itself.
        const { hub, hubQc } = this.hubRef.current;
        if (prefetcher.generation === generation) {
          routeChunkPreloader?.('agent' in subject ? 'agent' : 'fleet');
          prefetcher.add(tasksFor(this.client, hub, hubQc, subject, 'agent' in subject ? PREFETCH_POLICY.agent : PREFETCH_POLICY.fleet), 'intent', id);
        }
      }, PREFETCH_POLICY.dwellMs);
      this.timers.set(id, timer);
    };
    const leave = () => {
      clearTimeout(this.timers.get(id));
      this.timers.delete(id);
    };
    const handlers: PrefetchProps = { onPointerEnter: rest, onPointerLeave: leave, onFocus: rest, onBlur: leave };
    if (this.visible && 'agent' in subject) {
      handlers.ref = (el) => {
        if (!el) return;
        this.observe(el, subject.agent);
        return () => this.unobserve(el);
      };
    }
    return handlers;
  }

  /** Reads `app`'s row the first time it is on screen, then stops watching it. */
  private observe(el: Element, app: string): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const seenApp = this.agentOf.get(entry.target);
        if (!entry.isIntersecting || seenApp === undefined) continue;
        this.unobserve(entry.target);
        if (this.summaryBusy) this.waiting.add(seenApp);
        else this.onScreen(seenApp);
      }
    });
    this.agentOf.set(el, app);
    this.observer.observe(el);
  }

  private unobserve(el: Element): void {
    this.observer?.unobserve(el);
    this.agentOf.delete(el);
  }

  private onScreen(app: string): void {
    const { hub, hubQc } = this.hubRef.current;
    prefetcherOf(this.client).add(homeRowTasks(this.client, hub, hubQc, app), 'idle', `row:${hubAgent(app)}`);
  }
}
