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
 * Eval facts for a large fleet without a component per agent: one `summarizeEvalRuns` read per hundred agents (the same
 * reads, under the same query key, as `useFleetEvals`, so the two share the cache and `fleetEvalDocOf` sees both), each
 * agent's `eval-runs-list/v1` turned into a `FleetEvalFact` by `evalFactFromHubList`. The Fleet page reads it for the
 * map's Maturity shading and the table's Pass rate at the `global` scenario's 2,400 agents, where a probe per agent (the
 * per-agent eval hook each) would cost more than the page.
 *
 * `useAgentLifecycles` reads the same documents into each agent's lifecycle through the Overview's own model
 * (`overviewFactsOf`, `agentLifecycleOf`), so a table's Stage cell and the Overview's ring never disagree.
 */
import { QueryClient, QueryClientContext, keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useContext, useMemo } from 'react';
import { useHubClient } from '../../../platform/query/index.ts';
import { AGENTS_LIST_STALE_MS } from '../../../platform/core/state.ts';
import type { AgentRow, EvalRunListDoc } from '../../../hub/index.ts';
import {
  agentLifecycleOf,
  lifecycleTracked,
  overviewFactsOf,
  rowLifecycleOf,
  type AgentLifecycle,
} from '../../../platform/fleet/agentOverviewModel.ts';
import { evalVerdictOf, evalVerdictReason, type EvalVerdictFact } from '../../../platform/evals/evalVerdict.ts';
import { readEvalSummariesChunked } from '../../../platform/fleet/allAgentsRunsModel.ts';
import { isListedAgentRow } from '../../../platform/core/extensionRowsModel.ts';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { FLEET_EVAL_SUMMARY_KEY, evalFactFromHubList } from '../../../platform/fleet/useFleetEvals.tsx';
import { mergeRowLifecycle, useAgentsLifecycle } from '../../../platform/fleet/useHubAgents.ts';

const NO_DOCS: Readonly<Record<string, EvalRunListDoc>> = {};

/**
 * What a document says, read once per document object. A document is the summary query's cached value, so a table that
 * mounts again over the same summary (the Undo of its section's delete, an unfold, a view change) reads the same
 * objects: it decodes none of them again. The press of such an Undo paid about 20ms for the decodes (three per agent:
 * the fact, its verdict, the Failing set). A new summary brings new objects, and the old ones' entries go with them.
 */
const VERDICT_OF = new WeakMap<EvalRunListDoc, EvalVerdictFact | null>();
const FACT_OF = new WeakMap<EvalRunListDoc, FleetEvalFact>();
const FACTS_OF = new WeakMap<Readonly<Record<string, EvalRunListDoc>>, Record<string, FleetEvalFact>>();

/** `evalVerdictOf`, once per document object. */
function verdictOfDoc(doc: EvalRunListDoc | null | undefined): EvalVerdictFact | null {
  if (!doc) return null;
  let verdict = VERDICT_OF.get(doc);
  if (verdict === undefined) {
    verdict = evalVerdictOf(doc);
    VERDICT_OF.set(doc, verdict);
  }
  return verdict;
}

/** An agent's fact with its verdict (`withVerdictFact`), once per document object. */
function factOfDoc(doc: EvalRunListDoc): FleetEvalFact {
  let fact = FACT_OF.get(doc);
  if (!fact) {
    fact = withVerdictFact(evalFactFromHubList(doc), doc);
    FACT_OF.set(doc, fact);
  }
  return fact;
}
const NO_FAILED: readonly string[] = [];
const NOOP = () => {};
/** Only for a host rendered with no query client (a unit test of a table): it reads nothing, so stages come from rows. */
const NO_CLIENT = new QueryClient();

interface EvalSummary {
  /** Each agent's document, undefined until the summary answers or when every chunk fails. */
  docs: Readonly<Record<string, EvalRunListDoc>> | undefined;
  /** The documents are the last agent set's while this one's read is out (`keepPreviousData`). */
  previous: boolean;
  /** The first read is still out: an agent with no fact yet is not an agent with no runs. */
  pending: boolean;
  error: Error | null;
  /** Agents whose chunk rejected or that failed in a 200 summary's `errors` list. */
  failedAgents: readonly string[];
  retry: () => void;
}

function useEvalSummary(agents: readonly string[], enabled: boolean): EvalSummary {
  const hub = useHubClient();
  const sorted = useMemo(() => [...new Set(agents)].sort(), [agents]);
  const client = useContext(QueryClientContext);
  const summary = useQuery(
    {
      queryKey: [...FLEET_EVAL_SUMMARY_KEY, sorted.join(',')] as const,
      queryFn: ({ signal }) => readEvalSummariesChunked(sorted, signal, hub),
      enabled: !!client && enabled && sorted.length > 0,
      placeholderData: keepPreviousData,
      staleTime: AGENTS_LIST_STALE_MS,
      retry: false,
      refetchOnWindowFocus: false,
    },
    client ?? NO_CLIENT,
  );
  // Stable, so Home's sections context does not change identity on every render.
  const { refetch } = summary;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);
  if (sorted.length === 0 || !client) return { docs: NO_DOCS, previous: false, pending: false, error: null, failedAgents: NO_FAILED, retry: NOOP };
  return {
    docs: summary.data?.byAgent,
    previous: summary.isPlaceholderData,
    pending: summary.isLoading,
    error: (summary.error as Error | null) ?? summary.data?.error ?? null,
    failedAgents: summary.data?.failedAgents ?? NO_FAILED,
    retry,
  };
}

/**
 * An agent's eval fact with its regression set by the one verdict (`evalVerdictOf`):
 * `latest.regressed` is above 0 exactly when the verdict is Regressed, so Home's "Eval regressed" names the agents
 * Evaluations and Datasets call Regressed. A failed gate is Failing (`useLocalEvalFailing`), never a regression; a
 * Failing verdict carries its reason (`failingReason`), so Home's Status card says what Evaluations says.
 */
export function withVerdictFact(fact: FleetEvalFact, doc: EvalRunListDoc | null | undefined): FleetEvalFact {
  const verdict = verdictOfDoc(doc);
  let next = fact;
  if (verdict && next.verdict !== verdict.verdict) {
    next = { ...next, verdict: verdict.verdict };
  }
  if (fact.latest) {
    const count = verdict?.verdict === 'regressed' ? Math.max(1, fact.latest.regressed) : 0;
    if (count !== fact.latest.regressed) next = { ...next, latest: { ...fact.latest, regressed: count } };
  }
  const failingReason = verdict?.verdict === 'failing' ? (evalVerdictReason(verdict) ?? undefined) : undefined;
  return failingReason && next.failingReason !== failingReason ? { ...next, failingReason } : next;
}

/** The facts, and whether the summary read is still out or failed (an agent with no fact yet is not an agent with no runs). */
export function useAgentEvalRead(agents: readonly string[], enabled = true): {
  evals: Record<string, FleetEvalFact>;
  pending: boolean;
  error: Error | null;
  failedAgents: readonly string[];
  retry: () => void;
} {
  const { docs, pending, error, failedAgents, retry } = useEvalSummary(agents, enabled);
  const evals = useMemo(() => {
    if (!docs) return {};
    // One record per summary: a table mounted again over it gets the same record (and its memos hold).
    let out = FACTS_OF.get(docs);
    if (!out) {
      out = {};
      for (const [agent, doc] of Object.entries(docs)) out[agent] = factOfDoc(doc);
      FACTS_OF.set(docs, out);
    }
    return out;
  }, [docs]);
  return { evals, pending, error, failedAgents, retry };
}

/**
 * Each agent's lifecycle, keyed by agent: `null` for an agent whose Overview draws none (an extension's agent, a fleet's
 * own row, or an unstaged/unlisted service), absent while the hub's `?lifecycle=1` read is out (so no cell ever guesses
 * a stage). Reads `row.lifecycle` directly through `agentLifecycleOf`.
 */
export function useAgentLifecycles(byAgent: ReadonlyMap<string, readonly AgentRow[]>, enabled = true): ReadonlyMap<string, AgentLifecycle | null> {
  const needsHubLifecycle = useMemo(
    () => [...byAgent.values()].some((rows) => lifecycleTracked(rows) && rows.some(isListedAgentRow) && !rowLifecycleOf(rows)),
    [byAgent],
  );
  const { byAgent: hubLifecycles, pending: lifecyclePending } = useAgentsLifecycle(enabled && needsHubLifecycle);
  return useMemo(() => {
    const out = new Map<string, AgentLifecycle | null>();
    if (!enabled) return out;
    for (const [agent, rawRows] of byAgent) {
      if (!lifecycleTracked(rawRows) || !rawRows.some(isListedAgentRow)) {
        out.set(agent, null);
        continue;
      }
      const rows = mergeRowLifecycle(rawRows, hubLifecycles);
      const rowLc = rowLifecycleOf(rows);
      // While the hub's ?lifecycle=1 read is in flight, leave the cell pending (neutral ring) rather than guessing a
      // stage. Once the read settles (success or error), an agent without a stage settles to a dash (null).
      if (!rowLc) {
        if (lifecyclePending) continue;
        out.set(agent, null);
        continue;
      }
      if (!rowLc.stage) {
        out.set(agent, null);
        continue;
      }
      out.set(agent, agentLifecycleOf(overviewFactsOf(agent, rows, null)));
    }
    return out;
  }, [byAgent, enabled, hubLifecycles, lifecyclePending]);
}

/**
 * The agents whose eval verdict is Failing (`evalVerdictOf`: a failed gate, or the latest real run under its bar), read
 * from the same summary as `useAgentLifecycles`: their Status reads Eval failing (`withEvalVerdicts`).
 * Deployed agents count too: the verdict is the same on every page. Every
 * agent is read, since the Status filter counts them all; none while the summary is out.
 */
export function useLocalEvalFailing(byAgent: ReadonlyMap<string, readonly AgentRow[]>, enabled = true): ReadonlySet<string> {
  const asked = useMemo(() => [...byAgent].filter(([, rows]) => rows.some(isListedAgentRow)).map(([agent]) => agent), [byAgent]);
  const { docs, previous } = useEvalSummary(asked, enabled);
  return useMemo(() => {
    const out = new Set<string>();
    if (!enabled || !docs) return out;
    for (const [agent, rows] of byAgent) {
      if (!lifecycleTracked(rows) || !rows.some(isListedAgentRow)) continue;
      if (previous && !docs[agent]) continue;
      if (verdictOfDoc(docs[agent])?.verdict === 'failing') out.add(agent);
    }
    return out;
  }, [enabled, byAgent, docs, previous]);
}
