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
 * The All agents table's model: pure functions over agents-list/v1 rows, built for the `global` scenario
 * (2,400 agents, about 5.5k rows).
 *
 *   - **Group once**: `groupRowsByAgent` walks the list one time into a `Map<agent, rows>`;
 *     hosts build it in one `useMemo` keyed on the list and every reader takes it from there. Never
 *     `rows.filter((r) => r.agent === name)` per agent: at 2,400 agents that is about 13M comparisons a render.
 *   - **One row per agent name**: dev, stg and prd are env chips on the row (`envs`), not three rows. Unlisted agent
 *     rows (a live service with no catalog record) join the table with status `unlisted`; `other_service` rows stay out
 *     and only come with `?all=1`.
 *   - **Status class**: failing (a failure `state` on any row), attention (a row reports attention, or a
 *     agent's eval verdict is Failing, `withEvalVerdicts`), healthy (deployed or local with neither).
 *     The Status column says the cause in its own words and filters by them (`statusCauses.ts`).
 *     Where it runs is the Runtime column's job, so "Local only" is never a status. The stage
 *     is the furthest any row reached; the runtime is the first deployed row's target in words (an extension's label
 *     for its own targets), else Local.
 *   - **GAP fields** come from a row's `details` by label (`ACC_SCALE_DETAIL_*`), never by position:
 *     spend, owner, team. The real hub leaves them out, and the cells say so with a dash.
 *   - **Filters and search** read the URL (`?find=`, `?status=`, `?runtime=`, `?env=`; comma lists): a link or Back
 *     keeps them. `?find=` and not `?q=`, which holds Home's composed request.
 */
import {
  ACC_HV2_RUNTIME_LOCAL,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_SPEND,
  ACC_SCALE_DETAIL_TEAM,
  ADK_FLEET_MAP_TARGET_NONE,
  ADK_FLEET_MAP_TARGET_OTHER,
  ADK_TARGET_AGENT_RUNTIME,
  ADK_TARGET_CLOUD_RUN,
  ADK_TARGET_GKE,
} from '../../copy.ts';
import { compareEnvPromotion, envKeyOf } from '../../ui/shared/environment.ts';
import { compareEnvServing, envTierProgressRank } from '../../lib/environment.ts';
import type { AgentRow, AgentStage } from '../../hub/types.ts';
import { OVERVIEW_STAGE_ORDER, type AgentLifecycle } from './agentOverviewModel.ts';
import { isFailingRowState } from './rowState.ts';
import { parseMoney } from '../core/format.ts';
import {
  agentDisplayTitleOf,
  extensionLabelOf,
  isDeployedRow,
  isEndpointRow,
  isListedAgentRow,
  isUnlisted,
  isUnlistedAgentRow,
  rowAttention,
} from '../core/extensionRowsModel.ts';

export { isDeployedRow };
import type { FleetEvalFact } from './fleetModel.ts';

/** The rows of each agent name, in the list's order: one pass over the list. */
export function groupRowsByAgent(rows: readonly AgentRow[]): Map<string, AgentRow[]> {
  const byAgent = new Map<string, AgentRow[]>();
  for (const row of rows) {
    const list = byAgent.get(row.agent);
    if (list) list.push(row);
    else byAgent.set(row.agent, [row]);
  }
  return byAgent;
}

/**
 * An agent's health class, worst first. It is not what the Status column says: the column shows its cause in a few
 * words (`statusSummaryOf` in `statusCauses.ts`), and its filter lists those words.
 */
export type AgentStatus = 'failing' | 'attention' | 'healthy' | 'not-deployed' | 'unlisted';
const AGENT_STATUSES: readonly AgentStatus[] = ['failing', 'attention', 'healthy', 'not-deployed', 'unlisted'];
/** Status values older links wrote: Serving and Local only are both Healthy now. */
const LEGACY_STATUS: Readonly<Record<string, AgentStatus>> = { serving: 'healthy', local: 'healthy' };
/** A URL's `?status=` list in today's values, each once. */
export const statusListOf = (values: readonly string[]): string[] => [...new Set(values.map((v) => LEGACY_STATUS[v] ?? v))];

export function envTierOf(env: string | undefined): string | null {
  const e = (env ?? '').trim();
  if (!e) return null;
  const key = envKeyOf(e);
  if (key === 'prod') return 'prd';
  if (key === 'staging') return 'stg';
  return key;
}

const STAGES: readonly AgentStage[] = ['Build', 'Dev', 'Staging', 'Prod'];

const RUNTIME_WORD: Readonly<Record<string, string>> = {
  local: ACC_HV2_RUNTIME_LOCAL,
  agent_runtime: ADK_TARGET_AGENT_RUNTIME,
  cloud_run: ADK_TARGET_CLOUD_RUN,
  gke: ADK_TARGET_GKE,
  other: ADK_FLEET_MAP_TARGET_OTHER,
  none: ADK_FLEET_MAP_TARGET_NONE,
};
export const runtimeWordOf = (row: AgentRow): string => RUNTIME_WORD[row.target] ?? extensionLabelOf(row);

const isFailed = (row: AgentRow) => isFailingRowState(row);

/** A GAP field from a row's `details`, by its label (case-insensitive); the first row that has it. */
export function detailOf(rows: readonly AgentRow[], label: string): string | null {
  const want = label.toLowerCase();
  for (const r of rows) {
    const hit = r.details?.find((d) => d.label.trim().toLowerCase() === want);
    if (hit && hit.value.trim()) return hit.value.trim();
  }
  return null;
}

/** A spend detail as a number of dollars, for the column's sort ("$1,234", "$12.4K", "$12.50 / mo"). */
export function spendValueOf(spend: string | null): number | null {
  return parseMoney(spend);
}

export interface AgentGroup {
  agent: string;
  /** Human-readable display name when present and different from the canonical `agent` slug. */
  displayName: string | null;
  rows: AgentRow[];
  status: AgentStatus;
  /** The reason a row gives, when one does (the first). */
  reason: string | null;
  /**
   * The furthest deployment tier any row reached (Build is local only): where it runs, read by Manager Home's inventory
   * cards and their `?stage=` drill. Never the lifecycle, which is `lifecycle`.
   */
  stage: AgentStage;
  /**
   * Where the agent is in its lifecycle, as its Overview's ring says it (`useAgentLifecycles`):
   * the table fills it in; null when the Overview draws none (an extension's agent), absent while it loads.
   */
  lifecycle?: AgentLifecycle | null;
  /** The first deployed row's env. */
  env: string | undefined;
  runtime: string;
  /** Every runtime the agent runs on, in words (the Runtime filter matches any). */
  runtimes: string[];
  envs: string[];
  owner: string | null;
  team: string | null;
  spend: string | null;
  spendValue: number | null;
  /** Most recent activity timestamp across the agent's rows or evals, for recent-first ordering. */
  recentAt: number;
  /** The extension that serves the agent, when its rows are only an extension's. */
  extension: string | null;
  /** The local repo this group is, when two local repos share the agent's name (its URL then carries `repo`). */
  repo?: string;
  /**
   * An agent whose eval verdict is Failing (`withEvalVerdicts`, `evalVerdictOf`): its class is `attention` and its Status
   * cell says Eval failing.
   */
  evalFailing?: boolean;
  /**
   * The Status cell's words, filter key, severity and sort rank (`withStatusWords` in `statusCauses.ts`):
   * the column, its filter, its sort, search and the row's name read this one summary.
   */
  statusWord?: string;
  statusKey?: string;
  statusSeverity?: 'error' | 'warning' | 'healthy' | 'neutral';
  statusRank?: number;
}

/** A group's identity in a table: the name, plus the repo when the name is ambiguous. */
export const groupKey = (g: Pick<AgentGroup, 'agent' | 'repo'>): string => (g.repo ? `${g.agent}\u0000${g.repo}` : g.agent);

/** Timestamp in ms for a row's latest deploy/update, or 0 when absent. */
export function rowTimestampMs(r: AgentRow): number {
  const ext = r as AgentRow & { updated_at?: unknown; deployed_at?: unknown; update_time?: unknown; create_time?: unknown };
  const raw = ext.updated_at ?? ext.deployed_at ?? ext.update_time ?? ext.create_time;
  const ms = typeof raw === 'number' ? raw : typeof raw === 'string' ? Date.parse(raw) : 0;
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Picks the primary deployed row across an agent's deployments by highest serving tier first
 * (`prod` > `staging` > `dev`), breaking ties by newest timestamp, then array order.
 */
export function primaryDeployedRow(
  rows: readonly AgentRow[],
  predicate: (r: AgentRow) => boolean = isDeployedRow,
): AgentRow | undefined {
  const candidates = rows.filter(predicate);
  if (candidates.length === 0) return undefined;
  return candidates.sort((a, b) => {
    const tierDiff = compareEnvServing(a, b);
    if (tierDiff !== 0) return tierDiff;
    return rowTimestampMs(b) - rowTimestampMs(a);
  })[0];
}

/** One agent's table row from its rows. */
export function agentGroupOf(agent: string, rows: AgentRow[]): AgentGroup {
  let failing = false;
  let reason: string | null = null;
  let flagged = false;
  let stage = 0;
  const runtimes: string[] = [];
  const envs = new Map<string, AgentRow>();
  let extensionOnly = true;
  for (const r of rows) {
    if (isFailed(r)) failing = true;
    const attn = rowAttention(r);
    if (attn !== null) {
      flagged = true;
      if (!reason && typeof attn === 'string') reason = attn;
    }
    stage = Math.max(stage, isEndpointRow(r) ? envTierProgressRank(r) : STAGES.indexOf(r.stage));
    if (isDeployedRow(r)) {
      const word = runtimeWordOf(r);
      if (!runtimes.includes(word)) runtimes.push(word);
      const envKey = envTierOf(r.env);
      if (envKey && !envs.has(envKey)) envs.set(envKey, r);
    }
    if (r.extension === undefined) extensionOnly = false;
  }
  const primaryDeployed = primaryDeployedRow(rows, isDeployedRow);
  const allUnlisted = rows.length > 0 && rows.every(isUnlisted);
  // No deployed row and no local one (an eval-results-only or unlisted agent): it is not local, so don't word it that way.
  const noRepo = !primaryDeployed && !rows.some((r) => r.target === 'local');
  const status: AgentStatus = allUnlisted ? 'unlisted' : failing ? 'failing' : flagged ? 'attention' : noRepo ? 'not-deployed' : 'healthy';
  const unlistedRuntimes = allUnlisted ? [...new Set(rows.map(runtimeWordOf))] : [];
  const idleRuntime = noRepo && rows[0] ? runtimeWordOf(rows[0]) : ACC_HV2_RUNTIME_LOCAL;
  const spend = detailOf(rows, ACC_SCALE_DETAIL_SPEND);
  const resolvedTitle = agentDisplayTitleOf(agent, rows);
  const displayName = resolvedTitle !== agent ? resolvedTitle : null;
  let recentAt = 0;
  for (const r of rows) {
    const ms = rowTimestampMs(r);
    if (ms > recentAt) recentAt = ms;
  }
  return {
    agent,
    displayName,
    rows,
    status,
    reason,
    stage: STAGES[Math.max(0, stage)],
    env: primaryDeployed?.env,
    runtime: primaryDeployed ? runtimeWordOf(primaryDeployed) : (unlistedRuntimes[0] ?? idleRuntime),
    runtimes: runtimes.length ? runtimes : unlistedRuntimes.length ? unlistedRuntimes : [idleRuntime],
    envs: [...envs.entries()].sort(([, a], [, b]) => compareEnvPromotion(a, b)).map(([key]) => key),
    owner: detailOf(rows, ACC_SCALE_DETAIL_OWNER),
    team: detailOf(rows, ACC_SCALE_DETAIL_TEAM),
    spend,
    spendValue: spendValueOf(spend),
    recentAt,
    extension: !allUnlisted && extensionOnly ? (rows[0]?.extension_label ?? rows[0]?.extension ?? null) : null,
  };
}

/** The table's rows from the grouped list: one row per listed or unlisted agent (`other_service` and extension fleet rows left out). */
export function agentGroupsOf(byAgent: ReadonlyMap<string, readonly AgentRow[]>): AgentGroup[] {
  const out: AgentGroup[] = [];
  const notInAcc: AgentGroup[] = [];
  for (const [agent, all] of byAgent) {
    const listed = all.filter(isListedAgentRow);
    if (listed.length) {
      // Two local repos of one name are two agents: each takes its own row and the deployed rows.
      const repos = [...new Set(listed.filter((r) => r.target === 'local' && r.repo).map((r) => r.repo!))];
      if (repos.length > 1)
        for (const repo of repos) out.push({ ...agentGroupOf(agent, listed.filter((r) => r.target !== 'local' || r.repo === repo)), repo });
      else out.push(agentGroupOf(agent, listed));
      continue;
    }
    const unlisted = all.filter(isUnlistedAgentRow);
    if (unlisted.length) notInAcc.push(agentGroupOf(agent, unlisted));
  }
  // Registry entries with no catalog record come after every agent in ACC, whatever order the hub sent.
  return [...out, ...notInAcc];
}

/** Agents in ACC first, then the unlisted ones, each keeping its order: call it after any sort so unlisted rows stay last. */
export const unlistedLast = <T extends Pick<AgentGroup, 'status'>>(groups: readonly T[]): T[] => [
  ...groups.filter((g) => g.status !== 'unlisted'),
  ...groups.filter((g) => g.status === 'unlisted'),
];

/** The agents in ACC: what fleet health, attention and inventory counts cover; unlisted agents are left out. */
export const listedGroupsOf = (byAgent: ReadonlyMap<string, readonly AgentRow[]>): AgentGroup[] =>
  agentGroupsOf(byAgent).filter((g) => g.status !== 'unlisted');

export interface AgentFilters {
  find: string;
  status: readonly string[];
  runtime: readonly string[];
  env: readonly string[];
}
const hasAgentFilters = (f: AgentFilters) => !!f.find.trim() || f.status.length > 0 || f.runtime.length > 0 || f.env.length > 0;

/** Search (name, owner, team, runtime) and the header filters, AND across columns, OR inside one. */
export function filterAgentGroups(groups: readonly AgentGroup[], f: AgentFilters): AgentGroup[] {
  const q = f.find.trim().toLowerCase();
  if (!hasAgentFilters(f)) return groups as AgentGroup[];
  return groups.filter((g) => {
    if (f.status.length && !f.status.includes(g.status)) return false;
    if (f.runtime.length && !g.runtimes.some((r) => f.runtime.includes(r))) return false;
    if (f.env.length && !g.envs.some((e) => f.env.includes(e))) return false;
    if (!q) return true;
    return (
      g.agent.toLowerCase().includes(q) ||
      (g.displayName?.toLowerCase().includes(q) ?? false) ||
      (g.owner?.toLowerCase().includes(q) ?? false) ||
      (g.team?.toLowerCase().includes(q) ?? false) ||
      g.runtime.toLowerCase().includes(q)
    );
  });
}

/** The values a header filter offers, from every group (not the filtered ones), so a pick never hides the others. */
export function filterOptionsOf(groups: readonly AgentGroup[]): { status: AgentStatus[]; runtime: string[]; env: string[] } {
  const status = new Set<AgentStatus>();
  const runtime = new Set<string>();
  const env = new Set<string>();
  for (const g of groups) {
    status.add(g.status);
    for (const r of g.runtimes) runtime.add(r);
    for (const e of g.envs) env.add(e);
  }
  return {
    status: AGENT_STATUSES.filter((s) => status.has(s)),
    runtime: [...runtime].sort((a, b) => (a === ACC_HV2_RUNTIME_LOCAL ? -1 : b === ACC_HV2_RUNTIME_LOCAL ? 1 : a.localeCompare(b))),
    env: [...env].sort((a, b) => compareEnvPromotion({ env: a }, { env: b })),
  };
}

const listOf = (v: string | null) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** The filters a URL holds. */
export function agentFiltersOf(params: URLSearchParams): AgentFilters {
  return { find: params.get('find') ?? '', status: statusListOf(listOf(params.get('status'))), runtime: listOf(params.get('runtime')), env: listOf(params.get('env')) };
}

/** The URL with `f` written in (empty values dropped), the rest of its query kept. */
export function withAgentFilters(params: URLSearchParams, f: Partial<AgentFilters>): URLSearchParams {
  const next = new URLSearchParams(params);
  const put = (key: string, value: string) => (value ? next.set(key, value) : next.delete(key));
  if (f.find !== undefined) put('find', f.find);
  if (f.status !== undefined) put('status', f.status.join(','));
  if (f.runtime !== undefined) put('runtime', f.runtime.join(','));
  if (f.env !== undefined) put('env', f.env.join(','));
  return next;
}

/**
 * AllAgentsTable's first rows and Show more step on a detail, stage or extension page (25, then +25); a view's Agents
 * section passes 10.
 */
export const ALL_AGENTS_PAGE = 25;

/** The Lifecycle column's order: the stage the agent is in, the loop back to Build after Operate; none last. */
export const lifecycleRankOf = (g: AgentGroup): number | null =>
  g.lifecycle ? OVERVIEW_STAGE_ORDER.indexOf(g.lifecycle.current) * 2 + (g.lifecycle.improve ? 1 : 0) : null;

/** The groups with each agent's lifecycle filled in from `useAgentLifecycles`. */
export function withLifecycles(groups: readonly AgentGroup[], lifecycles: ReadonlyMap<string, AgentLifecycle | null>): AgentGroup[] {
  return groups.map((g) => (lifecycles.has(g.agent) ? { ...g, lifecycle: lifecycles.get(g.agent) ?? null } : g));
}

/**
 * The groups with each agent's Failing eval verdict (`useLocalEvalFailing`, `evalVerdictOf`: a failed gate or a latest run
 * under its bar): a Healthy agent becomes `attention`, so its filter, sort and Status cell
 * say Eval failing, as Evaluations and Datasets do. Deployed agents too: one verdict on every page.
 */
export function withEvalVerdicts(groups: readonly AgentGroup[], failing: ReadonlySet<string>): AgentGroup[] {
  if (failing.size === 0) return groups as AgentGroup[];
  return groups.map((g) =>
    failing.has(g.agent)
      ? { ...g, evalFailing: true, status: g.status === 'healthy' || g.status === 'not-deployed' ? 'attention' : g.status }
      : g,
  );
}

/** An agent's pass rate (0..1) from the eval facts the host read, or null. */
export const passRateOf = (g: AgentGroup, evals: Readonly<Record<string, FleetEvalFact | undefined>>): number | null => {
  const latest = evals[g.agent]?.latest;
  return latest && Number.isFinite(latest.passRate) ? latest.passRate : null;
};
