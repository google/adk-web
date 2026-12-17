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
 * Single domain model and decoder for Runs (`eval-runs-list/v1` and `eval-runs-show/v1`).
 * Decodes each wire run record once into `EvalRun`, consumed directly by Overview, Fleet, Runs,
 * Compare, and Traces without intermediate bundle or summary wrappers.
 */
import type {
  AgentStage,
  EvalRunDoc,
  EvalRunListDoc,
  EvalRunScoringMode,
  EvalRunVerdict,
  HubClient,
} from '../../hub/index.ts';
import { evalRunJobId, isControlEvalRun, isGradedEvalRun, isLocallyRunnableEvalRun } from '../extensions/index.ts';
import { fetchEvalRunsFresh, listEvalRunsShared } from './evalRunList.ts';

/** Where a run came from: its engine or the producing extension's name (`harbor`, `agents-cli`, ...). */
type RunSource = string;

/** Scope of inputs hashed into `definition_version`. */
interface DefinitionScope {
  sources: string[];
  agent_directory?: string;
  file_count?: number;
  truncated?: boolean;
}

/** A candidate's configuration: the settings two runs can differ in. Env values never leave the hub; only names. */
export interface CandidateConfig {
  /** The agent class or harness entry point. */
  name: string;
  model_name?: string;
  /** Configured model (or alias) reported by the agent definition, kept separate from observed `model_name`. */
  configured_model?: string;
  /** Content hash of the agent definition (prompts, tools, sub-agents), when recorded. */
  definition_version?: string;
  /** Scope of inputs hashed into `definition_version`, when recorded. */
  definition_scope?: DefinitionScope;
  instructions?: string | Record<string, string>;
  tools?: string[];
  sub_agents?: string[];
  preset?: string;
  capabilities?: string[];
  settings?: Record<string, string | number | boolean>;
  kwargs?: Record<string, string | number | boolean>;
  extra_instructions?: string[];
  skills?: string[];
  mcp_servers?: string[];
  env?: string[];
  /** Runner- or framework-defined candidate configuration fields. */
  [key: string]: unknown;
}

/** The candidate a run or trial executed: one agent configuration, named by a stable fingerprint of its config. */
export interface TrialCandidate {
  fingerprint: string;
  harness: string;
  model: string;
  /** Display name the run or config gave it, if any. */
  name?: string;
  /** Shorthand flag for Compare's initial baseline selection when present. */
  baseline?: boolean;
  description?: string;
}

/** One ATIF step, trimmed to what the peek drawer draws (ATIF v1.7 and v1.8 both read). */
export interface TrialStep {
  source: 'user' | 'agent';
  message: string;
  tool_calls?: { function_name: string; arguments: Record<string, unknown> }[];
  observation?: string;
}

export interface CostSplit {
  uncached: number;
  cached: number;
  /** Thinking bills at the output rate, so it is part of this. */
  output: number;
}

/** One trial: one candidate on one case, one attempt. A Harbor trial is an ATIF trajectory `harbor:<job>:<trial>`. */
export interface TrialRecord {
  trial: string;
  case: string;
  dataset: string;
  /** 0-based trial index from `eval-runs-show/v1` (`sample_index`), when supplied by the wire doc. */
  sample_index?: number;
  candidate: TrialCandidate;
  /** Metric to score; null when the grader wrote none. */
  rewards: Record<string, number> | null;
  /** Exception type, when the trial raised an agent or infra error. */
  exception: string | null;
  /** Why the trial is left out of scoring (`INFRA_EXCLUDED` or `JUDGE_ERROR`), when it is. */
  excluded: string | null;
  /** What the judge said went wrong, for a trial a judge failure left out of scoring (`JUDGE_ERROR`). */
  judge_error?: string;
  started_at: string;
  cost_usd?: number;
  /** Server-computed USD breakdown by token bucket (`uncached`, `cached`, `output`). */
  cost_split?: CostSplit;
  agent_seconds?: number;
  /** `cache` is the part of `input` read from the prompt cache; `reasoning` the thinking in `output`. */
  tokens?: { input: number; output: number; cache?: number; reasoning?: number };
  /** Model calls, from the trajectory's `final_metrics`. */
  calls?: number;
  trajectory_id: string;
  /** The case's first user message, one line. */
  input?: string;
  /** The agent's final message. */
  output?: string;
  steps?: TrialStep[];
  /** The grader's comment per metric. */
  comments?: Record<string, string>;
  /** Whether each metric met its pass bar (`passed`, with its `threshold` when it has one). */
  passes?: Record<string, { passed: boolean; threshold?: number }>;
}

/** Per-run gate and regression verdict computed by the CLI (`google.agent_eval.verdicts.per_run_verdicts`). */
export interface EvalRunVerdictInfo {
  readonly verdict: 'passing' | 'regressed' | 'below_gate';
  readonly baselineRunId: string | null;
  readonly datasetChanged: boolean;
  readonly allCrashed: boolean;
}

/** Normalized `metricSummary` entry on an `EvalRun`. */
export interface EvalRunMetric {
  readonly name: string;
  readonly mean: number | null;
  readonly threshold: number | null;
  readonly passRate: number | null;
  readonly kind?: string;
  readonly producer?: string;
  readonly version?: string;
  readonly direction?: 'higher' | 'lower';
  readonly unit?: string;
  readonly scale?: readonly [number, number];
  readonly judgeModel?: string;
}

/** Trial and case counts on an `EvalRun` (`runRecord.counts`). */
export interface EvalRunCounts {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly errored: number;
  readonly infra_excluded: number;
  readonly scored?: number;
  readonly scheduled?: number;
  readonly trajectories?: number;
  readonly agent_errors?: number;
  readonly graded?: number;
  readonly judge_errors?: number;
  readonly cases_total?: number;
  readonly cases_passed?: number;
  readonly cases_failed?: number;
}

/** Token, cost, and timing summary on an `EvalRun` (`runRecord.usage`). */
interface EvalRunUsage {
  readonly inputTokens?: number;
  readonly cacheTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly durationSeconds?: number;
  readonly timedTrials?: number;
}

/**
 * Canonical Run: one evaluation execution of one candidate on one dataset version
 * with one metric set (`cases x trials_per_case`), identified by `runId`.
 */
export interface EvalRun {
  /** Canonical run identifier (`run_id`). */
  readonly runId: string;
  /** Lifecycle state (`RUNNING`, `COMPLETED`, `FAILED`, `STOPPED`). */
  readonly state: string;
  /** True when the run is no longer writing (`state !== 'RUNNING' && !stopped`). */
  readonly finished: boolean;
  /** True when the runner stopped writing before finishing (`state === 'STOPPED'`). */
  readonly stopped: boolean;
  /** Canonical run verdict supplied by the Hub (`PASS`, `FAIL`, `INCONCLUSIVE`), or absent when none applies. */
  readonly verdict?: EvalRunVerdict;
  /** Per-run gate/regression verdict supplied by the CLI on the wire (`eval_verdict`), or null when absent. */
  readonly evalVerdict: EvalRunVerdictInfo | null;
  /** Run-level failure message recorded on `run.json`. */
  readonly error?: string;
  /** Evaluation engine identifier (`agents-cli`, `harbor`, etc.). */
  readonly engine: string;
  readonly engineVersion?: string;
  /** Source label (`labels.source || source || engine`). */
  readonly source: RunSource;
  /**
   * Single Batch fallback: `batch_id ?? chosenExperimentName ?? jobId ?? null` (preserves `--experiment`
   * ahead of a remote job name; the Batch definition lists `batch_id ?? job ?? experiment`).
   */
  readonly batchId: string | null;
  /** Explicit `--experiment` name (null when absent or equal to a remote job name). */
  readonly experimentName: string | null;
  /** Multi-candidate job identifier (`job_id`, `labels.job`, or legacy `<engine>-<job>-<fp>`), or null. */
  readonly jobId: string | null;
  readonly displayName: string | null;
  /** Original candidate name before same-dataset collision disambiguation (`prepareModelRuns`). */
  readonly baseName?: string;
  /** Colliding job/run identifier separated from `baseName` when candidate names repeat on one dataset. */
  readonly disambiguator?: string;
  /** ISO start time (`created_at`), or `''` when absent. */
  readonly createdAt: string;
  /** ISO finish time (`finished_at`), or `''` when absent. */
  readonly finishedAt: string;
  /** ISO start time or null. */
  readonly started: string | null;
  /** ISO completion time (`finishedAt || createdAt`), or `''` when neither is set. */
  readonly at: string;
  /** Epoch ms of `at` (0 when absent/unparseable). */
  readonly atMs: number;
  readonly updatedAt?: string;
  readonly location?: string;
  readonly revision?: number;
  readonly retries?: number;
  readonly incomplete: boolean;
  readonly conversionNotes?: readonly string[];
  readonly isControl: boolean;
  readonly isGraded: boolean;
  readonly isLocallyRunnable: boolean;
  readonly scoringMode?: EvalRunScoringMode;
  readonly runnableLocally?: boolean;
  readonly agent: {
    readonly name: string;
    readonly framework?: string;
    readonly harness?: string;
    readonly model?: string;
    readonly definitionVersion?: string;
    readonly definitionScope?: DefinitionScope;
  };
  readonly candidate: TrialCandidate;
  readonly config: CandidateConfig;
  readonly code: {
    readonly repository?: string;
    readonly commit?: string;
    readonly branch?: string;
    readonly dirty?: boolean;
    readonly changedFiles?: readonly string[];
  };
  readonly dataset: {
    readonly id: string;
    readonly name: string;
    readonly version?: string;
    readonly caseCount?: number;
  };
  readonly inference: {
    readonly model?: string;
    readonly configuredModel?: string;
    readonly trialsPerCase?: number;
  };
  readonly hasCounts: boolean;
  readonly counts: EvalRunCounts;
  /** Crashed trials over counted trials (`error_rate`, else derived from counts). */
  readonly errorRate?: number;
  readonly metrics: readonly EvalRunMetric[];
  /** O(1) metric lookup by metric name. */
  readonly metricsByName: ReadonlyMap<string, EvalRunMetric>;
  readonly usage: EvalRunUsage;
  readonly labels: Readonly<Record<string, string>>;
  /** Safe HTTPS hyperlinks extracted from `labels`. */
  readonly links: readonly { readonly label: string; readonly url: string }[];
  /** Custom non-reserved, non-link labels extracted from `labels`. */
  readonly userLabels: readonly { readonly key: string; readonly value: string }[];
  /** Legacy top-level score fallback (`pass_rate` / `score` / `mean_reward`), or null. */
  readonly topScore: number | null;
  /** Loaded trials (empty for list reads; populated by `eval-runs-show/v1` or fixtures). */
  readonly trials: readonly TrialRecord[];
  /** Loaded trials grouped by `case_id` (empty Map when `trials` is empty). */
  readonly cases: ReadonlyMap<string, readonly TrialRecord[]>;
}

/** One decoded `eval-runs-list/v1` document shared across Overview, Home, Fleet, Runs, and Compare. */
export interface DecodedEvalRuns {
  runs: EvalRun[];
  notes: string[];
}

/** Route 11's decoded payload for the Eval tab. */
export interface AgentEvals {
  schema: 'agent-evals/draft';
  agent: string;
  env: string | null;
  runs: EvalRun[];
  /** Rule 7 of the route table: a skipped source is a sentence here, never an error. */
  notes: string[];
}

export interface RunningProgress {
  completed: number;
  scheduled: number;
  grading: boolean;
}

export interface AllCrashedCounts {
  total: number;
  passed: number;
  failed: number;
  errored: number;
  infra_excluded?: number;
  scheduled?: number;
  trajectories?: number;
  agent_errors?: number;
  graded?: number;
  scored?: number;
  judge_errors?: number;
}

// ── Shared count helpers ────────────────────────────────────────────────────

/** Agent-error trial count from wire `counts`: prefers explicit `agent_errors`, else `errored - judge_errors`. */
export function agentErrorsFromCounts(
  c: { errored: number; agent_errors?: number; judge_errors?: number } | null | undefined,
): number {
  if (!c) return 0;
  if (typeof c.agent_errors === 'number' && Number.isFinite(c.agent_errors)) return Math.max(0, c.agent_errors);
  return Math.max(0, c.errored - (c.judge_errors ?? 0));
}

/** Trial progress for an in-progress run (`state === 'RUNNING'`), shared across Evaluation runs and Fleet Runs. */
export function runningProgressFromCounts(
  c:
    | {
        total: number;
        passed: number;
        failed: number;
        errored: number;
        infra_excluded?: number;
        scored?: number;
        scheduled?: number;
        trajectories?: number;
        agent_errors?: number;
        judge_errors?: number;
      }
    | null
    | undefined,
): RunningProgress | null {
  if (!c) return null;
  const scheduled = c.scheduled ?? c.total;
  if (!scheduled || scheduled <= 0) return null;
  const completedFromScored = c.passed + c.failed + (c.scored ?? 0) + c.errored + (c.infra_excluded ?? 0);
  const completedFromTraj =
    typeof c.trajectories === 'number'
      ? c.trajectories + agentErrorsFromCounts(c) + (c.infra_excluded ?? 0)
      : 0;
  const completed = Math.min(scheduled, Math.max(completedFromScored, completedFromTraj));
  const grading = completed >= scheduled && (c.trajectories ?? 0) > 0;
  return { completed, scheduled, grading };
}

/**
 * True when `state === 'FAILED'`, zero trials were graded/scored/ok, and agent errors cover every counted trial
 * (mirrors `google.agent_eval.verdicts.is_all_crashed_run` for display status).
 */
export function isAllCrashedRun(
  state: string | null | undefined,
  counts: AllCrashedCounts | null | undefined,
): boolean {
  if (state?.toUpperCase() !== 'FAILED' || !counts) return false;
  const graded =
    Math.max(0, counts.graded ?? 0) +
    Math.max(0, counts.passed ?? 0) +
    Math.max(0, counts.failed ?? 0) +
    Math.max(0, counts.scored ?? 0) +
    Math.max(0, counts.trajectories ?? 0);
  if (graded > 0) return false;
  const agentErrors = agentErrorsFromCounts(counts);
  const total = (typeof counts.scheduled === 'number' && counts.scheduled > 0 ? counts.scheduled : counts.total) || 0;
  const counted = Math.max(0, total - Math.max(0, counts.infra_excluded ?? 0));
  return agentErrors > 0 && counted > 0 && agentErrors >= counted;
}

/**
 * Agent error rate (`0..1`) from wire `counts`, or null when no trials count.
 * Excludes both `infra_excluded` and `judge_errors` from numerator and denominator.
 */
export function agentErrorRateFromCounts(
  c:
    | {
        total: number;
        scheduled?: number;
        errored: number;
        agent_errors?: number;
        judge_errors?: number;
        infra_excluded?: number;
      }
    | null
    | undefined,
): number | null {
  if (!c) return null;
  const scheduled = c.scheduled ?? c.total;
  const errors = agentErrorsFromCounts(c);
  const counted = scheduled - (c.infra_excluded ?? 0) - (c.judge_errors ?? 0);
  return counted > 0 ? errors / counted : null;
}

// ── Wire decoding ───────────────────────────────────────────────────────────

const finiteNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const nonEmptyStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Legacy top-level percentage fields (e.g. 85 -> 0.85); never applied to metric `mean` values which may be unbounded. */
export const normPercentScore = (v: unknown): number | null => {
  const n = finiteNum(v);
  if (n === null) return null;
  return n > 1 ? n / 100 : n;
};

/** A pre-RFC metric's kind, read from its producer; a benchmark's verifier has no RFC kind. */
const KIND_OF_PRODUCER: Readonly<Record<string, string>> = {
  EVALUATOR_MODEL: 'llm_judge',
  DETERMINISTIC_RULE: 'code',
};

/** System-owned label keys skipped when extracting user links and labels from `run.labels`. */
const RESERVED_SYSTEM_LABELS: ReadonlySet<string> = new Set([
  'source',
  'source_format',
  'extension',
  'fingerprint',
  'baseline',
  'stopped',
  'control',
  'job',
  'harbor_agent',
  'skills',
  'mcp_servers',
  'env',
]);

const LINK_LABEL_PREFIX = 'link.';

/** Return canonical `https://` URL when `value` has an explicit `https://` scheme, host, and no userinfo; otherwise null. */
function safeHttpsUrl(value: string): string | null {
  if (!value || !/^https:\/\//i.test(value) || /[\s\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.hostname && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

const splitList = (v: string | undefined): string[] | undefined =>
  v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

function decodeWireEvalVerdict(raw: unknown): EvalRunVerdictInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.verdict !== 'passing' && o.verdict !== 'regressed' && o.verdict !== 'below_gate') return null;
  return {
    verdict: o.verdict,
    baselineRunId: typeof o.baseline_run_id === 'string' && o.baseline_run_id ? o.baseline_run_id : null,
    datasetChanged: o.dataset_changed === true,
    allCrashed: o.all_crashed === true,
  };
}

function decodeMetrics(raw: unknown): EvalRunMetric[] {
  if (!Array.isArray(raw) || !raw.length) return [];
  const out: EvalRunMetric[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const name = nonEmptyStr(m.name);
    if (!name) continue;
    const producer = nonEmptyStr(m.producer);
    const kind = nonEmptyStr(m.kind) ?? (producer ? KIND_OF_PRODUCER[producer] : undefined);
    const direction = m.direction === 'lower' ? 'lower' : m.direction === 'higher' ? 'higher' : undefined;
    const rawScale = m.scale;
    const scale: [number, number] | undefined =
      Array.isArray(rawScale) &&
      rawScale.length === 2 &&
      typeof rawScale[0] === 'number' &&
      Number.isFinite(rawScale[0]) &&
      typeof rawScale[1] === 'number' &&
      Number.isFinite(rawScale[1])
        ? [rawScale[0], rawScale[1]]
        : undefined;
    const rawCfg = m.config && typeof m.config === 'object' ? (m.config as Record<string, unknown>) : undefined;
    const directThreshold = finiteNum(m.threshold);
    const cfgThreshold = rawCfg ? finiteNum(rawCfg.threshold) : null;
    const judgeModel = rawCfg ? nonEmptyStr(rawCfg.judge_model) : undefined;
    out.push({
      name,
      mean: finiteNum(m.mean),
      threshold: directThreshold !== null ? directThreshold : cfgThreshold,
      passRate: finiteNum(m.pass_rate),
      ...(kind ? { kind } : {}),
      ...(producer ? { producer } : {}),
      ...(nonEmptyStr(m.version) ? { version: nonEmptyStr(m.version) } : {}),
      ...(direction ? { direction } : {}),
      ...(nonEmptyStr(m.unit) ? { unit: nonEmptyStr(m.unit) } : {}),
      ...(scale ? { scale } : {}),
      ...(judgeModel ? { judgeModel } : {}),
    });
  }
  return out;
}

// Only graders score a case; a human, an external tool or an analyzer note is not a metric.
const SCORING_PRODUCERS = new Set(['EVALUATOR_MODEL', 'DETERMINISTIC_RULE', 'BENCHMARK_ORACLE']);
const SCORING_VERDICTS = new Set(['POSITIVE', 'NEGATIVE']);

interface RawCaseDoc {
  case_id: string;
  sample_index?: number;
  trial_index?: number;
  status: string;
  trajectory_id: string;
  excluded_reason?: string | null;
  error?: string | null;
  duration_seconds?: number | null;
  usage?: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    cost_usd?: number | null;
    cost_split?: { uncached?: number | null; cached?: number | null; output?: number | null } | null;
    calls?: number | null;
    reasoning_tokens?: number | null;
  };
  annotations?: {
    key: string;
    producer: string;
    verdict: string;
    score?: number | null;
    threshold?: number | null;
    passed?: boolean | null;
    comment?: string | null;
  }[];
}

const optNumOrUndef = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const costSplitOf = (s: NonNullable<RawCaseDoc['usage']>['cost_split']): CostSplit | undefined =>
  s && typeof s.uncached === 'number' && typeof s.cached === 'number' && typeof s.output === 'number'
    ? { uncached: s.uncached, cached: s.cached, output: s.output }
    : undefined;

function decodeTrial(
  datasetId: string,
  createdAt: string,
  rawCase: unknown,
  candidate: TrialCandidate,
): TrialRecord | null {
  if (!rawCase || typeof rawCase !== 'object') return null;
  const c = rawCase as RawCaseDoc;
  if (typeof c.case_id !== 'string' || typeof c.trajectory_id !== 'string') return null;

  const rewards: Record<string, number> = {};
  const comments: Record<string, string> = {};
  const passes: NonNullable<TrialRecord['passes']> = {};
  for (const a of c.annotations ?? []) {
    const scoredVerdict =
      SCORING_VERDICTS.has(a.verdict) ||
      (a.verdict === 'INFORMATIONAL' && c.status === 'OK' && typeof a.score === 'number' && a.key.startsWith('metric/'));
    if (!SCORING_PRODUCERS.has(a.producer) || !scoredVerdict) continue;
    const key = a.key.replace(/^metric\//, '');
    rewards[key] = typeof a.score === 'number' ? a.score : (a.passed ?? a.verdict === 'POSITIVE') ? 1 : 0;
    if (a.comment) comments[key] = a.comment;
    // A later row for the same metric replaces the pass/fail verdict too, or drops it.
    if (typeof a.passed === 'boolean') {
      passes[key] = typeof a.threshold === 'number' ? { passed: a.passed, threshold: a.threshold } : { passed: a.passed };
    } else {
      delete passes[key];
    }
  }
  const rawSampleIndex =
    typeof c.sample_index === 'number' && Number.isInteger(c.sample_index) && c.sample_index >= 0
      ? c.sample_index
      : typeof c.trial_index === 'number' && Number.isInteger(c.trial_index) && c.trial_index >= 0
        ? c.trial_index
        : undefined;
  const { input_tokens: input, output_tokens: output, cache_tokens: cache, calls, reasoning_tokens: reasoning } = c.usage ?? {};
  return {
    trial: c.trajectory_id,
    case: c.case_id,
    dataset: datasetId,
    ...(rawSampleIndex !== undefined ? { sample_index: rawSampleIndex } : {}),
    candidate,
    rewards: Object.keys(rewards).length ? rewards : null,
    exception: c.status === 'AGENT_ERROR' ? (c.error ?? c.status) : null,
    // A judge failure leaves the trial out of scoring instead of scoring it 0.
    excluded:
      c.status === 'INFRA_EXCLUDED'
        ? (c.excluded_reason ?? c.status)
        : c.status === 'JUDGE_ERROR'
          ? (c.error ?? c.status)
          : null,
    ...(c.status === 'JUDGE_ERROR' && c.error ? { judge_error: c.error } : {}),
    started_at: createdAt,
    cost_usd: optNumOrUndef(c.usage?.cost_usd),
    cost_split: costSplitOf(c.usage?.cost_split),
    agent_seconds: optNumOrUndef(c.duration_seconds),
    tokens:
      typeof input === 'number' && typeof output === 'number'
        ? {
            input,
            output,
            ...(typeof cache === 'number' ? { cache } : {}),
            ...(typeof reasoning === 'number' ? { reasoning } : {}),
          }
        : undefined,
    calls: optNumOrUndef(calls),
    trajectory_id: c.trajectory_id,
    comments: Object.keys(comments).length ? comments : undefined,
    passes: Object.keys(passes).length ? passes : undefined,
  };
}

/** Group trials by `case` id in insertion order. */
export function groupTrialsByCase(trials: readonly TrialRecord[]): Map<string, TrialRecord[]> {
  const cases = new Map<string, TrialRecord[]>();
  for (const t of trials) {
    const list = cases.get(t.case);
    if (list) list.push(t);
    else cases.set(t.case, [t]);
  }
  return cases;
}

/** The chosen `--experiment` name on a run, or null when absent or equal to a remote job name. */
function chosenExperimentOf(raw: Record<string, unknown>, jobId: string | null): string | null {
  const named = typeof raw.experiment === 'string' ? raw.experiment.trim() : '';
  if (!named) return null;
  if (isLocallyRunnableEvalRun(raw)) return named;
  return !jobId || named === jobId ? null : named;
}

/**
 * Decode one wire `runRecord` (`eval-runs-list/v1` or `eval-runs-show/v1`) and optional `cases`
 * into the canonical `EvalRun` model.
 */
export function decodeEvalRun(raw: unknown, rawCases: readonly unknown[] = []): EvalRun | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.run_id !== 'string' || !o.run_id) return null;

  const rawLabels = o.labels && typeof o.labels === 'object' ? (o.labels as Record<string, unknown>) : {};
  const labels: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawLabels)) {
    if (typeof v === 'string') labels[k] = v;
  }

  const rawAgent = o.agent && typeof o.agent === 'object' ? (o.agent as Record<string, unknown>) : {};
  const rawCode = o.code && typeof o.code === 'object' ? (o.code as Record<string, unknown>) : {};
  const rawDataset = o.dataset && typeof o.dataset === 'object' ? (o.dataset as Record<string, unknown>) : {};
  const rawInference = o.inference && typeof o.inference === 'object' ? (o.inference as Record<string, unknown>) : {};
  const hasCounts = !!o.counts && typeof o.counts === 'object';
  const rawCounts = hasCounts ? (o.counts as Record<string, unknown>) : {};
  const rawUsage = o.usage && typeof o.usage === 'object' ? (o.usage as Record<string, unknown>) : {};

  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

  const createdAt = typeof o.created_at === 'string' ? o.created_at : '';
  const finishedAt = typeof o.finished_at === 'string' ? o.finished_at : '';
  const at = finishedAt || createdAt;
  const atMs = at ? Date.parse(at) || 0 : 0;

  const rawState = typeof o.state === 'string' ? o.state : '';
  // Mirrors `google.agents.cli.eval._run_model.normalize_run_state` for cached/legacy wire records.
  const legacyStopped = rawState.toUpperCase() === 'FAILED' && labels.stopped === 'true';
  const state = legacyStopped ? 'STOPPED' : rawState;
  if (legacyStopped) delete labels.stopped;
  const stopped = state.toUpperCase() === 'STOPPED';
  const finished = state.toUpperCase() !== 'RUNNING' && !stopped;

  const rawVerdict = typeof o.verdict === 'string' ? o.verdict.toUpperCase() : '';
  const verdict: EvalRunVerdict | undefined =
    rawVerdict === 'PASS' || rawVerdict === 'FAIL' || rawVerdict === 'INCONCLUSIVE' ? rawVerdict : undefined;
  const evalVerdict = decodeWireEvalVerdict(o.eval_verdict);

  const engine = typeof o.engine === 'string' ? o.engine : '';
  const engineVersion = nonEmptyStr(o.engine_version);
  const rawSource = nonEmptyStr(o.source);
  const source = labels.source || rawSource || engine;

  const datasetId = typeof rawDataset.id === 'string' ? rawDataset.id : '';
  const datasetName = nonEmptyStr(rawDataset.name) ?? datasetId;
  const datasetVersion = nonEmptyStr(rawDataset.version);
  const caseCount = typeof rawDataset.case_count === 'number' && rawDataset.case_count >= 0 ? rawDataset.case_count : undefined;
  const trialsPerCase =
    typeof rawInference.trials_per_case === 'number' && rawInference.trials_per_case >= 1
      ? rawInference.trials_per_case
      : undefined;

  const isGraded = isGradedEvalRun(o);
  const isControl = isControlEvalRun(o);
  const isLocallyRunnable = isLocallyRunnableEvalRun(o);
  const scoringMode: EvalRunScoringMode | undefined =
    o.scoring_mode === 'binary' || o.scoring_mode === 'graded' ? o.scoring_mode : undefined;
  const runnableLocally = typeof o.runnable_locally === 'boolean' ? o.runnable_locally : undefined;

  // Single Batch fallback: `batch_id ?? chosenExperimentName ?? jobId ?? null`.
  // Keeps explicit `--experiment` ahead of a remote job name (see experimentsList.test.tsx).
  const jobId = evalRunJobId(o);
  const experimentName = chosenExperimentOf(o, jobId);
  const rawBatchId = typeof o.batch_id === 'string' ? o.batch_id.trim() : '';
  const batchId = rawBatchId || experimentName || jobId || null;

  const countsTotal = typeof rawCounts.total === 'number' && Number.isFinite(rawCounts.total)
    ? rawCounts.total
    : typeof o.total === 'number' && Number.isFinite(o.total)
      ? o.total
      : 0;
  const countsPassed = typeof rawCounts.passed === 'number' && Number.isFinite(rawCounts.passed)
    ? rawCounts.passed
    : typeof o.passed === 'number' && Number.isFinite(o.passed)
      ? o.passed
      : 0;
  const counts: EvalRunCounts = {
    total: countsTotal,
    passed: countsPassed,
    failed: num(rawCounts.failed),
    errored: num(rawCounts.errored),
    infra_excluded: num(rawCounts.infra_excluded),
    ...(optNum(rawCounts.scored) !== undefined ? { scored: optNum(rawCounts.scored) } : {}),
    ...(optNum(rawCounts.scheduled) !== undefined ? { scheduled: optNum(rawCounts.scheduled) } : {}),
    ...(optNum(rawCounts.trajectories) !== undefined ? { trajectories: optNum(rawCounts.trajectories) } : {}),
    ...(optNum(rawCounts.agent_errors) !== undefined ? { agent_errors: optNum(rawCounts.agent_errors) } : {}),
    ...(optNum(rawCounts.graded) !== undefined ? { graded: optNum(rawCounts.graded) } : {}),
    ...(optNum(rawCounts.judge_errors) !== undefined ? { judge_errors: optNum(rawCounts.judge_errors) } : {}),
    ...(optNum(rawCounts.cases_total) !== undefined ? { cases_total: optNum(rawCounts.cases_total) } : {}),
    ...(optNum(rawCounts.cases_passed) !== undefined ? { cases_passed: optNum(rawCounts.cases_passed) } : {}),
    ...(optNum(rawCounts.cases_failed) !== undefined ? { cases_failed: optNum(rawCounts.cases_failed) } : {}),
  };

  const wireErrorRate = optNum(o.error_rate);
  const errorRate =
    wireErrorRate !== undefined ? wireErrorRate : hasCounts ? (agentErrorRateFromCounts(counts) ?? undefined) : undefined;

  const metrics = decodeMetrics(o.metrics);
  const metricsByName = new Map<string, EvalRunMetric>();
  for (const m of metrics) if (!metricsByName.has(m.name)) metricsByName.set(m.name, m);

  const inputTokens = optNum(rawUsage.input_tokens);
  const cacheTokens = optNum(rawUsage.cache_tokens);
  const outputTokens = optNum(rawUsage.output_tokens);
  const rawCost = optNum(rawUsage.cost_usd);
  // A listing with no token count has no cost either; 0 there means unknown.
  const costUsd = rawCost !== undefined && (rawCost || inputTokens) ? rawCost : undefined;
  const durationSeconds = optNum(rawUsage.duration_seconds);
  const timedTrials = optNum(rawUsage.timed_trials);
  const usage: EvalRunUsage = {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(cacheTokens !== undefined ? { cacheTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(costUsd !== undefined ? { costUsd } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(timedTrials !== undefined ? { timedTrials } : {}),
  };

  const agentName = typeof rawAgent.name === 'string' ? rawAgent.name : '';
  const agentFramework = nonEmptyStr(rawAgent.framework);
  const agentHarness = nonEmptyStr(rawAgent.harness);
  const agentModel = nonEmptyStr(rawAgent.model);
  const definitionVersion = nonEmptyStr(rawAgent.definition_version);
  const definitionScope =
    rawAgent.definition_scope && typeof rawAgent.definition_scope === 'object'
      ? (rawAgent.definition_scope as DefinitionScope)
      : undefined;
  const rawCfg =
    rawAgent.config && typeof rawAgent.config === 'object' ? (rawAgent.config as Partial<CandidateConfig>) : {};
  const configuredModel = nonEmptyStr(rawInference.configured_model) ?? rawCfg.configured_model;

  const harness = agentHarness ?? agentFramework ?? rawCfg.name ?? agentName;
  const fingerprint = labels.fingerprint ?? o.run_id;
  const observedModel = agentModel ?? rawCfg.model_name ?? '';
  const displayModel = observedModel || configuredModel || '';
  const displayName = nonEmptyStr(o.display_name) ?? null;

  const candidate: TrialCandidate = {
    fingerprint,
    harness,
    model: displayModel,
    ...(displayName ? { name: displayName } : {}),
    ...(labels.baseline === 'true' ? { baseline: true } : {}),
  };
  const strArray = (raw: unknown): string[] | undefined => {
    if (!Array.isArray(raw)) return undefined;
    const out = raw.filter((x): x is string => typeof x === 'string' && x.length > 0);
    return out.length ? out : undefined;
  };
  const scalarRecord = (raw: unknown): Record<string, string | number | boolean> | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
        out[k] = v;
      }
    }
    return Object.keys(out).length ? out : undefined;
  };
  const decodeInstructions = (raw: unknown): string | Record<string, string> | undefined => {
    if (typeof raw === 'string' && raw.length > 0) return raw;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string' && v.length > 0) out[k] = v;
      }
      if (Object.keys(out).length) return out;
    }
    return undefined;
  };
  const decodedInstructions = decodeInstructions(rawCfg.instructions);
  const decodedTools = strArray(rawCfg.tools);
  const decodedSubAgents = strArray(rawCfg.sub_agents);
  const decodedPreset = nonEmptyStr(rawCfg.preset);
  const decodedCapabilities = strArray(rawCfg.capabilities);
  const decodedSettings = scalarRecord(rawCfg.settings);
  const config: CandidateConfig = {
    ...rawCfg,
    name: rawCfg.name || harness,
    model_name: rawCfg.model_name || observedModel || undefined,
    ...(configuredModel ? { configured_model: configuredModel } : {}),
    ...(definitionVersion ? { definition_version: definitionVersion } : {}),
    ...(definitionScope ? { definition_scope: definitionScope } : {}),
    ...(decodedInstructions !== undefined ? { instructions: decodedInstructions } : {}),
    ...(decodedTools ? { tools: decodedTools } : {}),
    ...(decodedSubAgents ? { sub_agents: decodedSubAgents } : {}),
    ...(decodedPreset ? { preset: decodedPreset } : {}),
    ...(decodedCapabilities ? { capabilities: decodedCapabilities } : {}),
    ...(decodedSettings ? { settings: decodedSettings } : {}),
    skills: rawCfg.skills ?? splitList(labels.skills),
    mcp_servers: rawCfg.mcp_servers ?? splitList(labels.mcp_servers),
    env: rawCfg.env ?? splitList(labels.env),
  };
  const changedFiles = strArray(rawCode.changed_files);

  const links: { label: string; url: string }[] = [];
  const seenLinks = new Set<string>();
  const userLabels: { key: string; value: string }[] = [];
  const pushLink = (label: string, url: string) => {
    const dedup = `${label}\u0000${url}`;
    if (seenLinks.has(dedup)) return;
    seenLinks.add(dedup);
    links.push({ label, url });
  };
  for (const [key, rawValue] of Object.entries(labels)) {
    if (RESERVED_SYSTEM_LABELS.has(key) || !rawValue) continue;
    if (key.startsWith(LINK_LABEL_PREFIX)) {
      const label = key.slice(LINK_LABEL_PREFIX.length);
      const url = safeHttpsUrl(rawValue);
      // Drop unsafe or malformed link.* entries so they never render as href or fall back to plain labels.
      if (label && url) pushLink(label, url);
      continue;
    }
    const url = safeHttpsUrl(rawValue);
    if (url) pushLink(key, url);
    else userLabels.push({ key, value: rawValue });
  }
  links.sort((a, b) => a.label.localeCompare(b.label) || a.url.localeCompare(b.url));
  userLabels.sort((a, b) => a.key.localeCompare(b.key));

  const trials: TrialRecord[] = [];
  for (const rc of rawCases) {
    const t = decodeTrial(datasetId, createdAt, rc, candidate);
    if (t) trials.push(t);
  }
  const cases = groupTrialsByCase(trials);
  let started: string | null = createdAt || null;
  for (const t of trials) {
    if (t.started_at && (!started || t.started_at < started)) started = t.started_at;
  }

  const conversionNotes = Array.isArray(o.conversion_notes)
    ? o.conversion_notes.filter((n): n is string => typeof n === 'string')
    : undefined;

  return {
    runId: o.run_id,
    state,
    finished,
    stopped,
    ...(verdict ? { verdict } : {}),
    evalVerdict,
    ...(nonEmptyStr(o.error) ? { error: nonEmptyStr(o.error) } : {}),
    engine,
    ...(engineVersion ? { engineVersion } : {}),
    source,
    batchId,
    experimentName,
    jobId,
    displayName,
    createdAt,
    finishedAt,
    started,
    at,
    atMs,
    ...(nonEmptyStr(o.updated_at) ? { updatedAt: nonEmptyStr(o.updated_at) } : {}),
    ...(nonEmptyStr(o.source_path) ? { location: nonEmptyStr(o.source_path) } : {}),
    ...(optNum(o.revision) !== undefined ? { revision: optNum(o.revision) } : {}),
    ...(optNum(o.n_retries) !== undefined ? { retries: optNum(o.n_retries) } : {}),
    incomplete: o.conversion_incomplete === true,
    ...(conversionNotes?.length ? { conversionNotes } : {}),
    isControl,
    isGraded,
    isLocallyRunnable,
    ...(scoringMode ? { scoringMode } : {}),
    ...(runnableLocally !== undefined ? { runnableLocally } : {}),
    agent: {
      name: agentName,
      ...(agentFramework ? { framework: agentFramework } : {}),
      ...(agentHarness ? { harness: agentHarness } : {}),
      ...(agentModel ? { model: agentModel } : {}),
      ...(definitionVersion ? { definitionVersion } : {}),
      ...(definitionScope ? { definitionScope } : {}),
    },
    candidate,
    config,
    code: {
      ...(nonEmptyStr(rawCode.repository) ? { repository: nonEmptyStr(rawCode.repository) } : {}),
      ...(nonEmptyStr(rawCode.commit) ? { commit: nonEmptyStr(rawCode.commit) } : {}),
      ...(nonEmptyStr(rawCode.branch) ? { branch: nonEmptyStr(rawCode.branch) } : {}),
      ...(typeof rawCode.dirty === 'boolean' ? { dirty: rawCode.dirty } : {}),
      ...(changedFiles ? { changedFiles } : {}),
    },
    dataset: {
      id: datasetId,
      name: datasetName,
      ...(datasetVersion ? { version: datasetVersion } : {}),
      ...(caseCount !== undefined ? { caseCount } : {}),
    },
    inference: {
      ...(nonEmptyStr(rawInference.model) ? { model: nonEmptyStr(rawInference.model) } : {}),
      ...(configuredModel ? { configuredModel } : {}),
      ...(trialsPerCase !== undefined ? { trialsPerCase } : {}),
    },
    hasCounts,
    counts,
    ...(errorRate !== undefined ? { errorRate } : {}),
    metrics,
    metricsByName,
    usage,
    labels,
    links,
    userLabels,
    topScore:
      normPercentScore(o.pass_rate) ??
      normPercentScore(o.passRate) ??
      normPercentScore(o.score) ??
      normPercentScore(o.mean_reward),
    trials,
    cases,
  };
}

/** Decode an `eval-runs-list/v1` document once for Overview, Home, Fleet, Runs, and Compare. */
export function decodeEvalRunsDoc(doc: EvalRunListDoc | null | undefined): DecodedEvalRuns {
  if (!doc) return { runs: [], notes: [] };
  const rawRuns = Array.isArray(doc.runs) ? doc.runs : [];
  const runs: EvalRun[] = [];
  for (const r of rawRuns) {
    const decoded = decodeEvalRun(r);
    if (decoded) runs.push(decoded);
  }
  const notes = Array.isArray(doc.notes) ? doc.notes.filter((n): n is string => typeof n === 'string') : [];
  return { runs, notes };
}

/** Decode an `eval-runs-show/v1` detail document into an `EvalRun` with its trials. */
export function decodeEvalRunDetail(doc: EvalRunDoc): EvalRun {
  const decoded = decodeEvalRun(doc.run, Array.isArray(doc.cases) ? doc.cases : []);
  if (!decoded) throw new Error('Invalid eval run record: missing run_id');
  return decoded;
}

/** Read an agent's runs from the Hub (one list call, totals only, no trials). */
export async function readHubRuns(
  hub: HubClient,
  agent: string,
  signal?: AbortSignal,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<DecodedEvalRuns> {
  const doc = fresh
    ? await fetchEvalRunsFresh(hub, agent, signal)
    : await listEvalRunsShared(hub, agent, undefined, signal);
  return decodeEvalRunsDoc(doc);
}

/** Read one run with its trials (`eval-runs-show/v1`) when opened. */
export async function readHubRun(hub: HubClient, agent: string, runId: string, signal?: AbortSignal): Promise<EvalRun> {
  return decodeEvalRunDetail(await hub.getEvalRun(agent, runId, undefined, signal));
}

// ── Shared Overview and filter helpers on EvalRun ───────────────────────────

/** The environment a deployment stage maps to: Dev to `dev`, Staging to `staging`, Prod to `prod`. Build has none. */
export const stageEnv = (stage: AgentStage): string | null => (stage === 'Build' ? null : stage.toLowerCase());

/**
 * Canonical run verdict read directly from the Hub-computed `run.verdict`:
 * - `true`: `PASS` (only on `COMPLETED` runs)
 * - `false`: `FAIL` (on `COMPLETED` or non-stopped `FAILED` runs)
 * - `null`: unfinished, stopped, control, `INCONCLUSIVE`, or absent.
 */
export function runVerdict(run: Pick<EvalRun, 'state' | 'stopped' | 'isControl' | 'verdict'>): boolean | null {
  if ((run.state !== 'COMPLETED' && run.state !== 'FAILED') || run.stopped || run.isControl) return null;
  if (run.verdict === 'PASS') return run.state === 'COMPLETED' ? true : null;
  if (run.verdict === 'FAIL') return false;
  return null;
}

/** Whether a finished run passes (`runVerdict(run) === true`). */
export function runPasses(run: Pick<EvalRun, 'state' | 'stopped' | 'isControl' | 'verdict'>): boolean {
  return runVerdict(run) === true;
}

/** Filter decoded runs to locally runnable runs, newest first (for Overview and Fleet KPIs). */
export function overviewRunsOf(runs: readonly EvalRun[]): EvalRun[] {
  return runs.filter((r) => r.isLocallyRunnable).sort((a, b) => b.at.localeCompare(a.at));
}

/** Canonical job identifier for display/sorting: the job id when present, else `runId`. */
export const runJobId = (run: EvalRun): string => run.jobId ?? run.runId;

/** Decode raw `eval-runs-list/v1` run records into locally runnable `EvalRun`s, newest first. */
export function parseRuns(raw: readonly unknown[]): EvalRun[] {
  const decoded: EvalRun[] = [];
  for (const r of raw) {
    const item = decodeEvalRun(r);
    if (item) decoded.push(item);
  }
  return overviewRunsOf(decoded);
}
