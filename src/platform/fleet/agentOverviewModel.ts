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
 * The Agent Overview's view-model adapter over the hub's canonical `row.lifecycle` (`agents-list/v1`):
 * projects `stage`, `gates`, `blockers`, `loop`, and `next_action` into the Overview ring, Home/Fleet stage cells,
 * and next-best-action button. Hub `lifecycle.py` owns all stage/gate/blocker/next-action rules; while `row.lifecycle`
 * is absent (loading or unstaged), surfaces stay neutral and never guess a stage.
 */
import { ROUTES } from '../../routes.ts';
import type { AgentRow, AgentRowLifecycle, AgentStage, EvalRunListDoc, SignalRecord } from '../../hub/index.ts';
import {
  ACC_HV2_STATUS_EVAL_FAILING,
  ACC_HV2_STATUS_EVAL_REGRESSED,
  ACC_OVERVIEW_EVAL_PASSING,
  ACC_OVERVIEW_NA_EVAL_ONLY,
  ACC_OVERVIEW_NA_EVAL_TRACES,
  ACC_OVERVIEW_NA_NO_ENDPOINT,
  ACC_OVERVIEW_NA_TRACES_ONLY,
} from '../../copy.ts';
import {
  compareEnvPromotion,
  compareEnvServing,
  envKeyOf,
  envTierRoleOf,
  type EnvTierRole,
} from '../../ui/shared/environment.ts';
import { agentEnvironmentPlanOf } from './agentEnvironmentsModel.ts';
import {
  agentEvalSummary,
  evalScoreFormatOf,
  evalVerdictReason,
  runDisplayScore,
  runEffectiveGraded,
  runMetricScore,
  type EvalScoreFormat,
  type EvalVerdict,
} from '../evals/evalVerdict.ts';
import { classifyAttentionSignal, leadAttentionSignal, parseSignalFixRoute } from '../signals/index.ts';
import {
  hasDeployableRow,
  hasEvals,
  hasTraces,
  isDeployedRow,
  isExtensionAgentRow,
  isExtensionRow,
  isGroupRow,
  isUnlisted,
} from '../core/extensionRowsModel.ts';
import { ADLC_STAGE_ORDER, type AdlcStage } from './adlcStage.ts';
import { classifyRowState, isFailingRowState, rowStateMeta } from './rowState.ts';
import {
  decodeEvalRunsDoc,
  overviewRunsOf,
  runPasses,
  stageEnv,
  type EvalRun,
} from '../evals/evalRunModel.ts';

export { ADLC_STAGE_ORDER, stageEnv, type AdlcStage };

/** The four counted stages of the Overview flywheel (`Build -> Evaluate -> Ship -> Operate`). */
export type OverviewStageId = AdlcStage;
export const OVERVIEW_STAGE_ORDER: readonly OverviewStageId[] = ['Build', 'Evaluate', 'Ship', 'Operate'];

/** Reads the canonical `lifecycle` block from an agent's `agents-list/v1` rows when present. */
export function rowLifecycleOf(rows: readonly AgentRow[]): AgentRowLifecycle | null {
  return rows.find((r) => r.lifecycle)?.lifecycle ?? null;
}

/** Eval summary across all engines (ADK and Harbor), built from decoded `EvalRun`s via `evalVerdictFromRuns`. */
interface OverviewEvalSummary {
  runCount: number;
  datasetCount?: number;
  runTimes: readonly number[];
  latest: EvalRun | null;
  baseline: EvalRun | null;
  headlineMetric: string | null;
  best: { score: number; graded: boolean; scoreFormat?: EvalScoreFormat; name: string; datasetName: string } | null;
  verdict: EvalVerdict | null;
  reason: string | null;
}

/** The eval comparison Home's Needs attention opens for a regression (`evalFactFromHubList`: latest run and its baseline). */
interface OverviewEvalCompare {
  latest: string;
  baseline: string | null;
}

/**
 * The row an extension reported for this agent (one of an extension fleet's agents), or null when ACC's own views serve
 * it: the agent has a local repo or a catalog record, whatever an extension lists under the same name. A fleet's own
 * row is no agent: its page is the Fleet page filtered to it (`fleet/group/`). Two fleets can each have an agent of the
 * name, so `scope` (the URL's `fleet` and `target`) picks one when it matches.
 */
export function extensionAgentRow(rows: readonly AgentRow[], scope?: { fleet: string | null; target: string | null }): AgentRow | null {
  if (rows.some((r) => !isExtensionRow(r) && !isUnlisted(r))) return null;
  const scoped = scope?.fleet ? rows.filter((r) => r.fleet === scope.fleet && (!scope.target || r.target === scope.target)) : [];
  const pool = scoped.length ? scoped : rows;
  return pool.find(isExtensionAgentRow) ?? null;
}

/**
 * The extension group row (a fleet's own row) `rows` name, when no agent of that name is ACC's own or an extension's:
 * its page is the Fleet page filtered to it, never an agent Overview. The URL's fleet and target pick one when given.
 */
export function extensionGroupRow(rows: readonly AgentRow[], scope?: { fleet: string | null; target: string | null }): AgentRow | null {
  if (rows.some((r) => !isExtensionRow(r) && !isUnlisted(r)) || rows.some(isExtensionAgentRow)) return null;
  const groups = rows.filter((r) => isExtensionRow(r) && isGroupRow(r));
  const scoped = scope?.fleet ? groups.filter((r) => r.fleet === scope.fleet && (!scope.target || r.target === scope.target)) : [];
  return scoped[0] ?? groups[0] ?? null;
}

export interface OverviewFacts {
  agent: string;
  /** Every `agents-list/v1` row of this agent: its local repo, environments and actors. */
  rows: readonly AgentRow[];
  /** Newest first. */
  runs: readonly EvalRun[];
  /** The id of the revision taking the most traffic in `revisionEnv` (`revisions/v1` `current`). */
  revision: string | null;
  revisionEnv: string | null;
  /** The latest eval run and its explicit baseline, as Home reads them; absent when the agent has no runs. */
  evalCompare?: OverviewEvalCompare | null;
  /** Summary of all eval runs (including Harbor) and their single verdict (`evalVerdictOf`). */
  evalSummary?: OverviewEvalSummary | null;
  /** How many eval datasets the hub lists for the agent (`listEvalDatasets`); absent while unknown. */
  datasets?: number | null;
  /** The revision read is still out: its tile waits instead of reading Not deployed. */
  revisionLoading?: boolean;
  /** Open attention signals from `signals/v1` (`view: 'attention'`). */
  signals?: readonly SignalRecord[];
  /** Local ACC writes allowed (eval run, datasets, improve); defaults to true for pure model callers. */
  canWrite?: boolean;
  /** Cloud/workspace writes allowed (deploy); defaults to `canWrite` (true) for pure model callers. */
  canWriteCloud?: boolean;
}

/**
 * A stage's state: finished behind the current one, the current one, still ahead, or skipped: a stage behind the current
 * one the agent passed without doing (Evaluate, when it was deployed with no eval run).
 */
type StageState = 'done' | 'current' | 'ahead' | 'skipped';

/** What blocks entering a stage, as a kind the UI words. */
export type Blocker =
  | { kind: 'no-eval'; env: string }
  | { kind: 'not-deployed'; env: string }
  | { kind: 'eval.regression'; env: string }
  | { kind: 'eval.below_gate'; env: string }
  | { kind: 'eval.inconclusive'; env: string };

export interface OverviewStage {
  id: OverviewStageId;
  state: StageState;
  /**
   * What blocks entering this stage (stages ahead), or the next one (the current stage); on a skipped stage, what it
   * skipped (no eval for the furthest environment it was deployed to). Null when nothing does.
   */
  blocker: Blocker | null;
  /** The page this ADLC stage opens when clicked. */
  route: string;
  /**
   * The current stage only: the hub's reason for a runtime breach (error rate, latency) or an eval blocker, which the
   * stage says instead of its next step or "Live in production".
   */
  attention?: string;
  /** True when the stage doesn't apply to this entry (Ship and Operate while the agent has no endpoint or local repo). */
  notApplicable?: boolean;
  /** Plain-language note for a stage with no blocker (passing evals on Evaluate, or why Ship/Operate don't apply). */
  note?: string;
}

/** Row states that say the deployment exists (or was recorded) but does not serve. */
export const isFailingRow = (row: AgentRow): boolean => isFailingRowState(row);
/** A catalog record whose cloud resource is gone (`state: 'missing'`): not deployed and not serving. */
const isMissingRow = (row: AgentRow): boolean => classifyRowState(row) === 'missing';
/** A deployment that exists in cloud but failed to start or serve (excludes `missing`, which is not deployed). */
const isFailedDeployRow = (row: AgentRow): boolean => classifyRowState(row) === 'failed';

/** Two environment names are one environment through their alias (`prd` is `prod`, `stg` is `staging`: `envKeyOf`). */
const sameEnv = (a: string | undefined, b: string) => !!a && envKeyOf(a) === envKeyOf(b);

/** A deployment that serves or is about to (serving, ready, deployed, updating): not local, no-endpoint, failing, stopped or unlisted. */
export const isActiveRow = (row: AgentRow): boolean =>
  rowStateMeta(classifyRowState(row)).countsAsActive && !isGroupRow(row);

const hasAnyEval = (facts: Pick<OverviewFacts, 'runs' | 'evalSummary'>) =>
  facts.runs.length > 0 || (facts.evalSummary?.runCount ?? 0) > 0;

function noEndpointStageNote(rows: readonly AgentRow[]): string {
  const e = hasEvals(rows);
  const t = hasTraces(rows);
  if (e && t) return ACC_OVERVIEW_NA_EVAL_TRACES;
  if (e) return ACC_OVERVIEW_NA_EVAL_ONLY;
  if (t) return ACC_OVERVIEW_NA_TRACES_ONLY;
  return ACC_OVERVIEW_NA_NO_ENDPOINT;
}

/**
 * Whether the agent was deployed without Evaluate: Evaluate gate did not pass and has no run
 * evidence while the agent has a deployment. A run that failed is an evaluation, so it never counts here.
 */
export const evalSkipped = (facts: Pick<OverviewFacts, 'rows' | 'runs' | 'evalSummary'>): boolean => {
  const rowLc = rowLifecycleOf(facts.rows);
  const evalGate = rowLc?.gates.find((g) => g.stage === 'Evaluate');
  if (evalGate) return !evalGate.passed && !evalGate.evidence && facts.rows.some(isDeployedRow);
  return !hasAnyEval(facts) && facts.rows.some(isDeployedRow);
};

const isEnvironmentStage = (stage: AdlcStage | AgentStage): stage is Exclude<AgentStage, 'Build'> =>
  stage === 'Dev' || stage === 'Staging' || stage === 'Prod';

/** Projects one ADLC stage's blocker directly from `row.lifecycle.gates`. */
function stageBlockerOf(facts: OverviewFacts, rowLc: AgentRowLifecycle, stage: AdlcStage): Blocker | null {
  if (stage === 'Build') return null;
  const stageGates = rowLc.gates.filter((g) => g.stage === stage);
  if (stageGates.length === 0 || stageGates.some((g) => g.passed)) return null;
  const fullMeta = agentEnvironmentPlanOf(facts.rows);
  const orderedGates = [...stageGates].sort((a, b) => {
    if (!a.env && !b.env) return 0;
    if (!a.env) return 1;
    if (!b.env) return -1;
    return compareEnvPromotion(fullMeta.metaOf(a.env), fullMeta.metaOf(b.env));
  });
  const gate = orderedGates[0];
  const env = gate.env ?? (stage === 'Operate' ? (fullMeta.prodEnv ?? fullMeta.declaredProdEnv ?? 'prod') : 'dev');
  if (gate.blocker) return { kind: gate.blocker, env };
  if (stage === 'Evaluate') return { kind: 'no-eval', env };
  const serving =
    stage === 'Operate'
      ? facts.rows.some((r) => isDeployedRow(r) && !isFailingRow(r) && envTierRoleOf(r) === 'prod')
      : facts.rows.some((r) => isDeployedRow(r) && !isFailingRow(r) && sameEnv(r.env, env));
  return serving ? { kind: 'no-eval', env } : { kind: 'not-deployed', env };
}

/** What stands between the agent and a stage: reads `row.lifecycle.gates` for ADLC stages, or runs/deployments for env stages. */
export function blockerFor(facts: OverviewFacts, stage: AdlcStage | AgentStage): Blocker | null {
  if (stage === 'Build') return null;
  if (isEnvironmentStage(stage)) {
    const env = stageEnv(stage)!;
    if (!facts.runs.some(runPasses)) return { kind: 'no-eval', env };
    if (!facts.rows.some((r) => isActiveRow(r) && sameEnv(r.env, env))) return { kind: 'not-deployed', env };
    return null;
  }
  const rowLc = rowLifecycleOf(facts.rows);
  if (!rowLc?.stage) return null;
  if (!hasDeployableRow(facts.rows) && (stage === 'Ship' || stage === 'Operate')) return null;
  return stageBlockerOf(facts, rowLc, stage);
}

const STAGE_ROUTE: Record<AdlcStage, string> = {
  Build: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  Evaluate: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  Ship: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  Operate: ROUTES.DEV_TOOLS_ADK_MONITORING,
};

/** Reads the return loop ("Production feeds evals": `loop.closes.done` / `loop.lap`) from `row.lifecycle`. */
export function lifecycleLoopOf(facts: OverviewFacts): { closed: boolean; lap: number } {
  const rowLc = rowLifecycleOf(facts.rows);
  if (!rowLc) return { closed: false, lap: 0 };
  return {
    closed: Boolean(rowLc.loop.closes.done),
    lap: Number.isFinite(rowLc.loop.lap) ? rowLc.loop.lap : 0,
  };
}

/** True when the hub reports the Operate -> Build return loop closed. */
export const continuousImprovementActive = (facts: OverviewFacts): boolean => lifecycleLoopOf(facts).closed;

function evalSummaryFromRuns(decoded: readonly EvalRun[]): OverviewEvalSummary | null {
  const summary = agentEvalSummary(decoded);
  if (!summary.scored.length && !summary.verdict) return null;
  const real = summary.scoredReal;
  const latest = summary.scoreRun ?? summary.scored[0] ?? null;
  const headlineMetric = summary.headlineMetric;
  const pool = latest?.dataset.id ? real.filter((r) => r.dataset.id === latest.dataset.id) : real;
  const comparable = headlineMetric ? pool.filter((r) => runMetricScore(r, headlineMetric) !== null) : pool;
  const lowerBetter = summary.headlineDirection === 'lower';
  const metricVal = (r: EvalRun) => runMetricScore(r, headlineMetric) ?? runDisplayScore(r, headlineMetric);
  const bestPool = comparable.length ? comparable : pool.length ? pool : real;
  const bestRun = bestPool.reduce<EvalRun | null>((top, r) => {
    const rv = metricVal(r);
    if (rv === null) return top;
    const tv = top ? metricVal(top) : null;
    return tv === null || (lowerBetter ? rv < tv : rv > tv) ? r : top;
  }, null);
  const bestScore = bestRun ? metricVal(bestRun) : null;
  const datasetIds = new Set(real.map((r) => r.dataset.id).filter(Boolean));
  return {
    runCount: summary.scored.length,
    datasetCount: datasetIds.size,
    runTimes: summary.scored.map((r) => r.atMs).filter((t) => t > 0),
    latest,
    baseline: summary.verdict?.baseline ?? null,
    headlineMetric,
    best:
      bestRun && bestScore !== null
        ? {
            score: bestScore,
            graded: runEffectiveGraded(bestRun, headlineMetric),
            scoreFormat: evalScoreFormatOf(bestRun, headlineMetric),
            name: bestRun.displayName ?? bestRun.experimentName ?? bestRun.runId,
            datasetName: bestRun.dataset.name,
          }
        : null,
    verdict: summary.verdict?.verdict ?? null,
    reason: evalVerdictReason(summary.verdict),
  };
}

/** Summarizes all completed eval runs (ADK and Harbor) and their single verdict from `eval-runs-list/v1`. */
export function evalSummaryOf(doc: EvalRunListDoc | null | undefined): OverviewEvalSummary | null {
  if (!doc) return null;
  return evalSummaryFromRuns(decodeEvalRunsDoc(doc).runs);
}

/**
 * An agent's facts from its `agents-list/v1` rows (carrying `row.lifecycle`) and optional `eval-runs-list/v1`.
 * Every surface that states where an agent is in its lifecycle reads through this adapter.
 */
export function overviewFactsOf(
  agent: string,
  rows: readonly AgentRow[],
  doc: EvalRunListDoc | null | undefined,
  more: Partial<Pick<OverviewFacts, 'revision' | 'revisionEnv' | 'evalCompare' | 'datasets' | 'revisionLoading' | 'signals' | 'canWrite' | 'canWriteCloud'>> = {},
): OverviewFacts {
  const decoded = doc ? decodeEvalRunsDoc(doc).runs : [];
  const evalSummary = doc ? evalSummaryFromRuns(decoded) : null;
  return {
    agent,
    rows,
    runs: overviewRunsOf(decoded),
    revision: more.revision ?? null,
    revisionEnv: more.revisionEnv ?? null,
    ...(evalSummary ? { evalSummary } : {}),
    ...(more.evalCompare !== undefined ? { evalCompare: more.evalCompare } : {}),
    ...(typeof more.datasets === 'number' ? { datasets: more.datasets } : {}),
    ...(more.revisionLoading ? { revisionLoading: true } : {}),
    ...(more.signals ? { signals: more.signals } : {}),
    ...(more.canWrite !== undefined ? { canWrite: more.canWrite } : {}),
    ...(more.canWriteCloud !== undefined ? { canWriteCloud: more.canWriteCloud } : {}),
  };
}

/** Where an agent is in the Overview's flywheel, as a table cell or a map square says it. */
export interface AgentLifecycle {
  /** The Overview's four stages (`overviewStages`), finished, current, ahead and skipped. */
  stages: readonly OverviewStage[];
  current: OverviewStageId;
  /** How many stages are finished behind the current one: the ring's "1 of 4 finished". A skipped stage is not. */
  finished: number;
  /** The stages behind the current one it passed without doing: Evaluate, when it was deployed with no eval run. */
  skipped: readonly OverviewStageId[];
  /** Production feeds evals return loop state (`loop.closes.done` / `loop.lap`). */
  improve: boolean;
  lap?: number;
}

/** The lifecycle the Overview's ring draws for these facts, or `null` when `row.lifecycle.stage` is absent/unstaged. */
export function agentLifecycleOf(facts: OverviewFacts): AgentLifecycle | null {
  const rowLc = rowLifecycleOf(facts.rows);
  if (!rowLc?.stage) return null;
  const stages = overviewStages(facts);
  const loop = lifecycleLoopOf(facts);
  return {
    stages,
    current: rowLc.stage,
    finished: stages.filter((s) => s.state === 'done').length,
    skipped: stages.filter((s) => s.state === 'skipped').map((s) => s.id),
    improve: loop.closed,
    lap: loop.lap,
  };
}

/**
 * Whether the Overview draws a lifecycle for these rows: never for an agent an extension serves (its Overview reads the
 * extension's panels, ACC adds no checks of its own) or an extension fleet's own row (it opens the Fleet page).
 */
export const lifecycleTracked = (rows: readonly AgentRow[]): boolean =>
  rows.length > 0 && extensionAgentRow(rows) === null && extensionGroupRow(rows) === null;

/**
 * The four Overview flywheel stages (`Build`, `Evaluate`, `Ship`, `Operate`), projected directly from `row.lifecycle`
 * (`agents-list/v1`). Returns neutral `ahead` stages while `row.lifecycle` is absent or unstaged.
 */
export function overviewStages(facts: OverviewFacts): OverviewStage[] {
  const deployable = hasDeployableRow(facts.rows);
  const naNote = !deployable ? noEndpointStageNote(facts.rows) : undefined;
  const rowLc = rowLifecycleOf(facts.rows);
  if (!rowLc?.stage) {
    return OVERVIEW_STAGE_ORDER.map((id) => ({
      id,
      state: 'ahead',
      blocker: null,
      route: STAGE_ROUTE[id],
      ...(!deployable && (id === 'Ship' || id === 'Operate') ? { notApplicable: true, note: naNote } : {}),
    }));
  }

  const current = rowLc.stage;
  const at = OVERVIEW_STAGE_ORDER.indexOf(current);
  const lead = leadAttentionSignal((facts.signals ?? []).filter((s) => s.kind !== 'deploy.missing'), facts.agent);
  const leadKind = lead ? classifyAttentionSignal(lead) : null;
  const leadReason = lead ? lead.reason.trim() || lead.title.trim() : undefined;
  const evalGate = rowLc.gates.find((g) => g.stage === 'Evaluate');
  const skippedEnv = evalSkipped(facts)
    ? (evalGate?.env ?? agentEnvironmentPlanOf(facts.rows.filter((r) => !isMissingRow(r))).furthestEnv)
    : undefined;
  const evalPassed = Boolean(evalGate?.passed);

  return OVERVIEW_STAGE_ORDER.map((id, i) => {
    if (!deployable && (id === 'Ship' || id === 'Operate')) {
      return { id, state: 'ahead', blocker: null, route: STAGE_ROUTE[id], notApplicable: true, note: naNote };
    }
    const skipped = i < at && id === 'Evaluate' && !!skippedEnv;
    const state: StageState = skipped ? 'skipped' : i < at ? 'done' : i === at ? 'current' : 'ahead';
    let blocker: Blocker | null = skipped && skippedEnv ? { kind: 'no-eval', env: envKeyOf(skippedEnv) } : null;
    let attention: string | undefined;
    let note: string | undefined;

    if (state === 'current') {
      if (rowLc.blockers.length) attention = rowLc.blockers[0].reason;
      if (leadReason && (leadKind === 'error-rate' || leadKind === 'latency')) attention = leadReason;
      if (id === 'Ship' && leadReason && leadKind === 'deploy-failed') attention = leadReason;

      if (!deployable && id === 'Evaluate') {
        if (facts.evalSummary?.verdict === 'regressed') {
          attention = attention ?? facts.evalSummary.reason ?? ACC_HV2_STATUS_EVAL_REGRESSED;
        } else if (facts.evalSummary?.verdict === 'failing') {
          attention = attention ?? facts.evalSummary.reason ?? ACC_HV2_STATUS_EVAL_FAILING;
        } else {
          blocker = stageBlockerOf(facts, rowLc, id);
          if (!blocker && facts.evalSummary?.verdict !== 'finished' && (evalPassed || facts.evalSummary?.verdict === 'passing')) {
            note = ACC_OVERVIEW_EVAL_PASSING;
          }
        }
      } else if (id === 'Evaluate' && leadKind === 'eval-regression') {
        attention = attention ?? leadReason ?? ACC_HV2_STATUS_EVAL_REGRESSED;
        blocker = stageBlockerOf(facts, rowLc, id);
      } else if (id === 'Operate') {
        blocker = stageBlockerOf(facts, rowLc, 'Operate');
      } else {
        const nextStage = OVERVIEW_STAGE_ORDER[i + 1];
        blocker = stageBlockerOf(facts, rowLc, id) ?? (nextStage ? stageBlockerOf(facts, rowLc, nextStage) : null);
      }
    } else if (state === 'ahead') {
      blocker = stageBlockerOf(facts, rowLc, id);
    }
    return { id, state, blocker, route: STAGE_ROUTE[id], ...(attention ? { attention } : {}), ...(note ? { note } : {}) };
  });
}

type NextBestActionKind =
  | 'deploy-failed'
  | 'error-rate'
  | 'latency'
  | 'eval-regressed'
  | 'attention'
  | 'eval-failed'
  | 'create-dataset'
  | 'run-eval'
  | 'deploy'
  | 'improve'
  | 'monitor'
  | 'view';

export interface NextBestAction {
  kind: NextBestActionKind;
  /** The page that does it, and the query it opens with (the agent stays). */
  route: string;
  /** Hub-supplied label from `row.lifecycle.next_action.label`; rendered verbatim when present. */
  label?: string;
  params?: Record<string, string>;
  /** The row behind it: the failing deployment, the row needing attention. */
  row?: AgentRow;
  /** The hub's reason for a signal or blocker, the action's why. */
  reason?: string;
  /** The environment it is about, when it has one. */
  env?: string;
  /** Resolved tier of `env` (so custom prod-tier names like `eu-live` carry their tier to spot/copy callers). */
  envTier?: EnvTierRole | null;
  /** The blocker it clears. */
  blocker?: Blocker;
  /** Why the viewer can't do the step themselves (`missing_role_hint`). */
  role?: string;
}

const HUB_LIFECYCLE_ROUTE: Readonly<Record<string, { route: string; kind: NextBestActionKind }>> = {
  datasets: { route: ROUTES.DEV_TOOLS_ADK_DATASETS, kind: 'create-dataset' },
  'eval-runs': { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, kind: 'run-eval' },
  deployments: { route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, kind: 'deploy' },
  monitoring: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, kind: 'monitor' },
  traces: { route: ROUTES.DEV_TOOLS_ADK_TRACES, kind: 'improve' },
  playground: { route: ROUTES.DEV_TOOLS_ADK_PLAYGROUND, kind: 'attention' },
};

/** The Eval runs query that opens a regression: the compare Home builds (`?compare=<baseline>,<latest>`), else the run. */
function regressionParams(compare: OverviewEvalCompare | null | undefined): Record<string, string> | undefined {
  if (!compare?.latest) return undefined;
  return compare.baseline ? { compare: `${compare.baseline},${compare.latest}` } : { run: compare.latest };
}

/** The Traces list filtered to failed runs (`?failed=1`), where a failing trace becomes an eval case. */
const TRACES_FAILED_PARAMS: Readonly<Record<string, string>> = { failed: '1' };

const SIGNAL_ROUTE_PAGE: Readonly<Record<string, string>> = {
  deployments: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  monitoring: ROUTES.DEV_TOOLS_ADK_MONITORING,
  'eval-runs': ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  evals: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  datasets: ROUTES.DEV_TOOLS_ADK_DATASETS,
  traces: ROUTES.DEV_TOOLS_ADK_TRACES,
  playground: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  overview: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
};

function signalFixRouteOf(signal: SignalRecord, fallbackRoute: string): { route: string; params?: Record<string, string> } {
  const parsed = parseSignalFixRoute(signal);
  const route = (parsed.segment && SIGNAL_ROUTE_PAGE[parsed.segment]) || fallbackRoute;
  return Object.keys(parsed.params).length > 0 ? { route, params: parsed.params } : { route };
}

/**
 * The one next best action, adapting `row.lifecycle.next_action` with live deployment failures,
 * typed `signals/v1` error classes, and viewer permissions (`you_can` / `missing_role_hint`).
 */
export function nextBestAction(facts: OverviewFacts): NextBestAction {
  const { rows } = facts;
  const failing = rows.find(isFailedDeployRow);
  if (failing) return { kind: 'deploy-failed', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, row: failing, env: failing.env };

  const rowLc = rowLifecycleOf(rows);
  const hubAction = rowLc?.next_action;
  const hasHubAction = Boolean(rowLc && hubAction?.label?.trim() && hubAction.route?.trim());
  const canWrite = facts.canWrite !== false;
  const canWriteCloud = canWrite && facts.canWriteCloud !== false;
  const can = new Set(rows.flatMap((r) => r.you_can));
  const canDeploy = canWriteCloud && can.has('deploy');
  const canEval = canWrite && can.has('eval');
  const role = rows.find((r) => r.missing_role_hint)?.missing_role_hint;

  const lead = leadAttentionSignal((facts.signals ?? []).filter((s) => s.kind !== 'deploy.missing'), facts.agent);
  if (lead) {
    const cls = classifyAttentionSignal(lead);
    const reason = lead.reason.trim() || lead.title.trim();
    const base = { ...(lead.env ? { env: lead.env } : {}), ...(reason ? { reason } : {}) };
    if (cls === 'deploy-failed') return { kind: 'deploy-failed', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, ...base };
    if (cls === 'error-rate') return { kind: 'error-rate', route: ROUTES.DEV_TOOLS_ADK_MONITORING, ...base };
    if (cls === 'latency') return { kind: 'latency', route: ROUTES.DEV_TOOLS_ADK_MONITORING, ...base };
    if (cls === 'eval-regression') {
      const { params: routeParams } = signalFixRouteOf(lead, ROUTES.DEV_TOOLS_ADK_EVAL_RUNS);
      const params = routeParams ?? regressionParams(facts.evalCompare);
      return { kind: 'eval-regressed', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ...(params ? { params } : {}), ...base };
    }
    if (cls === 'eval-below-gate') {
      const { params: routeParams } = signalFixRouteOf(lead, ROUTES.DEV_TOOLS_ADK_EVAL_RUNS);
      const params = routeParams ?? (facts.evalCompare?.latest ? { run: facts.evalCompare.latest } : undefined);
      return { kind: 'eval-failed', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ...(params ? { params } : {}), ...base };
    }
    if (cls === 'eval-inconclusive') {
      const { params: routeParams } = signalFixRouteOf(lead, ROUTES.DEV_TOOLS_ADK_EVAL_RUNS);
      if (!canEval) {
        return { kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ...(routeParams ? { params: routeParams } : {}), ...(role ? { role } : {}), ...base };
      }
      return { kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ...(routeParams ? { params: routeParams } : {}), ...base };
    }
    // Arbitrary admitted signals (budget, spend, security, custom) never override an explicit lifecycle.next_action.
    if (!hasHubAction) {
      const fallback = rows.some((r) => r.target !== 'local') ? ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS : ROUTES.DEV_TOOLS_ADK_PLAYGROUND;
      const { route, params } = signalFixRouteOf(lead, fallback);
      return { kind: 'attention', route, ...(params ? { params } : {}), ...base };
    }
  }

  if (!rowLc || !hubAction?.label?.trim() || !hubAction.route?.trim()) {
    return { kind: 'view', route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW };
  }

  const deployable = hasDeployableRow(rows);
  const stages = overviewStages(facts);
  const current = stages.find((s) => s.state === 'current');
  const blocker = current?.blocker ?? null;
  const fullMeta = agentEnvironmentPlanOf(rows);

  const rawRoute = hubAction.route.trim();
  const slug = rawRoute.startsWith('/') ? (rawRoute.split('/').filter(Boolean).at(-1) ?? rawRoute) : rawRoute;
  const mapped = HUB_LIFECYCLE_ROUTE[slug];
  const route = mapped?.route ?? (rawRoute.startsWith('/') ? rawRoute : ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW);
  const leadBlocker = rowLc.blockers[0];
  const reason = leadBlocker?.reason;
  const label = hubAction.label.trim();

  let kind: NextBestActionKind = mapped?.kind ?? 'view';
  let params: Record<string, string> | undefined;
  let env: string | undefined = hubAction.env ?? undefined;
  let useHubLabel = true;
  let actionBlocker: Blocker | undefined;

  if (leadBlocker?.kind === 'eval.regression') {
    kind = 'eval-regressed';
    params = regressionParams(facts.evalCompare);
  } else if (leadBlocker?.kind === 'eval.below_gate') {
    kind = 'eval-failed';
    params = facts.evalCompare?.latest ? { run: facts.evalCompare.latest } : undefined;
  } else if (leadBlocker?.kind === 'eval.inconclusive' || leadBlocker?.kind === 'eval.stale') {
    if (canEval) {
      kind = 'run-eval';
    } else {
      kind = 'view';
      useHubLabel = false;
    }
  } else if (leadBlocker?.kind === 'alert.missing') {
    kind = 'monitor';
  } else if (!deployable) {
    if (route === ROUTES.DEV_TOOLS_ADK_EVAL_RUNS && facts.evalSummary?.verdict === 'regressed') {
      kind = 'eval-regressed';
      params = regressionParams(facts.evalCompare);
    } else {
      kind = 'view';
    }
  } else if (route === ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) {
    env = env ?? blocker?.env ?? (rowLc.stage === 'Ship' ? (fullMeta.declaredProdEnv ?? 'prod') : 'dev');
    if (canDeploy) {
      kind = 'deploy';
      params = { deploy: '1', ...(env ? { deployEnv: env } : {}) };
    } else {
      kind = 'view';
      useHubLabel = false;
      actionBlocker = blocker ?? (env ? { kind: 'not-deployed', env } : undefined);
    }
  } else if (route === ROUTES.DEV_TOOLS_ADK_TRACES) {
    if (canEval) {
      kind = 'improve';
      const prodEnv = env ?? fullMeta.prodEnv ?? undefined;
      env = prodEnv;
      params = { ...TRACES_FAILED_PARAMS, ...(prodEnv ? { env: prodEnv } : {}) };
    } else {
      return { kind: 'monitor', route: ROUTES.DEV_TOOLS_ADK_MONITORING };
    }
  } else if (route === ROUTES.DEV_TOOLS_ADK_EVAL_RUNS || route === ROUTES.DEV_TOOLS_ADK_DATASETS) {
    if (!canEval) {
      kind = 'view';
      useHubLabel = false;
      const evalBlocker = blocker ?? stageBlockerOf(facts, rowLc, 'Evaluate');
      actionBlocker = evalBlocker ?? undefined;
      env = env ?? evalBlocker?.env;
    } else {
      const evalBlocker = blocker ?? stageBlockerOf(facts, rowLc, 'Evaluate');
      env = env ?? evalBlocker?.env;
      actionBlocker = evalBlocker ?? undefined;
    }
  }

  const envTier = env ? fullMeta.metaOf(env).tier : undefined;
  return {
    kind,
    route,
    ...(useHubLabel ? { label } : {}),
    ...(params ? { params } : {}),
    ...(reason ? { reason } : {}),
    ...(env ? { env, envTier } : {}),
    ...(actionBlocker ? { blocker: actionBlocker } : {}),
    ...(!useHubLabel && role ? { role } : {}),
  };
}

/** The flywheel stage whose work an action is: evals in Evaluate, deploys in Ship, runtime fixes and the loop in Operate. */
const NBA_STAGE: Partial<Readonly<Record<NextBestActionKind, OverviewStageId>>> = {
  'create-dataset': 'Evaluate',
  'run-eval': 'Evaluate',
  'eval-failed': 'Evaluate',
  'eval-regressed': 'Evaluate',
  deploy: 'Ship',
  'deploy-failed': 'Ship',
  'error-rate': 'Operate',
  latency: 'Operate',
  monitor: 'Operate',
  improve: 'Operate',
};

/** The stage an action works in; a `view` opens the page of the step it waits on. Null for an `attention` item. */
export function nbaWorkStageOf(nba: NextBestAction): OverviewStageId | null {
  if (nba.kind === 'view') {
    if (nba.route === ROUTES.DEV_TOOLS_ADK_EVAL_RUNS) return 'Evaluate';
    if (nba.route === ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS) return 'Ship';
    return null;
  }
  return NBA_STAGE[nba.kind] ?? null;
}

/**
 * The stage item that holds the next best action (the "Run an eval" action
 * sits on the Evaluate module): the stage the action works in when the agent skipped it, so Run an eval sits on
 * a skipped Evaluate; else the current stage, the step the agent is on.
 */
export function nbaStageOf(stages: readonly Pick<OverviewStage, 'id' | 'state'>[], nba: NextBestAction): OverviewStageId {
  const current = stages.find((s) => s.state === 'current')?.id ?? 'Build';
  const work = nbaWorkStageOf(nba);
  return work && stages.find((s) => s.id === work)?.state === 'skipped' ? work : current;
}

/** The environments the agent is deployed to, in promotion order (`tier`, then manifest `order`, then name). */
export function deployedEnvs(rows: readonly AgentRow[]): string[] {
  const byKey = new Map<string, AgentRow>();
  for (const r of rows.filter(isDeployedRow)) {
    if (r.env && !byKey.has(envKeyOf(r.env))) byKey.set(envKeyOf(r.env), r);
  }
  return [...byKey.values()].sort(compareEnvPromotion).map((r) => r.env!);
}

/** The environment whose revisions the page reads: the highest-tier serving environment (Production first). */
export function revisionEnvOf(rows: readonly AgentRow[]): string | null {
  const live = rows.filter((r) => isDeployedRow(r) && !isFailingRow(r) && !!r.env);
  if (!live.length) return null;
  return [...live].sort(compareEnvServing)[0].env ?? null;
}

