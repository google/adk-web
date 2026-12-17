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
 * The Fleet page filtered to one extension group (a fleet's own row): pure rules over agents-list/v1 rows, so Home and
 * the Fleet tables open it the same way. The group's panels are its extension's entries (`extensions/entries/`).
 *
 * URL: `/groups/<target>/<fleet>[/eval-runs]`. `fleet` is the wire key the
 * extension's hooks take (`AgentRow.fleet`; a row without one, its `where`), `target` tells two extensions' fleets of
 * one key apart. No page segment is the Agents tab (the filtered Fleet list); `eval-runs` is the fleet's eval runs.
 */
import { ROUTES, decodeSegment } from '../../routes.ts';
import type { AgentRow } from '../../hub/index.ts';
import { groupExtensionFleets, type ExtensionFleet } from '../core/extensionRowsModel.ts';

/** Which group a page is about: the keys its hooks take. */
export interface FleetGroupKey {
  fleet: string;
  target: string;
}

/** The route that opens the Fleet page filtered to `group`, on `page` (a tab's `page`; unset: Agents). Fleet keys hold `/` and spaces, so each segment is encoded. */
export function fleetGroupPath(group: FleetGroupKey, page?: string): string {
  const enc = encodeURIComponent;
  return `${ROUTES.DEV_TOOLS_ADK_GROUPS}/${enc(group.target)}/${enc(group.fleet)}${page ? `/${enc(page)}` : ''}`;
}

/** The group and tab a path filters the Fleet page to, or null when it names none. */
export function fleetGroupFromPath(pathname: string): { group: FleetGroupKey; page: string | null } | null {
  const m = /^\/groups\/([^/]+)\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return null;
  const [target, fleet, page] = [m[1], m[2], m[3]].map((v) => (v === undefined ? null : decodeSegment(v)));
  return { group: { fleet: fleet!, target: target! }, page };
}

/** The key that opens the group whose own row is `row`. */
export const fleetGroupKeyOf = (row: Pick<AgentRow, 'fleet' | 'where' | 'target'>): FleetGroupKey => ({ fleet: row.fleet || row.where, target: row.target });

const sameFleetGroup = (a: FleetGroupKey | null | undefined, b: FleetGroupKey | null | undefined): boolean =>
  !!a && !!b && a.fleet === b.fleet && a.target === b.target;

/** The group among `rows`: its own row and its agents' rows, or null when the hub lists no such group. */
export function findFleetGroup(rows: readonly AgentRow[], group: FleetGroupKey): (ExtensionFleet & { fleetRow: AgentRow }) | null {
  const found = groupExtensionFleets(rows).find((f) => !!f.fleetRow && sameFleetGroup(fleetGroupKeyOf(f.fleetRow), group));
  return found?.fleetRow ? { ...found, fleetRow: found.fleetRow } : null;
}

/** Only `group`'s rows (its own row and its agents'), for the tables that list every fleet. */
export function fleetGroupRows(rows: readonly AgentRow[], group: FleetGroupKey): AgentRow[] {
  const found = findFleetGroup(rows, group);
  return found ? [found.fleetRow, ...found.actors] : [];
}

/** The `page` of the fleet's Eval runs tab. */
export const FLEET_GROUP_EVAL_RUNS = 'eval-runs';

/** One tab of the group's page: Agents or Eval runs. */
export interface FleetGroupTab {
  /** The URL's `page`; unset for Agents. */
  page?: string;
  title: string;
}

/** Agents first, then Eval runs when `titles.evalRuns` is set (the fleet has runs). */
export function fleetGroupTabs(titles: { agents: string; evalRuns?: string }): FleetGroupTab[] {
  return [{ title: titles.agents }, ...(titles.evalRuns ? [{ page: FLEET_GROUP_EVAL_RUNS, title: titles.evalRuns }] : [])];
}
