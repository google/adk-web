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

// The Experiments list's progress chart, as data: each finished run's scores over time and the best so far,
// on one dataset (scores compare only over the same cases). A candidate is a harness and model, so one
// configuration's climb can show alone while its settings change from run to run. Pure functions, no DOM.
import { runJobId, type EvalRun } from '../../../platform/evals/evalRunModel.ts';
import {
  candidateLabel,
  headlineOf,
  isBestEligible,
  metricDirection,
  metricDomain,
  metricScale,
  metricUnit,
  type DatasetGroup,
  type EvalRunModel,
  type MetricCatalogEntry,
  type MetricDirection,
} from '../../../platform/evals/experimentStats.ts';

/** Runs the chart needs before it draws: fewer say nothing about a trend. */
export const CLIMB_MIN_RUNS = 2;

export interface ClimbPoint {
  exp: EvalRun;
  /** When the run started, ms since the epoch. */
  at: number;
  score: number;
  /** The best eligible score up to and including this run, or null until an eligible run has finished. */
  best: number | null;
  /** This run raised the best. */
  record: boolean;
  candidate: string;
}

interface ClimbCandidate {
  value: string;
  label: string;
  count: number;
}

export interface Climb {
  dataset: string;
  headline: string;
  /** Which way is better for `headline` (`higher` or `lower`). */
  direction: MetricDirection;
  /** Every candidate on the dataset, most runs first. */
  candidates: ClimbCandidate[];
  /** The candidate the points are narrowed to, or null for all. */
  candidate: string | null;
  /** Oldest first. */
  points: ClimbPoint[];
}

/**
 * The climb over `groups` (the list's datasets after its filters): among datasets with at least `CLIMB_MIN_RUNS`
 * plotted runs, the one with the latest start (a tie goes to run count, then name), scored on `headlineParam` when the
 * dataset has it. Null when no dataset reaches `CLIMB_MIN_RUNS`.
 */
export function climbOf(groups: DatasetGroup[], stats: EvalRunModel['stats'], headlineParam: string | null, candidate: string | null): Climb | null {
  let top: { group: DatasetGroup; headline: string; pool: (Omit<ClimbPoint, 'best' | 'record'> & { eligible: boolean })[]; latest: number } | null = null;
  for (const group of groups) {
    const headline = headlineOf(group.criteria, headlineParam);
    const pool = group.runs.flatMap((exp) => {
      const at = exp.started ? Date.parse(exp.started) : NaN;
      const s = exp.finished ? stats(exp, headline) : null;
      const score = s ? s.score : null;
      return typeof score === 'number' && Number.isFinite(at)
        ? [{ exp, at, score, eligible: isBestEligible(exp, s!), candidate: candidateLabel(exp.candidate) }]
        : [];
    });
    if (pool.length < CLIMB_MIN_RUNS) continue;
    const latest = Math.max(-Infinity, ...pool.map((p) => p.at));
    const wins =
      !top ||
      latest > top.latest ||
      (latest === top.latest &&
        (pool.length > top.pool.length || (pool.length === top.pool.length && group.dataset.localeCompare(top.group.dataset) < 0)));
    if (wins) top = { group, headline, pool, latest };
  }
  if (!top) return null;
  const counts = new Map<string, number>();
  for (const p of top.pool) counts.set(p.candidate, (counts.get(p.candidate) ?? 0) + 1);
  const picked = candidate && counts.has(candidate) ? candidate : null;
  const direction = metricDirection(top.group.runs, top.headline);
  const lowerBetter = direction === 'lower';
  let best: number | null = null;
  const points = top.pool
    .filter((p) => !picked || p.candidate === picked)
    .sort((a, b) => a.at - b.at || runJobId(a.exp).localeCompare(runJobId(b.exp), undefined, { numeric: true }))
    .map(({ eligible, ...p }) => {
      const record = eligible && (best === null || (lowerBetter ? p.score < best : p.score > best));
      if (record) best = p.score;
      return { ...p, best, record };
    });
  return {
    dataset: top.group.datasetName,
    headline: top.headline,
    direction,
    candidates: [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: value, count })),
    candidate: picked,
    points,
  };
}

export interface ClimbSeries {
  metric: string;
  direction: MetricDirection;
  unit: string | null;
  scale: readonly [number, number] | null;
  threshold: number | null;
  /** True when the metric is higher-is-better on a finite bounded scale (eligible for 0-100% multi-series plotting). */
  boundedHigher: boolean;
  /** Finite `[min, max]` bounds used to normalize values onto `[0, 1]` when plotting mixed bounded scales together. */
  effectiveScale: readonly [number, number] | null;
  /** True when the latest finished run that scored this metric missed its numeric `threshold`. */
  failingLatest: boolean;
  points: ClimbPoint[];
  best: ClimbPoint | null;
}

export interface MultiClimb {
  dataset: string;
  candidates: ClimbCandidate[];
  candidate: string | null;
  /** Runs plotted on the shared time axis (oldest first). */
  runs: EvalRun[];
  /** Default plotted metric series (up to 4 bounded higher-is-better metrics, or primary unit group). */
  series: ClimbSeries[];
  /** All scored metrics on this dataset (bounded higher-is-better first, then single-metric native series). */
  allSeries: ClimbSeries[];
  /** Metric names selected by default in multi-series view. */
  defaultMetrics: string[];
  /** Metric to auto-focus on single-series view when `?headline=` names an efficiency or lower-is-better metric. */
  initialFocusedMetric: string | null;
  /** True when default `series` spans multiple distinct bounded scales and normalizes onto `0-100%`. */
  normalized: boolean;
  unit: string | null;
  domain: readonly [number, number];
}

export const MAX_MULTI_SERIES = 4;
const BOUND_TOL = 1e-6;

/** Whether `val` misses `s.threshold` in the metric's direction. */
export function isClimbPointBelowGate(s: Pick<ClimbSeries, 'direction' | 'threshold'>, val: number): boolean {
  if (typeof s.threshold !== 'number' || !Number.isFinite(val)) return false;
  return s.direction === 'lower' ? val > s.threshold + BOUND_TOL : val < s.threshold - BOUND_TOL;
}

/** Normalizes `val` onto `[0, 1]` against `s.effectiveScale` (defaults to `val` when `[0, 1]` or unset). */
export function normalizeClimbScore(s: Pick<ClimbSeries, 'effectiveScale'>, val: number): number {
  const scale = s.effectiveScale;
  if (!scale) return val;
  const span = scale[1] - scale[0];
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (val - scale[0]) / span));
}

const sameScale = (a: readonly [number, number] | null, b: readonly [number, number] | null): boolean => {
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) <= BOUND_TOL && Math.abs(a[1] - b[1]) <= BOUND_TOL;
};

/**
 * Finite `[min, max]` scale for plotting multiple metrics together without inverted slopes or silent clamping.
 * Excludes lower-is-better metrics, unit-bearing durations/tokens/calls (except `percent`), and any metric
 * whose observed scores or threshold exceed its bounds.
 */
function boundedHigherScaleOf(
  runs: readonly EvalRun[],
  metric: string,
  stats: EvalRunModel['stats'],
  catalog?: readonly MetricCatalogEntry[],
): readonly [number, number] | null {
  if (metricDirection(runs, metric, catalog) === 'lower') return null;
  const unit = metricUnit(runs, metric, catalog);
  if (unit && unit !== 'percent') return null;
  const declared = metricScale(runs, metric, catalog);
  const candidateScale: readonly [number, number] | null = declared ?? [0, 1];
  const [lo, hi] = candidateScale;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  for (const r of runs) {
    const s = stats(r, metric).score;
    if (typeof s === 'number' && (s < lo - BOUND_TOL || s > hi + BOUND_TOL)) return null;
    const t = r.metricsByName.get(metric)?.threshold;
    if (typeof t === 'number' && (t < lo - BOUND_TOL || t > hi + BOUND_TOL)) return null;
  }
  return candidateScale;
}

function plottedPoolOf(group: DatasetGroup, stats: EvalRunModel['stats']) {
  const metricsToCheck = group.criteria.length ? group.criteria : ['score'];
  return group.runs.flatMap((exp) => {
    const at = exp.started ? Date.parse(exp.started) : NaN;
    if (!exp.finished || !Number.isFinite(at)) return [];
    const hasAnyScore = metricsToCheck.some((m) => typeof stats(exp, m).score === 'number');
    return hasAnyScore ? [{ exp, at, candidate: candidateLabel(exp.candidate) }] : [];
  });
}

/** Number of finished scored runs with valid timestamps in `group`. */
export function scoredRunCountOf(group: DatasetGroup | null, stats: EvalRunModel['stats']): number {
  return group ? plottedPoolOf(group, stats).length : 0;
}

/**
 * Multi-metric climb over `groups`: picks the leading dataset reaching `CLIMB_MIN_RUNS` finished scored runs,
 * plotting up to 4 bounded higher-is-better metrics together (prioritizing explicit headline, failing gates, then
 * `preferredMetrics`) while retaining every remaining scored metric in `allSeries`.
 */
export function multiClimbOf(
  groups: DatasetGroup[],
  stats: EvalRunModel['stats'],
  metricCatalog?: readonly MetricCatalogEntry[],
  candidate: string | null = null,
  preferredMetrics: readonly string[] = [],
  explicitHeadline: string | null = null,
): MultiClimb | null {
  let top: { group: DatasetGroup; pool: { exp: EvalRun; at: number; candidate: string }[]; latest: number } | null = null;
  for (const group of groups) {
    const pool = plottedPoolOf(group, stats);
    if (pool.length < CLIMB_MIN_RUNS) continue;
    const latest = Math.max(-Infinity, ...pool.map((p) => p.at));
    const wins =
      !top ||
      latest > top.latest ||
      (latest === top.latest &&
        (pool.length > top.pool.length || (pool.length === top.pool.length && group.dataset.localeCompare(top.group.dataset) < 0)));
    if (wins) top = { group, pool, latest };
  }
  if (!top) return null;

  const counts = new Map<string, number>();
  for (const p of top.pool) counts.set(p.candidate, (counts.get(p.candidate) ?? 0) + 1);
  const picked = candidate && counts.has(candidate) ? candidate : null;
  const filteredPool = top.pool
    .filter((p) => !picked || p.candidate === picked)
    .sort((a, b) => a.at - b.at || runJobId(a.exp).localeCompare(runJobId(b.exp), undefined, { numeric: true }));
  const runs = filteredPool.map((p) => p.exp);
  if (!runs.length) return null;

  const allCriteria = (top.group.criteria.length ? top.group.criteria : ['score']).filter((m) =>
    runs.some((r) => typeof stats(r, m).score === 'number'),
  );
  if (!allCriteria.length) return null;

  const buildSeries = (metric: string): ClimbSeries => {
    const direction = metricDirection(top.group.runs, metric, metricCatalog);
    const lowerBetter = direction === 'lower';
    const unit = metricUnit(top.group.runs, metric, metricCatalog);
    const scale = metricScale(top.group.runs, metric, metricCatalog);
    const effectiveScale = boundedHigherScaleOf(top.group.runs, metric, stats, metricCatalog);
    let threshold: number | null = null;
    for (let i = filteredPool.length - 1; i >= 0; i -= 1) {
      const t = filteredPool[i].exp.metricsByName.get(metric)?.threshold;
      if (typeof t === 'number') {
        threshold = t;
        break;
      }
    }
    let bestVal: number | null = null;
    let bestPoint: ClimbPoint | null = null;
    const points: ClimbPoint[] = [];
    for (const p of filteredPool) {
      const s = stats(p.exp, metric);
      if (typeof s.score !== 'number') continue;
      const eligible = isBestEligible(p.exp, s);
      const record = eligible && (bestVal === null || (lowerBetter ? s.score < bestVal : s.score > bestVal));
      if (record) bestVal = s.score;
      const pt: ClimbPoint = {
        exp: p.exp,
        at: p.at,
        score: s.score,
        best: bestVal,
        record,
        candidate: p.candidate,
      };
      if (record) bestPoint = pt;
      points.push(pt);
    }
    const lastPt = points[points.length - 1];
    const failingLatest = lastPt ? isClimbPointBelowGate({ direction, threshold }, lastPt.score) : false;
    return {
      metric,
      direction,
      unit,
      scale,
      threshold,
      boundedHigher: effectiveScale !== null,
      effectiveScale,
      failingLatest,
      points,
      best: bestPoint,
    };
  };

  const builtByMetric = new Map<string, ClimbSeries>();
  for (const m of allCriteria) {
    const s = buildSeries(m);
    if (s.points.length > 0) builtByMetric.set(m, s);
  }
  if (!builtByMetric.size) return null;

  const preferredRank = new Map(preferredMetrics.map((m, i) => [m, i]));
  const originalRank = new Map(allCriteria.map((m, i) => [m, i]));
  const rankScored = (a: ClimbSeries, b: ClimbSeries): number => {
    if (explicitHeadline) {
      if (a.metric === explicitHeadline) return -1;
      if (b.metric === explicitHeadline) return 1;
    }
    if (a.failingLatest !== b.failingLatest) return a.failingLatest ? -1 : 1;
    const ap = preferredRank.get(a.metric);
    const bp = preferredRank.get(b.metric);
    if (ap !== undefined || bp !== undefined) {
      if (ap === undefined) return 1;
      if (bp === undefined) return -1;
      if (ap !== bp) return ap - bp;
    }
    return (originalRank.get(a.metric) ?? 0) - (originalRank.get(b.metric) ?? 0);
  };

  const boundedSeries = [...builtByMetric.values()].filter((s) => s.boundedHigher).sort(rankScored);
  const singleOnlySeries = [...builtByMetric.values()].filter((s) => !s.boundedHigher).sort(rankScored);
  const allSeries = [...boundedSeries, ...singleOnlySeries];

  const series = boundedSeries.length
    ? boundedSeries.slice(0, MAX_MULTI_SERIES)
    : (() => {
        const primary = singleOnlySeries[0];
        return singleOnlySeries
          .filter((s) => s.unit === primary.unit && ((!primary.scale && !s.scale) || sameScale(primary.scale, s.scale)))
          .slice(0, MAX_MULTI_SERIES);
      })();

  const defaultMetrics = series.map((s) => s.metric);
  const initialFocusedMetric =
    explicitHeadline && builtByMetric.has(explicitHeadline) && !builtByMetric.get(explicitHeadline)!.boundedHigher
      ? explicitHeadline
      : null;

  const firstScale = series[0]?.effectiveScale ?? null;
  const normalized =
    series.length > 1 &&
    series.every((s) => s.boundedHigher) &&
    series.some((s) => !sameScale(s.effectiveScale, [0, 1]) || !sameScale(s.effectiveScale, firstScale));

  const groupUnit = normalized || series.some((s) => s.boundedHigher) ? null : series[0].unit;
  const allValues = series.flatMap((s) => s.points.map((p) => p.score));
  const allThresholds = series.map((s) => s.threshold).filter((t): t is number => typeof t === 'number');
  const domain = series.some((s) => s.boundedHigher)
    ? ([0, 1] as const)
    : metricDomain(top.group.runs, series[0].metric, [...allValues, ...allThresholds], allThresholds[0] ?? null, groupUnit, metricCatalog);

  return {
    dataset: top.group.datasetName,
    candidates: [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: value, count })),
    candidate: picked,
    runs,
    series,
    allSeries,
    defaultMetrics,
    initialFocusedMetric,
    normalized,
    unit: groupUnit,
    domain,
  };
}
