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

// The Eval tab's data seam for the agent's runs. The fixture transport answers from `evalsFixture.ts`;
// every other transport reads route 11 (`GET /api/v1/agents/{agent}/evals/runs`) through `evalRunModel.ts`:
// the list once, a run's trials when it opens, a trial's trajectory when it opens.
import { useEffect } from 'react';
import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { hubKeys, HubError, isFixtureTransport, registeredHubQueryClient, staleFor } from '../../hub/index.ts';
import type { EvalRunListDoc, EvalTrajectoryDoc } from '../../hub/index.ts';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import {
  decodeEvalRunsDoc,
  readHubRun,
  readHubRuns,
  type AgentEvals,
  type DecodedEvalRuns,
  type EvalRun,
} from './evalRunModel.ts';
import { fixtureAgentEvals } from './evalsFixture.ts';
import { keptEvalRuns, listEvalRunsShared, refreshEvalRuns } from './evalRunList.ts';

export interface AgentEvalsQuery {
  signal?: AbortSignal;
  fresh?: boolean;
}

const aborted = (signal?: AbortSignal) => signal?.aborted && (signal.reason ?? new DOMException('Aborted', 'AbortError'));
const isSampleAgent = (err: unknown) => err instanceof HubError && err.code === 'sample_agent';

/** Rejects with the abort error when `signal` aborts, as HubClient does; rejects with the hub's `HubError` (a 504 when the listing is too slow). */
export async function getAgentEvals(hub: HubClient, agent: string, { signal, fresh = false }: AgentEvalsQuery = {}): Promise<AgentEvals> {
  if (signal?.aborted) throw aborted(signal);
  if (isFixtureTransport(hub)) {
    const fixed = fixtureAgentEvals(agent, null);
    if (fixed.runs.length) return fixed;
  }
  try {
    return agentEvalsOf(agent, await readHubRuns(hub, agent, signal, { fresh }));
  } catch (err) {
    if (isSampleAgent(err)) return { schema: 'agent-evals/draft', agent, env: null, runs: [], notes: [] };
    throw err;
  }
}

const agentEvalsOf = (agent: string, { runs, notes }: DecodedEvalRuns): AgentEvals => ({
  schema: 'agent-evals/draft',
  agent,
  env: null,
  runs,
  notes,
});

/** How many runs the agent has and what the route said about them: one list call, no per-run detail. */
export async function getAgentEvalRuns(hub: HubClient, agent: string, { signal }: AgentEvalsQuery = {}): Promise<{ count: number; notes: string[] }> {
  if (signal?.aborted) throw aborted(signal);
  if (isFixtureTransport(hub)) {
    const fixed = fixtureAgentEvals(agent, null);
    if (fixed.runs.length) return { count: fixed.runs.length, notes: [] };
  }
  try {
    return evalRunsOf(await listEvalRunsShared(hub, agent, undefined, signal));
  } catch (err) {
    if (isSampleAgent(err)) return { count: 0, notes: [] };
    throw err;
  }
}

const evalRunsOf = (list: EvalRunListDoc): { count: number; notes: string[] } => ({ count: list.runs.length, notes: (list.notes as string[] | undefined) ?? [] });

/**
 * Shares one `/evals/runs` read for `agent`, still on its way, with the Eval runs page's run count and
 * runs: they wait for it instead of asking the hub again. Entries that hold a fresh answer keep it. Fixtures answer those
 * keys from their samples instead, so there it does nothing.
 */
export function shareAgentEvals(client: QueryClient, hub: HubClient, agent: string, list: Promise<EvalRunListDoc>): void {
  if (isFixtureTransport(hub)) return;
  void client.prefetchQuery({ queryKey: agentEvalRunsKey(agent, null), queryFn: () => list.then(evalRunsOf), staleTime: staleFor('detail') });
  void client.prefetchQuery({ queryKey: agentEvalsKey(agent, null), queryFn: () => list.then((l) => agentEvalsOf(agent, decodeEvalRunsDoc(l))), staleTime: staleFor('detail') });
}

/**
 * Puts one `/evals/runs` answer for `agent`, which arrived at `updatedAt`, under the Eval runs page's
 * run count and runs, unless they hold an answer as new: what the fleet's summary already read, so the page asks
 * nothing. Fixtures answer those keys from their samples instead, so there it does nothing.
 */
export function primeAgentEvals(client: QueryClient, hub: HubClient, agent: string, list: EvalRunListDoc, updatedAt: number): void {
  if (isFixtureTransport(hub)) return;
  const older = (key: readonly unknown[]) => (client.getQueryState(key)?.dataUpdatedAt ?? 0) < updatedAt;
  if (older(hubKeys.evalRuns(agent))) client.setQueryData(hubKeys.evalRuns(agent), list, { updatedAt });
  const shared = registeredHubQueryClient();
  if (shared && shared !== client && (shared.getQueryState(hubKeys.evalRuns(agent))?.dataUpdatedAt ?? 0) < updatedAt) {
    shared.setQueryData(hubKeys.evalRuns(agent), list, { updatedAt });
  }
  if (older(agentEvalRunsKey(agent, null))) client.setQueryData(agentEvalRunsKey(agent, null), evalRunsOf(list), { updatedAt });
  if (!older(agentEvalsKey(agent, null))) return;
  try {
    client.setQueryData(agentEvalsKey(agent, null), agentEvalsOf(agent, decodeEvalRunsDoc(list)), { updatedAt });
  } catch {
    // A run these views can't read: the page's own read fails and says so.
  }
}

/**
 * Reads the agent's `/evals/runs` list again past the hub's cache and past any read in flight, and puts the answer under the
 * Eval runs page's keys. The list already on screen stays until it arrives, and stays when the read fails (the query then
 * holds both the list and the error). Returns true when the fresh read succeeded.
 */
export async function refreshAgentEvals(client: QueryClient, agent: string, hub: HubClient): Promise<boolean> {
  if (isFixtureTransport(hub)) {
    await client.refetchQueries({ queryKey: agentEvalsKey(agent, null) });
    return true;
  }
  // A read in flight would be joined, not repeated.
  await client.cancelQueries({ queryKey: agentEvalsKey(agent, null) });
  return client
    .fetchQuery({
      queryKey: agentEvalsKey(agent, null),
      staleTime: staleFor('live'),
      queryFn: async ({ signal }) => {
        const list = await refreshEvalRuns(hub, agent, undefined, signal);
        client.setQueryData(hubKeys.evalRuns(agent), list);
        client.setQueryData(agentEvalRunsKey(agent, null), evalRunsOf(list));
        return agentEvalsOf(agent, decodeEvalRunsDoc(list));
      },
    })
    .then(
      () => true,
      () => false,
    );
}

/** Puts the list kept from an earlier visit (this person's, this hub's) under the page's keys, unless a read already answered. */
export function useKeptEvalRuns(agent: string, enabled: boolean): void {
  const client = useQueryClient();
  const hub = useHubClient();
  useEffect(() => {
    if (!enabled || !agent) return;
    let live = true;
    // A read that already failed has said so: the kept list would hide that.
    const failed = () => [agentEvalsKey(agent, null), agentEvalRunsKey(agent, null)].some((key) => !!client.getQueryState(key)?.errorUpdatedAt && !client.getQueryState(key)?.dataUpdatedAt);
    void keptEvalRuns(hub, agent).then((kept) => live && kept && !failed() && primeAgentEvals(client, hub, agent, kept.doc, kept.savedAt));
    return () => {
      live = false;
    };
  }, [client, hub, agent, enabled]);
}

export const agentEvalsKey = (agent: string, env: string | null) => ['agent-evals', agent, env ?? ''] as const;
export const agentEvalRunsKey = (agent: string, env: string | null) => ['agent-eval-runs', agent, env ?? ''] as const;
/**
 * A run's read is keyed by its revision too (eval-runs spec: a retry, resume, top-up or re-grade updates the run in
 * place), so a run the list says was revised is read again instead of served from the kept read.
 */
export const evalRunKey = (agent: string, runId: string, env: string | null, revision = '') => ['eval-run', agent, runId, env ?? '', revision] as const;
const trajectoryKey = (agent: string, runId: string, trajectoryId: string) => ['eval-trajectory', agent, runId, trajectoryId] as const;

/**
 * What names a run's revision in the list: its `revision`, else its `updated_at`; empty for a run that says neither.
 * Unfinished runs include their live state (`running` / `stopped`) and `updated_at` so transitions at the same
 * revision (`RUNNING -> STOPPED`, `eval generate` finishing at revision 1, or mid-run progress) never reuse a stale
 * cached `RUNNING` detail snapshot.
 */
export const runRevisionOf = (run: EvalRun | undefined): string => {
  if (!run) return '';
  const base = run.revision !== undefined ? String(run.revision) : (run.updatedAt ?? '');
  if (run.finished) return base;
  const state = run.stopped ? 'stopped' : 'running';
  const stamp = run.updatedAt ?? '';
  return [base, state, stamp].filter(Boolean).join(':');
};

// A 504 took minutes to arrive, so it is never asked again right away; anything else gets two more tries.
const retryUnlessTimeout = (count: number, error: Error) => (error as { status?: number }).status !== 504 && count < 2;

/** Poll interval while an eval run is actively running (zero polling when idle). */
export const EVAL_RUNNING_POLL_MS = 3_000;

const ACTIVE_EVAL_CLI_COMMANDS = new Set(['eval.run', 'eval.generate', 'eval.grade']);

/** True while a local CLI eval command is currently running in the activity feed (optionally scoped to `agent`). */
export function useHasActiveCliEval(agent?: string): boolean {
  const { rows } = useActivityFeed();
  return rows.some(
    (r) =>
      r.status === 'running' &&
      r.commandPath !== null &&
      ACTIVE_EVAL_CLI_COMMANDS.has(r.commandPath) &&
      (!agent || !r.agent || r.agent === agent),
  );
}

/** The run list alone: tells the Eval page whether experiments exist without reading every run. */
export function useAgentEvalRuns(agent: string, { enabled = true }: { enabled?: boolean } = {}) {
  const hub = useHubClient();
  return useQuery({
    queryKey: agentEvalRunsKey(agent, null),
    queryFn: ({ signal }) => getAgentEvalRuns(hub, agent, { signal }),
    enabled: enabled && !!agent,
    staleTime: staleFor('detail'),
    retry: retryUnlessTimeout,
  });
}

/** The agent's eval data for the Eval tab: every run with its totals. `enabled` false keeps it idle (the "None yet" data option). */
export function useAgentEvals(agent: string, { enabled = true }: { enabled?: boolean } = {}) {
  const client = useQueryClient();
  const hub = useHubClient();
  const activeCliEval = useHasActiveCliEval(agent || undefined);
  return useQuery({
    queryKey: agentEvalsKey(agent, null),
    queryFn: ({ signal }) => {
      const hasRunning = Boolean(
        client.getQueryData<AgentEvals>(agentEvalsKey(agent, null))?.runs.some((r) => !r.finished && !r.stopped),
      );
      return getAgentEvals(hub, agent, { signal, fresh: activeCliEval || hasRunning });
    },
    enabled: enabled && !!agent,
    staleTime: staleFor('detail'),
    refetchInterval: (query) =>
      activeCliEval || query.state.data?.runs.some((r) => !r.finished && !r.stopped)
        ? EVAL_RUNNING_POLL_MS
        : false,
    retry: retryUnlessTimeout,
  });
}

export function evalRunDetailQueryOptions(
  hub: HubClient,
  agent: string,
  runId: string,
  listedRun?: EvalRun,
) {
  const isRunning = Boolean(listedRun && !listedRun.finished && !listedRun.stopped);
  return {
    queryKey: evalRunKey(agent, runId, null, runRevisionOf(listedRun)),
    queryFn: ({ signal }: { signal: AbortSignal }) => readHubRun(hub, agent, runId, signal),
    staleTime: staleFor('detail'),
    refetchInterval: isRunning ? EVAL_RUNNING_POLL_MS : (false as const),
    retry: retryUnlessTimeout,
  };
}

/**
 * The runs in view with their trials, each read once and kept; a failure is kept too, until a retry. Each read is keyed
 * by the revision the agent's run list (the page's `useAgentEvals` read) gives the run, so an in-place update reads anew.
 */
export function useEvalRunDetails(agent: string, runIds: string[]) {
  const client = useQueryClient();
  const hub = useHubClient();
  const listed = client.getQueryData<AgentEvals>(agentEvalsKey(agent, null))?.runs;
  const results = useQueries({
    queries: runIds.map((runId) =>
      evalRunDetailQueryOptions(
        hub,
        agent,
        runId,
        listed?.find((r) => r.runId === runId),
      ),
    ),
  });
  const loaded = results.map((r) => r.data).filter((r): r is EvalRun => !!r);
  const failed = results.find((r) => r.error)?.error as Error | undefined;
  return {
    loaded,
    loading: results.some((r) => r.isLoading),
    error: failed ?? null,
    retry: () => results.forEach((r) => r.error && void r.refetch()),
  };
}

/** One trial's trajectory (route 11c), read when `enabled` (the case page is open). Null on the fixture transport. */
export function useEvalTrajectory(agent: string, runId: string, trajectoryId: string, enabled: boolean) {
  const hub = useHubClient();
  return useQuery<EvalTrajectoryDoc | null>({
    queryKey: trajectoryKey(agent, runId, trajectoryId),
    queryFn: ({ signal }) =>
      isFixtureTransport(hub) ? Promise.resolve(null) : hub.getEvalTrajectory(agent, runId, trajectoryId, undefined, signal),
    enabled: enabled && !!agent && !!runId && !!trajectoryId,
    staleTime: staleFor('history'),
    retry: retryUnlessTimeout,
  });
}

/** The hub's id rule: 1 to 256 letters, digits or `_.:~@+=-`, starting with a letter or digit, never `/` or `..`. */
const isHubId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9_.:~@+=-]{0,255}$/.test(id) && !id.includes('..');

/** An old `?trajectory=` link's `<run id>:<trajectory id>` (the id has colons of its own), both halves checked against the hub's id rule; null when either fails. */
export function parseTrajectoryParam(value: string | null): { runId: string; trajectoryId: string } | null {
  const at = value ? value.indexOf(':') : -1;
  if (!value || at <= 0 || at >= value.length - 1) return null;
  const ids = { runId: value.slice(0, at), trajectoryId: value.slice(at + 1) };
  return isHubId(ids.runId) && isHubId(ids.trajectoryId) ? ids : null;
}
