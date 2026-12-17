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
 * Home's facts: every value a Home view shows, computed once from its owners.
 * Agents and deployments come
 * from `fleet/fleetModel.ts`, eval facts from the hub's eval runs list (through
 * `useFleetEvals`), sessions from adk web, production health from the
 * metrics Monitoring reads (tokens and cost are labeled samples). The planner reads them to write its surfaces, and the
 * composer fills a model-composed surface's data model from them, so both
 * paths show the same numbers and neither can invent one. Values are
 * preformatted (A2UI has no client formatters), with the raw number beside
 * each so a block can sort, filter and draw bars.
 */
import { NO_EVAL, fleetEntry, fleetLifecycle, fleetReady, remoteEvalFact, type FleetAgent, type FleetEvalFact, type FleetGate, type FleetProduction, type FleetStage, type FleetTarget, type FleetWorkItem } from './fleetModel.ts';
import { TARGET_LABEL, compactNumber, compactTime } from '../core/format.ts';
import { isExtensionAgentRow, rowLastActive } from '../core/extensionRowsModel.ts';
import { classifyDeploymentState } from './rowState.ts';
import type { Mode } from '../shared/mode.ts';
import type { AgentRow } from '../../hub/index.ts';
import * as C from '../../copy.ts';

/** Fills `{key}` slots in a copy string. */
export const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

export const STAGE_LABEL: Record<FleetStage, string> = {
  build: C.ADK_HOME_STAGE_BUILD,
  evaluate: C.ADK_HOME_STAGE_EVALUATE,
  ship: C.ADK_HOME_STAGE_SHIP,
  operate: C.ADK_HOME_STAGE_OPERATE,
};

interface HomeSession {
  id: string;
  title: string;
  /** ms since the epoch. */
  at: number;
}

export type HomeTargetPage = FleetTarget['page'] | 'traces' | 'fleet';

export interface HomeWorkTarget {
  page: HomeTargetPage;
  app: string;
  params?: Record<string, string>;
}

interface HomeExtensionWorkItem {
  app: string;
  kind: 'extension-attention';
  level: 'warning';
  target: HomeWorkTarget;
  local: boolean;
  where: string;
  fleet: string | null;
  isFleetRow: boolean;
  state: string;
  reason: string | true;
  missingRoleHint?: string;
}

export type HomeWorkItem = FleetWorkItem | HomeExtensionWorkItem;

export interface HomeFacts {
  agents: FleetAgent[];
  /** Local agents' eval facts from the hub's eval runs list (`useFleetEvals`). */
  evals: Record<string, FleetEvalFact | undefined>;
  /** Local agents' adk web sessions, newest first; undefined while they load. */
  sessions: Record<string, HomeSession[] | undefined>;
  now: number;
  /** Builder or Manager mode; defaults to `'builder'`. */
  mode?: Mode;
  /** Cataloged and extension rows from `HubClient.listAgents()` (`agents-list/v1`). */
  hubRows?: readonly AgentRow[];
}

export const evalOf = (a: FleetAgent, facts: HomeFacts) => (a.local ? (facts.evals[a.app] ?? NO_EVAL) : remoteEvalFact(a));

export const pct = (x: number) => (x === 0 ? '0%' : x < 0.1 ? `${(x * 100).toFixed(1)}%` : `${Math.round(x * 100)}%`);
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
/** Production health in one line, Monitoring's numbers: "1.2% errors · p95 3.0 s"; a dash until they load. */
export const productionText = (p: FleetProduction) => (p.measured ? fill(C.ADK_HOME_PROD, { rate: pct(p.errorRate), p95: seconds(p.p95Ms) }) : C.ADK_DATA_UNMEASURED);
export const money = (x: number) => (x >= 100 ? `$${Math.round(x)}` : `$${x.toFixed(2)}`);
export const ago = (at: number, now: number) => compactTime(at, now);
/** Fills a "{time} ago" template; under a minute it reads "… just now", never "Just now ago". */
const sinceText = (template: string, at: number, now: number) => {
  const time = ago(at, now);
  return time === C.ADK_TIME_JUST_NOW ? template.replace(/\s*\{time\} ago/, ' just now') : fill(template, { time });
};
export const plural = (n: number, one: string, many: string) => fill(n === 1 ? one : many, { n: compactNumber(n) });

const GATE_TONE: Record<FleetGate['kind'], 'error' | 'warning' | 'neutral'> = {
  'no-eval': 'warning',
  regressed: 'error',
  'not-deployed': 'neutral',
  'deploy-failed': 'error',
  'rolling-out': 'neutral',
  'revision-ahead': 'neutral',
  'error-alert': 'error',
  stopped: 'neutral',
  unknown: 'neutral',
  serving: 'neutral',
};

/**
 * A gate in words: what stands between the agent and its next stage. Short, and in words of its own: a Needs attention
 * card says the cause and its number ("No eval yet", "down 12 pts"), the Agents table the state ("Not deployed",
 * "Live · 0.4% errors"), so the gate never repeats either (say a thing once).
 */
function gateText(gate: FleetGate, agent: FleetAgent, ev: FleetEvalFact): string {
  const p = agent.production;
  switch (gate.kind) {
    case 'no-eval':
      return C.ADK_HOME_GATE_NO_EVAL;
    case 'regressed':
      return fill(ev.latest?.delta ? C.ADK_HOME_GATE_REGRESSED : ev.latest?.regressed === 1 ? C.ADK_HOME_G_CASE_REGRESSED : C.ADK_HOME_G_CASES_REGRESSED, {
        count: String(ev.latest?.regressed ?? 0),
      });
    case 'not-deployed':
      return C.ADK_HOME_GATE_NOT_DEPLOYED;
    case 'deploy-failed':
      return gate.deployment && classifyDeploymentState(gate.deployment) === 'missing'
        ? C.ADK_DEPLOY_STATE_MISSING
        : C.ADK_HOME_GATE_DEPLOY_FAILED;
    case 'rolling-out':
      return fill(C.ADK_HOME_G_ROLLING_OUT, { deployment: gate.deployment?.name ?? '' });
    case 'revision-ahead':
      return fill(C.ADK_HOME_G_REVISION_AHEAD, { revision: ev.latest?.revision ?? '', deployed: agent.deployedRevision ?? '' });
    case 'error-alert':
      return fill(C.ADK_HOME_G_ERROR_ALERT, { rate: pct(p.errorRate), threshold: pct(p.alert?.threshold ?? 0) });
    case 'stopped':
      return C.ACC_AGENT_DEPLOY_STOPPED;
    case 'unknown':
      return C.ADK_DEPLOY_STATE_UNKNOWN;
    case 'serving':
      return C.ADK_DATA_G_SERVING;
  }
}

/** A target as the data model carries it (`params` as a map; A2UI has no other object value). */
export const tgt = (target: HomeWorkTarget) => ({ page: target.page, app: target.app, params: target.params ?? {} });

/** Entry target for an agent row (`fleetEntry`). */
const agentEntryTarget = (a: FleetAgent) => tgt(fleetEntry(a));

/** Target for a local session on Home: the Playground, on that session. */
const sessionTarget = (app: string, sessionId?: string) => ({
  target: tgt({ page: 'playground', app, params: sessionId ? { session: sessionId } : {} }),
});

/** One agent at a glance: every cell a way into the page that owns its fact. */
/** An agent only an extension serves has none of ACC's own pages but its Overview: every cell of it opens there. */
const extensionOverview = (a: FleetAgent) => (a.extension ? tgt({ page: 'overview', app: a.app }) : null);

export function agentData(a: FleetAgent, facts: HomeFacts) {
  const ev = evalOf(a, facts);
  // An extension's agent: its own row says when it was last active; ACC's evals and deployments cells stay quiet
  // (`quiet`, a muted dash the table can drop as a column) when the extension sends none.
  const extensionRow = a.extension ? (facts.hubRows ?? []).find((r) => r.agent === a.app && isExtensionAgentRow(r)) : undefined;
  const quietEval = !!a.extension && !ev.latest;
  const gate = fleetLifecycle(a, ev);
  const sessions = a.local ? facts.sessions[a.app] : undefined;
  const latestSession = sessions?.[0];
  const p = a.production;
  const evalAt = ev.source === 'hub' ? (ev.latest?.at ?? 0) : 0;
  // The latest of what this builder did: a Playground session or an eval run, from their owners; a cloud agent's last production run (sample).
  const activity = a.local
    ? latestSession && latestSession.at >= evalAt
      ? { time: ago(latestSession.at, facts.now), kind: C.ADK_HOME_ACT_SESSION, ...sessionTarget(a.app, latestSession.id) }
      : ev.latest && ev.source === 'hub'
        ? { time: ago(ev.latest.at, facts.now), kind: C.ADK_HOME_ACT_EVAL, target: tgt({ page: 'eval-runs', app: a.app, params: { run: ev.latest.id } }) }
        : { time: '–', kind: '', target: agentEntryTarget(a) }
    : extensionOverview(a)
      ? { time: (extensionRow && rowLastActive(extensionRow)) ?? C.ADK_DATA_UNMEASURED, kind: a.state ?? '', target: extensionOverview(a) }
      : p.lastRunAt
        ? { time: ago(p.lastRunAt, facts.now), kind: C.ADK_HOME_ACT_PRODUCTION, target: tgt({ page: 'sessions', app: a.app }) }
        : { time: '–', kind: '', target: tgt({ page: 'sessions', app: a.app }) };
  const live = a.deployments.some((d) => d.variant === 'main');
  return {
    app: a.app,
    where: a.local ? C.ADK_HOME_LOCAL : C.ADK_HOME_CLOUD,
    failing: a.status === 'failing',
    localRepo: a.localRepo,
    extension: a.extension,
    entry: agentEntryTarget(a),
    activity,
    sessions: extensionOverview(a)
      ? { text: '', quiet: true, target: extensionOverview(a) }
      : a.local
      ? {
          // What it counts, so it never reads as the Sessions page's production list: this builder's Playground sessions.
          text: sessions === undefined ? '' : plural(sessions.length, C.ADK_HOME_N_PLAYGROUND_SESSION, C.ADK_HOME_N_PLAYGROUND_SESSIONS),
          ...sessionTarget(a.app, latestSession?.id),
        }
      : { text: p.measured ? fill(C.ADK_HOME_N_PRODUCTION_RUNS, { n: compactNumber(p.runs7d) }) : '', target: extensionOverview(a) ?? tgt({ page: 'sessions', app: a.app }) },
    eval: quietEval
      ? { text: C.ADK_DATA_UNMEASURED, delta: '', trend: 'none', note: '', quiet: true, target: null }
      : ev.latest
      ? {
          text: pct(ev.latest.passRate),
          delta: ptsOf(ev.latest.delta),
          trend: trendOf(ev.latest.delta),
          note: ev.source === 'sample' ? C.ADK_HOME_EVAL_CI : '',
          target: ev.source === 'hub' ? tgt({ page: 'eval-runs', app: a.app, params: { run: ev.latest.id } }) : null,
        }
      : // No eval yet reads plainly: the row opens the agent, and First eval and Needs attention carry the action.
        { text: C.ADK_HOME_EVAL_NONE, delta: '', trend: 'none', note: '', target: a.local ? tgt({ page: 'eval-runs', app: a.app }) : null },
    production: { status: live ? a.status : 'local', ...productionCell(a, gate.kind === 'error-alert', facts.now) },
    gate: { text: gateText(gate, a, ev), tone: GATE_TONE[gate.kind], target: extensionOverview(a) ?? tgt(gate.target) },
    stage: gate.stage,
  };
}

/**
 * The Agents table's Production cell: where the agent stands in Ship and Operate, from its deployments (never
 * invented). A firing alert or a plain live agent shows its numbers ("Live · 1.2% errors · p95 3.0 s"); otherwise the
 * deployment's state says it: a failed main deploy, a main or canary updating, or not deployed. `tone` is the mark.
 * The words and marks are the Deployments page's own (`AdkStateMark`: Live, Updating with a pulsing muted mark), so the
 * two pages read the same for the same deployments (review r3).
 */
export function productionCell(a: FleetAgent, alerting: boolean, now: number) {
  // An extension's agent has no deployments of ACC's: a quiet dash (its state shows in Last activity).
  const overview = extensionOverview(a);
  if (overview) return { tone: 'none', text: C.ADK_DATA_UNMEASURED, quiet: true, alert: false, target: overview };
  const main = a.deployments.filter((d) => d.variant === 'main');
  const failed = main.filter((d) => d.state === 'failed').sort((x, y) => y.updatedAt - x.updatedAt)[0];
  const live = { text: fill(C.ADK_HOME_PROD_LIVE, { numbers: productionText(a.production) }), target: tgt({ page: 'monitoring', app: a.app }) };
  const deployments = tgt({ page: 'deployments', app: a.app });
  // A deployed record labels the agent ("Deployed · Dev") until Monitoring has numbers for it.
  const deployed = a.stateKind === 'serving' && a.stage ? { tone: 'live', text: fill(C.ADK_FLEET_STATE_DEPLOYED, { stage: a.stage }), alert: false, target: deployments } : null;
  if (!main.length) return deployed ?? { tone: 'local', text: C.ADK_HOME_NOT_DEPLOYED, alert: false, target: deployments };
  if (alerting) return { ...live, tone: 'error', alert: true, target: tgt({ page: 'logs', app: a.app }) };
  if (failed)
    return {
      tone: 'error',
      text:
        classifyDeploymentState(failed) === 'missing'
          ? C.ADK_DEPLOY_STATE_MISSING
          : failed.updatedAt
            ? sinceText(C.ADK_HOME_PROD_FAILED, failed.updatedAt, now)
            : C.ADK_HOME_PROD_FAILED_UNDATED,
      alert: false,
      target: deployments,
    };
  if (main.some((d) => d.state === 'updating')) return { tone: 'updating', text: C.ADK_DEPLOY_STATE_UPDATING, alert: false, target: deployments };
  // A canary leaves the agent Live: the live main deployment's mark, then the canary's own state word.
  if (a.deployments.some((d) => d.variant === 'canary' && d.state === 'updating')) return { tone: 'live', text: C.ADK_HOME_PROD_LIVE_CANARY_UPDATING, alert: false, target: deployments };
  if (a.status === 'stopped') return { tone: 'local', text: C.ACC_AGENT_DEPLOY_STOPPED, alert: false, target: deployments };
  if (a.status === 'unknown') return { tone: 'local', text: C.ADK_DEPLOY_STATE_UNKNOWN, alert: false, target: deployments };
  if (deployed && !a.production.measured) return deployed;
  return { ...live, tone: 'live', alert: false };
}

const trendOf = (delta: number | null) => (delta === null || delta === 0 ? 'none' : delta > 0 ? 'up' : 'down');
const ptsOf = (delta: number | null) => (delta === null || delta === 0 ? '' : fill(C.ADK_HOME_PTS, { delta: String(Math.abs(delta)) }));

/** One agent's latest eval as an Answer row: the run, its pass rate and its change, opening the run. */
export function evalRow(a: FleetAgent, facts: HomeFacts, label?: string) {
  const ev = evalOf(a, facts);
  const l = ev.latest;
  const delta = l && l.delta ? fill(l.delta > 0 ? C.ADK_HOME_PTS_UP : C.ADK_HOME_PTS_DOWN, { delta: String(Math.abs(l.delta)) }) : '';
  return {
    label: label ?? a.app,
    detail: l ? (ev.source === 'sample' ? fill(C.ADK_HOME_EVAL_UNIT_CI, { dataset: l.datasetId }) : fill(C.ADK_HOME_RUN_ON, { run: l.name, dataset: l.datasetId })) : '',
    value: l ? [pct(l.passRate), delta].filter(Boolean).join(' ') : C.ADK_HOME_EVAL_NONE,
    target: ev.source === 'hub' && l ? tgt({ page: 'eval-runs', app: a.app, params: { run: l.id } }) : a.local ? tgt({ page: 'eval-runs', app: a.app }) : null,
  };
}

// ── Shared lists (the planner's leads and the fact model both read these) ────

/** One agent's answer rows: next step, latest eval, sessions, deployments and production, each opening its owner. */
export function agentRows(one: FleetAgent, facts: HomeFacts) {
  const ev = evalOf(one, facts);
  const gate = fleetLifecycle(one, ev);
  const live = one.deployments.filter((d) => d.variant === 'main' && d.state !== 'failed');
  const sessions = facts.sessions[one.app];
  return [
    { label: C.ADK_HOME_ROW_NEXT, detail: STAGE_LABEL[gate.stage], value: gateText(gate, one, ev), target: extensionOverview(one) ?? tgt(gate.target) },
    evalRow(one, facts, C.ADK_HOME_ROW_EVAL),
    ...(one.local
      ? [
          {
            label: C.ADK_HOME_ROW_SESSIONS,
            detail: sessions?.[0]?.title ?? '',
            value: sessions ? plural(sessions.length, C.ADK_HOME_N_SESSION, C.ADK_HOME_N_SESSIONS) : '',
            ...sessionTarget(one.app, sessions?.[0]?.id),
          },
        ]
      : []),
    one.extension
      ? { label: C.ADK_FLEET_EXT_COL_STATE, detail: one.extension, value: one.state ?? C.ADK_DATA_UNMEASURED, target: extensionOverview(one) }
      : {
          label: C.ADK_HOME_ROW_DEPLOYMENTS,
          detail: [...new Set(live.map((d) => TARGET_LABEL[d.target]))].join(', '),
          value: live.length ? fill(C.ADK_HOME_N_LIVE, { n: String(live.length) }) : C.ADK_HOME_NOT_DEPLOYED,
          target: tgt({ page: 'deployments', app: one.app }),
        },
    ...(live.length ? [{ label: C.ADK_HOME_ROW_PRODUCTION, detail: '', value: productionText(one.production), target: tgt({ page: 'monitoring', app: one.app }) }] : []),
  ];
}

// ── The fact model: what a model-composed view may bind to ──────────────────

const perRun = (x: number) => (x >= 1 ? money(x) : `$${x.toFixed(3)}`);

/** One agent as the fact model holds it: the glance row (`agentData`), flags to filter by, and every metric. */
export function agentFact(a: FleetAgent, facts: HomeFacts, queue: HomeWorkItem[]) {
  const row = agentData(a, facts);
  const ev = evalOf(a, facts);
  const gate = fleetLifecycle(a, ev);
  const p = a.production;
  const live = a.deployments.some((d) => d.variant === 'main');
  // Measured numbers show once Monitoring's metrics are in; before that, and for an agent with nothing serving, they say so.
  const measured = live && p.measured;
  const sessionCount = a.local ? (facts.sessions[a.app]?.length ?? null) : null;
  // No trend: the samples hold a 7-day cost and a part day's, which don't compare (today would read about twice as dear).
  const costPerRun = measured && p.cost7d !== null && p.runs7d > 0 ? p.cost7d / p.runs7d : null;
  const errorTrend = !measured ? 'none' : p.errorRate > p.previousErrorRate ? 'up' : p.errorRate < p.previousErrorRate ? 'down' : 'none';
  // An extension's agent is not "not deployed": it runs where its extension runs it.
  const notDeployed = a.extension ? C.ADK_DATA_UNMEASURED : C.ADK_HOME_NOT_DEPLOYED;
  const overview = extensionOverview(a);
  const evalRunTarget = ev.source === 'hub' && ev.latest ? tgt({ page: 'eval-runs', app: a.app, params: { run: ev.latest.id } }) : a.local ? tgt({ page: 'eval-runs', app: a.app }) : null;
  return {
    ...row,
    local: a.local,
    live,
    status: a.status,
    needsAttention: queue.some((w) => w.app === a.app),
    regressed: gate.kind === 'regressed',
    noEval: a.local && ev.runs === 0,
    ready: fleetReady(a, ev),
    description: a.description,
    passRate: ev.latest ? ev.latest.passRate : null,
    passRateText: ev.latest ? pct(ev.latest.passRate) : C.ADK_HOME_EVAL_NONE,
    passRateChangeText: ptsOf(ev.latest?.delta ?? null),
    passRateTrend: trendOf(ev.latest?.delta ?? null),
    evalUnit: ev.latest ? fill(ev.source === 'sample' ? C.ADK_HOME_EVAL_UNIT_CI : C.ADK_HOME_EVAL_UNIT, { dataset: ev.latest.datasetId }) : '',
    errorRate: measured ? p.errorRate : null,
    errorRateText: measured ? pct(p.errorRate) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    errorRateChangeText: measured && pct(p.errorRate) !== pct(p.previousErrorRate) ? fill(p.errorRate > p.previousErrorRate ? C.ADK_HOME_W_UP_FROM : C.ADK_HOME_W_DOWN_FROM, { previous: pct(p.previousErrorRate) }) : '',
    errorRateTrend: errorTrend,
    p95: measured ? p.p95Ms : null,
    p95Text: measured ? seconds(p.p95Ms) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    cost7d: measured && p.cost7d !== null ? p.cost7d : null,
    cost7dText: measured && p.cost7d !== null ? money(p.cost7d) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    costPerRun,
    costPerRunText: costPerRun !== null ? perRun(costPerRun) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    tokens7d: measured && p.tokens7d !== null ? p.tokens7d : null,
    tokens7dText: measured && p.tokens7d !== null ? compactNumber(p.tokens7d) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    runs7d: measured ? p.runs7d : null,
    runs7dText: measured ? compactNumber(p.runs7d) : live ? C.ADK_DATA_UNMEASURED : notDeployed,
    sessionCountText: sessionCount === null ? '' : plural(sessionCount, C.ADK_HOME_N_SESSION, C.ADK_HOME_N_SESSIONS),
    targets: overview
      ? { playground: overview, evalRuns: evalRunTarget, deployments: overview, sessions: overview, logs: overview, monitoring: overview, next: overview }
      : {
          playground: tgt({ page: 'playground', app: a.app }),
          evalRuns: evalRunTarget,
          deployments: tgt({ page: 'deployments', app: a.app }),
          sessions: tgt({ page: 'sessions', app: a.app }),
          logs: tgt({ page: 'logs', app: a.app }),
          monitoring: tgt({ page: 'monitoring', app: a.app }),
          next: tgt(gate.target),
        },
    rows: agentRows(a, facts),
  };
}

