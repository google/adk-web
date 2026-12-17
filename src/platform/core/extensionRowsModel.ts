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
 * Extension rows on the fleet overview: pure rules over agents-list/v1 rows (HubClient.listAgents()).
 *
 * Settled inputs:
 *   - An extension's agents and its fleet become native fleet rows.
 *   - Attention always comes from the extension, on its rows. ACC evaluates nothing here: a row needs
 *     attention exactly when its `attention` is `true` or a reason string.
 *   - The fleet row opens the Fleet page filtered to its fleet (`fleet/group/`); its panels are its extension's entries.
 * Pending inputs, assumed here:
 *   - The hub also returns live `state: "unlisted"` rows for the connected project, locally only.
 *     They show with a `hub add` hint and never count toward attention, whatever their `attention` says.
 *   - Tokens and cost stay labelled sample data (extension rows carry neither).
 *
 * Which rows are extension rows: core never names an extension (archetypes boundaries test), so a row is an
 * extension row when the hub says an extension returned it (`extension`), or when its `target` is not one core
 * describes itself (`CORE_TARGETS`).
 *
 * The fleet row and its agents: rows of one target group by `where` (the fleet's path, `P/Z/C/N`), and the fleet row is the one the hub marks `kind: "group"` (or the old `"fleet"`), else the one whose
 * `agent` is that path's last segment (the fleet's name; its STATE is `3 agents (1 awake)`).
 */
import type { AgentRow, AgentStage, AgentTarget } from '../../hub/types.ts';
import { CORE_TARGETS } from '../../hub/targets.ts';
import { compareEnvPromotion, envTierProgressRank, envTierRoleOf } from '../../lib/environment.ts';
import { ADK_FLEET_EXT_DETAIL_LINE, ADK_FLEET_EXT_DETAILS_JOIN } from '../../copy.ts';
import { fill } from '../shared/evalFormat.ts';
import {
  agentDisplayTitleOf,
  agentsWithIssues,
  fleetNameOf,
  isDeployedRow,
  isEndpointRow,
  isExtensionAgentRow,
  isExtensionRow,
  isFleetlessAgentRow,
  isGroupRow,
  isListedAgentRow,
  isNeedsRegistrationAgent,
  isTeamRow,
  isUnlisted,
  isUnlistedAgentRow,
  needsAttention,
  projectFromWhere,
  rowAttention,
} from '../fleet/fleetFacts.ts';

export {
  CORE_TARGETS,
  agentDisplayTitleOf,
  agentsWithIssues,
  fleetNameOf,
  isDeployedRow,
  isEndpointRow,
  isExtensionAgentRow,
  isExtensionRow,
  isFleetlessAgentRow,
  isGroupRow,
  isListedAgentRow,
  isNeedsRegistrationAgent,
  isTeamRow,
  isUnlisted,
  isUnlistedAgentRow,
  needsAttention,
  rowAttention,
};

/** Whether the agent has at least one listed endpoint row. */
export const hasEndpoint = (rows: readonly AgentRow[]): boolean => rows.some((r) => !isUnlisted(r) && isEndpointRow(r));

/** Whether the agent has a deployable row (a local repo or an endpoint row, as opposed to `target: 'none'` rows only). */
export const hasDeployableRow = (rows: readonly AgentRow[]): boolean =>
  rows.some((r) => !isUnlisted(r) && (isEndpointRow(r) || r.target === 'local'));

/** Whether any listed row configures eval sources (`has_evals: true`). */
export const hasEvals = (rows: readonly AgentRow[]): boolean => rows.some((r) => !isUnlisted(r) && r.has_evals === true);

/** Whether any listed row configures trajectory traces (`has_traces: true`). */
export const hasTraces = (rows: readonly AgentRow[]): boolean => rows.some((r) => !isUnlisted(r) && r.has_traces === true);

/** How many of a row's details its secondary line in Fleet shows; the tooltip lists them all. */
const DETAILS_IN_LINE = 2;

/** A row's secondary line in Fleet: the values of its first details, as the extension ordered them; null with none. */
export function rowDetailsLine(row: Pick<AgentRow, 'details'>): string | null {
  const values = (row.details ?? []).slice(0, DETAILS_IN_LINE).map((d) => d.value);
  return values.length ? values.join(ADK_FLEET_EXT_DETAILS_JOIN) : null;
}

/** A row's tooltip in Fleet: every detail as `label: value`, one per line; undefined with none. */
export function rowDetailsTitle(row: Pick<AgentRow, 'details'>): string | undefined {
  const lines = (row.details ?? []).map((d) => fill(ADK_FLEET_EXT_DETAIL_LINE, { label: d.label, value: d.value }));
  return lines.length ? lines.join('\n') : undefined;
}

/**
 * When the agent was last active, in the extension's words: the value of its row's "Last active" (or "Last activity")
 * detail, which ACC's Last activity column shows; null without one.
 */
export function rowLastActive(row: Pick<AgentRow, 'details'>): string | null {
  return (row.details ?? []).find((d) => /^last activ(e|ity)$/i.test(d.label.trim()))?.value || null;
}

/**
 * What ACC calls the extension a row came from: the hub's `extension_label` (the manifest's `acc.display_name`), else
 * the extension's name, else the row's target. Never a name core knows.
 */
export const extensionLabelOf = (row: Pick<AgentRow, 'target' | 'extension' | 'extension_label'>): string =>
  row.extension_label || row.extension || row.target;

/** The label of extension `name` (a trace list's `source`) from the rows it returned, else `name` itself. */
export function extensionLabelFor(name: string, rows: readonly AgentRow[]): string {
  const row = rows.find((r) => r.extension === name) ?? rows.find((r) => r.target === name);
  return row ? extensionLabelOf(row) : name;
}

/** One extension fleet: its fleet row (if the extension sent one) and its agent rows (`actors`, the wire's word). */
export interface ExtensionFleet {
  /** `target` + `where`: stable across reloads. */
  key: string;
  target: AgentTarget;
  /** What ACC calls the extension (`extensionLabelOf` of its rows). */
  label: string;
  where: string;
  name: string;
  fleetRow: AgentRow | null;
  actors: AgentRow[];
  /** Actors whose own row reports attention (a count of the extension's flags, not a check). */
  actorsNeedingAttention: number;
}

const byAttentionThenStage = (a: AgentRow, b: AgentRow) =>
  Number(needsAttention(b)) - Number(needsAttention(a)) ||
  compareEnvPromotion(a, b) ||
  a.agent.localeCompare(b.agent);

/** A fleet needs attention when its fleet row or any actor row says so. */
export const fleetNeedsAttention = (f: ExtensionFleet) => (f.fleetRow ? needsAttention(f.fleetRow) : false) || f.actorsNeedingAttention > 0;

/**
 * Extension rows grouped into fleets. Section 4.2.6: needs attention first, then by stage. Actors sort the same way
 * inside their fleet.
 */
export function groupExtensionFleets(rows: readonly AgentRow[]): ExtensionFleet[] {
  const groups = new Map<string, ExtensionFleet>();
  // An agent outside any fleet is listed with the agents, not as a fleet of one.
  for (const row of rows.filter((r) => isExtensionRow(r) && !isFleetlessAgentRow(r))) {
    const key = `${row.target}\u0000${row.where}`;
    const name = fleetNameOf(row.where);
    const group = groups.get(key) ?? { key, target: row.target, label: extensionLabelOf(row), where: row.where, name, fleetRow: null, actors: [], actorsNeedingAttention: 0 };
    if (row.extension_label) group.label = row.extension_label;
    if (!group.fleetRow && (isGroupRow(row) || row.agent === name)) group.fleetRow = row;
    else group.actors.push(row);
    groups.set(key, group);
  }
  const fleets = [...groups.values()].map((g) => ({
    ...g,
    actors: [...g.actors].sort(byAttentionThenStage),
    actorsNeedingAttention: agentsWithIssues(g.actors),
  }));
  const furthest = (f: ExtensionFleet) =>
    Math.max(...[f.fleetRow, ...f.actors].filter((r): r is AgentRow => !!r).map((r) => envTierProgressRank(r)));
  return fleets.sort((a, b) => Number(fleetNeedsAttention(b)) - Number(fleetNeedsAttention(a)) || furthest(a) - furthest(b) || a.name.localeCompare(b.name));
}

/** The live, non-catalog rows, by agent. */
export const unlistedRows = (rows: readonly AgentRow[]): AgentRow[] => rows.filter(isUnlisted).sort((a, b) => a.agent.localeCompare(b.agent));

/** `acme-dev / us-central1` → `acme-dev`: the project a `hub add` writes the record into. */
export const projectOf = (where: string) => projectFromWhere(where) ?? '';

/**
 * The values for the `hub add` hint (section 4.3.1: `hub add <resource or URL> --agent A --environment E --catalog-project P`).
 * The resource is the row's `url` when the hub sends one, else its `where`. A row with no `env` leaves `env` null
 * so the caller shows a placeholder: the person picks the environment name.
 */
export function hubAddParts(row: AgentRow): { resource: string; agent: string; env: string | null; project: string } {
  return { resource: row.url ?? row.where, agent: row.agent, env: row.env ?? null, project: projectOf(row.where) };
}

/** Each agent's stage as the hub reports it (the same on every row of one agent), for the native table. */
export function stageByAgent(rows: readonly AgentRow[]): Record<string, AgentStage> {
  const out: Record<string, AgentStage> = {};
  for (const row of rows) if (!isUnlisted(row) && !out[row.agent]) out[row.agent] = row.stage;
  return out;
}

/**
 * Hub-reported attention on a native agent's rows (section 4.2.2's built-in signals: missing record, Cloud Run not
 * ready, prod ref without a passing eval), merged into the native table with core's own (34-generative-home.md
 * follow-up 1). Unlisted rows never count.
 */
export function hubAttentionByAgent(rows: readonly AgentRow[]): Record<string, (string | true)[]> {
  const out: Record<string, (string | true)[]> = {};
  for (const row of rows) {
    if (isExtensionRow(row)) continue;
    const a = rowAttention(row);
    if (a !== null) (out[row.agent] ??= []).push(a);
  }
  return out;
}

/**
 * The attention an extension reports on each of its agents (`isExtensionAgentRow`), in its own words: the first reason
 * or flag among the agent's rows. Home's table counts only this for an agent an extension serves.
 */
export function extensionAttentionByAgent(rows: readonly AgentRow[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (const row of rows) {
    if (!isExtensionAgentRow(row) || out[row.agent] !== undefined) continue;
    const a = rowAttention(row);
    if (a !== null) out[row.agent] = a;
  }
  return out;
}

/** Each agent an extension serves (`isExtensionAgentRow`), by name: its first row, for its details and kind. */
export function extensionRowByAgent(rows: readonly AgentRow[]): Record<string, AgentRow> {
  const out: Record<string, AgentRow> = {};
  for (const row of rows) if (isExtensionAgentRow(row) && !out[row.agent]) out[row.agent] = row;
  return out;
}

/** Whether a row passes the overview's environment filter: reads declared `tier`, falling back to canonical env/stage. */
export function rowMatchesTier(row: AgentRow, tier: 'all' | 'dev' | 'staging' | 'prod'): boolean {
  if (tier === 'all') return true;
  return envTierRoleOf(row) === tier;
}
