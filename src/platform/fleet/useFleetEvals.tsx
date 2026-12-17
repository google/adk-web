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
 * Every agent's eval facts, from one `HubClient.summarizeEvalRuns` read for the
 * whole fleet (`/evals/summary`). Each agent gets a probe component that reports
 * its fact in a layout effect so facts are in place before the first paint. The
 * summary starts with the agents of the last visit while the agents list is
 * still on its way, so the two reads run at once instead of one after the other.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query';
import type { EvalRunListDoc } from '../../hub/index.ts';
import { AGENTS_LIST_STALE_MS } from '../core/state.ts';
import { useHubClient } from '../query/index.ts';
import { decodeEvalRunsDoc, type EvalRun } from '../evals/evalRunModel.ts';
import {
  agentEvalSummary,
  runCountedTotal,
  runMetricScore,
} from '../evals/evalVerdict.ts';
import {
  EVAL_SUMMARY_CHUNK,
  readEvalSummariesChunked,
  type EvalSummariesChunkResult,
} from './allAgentsRunsModel.ts';
import { NO_EVAL, type FleetEvalFact } from './fleetModel.ts';

export { EVAL_SUMMARY_CHUNK };

const summaryRunLabel = (r: EvalRun) => r.displayName ?? r.experimentName ?? r.runId;

/** Converts an `eval-runs-list/v1` document (`runs`, including Harbor runs, E23) into a `FleetEvalFact`. */
export function evalFactFromHubList(doc: EvalRunListDoc | null | undefined): FleetEvalFact {
  if (!doc) return NO_EVAL;
  const decoded = decodeEvalRunsDoc(doc).runs;
  const summary = agentEvalSummary(decoded);
  if (summary.scored.length === 0 && !summary.verdict) return NO_EVAL;

  const latest = summary.scoreRun ?? summary.scored[0]!;
  const verdictFact = summary.verdict;
  const baseline = verdictFact?.baseline ?? null;
  const latestScore = summary.score ?? 0;
  const latestMetricScore = summary.headlineMetric ? runMetricScore(latest, summary.headlineMetric) : latestScore;
  const baseMetricScore = summary.baselineScore;
  const sameMetric = latestMetricScore !== null && baseMetricScore !== null;
  const delta = sameMetric
    ? Math.round((summary.headlineDirection === 'lower' ? baseMetricScore - latestMetricScore : latestMetricScore - baseMetricScore) * 100)
    : null;
  const isRegressedVerdict = verdictFact?.verdict === 'regressed';
  const latestTotal = runCountedTotal(latest);
  const regressed = isRegressedVerdict
    ? sameMetric
      ? summary.graded
        ? Math.max(1, Math.round(Math.abs(baseMetricScore - latestMetricScore) * latestTotal))
        : Math.max(1, baseline!.counts.passed - latest.counts.passed)
      : 1
    : 0;
  const improved = baseline ? Math.max(0, latest.counts.passed - baseline.counts.passed) : 0;
  const evalVerdict = verdictFact?.verdict;
  return {
    source: 'hub',
    runs: summary.scored.length,
    ...(evalVerdict ? { verdict: evalVerdict } : {}),
    latest: {
      id: latest.runId,
      name: summaryRunLabel(latest),
      datasetId: latest.dataset.id,
      passRate: latestScore,
      scoreFormat: summary.scoreFormat,
      passed: latest.counts.passed,
      total: latestTotal,
      at: latest.atMs,
      baselineId: baseline?.runId ?? null,
      delta,
      regressed,
      improved,
      revision: latest.code.commit ?? '',
    },
    recent: summary.scored.slice(0, 8).map((r) => ({
      id: r.runId,
      name: summaryRunLabel(r),
      datasetId: r.dataset.id,
      passRate: summary.displayScoreOf(r) ?? 0,
      at: r.atMs,
    })),
  };
}

/** The fleet summary's queries, one per set of agents: `[...FLEET_EVAL_SUMMARY_KEY, agents]`. */
export const FLEET_EVAL_SUMMARY_KEY = ['adk', 'fleet', 'evals', 'summary'] as const;

/**
 * What the fleet's summaries say about `agent`: its `eval-runs-list/v1` from the newest that has it, and when that
 * arrived (the summary is `eval runs list --agent` for each agent, so it is the answer `/agents/{agent}/evals/runs`
 * gives); `'unlisted'` when a summary that asked for the agent succeeded without it (it has no runs to read); null when
 * no summary has answered for it or when its read failed.
 */
export function fleetEvalDocOf(client: QueryClient, agent: string): { doc: EvalRunListDoc; updatedAt: number } | 'unlisted' | null {
  let found: { doc: EvalRunListDoc; updatedAt: number } | null = null;
  let asked = false;
  for (const query of client.getQueryCache().findAll({ queryKey: FLEET_EVAL_SUMMARY_KEY })) {
    if (query.state.status !== 'success') continue;
    const data = query.state.data as EvalSummariesChunkResult | undefined;
    const doc = data?.byAgent[agent];
    if (doc && (!found || query.state.dataUpdatedAt > found.updatedAt)) found = { doc, updatedAt: query.state.dataUpdatedAt };
    if (!data?.failedAgents.includes(agent)) asked ||= String(query.queryKey[FLEET_EVAL_SUMMARY_KEY.length] ?? '').split(',').includes(agent);
  }
  return found ?? (asked ? 'unlisted' : null);
}

const Probe: React.FC<{ app: string; hubDoc: EvalRunListDoc | null; onFact: (app: string, fact: FleetEvalFact) => void }> = ({ app, hubDoc, onFact }) => {
  const fact = useMemo(() => evalFactFromHubList(hubDoc), [hubDoc]);
  useLayoutEffect(() => onFact(app, fact), [app, fact, onFact]);
  return null;
};

const baseAgent = (app: string) => app.split('__variant_')[0];

/** The agents the last summary read, kept in the browser so the next visit can start the summary at once. */
export const EVAL_SUMMARY_AGENTS_KEY = 'acc.fleet.evalSummaryAgents.v1';
const MAX_KNOWN_AGENTS = 1000;

function readKnownAgents(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(EVAL_SUMMARY_AGENTS_KEY) ?? '[]');
    if (Array.isArray(value) && value.length <= MAX_KNOWN_AGENTS && value.every((a) => typeof a === 'string')) return value as string[];
  } catch {
    // An unreadable value is the same as none: the summary waits for the agents list.
  }
  return [];
}

/**
 * The facts by agent, and the probes to render somewhere in the tree. Until `settled` (the agents list is in), the
 * summary reads the agents the last visit listed; once settled it reads `localApps`, which is the same request (and
 * the same cached answer) when the fleet has not changed.
 */
export function useFleetEvals(localApps: string[], settled = true): { evals: Record<string, FleetEvalFact>; probes: React.ReactNode } {
  const hub = useHubClient();
  const [evals, setEvals] = useState<Record<string, FleetEvalFact>>({});
  const onFact = useCallback((app: string, fact: FleetEvalFact) => setEvals((prev) => (prev[app] === fact ? prev : { ...prev, [app]: fact })), []);
  const listed = useMemo(() => [...new Set(localApps.map(baseAgent))].sort(), [localApps]);
  const [known] = useState(readKnownAgents);
  const agents = settled || known.length === 0 ? listed : known;
  useEffect(() => {
    if (!settled || listed.length === 0) return;
    try {
      window.localStorage.setItem(EVAL_SUMMARY_AGENTS_KEY, JSON.stringify(listed.slice(0, MAX_KNOWN_AGENTS)));
    } catch {
      // Storage full or off: the next visit waits for the agents list, as before.
    }
  }, [settled, listed]);
  const summary = useQuery({
    queryKey: [...FLEET_EVAL_SUMMARY_KEY, agents.join(',')] as const,
    queryFn: ({ signal }) => readEvalSummariesChunked(agents, signal, hub),
    enabled: agents.length > 0,
    // A changed fleet reads again; the last answer stays until the new one lands.
    placeholderData: keepPreviousData,
    staleTime: AGENTS_LIST_STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const byAgent = summary.data?.byAgent;
  const probes = useMemo(
    () => localApps.map((app) => <Probe key={app} app={app} hubDoc={byAgent?.[baseAgent(app)] ?? null} onFact={onFact} />),
    [localApps, byAgent, onFact],
  );
  return { evals, probes };
}
