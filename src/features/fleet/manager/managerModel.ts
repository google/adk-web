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
 * Shared Manager scope, team aggregation, owner resolution, and formatting helpers.
 *
 * Reads `useHubAgents()` (zero `useFleet()` waterfalls), filters rows by the active Manager team scope
 * (`useAccScope()` + `accRowInTeam`), and memoizes `groupRowsByAgent` once per scope so every Manager page
 * stays fast at the `global` scenario (2,400 agents / ~5.5k rows).
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgentRow } from '../../../hub/types.ts';
import { formatReadoutValue } from '../../../platform/metrics/readout/index.ts';
import { envKeyOf } from '../../../ui/shared/environment.ts';
import { ADK_ENV_ALL } from '../../../platform/shared/EnvPicker.tsx';
import { compareEnvServing } from '../../../platform/fleet/agentDeploymentsModel.ts';
import { isFailingRow } from '../../../platform/fleet/agentOverviewModel.ts';
import { ownerOf } from '../../agent/overview/AgentOwnerSection.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { isEndpointRow, rowHasIssue } from '../../../platform/fleet/fleetFacts.ts';
import { groupRowsByAgent, isDeployedRow } from '../../../platform/fleet/allAgentsModel.ts';
import { ACC_SCOPE_PARAM, parseAccScopeParam, useScope } from '../../../platform/navigation/scope.ts';
import { scopeProjectOf, rowInTeam, useTeams, type Team } from '../../../platform/navigation/scopeGroups.ts';
import { rowDetail } from '../../../platform/metrics/fleetKpis.ts';
import { isManagerListedRow } from './managerSignals.ts';
import {
  ACC_MGR_UNASSIGNED_TEAM,
  ACC_SCALE_DETAIL_TEAM,
  accMgrMessageSubject,
} from '../../../copy.ts';

/** Standard Manager table page cap before "Show more". */
export const MANAGER_PAGE_SIZE = 50;

const NO_ROWS: readonly AgentRow[] = [];
const TEAM_DETAIL_LABELS = [ACC_SCALE_DETAIL_TEAM] as const;

/** Formats a USD amount via the shared readout formatter (2 decimals below $100, 3 below $0.10, 4 below $0.01). */
export function formatUsd(v: number): string {
  return formatReadoutValue(v, 'usd');
}

/** Extracts an email address for `mailto:` follow-ups only when the owner string contains `@`. */
export function ownerEmailOf(owner: string | undefined | null): string | null {
  if (!owner) return null;
  const trimmed = owner.trim();
  if (!trimmed.includes('@')) return null;
  const match = /[^\s<>]+@[^\s<>]+/.exec(trimmed);
  return match ? match[0] : null;
}

/** Builds a safe `mailto:` link for Manager follow-up actions. */
export function ownerMailtoHref(email: string, topic: string, agent: string, detail?: string): string {
  const subject = encodeURIComponent(accMgrMessageSubject(topic, agent));
  const body = detail ? `&body=${encodeURIComponent(detail)}` : '';
  return `mailto:${encodeURIComponent(email)}?subject=${subject}${body}`;
}

/** Distinct environment names across listed rows, ordered Production -> Staging -> Dev -> alphabetical. */
function managerEnvsOf(rows: readonly AgentRow[]): string[] {
  const seen = new Map<string, AgentRow>();
  for (const r of rows) {
    if (isEndpointRow(r) && r.env && !seen.has(r.env)) seen.set(r.env, r);
  }
  return [...seen.values()].sort(compareEnvServing).map((r) => r.env!);
}

/** Resolves an agent's team label from `details` (`Team`), else a matching saved `AccTeam`, else project. */
export function agentTeamOf(
  agentRows: readonly AgentRow[],
  savedTeams: readonly Team[],
): { label: string; savedTeamId: string | null } {
  for (const r of agentRows) {
    const detail = rowDetail(r, TEAM_DETAIL_LABELS);
    if (detail) {
      const match = savedTeams.find((t) => t.name.toLowerCase() === detail.toLowerCase());
      return { label: detail, savedTeamId: match?.id ?? null };
    }
  }
  for (const r of agentRows) {
    for (const t of savedTeams) {
      if (rowInTeam(r, t)) return { label: t.name, savedTeamId: t.id };
    }
  }
  for (const r of agentRows) {
    const proj = scopeProjectOf(r);
    if (proj) return { label: proj, savedTeamId: null };
  }
  return { label: ACC_MGR_UNASSIGNED_TEAM, savedTeamId: null };
}

interface ManagerTeamSummary {
  key: string;
  name: string;
  savedTeamId: string | null;
  agents: number;
  serving: number;
  attention: number;
  spendUsd: number | null;
}

/** Aggregates listed agents by team (`Team` detail, saved `AccTeam`, or project) in one pass over `byAgent`. */
export function buildManagerTeamSummaries(
  byAgent: ReadonlyMap<string, readonly AgentRow[]>,
  savedTeams: readonly Team[],
  spendByAgent?: ReadonlyMap<string, number>,
): ManagerTeamSummary[] {
  const map = new Map<
    string,
    { name: string; savedTeamId: string | null; agents: number; serving: number; attention: number; spendSum: number; hasSpend: boolean }
  >();
  for (const [agent, rows] of byAgent) {
    const listed = rows.filter(isManagerListedRow);
    if (!listed.length) continue;
    const { label, savedTeamId } = agentTeamOf(listed, savedTeams);
    let acc = map.get(label);
    if (!acc) {
      acc = { name: label, savedTeamId, agents: 0, serving: 0, attention: 0, spendSum: 0, hasSpend: false };
      map.set(label, acc);
    }
    acc.agents += 1;
    const deployed = listed.filter(isDeployedRow);
    if (deployed.some((r) => !isFailingRow(r))) acc.serving += 1;
    if (listed.some(rowHasIssue)) acc.attention += 1;
    const spend = spendByAgent?.get(agent);
    if (spend !== undefined && Number.isFinite(spend)) {
      acc.spendSum += spend;
      acc.hasSpend = true;
    }
  }
  return [...map.values()]
    .map((t) => ({
      key: t.name,
      name: t.name,
      savedTeamId: t.savedTeamId,
      agents: t.agents,
      serving: t.serving,
      attention: t.attention,
      spendUsd: t.hasSpend ? t.spendSum : null,
    }))
    .sort((a, b) => b.attention - a.attention || b.agents - a.agents || a.name.localeCompare(b.name));
}

export interface ManagerScopeState {
  hub: ReturnType<typeof useHubAgents>;
  /** Unfiltered rows from `useHubAgents()`. */
  allRows: readonly AgentRow[];
  /** Active team when `?scope=group:<id>` resolves to a saved `AccTeam`, else null (`All watched projects`). */
  team: Team | null;
  /** `AdkPage` `scopeLabel` (`useAccScopeLabel()`). */
  scopeLabel: string;
  /** Rows narrowed to `team` when active (includes unlisted rows in `team`'s projects for Registry). */
  scopedRows: readonly AgentRow[];
  /** Listed agent rows (`isListedAgentRow`) within `scopedRows`. */
  listedRows: readonly AgentRow[];
  /** Listed rows grouped once by agent name. */
  byAgent: Map<string, AgentRow[]>;
  /** All scoped rows grouped once by agent name (including unlisted services for All agents tables). */
  allAgentsByAgent: Map<string, AgentRow[]>;
  /** Distinct listed agent names in `byAgent`. */
  listedAgents: string[];
  /** Owner string per listed agent (`ACC_SCALE_DETAIL_OWNER`), when reported. */
  ownersByAgent: Map<string, string>;
  /** Distinct cloud environments across `listedRows`. */
  envs: string[];
  /** Distinct cloud environments across `team`-scoped rows before applying `envFilter`. */
  allEnvs: string[];
  /** Active normalized environment filter key (`envKeyOf`), or null when showing all environments. */
  envFilter: string | null;
  /** Team rollups across `byAgent`. */
  teams: ManagerTeamSummary[];
}

/** Shared hook for every Manager page: reads `useHubAgents()` once, applies team scope, and groups once by agent. */
export function useManagerScope(options?: { env?: string; agents?: readonly string[] }): ManagerScopeState {
  const hub = useHubAgents();
  const scope = useScope();
  const savedTeams = useTeams();
  const [params] = useSearchParams();

  const team = useMemo<Team | null>(() => {
    if (scope.kind === 'team') return scope.team;
    const teamId = parseAccScopeParam(params.get(ACC_SCOPE_PARAM));
    return teamId ? (savedTeams.find((t) => t.id === teamId) ?? null) : null;
  }, [scope, params, savedTeams]);

  const scopeLabel = team ? team.name : '';

  const allRows = hub.data?.rows ?? NO_ROWS;
  const teamScopedRows = useMemo(
    () => (team ? allRows.filter((r) => rowInTeam(r, team)) : allRows),
    [allRows, team],
  );
  const allEnvs = useMemo(
    () => managerEnvsOf(teamScopedRows.filter(isManagerListedRow)),
    [teamScopedRows],
  );
  const rawEnv = options?.env;
  const rawAgents = options?.agents;
  const envFilter = rawEnv && rawEnv !== ADK_ENV_ALL ? envKeyOf(rawEnv) : null;
  const agentFilter = useMemo(
    () => (rawAgents && rawAgents.length > 0 ? new Set(rawAgents) : null),
    [rawAgents],
  );
  const scopedRows = useMemo(
    () =>
      teamScopedRows.filter((r) => {
        if (envFilter && !(r.env && envKeyOf(r.env) === envFilter)) return false;
        if (agentFilter && !agentFilter.has(r.agent)) return false;
        return true;
      }),
    [teamScopedRows, envFilter, agentFilter],
  );
  const listedRows = useMemo(() => scopedRows.filter(isManagerListedRow), [scopedRows]);
  const byAgent = useMemo(() => groupRowsByAgent(listedRows), [listedRows]);
  const allAgentsByAgent = useMemo(() => groupRowsByAgent(scopedRows), [scopedRows]);
  const listedAgents = useMemo(() => [...byAgent.keys()], [byAgent]);

  const ownersByAgent = useMemo(() => {
    const out = new Map<string, string>();
    for (const [agent, rows] of byAgent) {
      const found = ownerOf(rows);
      if (found?.owner) out.set(agent, found.owner);
    }
    return out;
  }, [byAgent]);

  const envs = useMemo(() => managerEnvsOf(listedRows), [listedRows]);
  const teams = useMemo(() => buildManagerTeamSummaries(byAgent, savedTeams), [byAgent, savedTeams]);

  return {
    hub,
    allRows,
    team,
    scopeLabel,
    scopedRows,
    listedRows,
    byAgent,
    allAgentsByAgent,
    listedAgents,
    ownersByAgent,
    envs,
    allEnvs,
    envFilter,
    teams,
  };
}

/** Formats evaluation score deltas in percentage points using a real minus sign (`trendsDelta.test.ts`). */
export const formatDelta = (score: number | null, base: number | null): string => {
  if (score === null || base === null) return '\u2013';
  const pts = Math.round((score - base) * 1000) / 10;
  if (Math.abs(pts) < 0.05) return '0.0 pts';
  return `${pts > 0 ? '+' : '−'}${Math.abs(pts).toFixed(1)} pts`;
};
