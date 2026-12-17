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

// Pure evaluation run statistics and comparison math over `EvalRun` (no DOM).
// Ported from Substrate Quality so ACC and CLI `eval compare` agree on every number:
// trial classification, per-case and per-run means, the seeded stratified permutation
// test behind score-delta noise bands, and per-case range rules.
import compareRules from '../../hub/contracts/eval-compare-rules.json';
import {
  agentErrorRateFromCounts,
  agentErrorsFromCounts,
  runJobId,
  type EvalRun,
  type EvalRunMetric,
  type TrialCandidate,
  type TrialRecord,
} from './evalRunModel.ts';

// Shared with CLI `eval/_compare.py` via `schemas/eval-compare-rules.json`.
export const INFRA_EXCEPTIONS = new Set<string>([...compareRules.infra_exceptions.rig, ...compareRules.infra_exceptions.verifier]);

const DEFAULT_HEADLINE = 'reward';
export const AGENT_ERROR_METRIC = compareRules.agent_errors.name;
export const AGENT_ERROR_UNIT = compareRules.agent_errors.unit;
const AGENT_ERROR_SHOW_WHEN_NONZERO = compareRules.agent_errors.show_when_nonzero;
const AGENT_ERROR_ALL_CRASH_IS_WORSE = compareRules.agent_errors.all_crash_vs_clean_is_worse;
export const P_ITERATIONS = compareRules.permutation.iterations;
export const P_SEED = compareRules.permutation.seed;
/** p below this is beyond noise. */
export const NOISE_P = compareRules.permutation.alpha;
/** Shared with CLI `eval compare`: 5-sigma sequential stopping gate and checkpoints for suites with >= 20 shared cases. */
export const P_EARLY_STOP_MIN_STRATA = compareRules.permutation.early_stop_min_strata;
export const P_EARLY_STOP_CHECKPOINTS: readonly number[] = compareRules.permutation.early_stop_checkpoints;
const P_EARLY_STOP_SIGMA = compareRules.permutation.early_stop_sigma;
/** A grey per-case change at least this large gets the ≈ mark: the trials' spread explains it. */
export const LARGE_CHANGE = 0.1;
const TIE = compareRules.permutation.tie;

export type TrialKind = 'ok' | 'agent' | 'infra' | 'excluded';

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const numbers = (xs: (number | null | undefined)[]) => xs.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
const diff = (a: number | null, b: number | null) => (typeof a === 'number' && typeof b === 'number' ? a - b : null);

// ── Runs ────────────────────────────────────────────────────────────────────

/** Whether the run's trials still have to be loaded (its row came from the run list alone). */
export const needsTrials = (r: EvalRun) => !r.trials.length && r.hasCounts && r.counts.total > 0;

/** Trials scheduled per case, from `inference.trials_per_case` or loaded per-case trials. */
export function trialsPerCaseOf(r: EvalRun): number | null {
  if (typeof r.inference.trialsPerCase === 'number' && r.inference.trialsPerCase >= 1) return r.inference.trialsPerCase;
  if (r.cases.size > 0) {
    let max = 1;
    for (const ts of r.cases.values()) if (ts.length > max) max = ts.length;
    return max;
  }
  return null;
}

/** Distinct evaluation cases for this run (not multiplied by `trials_per_case`), or null when unknowable. */
export function caseCountOf(r: EvalRun): number | null {
  if (r.cases.size > 0) return r.cases.size;
  if (typeof r.dataset.caseCount === 'number' && r.dataset.caseCount >= 0) return r.dataset.caseCount;
  const counts = r.hasCounts ? r.counts : null;
  const trials = r.inference.trialsPerCase;
  if (typeof trials === 'number' && trials >= 1 && counts) {
    if (typeof counts.scheduled === 'number' && counts.scheduled >= 0 && counts.scheduled % trials === 0) {
      return counts.scheduled / trials;
    }
    if (trials === 1) return counts.total;
    return null;
  }
  return counts ? counts.total : null;
}

/** True when the run executes more than one trial per case. */
export function isMultiTrial(r: EvalRun): boolean {
  const trials = trialsPerCaseOf(r);
  if (trials !== null && trials > 1) return true;
  const cases = caseCountOf(r);
  const total = r.trials.length || (r.hasCounts ? r.counts.total : 0);
  return cases !== null && total > cases;
}

/** Tie-break key for sorting runs with identical start timestamps. */
const runSortKey = runJobId;

/** How a trial counts: an exclusion wins, then Harbor's exception type decides who to blame. */
export function classify(trial: TrialRecord): TrialKind {
  if (trial.excluded) return 'excluded';
  if (!trial.exception) return 'ok';
  return INFRA_EXCEPTIONS.has(trial.exception) ? 'infra' : 'agent';
}

function trialValue(trial: TrialRecord, kind: TrialKind, criterion: string): number | null {
  if (kind !== 'ok' && kind !== 'agent') return null;
  // One rule everywhere: an unscored trial has no score (null), never an imputed 0.
  const rewarded = trial.rewards?.[criterion];
  return typeof rewarded === 'number' ? rewarded : null;
}

export interface TrialRow {
  trial: TrialRecord;
  kind: TrialKind;
  value: number | null;
}

interface KindCounts {
  ok: number;
  agent: number;
  infra: number;
  excluded: number;
}

export interface CaseStats {
  case: string;
  rows: TrialRow[];
  values: number[];
  counts: KindCounts;
  total: number;
  n: number;
  mean: number | null;
  min: number | null;
  max: number | null;
  cost: number | null;
  seconds: number | null;
}

const billed = (rows: TrialRow[]) => rows.filter((r) => r.kind === 'ok' || r.kind === 'agent').map((r) => r.trial);

export function caseStats(run: EvalRun, name: string, criterion: string): CaseStats {
  const trials = run.cases.get(name) ?? [];
  const counts: KindCounts = { ok: 0, agent: 0, infra: 0, excluded: 0 };
  const rows = trials.map((trial) => {
    const kind = classify(trial);
    counts[kind] += 1;
    return { trial, kind, value: trialValue(trial, kind, criterion) };
  });
  const values = numbers(rows.map((r) => r.value));
  const paid = billed(rows);
  const costs = numbers(paid.map((t) => t.cost_usd));
  const secs = numbers(paid.map((t) => t.agent_seconds));
  const completed = counts.ok;
  return {
    case: name,
    rows,
    values,
    counts,
    total: trials.length,
    n: values.length,
    mean: mean(values),
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    cost: costs.length && completed ? sum(costs) / completed : null,
    seconds: secs.length && completed ? sum(secs) / completed : null,
  };
}

export interface RunStats {
  cases: Map<string, CaseStats>;
  /** The mean over cases of each case's mean over scored trials. */
  score: number | null;
  scoredCases: number;
  counts: KindCounts;
  total: number;
  values: number[];
  cost: { avg: number | null; sum: number };
  seconds: { avg: number | null; sum: number };
}

export interface PerTrialUsage {
  /** Completed (non-errored, non-infra) trials denominator. */
  completed: number;
  cost: { avg: number | null; sum: number };
  seconds: { avg: number | null; sum: number };
  tokens: { input: number; output: number } | null;
}

/**
 * Completed (non-errored, non-infra) trial count for per-trial usage averages: only `ok` trials count, so a
 * partially crashing run does not look artificially cheaper or faster (crashes are reported separately under Agent
 * errors). While a Harbor run is RUNNING with `scored` unset, uses completed non-errored timed trials so far.
 */
export function completedTrialsOf(r: EvalRun): number {
  if (r.trials.length > 0) {
    let n = 0;
    for (const t of r.trials) if (classify(t) === 'ok') n += 1;
    return n;
  }
  const c = r.hasCounts ? r.counts : null;
  const ok = c ? c.passed + c.failed + (c.scored ?? 0) : 0;
  const agent = agentErrorsFromCounts(c);
  const timed = typeof r.usage.timedTrials === 'number' && r.usage.timedTrials > 0 ? r.usage.timedTrials : 0;
  // While RUNNING (or stopped before completion), Harbor can leave `scored` unset while timed trials have already
  // finished; subtract known agent errors from `timed_trials` so crashed trials do not dilute per-trial averages.
  if (!r.finished) return Math.max(ok, timed - agent);
  if (ok > 0) return ok;
  if (agent > 0) return 0;
  if (timed > 0) return timed;
  if (!c) return 0;
  const scheduled = c.scheduled ?? c.total;
  return Math.max(0, scheduled - (c.infra_excluded ?? 0));
}

/**
 * Single owner of per-trial usage averages (`Cost / trial`, `Time / trial`, `Tokens / trial`) and totals across Runs
 * table, Key metrics, Run detail, and Compare. Sums usage across `ok` and `agent` trials (so totals include what
 * crashed trials spent and match the run summary) and divides by `completedTrialsOf(r)` so list-only and trial-loaded
 * views agree identically without diluting per-trial averages across crashes.
 */
export function perTrialUsageOf(r: EvalRun): PerTrialUsage {
  const completed = completedTrialsOf(r);
  if (r.trials.length > 0) {
    const paid = r.trials.filter((t) => {
      const k = classify(t);
      return k === 'ok' || k === 'agent';
    });
    const costs = numbers(paid.map((t) => t.cost_usd));
    const secs = numbers(paid.map((t) => t.agent_seconds));
    const withTokens = paid.filter((t) => t.tokens);
    const costSum = costs.length ? sum(costs) : 0;
    const secSum = secs.length ? sum(secs) : 0;
    const tok =
      withTokens.length && completed
        ? {
            input: withTokens.reduce((n, t) => n + t.tokens!.input, 0) / completed,
            output: withTokens.reduce((n, t) => n + t.tokens!.output, 0) / completed,
          }
        : null;
    return {
      completed,
      cost: { avg: costs.length && completed ? costSum / completed : null, sum: costSum },
      seconds: { avg: secs.length && completed ? secSum / completed : null, sum: secSum },
      tokens: tok,
    };
  }
  const cost = typeof r.usage.costUsd === 'number' ? r.usage.costUsd : null;
  const dur = typeof r.usage.durationSeconds === 'number' ? r.usage.durationSeconds : null;
  const hasTokens = typeof r.usage.inputTokens === 'number' && typeof r.usage.outputTokens === 'number';
  return {
    completed,
    cost: { avg: cost !== null && completed ? cost / completed : null, sum: cost ?? 0 },
    seconds: { avg: dur !== null && completed ? dur / completed : null, sum: dur ?? 0 },
    tokens:
      hasTokens && completed
        ? { input: r.usage.inputTokens! / completed, output: r.usage.outputTokens! / completed }
        : null,
  };
}

export function runStats(run: EvalRun, criterion: string): RunStats {
  if (!run.trials.length) return summaryStats(run, criterion);
  const cases = new Map([...run.cases.keys()].map((name) => [name, caseStats(run, name, criterion)]));
  const scored = [...cases.values()].filter((c) => c.n > 0);
  const counts: KindCounts = { ok: 0, agent: 0, infra: 0, excluded: 0 };
  for (const c of cases.values()) for (const k of Object.keys(counts) as TrialKind[]) counts[k] += c.counts[k];
  const usage = perTrialUsageOf(run);
  const values = scored.flatMap((c) => c.values);
  return {
    cases,
    score: mean(values),
    scoredCases: scored.length,
    counts,
    total: run.trials.length,
    values,
    cost: usage.cost,
    seconds: usage.seconds,
  };
}

/** A run's numbers from its list summary: no cases, so no per-case spread or significance. */
function summaryStats(run: EvalRun, criterion: string): RunStats {
  const c = run.counts;
  const counts: KindCounts = {
    ok: c.passed + c.failed + (c.scored ?? 0),
    agent: agentErrorsFromCounts(c),
    infra: c.infra_excluded,
    excluded: 0,
  };
  const usage = perTrialUsageOf(run);
  return {
    cases: new Map(),
    score: run.metricsByName.get(criterion)?.mean ?? null,
    scoredCases: 0,
    counts,
    total: run.hasCounts ? c.total : 0,
    values: [],
    cost: usage.cost,
    seconds: usage.seconds,
  };
}

// ── The permutation test: Python's Mersenne Twister, so a seed shuffles as random.Random does ─

const N = 624;
const M = 397;

export class PyRandom {
  private mt = new Uint32Array(N);
  private index = N;

  constructor(seed: number) {
    this.initByArray([seed >>> 0]);
  }

  private initByArray(key: number[]) {
    const mt = this.mt;
    mt[0] = 19650218;
    for (let i = 1; i < N; i++) mt[i] = (Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i) >>> 0;
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k--) {
      mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) + key[j] + j) >>> 0;
      i++;
      j++;
      if (i >= N) {
        mt[0] = mt[N - 1];
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k--) {
      mt[i] = ((mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) - i) >>> 0;
      i++;
      if (i >= N) {
        mt[0] = mt[N - 1];
        i = 1;
      }
    }
    mt[0] = 0x80000000;
    this.index = N;
  }

  uint32() {
    const mt = this.mt;
    if (this.index >= N) {
      for (let k = 0; k < N; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % N] & 0x7fffffff);
        mt[k] = mt[(k + M) % N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.index = 0;
    }
    let y = mt[this.index++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  random() {
    const a = this.uint32() >>> 5;
    const b = this.uint32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** random._randbelow_with_getrandbits. */
  below(n: number) {
    const bits = 32 - Math.clz32(n);
    let r = this.uint32() >>> (32 - bits);
    while (r >= n) r = this.uint32() >>> (32 - bits);
    return r;
  }

  shuffle<T>(list: T[]) {
    for (let i = list.length - 1; i >= 1; i--) {
      const j = this.below(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
}

/**
 * Stratified permutation test: two-sided, relabelling the arms within each case (the arms are unpaired, so the
 * case is the pairing). `strata`: [[baselineValues, candidateValues], ...]. Null when no case has both arms.
 * Matches CLI `eval compare` (`cmd_compare.py:_stratified_permutation_p`): uses `(S - B) / nc - B / nb` per pool
 * and 5-sigma sequential stopping at `P_EARLY_STOP_CHECKPOINTS` for suites with `>= 20` shared cases.
 */
export function stratifiedPermutationP(
  strata: [number[], number[]][],
  iterations = P_ITERATIONS,
  seed = P_SEED,
  earlyStop = true,
): number | null {
  const pools: { pool: number[]; nBase: number; nCand: number; totalSum: number }[] = [];
  let observedSum = 0;
  for (const [b, c] of strata) {
    if (!b.length || !c.length) continue;
    const pool = [...b, ...c];
    const nBase = b.length;
    const nCand = c.length;
    let totalSum = 0;
    for (let k = 0; k < pool.length; k++) totalSum += pool[k];
    let bSum = 0;
    for (let k = 0; k < nBase; k++) bSum += b[k];
    let cSum = 0;
    for (let k = 0; k < nCand; k++) cSum += c[k];
    observedSum += cSum / nCand - bSum / nBase;
    pools.push({ pool, nBase, nCand, totalSum });
  }
  const nPools = pools.length;
  if (!nPools) return null;
  const observed = observedSum / nPools;
  if (Math.abs(observed) <= TIE) return 1.0;

  const rng = new PyRandom(seed);
  const thr = Math.abs(observed) - TIE;
  let hits = 0;
  const checkpoints = earlyStop && nPools >= P_EARLY_STOP_MIN_STRATA && iterations > 500 ? P_EARLY_STOP_CHECKPOINTS : [];
  let cpIdx = 0;

  for (let step = 1; step <= iterations; step++) {
    let total = 0;
    for (let p = 0; p < nPools; p++) {
      const { pool, nBase, nCand, totalSum } = pools[p];
      rng.shuffle(pool);
      let bSum = 0;
      for (let k = 0; k < nBase; k++) bSum += pool[k];
      total += (totalSum - bSum) / nCand - bSum / nBase;
    }
    if (Math.abs(total / nPools) >= thr) hits += 1;
    if (cpIdx < checkpoints.length && step === checkpoints[cpIdx]) {
      cpIdx += 1;
      const pHat = (hits + 1) / (step + 1);
      const margin = P_EARLY_STOP_SIGMA * Math.sqrt((NOISE_P * (1 - NOISE_P)) / step);
      if (pHat > NOISE_P + margin || pHat < NOISE_P - margin) return pHat;
    }
  }
  return (hits + 1) / (iterations + 1);
}

// ── A candidate against the baseline ────────────────────────────────────────

// Python's str ordering: the stratum order decides the shuffles, so it matches the reference implementation.
const byCodePoint = (a: string, b: string) => {
  const [x, y] = [Array.from(a), Array.from(b)];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i].codePointAt(0)! - y[i].codePointAt(0)!;
  return x.length - y.length;
};

// Two-sided 95% t quantiles for 1..30 degrees of freedom; 2.0 beyond.
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];

/** 95% t-interval of the mean of per-case changes (the case is the pair); null under two cases. */
export function pairedInterval(xs: number[]): [number, number] | null {
  const n = xs.length;
  if (n < 2) return null;
  const m = mean(xs)!;
  const half = (T95[n - 2] ?? 2.0) * Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n);
  return [m - half, m + half];
}

interface CaseDelta {
  delta: number;
  cost: number | null;
  seconds: number | null;
}

export interface Comparison {
  /** Mean change over the cases both scored. */
  delta: number | null;
  /** Baseline and candidate means over `shared` scored cases (`candMean - baseMean === delta`). */
  baseMean: number | null;
  candMean: number | null;
  /** Null when no case is shared; a number otherwise. */
  p: number | null;
  /** 95% interval of `delta` and of `cost` over the shared cases. */
  deltaCi: [number, number] | null;
  costCi: [number, number] | null;
  better: number;
  worse: number;
  same: number;
  shared: string[];
  perCase: Map<string, CaseDelta>;
  missingInBaseline: string[];
  missingInCandidate: string[];
  cost: number | null;
  seconds: number | null;
}

export function compare(base: RunStats, cand: RunStats, iterations = P_ITERATIONS): Comparison {
  const shared: string[] = [];
  const missingInBaseline: string[] = [];
  const missingInCandidate: string[] = [];
  for (const [name, b] of base.cases) {
    const c = cand.cases.get(name);
    if (b.n > 0 && c && c.n > 0) shared.push(name);
    else if (b.n > 0) missingInCandidate.push(name);
  }
  for (const [name, c] of cand.cases) if (c.n > 0 && !(base.cases.get(name)?.n ?? 0)) missingInBaseline.push(name);
  shared.sort(byCodePoint);
  const perCase = new Map<string, CaseDelta>();
  let better = 0;
  let worse = 0;
  let same = 0;
  for (const name of shared) {
    const b = base.cases.get(name)!;
    const c = cand.cases.get(name)!;
    const delta = c.mean! - b.mean!;
    perCase.set(name, { delta, cost: diff(c.cost, b.cost), seconds: diff(c.seconds, b.seconds) });
    if (delta > TIE) better += 1;
    else if (delta < -TIE) worse += 1;
    else same += 1;
  }
  const average = (key: keyof CaseDelta) => mean(numbers([...perCase.values()].map((x) => x[key])));
  const baseMean = shared.length ? mean(shared.map((n) => base.cases.get(n)!.mean!)) : null;
  const candMean = shared.length ? mean(shared.map((n) => cand.cases.get(n)!.mean!)) : null;
  const strata = shared.map((n) => [base.cases.get(n)!.values, cand.cases.get(n)!.values] as [number[], number[]]);
  return {
    delta: perCase.size ? average('delta') : null,
    baseMean,
    candMean,
    p: strata.length ? stratifiedPermutationP(strata, iterations) : null,
    deltaCi: pairedInterval([...perCase.values()].map((x) => x.delta)),
    costCi: pairedInterval(numbers([...perCase.values()].map((x) => x.cost))),
    better,
    worse,
    same,
    shared,
    perCase,
    missingInBaseline,
    missingInCandidate,
    cost: average('cost'),
    seconds: average('seconds'),
  };
}

/** A per-case change is coloured only when the candidate's trials all beat, or all trail, the baseline's: no test on a handful of trials. */
export function rangeVerdict(base: CaseStats | undefined, cand: CaseStats | undefined): 'up' | 'down' | null {
  if (!base || !cand || !base.n || !cand.n) return null;
  if (cand.min! > base.max!) return 'up';
  if (cand.max! < base.min!) return 'down';
  return null;
}

// ── Chips and the noise badge ──────────────────────────────────────────────

export type ChipState = 'up' | 'down' | 'noise' | 'none';

/** A change for a chip: two decimals, a real minus; coloured (up / down) only when `significant`. A change that rounds to zero is ±0. */
export function chipOf(change: number | null | undefined, significant: boolean, digits = 2): { state: ChipState; text: string } {
  if (typeof change !== 'number') return { state: 'none', text: '–' };
  const body = Math.abs(change).toFixed(digits);
  if (Number(body) === 0) return { state: 'noise', text: '±0' };
  const sign = change < 0 ? '−' : '+';
  const formatted = Number(body).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (!significant) return { state: 'noise', text: `${sign}${formatted}` };
  return { state: change < 0 ? 'down' : 'up', text: `${sign}${formatted}` };
}

export type Significance = 'significant' | 'noise' | 'none';

/** The noise badge's reading of p: beyond noise below 0.05, within it otherwise, nothing to test without a shared case. */
export const significance = (p: number | null): Significance => (typeof p !== 'number' ? 'none' : p < NOISE_P ? 'significant' : 'noise');

export const formatP = (p: number | null) => (typeof p !== 'number' ? '–' : p < 0.001 ? '<0.001' : p.toFixed(3));

/** A = the baseline, then the rest in the order shown. */
export const monogram = (index: number) => String.fromCharCode(65 + index);

// ── Datasets, criteria, names ───────────────────────────────────────────────

/** Minimal run shape needed by the one shared metric-ranking rule. */
export interface HeadlineRunInput {
  /** ISO start or completion timestamp for finding the dataset's newest run. */
  started?: string | null;
  /** Tie-breaker when timestamps match (e.g. job or run id). */
  tieKey?: string;
  /** Declared metric names in eval-config (`grading.metrics[]`) order. */
  metricOrder?: readonly string[] | null;
  /** Scored metric names (or per-metric scored trial counts). */
  scoredMetrics: readonly string[] | ReadonlyMap<string, number>;
  /** Unfinished runs lose to finished ones when selecting the dataset's newest run. */
  finished?: boolean;
  /** Control runs (`nop`, `oracle`, `control`) lose to real runs when selecting the newest run. */
  isControl?: boolean;
}

function newestOrderRun(runs: readonly HeadlineRunInput[], scoredKeys: ReadonlySet<string>): readonly string[] {
  const candidates = runs.filter((r) => r.metricOrder?.some((m) => scoredKeys.has(m)));
  if (!candidates.length) return [];
  const realFinished = candidates.filter((r) => r.finished !== false && !r.isControl);
  const realAny = candidates.filter((r) => !r.isControl);
  const pool = realFinished.length ? realFinished : realAny.length ? realAny : candidates;
  const tsOf = (r: HeadlineRunInput) => {
    const t = r.started ? Date.parse(r.started) : NaN;
    return Number.isFinite(t) ? t : -Infinity;
  };
  const newest = [...pool].sort(
    (a, b) =>
      tsOf(b) - tsOf(a) ||
      String(b.started ?? '').localeCompare(String(a.started ?? '')) ||
      String(b.tieKey ?? '').localeCompare(String(a.tieKey ?? ''), undefined, { numeric: true }),
  )[0];
  return newest?.metricOrder ?? [];
}

/**
 * The one metric ranking rule shared across All runs, Compare, Datasets, Overview, Home and Fleet:
 * 1. `reward` when present (Harbor),
 * 2. the dataset's newest run's declared `grading.metrics[]` order,
 * 3. otherwise the metric scored most often, ties alphabetical.
 */
export function rankMetrics(runs: readonly HeadlineRunInput[]): string[] {
  const count = new Map<string, number>();
  for (const r of runs) {
    if (r.scoredMetrics instanceof Map) {
      for (const [k, n] of r.scoredMetrics) count.set(k, (count.get(k) ?? 0) + n);
    } else {
      for (const k of r.scoredMetrics as readonly string[]) count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  if (!count.size) return [];
  const scoredKeys = new Set(count.keys());
  const newestOrder = newestOrderRun(runs, scoredKeys);
  const rank = new Map<string, number>();
  let pos = 0;
  if (scoredKeys.has(DEFAULT_HEADLINE)) rank.set(DEFAULT_HEADLINE, pos++);
  for (const name of newestOrder) {
    if (scoredKeys.has(name) && !rank.has(name)) rank.set(name, pos++);
  }
  return [...scoredKeys].sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined || rb !== undefined) {
      if (ra !== undefined && rb !== undefined) return ra - rb;
      return ra !== undefined ? -1 : 1;
    }
    return count.get(b)! - count.get(a)! || a.localeCompare(b);
  });
}

/** Metrics of some runs, ranked by the one shared headline rule (`rankMetrics`). */
export function criteriaOf(runs: readonly EvalRun[]): string[] {
  return rankMetrics(
    runs.map((r) => {
      const scored = new Map<string, number>();
      if (r.trials.length) {
        for (const t of r.trials) for (const k of Object.keys(t.rewards ?? {})) scored.set(k, (scored.get(k) ?? 0) + 1);
      } else {
        for (const m of r.metrics) if (m.mean !== null) scored.set(m.name, 1);
      }
      return {
        started: r.started,
        tieKey: runSortKey(r),
        metricOrder: r.metrics.map((m) => m.name),
        scoredMetrics: scored,
        finished: r.finished,
        isControl: r.isControl,
      };
    }),
  );
}

export const headlineOf = (criteria: string[], wanted?: string | null) =>
  wanted && criteria.includes(wanted) ? wanted : criteria.includes(DEFAULT_HEADLINE) ? DEFAULT_HEADLINE : criteria[0] ?? DEFAULT_HEADLINE;

/**
 * Whether a finished run is eligible to be ranked/labeled "Best" on a dataset: must have at least one completed (`ok`)
 * trial and either a PASS verdict or no failing/inconclusive verdict (unthresholded / Harbor runs).
 */
export function isBestEligible(run: EvalRun, s: Pick<RunStats, 'counts'>): boolean {
  if (!run.finished) return false;
  if (run.verdict === 'FAIL' || run.verdict === 'INCONCLUSIVE') return false;
  return s.counts.ok > 0;
}

/**
 * Ranks runs by the active headline metric: eligible (passing / error-free) runs first, then failing/errored runs,
 * ordered best first in `direction` (`higher` or `lower`); runs without a score on `headline` always last, ties
 * keeping the input order (newest first).
 */
export function rankByHeadline(
  runs: readonly EvalRun[],
  stats: EvalRunModel['stats'],
  headline: string,
  direction: MetricDirection,
): EvalRun[] {
  const lowerBetter = direction === 'lower';
  const index = new Map(runs.map((r, i) => [r, i]));
  return [...runs].sort((a, b) => {
    const aRunning = !a.finished && !a.stopped;
    const bRunning = !b.finished && !b.stopped;
    if (aRunning !== bRunning) return aRunning ? -1 : 1;
    if (aRunning && bRunning) return index.get(a)! - index.get(b)!;
    const sta = stats(a, headline);
    const stb = stats(b, headline);
    const sa = sta.score;
    const sb = stb.score;
    const aMissing = typeof sa !== 'number' || Number.isNaN(sa);
    const bMissing = typeof sb !== 'number' || Number.isNaN(sb);
    if (aMissing || bMissing) return aMissing && bMissing ? index.get(a)! - index.get(b)! : aMissing ? 1 : -1;
    const aOk = isBestEligible(a, sta);
    const bOk = isBestEligible(b, stb);
    if (aOk !== bOk) return aOk ? -1 : 1;
    const diff = lowerBetter ? sa - sb : sb - sa;
    return Math.abs(diff) > 1e-12 ? diff : index.get(a)! - index.get(b)!;
  });
}

/** The flagged baseline of a dataset, else the oldest run (chronological progression), else the first. */
export function defaultBaseline(runs: readonly EvalRun[]): EvalRun {
  const flagged = runs.find((r) => r.candidate.baseline);
  if (flagged) return flagged;
  let oldest: EvalRun | null = null;
  let oldestTime = Infinity;
  for (const r of runs) {
    const t = r.started ? Date.parse(r.started) : NaN;
    if (Number.isFinite(t) && t < oldestTime) {
      oldestTime = t;
      oldest = r;
    }
  }
  return oldest ?? runs[0];
}

export interface DatasetGroup {
  dataset: string;
  /** Declared human-readable dataset name (`dataset.name`) when present, else `dataset`. */
  datasetName: string;
  runs: EvalRun[];
  criteria: string[];
  cases: string[];
}

/** Declared human-readable dataset name for one run, falling back to its dataset id. */
export const datasetLabelOf = (r: EvalRun) => r.dataset.name || r.dataset.id;

/** Each dataset's runs, newest first, with its criteria and cases. Datasets are ordered most recently active first. */
function groupDatasets(runs: readonly EvalRun[]): DatasetGroup[] {
  const sets = new Map<string, EvalRun[]>();
  for (const r of runs) {
    const list = sets.get(r.dataset.id);
    if (list) list.push(r);
    else sets.set(r.dataset.id, [r]);
  }
  const latestOf = (list: EvalRun[]) => {
    let max = -Infinity;
    for (const r of list) {
      const t = r.started ? Date.parse(r.started) : NaN;
      if (Number.isFinite(t) && t > max) max = t;
    }
    return max;
  };
  return [...sets.entries()]
    .map(([dataset, list]) => {
      const sorted = [...list].sort(
        (a, b) =>
          String(b.started).localeCompare(String(a.started)) ||
          runSortKey(b).localeCompare(runSortKey(a), undefined, { numeric: true }),
      );
      const datasetName = sorted.find((r) => r.dataset.name && r.dataset.name !== r.dataset.id)?.dataset.name ?? dataset;
      return {
        dataset,
        datasetName,
        runs: sorted,
        criteria: criteriaOf(list),
        cases: [...new Set(list.flatMap((r) => [...r.cases.keys()]))].sort(),
      };
    })
    .sort((a, b) => {
      const la = latestOf(a.runs);
      const lb = latestOf(b.runs);
      if (lb !== la) return lb > la ? 1 : -1;
      if (b.runs.length !== a.runs.length) return b.runs.length - a.runs.length;
      return a.dataset.localeCompare(b.dataset);
    });
}

/** A candidate's harness, then its model when it has one: what the progress chart groups a climb by. */
export const candidateLabel = (c: TrialCandidate) => (c.model ? `${c.harness} / ${c.model}` : c.harness);

/** The one name every screen gives a run: its candidate name, else harness and model. */
export const runName = (r: EvalRun) => r.candidate.name ?? candidateLabel(r.candidate);

/**
 * Structured Compare column header title and optional muted disambiguator caption.
 *
 * - Runs whose base name echoes the dataset name (`agents-cli` runs setting `display_name = dataset.display_name`)
 *   display their job/run identifier directly instead of repeating `<dataset> (<runId>)` on every column.
 * - Distinct named/Harbor runs whose candidate names collide across jobs display the candidate name on the title line
 *   and the disambiguating job/run identifier on a separate muted caption below it.
 */
export function compareRunHeader(r: EvalRun): { title: string; subtitle: string | null } {
  const base = r.baseName ?? runName(r);
  const trimmed = base.trim();
  const key = runSortKey(r);
  const echoesName = (raw: string | undefined) => {
    const ds = raw?.trim();
    return Boolean(ds && (trimmed === ds || (key && trimmed === `${ds} (${key})`)));
  };
  if (echoesName(r.dataset.name) || echoesName(r.dataset.id)) {
    return { title: key, subtitle: null };
  }
  if (r.disambiguator) {
    return { title: base, subtitle: r.disambiguator };
  }
  return { title: base, subtitle: null };
}

/** Single-line candidate/run display label: avoids `<dataset> (<run_id>)` echo when `display_name` mirrors dataset. */
export function runDisplayName(r: EvalRun): string {
  const { title, subtitle } = compareRunHeader(r);
  return subtitle ? `${title} (${subtitle})` : title;
}

const PREFERRED_RUN_LABEL_KEYS = ['stage', 'version', 'variant', 'tag', 'name', 'label'] as const;
const OPAQUE_LABEL_HASH_RE = /^(?:sha256:)?[0-9a-f]{8,}$/i;

/**
 * Picks one short, human-readable label value per run when peer runs share the same base candidate/display name
 * (e.g. `labels.stage = "v8"`), ignoring constant keys (e.g. shared dataset `fingerprint`) and opaque hashes.
 */
export function varyingRunLabelsOf(runs: readonly EvalRun[]): Map<string, string> {
  const out = new Map<string, string>();
  if (runs.length < 2) return out;
  const rawBaseOf = (r: EvalRun): string => (r.baseName ?? runName(r)).trim();
  const baseCounts = new Map<string, number>();
  for (const r of runs) {
    const base = rawBaseOf(r);
    baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1);
  }
  const colliding = runs.filter((r) => (baseCounts.get(rawBaseOf(r)) ?? 0) > 1);
  if (colliding.length < 2) return out;

  const valuesByKey = new Map<string, Set<string>>();
  for (const r of colliding) {
    for (const { key, value } of r.userLabels) {
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > 24 || OPAQUE_LABEL_HASH_RE.test(trimmed)) continue;
      let set = valuesByKey.get(key);
      if (!set) {
        set = new Set<string>();
        valuesByKey.set(key, set);
      }
      set.add(trimmed);
    }
  }
  const varyingKeys = [...valuesByKey.entries()]
    .filter(([, vals]) => vals.size > 1)
    .map(([key]) => key);
  if (!varyingKeys.length) return out;

  varyingKeys.sort((a, b) => {
    const ai = PREFERRED_RUN_LABEL_KEYS.indexOf(a.toLowerCase() as (typeof PREFERRED_RUN_LABEL_KEYS)[number]);
    const bi = PREFERRED_RUN_LABEL_KEYS.indexOf(b.toLowerCase() as (typeof PREFERRED_RUN_LABEL_KEYS)[number]);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return a.localeCompare(b);
  });

  const chosenKey = varyingKeys[0];
  for (const r of colliding) {
    const match = r.userLabels.find((l) => l.key === chosenKey);
    const val = match?.value.trim();
    if (val && val.length <= 24 && !OPAQUE_LABEL_HASH_RE.test(val)) {
      out.set(r.runId, val);
    }
  }
  return out;
}

/** Prepends a varying short run label (such as `v8`) before the run's title when not already included. */
export function runLabelledName(r: EvalRun, varyingLabel?: string | null): string {
  const { title, subtitle } = compareRunHeader(r);
  const tag = varyingLabel?.trim();
  if (!tag || title.includes(tag)) return subtitle ? `${title} (${subtitle})` : title;
  return `${tag}, ${title}`;
}

export interface CompareRunChipLabel {
  /** Compact primary text shown in Compare pills, legend items, and multi-run matrix headers. */
  readonly text: string;
  /** Optional non-truncating disambiguator suffix when runs share an explicit candidate name. */
  readonly disambiguator: string | null;
  /** Full human-readable run label for tooltips and accessible names. */
  readonly full: string;
}

const COMPACT_ID_MAX = 14;
const COMPACT_TAIL_MAX = 20;

/**
 * Shortens long run/job identifiers (>14 chars) across compared peers so narrow chips and matrix column headers
 * keep the distinguishing portion visible instead of truncating it off (the full label stays in `full` for tooltips).
 */
function shortDisambiguator(id: string, peerIds: readonly string[]): string {
  if (id.length <= COMPACT_ID_MAX) return id;
  const others = peerIds.filter((p) => p !== id);
  if (others.length > 0) {
    const all = [id, ...others];
    let prefixLen = 0;
    const minLen = Math.min(...all.map((s) => s.length));
    for (let i = 0; i < minLen; i++) {
      const ch = all[0]![i];
      if (!all.every((s) => s[i] === ch)) break;
      if (ch === '-' || ch === '_' || ch === '/' || ch === '.') prefixLen = i + 1;
    }
    if (prefixLen > 0) {
      const tail = id.slice(prefixLen);
      if (tail.length > 0 && tail.length + 1 <= COMPACT_TAIL_MAX) {
        return `\u2026${tail}`;
      }
      if (tail.length > 0) {
        const parts = tail.split(/(?=[-_/.])/);
        for (let k = parts.length - 1; k >= 0; k--) {
          const cand = parts.slice(k).join('').replace(/^[-_/.]/, '');
          if (cand.length < 4 || cand.length + 1 > COMPACT_ID_MAX) continue;
          if (others.every((o) => !o.endsWith(cand))) return `\u2026${cand}`;
        }
        // Difference lies near the start of `tail` (e.g. different dates with identical trailing tokens).
        const lead = tail.slice(0, COMPACT_ID_MAX - 6);
        const end = tail.slice(-4);
        return `\u2026${lead}\u2026${end}`;
      }
    }
  }
  return `${id.slice(0, 4)}\u2026${id.slice(-(COMPACT_ID_MAX - 5))}`;
}

/**
 * Compact, non-colliding label for a run inside Compare pills, legend items, and multi-run matrix headers.
 *
 * - Dataset-echo runs already resolve to their job/run identifier via `compareRunHeader`, shortening long shared
 *   prefixes across peers when needed.
 * - When no other run in `peers` shares this run's base title, omits the dataset-level disambiguator suffix.
 * - Auto-generated `harness / model` labels that collide across `peers` display their compact disambiguator directly
 *   so narrow slots never truncate to identical prefixes, keeping the full label for tooltips.
 * - Colliding explicit candidate names keep the candidate name plus a compact `disambiguator` suffix.
 */
export function compareRunChipLabel(r: EvalRun, peers?: readonly EvalRun[]): CompareRunChipLabel {
  const { title, subtitle } = compareRunHeader(r);
  const full = runDisplayName(r);
  if (!subtitle) {
    const key = runSortKey(r);
    if (peers && peers.length > 1 && key && title === key && title.length > COMPACT_ID_MAX) {
      const peerKeys = peers.map((p) => compareRunHeader(p).title);
      return { text: shortDisambiguator(title, peerKeys), disambiguator: null, full };
    }
    return { text: title, disambiguator: null, full };
  }
  const collidingPeers = peers ? peers.filter((p) => compareRunHeader(p).title === title) : [];
  if (peers && collidingPeers.length <= 1) {
    return { text: title, disambiguator: null, full };
  }
  const peerTags = collidingPeers.map((p) => compareRunHeader(p).subtitle ?? runSortKey(p));
  const compactTag = shortDisambiguator(subtitle, peerTags);
  const autoLabel = candidateLabel(r.candidate);
  if (title === autoLabel && collidingPeers.length > 1) {
    return { text: compactTag, disambiguator: null, full };
  }
  return { text: title, disambiguator: compactTag, full };
}

// ── The model the views read ────────────────────────────────────────────────

export interface EvalRunModel {
  runs: EvalRun[];
  byId: Map<string, EvalRun>;
  datasets: DatasetGroup[];
  stats: (r: EvalRun, criterion: string) => RunStats;
  comparison: (base: EvalRun, cand: EvalRun, criterion: string) => Comparison;
}

/**
 * Disambiguate duplicate candidate names within a dataset and keep only the newest `candidate.baseline` flag
 * per dataset, without mutating input `EvalRun` records or merging distinct runs.
 */
function prepareModelRuns(inputRuns: readonly EvalRun[]): EvalRun[] {
  type MutableRun = { -readonly [K in keyof EvalRun]: EvalRun[K] };
  const byDataset = new Map<string, MutableRun[]>();
  const cloned: MutableRun[] = inputRuns.map((r) => ({ ...r, candidate: { ...r.candidate } }));
  for (const r of cloned) {
    const list = byDataset.get(r.dataset.id);
    if (list) list.push(r);
    else byDataset.set(r.dataset.id, [r]);
  }
  for (const list of byDataset.values()) {
    const sorted = [...list].sort(
      (a, b) =>
        String(b.started).localeCompare(String(a.started)) ||
        runSortKey(b).localeCompare(runSortKey(a), undefined, { numeric: true }),
    );
    const nameCounts = new Map<string, number>();
    let seenBaseline = false;
    for (const r of sorted) {
      const label = runName(r);
      nameCounts.set(label, (nameCounts.get(label) ?? 0) + 1);
      if (r.candidate.baseline) {
        if (seenBaseline) r.candidate = { ...r.candidate, baseline: undefined };
        else seenBaseline = true;
      }
    }
    for (const r of sorted) {
      const label = runName(r);
      const tag = runSortKey(r);
      r.baseName = label;
      if ((nameCounts.get(label) ?? 0) > 1 && tag && !label.includes(tag)) {
        r.disambiguator = tag;
        r.candidate = { ...r.candidate, name: `${label} (${tag})` };
      }
    }
  }
  return cloned;
}

/** Builds the memoized run and comparison model directly over `EvalRun[]`, keyed by `runId`. */
export function buildModel(inputRuns: readonly EvalRun[]): EvalRunModel {
  const runs = prepareModelRuns(inputRuns);
  const datasets = groupDatasets(runs);
  const statsMemo = new Map<string, RunStats>();
  const cmpMemo = new Map<string, Comparison>();
  const stats = (r: EvalRun, criterion: string) => {
    const key = `${r.runId}|${criterion}`;
    let s = statsMemo.get(key);
    if (!s) statsMemo.set(key, (s = runStats(r, criterion)));
    return s;
  };
  const comparison = (base: EvalRun, cand: EvalRun, criterion: string) => {
    const key = `${base.runId}|${cand.runId}|${criterion}`;
    let c = cmpMemo.get(key);
    if (!c) cmpMemo.set(key, (c = compare(stats(base, criterion), stats(cand, criterion))));
    return c;
  };
  return { runs, byId: new Map(runs.map((r) => [r.runId, r])), datasets, stats, comparison };
}

// ── Two runs, metric by metric ──────────────────────────────────────────────

/** Which way a metric is better: the run's own `direction` (eval-runs spec `grading.metrics[]`), higher when it says nothing. */
export type MetricDirection = 'higher' | 'lower';

/** A metric's verdict: better or worse beyond noise (in the metric's direction), same mean, no clear change within noise, or nothing to compare. */
export type MetricVerdict = 'better' | 'worse' | 'same' | 'unclear' | 'none';

interface MetricComparison {
  metric: string;
  direction: MetricDirection;
  base: number | null;
  cand: number | null;
  /** The candidate's change over the cases both scored, as scored (not flipped for a lower-is-better metric). */
  delta: number | null;
  p: number | null;
  verdict: MetricVerdict;
  /** The comparison it reads (cases moved, intervals), for the views that show more than the verdict. */
  comparison: Comparison;
}

export interface RunComparison {
  base: EvalRun;
  cand: EvalRun;
  /** One delta stat per metric both runs scored, in the order asked. */
  metrics: MetricComparison[];
  /** Cost per completed trial, each run. */
  cost: { base: number | null; cand: number | null };
  /** Mean tokens per completed trial (input plus output), each run; null when a run reports none. */
  tokens: { base: number | null; cand: number | null };
}

/** Minimal metric catalog entry shape used as metadata fallback when a run omits direction, unit, scale, or description. */
export interface MetricCatalogEntry {
  name: string;
  kind?: string;
  custom?: boolean;
  direction?: MetricDirection;
  unit?: string | null;
  scale?: readonly number[] | null;
  aliases?: readonly string[];
  description?: string;
}

/** True when a metric catalog entry or option is declared under `custom_metrics` (supports legacy `kind: 'custom'`). */
export const isCustomMetric = (m: { custom?: boolean; kind?: string }): boolean =>
  m.custom === true || m.kind === 'custom';

export function metricCatalogEntry(catalog: readonly MetricCatalogEntry[] | undefined, name: string): MetricCatalogEntry | undefined {
  if (!catalog?.length) return undefined;
  return (
    catalog.find((m) => m.name === name) ??
    catalog.find((m) => (m.aliases ?? []).includes(name)) ??
    catalog.find((m) => m.name.toLowerCase() === name.toLowerCase()) ??
    catalog.find((m) => (m.aliases ?? []).some((a) => a.toLowerCase() === name.toLowerCase()))
  );
}

/** A metric's direction from the runs' records, falling back to `eval metric list` catalog metadata, then `'higher'`. */
export const metricDirection = (
  runs: readonly EvalRun[],
  name: string,
  catalog?: readonly MetricCatalogEntry[],
): MetricDirection =>
  runs.map((r) => r.metricsByName.get(name)?.direction).find((d): d is MetricDirection => d === 'higher' || d === 'lower') ??
  metricCatalogEntry(catalog, name)?.direction ??
  'higher';

/** A metric's unit (`s`, `calls`, `tokens`) from the runs' records, falling back to `eval metric list` catalog metadata. */
export const metricUnit = (
  runs: readonly EvalRun[],
  name: string,
  catalog?: readonly MetricCatalogEntry[],
): string | null => {
  const fromRun = runs.map((r) => r.metricsByName.get(name)?.unit).find((u): u is string => typeof u === 'string' && u.length > 0);
  if (fromRun) return fromRun;
  const fromCat = metricCatalogEntry(catalog, name)?.unit;
  return typeof fromCat === 'string' && fromCat.length > 0 ? fromCat : null;
};

const isValidScale = (s: unknown): s is readonly [number, number] =>
  Array.isArray(s) && s.length === 2 && typeof s[0] === 'number' && typeof s[1] === 'number' && Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[1] > s[0];

/** A metric's declared `[min, max]` scale from the runs' records or catalog, or null when unbounded/unspecified. */
export const metricScale = (
  runs: readonly EvalRun[],
  name: string,
  catalog?: readonly MetricCatalogEntry[],
): readonly [number, number] | null => {
  const fromRun = runs.map((r) => r.metricsByName.get(name)?.scale).find(isValidScale);
  if (fromRun) return fromRun;
  const fromCat = metricCatalogEntry(catalog, name)?.scale;
  return isValidScale(fromCat) ? fromCat : null;
};

/** Clean upper bound (1 / 2 / 2.5 / 5 * 10^k) above `maxVal` for plotting unbounded durations and counts. */
function niceAxisMax(maxVal: number): number {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return 1;
  const exp = Math.floor(Math.log10(maxVal));
  const pow = 10 ** exp;
  const scaled = maxVal / pow;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 4 ? 4 : scaled <= 5 ? 5 : 10;
  return step * pow;
}

/**
 * Axis domain `[lo, hi]` for plotting a metric in Compare: its declared `[min, max]` scale when bounded, `[0, 1]` for
 * dimensionless scores in `[0, 1]`, or `[0, niceAxisMax(max)]` for unbounded durations, counts, or values outside `[0, 1]`.
 */
export function metricDomain(
  runs: readonly EvalRun[],
  name: string,
  values: readonly (number | null | undefined)[],
  threshold: number | null | undefined,
  unit: string | null,
  catalog?: readonly MetricCatalogEntry[],
): readonly [number, number] {
  const scale = metricScale(runs, name, catalog);
  if (scale) return scale;
  const finite = [...values, threshold].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const minVal = finite.length ? Math.min(...finite) : 0;
  const maxVal = finite.length ? Math.max(...finite) : 1;
  if (!unit && minVal >= -TIE && maxVal <= 1 + TIE) return [0, 1];
  const hi = maxVal <= 1 + TIE ? 1 : niceAxisMax(maxVal);
  const lo = minVal < 0 ? -niceAxisMax(Math.abs(minVal)) : 0;
  return [lo, hi];
}

/**
 * Bounded `[min, max]` range for a single-value fill bar (`ScoreBar`), or null for unbounded metrics (unit-bearing durations,
 * tokens, or calls, lower-is-better metrics, or values outside `[0, 1]` without a declared `scale`) where a 0..1 bar
 * would clamp to 100%.
 */
function metricBoundedScale(
  value: number | null | undefined,
  info: Pick<EvalRunMetric, 'scale' | 'direction'> | undefined,
  unit: string | null,
  direction?: MetricDirection,
  catalogScale?: readonly number[] | null,
): readonly [number, number] | null {
  const declared = isValidScale(info?.scale) ? info.scale : isValidScale(catalogScale) ? catalogScale : null;
  if (declared) return declared;
  if (unit || direction === 'lower' || info?.direction === 'lower') return null;
  if (typeof value === 'number' && Number.isFinite(value) && (value < -TIE || value > 1 + TIE)) return null;
  return [0, 1];
}

const METRIC_DASH = '–';

function formatTokenPercentBody(absDelta: number, prior: number): string {
  const pct = (absDelta / Math.abs(prior)) * 100;
  if (pct < 0.1) return '<0.1';
  if (pct < 10) return pct.toFixed(1).replace(/\.0$/, '');
  return String(Math.round(pct));
}

function compactScaleNumber(v: number): string {
  const rounded = Number(v.toFixed(2));
  return String(Math.abs(rounded) < 1e-9 ? 0 : rounded);
}

/** Format an eval metric value with its unit (`s` -> `25.95 s`, `tokens` -> `3,659`, `percent` -> `50%`, scores -> `0.33`, custom `[1, 5]` -> `1/5`). */
export function formatEvalMetricValue(
  v: number | null | undefined,
  unit?: string | null,
  scale?: readonly [number, number] | null,
): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return METRIC_DASH;
  if (unit === 'percent') return `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`;
  if (unit === 's') return `${v.toFixed(2)} s`;
  if (unit === 'tokens') return Math.round(v).toLocaleString('en-US');
  if (unit === 'calls') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (scale && (Math.abs(scale[0]) > TIE || Math.abs(scale[1] - 1) > TIE)) {
    return `${compactScaleNumber(v)}/${compactScaleNumber(scale[1])}`;
  }
  return v.toFixed(2);
}

/** Format the absolute delta between two eval runs in the metric's own unit (percentage change for tokens when `prior` is non-zero). */
export function formatEvalMetricDelta(absDelta: number, unit?: string | null, prior?: number | null): string {
  if (!Number.isFinite(absDelta)) return METRIC_DASH;
  if (unit === 'percent') return `${(absDelta * 100).toFixed(absDelta > 0 && absDelta < 0.1 ? 1 : 0)}%`;
  if (unit === 's') return `${absDelta.toFixed(2)} s`;
  if (unit === 'tokens') {
    if (typeof prior === 'number' && Number.isFinite(prior) && Math.abs(prior) > TIE) {
      if (absDelta < 1e-6 || Math.round(absDelta) === 0) return '0%';
      return `${formatTokenPercentBody(absDelta, prior)}%`;
    }
    return Math.round(absDelta).toLocaleString('en-US');
  }
  if (unit === 'calls') return Number.isInteger(absDelta) ? String(absDelta) : absDelta.toFixed(2);
  return absDelta.toFixed(2);
}

/**
 * Whether an eval delta warrants semantic up/down coloring: uses the paired permutation p-value when enough
 * shared cases exist to reach p < 0.05 (at least 6), otherwise falls back to >= 5% of scale or prior value.
 */
export function isEvalMetricDeltaSignificant(
  delta: number,
  prior: number | null | undefined,
  opts: { p?: number | null; sharedCount?: number; unit?: string | null; scale?: readonly [number, number] | null } = {},
): boolean {
  if (typeof opts.p === 'number' && (opts.sharedCount ?? 6) >= 6) {
    return significance(opts.p) === 'significant';
  }
  const absDelta = Math.abs(delta);
  if (opts.unit && opts.unit !== 'percent') {
    return typeof prior === 'number' && Math.abs(prior) > TIE ? absDelta / Math.abs(prior) >= 0.05 : absDelta > TIE;
  }
  if (opts.scale) return absDelta >= (opts.scale[1] - opts.scale[0]) * 0.05;
  return absDelta >= 0.05;
}

export interface EvalMetricDisplay {
  readonly formatted: string;
  readonly scaleMin: number;
  readonly scaleMax: number | null;
  readonly scale: readonly [number, number] | null;
  readonly unit: string | null;
}

/**
 * Single owner of single-value eval score display across tables, case headers, and criteria lists:
 * always computes `scale` / `scaleMin` / `scaleMax` via `metricBoundedScale` (omitting bars for unbounded token/latency/call metrics)
 * while preserving the metric's unit and formatted string. Comparative charts keep `metricDomain`.
 */
export function evalMetricDisplay(
  runs: readonly EvalRun[],
  metric: string,
  value: number | null | undefined,
  catalog?: readonly MetricCatalogEntry[],
): EvalMetricDisplay {
  const info = metric ? runs.map((r) => r.metricsByName.get(metric)).find(Boolean) : undefined;
  const unit = metric ? metricUnit(runs, metric, catalog) : null;
  const direction = metric ? metricDirection(runs, metric, catalog) : info?.direction;
  const catalogScale = metric ? metricCatalogEntry(catalog, metric)?.scale : undefined;
  const scale = metricBoundedScale(value, info, unit, direction, catalogScale);
  return {
    formatted: formatEvalMetricValue(value, unit, scale),
    scaleMin: scale ? scale[0] : 0,
    scaleMax: scale ? scale[1] : null,
    scale,
    unit,
  };
}

/**
 * Whether unchanged case values at `0` and `1` represent binary Fail/Pass buckets: false for lower-is-better metrics,
 * unit-bearing metrics (seconds, calls, tokens), non-`[0, 1]` scales, or metrics with values outside `[0, 1]`.
 */
export function metricIsPassFail(
  runs: readonly EvalRun[],
  name: string,
  values: readonly (number | null | undefined)[],
  unit: string | null,
  direction: MetricDirection,
  catalog?: readonly MetricCatalogEntry[],
): boolean {
  if (direction === 'lower' || unit) return false;
  const scale = metricScale(runs, name, catalog);
  if (scale && (Math.abs(scale[0]) > TIE || Math.abs(scale[1] - 1) > TIE)) return false;
  for (const v of values) {
    if (typeof v === 'number' && Number.isFinite(v) && (v < -TIE || v > 1 + TIE)) return false;
  }
  return true;
}

/** Mean input and output tokens per completed trial (`perTrialUsageOf`); null when unmeasured. */
export function tokensPerTrial(r: EvalRun): { input: number; output: number } | null {
  return perTrialUsageOf(r).tokens;
}

/** Per-case agent error indicator (`1` for agent error, `0` for ok; infra/excluded omitted). */
function agentErrorCasesOf(run: EvalRun): Map<string, CaseStats> {
  const cases = new Map<string, CaseStats>();
  for (const [name, trials] of run.cases) {
    const counts: KindCounts = { ok: 0, agent: 0, infra: 0, excluded: 0 };
    const rows: TrialRow[] = [];
    for (const trial of trials) {
      const kind = classify(trial);
      counts[kind] += 1;
      rows.push({ trial, kind, value: kind === 'agent' ? 1 : kind === 'ok' ? 0 : null });
    }
    const values = numbers(rows.map((r) => r.value));
    const paid = billed(rows);
    const costs = numbers(paid.map((t) => t.cost_usd));
    const secs = numbers(paid.map((t) => t.agent_seconds));
    const completed = counts.ok;
    cases.set(name, {
      case: name,
      rows,
      values,
      counts,
      total: trials.length,
      n: values.length,
      mean: mean(values),
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
      cost: costs.length && completed ? sum(costs) / completed : null,
      seconds: secs.length && completed ? sum(secs) / completed : null,
    });
  }
  return cases;
}

/** Run-level agent error rate (`0..1`) over counted (`ok` + `agent`) trials, or null when unmeasured. */
export function agentErrorRateOf(run: EvalRun): number | null {
  if (run.trials.length > 0) {
    let ok = 0;
    let agent = 0;
    for (const t of run.trials) {
      const kind = classify(t);
      if (kind === 'ok') ok += 1;
      else if (kind === 'agent') agent += 1;
    }
    return ok + agent > 0 ? agent / (ok + agent) : null;
  }
  if (typeof run.errorRate === 'number') return run.errorRate;
  return run.hasCounts ? agentErrorRateFromCounts(run.counts) : null;
}

function agentErrorStatsOf(run: EvalRun): RunStats {
  const cases = agentErrorCasesOf(run);
  const scored = [...cases.values()].filter((c) => c.n > 0);
  const counts: KindCounts = { ok: 0, agent: 0, infra: 0, excluded: 0 };
  for (const c of cases.values()) for (const k of Object.keys(counts) as TrialKind[]) counts[k] += c.counts[k];
  const values = scored.flatMap((c) => c.values);
  return {
    cases,
    score: agentErrorRateOf(run),
    scoredCases: scored.length,
    counts,
    total: run.trials.length,
    values,
    cost: { avg: null, sum: 0 },
    seconds: { avg: null, sum: 0 },
  };
}

const agentErrorComparisonMemo = new WeakMap<EvalRun, WeakMap<EvalRun, MetricComparison | null>>();

/**
 * Compare agent error rates (lower is better, same stratified permutation test).
 * Omitted when both runs have 0% agent errors; an all-crash run vs a clean run always reads worse/better.
 * Memoized per `(base, cand)` pair so redraws and hover updates never rerun the permutation test.
 */
export function agentErrorComparison(base: EvalRun, cand: EvalRun): MetricComparison | null {
  let byCand = agentErrorComparisonMemo.get(base);
  if (byCand?.has(cand)) return byCand.get(cand)!;
  const result = computeAgentErrorComparison(base, cand);
  if (!byCand) {
    byCand = new WeakMap();
    agentErrorComparisonMemo.set(base, byCand);
  }
  byCand.set(cand, result);
  return result;
}

function computeAgentErrorComparison(base: EvalRun, cand: EvalRun): MetricComparison | null {
  const bRate = agentErrorRateOf(base);
  const cRate = agentErrorRateOf(cand);
  if (bRate === null || cRate === null) return null;
  if (AGENT_ERROR_SHOW_WHEN_NONZERO && bRate <= TIE && cRate <= TIE) return null;

  const baseStats = agentErrorStatsOf(base);
  const candStats = agentErrorStatsOf(cand);
  const cmp = compare(baseStats, candStats);
  const allCrashVsClean =
    AGENT_ERROR_ALL_CRASH_IS_WORSE &&
    ((cRate >= 1 - TIE && bRate <= TIE) || (bRate >= 1 - TIE && cRate <= TIE));

  if (cmp.shared.length > 0) {
    const sharedB = mean(cmp.shared.map((cid) => baseStats.cases.get(cid)!.mean!))!;
    const sharedC = mean(cmp.shared.map((cid) => candStats.cases.get(cid)!.mean!))!;
    // When crashes occurred only in unshared cases, shared cases cannot explain
    // the differing run-level rates: report both run rates as unclear (never "same").
    if (sharedB <= TIE && sharedC <= TIE && (bRate > TIE || cRate > TIE)) {
      return {
        metric: AGENT_ERROR_METRIC,
        direction: 'lower',
        base: bRate,
        cand: cRate,
        delta: null,
        p: null,
        verdict: 'unclear',
        comparison: { ...cmp, delta: null, p: null },
      };
    }
    const delta = sharedC - sharedB;
    const verdict: MetricVerdict =
      Math.abs(delta) <= TIE
        ? 'same'
        : significance(cmp.p) === 'significant' || allCrashVsClean
          ? delta < 0
            ? 'better'
            : 'worse'
          : 'unclear';
    return {
      metric: AGENT_ERROR_METRIC,
      direction: 'lower',
      base: sharedB,
      cand: sharedC,
      delta,
      p: cmp.p,
      verdict,
      comparison: cmp,
    };
  }

  if (allCrashVsClean) {
    const delta = cRate - bRate;
    return {
      metric: AGENT_ERROR_METRIC,
      direction: 'lower',
      base: bRate,
      cand: cRate,
      delta,
      p: null,
      verdict: delta < 0 ? 'better' : 'worse',
      comparison: cmp,
    };
  }
  return {
    metric: AGENT_ERROR_METRIC,
    direction: 'lower',
    base: bRate,
    cand: cRate,
    delta: null,
    p: null,
    verdict: 'unclear',
    comparison: cmp,
  };
}

/**
 * The one seam the Compare views read a verdict from: for each metric both runs scored, the change and the noise test
 * the model already runs (`compare`, the stratified permutation test), read in the metric's direction. Better or worse
 * only beyond noise (p < 0.05); within it, no clear change. When either run has agent errors, an `agent_error_rate`
 * comparison (lower is better, same permutation test) is appended so crashes can make the overall verdict worse.
 */
export function compareRuns(
  model: Pick<EvalRunModel, 'stats' | 'comparison'>,
  base: EvalRun,
  cand: EvalRun,
  metrics: readonly string[],
  catalog?: readonly MetricCatalogEntry[],
): RunComparison {
  const out: MetricComparison[] = [];
  for (const metric of metrics) {
    const b = model.stats(base, metric).score;
    const c = model.stats(cand, metric).score;
    if (b === null || c === null) continue;
    const comparison = model.comparison(base, cand, metric);
    const direction = metricDirection([base, cand], metric, catalog);
    const delta = comparison.delta;
    const baseOut = comparison.baseMean !== null && comparison.candMean !== null ? comparison.baseMean : b;
    const candOut = comparison.baseMean !== null && comparison.candMean !== null ? comparison.candMean : c;
    let verdict: MetricVerdict = 'none';
    if (delta !== null) {
      if (Math.abs(delta) <= TIE) verdict = 'same';
      else if (significance(comparison.p) !== 'significant') verdict = 'unclear';
      else verdict = (direction === 'lower' ? delta < 0 : delta > 0) ? 'better' : 'worse';
    }
    out.push({ metric, direction, base: baseOut, cand: candOut, delta, p: comparison.p, verdict, comparison });
  }
  const errCmp = agentErrorComparison(base, cand);
  if (errCmp) out.push(errCmp);
  const first = metrics[0] ?? DEFAULT_HEADLINE;
  const tokens = (r: EvalRun) => {
    const t = tokensPerTrial(r);
    return t ? t.input + t.output : null;
  };
  return {
    base,
    cand,
    metrics: out,
    cost: { base: model.stats(base, first).cost.avg, cand: model.stats(cand, first).cost.avg },
    tokens: { base: tokens(base), cand: tokens(cand) },
  };
}

// ── The cases table: filters and sort ───────────────────────────────────────

export type CaseFilter = 'all' | 'regressions' | 'improvements' | 'errors';
export type CaseSort = 'drop' | 'gain' | 'baseline' | 'name';

const hasErrors = (c: CaseStats | undefined) => !!c && c.counts.agent + c.counts.infra > 0;

/** Which cases a filter keeps, counted against `vs` (the first challenger, or the run alone). */
export function filterCases(cases: string[], filter: CaseFilter, base: RunStats, vs: { stats: RunStats; cmp: Comparison } | null): string[] {
  if (filter === 'all') return cases;
  if (filter === 'errors') {
    if (!vs) return cases.filter((n) => hasErrors(base.cases.get(n)));
    return cases.filter((n) => hasErrors(base.cases.get(n)) !== hasErrors(vs.stats.cases.get(n)));
  }
  if (!vs) return [];
  return cases.filter((n) => {
    const d = vs.cmp.perCase.get(n)?.delta;
    return typeof d === 'number' && (filter === 'regressions' ? d < -TIE : d > TIE);
  });
}

/** Coloured changes first (the trials all agree), then the large grey ones, then by size. */
export function sortCases(cases: string[], sort: CaseSort, base: RunStats, vs: { stats: RunStats; cmp: Comparison } | null): string[] {
  const list = [...cases];
  if (sort === 'name') return list.sort();
  // Drop and gain need a challenger; alone, the list reads by baseline score, which is also what the picker shows.
  if (sort === 'baseline' || !vs) return list.sort((a, b) => (base.cases.get(a)?.mean ?? 2) - (base.cases.get(b)?.mean ?? 2) || a.localeCompare(b));
  const sign = sort === 'drop' ? -1 : 1;
  const rank = (n: string) => {
    const d = vs!.cmp.perCase.get(n)?.delta;
    if (typeof d !== 'number' || d * sign <= TIE) return { tier: 3, size: 0 };
    const verdict = rangeVerdict(base.cases.get(n), vs!.stats.cases.get(n));
    const tier = verdict === (sign < 0 ? 'down' : 'up') ? 0 : Math.abs(d) >= LARGE_CHANGE ? 1 : 2;
    return { tier, size: Math.abs(d) };
  };
  return list.sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x.tier - y.tier || y.size - x.size || a.localeCompare(b);
  });
}

const sameDatasetVersion = (a: EvalRun, b: EvalRun): boolean => {
  const va = a.dataset.version;
  const vb = b.dataset.version;
  if (!va || !vb) return true;
  return va === vb;
};

/** Trials that received at least one score: prefers wire `counts.graded`, else loaded trials with rewards, else `s.values.length`. */
export function scoredTrialsOf(run: EvalRun, s: RunStats): number {
  const graded = run.counts.graded;
  if (typeof graded === 'number' && Number.isFinite(graded) && graded >= 0) return graded;
  if (run.trials.length > 0) return run.trials.filter((t) => t.rewards && Object.keys(t.rewards).length > 0).length;
  return s.values.length;
}

/** True when a finished run recorded at least one scored metric or trial (skips running, stopped, and all-errored runs). */
function hasScoredOutcome(r: EvalRun): boolean {
  if (!r.finished) return false;
  if (r.trials.length > 0) return r.trials.some((t) => t.rewards && Object.keys(t.rewards).length > 0);
  return r.metrics.some((m) => m.mean !== null);
}

/** The latest scored run before `run` of the same harness on the same dataset and dataset version. */
export function previousRun(all: readonly EvalRun[], run: EvalRun): EvalRun | null {
  if (!run.started) return null;
  const same = all.filter(
    (r) =>
      r !== run &&
      hasScoredOutcome(r) &&
      r.dataset.id === run.dataset.id &&
      sameDatasetVersion(r, run) &&
      r.started &&
      r.started < run.started! &&
      r.candidate.harness === run.candidate.harness,
  );
  return same.sort((a, b) => String(b.started).localeCompare(String(a.started)))[0] ?? null;
}

/** The latest earlier run of the same harness, dataset, and dataset version that scored `metric`. */
export function previousRunForMetric(
  all: readonly EvalRun[],
  run: EvalRun,
  metric: string,
  scoreOf: (r: EvalRun, name: string) => number | null,
): EvalRun | null {
  if (!run.started) return null;
  const same = all.filter(
    (r) =>
      r !== run &&
      hasScoredOutcome(r) &&
      r.dataset.id === run.dataset.id &&
      sameDatasetVersion(r, run) &&
      r.started &&
      r.started < run.started! &&
      r.candidate.harness === run.candidate.harness &&
      typeof scoreOf(r, metric) === 'number',
  );
  return same.sort((a, b) => String(b.started).localeCompare(String(a.started)))[0] ?? null;
}

/** True when an earlier scored run of the same harness exists on this dataset, only on a different dataset version. */
export function hasPriorDifferentDatasetVersion(all: readonly EvalRun[], run: EvalRun): boolean {
  if (!run.started || !run.dataset.version) return false;
  return all.some(
    (r) =>
      r !== run &&
      hasScoredOutcome(r) &&
      r.dataset.id === run.dataset.id &&
      !sameDatasetVersion(r, run) &&
      r.started &&
      r.started < run.started! &&
      r.candidate.harness === run.candidate.harness,
  );
}
