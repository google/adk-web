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
 * Single UI adapter for per-run and agent-level eval verdicts.
 * Reads `eval_verdict` directly from decoded `EvalRun` wire records without
 * recomputing regression or pass/fail rules in the browser. Runs without
 * `eval_verdict` (older CLI or score-only runs) report `'finished'` (no verdict).
 */
import type { EvalRunListDoc } from '../../hub/index.ts';
import {
  agentErrorsFromCounts,
  decodeEvalRunsDoc,
  normPercentScore,
  type EvalRun,
} from './evalRunModel.ts';
import { formatEvalMetricValue, headlineOf, rankMetrics, type MetricDirection } from './experimentStats.ts';
import { formatPercent, formatScore } from '../shared/evalFormat.ts';
import {
  accEvalVerdictAllErrored,
  accEvalVerdictFell,
  accEvalVerdictRose,
  accEvalVerdictUnderBar,
} from '../../copy/eval.ts';

/** How a summary eval score formats on overview, fleet, and manager tables. */
export interface EvalScoreFormat {
  readonly kind: 'percent' | 'score';
  readonly unit: string | null;
  readonly scale: readonly [number, number] | null;
}

export const DEFAULT_PERCENT_SCORE_FORMAT: EvalScoreFormat = {
  kind: 'percent',
  unit: 'percent',
  scale: [0, 1],
};

const SCALE_EPS = 1e-9;

const hasUnitIntervalScale = (scale: readonly [number, number]): boolean =>
  scale[1] > scale[0] && Math.abs(scale[0]) <= SCALE_EPS && Math.abs(scale[1] - 1) <= SCALE_EPS;

export function sameScoreFormat(a: EvalScoreFormat, b: EvalScoreFormat): boolean {
  if (a.kind !== b.kind || a.unit !== b.unit) return false;
  if (a.scale === b.scale) return true;
  if (!a.scale || !b.scale) return false;
  return Math.abs(a.scale[0] - b.scale[0]) <= SCALE_EPS && Math.abs(a.scale[1] - b.scale[1]) <= SCALE_EPS;
}

/** Format a summary score according to its resolved `EvalScoreFormat` (0..1 rates as %, bounded Likert as `x/max`, unit metrics with their unit). */
export function formatEvalSummaryScore(
  value: number | null | undefined,
  fmt: EvalScoreFormat = DEFAULT_PERCENT_SCORE_FORMAT,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  if (fmt.kind === 'percent') {
    if (value < -SCALE_EPS || value > 1 + SCALE_EPS) return formatScore(value);
    return formatPercent(value);
  }
  if (fmt.unit && fmt.unit !== 'percent') {
    return formatEvalMetricValue(value, fmt.unit);
  }
  if (fmt.scale && fmt.scale[1] > fmt.scale[0] && !hasUnitIntervalScale(fmt.scale)) {
    return formatEvalMetricValue(value, null, fmt.scale);
  }
  return formatScore(value);
}

/** An agent's eval verdict, worst first. `finished` = completed runs without a wire `eval_verdict`. */
export type EvalVerdict = 'regressed' | 'failing' | 'passing' | 'finished';

interface DatasetHeadline {
  readonly metric: string | null;
  readonly direction: MetricDirection;
}

export interface EvalVerdictFact {
  readonly verdict: EvalVerdict;
  /** The verdict-bearing run (newest finished non-control with `evalVerdict`, else newest scored non-control). */
  readonly latest: EvalRun | null;
  /** The wire baseline run (`latest.evalVerdict.baselineRunId`), or null when absent or outside the response. */
  readonly baseline: EvalRun | null;
  /** True when the wire `eval_verdict` is `below_gate` or `regressed`. */
  readonly missesBar: boolean;
  /** Headline metric name for `latest`'s dataset (display helper). */
  readonly headlineMetric: string | null;
  /** Direction of `headlineMetric` (`higher` by default). */
  readonly headlineDirection: MetricDirection;
}

/**
 * Single agent-level eval summary shared by Fleet, Overview, and All-agents views.
 * Verdict follows CLI `agent_verdict` (newest finished non-control run with wire `evalVerdict`);
 * displayed score comes from the newest scored non-control run so unscored inference-only runs
 * never hide an earlier scored run or verdict.
 */
export interface AgentEvalSummary {
  readonly headlines: ReadonlyMap<string, DatasetHeadline>;
  /** All finished runs in range, newest first. */
  readonly finished: readonly EvalRun[];
  /** Finished runs in range with a finite display score or `allCrashed`, newest first (controls included). */
  readonly scored: readonly EvalRun[];
  /** Non-control subset of `scored`, newest first. */
  readonly scoredReal: readonly EvalRun[];
  /** Agent-level verdict fact (null when no verdict-bearing or scored non-control run exists in range). */
  readonly verdict: EvalVerdictFact | null;
  /** Run supplying the displayed score: newest scored non-control run, else the verdict run. */
  readonly scoreRun: EvalRun | null;
  /** Display score of `scoreRun` on `headlineMetric`, or null when unscored/all-crashed. */
  readonly score: number | null;
  /** Headline metric for `scoreRun`'s dataset (or `verdict.latest`'s dataset). */
  readonly headlineMetric: string | null;
  /** Direction of `headlineMetric`. */
  readonly headlineDirection: MetricDirection;
  /** Whether `scoreRun` formats as a graded score rather than a binary pass rate. */
  readonly graded: boolean;
  /** How `score` and `baselineScore` format for display (`percent` vs `score` with unit/scale). */
  readonly scoreFormat: EvalScoreFormat;
  /** Baseline score on `headlineMetric` when the verdict's baseline is on `scoreRun`'s dataset, else null. */
  readonly baselineScore: number | null;
  /** Display score helper for any run in `runs`, reusing `headlines`. */
  readonly displayScoreOf: (run: EvalRun) => number | null;
}

/** Compute each dataset's headline metric and direction once across finished runs. */
export function datasetHeadlinesOf(runs: readonly EvalRun[]): Map<string, DatasetHeadline> {
  const byDataset = new Map<string, EvalRun[]>();
  for (const r of runs) {
    if (!r.finished) continue;
    const list = byDataset.get(r.dataset.id);
    if (list) list.push(r);
    else byDataset.set(r.dataset.id, [r]);
  }
  const out = new Map<string, DatasetHeadline>();
  for (const [dsId, list] of byDataset) {
    const ranked = rankMetrics(
      list.map((r) => ({
        started: r.createdAt || r.at,
        tieKey: r.runId,
        metricOrder: r.metrics.map((m) => m.name),
        scoredMetrics: r.metrics.filter((m) => m.mean !== null || m.passRate !== null).map((m) => m.name),
        finished: true,
        isControl: r.isControl,
      })),
    );
    const metric = ranked.length ? headlineOf(ranked, null) : null;
    const newestFirst = [...list].sort(
      (a, b) =>
        (Date.parse(b.createdAt || b.at) || 0) - (Date.parse(a.createdAt || a.at) || 0) ||
        (b.createdAt || b.at).localeCompare(a.createdAt || a.at),
    );
    const direction: MetricDirection =
      (metric
        ? newestFirst
            .map((r) => r.metricsByName.get(metric)?.direction)
            .find((d): d is MetricDirection => d === 'higher' || d === 'lower')
        : undefined) ?? 'higher';
    out.set(dsId, { metric, direction });
  }
  return out;
}

/** Counted trial/case total for display (graded runs prefer `counts.scored` when > 0). */
export function runCountedTotal(run: EvalRun): number {
  return run.isGraded && typeof run.counts.scored === 'number' && run.counts.scored > 0
    ? run.counts.scored
    : run.counts.total;
}

/** Score of `run` on a specific `metric` (`mean ?? passRate`), or null when absent/unscored. */
export function runMetricScore(run: EvalRun, metric: string | null): number | null {
  if (!metric) return null;
  const m = run.metricsByName.get(metric);
  if (!m) return null;
  return m.mean ?? normPercentScore(m.passRate);
}

/** Display score of `run` for Overview/Fleet tables and trends, or null when unscored/all-crashed. */
export function runDisplayScore(run: EvalRun, headlineMetric: string | null): number | null {
  if (run.evalVerdict?.allCrashed) return null;
  const picked = headlineMetric ? run.metricsByName.get(headlineMetric) : undefined;
  const metricMean = picked?.mean ?? null;
  const metricPassRate = picked ? normPercentScore(picked.passRate) : null;
  const ownFirst = run.metrics.find((m) => m.mean !== null || m.passRate !== null);
  const fallbackMean = ownFirst?.mean ?? null;
  const fallbackPassRate = ownFirst ? normPercentScore(ownFirst.passRate) : null;
  const total = runCountedTotal(run);
  const hasBinaryCounts = run.counts.passed + run.counts.failed > 0 || (run.verdict === 'FAIL' && total > 0);

  let score: number | null;
  if (run.isGraded) {
    score =
      metricMean ??
      (headlineMetric ? null : fallbackMean) ??
      run.topScore ??
      (total > 0 && hasBinaryCounts ? run.counts.passed / total : (metricPassRate ?? fallbackPassRate));
    if (score === null) score = fallbackMean ?? fallbackPassRate;
  } else {
    score =
      metricMean ??
      metricPassRate ??
      (total > 0 && hasBinaryCounts ? run.counts.passed / total : null) ??
      fallbackMean ??
      fallbackPassRate ??
      run.topScore;
  }
  return score !== null && Number.isFinite(score) ? score : null;
}

/** Resolve how a run's headline summary score should format from metric metadata (`unit`, `scale`, `direction`) and run grading mode. */
export function evalScoreFormatOf(run: EvalRun, headlineMetric: string | null): EvalScoreFormat {
  const picked = headlineMetric ? run.metricsByName.get(headlineMetric) : undefined;
  const ownFirst = run.metrics.find((m) => m.mean !== null || m.passRate !== null);
  const metric = picked ?? ownFirst;
  const unit = metric?.unit ?? null;
  const scale = metric?.scale ?? null;
  if (unit && unit !== 'percent') {
    return { kind: 'score', unit, scale };
  }
  if (metric?.direction === 'lower') {
    return { kind: 'score', unit, scale };
  }
  if (scale && scale[1] > scale[0] && !hasUnitIntervalScale(scale)) {
    return { kind: 'score', unit, scale };
  }
  const score = runDisplayScore(run, headlineMetric);
  if (score !== null && (score < -SCALE_EPS || score > 1 + SCALE_EPS)) {
    return { kind: 'score', unit, scale };
  }
  if (run.isGraded) {
    const total = runCountedTotal(run);
    const hasBinaryCounts = run.counts.passed + run.counts.failed > 0 || (run.verdict === 'FAIL' && total > 0);
    if ((picked?.mean ?? ownFirst?.mean ?? null) !== null || !hasBinaryCounts) {
      return { kind: 'score', unit, scale };
    }
  }
  return DEFAULT_PERCENT_SCORE_FORMAT;
}

/** Whether `run`'s display score should format as a graded score rather than a binary pass rate. */
export function runEffectiveGraded(run: EvalRun, headlineMetric: string | null): boolean {
  return evalScoreFormatOf(run, headlineMetric).kind === 'score';
}

/** Baseline score on the same metric as `latest`; null when `baseline` was not scored on `headlineMetric`. */
function sameMetricBaselineScore(
  latest: EvalRun,
  baseline: EvalRun | null,
  headlineMetric: string | null,
): number | null {
  if (!baseline) return null;
  if (!headlineMetric) return runDisplayScore(baseline, null);
  return runMetricScore(baseline, headlineMetric);
}

/** Sort order matching CLI `google.agent_eval.verdicts._newest_first`: `created_at` descending, then `run_id`. */
function compareByCreationDesc(a: EvalRun, b: EvalRun): number {
  const ta = a.createdAt || a.at;
  const tb = b.createdAt || b.at;
  const ma = ta ? Date.parse(ta) : NaN;
  const mb = tb ? Date.parse(tb) : NaN;
  if (Number.isFinite(ma) && Number.isFinite(mb) && ma !== mb) return mb - ma;
  return tb.localeCompare(ta) || b.runId.localeCompare(a.runId);
}

/**
 * Summarize an agent's eval runs once for Fleet, Overview, and All-agents surfaces.
 * - Verdict run: newest finished non-control run in range carrying wire `evalVerdict`, ordered by
 *   `created_at` descending then `run_id` (matching CLI `agent_verdict`), else the newest scored
 *   non-control run with verdict `'finished'`.
 * - Score run: the verdict run when present, else the newest scored non-control run, so latest score,
 *   baseline, Compare pair, and Evaluations row always refer to the same run and dataset.
 */
export function agentEvalSummary(
  runs: readonly EvalRun[],
  opts: { sinceMs?: number | null } = {},
): AgentEvalSummary {
  const since = opts.sinceMs ?? null;
  const headlines = datasetHeadlinesOf(runs);
  const displayScoreOf = (run: EvalRun) => runDisplayScore(run, headlines.get(run.dataset.id)?.metric ?? null);
  const allFinished = runs
    .filter((r) => r.finished)
    .sort((a, b) => b.atMs - a.atMs || b.at.localeCompare(a.at));
  const finished = since === null ? allFinished : allFinished.filter((r) => r.atMs === 0 || r.atMs >= since);
  const scored = finished.filter((r) => displayScoreOf(r) !== null || Boolean(r.evalVerdict?.allCrashed));
  const scoredReal = scored.filter((r) => !r.isControl);

  const verdictRun =
    finished
      .filter((r) => !r.isControl && r.evalVerdict !== null)
      .sort(compareByCreationDesc)[0] ?? null;
  const pickedVerdictRun = verdictRun ?? scoredReal[0] ?? null;

  let verdict: EvalVerdictFact | null = null;
  if (pickedVerdictRun) {
    const dsH = headlines.get(pickedVerdictRun.dataset.id) ?? { metric: null, direction: 'higher' as const };
    const ev = pickedVerdictRun.evalVerdict;
    if (!ev) {
      verdict = {
        verdict: 'finished',
        latest: pickedVerdictRun,
        baseline: null,
        missesBar: false,
        headlineMetric: dsH.metric,
        headlineDirection: dsH.direction,
      };
    } else {
      const baseline = ev.baselineRunId ? (runs.find((r) => r.runId === ev.baselineRunId) ?? null) : null;
      const v: EvalVerdict =
        ev.verdict === 'regressed' ? 'regressed' : ev.verdict === 'below_gate' ? 'failing' : 'passing';
      verdict = {
        verdict: v,
        latest: pickedVerdictRun,
        baseline,
        missesBar: ev.verdict === 'below_gate' || ev.verdict === 'regressed',
        headlineMetric: dsH.metric,
        headlineDirection: dsH.direction,
      };
    }
  }

  const scoreRun = verdictRun ?? scoredReal[0] ?? null;
  const scoreDsH = scoreRun ? (headlines.get(scoreRun.dataset.id) ?? { metric: null, direction: 'higher' as const }) : null;
  const headlineMetric = scoreDsH?.metric ?? verdict?.headlineMetric ?? null;
  const headlineDirection = scoreDsH?.direction ?? verdict?.headlineDirection ?? 'higher';
  const score = scoreRun ? runDisplayScore(scoreRun, headlineMetric) : null;
  const scoreFormat = scoreRun ? evalScoreFormatOf(scoreRun, headlineMetric) : DEFAULT_PERCENT_SCORE_FORMAT;
  const graded = scoreFormat.kind === 'score';
  const baselineForScore =
    verdict?.baseline && scoreRun && verdict.baseline.dataset.id === scoreRun.dataset.id ? verdict.baseline : null;
  const baselineScore = scoreRun ? sameMetricBaselineScore(scoreRun, baselineForScore, headlineMetric) : null;

  return {
    headlines,
    finished,
    scored,
    scoredReal,
    verdict,
    scoreRun,
    score,
    headlineMetric,
    headlineDirection,
    graded,
    scoreFormat,
    baselineScore,
    displayScoreOf,
  };
}

/**
 * Derive an agent's eval verdict from already-decoded `EvalRun`s by reading `run.evalVerdict` from the wire.
 * Runs without `eval_verdict` (older CLI or score-only runs) report `'finished'` (no verdict), never a
 * UI-computed regression or gate decision.
 */
export function evalVerdictFromRuns(
  runs: readonly EvalRun[],
  opts: { sinceMs?: number | null } = {},
): EvalVerdictFact | null {
  return agentEvalSummary(runs, opts).verdict;
}

/**
 * The one eval verdict for an agent from `eval-runs-list/v1`, reading the CLI's wire `eval_verdict` directly.
 * Null when the agent has no verdict-bearing or scored non-control run in range.
 */
export function evalVerdictOf(
  doc: EvalRunListDoc | null | undefined,
  opts: { sinceMs?: number | null } = {},
): EvalVerdictFact | null {
  if (!doc) return null;
  return agentEvalSummary(decodeEvalRunsDoc(doc).runs, opts).verdict;
}

/** Why a verdict is what it is, for Status hover copy; null when Passing or Finished (no verdict). */
export function evalVerdictReason(fact: EvalVerdictFact | null): string | null {
  if (!fact || !fact.latest || fact.verdict === 'passing' || fact.verdict === 'finished') return null;
  const latest = fact.latest;
  if (latest.evalVerdict?.allCrashed) {
    const errs = agentErrorsFromCounts(latest.counts);
    if (errs > 0) return accEvalVerdictAllErrored(errs);
  }
  const scoreFmt = evalScoreFormatOf(latest, fact.headlineMetric);
  const fmt = (v: number) => formatEvalSummaryScore(v, scoreFmt);
  if (fact.verdict === 'regressed' && fact.baseline) {
    const baseScore = sameMetricBaselineScore(latest, fact.baseline, fact.headlineMetric) ?? runDisplayScore(fact.baseline, null);
    const curScore = runMetricScore(latest, fact.headlineMetric) ?? runDisplayScore(latest, fact.headlineMetric);
    if (baseScore !== null && curScore !== null) {
      const movedWrongWay = fact.headlineDirection === 'lower' ? curScore > baseScore : curScore < baseScore;
      if (movedWrongWay) {
        return fact.headlineDirection === 'lower'
          ? accEvalVerdictRose(fmt(baseScore), fmt(curScore))
          : accEvalVerdictFell(fmt(baseScore), fmt(curScore));
      }
    }
  }
  return accEvalVerdictUnderBar(
    latest.counts.passed,
    runCountedTotal(latest),
    latest.dataset.caseCount,
    latest.inference.trialsPerCase,
  );
}
