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
 * Applies ask chips to `HubClient` agents (`useHubAgents()` -> `AgentRow[]`).
 * Zero mock fleet imports: groups `AgentRow[]` in one O(N) pass into `AskFleet` so the command bar's
 * counts and search work identically against real hub data, fake test clients, or demo scenario hubs.
 */
import { targetCliSlug, type AgentRow } from '../../hub/index.ts';
import { envTierRoleOf } from '../../lib/environment.ts';
import { isDeployedRow, isListedAgentRow, needsAttention } from '../fleet/fleetFacts.ts';
import { classifyRowState } from '../fleet/rowState.ts';
import {
  ACC_SCALE_DETAIL_ADK,
  ACC_SCALE_DETAIL_DATA,
  ACC_SCALE_DETAIL_DATA_SAMPLE,
  ACC_SCALE_DETAIL_DESCRIPTION,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_SPEND,
  ACC_SCALE_DETAIL_TEAM,
  ACC_SCALE_OWNER_YOU,
} from '../../copy.ts';
import type { AskChip } from './askChips.ts';

const lc = (s: string) => s.toLowerCase();

export interface AskAgent {
  name: string;
  rows: readonly AgentRow[];
  envs: readonly string[];
  runtimes: readonly string[];
  team?: string;
  description?: string;
  owner?: string;
  ownedByMe: boolean;
  spendMonth?: number;
  adkVersion?: string;
  attention: boolean;
  approvals: number;
  isServing: boolean;
  isSample: boolean;
}

export interface AskFleet {
  agents: readonly AskAgent[];
  teams: readonly string[];
  owners: readonly string[];
}

function rowEnvTokens(row: AgentRow): string[] {
  const tier = envTierRoleOf(row);
  return tier ? [tier] : [];
}

function detailValue(rows: readonly AgentRow[], label: string): string | undefined {
  for (const r of rows) {
    const hit = r.details?.find((d) => d.label === label);
    if (hit?.value) return hit.value;
  }
  return undefined;
}

function parseUsd(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[$,\s]/g, '').toLowerCase();
  const m = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(cleaned);
  if (!m) return undefined;
  const n = Number(m[1]);
  return m[2] === 'k' ? n * 1000 : m[2] === 'm' ? n * 1_000_000 : n;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Groups `AgentRow[]` into an indexed `AskFleet` in one pass. */
export function askAgentsFromRows(rows: readonly AgentRow[], viewerEmail?: string): AskFleet {
  const byAgent = new Map<string, AgentRow[]>();
  for (const r of rows) {
    if (!isListedAgentRow(r)) continue;
    const list = byAgent.get(r.agent);
    if (list) list.push(r);
    else byAgent.set(r.agent, [r]);
  }
  const agents: AskAgent[] = [];
  const teams = new Set<string>();
  const owners = new Set<string>();

  for (const [name, list] of byAgent) {
    const envs = new Set<string>();
    const runtimes = new Set<string>();
    let attention = false;
    let approvals = 0;
    let isServing = false;

    for (const r of list) {
      for (const e of rowEnvTokens(r)) envs.add(e);
      if (r.target) runtimes.add(targetCliSlug(r.target));
      if (needsAttention(r)) attention = true;
      approvals += r.approvals_waiting ?? 0;
      if (classifyRowState(r) === 'serving') isServing = true;
    }

    const team = detailValue(list, ACC_SCALE_DETAIL_TEAM);
    const description = detailValue(list, ACC_SCALE_DETAIL_DESCRIPTION);
    const owner = detailValue(list, ACC_SCALE_DETAIL_OWNER);
    const spendMonth = parseUsd(detailValue(list, ACC_SCALE_DETAIL_SPEND));
    const adkVersion = detailValue(list, ACC_SCALE_DETAIL_ADK);
    const isSample =
      list.length > 0 &&
      list.every((r) => r.details?.some((d) => d.label === ACC_SCALE_DETAIL_DATA && d.value === ACC_SCALE_DETAIL_DATA_SAMPLE));
    const ownedByMe = owner
      ? owner === ACC_SCALE_OWNER_YOU || (!!viewerEmail && lc(owner).includes(lc(viewerEmail)))
      : !isSample;

    if (team) teams.add(team);
    if (owner && owner !== ACC_SCALE_OWNER_YOU) owners.add(owner);

    agents.push({
      name,
      rows: list,
      envs: [...envs],
      runtimes: [...runtimes],
      team,
      description,
      owner,
      ownedByMe,
      spendMonth,
      adkVersion,
      attention,
      approvals,
      isServing,
      isSample,
    });
  }

  agents.sort((a, b) => a.name.localeCompare(b.name));
  return {
    agents,
    teams: [...teams].sort((a, b) => b.length - a.length || a.localeCompare(b)),
    owners: [...owners].sort((a, b) => a.localeCompare(b)),
  };
}

function agentMatches(a: AskAgent, c: AskChip): boolean {
  if (c.kind === 'text') {
    const q = lc(c.value).replace(/\s+/g, ' ').trim();
    const where = a.rows.map((r) => r.where).join(' ');
    const displayNames = a.rows.map((r) => r.display_name ?? '').join(' ');
    const hay = lc(
      `${a.name.replace(/_/g, ' ')} ${displayNames} ${a.description ?? ''} ${a.owner ?? ''} ${a.team ?? ''} ${where}`,
    );
    return q.split(' ').every((w) => hay.includes(w));
  }
  const n = Number(c.value);
  let hit: boolean;
  switch (c.field) {
    case 'agent':
      hit = c.op === 'contains' ? a.name.includes(c.value) : a.name === c.value;
      break;
    case 'owner':
      hit = c.value === 'me' ? a.ownedByMe : !!a.owner && lc(a.owner).includes(lc(c.value));
      break;
    case 'team':
      hit = !!a.team && lc(a.team) === lc(c.value);
      break;
    case 'runtime':
      hit = a.runtimes.includes(c.value);
      break;
    case 'env':
      hit = c.value === 'none' ? !a.rows.some(isDeployedRow) : a.envs.includes(c.value);
      break;
    case 'spend':
      return a.spendMonth !== undefined && (c.op === '<' ? a.spendMonth < n : a.spendMonth > n);
    case 'policy':
      hit = !a.attention;
      return c.op === 'is not' ? !hit : hit;
    case 'adk':
      return a.adkVersion !== undefined && compareVersions(a.adkVersion, c.value) < 0;
    case 'evals':
    case 'pass':
    case 'cves':
    case 'identity':
    case 'guardrails':
    case 'checkin':
    case 'unit':
      return false;
    default:
      return true;
  }
  return c.op === 'is not' ? !hit : hit;
}

/** A row filter for agents (the fleet, Builder Home): every chip must hold. */
export const askAgentPredicate = (chips: readonly AskChip[]) => (a: AskAgent) => chips.every((c) => agentMatches(a, c));
