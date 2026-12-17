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
 * What the Traces list computes from its rows (`trace-list/v1`, `data/traceList.ts`): the time
 * window, search, outcome counts, the summary strip (with a series per tile) and core's failure
 * patterns. Every number comes from the summary row, never from the trajectory, so the list opens
 * no ATIF document. Pages never recompute these.
 */
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { Pattern } from '../../../platform/traces/contract.ts';
import { rowCachedShare, type TraceListItem, type TraceStatus } from '../data/traceList.ts';

type ListRun = TraceListItem;
type RunOutcome = TraceStatus;

export type TimeRange = '1h' | '24h' | '7d' | '30d';

const HOUR = 3_600_000;

/** Each range's length and its sparkline buckets. */
export const TIME_RANGES: Readonly<Record<TimeRange, { ms: number; buckets: number }>> = {
  '1h': { ms: HOUR, buckets: 12 },
  '24h': { ms: 24 * HOUR, buckets: 24 },
  '7d': { ms: 7 * 24 * HOUR, buckets: 14 },
  '30d': { ms: 30 * 24 * HOUR, buckets: 15 },
};

/** A run's cost: what its steps measured, plus the estimate for steps that measured nothing. */
export const runCost = (m: AtifModel) => m.summary.cost + m.summary.estimatedCost;

const runStart = (run: ListRun) => run.ref.startedAt ?? 0;

/** A row's cost, tokens and duration: the summary row's (measured plus estimated). */
// Null when the source did not measure it (Cloud Trace rows carry no cost or tokens): never a zero that reads as measured.
export const rowCost = (run: ListRun) => run.row.total_cost_usd ?? null;
const rowTokens = (run: ListRun) => run.row.total_tokens ?? null;
export const rowDuration = (run: ListRun) => run.row.duration_ms ?? null;
export const rowSteps = (run: ListRun) => run.row.total_steps ?? null;
export { rowCachedShare };

export function inRange<T extends ListRun>(runs: readonly T[], range: TimeRange, now: number): T[] {
  const from = now - TIME_RANGES[range].ms;
  return runs.filter((r) => runStart(r) >= from);
}

/** Search over what a row can show: the ask, the tools it called, its failure and its id. */
export function matchesSearch(run: ListRun, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [run.ask ?? '', run.ref.runId, run.failure?.message ?? '', run.firstTool, ...(run.row.tools ?? [])];
  return hay.some((text) => text.toLowerCase().includes(q));
}

export function outcomeCounts(runs: readonly ListRun[]): Record<RunOutcome, number> {
  const out: Record<RunOutcome, number> = { succeeded: 0, failed: 0, waiting: 0, running: 0, unknown: 0 };
  for (const r of runs) out[r.outcome] += 1;
  return out;
}

/** The value at quantile q (0–1) of the values, nearest rank; null for none. */
export function quantile(values: readonly number[], q: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

const measured = (values: readonly (number | null)[]): number[] => values.filter((v): v is number => v !== null);

const isFinished = (r: ListRun) => r.outcome === 'succeeded' || r.outcome === 'failed';

/** Success over finished runs; null with none finished. */
const successRate = (runs: readonly ListRun[]) => {
  const finished = runs.filter(isFinished);
  return finished.length ? finished.filter((r) => r.outcome === 'succeeded').length / finished.length : null;
};

export interface ListSummary {
  runs: number;
  finished: number;
  successRate: number | null;
  medianCost: number | null;
  totalCost: number;
  p95Duration: number | null;
  medianDuration: number | null;
  /** Null when no run in the range measured tokens. */
  tokens: number | null;
  cachedShare: number | null;
  /** One value per bucket, oldest first; undefined where a bucket has no run to measure. */
  series: {
    runs: (number | undefined)[];
    successRate: (number | undefined)[];
    medianCost: (number | undefined)[];
    p95Duration: (number | undefined)[];
    tokens: (number | undefined)[];
  };
}

/** The summary strip for the runs in a range, with each tile's series over the range's buckets. */
export function summarizeRuns(runs: readonly ListRun[], range: TimeRange, now: number): ListSummary {
  const { ms, buckets } = TIME_RANGES[range];
  const from = now - ms;
  const width = ms / buckets;
  const groups: ListRun[][] = Array.from({ length: buckets }, () => []);
  for (const r of runs) {
    const b = Math.floor((runStart(r) - from) / width);
    if (b >= 0 && b < buckets) groups[b].push(r);
    else if (b === buckets) groups[buckets - 1].push(r);
  }
  const each = (f: (g: ListRun[]) => number | null) => groups.map((g) => (g.length ? f(g) ?? undefined : undefined));
  const costs = measured(runs.map(rowCost));
  const durations = measured(runs.map(rowDuration));
  const tokenRuns = measured(runs.map(rowTokens));
  const prompt = runs.reduce((t, r) => t + (r.row.total_prompt_tokens ?? 0), 0);
  const cached = runs.reduce((t, r) => t + (r.row.total_cached_tokens ?? 0), 0);
  return {
    runs: runs.length,
    finished: runs.filter(isFinished).length,
    successRate: successRate(runs),
    medianCost: quantile(costs, 0.5),
    totalCost: costs.reduce((t, c) => t + c, 0),
    p95Duration: quantile(durations, 0.95),
    medianDuration: quantile(durations, 0.5),
    tokens: tokenRuns.length ? tokenRuns.reduce((t, n) => t + n, 0) : null,
    cachedShare: prompt ? Math.min(1, cached / prompt) : null,
    series: {
      runs: groups.map((g) => g.length),
      successRate: each(successRate),
      medianCost: each((g) => quantile(measured(g.map(rowCost)), 0.5)),
      p95Duration: each((g) => quantile(measured(g.map(rowDuration)), 0.95)),
      tokens: each((g) => {
        const n = measured(g.map(rowTokens));
        return n.length ? n.reduce((t, v) => t + v, 0) : null;
      }),
    },
  };
}

/** A digit run reads the same however long it is: `after 30 s` and `after 45 s` are one failure. */
const shapeOf = (message: string) => message.replace(/\d+(\.\d+)?/g, '#').toLowerCase();

/**
 * Core's "What went wrong": failed runs grouped by the tool they failed on and the shape of its
 * error, most runs first. `label` names the tool; `detail` is the error as the first run saw it.
 */
export function failurePatterns(runs: readonly ListRun[], toolLabel: (tool: string) => string): Pattern[] {
  const groups = new Map<string, { tool: string; detail: string; runIds: string[] }>();
  for (const r of runs) {
    if (r.outcome !== 'failed' || !r.failure) continue;
    const key = `${r.failure.tool}\u0000${shapeOf(r.failure.message)}`;
    const g = groups.get(key) ?? { tool: r.failure.tool, detail: r.failure.message, runIds: [] };
    g.runIds.push(r.ref.runId);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g, i) => ({ id: `core:${i}:${g.tool}`, label: toolLabel(g.tool), detail: g.detail, count: g.runIds.length, runIds: g.runIds }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** "$0.0042", "$0.31", "$12.40". */
export function formatCost(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

/** "48%". */
export const formatPercent = (share: number) => `${Math.round(share * 100)}%`;
