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
 * Key metrics builders for Builder module All-agents / Pick pages.
 * Pure selectors over real Hub-backed facts (`AccSectionPicks`, `allAgentsRunsModel`, `AllAgentsDatasets`)
 * with zero prototype fixtures so every card stays in lockstep with the table columns beneath it.
 *
 * Off-Overview pages render `<KeyMetricsSection overview={false}>`, which hides footers and Edit.
 */
import type { MetricCoverage } from '../../hub/index.ts';
import type { Status } from '../../platform/shared/calm/StatusCard.tsx';
import { relativeTime } from '../../platform/core/format.ts';
import type { AllAgentsEvalRow } from '../../platform/fleet/allAgentsRunsModel.ts';
import {
  DEFAULT_PERCENT_SCORE_FORMAT,
  formatEvalSummaryScore,
  sameScoreFormat,
  type EvalScoreFormat,
} from '../../platform/evals/evalVerdict.ts';
import { loadingLine, waiting } from '../../platform/metrics/fleetKpis.ts';
import { agentLastChangeOf } from '../../platform/navigation/recent.ts';
import { groupKey } from '../../platform/fleet/allAgentsModel.ts';
import { activeDeploymentsStatus, type ActiveDeployments } from '../../platform/metrics/fleetKpis.ts';
import type {
  DeploymentsFact,
  InspectorFact,
  MonitoringFact,
  PickAgent,
  TracesFact,
} from './agentPickFacts.ts';
import {
  ACC_AGENT_STAT_NONE,
  ACC_DATASETS_ALL_COL_CASES,
  ACC_EVAL_KPI_REGRESSED_OR_FAILING,
  ACC_EVAL_VERDICT_PASSING,
  ACC_INSPECTOR_PICK_SUB_AGENTS,
  ACC_INSPECTOR_PICK_TOOLS,
  ACC_TRACES_PICK_FAILURE,
  ACC_TRACES_PICK_TRACES,
  ACC_ENV_NOT_DEPLOYED,
  ACC_W3_KPI_AGENTS,
  ACC_W3_KPI_AGENTS_MONITORED,
  ACC_W3_KPI_AGENTS_TRACES,
  ACC_W3_KPI_AVG_PASS,
  ACC_W3_KPI_AVG_SCORE,
  ACC_W3_KPI_CHAT_READY,
  ACC_W3_KPI_DATASETS,
  ACC_W3_KPI_EVALUATED_AGENTS,
  ACC_W3_KPI_FAILED_DEPLOYS,
  ACC_W3_KPI_FAILED_TRACES,
  ACC_W3_KPI_LATEST_ACTIVITY,
  ACC_W3_KPI_LOCAL_AGENTS,
  ACC_W3_KPI_NO_DATASET,
  accKmOfAgents,
  accTracesPickOfAgentsUnread,
} from '../../copy.ts';

/** A tile that still reads `–` while its facts load shows the waiting reading the Homes' cards use (`fleetKpis`). */
const whilePending = (statuses: Status[], pending: boolean): Status[] =>
  pending ? statuses.map((s) => (s.value === ACC_AGENT_STAT_NONE ? waiting(s.id, s.title, loadingLine) : s)) : statuses;

const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US');

const fmtRate = (ratio: number): string => {
  const pct = ratio * 100;
  if (pct >= 10 || Math.abs(pct - Math.round(pct)) < 0.05) return `${Math.round(pct)}%`;
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
};

/**
 * Deployments Pick: Home's Active deployments card itself (`activeDeploymentsStatus` over
 * `activeDeploymentsOf`, the same rows), then the rows whose Status reads Failed and Not deployed. `facts` holds only the
 * rows the page offers: an unavailable row carries no facts and counts in no card.
 */
export function deploymentsPickStatuses(
  prefix: string,
  agents: readonly PickAgent[],
  facts: ReadonlyMap<string, DeploymentsFact>,
  active: ActiveDeployments,
): Status[] {
  let failed = 0;
  let none = 0;
  for (const a of agents) {
    const f = facts.get(a.agent);
    if (f?.state === 'failed') failed += 1;
    if (f?.state === 'none') none += 1;
  }
  return [
    activeDeploymentsStatus(`${prefix}-active`, active),
    {
      id: `${prefix}-failed`,
      title: ACC_W3_KPI_FAILED_DEPLOYS,
      value: fmtInt(failed),
    },
    {
      id: `${prefix}-none`,
      title: ACC_ENV_NOT_DEPLOYED,
      value: fmtInt(none),
    },
  ];
}

/**
 * Traces Pick: traces read across settled targets, agents with traces, failed traces, and aggregate failure rate.
 * Holds `ACC_AGENT_STAT_NONE` (`–`) while trace queries are still pending or when no agent exposes a trace source.
 */
export function tracesPickStatuses(
  prefix: string,
  agents: readonly PickAgent[],
  facts: ReadonlyMap<string, TracesFact>,
  pending = false,
  unreadCount = 0,
): Status[] {
  const show = facts.size > 0;
  let totalRuns = 0;
  let withTraces = 0;
  let totalFailed = 0;
  for (const a of agents) {
    const f = facts.get(a.agent);
    if (!f) continue;
    totalRuns += f.runs;
    totalFailed += f.failed;
    if (f.runs > 0) withTraces += 1;
  }
  const agentsDetail =
    unreadCount > 0
      ? accTracesPickOfAgentsUnread(agents.length, unreadCount)
      : show
        ? accKmOfAgents(agents.length)
        : undefined;
  return whilePending([
    {
      id: `${prefix}-traces`,
      title: ACC_TRACES_PICK_TRACES,
      value: show ? fmtInt(totalRuns) : ACC_AGENT_STAT_NONE,
    },
    {
      id: `${prefix}-agents`,
      title: ACC_W3_KPI_AGENTS_TRACES,
      value: show ? fmtInt(withTraces) : ACC_AGENT_STAT_NONE,
      detail: agentsDetail,
    },
    {
      id: `${prefix}-failed`,
      title: ACC_W3_KPI_FAILED_TRACES,
      value: show ? fmtInt(totalFailed) : ACC_AGENT_STAT_NONE,
    },
    {
      id: `${prefix}-failure`,
      title: ACC_TRACES_PICK_FAILURE,
      value: show && totalRuns > 0 ? fmtRate(totalFailed / totalRuns) : ACC_AGENT_STAT_NONE,
    },
  ], pending);
}

/**
 * Monitoring Pick: Requests, Error rate and p95 latency are Home's catalog cards for those
 * keys (`fleetKpiCatalog` over the same 7-day reads), passed in as `fleet`; Agents monitored reads hub `fleet-metrics/v1`
 * `coverage.measured / coverage.in_scope` when available (including measured 0-request deployments over active
 * deployments in scope), else counts agents with non-zero requests in `facts`.
 */
export function monitoringPickStatuses(
  prefix: string,
  agents: readonly PickAgent[],
  facts: ReadonlyMap<string, MonitoringFact> | undefined,
  fleet: Readonly<Record<'requests' | 'errors' | 'latency', Status>>,
  coverage?: MetricCoverage | null,
): Status[] {
  const hasCoverage = coverage != null && coverage.in_scope > 0;
  const monitored = hasCoverage
    ? coverage.measured
    : facts
      ? agents.filter((a) => (facts.get(a.agent)?.requests ?? 0) > 0).length
      : 0;
  const inScope = hasCoverage ? coverage.in_scope : agents.length;
  // While the reads are out, a card with no figure waits rather than showing a dash.
  return whilePending([
    { ...fleet.requests, id: `${prefix}-requests` },
    { ...fleet.errors, id: `${prefix}-errors` },
    { ...fleet.latency, id: `${prefix}-latency` },
    {
      id: `${prefix}-agents`,
      title: ACC_W3_KPI_AGENTS_MONITORED,
      value: facts || hasCoverage ? fmtInt(monitored) : ACC_AGENT_STAT_NONE,
      detail: facts || hasCoverage ? accKmOfAgents(inScope) : undefined,
    },
  ], facts === undefined && !hasCoverage);
}

/**
 * Playground Pick: total agents, chat-eligible agents (zero N+1 `listSessions` calls), and newest row activity.
 */
export function playgroundPickStatuses(prefix: string, agents: readonly PickAgent[]): Status[] {
  let readyToChat = 0;
  let latestAt = 0;
  let latestAgent: string | undefined;

  for (const a of agents) {
    if (a.rows.some((r) => r.you_can.includes('chat') || r.target === 'local')) readyToChat += 1;
    const at = agentLastChangeOf(a);
    if (at > latestAt) {
      latestAt = at;
      latestAgent = a.agent;
    }
  }

  return [
    {
      id: `${prefix}-agents`,
      title: ACC_W3_KPI_AGENTS,
      value: fmtInt(agents.length),
    },
    {
      id: `${prefix}-ready`,
      title: ACC_W3_KPI_CHAT_READY,
      value: fmtInt(readyToChat),
      detail: accKmOfAgents(agents.length),
    },
    {
      id: `${prefix}-latest`,
      title: ACC_W3_KPI_LATEST_ACTIVITY,
      value: latestAt > 0 ? relativeTime(latestAt) : ACC_AGENT_STAT_NONE,
      detail: latestAgent,
    },
  ];
}

/**
 * Inspect Pick: total agents, local agents inspectable in `adk web`, total declared tools, and sub-agents.
 */
export function inspectorPickStatuses(
  prefix: string,
  agents: readonly PickAgent[],
  facts: ReadonlyMap<string, InspectorFact>,
  pending = false,
): Status[] {
  let localAgents = 0;
  let toolsSum = 0;
  let toolsMeasured = 0;
  let subAgentsSum = 0;
  let subAgentsMeasured = 0;

  for (const a of agents) {
    if (a.rows.some((r) => r.target === 'local')) localAgents += 1;
    const f = facts.get(groupKey(a)) ?? facts.get(a.agent);
    if (!f) continue;
    if (f.tools !== undefined) {
      toolsSum += f.tools;
      toolsMeasured += 1;
    }
    if (f.subAgents !== undefined) {
      subAgentsSum += f.subAgents;
      subAgentsMeasured += 1;
    }
  }

  return whilePending([
    {
      id: `${prefix}-agents`,
      title: ACC_W3_KPI_AGENTS,
      value: fmtInt(agents.length),
    },
    {
      id: `${prefix}-local`,
      title: ACC_W3_KPI_LOCAL_AGENTS,
      value: fmtInt(localAgents),
      detail: accKmOfAgents(agents.length),
    },
    {
      id: `${prefix}-tools`,
      title: ACC_INSPECTOR_PICK_TOOLS,
      value: toolsMeasured > 0 ? fmtInt(toolsSum) : ACC_AGENT_STAT_NONE,
    },
    {
      id: `${prefix}-sub-agents`,
      title: ACC_INSPECTOR_PICK_SUB_AGENTS,
      value: subAgentsMeasured > 0 ? fmtInt(subAgentsSum) : ACC_AGENT_STAT_NONE,
    },
  ], pending);
}

/**
 * Evaluations All-agents Pick: evaluated agents, mean pass rate/score, Regressed or failing, and Passing. Each count reads the
 * one verdict (`evalVerdictOf`) the Status column shows, so a card's drill lands on its rows.
 */
const DEFAULT_GRADED_SCORE_FORMAT: EvalScoreFormat = { kind: 'score', unit: null, scale: null };

const rowScoreFormatOf = (r: Pick<AllAgentsEvalRow, 'graded'> & { scoreFormat?: EvalScoreFormat }): EvalScoreFormat =>
  r.scoreFormat ?? (r.graded ? DEFAULT_GRADED_SCORE_FORMAT : DEFAULT_PERCENT_SCORE_FORMAT);

export function evalRunsPickStatuses(
  prefix: string,
  evaluatedRows: readonly (Pick<AllAgentsEvalRow, 'score' | 'graded' | 'status'> & { scoreFormat?: EvalScoreFormat })[],
  totalAgents: number,
): Status[] {
  const scored = evaluatedRows.filter((r) => r.score !== null);
  let avgTitle = ACC_W3_KPI_AVG_PASS;
  let meanText = ACC_AGENT_STAT_NONE;
  if (scored.length > 0) {
    const firstFmt = rowScoreFormatOf(scored[0]!);
    if (scored.every((r) => sameScoreFormat(rowScoreFormatOf(r), firstFmt))) {
      const mean = scored.reduce((sum, r) => sum + r.score!, 0) / scored.length;
      avgTitle = firstFmt.kind === 'score' ? ACC_W3_KPI_AVG_SCORE : ACC_W3_KPI_AVG_PASS;
      meanText = formatEvalSummaryScore(mean, firstFmt);
    } else {
      const percentRows = scored.filter((r) => rowScoreFormatOf(r).kind === 'percent');
      if (percentRows.length > 0) {
        const percentMean = percentRows.reduce((sum, r) => sum + r.score!, 0) / percentRows.length;
        avgTitle = ACC_W3_KPI_AVG_PASS;
        meanText = formatEvalSummaryScore(percentMean, DEFAULT_PERCENT_SCORE_FORMAT);
      } else {
        avgTitle = ACC_W3_KPI_AVG_SCORE;
      }
    }
  }
  const regressions = evaluatedRows.filter((r) => r.status === 'regressed' || r.status === 'failing').length;
  const passing = evaluatedRows.filter((r) => r.status === 'passing').length;

  return [
    {
      id: `${prefix}-agents`,
      title: ACC_W3_KPI_EVALUATED_AGENTS,
      value: fmtInt(evaluatedRows.length),
      detail: accKmOfAgents(totalAgents),
    },
    {
      id: `${prefix}-average`,
      title: avgTitle,
      value: meanText,
    },
    {
      id: `${prefix}-regressions`,
      title: ACC_EVAL_KPI_REGRESSED_OR_FAILING,
      value: fmtInt(regressions),
    },
    {
      id: `${prefix}-passing`,
      title: ACC_EVAL_VERDICT_PASSING,
      value: fmtInt(passing),
    },
  ];
}

export interface DatasetPickRowSummary {
  agent: string;
  datasetName: string | null;
  caseCount: number | null;
}

/**
 * Datasets All-agents Pick: dataset rows, total test cases, and agents without a dataset across listed agents.
 */
export function datasetsPickStatuses(
  prefix: string,
  rows: readonly DatasetPickRowSummary[],
  totalAgents: number,
): Status[] {
  const realSets = rows.filter((r) => r.datasetName !== null);
  const withCases = realSets.filter((r) => r.caseCount !== null);
  const totalCases = withCases.reduce((sum, r) => sum + r.caseCount!, 0);
  const withoutAgents = new Set(rows.filter((r) => r.datasetName === null).map((r) => r.agent)).size;

  return [
    {
      id: `${prefix}-datasets`,
      title: ACC_W3_KPI_DATASETS,
      value: fmtInt(realSets.length),
    },
    {
      id: `${prefix}-cases`,
      title: ACC_DATASETS_ALL_COL_CASES,
      value: withCases.length > 0 ? fmtInt(totalCases) : ACC_AGENT_STAT_NONE,
    },
    {
      id: `${prefix}-without`,
      title: ACC_W3_KPI_NO_DATASET,
      value: fmtInt(withoutAgents),
      detail: accKmOfAgents(totalAgents),
    },
  ];
}
