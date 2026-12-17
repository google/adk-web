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
 * Shared All-agents evaluation model.
 *
 * One source of truth for:
 * - `AllAgentsRuns` (Builder All-agents Eval runs table),
 * - `AllAgentsDatasets` (Builder All-agents Datasets attention sorting),
 * - Manager Quality pages (`EvalTrendsPage` and `EvalCoveragePage`),
 * - Top bar agent status chips and working-set tabs (`accAgentStatus.ts`),
 * - Left-nav badges (`navBadges`).
 *
 * Scale invariants:
 * - Reads the agents list (`useAgentRows`), never `useFleet()` (zero per-agent `listDeployments` or `getMetrics` waterfalls, zero `<Probe>` components).
 * - Excludes unlisted rows, `other_service` rows, and extension group/fleet rows (`isExtensionRow(r) && !isExtensionAgentRow(r)`).
 * - Summarizes eval runs via `HubClient.summarizeEvalRuns` in chunks of 100 (`EVAL_SUMMARY_CHUNK`).
 */
import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AgentRow, EvalRunListDoc } from '../../hub/index.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { useAgentRows } from './useHubAgents.ts';
import { AGENTS_LIST_STALE_MS } from '../core/state.ts';
import { compareEnvServing, envKeyOf, envLabelOf } from './agentDeploymentsModel.ts';
import { isListedAgentRow, rowAttention } from './fleetFacts.ts';
import { rowInTeam, type Team } from '../navigation/scopeGroups.ts';
import { ADK_ENV_ALL } from '../shared/EnvPicker.tsx';
import { RANGE_MS, type TimeRange } from '../shared/RangeMenu.tsx';
import { EVAL_RUNNING_POLL_MS, useHasActiveCliEval } from '../evals/evalsSource.ts';
import { decodeEvalRunsDoc, runningProgressFromCounts, type EvalRun } from '../evals/evalRunModel.ts';
import {
  DEFAULT_PERCENT_SCORE_FORMAT,
  agentEvalSummary,
  evalVerdictReason,
  type EvalScoreFormat,
  type EvalVerdict,
} from '../evals/evalVerdict.ts';

/** Agents per `GET /evals/summary` read, keeping request URLs bounded at thousands of agents. */
export const EVAL_SUMMARY_CHUNK = 100;

/** Shared React Query key prefix for fleet-wide `summarizeEvalRuns` batches. */
export const EVAL_ALL_SUMMARY_KEY = ['adk', 'fleet', 'evals', 'summary'] as const;

/** Rows shown per page before "Show more". */
export const ALL_AGENTS_EVAL_PAGE_SIZE = 50;

/** Time-range filter options supported by All-agents Eval views. */
export type EvalAllRange = Extract<TimeRange, '24h' | '7d' | '30d'>;
/**
 * The range Evaluations and Datasets open on: a week, so every agent with an eval run this week is a row on both pages and
 * their counts match Home's; a day hid agents whose latest run was yesterday.
 */
export const EVAL_ALL_DEFAULT_RANGE: EvalAllRange = '7d';

/**
 * Status of an agent in the All-agents Eval model, ordered most-urgent first: its eval verdict (`evalVerdictOf`),
 * or `no-eval` with no run and no gate. Eval facts only: a deploy failure or an error rate never sets it.
 */
export type AllAgentsEvalStatus = EvalVerdict | 'no-eval';

export const ALL_AGENTS_EVAL_STATUS_RANK: Record<AllAgentsEvalStatus, number> = {
  regressed: 0,
  failing: 1,
  passing: 2,
  finished: 3,
  'no-eval': 4,
};

const EPS = 1e-9;

/**
 * True when an `AgentRow` represents a real agent we can evaluate or scope to:
 * delegates to canonical `isListedAgentRow` in `platform/fleet/fleetFacts.ts`.
 */
export const isEvalAgentRow = isListedAgentRow;

/** Groups `agents-list/v1` rows by `agent` in one pass, skipping non-agent rows. */
export function groupEvalAgentRows(rows: readonly AgentRow[]): Map<string, AgentRow[]> {
  const out = new Map<string, AgentRow[]>();
  for (const row of rows) {
    if (!isEvalAgentRow(row)) continue;
    const list = out.get(row.agent);
    if (list) list.push(row);
    else out.set(row.agent, [row]);
  }
  return out;
}

/** Distinct deployed environment keys across eligible agent rows, ordered dev, stg, prd first for `AdkEnvFilter`. */
function evalFleetEnvs(rows: readonly AgentRow[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isEvalAgentRow(row) || !row.env) continue;
    seen.add(row.env);
  }
  const chipOrder: Record<string, number> = { dev: 0, staging: 1, stg: 1, prod: 2, prd: 2 };
  return [...seen].sort((a, b) => (chipOrder[envKeyOf(a)] ?? 3) - (chipOrder[envKeyOf(b)] ?? 3) || a.localeCompare(b));
}

// ── Chunked `summarizeEvalRuns` reader ──────────────────────────────────────

export interface EvalSummariesChunkResult {
  byAgent: Record<string, EvalRunListDoc>;
  /** Agents whose chunk rejected or that appeared in a 200 response's `errors` list. */
  failedAgents: readonly string[];
  error: Error | null;
}

const toError = (reason: unknown): Error => (reason instanceof Error ? reason : new Error(String(reason ?? '')));

/** Reads `eval-runs-list/v1` summaries in chunks of `EVAL_SUMMARY_CHUNK` (100 agents per request). */
export async function readEvalSummariesChunked(
  agents: readonly string[],
  signal: AbortSignal | undefined,
  hub: HubClient,
): Promise<EvalSummariesChunkResult> {
  if (agents.length === 0) return { byAgent: {}, failedAgents: [], error: null };
  const chunks: string[][] = [];
  for (let i = 0; i < agents.length; i += EVAL_SUMMARY_CHUNK) {
    chunks.push(agents.slice(i, i + EVAL_SUMMARY_CHUNK));
  }
  const results = await Promise.allSettled(chunks.map((chunk) => hub.summarizeEvalRuns(chunk, signal)));
  const byAgent: Record<string, EvalRunListDoc> = {};
  const failed = new Set<string>();
  let firstError: Error | null = null;
  let fulfilledCount = 0;

  for (let i = 0; i < results.length; i += 1) {
    const res = results[i]!;
    const chunk = chunks[i]!;
    if (res.status === 'rejected') {
      const err = toError(res.reason);
      if (!firstError) firstError = err;
      for (const agent of chunk) failed.add(agent);
      continue;
    }
    fulfilledCount += 1;
    const doc = res.value;
    for (const listed of doc?.agents ?? []) {
      if (typeof listed.agent === 'string') byAgent[listed.agent] = listed;
    }
    for (const entry of doc?.errors ?? []) {
      if (typeof entry?.agent === 'string' && entry.agent) {
        failed.add(entry.agent);
        if (!firstError) firstError = new Error(entry.message || entry.agent);
      }
    }
  }

  // Re-throw on cancellation so React Query reverts/cancels cleanly, and on total chunk failure.
  if (signal?.aborted) throw firstError ?? new DOMException('Aborted', 'AbortError');
  if (fulfilledCount === 0) throw firstError ?? new Error('Failed to summarize eval runs');

  return { byAgent, failedAgents: [...failed], error: firstError };
}

// ── All-agents rows, filtering, and rollups ────────────

interface AllAgentsEvalPoint {
  runId: string;
  name: string;
  score: number;
  atMs: number;
  engine: string;
  /** A control run: drawn nowhere in the mean or the chart, never a regression. */
  control: boolean;
}

interface AllAgentsRunningRun {
  runId: string;
  datasetName: string | null;
  completed: number;
  scheduled: number;
  grading: boolean;
  startedAt: number;
}

export interface AllAgentsEvalRow {
  agent: string;
  /** The latest run's experiment name, else its dataset's name, or null when `no-eval`. */
  targetName: string | null;
  /** The latest run's dataset name, or null when there is no run. */
  datasetName: string | null;
  datasetId: string | null;
  experiment: string | null;
  engine: string | null;
  graded: boolean;
  scoreFormat: EvalScoreFormat;
  /** Raw env key (`prd`, `stg`, `dev`) for the row, or null when local-only. */
  env: string | null;
  /** Formatted env label (`Prod`, `Staging`, `Dev`), or null when local-only. */
  envLabel: string | null;
  /** All deployed environments for this agent. */
  envs: readonly string[];
  /** Latest score in [0, 1], or null when `no-eval`. */
  score: number | null;
  /** Baseline score in [0, 1], or null when no baseline exists. */
  baselineScore: number | null;
  baselineName: string | null;
  /** Latest run timestamp (epoch ms), or null when `no-eval`. */
  lastRunAt: number | null;
  latestRunId: string | null;
  runCount: number;
  /** The latest run missed its own bar (`fact.missesBar`). */
  belowGate: boolean;
  /** The verdict is Regressed (`status === 'regressed'`). */
  regressed: boolean;
  /** The agent's row attention (a deploy or runtime fact). Never sets `status`; kept for callers that show it apart. */
  rowAttention: string | true | null;
  status: AllAgentsEvalStatus;
  /** Why the verdict is what it is, for the Status cell's hover (`evalVerdictReason`); null when Passing or no eval. */
  reason: string | null;
  /** Recent points ordered oldest -> newest for trend charts (`EvalTrendsPage`). */
  recent: readonly AllAgentsEvalPoint[];
  /** Underlying `AgentRow`s for project/team/stage rollups (`EvalCoveragePage`, `EvalTrendsPage`). */
  agentRows: readonly AgentRow[];
  /** Newest in-progress (`state === 'RUNNING'`) run on this agent, if any. */
  runningRun?: AllAgentsRunningRun;
}

interface AllAgentsEvalTrendBucket {
  /** Day start in UTC (ISO YYYY-MM-DD). */
  day: string;
  startMs: number;
  meanScore: number;
  runCount: number;
  regressedRuns: number;
}

interface AllAgentsEvalSummary {
  /** Every eligible agent in scope, sorted regressed > failing > passing > no-eval. */
  rows: readonly AllAgentsEvalRow[];
  /** Agents that have at least one eval run (`status !== 'no-eval'`). */
  evaluatedRows: readonly AllAgentsEvalRow[];
  /** Agents with zero eval runs (`status === 'no-eval'`). */
  uncoveredRows: readonly AllAgentsEvalRow[];
  totalAgents: number;
  coveredAgents: number;
  uncoveredAgents: number;
  /** `coveredAgents / totalAgents` when `totalAgents > 0`, else null. */
  coverageRatio: number | null;
  /** Mean latest score across `evaluatedRows` with a score, or null. */
  meanScore: number | null;
  /** Agents whose verdict is Failing (the latest run under its bar). */
  failingCount: number;
  regressedCount: number;
  /** Agents that are either `failing` or `regressed` (for nav badges and Manager KPIs). */
  failingOrRegressedCount: number;
  passingCount: number;
  finishedCount: number;
  /** Daily score trend across recent runs, oldest -> newest (`EvalTrendsPage`). */
  trend: readonly AllAgentsEvalTrendBucket[];
}

interface BuildAllAgentsEvalInput {
  agentRows: readonly AgentRow[];
  summariesByAgent?: Readonly<Record<string, EvalRunListDoc>>;
  /** Optional Manager team filter (`accRowInTeam`). */
  team?: Team | null;
  /** Optional environment filter (`ADK_ENV_ALL` or a specific env). */
  env?: string;
  /** Optional time window filter (`'24h' | '7d' | '30d'`) evaluated against `now`. */
  range?: TimeRange;
  /** Reference epoch ms for `range` filtering (defaults to `Date.now()`). */
  now?: number;
}

function primaryEnvOf(agentRows: readonly AgentRow[], envFilter?: string): string | null {
  if (envFilter && envFilter !== ADK_ENV_ALL) {
    const match = agentRows.find((r) => r.env && envKeyOf(r.env) === envKeyOf(envFilter));
    return match?.env ?? envFilter;
  }
  const deployed = agentRows.filter((r) => Boolean(r.env)).sort(compareEnvServing);
  return deployed[0]?.env ?? null;
}

function latestRunningRunOf(decoded: readonly EvalRun[]): AllAgentsRunningRun | undefined {
  let newest: AllAgentsRunningRun | undefined;
  for (const run of decoded) {
    if (run.state.toUpperCase() !== 'RUNNING' || run.stopped) continue;
    const progress = runningProgressFromCounts(run.counts);
    const candidate: AllAgentsRunningRun = {
      runId: run.runId,
      datasetName: run.dataset.name || run.dataset.id || null,
      completed: progress?.completed ?? 0,
      scheduled: progress?.scheduled ?? 0,
      grading: progress?.grading ?? false,
      startedAt: run.atMs,
    };
    if (!newest || candidate.startedAt > newest.startedAt) newest = candidate;
  }
  return newest;
}

function rowFromHubSummary(
  agent: string,
  agentRows: readonly AgentRow[],
  doc: EvalRunListDoc | undefined,
  sinceMs: number | null,
  envFilter?: string,
): AllAgentsEvalRow {
  const seenEnvs = new Map<string, AgentRow>();
  for (const r of agentRows) {
    if (r.env && !seenEnvs.has(r.env)) seenEnvs.set(r.env, r);
  }
  const envs = [...seenEnvs.values()].sort(compareEnvServing).map((r) => r.env!);
  const decoded = decodeEvalRunsDoc(doc).runs;
  const env = primaryEnvOf(agentRows, envFilter);
  const attention = agentRows.map(rowAttention).find((a) => a !== null) ?? null;
  const runningRun = latestRunningRunOf(decoded);
  // The one agent summary & verdict: eval facts only, reading wire `eval_verdict`.
  const summary = agentEvalSummary(decoded, { sinceMs });
  const fact = summary.verdict;
  const base = {
    agent,
    env,
    envLabel: env ? envLabelOf(envKeyOf(env)) : null,
    envs,
    rowAttention: attention,
    agentRows,
    ...(runningRun ? { runningRun } : {}),
  };

  if (!fact || !fact.latest) {
    return {
      ...base,
      targetName: null,
      datasetName: null,
      datasetId: null,
      experiment: null,
      engine: null,
      graded: false,
      scoreFormat: DEFAULT_PERCENT_SCORE_FORMAT,
      score: null,
      baselineScore: null,
      baselineName: null,
      lastRunAt: null,
      latestRunId: null,
      runCount: 0,
      belowGate: false,
      regressed: false,
      status: 'no-eval',
      reason: null,
      recent: [],
    };
  }

  const belowGate = fact.missesBar;
  const status: AllAgentsEvalStatus = fact.verdict;
  const reason = evalVerdictReason(fact);
  const latest = summary.scoreRun ?? fact.latest;
  const baseline = fact.baseline;
  const labelOf = (r: EvalRun) => r.displayName ?? r.experimentName ?? r.runId;
  // The run's experiment: the name it gave, else its dataset's default one.
  const targetName = latest.experimentName || latest.dataset.name || labelOf(latest);
  const recentRuns = [...summary.scored].slice(0, 12).reverse();

  return {
    ...base,
    targetName,
    datasetName: latest.dataset.name || null,
    datasetId: latest.dataset.id || null,
    experiment: latest.experimentName,
    engine: latest.engine || 'adk',
    graded: summary.graded,
    scoreFormat: summary.scoreFormat,
    score: summary.score,
    baselineScore: summary.baselineScore,
    baselineName: baseline ? labelOf(baseline) : null,
    lastRunAt: latest.atMs || null,
    latestRunId: latest.runId,
    runCount: summary.scored.length,
    belowGate,
    regressed: status === 'regressed',
    status,
    reason,
    recent: recentRuns.flatMap((r) => {
      const s = summary.displayScoreOf(r);
      return s === null
        ? []
        : [
            {
              runId: r.runId,
              name: labelOf(r),
              score: s,
              atMs: r.atMs,
              engine: r.engine || 'adk',
              control: r.isControl,
            },
          ];
    }),
  };
}

/**
 * Pure builder producing one `AllAgentsEvalRow` per eligible agent, sorted:
 * `regressed` > `failing` > `passing` > `no-eval`, then by score ascending (worst first) and agent name.
 */
export function buildAllAgentsEvalRows(input: BuildAllAgentsEvalInput): AllAgentsEvalRow[] {
  const scopedRows = input.team ? input.agentRows.filter((r) => rowInTeam(r, input.team!)) : input.agentRows;
  const grouped = groupEvalAgentRows(scopedRows);
  const envFilter = input.env && input.env !== ADK_ENV_ALL ? input.env : undefined;
  const now = input.now ?? Date.now();
  const sinceMs = input.range ? now - RANGE_MS[input.range] : null;
  const out: AllAgentsEvalRow[] = [];

  for (const [agent, rows] of grouped) {
    if (envFilter && !rows.some((r) => r.env && envKeyOf(r.env) === envKeyOf(envFilter))) {
      continue;
    }
    out.push(rowFromHubSummary(agent, rows, input.summariesByAgent?.[agent], sinceMs, envFilter));
  }

  return out.sort((a, b) => {
    const rankDiff = ALL_AGENTS_EVAL_STATUS_RANK[a.status] - ALL_AGENTS_EVAL_STATUS_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;
    if (a.score !== null && b.score !== null && Math.abs(a.score - b.score) > EPS) {
      return a.score - b.score;
    }
    return a.agent.localeCompare(b.agent);
  });
}

/** Filters `AllAgentsEvalRow[]` by search needle and status chip (`'all'` or a specific `AllAgentsEvalStatus`). */
export function filterAllAgentsEvalRows(
  rows: readonly AllAgentsEvalRow[],
  opts: { search?: string; status?: 'all' | AllAgentsEvalStatus } = {},
): AllAgentsEvalRow[] {
  const needle = opts.search?.trim().toLowerCase() ?? '';
  const status = opts.status ?? 'all';
  return rows.filter((r) => {
    if (status !== 'all' && r.status !== status) return false;
    if (!needle) return true;
    return (
      r.agent.toLowerCase().includes(needle) ||
      (r.targetName?.toLowerCase().includes(needle) ?? false) ||
      (r.datasetName?.toLowerCase().includes(needle) ?? false) ||
      (r.envLabel?.toLowerCase().includes(needle) ?? false)
    );
  });
}

/** Computes fleet/team-level Quality rollups (`EvalTrendsPage`, `EvalCoveragePage`, `navBadges`). */
export function summarizeAllAgentsEvals(rows: readonly AllAgentsEvalRow[]): AllAgentsEvalSummary {
  const evaluatedRows = rows.filter((r) => r.status !== 'no-eval');
  const uncoveredRows = rows.filter((r) => r.status === 'no-eval');
  let scoreSum = 0;
  let scoreCount = 0;
  let failingCount = 0;
  let regressedCount = 0;
  let passingCount = 0;
  let finishedCount = 0;

  const byDay = new Map<string, { startMs: number; sum: number; count: number; regressed: number }>();

  for (const r of rows) {
    if (r.status === 'failing') failingCount += 1;
    else if (r.status === 'regressed') regressedCount += 1;
    else if (r.status === 'passing') passingCount += 1;
    else if (r.status === 'finished') finishedCount += 1;

    // The mean and the chart track 0..1 pass rates / unit-interval scores; non-unit-interval scales (e.g. 1..5 Likert, tokens, s)
    // are excluded so percentage trends (`b.meanScore * 100`) never blend incompatible scales.
    const isUnitInterval =
      (!r.scoreFormat.unit || r.scoreFormat.unit === 'percent') &&
      (!r.scoreFormat.scale ||
        (r.scoreFormat.scale[1] > r.scoreFormat.scale[0] &&
          Math.abs(r.scoreFormat.scale[0]) <= EPS &&
          Math.abs(r.scoreFormat.scale[1] - 1) <= EPS));
    if (!isUnitInterval) continue;
    if (r.recent.length === 0 && r.score !== null && r.score >= -EPS && r.score <= 1 + EPS) {
      scoreSum += r.score;
      scoreCount += 1;
    }
    for (const pt of r.recent) {
      if (!pt.atMs || pt.control || pt.score < -EPS || pt.score > 1 + EPS) continue;
      scoreSum += pt.score;
      scoreCount += 1;
      const d = new Date(pt.atMs);
      const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const dayKey = new Date(dayStart).toISOString().slice(0, 10);
      // A regressed row marks the day of its latest run: the verdict is the row's, against its baseline.
      const flagged = r.regressed && pt === r.recent[r.recent.length - 1];
      const bucket = byDay.get(dayKey);
      if (bucket) {
        bucket.sum += pt.score;
        bucket.count += 1;
        if (flagged) bucket.regressed += 1;
      } else {
        byDay.set(dayKey, { startMs: dayStart, sum: pt.score, count: 1, regressed: flagged ? 1 : 0 });
      }
    }
  }

  const trend: AllAgentsEvalTrendBucket[] = [...byDay.entries()]
    .sort((a, b) => a[1].startMs - b[1].startMs)
    .map(([day, b]) => ({
      day,
      startMs: b.startMs,
      meanScore: b.sum / b.count,
      runCount: b.count,
      regressedRuns: b.regressed,
    }));

  return {
    rows,
    evaluatedRows,
    uncoveredRows,
    totalAgents: rows.length,
    coveredAgents: evaluatedRows.length,
    uncoveredAgents: uncoveredRows.length,
    coverageRatio: rows.length > 0 ? evaluatedRows.length / rows.length : null,
    meanScore: scoreCount > 0 ? scoreSum / scoreCount : null,
    failingCount,
    regressedCount,
    failingOrRegressedCount: failingCount + regressedCount,
    passingCount,
    finishedCount,
    trend,
  };
}

// ── Live React hooks for `AllAgentsRuns`, `manager`, and `navBadges` ──

export interface UseAllAgentsEvalOptions {
  /** Optional subset of `AgentRow`s; defaults to the agents list (`useAgentRows`). */
  rows?: readonly AgentRow[];
  /** Optional Manager team filter (`accRowInTeam`). */
  team?: Team | null;
  /** Environment filter (`ADK_ENV_ALL` by default). */
  env?: string;
  /** Client-side time-range filter over `created_at` / `finished_at`. Unset = all time. */
  range?: TimeRange;
  /** Optional cap on agents queried via `summarizeEvalRuns` (unset = all eligible agents in chunks of 100). */
  maxAgents?: number;
  /** Reference timestamp for deterministic tests; defaults to current wall time when `range` changes. */
  now?: number;
  enabled?: boolean;
}

export interface AllAgentsEvalModelResult extends AllAgentsEvalSummary {
  /** True when at least one agent in scope has an eval run or gate across all time (before `range`/`env` narrows). */
  hasAnyEval: boolean;
  envs: readonly string[];
  summariesByAgent: Readonly<Record<string, EvalRunListDoc>>;
  /** Agents whose summary failed (rejected chunk or per-agent `errors` in a 200 response). */
  failedSummaryAgents: readonly string[];
  /** Partial failure when some chunks or agents failed while other chunks answered (or a background refetch failed). */
  partialError: Error | null;
  isLoading: boolean;
  isSummaryLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

const EMPTY_AGENT_ROWS: readonly AgentRow[] = [];
const EMPTY_SUMMARIES: Readonly<Record<string, EvalRunListDoc>> = {};
const EMPTY_FAILED_AGENTS: readonly string[] = [];

/**
 * Reads the agents list (`useAgentRows`) + chunked `HubClient.summarizeEvalRuns` (100 agents per request)
 * and computes the unified All-agents evaluation model for `AllAgentsRuns`, `manager`, and `navBadges`.
 */
export function useAllAgentsEvalModel(options: UseAllAgentsEvalOptions = {}): AllAgentsEvalModelResult {
  const hub = useHubClient();
  const enabled = options.enabled ?? true;
  const fullRows = useAgentRows({ enabled: enabled && options.rows === undefined });

  const rawRows = options.rows ?? fullRows.data ?? EMPTY_AGENT_ROWS;
  const teamScopedRows = useMemo(
    () => (options.team ? rawRows.filter((r) => rowInTeam(r, options.team!)) : rawRows),
    [rawRows, options.team],
  );
  const envs = useMemo(() => evalFleetEnvs(teamScopedRows), [teamScopedRows]);
  const agents = useMemo(() => {
    const names = [...groupEvalAgentRows(teamScopedRows).keys()].sort();
    return options.maxAgents !== undefined ? names.slice(0, options.maxAgents) : names;
  }, [teamScopedRows, options.maxAgents]);

  const activeCliEval = useHasActiveCliEval();
  const summaryQuery = useQuery({
    queryKey: [...EVAL_ALL_SUMMARY_KEY, agents.join(',')] as const,
    queryFn: ({ signal }) => readEvalSummariesChunked(agents, signal, hub),
    enabled: enabled && agents.length > 0,
    placeholderData: keepPreviousData,
    staleTime: AGENTS_LIST_STALE_MS,
    refetchInterval: (query) => {
      if (activeCliEval) return EVAL_RUNNING_POLL_MS;
      const byAgent = query.state.data?.byAgent;
      if (byAgent && Object.values(byAgent).some((d) => latestRunningRunOf(decodeEvalRunsDoc(d).runs) !== undefined)) {
        return EVAL_RUNNING_POLL_MS;
      }
      return false;
    },
    retry: false,
    refetchOnWindowFocus: false,
  });

  const summariesByAgent = summaryQuery.data?.byAgent ?? EMPTY_SUMMARIES;
  const failedSummaryAgents = summaryQuery.data?.failedAgents ?? EMPTY_FAILED_AGENTS;
  const rows = useMemo(
    () =>
      buildAllAgentsEvalRows({
        agentRows: teamScopedRows,
        summariesByAgent,
        env: options.env,
        range: options.range,
        now: options.now,
      }),
    [teamScopedRows, summariesByAgent, options.env, options.range, options.now],
  );

  const hasAnyEval = useMemo(() => {
    for (const agent of agents) {
      const doc = summariesByAgent[agent];
      if (!doc) continue;
      const decoded = decodeEvalRunsDoc(doc).runs;
      if (latestRunningRunOf(decoded) !== undefined) return true;
      if (decoded.some((r) => r.finished)) return true;
    }
    return false;
  }, [agents, summariesByAgent]);

  const summary = useMemo(() => summarizeAllAgentsEvals(rows), [rows]);
  const rowsLoading = options.rows === undefined && !fullRows.data && fullRows.isLoading;
  const rowsError = options.rows === undefined && fullRows.data === undefined ? fullRows.error : null;
  const summaryError = agents.length > 0 && summaryQuery.data === undefined ? summaryQuery.error : null;
  const error = (rowsError ?? summaryError ?? null) as Error | null;
  const partialError =
    agents.length > 0
      ? (((summaryQuery.data !== undefined ? summaryQuery.error : null) as Error | null) ?? summaryQuery.data?.error ?? null)
      : null;

  return {
    ...summary,
    hasAnyEval,
    envs,
    summariesByAgent,
    failedSummaryAgents,
    partialError,
    isLoading: rowsLoading,
    isSummaryLoading: agents.length > 0 && summaryQuery.isLoading,
    error,
    refetch: () => {
      void fullRows.refetch();
      void summaryQuery.refetch();
    },
  };
}

/**
 * Lightweight badge hook for `navBadges`: returns the count and agent names of `failing` or `regressed`
 * agents using the shared `useAllAgentsEvalModel` cache.
 */
export function useEvalRegressionBadge(options: { rows?: readonly AgentRow[]; maxAgents?: number; enabled?: boolean } = {}): {
  regressedCount: number;
  failingCount: number;
  totalAttentionCount: number;
  regressedAgents: readonly string[];
  hasRegression: boolean;
} {
  const model = useAllAgentsEvalModel(options);
  return useMemo(() => {
    const regressedAgents = model.rows
      .filter((r) => r.status === 'failing' || r.status === 'regressed')
      .map((r) => r.agent);
    return {
      regressedCount: model.regressedCount,
      failingCount: model.failingCount,
      totalAttentionCount: model.failingOrRegressedCount,
      regressedAgents,
      hasRegression: regressedAgents.length > 0,
    };
  }, [model.rows, model.regressedCount, model.failingCount, model.failingOrRegressedCount]);
}
