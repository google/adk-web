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
 * Canonical fleet-row classification, attention, and counting predicates over `agents-list/v1` rows.
 *
 * Built on `rowState.ts` (`state_kind` owner) and `hub/targets.ts`. Enforces `Unlisted`: unlisted rows never
 * count toward fleet health, attention, or inventory counts.
 */
import type { AgentRow } from '../../hub/types.ts';
import { isCoreTarget, isEndpointTarget } from '../../hub/targets.ts';
import { envTierRoleOf } from '../../lib/environment.ts';
import { classifyRowState, isFailingRowState, rowStateMeta } from './rowState.ts';

/** `acme / us-central1-a / acli / team-fleet` or `acme/us-central1-a/acli/team-fleet` -> `team-fleet`. */
export function fleetNameOf(where: string): string {
  const parts = where.split('/').map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? where.trim();
}

/** Canonical state string stamped by hub registry discovery when an entry lacks a catalog record. */
const REGISTERED_NO_RECORD_STATE = 'registered, no record';

/** True when a row's hub `state_kind` is `'unlisted'`. */
export const isUnlisted = (row: Pick<AgentRow, 'state_kind'>): boolean => classifyRowState(row) === 'unlisted';

/** True when a row represents an Agent Registry entry with a missing or untrusted catalog record. */
export const isRegisteredNoRecordRow = (row: Pick<AgentRow, 'state'>): boolean =>
  typeof row.state === 'string' && row.state.trim().toLowerCase() === REGISTERED_NO_RECORD_STATE;

/** True when every row of an agent needs catalog registration (discovered or missing catalog record). */
export const isNeedsRegistrationAgent = (rows: readonly Pick<AgentRow, 'state' | 'state_kind'>[]): boolean =>
  rows.length > 0 && rows.every((r) => isUnlisted(r) || isRegisteredNoRecordRow(r));

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Resolves the logical human title for an agent across its rows.
 * Prefers local `display_name` when present, preserves explicit titles on unregistered rows, and guards against
 * Cloud Run / deployment-specific `display_name` suffixes (e.g. `foo-canary`, `foo-dev`) overriding the canonical slug.
 */
export function agentDisplayTitleOf(
  agent: string,
  rows: readonly Pick<AgentRow, 'target' | 'state' | 'state_kind' | 'display_name'>[],
): string {
  if (rows.length === 0) return agent;
  const localTitle = rows.find(
    (r) => r.target === 'local' && typeof r.display_name === 'string' && r.display_name.trim(),
  )?.display_name?.trim();
  if (localTitle) return localTitle;

  const envSuffixPattern = new RegExp(`^${escapeRegExp(agent)}[-_][a-z0-9-]+$`, 'i');
  if (isNeedsRegistrationAgent(rows)) {
    const unregTitle = rows.find(
      (r) => typeof r.display_name === 'string' && r.display_name.trim(),
    )?.display_name?.trim();
    return unregTitle && !envSuffixPattern.test(unregTitle) ? unregTitle : agent;
  }

  const candidates = [
    ...new Set(
      rows
        .filter((r) => !isUnlisted(r) && typeof r.display_name === 'string' && r.display_name.trim())
        .map((r) => r.display_name!.trim())
        .filter((name) => !envSuffixPattern.test(name)),
    ),
  ];
  return candidates.length === 1 ? candidates[0]! : agent;
}

/** A row the hub marks as a fleet's own summary row: `kind: "group"`, or legacy `"fleet"`. */
export const isGroupRow = (row: Pick<AgentRow, 'kind'>): boolean => row.kind === 'group' || row.kind === 'fleet';

/** An agent the whole fleet shares rather than one person's (`kind: "team"`). */
export const isTeamRow = (row: Pick<AgentRow, 'kind'>): boolean => row.kind === 'team';

/** Whether a row represents a deployed or runtime endpoint (neither a local repo nor a no-endpoint `none` record). */
export const isEndpointRow = (row: Pick<AgentRow, 'target'>): boolean => isEndpointTarget(row.target);

const isRawExtensionRow = (row: Pick<AgentRow, 'target' | 'extension'>): boolean =>
  row.extension !== undefined || !isCoreTarget(row.target);

/** Whether a row came from an extension (listed only; unlisted rows are never treated as active extension rows). */
export const isExtensionRow = (row: AgentRow): boolean => isRawExtensionRow(row) && !isUnlisted(row);

/**
 * An agent an extension serves outside any fleet (for example eval-only records in `hub.yaml`: `kind: "agent"` or
 * `"actor"`, no `fleet`).
 */
export const isFleetlessAgentRow = (row: AgentRow): boolean =>
  isExtensionRow(row) && !row.fleet && (row.kind === 'agent' || row.kind === 'actor');

// Legacy extension fleet summary rows may omit `kind: "group"` and identify themselves by `agent === fleetNameOf(where)`.
const isExtensionSummaryRow = (row: AgentRow): boolean =>
  isRawExtensionRow(row) &&
  !(!row.fleet && (row.kind === 'agent' || row.kind === 'actor')) &&
  row.agent === fleetNameOf(row.where);

/** One agent an extension runs: an extension row that is not its fleet's own summary row. */
export const isExtensionAgentRow = (row: AgentRow): boolean =>
  isExtensionRow(row) && !isGroupRow(row) && !isExtensionSummaryRow(row);

/**
 * Canonical listed-agent row predicate: excludes `Unlisted` rows, `other_service` rows, `kind: 'group' | 'fleet'`
 * summary rows, legacy extension fleet summary rows, and blank agent names.
 */
export const isListedAgentRow = (row: AgentRow): boolean =>
  Boolean(row.agent) &&
  !isUnlisted(row) &&
  !row.other_service &&
  !isGroupRow(row) &&
  !isExtensionSummaryRow(row);

/**
 * Canonical unlisted-agent row predicate: live in a watched project with no catalog record, excluding `other_service`
 * and fleet summary rows.
 */
export const isUnlistedAgentRow = (row: AgentRow): boolean =>
  Boolean(row.agent) &&
  isUnlisted(row) &&
  !row.other_service &&
  !isGroupRow(row) &&
  !isExtensionSummaryRow(row);

/** Any visible agent row (listed or unlisted), excluding `other_service` and fleet summary rows. */
export const isAgentRow = (row: AgentRow): boolean => isListedAgentRow(row) || isUnlistedAgentRow(row);

/**
 * Unlisted or unregistered shadow agent row (`state_kind === 'unlisted'` or non-local `registered === false`),
 * excluding `other_service` and fleet summary rows.
 */
export const isShadowAgentRow = (row: AgentRow): boolean =>
  isUnlistedAgentRow(row) || (isListedAgentRow(row) && row.registered === false && row.target !== 'local');

/**
 * Whether a listed agent row represents a deployed endpoint (serving, updating, failed, inactive, or an `unknown`
 * deployment record such as `no access`).
 */
export const isDeployedRow = (row: AgentRow): boolean => {
  if (!isListedAgentRow(row)) return false;
  const kind = classifyRowState(row);
  const hasRecord =
    row.env !== undefined || Boolean(row.you_can?.includes('deploy') || row.you_can?.includes('chat'));
  if (kind === 'unknown') return isEndpointRow(row) && hasRecord;
  return rowStateMeta(kind).countsAsDeployed && hasRecord;
};

/**
 * Whether a listed agent row is actively serving in an environment (`serving` or `updating` with an `env`).
 */
export const isServingRow = (row: AgentRow): boolean =>
  Boolean(row.env) && isListedAgentRow(row) && rowStateMeta(classifyRowState(row)).countsAsServing;

/**
 * The attention a row reports, in the hub's own words: a reason string, `true` (no reason given), or null.
 * Unlisted rows never count toward attention.
 */
export function rowAttention(row: AgentRow): string | true | null {
  if (isUnlisted(row) || row.other_service) return null;
  if (typeof row.attention === 'string') return row.attention.trim() ? row.attention : true;
  return row.attention === true ? true : null;
}

/** True when a row reports attention (always false for unlisted rows). */
export const needsAttention = (row: AgentRow): boolean => rowAttention(row) !== null;

/** True when a listed agent row has a failing deployment state or reports attention. */
export const rowHasIssue = (row: AgentRow): boolean =>
  isListedAgentRow(row) && (isFailingRowState(row) || needsAttention(row));

/** Listed agent rows in `rows` (`isListedAgentRow`). */
export const listedAgentRows = (rows: readonly AgentRow[]): AgentRow[] => rows.filter(isListedAgentRow);

/** Distinct listed agent names in `rows`, preserving first-seen order. */
export const listedAgentNames = (rows: readonly AgentRow[]): string[] => [
  ...new Set(rows.filter(isListedAgentRow).map((r) => r.agent)),
];

/** Distinct discovered (`unlisted`) agent names in `rows` that have no listed rows (`FleetMap` parity). */
export function discoveredAgentCountOf(rows: readonly AgentRow[]): number {
  const listed = new Set(listedAgentNames(rows));
  const discovered = new Set<string>();
  for (const row of rows) {
    if (isUnlistedAgentRow(row) && !listed.has(row.agent)) {
      discovered.add(row.agent);
    }
  }
  return discovered.size;
}

/**
 * How many distinct listed agents report attention (`needsAttention`): never counts fleet summary rows or unlisted rows.
 */
export const agentsWithIssues = (rows: readonly AgentRow[]): number =>
  new Set(rows.filter((r) => isListedAgentRow(r) && needsAttention(r)).map((r) => r.agent)).size;

/** True when `rows` contains at least one visible agent row or non-unlisted extension fleet row (Home non-empty check). */
export const hasVisibleFleetRows = (rows: readonly AgentRow[]): boolean =>
  rows.some((r) => isAgentRow(r) || (!isUnlisted(r) && !r.other_service && (isGroupRow(r) || isExtensionRow(r))));

/**
 * Core listed agent row (not an extension's row, not unlisted, not `other_service`, not a group summary).
 * Matches Hub `scope_from_rows` core universe so `Active deployments`, `Eval coverage`, and `Inventory` share one scope.
 */
export const isCoreAgentRow = (row: AgentRow): boolean => isListedAgentRow(row) && row.extension === undefined;

/** Actively serving core listed agent row (`isCoreAgentRow` and `isServingRow`). */
export const isCoreServingRow = (row: AgentRow): boolean => isCoreAgentRow(row) && isServingRow(row);

/** Canonical project id extraction from a resource path or `where` location string. */
export function projectFromWhere(where: string | null | undefined): string | null {
  const trimmed = where?.trim() ?? '';
  if (!trimmed) return null;
  const resourceMatch = /^projects\/([^/\s]+)(?:\/|$)/.exec(trimmed);
  if (resourceMatch) return resourceMatch[1] ?? null;
  const head = trimmed.split('/')[0]?.trim() ?? '';
  return head || null;
}

/**
 * Canonical GCP project id for an `AgentRow`: uses `row.project`, returns `null` for local repos, and parses both
 * resource paths (`projects/<id>/locations/...`) and `project / region` or `project/zone/...` `where` strings.
 */
export function rowProjectOf(row: Pick<AgentRow, 'project' | 'where' | 'target'>): string | null {
  const explicit = row.project?.trim();
  if (explicit) return explicit;
  if (row.target === 'local') return null;
  return projectFromWhere(row.where);
}

export type AgentEnvironmentKey = 'prod' | 'staging' | 'dev' | 'local';

/**
 * Highest deployed environment tier for an agent's core rows (including missing, failed, and inactive cloud
 * deployments so non-serving cloud rows never fall back to `'local'`), `'local'` for local-only agents, or `null`
 * for eval-only (`target: 'none'`) records.
 */
export function agentEnvironmentOf(rows: readonly AgentRow[]): AgentEnvironmentKey | null {
  const coreRows = rows.filter(isCoreAgentRow);
  const deployed = coreRows.filter(isDeployedRow);
  const cloudRows = deployed.length > 0 ? deployed : coreRows.filter(isEndpointRow);
  if (cloudRows.length > 0) {
    if (cloudRows.some((r) => envTierRoleOf(r) === 'prod')) return 'prod';
    if (cloudRows.some((r) => envTierRoleOf(r) === 'staging')) return 'staging';
    return 'dev';
  }
  if (coreRows.some((r) => r.target === 'local')) return 'local';
  return null;
}
