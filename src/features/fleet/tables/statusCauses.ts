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
 * Hub-backed agent status causes: maps Hub `AgentGroup` / `AgentRow[]` + `FleetEvalFact` into ordered causes (error first, then
 * warning), each once, with its glyph for the hover card's Fix CTA button (body text stays
 * icon-free), its two or three words for the Status cell (`short`), the filter key those words go by
 * (`key`), the hub's sentence for the hover card (`words`), and its Fix destination. Typed attention causes read
 * `signals/v1` (`classifyAttentionSignal`).
 *
 * The Status column, its header filter, its sort, the table's search and the row's name all read `statusSummaryOf`
 * through `withStatusWords`, so a filter option is a word the column shows and its count is the rows that show it.
 */
import { ROUTES } from '../../../routes.ts';
import type { AgentRow, SignalRecord } from '../../../hub/types.ts';
import { envLabelOf } from '../../../ui/shared/environment.ts';
import { classifyAttentionSignal, parseSignalFixRoute } from '../../../platform/signals/index.ts';
import { classifyRowState } from '../../../platform/fleet/rowState.ts';
import { hasDeployableRow } from '../../../platform/core/extensionRowsModel.ts';
import { isEndpointRow, isListedAgentRow, isRegisteredNoRecordRow, rowAttention } from '../../../platform/fleet/fleetFacts.ts';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { formatEvalSummaryScore } from '../../../platform/evals/evalVerdict.ts';
import type { AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import { ACC_REGISTER_AGENT_ICON } from '../../../platform/fleet/hubAddModel.ts';
import {
  ACC_EVAL_RUN_INCONCLUSIVE,
  ACC_EVAL_VERDICT_PASSING,
  ACC_HEALTH_LABEL,
  ACC_HV2_STATUS_APPROVAL,
  ACC_HV2_STATUS_APPROVAL_DETAIL,
  ACC_HV2_STATUS_DEPLOY_FAILED,
  ACC_HV2_STATUS_DEPLOY_MISSING,
  ACC_HV2_STATUS_ERROR_RATE,
  ACC_HV2_STATUS_EVAL_FAILING,
  ACC_HV2_STATUS_EVAL_REGRESSED,
  ACC_HV2_STATUS_LATENCY,
  ACC_HV2_STATUS_RECORD_MISSING,
  ACC_HV2_STATUS_UNLISTED,
  ACC_O28_STATUS_NONE,
  ACC_STATUS_FIX_DEPLOY,
  ACC_STATUS_FIX_EVAL,
  ACC_STATUS_FIX_MONITOR,
  ACC_STATUS_FIX_OVERVIEW,
  ADK_EXP_STATUS_FINISHED,
  ADK_FLEET_MAP_TARGET_NONE,
  REGISTER_BUTTON,
  accHv2DeployFailedIn,
  accHv2DeployMissingIn,
  accHv2EvalCasesRegressed,
  accHv2EvalFailingDetail,
  accHv2EvalFell,
  accRecordMissingStatusDetail,
  accUnlistedStatusDetail,
} from '../../../copy.ts';

export type StatusSeverity = 'error' | 'warning' | 'healthy' | 'neutral';
type StatusCauseKind = 'deploy' | 'eval' | 'approval' | 'attention' | 'register';

export interface StatusCause {
  kind: StatusCauseKind;
  severity: 'error' | 'warning' | 'neutral';
  glyph: string;
  /** The hub's sentence, as the hover card lists it. */
  words: string;
  /** Two or three words for the Status cell. */
  short: string;
  /** The Status filter's id for `short` (`STATUS_KEY`, or the words as a slug for a phrase the hub sent). */
  key: string;
  task: string;
  route: string;
  query: Record<string, string>;
  unlistedRow?: AgentRow;
}

export interface AgentStatusSummary {
  severity: StatusSeverity;
  word: string;
  /** The Status filter's id for `word`: what `?status=` holds. */
  key: string;
  causes: readonly StatusCause[];
}

/**
 * A status's ink: only a problem takes status color. The Status column paints it on the words, with no glyph:
 * Deploy failed in error ink, High latency in warning ink, Healthy and Not deployed in
 * primary ink. The fact tables (`FactState`) paint it on their marks; a healthy mark is primary ink too.
 */
export const STATUS_TONE_INK: Readonly<Record<StatusSeverity, string>> = {
  error: 'text-ui-error',
  warning: 'text-ui-warning',
  healthy: 'text-ui-on-surface',
  neutral: 'text-ui-on-surface',
};

/** The Status filter's ids for the words the cell can show; a phrase the hub sent goes by its slug (`keyOfWord`). */
export const STATUS_KEY = {
  deployFailed: 'deploy-failed',
  deployMissing: 'deployment-missing',
  errorRate: 'error-rate',
  latency: 'latency',
  evalRegressed: 'eval-regressed',
  evalFailing: 'eval-failing',
  approval: 'approval',
  warning: 'warning',
  healthy: 'healthy',
  passing: 'passing',
  finished: 'finished',
  notDeployed: 'not-deployed',
  unlisted: 'unlisted',
  recordMissing: 'record-missing',
} as const;

/** The classified causes, worst first: the order the Status filter lists and the column sorts them in. */
const CAUSE_ORDER: readonly string[] = [
  STATUS_KEY.deployFailed,
  STATUS_KEY.deployMissing,
  STATUS_KEY.errorRate,
  STATUS_KEY.latency,
  STATUS_KEY.evalRegressed,
  STATUS_KEY.evalFailing,
  STATUS_KEY.approval,
];

const WORD_KEY: Readonly<Record<string, string>> = {
  [ACC_HV2_STATUS_DEPLOY_FAILED]: STATUS_KEY.deployFailed,
  [ACC_HV2_STATUS_DEPLOY_MISSING]: STATUS_KEY.deployMissing,
  [ACC_HV2_STATUS_ERROR_RATE]: STATUS_KEY.errorRate,
  [ACC_HV2_STATUS_LATENCY]: STATUS_KEY.latency,
  [ACC_HV2_STATUS_EVAL_REGRESSED]: STATUS_KEY.evalRegressed,
  [ACC_HV2_STATUS_EVAL_FAILING]: STATUS_KEY.evalFailing,
  [ACC_HV2_STATUS_APPROVAL]: STATUS_KEY.approval,
  [ACC_HEALTH_LABEL.warning]: STATUS_KEY.warning,
  [ACC_EVAL_VERDICT_PASSING]: STATUS_KEY.passing,
  [ADK_EXP_STATUS_FINISHED]: STATUS_KEY.finished,
};

/** A word's filter id: a classified word's own key, else the words as a slug ("Older build" → `older-build`). */
const keyOfWord = (word: string): string =>
  WORD_KEY[word] ??
  (word
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') ||
    STATUS_KEY.warning);

const PRIORITY: Readonly<Record<StatusCause['severity'], number>> = { error: 0, warning: 1, neutral: 2 };

/** One cause per sentence: eval and approval causes dedupe across signals and row facts (no "+1" twin). */
function pushUnique(list: StatusCause[], next: StatusCause): void {
  if (
    !list.some(
      (item) =>
        item.words === next.words ||
        (item.kind === 'eval' && next.kind === 'eval') ||
        (item.kind === 'approval' && next.kind === 'approval'),
    )
  ) {
    list.push(next);
  }
}

/** The longest hub phrase the Status cell shows as it stands ("Older build"). */
const SHORT_MAX = 24;
/** Where a long hub phrase's detail starts: "near budget ($8.46 of $10.00)", "paused: spend cap reached". */
const PHRASE_DETAIL = /\s*(?:\(|:|;|,|\s[-\u2013\u2014]\s)/;
const sentenceCase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/**
 * A hub phrase in the cell's few words: the phrase when it is short, else its head before the detail ("Near budget"),
 * else Warning (the hover card's heading). Never "Needs attention".
 */
export function shortOf(words: string): string {
  const t = words.trim();
  if (t && t.length <= SHORT_MAX) return sentenceCase(t);
  const head = t.split(PHRASE_DETAIL)[0]?.trim() ?? '';
  return head.length >= 2 && head.length <= SHORT_MAX ? sentenceCase(head) : ACC_HEALTH_LABEL.warning;
}

/** What an eval regression measured: its pass rate or score against the baseline, else the cases that turned. */
function evalRegressionWords(latest: NonNullable<FleetEvalFact['latest']>): string {
  if (latest.delta !== null && latest.delta < 0) {
    return accHv2EvalFell(
      formatEvalSummaryScore(latest.passRate - latest.delta / 100, latest.scoreFormat),
      formatEvalSummaryScore(latest.passRate, latest.scoreFormat),
    );
  }
  return accHv2EvalCasesRegressed(latest.regressed);
}

const attentionCause = (r: AgentRow, words: string, task: string, route: string, query: Record<string, string>): StatusCause => {
  const short = shortOf(words);
  return { kind: 'attention', severity: 'warning', glyph: r.missing_role_hint ? 'lock' : 'warning', words, short, key: keyOfWord(short), task, route, query };
};

const SIGNAL_FIX_PAGE: Readonly<Record<string, { route: string; task: string }>> = {
  deployments: { route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, task: ACC_STATUS_FIX_DEPLOY },
  monitoring: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, task: ACC_STATUS_FIX_MONITOR },
  'eval-runs': { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, task: ACC_STATUS_FIX_EVAL },
  evals: { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, task: ACC_STATUS_FIX_EVAL },
};

function signalDestinationOf(signal: SignalRecord, agent: string): { route: string; task: string; query: Record<string, string> } {
  const parsed = parseSignalFixRoute(signal);
  const dest = (parsed.segment && SIGNAL_FIX_PAGE[parsed.segment]) || { route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, task: ACC_STATUS_FIX_OVERVIEW };
  return { ...dest, query: { app: agent } };
}

/** Extracts ordered status causes from Hub rows, optional eval summary, and typed `signals/v1` (worst first). */
export function statusCausesOf(group: AgentGroup, evalFact?: FleetEvalFact, signals?: readonly SignalRecord[]): StatusCause[] {
  const causes: StatusCause[] = [];

  if (group.status === 'unlisted') {
    const primaryRow = group.rows[0];
    const where = primaryRow?.where?.trim() ?? '';
    causes.push({
      kind: 'register',
      severity: 'neutral',
      glyph: ACC_REGISTER_AGENT_ICON,
      words: accUnlistedStatusDetail(group.runtime, where),
      short: ACC_HV2_STATUS_UNLISTED,
      key: STATUS_KEY.unlisted,
      task: REGISTER_BUTTON,
      route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      query: { app: group.agent },
      ...(primaryRow ? { unlistedRow: primaryRow } : {}),
    });
    for (const r of group.rows) {
      const rawAttention = typeof r.attention === 'string' ? r.attention.trim() : '';
      const rowKind = classifyRowState(r);
      if (rowKind === 'failed' || rowKind === 'missing') {
        const missing = rowKind === 'missing';
        pushUnique(causes, {
          kind: 'deploy',
          severity: 'error',
          glyph: 'cloud_off',
          words:
            rawAttention ||
            (missing
              ? r.env
                ? accHv2DeployMissingIn(envLabelOf(r.env))
                : ACC_HV2_STATUS_DEPLOY_MISSING
              : r.env
                ? accHv2DeployFailedIn(envLabelOf(r.env))
                : ACC_HV2_STATUS_DEPLOY_FAILED),
          short: missing ? ACC_HV2_STATUS_DEPLOY_MISSING : ACC_HV2_STATUS_DEPLOY_FAILED,
          key: missing ? STATUS_KEY.deployMissing : STATUS_KEY.deployFailed,
          task: REGISTER_BUTTON,
          route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
          query: { app: group.agent },
        });
      } else if (rawAttention) {
        pushUnique(causes, attentionCause(r, rawAttention, REGISTER_BUTTON, ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: group.agent }));
      }
    }
    return causes;
  }

  if (group.rows.some(isRegisteredNoRecordRow)) {
    const primaryRow = group.rows.find(isRegisteredNoRecordRow) ?? group.rows[0];
    const where = primaryRow?.where?.trim() ?? '';
    causes.push({
      kind: 'register',
      severity: 'neutral',
      glyph: ACC_REGISTER_AGENT_ICON,
      words: accRecordMissingStatusDetail(group.runtime, where),
      short: ACC_HV2_STATUS_RECORD_MISSING,
      key: STATUS_KEY.recordMissing,
      task: REGISTER_BUTTON,
      route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      query: { app: group.agent },
      ...(primaryRow ? { unlistedRow: primaryRow } : {}),
    });
  }

  for (const r of group.rows) {
    if (!isListedAgentRow(r) || !isEndpointRow(r)) continue;
    const rowKind = classifyRowState(r);
    if (rowKind === 'failed' || rowKind === 'missing') {
      const missing = rowKind === 'missing';
      const attn = rowAttention(r);
      const words = typeof attn === 'string'
        ? attn.trim()
        : missing
          ? r.env
            ? accHv2DeployMissingIn(envLabelOf(r.env))
            : ACC_HV2_STATUS_DEPLOY_MISSING
          : r.env
            ? accHv2DeployFailedIn(envLabelOf(r.env))
            : ACC_HV2_STATUS_DEPLOY_FAILED;
      pushUnique(causes, {
        kind: 'deploy',
        severity: 'error',
        glyph: 'cloud_off',
        words,
        short: missing ? ACC_HV2_STATUS_DEPLOY_MISSING : ACC_HV2_STATUS_DEPLOY_FAILED,
        key: missing ? STATUS_KEY.deployMissing : STATUS_KEY.deployFailed,
        task: ACC_STATUS_FIX_DEPLOY,
        route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
        query: { app: group.agent, ...(r.env ? { env: r.env } : {}) },
      });
    }
  }

  const typedRowExtensions = new Set(
    group.rows
      .filter((r) => {
        if (!r.extension) return false;
        const rk = classifyRowState(r);
        return (r.approvals_waiting ?? 0) > 0 || rk === 'failed' || rk === 'missing';
      })
      .map((r) => r.extension!),
  );
  const signalSources = new Set<string>();
  let hasTypedErrorOrLatency = false;
  let hasTypedEval = false;
  for (const s of signals ?? []) {
    if (s.agent !== group.agent || s.state !== 'open' || !s.admitted_to_attention) continue;
    if (s.kind.endsWith('.attention') && typedRowExtensions.has(s.source)) continue;
    const words = s.reason.trim() || s.title.trim();
    if (s.kind.startsWith('approvals.')) {
      signalSources.add(s.source);
      pushUnique(causes, {
        kind: 'approval',
        severity: 'warning',
        glyph: 'pending',
        words: words || ACC_HV2_STATUS_APPROVAL_DETAIL,
        short: ACC_HV2_STATUS_APPROVAL,
        key: STATUS_KEY.approval,
        task: ACC_STATUS_FIX_OVERVIEW,
        route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
        query: { app: group.agent },
      });
      continue;
    }
    const cls = classifyAttentionSignal(s);
    if (cls === 'deploy-failed' || cls === 'deploy-missing') {
      // Failed/missing deploy rows are already projected above with their environment.
      continue;
    }
    if (cls === 'eval-regression' || cls === 'eval-below-gate' || cls === 'eval-inconclusive') {
      hasTypedEval = true;
      const short =
        cls === 'eval-below-gate'
          ? ACC_HV2_STATUS_EVAL_FAILING
          : cls === 'eval-inconclusive'
            ? ACC_EVAL_RUN_INCONCLUSIVE
            : ACC_HV2_STATUS_EVAL_REGRESSED;
      const key =
        cls === 'eval-below-gate'
          ? STATUS_KEY.evalFailing
          : cls === 'eval-inconclusive'
            ? keyOfWord(ACC_EVAL_RUN_INCONCLUSIVE)
            : STATUS_KEY.evalRegressed;
      pushUnique(causes, {
        kind: 'eval',
        severity: 'warning',
        glyph: 'fact_check',
        words: words || short,
        short,
        key,
        task: ACC_STATUS_FIX_EVAL,
        route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
        query: { app: group.agent },
      });
      continue;
    }
    if (cls === 'error-rate' || cls === 'latency') {
      hasTypedErrorOrLatency = true;
      const short = cls === 'error-rate' ? ACC_HV2_STATUS_ERROR_RATE : ACC_HV2_STATUS_LATENCY;
      const key = cls === 'error-rate' ? STATUS_KEY.errorRate : STATUS_KEY.latency;
      pushUnique(causes, {
        kind: 'attention',
        severity: 'warning',
        glyph: 'warning',
        words: words || short,
        short,
        key,
        task: ACC_STATUS_FIX_MONITOR,
        route: ROUTES.DEV_TOOLS_ADK_MONITORING,
        query: { app: group.agent },
      });
      continue;
    }
    signalSources.add(s.source);
    const dest = signalDestinationOf(s, group.agent);
    const short = shortOf(s.title.trim() || words);
    pushUnique(causes, {
      kind: 'attention',
      severity: 'warning',
      glyph: 'warning',
      words: words || ACC_HEALTH_LABEL.warning,
      short,
      key: keyOfWord(short),
      task: dest.task,
      route: dest.route,
      query: dest.query,
    });
  }

  for (const r of group.rows) {
    const rowKind = classifyRowState(r);
    if (rowKind === 'unlisted' || rowKind === 'failed' || rowKind === 'missing') continue;
    const attn = rowAttention(r);
    const rawAttention = typeof attn === 'string' ? attn.trim() : '';
    if ((r.approvals_waiting ?? 0) > 0) {
      pushUnique(causes, {
        kind: 'approval',
        severity: 'warning',
        glyph: 'pending',
        words: rawAttention || ACC_HV2_STATUS_APPROVAL_DETAIL,
        short: ACC_HV2_STATUS_APPROVAL,
        key: STATUS_KEY.approval,
        task: ACC_STATUS_FIX_OVERVIEW,
        route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
        query: { app: group.agent },
      });
    } else if (attn !== null) {
      if (r.extension && signalSources.has(r.extension)) continue;
      if (!r.extension && (hasTypedErrorOrLatency || hasTypedEval)) continue;
      const words = rawAttention || ACC_HEALTH_LABEL.warning;
      pushUnique(causes, attentionCause(r, words, ACC_STATUS_FIX_MONITOR, ROUTES.DEV_TOOLS_ADK_MONITORING, { app: group.agent }));
    }
  }

  if (evalFact?.latest && evalFact.latest.regressed > 0) {
    pushUnique(causes, {
      kind: 'eval',
      severity: 'warning',
      glyph: 'fact_check',
      words: evalRegressionWords(evalFact.latest),
      short: ACC_HV2_STATUS_EVAL_REGRESSED,
      key: STATUS_KEY.evalRegressed,
      task: ACC_STATUS_FIX_EVAL,
      route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      query: { app: group.agent },
    });
  }

  // An agent whose eval verdict is Failing (`withEvalVerdicts`): a failed gate or a run
  // under its bar, said as Evaluations says it (`failingReason`).
  if (group.evalFailing) {
    const latest = evalFact?.latest;
    pushUnique(causes, {
      kind: 'eval',
      severity: 'warning',
      glyph: 'fact_check',
      words: evalFact?.failingReason ?? (latest ? accHv2EvalFailingDetail(latest.passed, latest.total) : ACC_HV2_STATUS_EVAL_FAILING),
      short: ACC_HV2_STATUS_EVAL_FAILING,
      key: STATUS_KEY.evalFailing,
      task: ACC_STATUS_FIX_EVAL,
      route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      query: { app: group.agent },
    });
  }

  if (causes.length === 0 && (group.status === 'failing' || group.status === 'attention')) {
    const isError = group.status === 'failing';
    const isMissing = isError && group.rows.some((r) => classifyRowState(r) === 'missing');
    const words = group.reason || (isMissing ? ACC_HV2_STATUS_DEPLOY_MISSING : isError ? ACC_HV2_STATUS_DEPLOY_FAILED : ACC_HEALTH_LABEL.warning);
    const short = isMissing ? ACC_HV2_STATUS_DEPLOY_MISSING : isError ? ACC_HV2_STATUS_DEPLOY_FAILED : shortOf(words);
    causes.push({
      kind: isError ? 'deploy' : 'attention',
      severity: isError ? 'error' : 'warning',
      glyph: isError ? 'cloud_off' : 'warning',
      words,
      short,
      key: isMissing ? STATUS_KEY.deployMissing : isError ? STATUS_KEY.deployFailed : keyOfWord(short),
      task: isError ? ACC_STATUS_FIX_DEPLOY : ACC_STATUS_FIX_MONITOR,
      route: isError ? ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS : ROUTES.DEV_TOOLS_ADK_MONITORING,
      query: { app: group.agent },
    });
  }

  causes.sort((a, b) => PRIORITY[a.severity] - PRIORITY[b.severity]);
  return causes;
}

/** Complete Status cell summary: the cell's few words, the severity that inks them, and the causes behind them. */
export function statusSummaryOf(group: AgentGroup, evalFact?: FleetEvalFact, signals?: readonly SignalRecord[]): AgentStatusSummary {
  const causes = statusCausesOf(group, evalFact, signals);
  if (group.status === 'unlisted') {
    const hasError = causes.some((c) => c.severity === 'error');
    return {
      severity: hasError ? 'error' : 'neutral',
      word: ACC_HV2_STATUS_UNLISTED,
      key: STATUS_KEY.unlisted,
      causes,
    };
  }
  if (group.rows.length > 0 && group.rows.every(isRegisteredNoRecordRow)) {
    const hasError = causes.some((c) => c.severity === 'error');
    return {
      severity: hasError ? 'error' : 'neutral',
      word: ACC_HV2_STATUS_RECORD_MISSING,
      key: STATUS_KEY.recordMissing,
      causes,
    };
  }
  if (causes.length > 0) {
    const hasError = causes.some((c) => c.severity === 'error');
    return {
      severity: hasError ? 'error' : 'warning',
      word: causes[0].short,
      key: causes[0].key,
      causes,
    };
  }
  if (!hasDeployableRow(group.rows)) {
    if (evalFact && (evalFact.latest || evalFact.runs > 0)) {
      if (evalFact.verdict === 'finished') {
        return {
          severity: 'neutral',
          word: ADK_EXP_STATUS_FINISHED,
          key: STATUS_KEY.finished,
          causes,
        };
      }
      return {
        severity: 'healthy',
        word: ACC_EVAL_VERDICT_PASSING,
        key: STATUS_KEY.passing,
        causes,
      };
    }
    const rawState = group.rows
      .filter((r) => classifyRowState(r) !== 'unlisted')
      .map((r) => r.state.trim())
      .find(Boolean);
    const word = rawState ? shortOf(rawState) : ADK_FLEET_MAP_TARGET_NONE;
    return {
      severity: 'neutral',
      word,
      key: keyOfWord(word),
      causes,
    };
  }
  if (group.status === 'not-deployed') {
    return {
      severity: 'neutral',
      word: ACC_O28_STATUS_NONE,
      key: STATUS_KEY.notDeployed,
      causes,
    };
  }
  return {
    severity: 'healthy',
    word: ACC_HEALTH_LABEL.healthy,
    key: STATUS_KEY.healthy,
    causes,
  };
}

/**
 * The Status column's sort rank, worst first: errors, then warnings (classified causes in `CAUSE_ORDER`, then the hub's
 * own phrases, then a bare Warning), Healthy / Passing, neutral row states, Not deployed, Unlisted.
 */
export function statusRankOfSummary(s: Pick<AgentStatusSummary, 'severity' | 'key'>): number {
  if (s.key === STATUS_KEY.unlisted) return 400;
  if (s.key === STATUS_KEY.notDeployed) return 300;
  if (s.severity === 'neutral') return 250;
  if (s.key === STATUS_KEY.healthy || s.key === STATUS_KEY.passing) return 200;
  const i = CAUSE_ORDER.indexOf(s.key);
  return (s.severity === 'error' ? 0 : 100) + (i >= 0 ? i : s.key === STATUS_KEY.warning ? 99 : 50);
}

/** The groups with their Status summary written in, read once per table render (column, filter, sort, search, name). */
export function withStatusWords(
  groups: readonly AgentGroup[],
  evals: Readonly<Record<string, FleetEvalFact | undefined>>,
  signalsByAgent?: ReadonlyMap<string, readonly SignalRecord[]>,
): AgentGroup[] {
  return groups.map((g) => {
    const s = statusSummaryOf(g, evals[g.agent], signalsByAgent?.get(g.agent));
    return { ...g, statusWord: s.word, statusKey: s.key, statusSeverity: s.severity, statusRank: statusRankOfSummary(s) };
  });
}

const summaryOf = (g: AgentGroup): Pick<AgentStatusSummary, 'word' | 'key' | 'severity'> =>
  g.statusWord !== undefined && g.statusKey !== undefined && g.statusSeverity !== undefined
    ? { word: g.statusWord, key: g.statusKey, severity: g.statusSeverity }
    : statusSummaryOf(g);

/** The words the agent's Status cell shows. */
export const statusWordOf = (g: AgentGroup): string => summaryOf(g).word;
/** The Status filter's id for the agent's cell. */
export const statusKeyOf = (g: AgentGroup): string => summaryOf(g).key;
/** The Status column's sort rank for the agent's cell. */
export const statusRankOf = (g: AgentGroup): number => g.statusRank ?? statusRankOfSummary(summaryOf(g));

/**
 * `?status=` values older links wrote: Failing meant any error, the old attention
 * value any warning. Both still narrow the table to the cells they stood for.
 */
const LEGACY_FAILING = 'failing';
const LEGACY_WARNING = 'attention';

/** Whether the agent's Status cell is one of `selected` (a legacy value matches every cell of its severity). */
export function statusMatches(g: AgentGroup, selected: readonly string[]): boolean {
  const s = summaryOf(g);
  if (selected.includes(s.key)) return true;
  if (s.key === STATUS_KEY.unlisted) return false;
  return (selected.includes(LEGACY_FAILING) && s.severity === 'error') || (selected.includes(LEGACY_WARNING) && s.severity === 'warning');
}

/** `selected` with each legacy value spelled out as the words it stands for in `groups`, so the menu checks them. */
export function expandStatusSelection(selected: readonly string[], groups: readonly AgentGroup[]): string[] {
  if (!selected.includes(LEGACY_FAILING) && !selected.includes(LEGACY_WARNING)) return [...selected];
  const out = new Set(selected.filter((v) => v !== LEGACY_FAILING && v !== LEGACY_WARNING));
  for (const g of groups) if (statusMatches(g, selected)) out.add(statusKeyOf(g));
  return [...out];
}
