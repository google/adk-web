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
 * Manager scope (T9, T10): teams as named project sets, plus All watched projects. A person makes a team from the
 * projects the fleet's rows name (`AgentRow.project`, else the project in `where`) and the hub's catalog projects. The
 * hub can't store teams yet (`hub.yaml` `groups:`, `GET|PUT /api/v1/settings/groups`), so they are kept in
 * this browser's localStorage. A team's scope is `?scope=group:<id>`.
 */
import type { AgentRow } from '../../hub/index.ts';
import { rowProjectOf } from '../fleet/fleetFacts.ts';
import { createStoredState } from '../storage/index.ts';

export const ACC_TEAMS_KEY = 'acc.scope.teams';

export interface Team {
  id: string;
  name: string;
  projects: readonly string[];
}

const EMPTY: readonly Team[] = [];

const isTeam = (v: unknown): v is Team => {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.projects) && o.projects.every((p) => typeof p === 'string');
};

const parseTeams = (raw: string): readonly Team[] => {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.filter(isTeam) : EMPTY;
};

const teamsStore = createStoredState<readonly Team[]>({
  key: ACC_TEAMS_KEY,
  defaultValue: EMPTY,
  parse: parseTeams,
});

/** The person's teams, in the order they made them. */
export const useTeams = (): readonly Team[] => teamsStore.useValue();

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'team';

/** Saves a new team and returns its id (unique among the person's teams). */
export function saveAccTeam(name: string, projects: readonly string[]): string {
  const current = teamsStore.get();
  const base = slug(name);
  let id = base;
  for (let n = 2; current.some((t) => t.id === id); n += 1) id = `${base}-${n}`;
  teamsStore.set([...current, { id, name: name.trim(), projects: [...new Set(projects)] }]);
  return id;
}

/** Re-reads storage (tests that seed localStorage). */
export const reloadAccTeams = () => {
  teamsStore.reload();
};

/** The project a row runs in: delegates to canonical `rowProjectOf` in `fleetFacts.ts`. */
export const scopeProjectOf = rowProjectOf;

/** Whether a row sits in a team's projects; every row does when there is no team (All watched projects). */
export const rowInTeam = (row: Pick<AgentRow, 'project' | 'where' | 'target'>, team: Team | null): boolean => {
  if (!team) return true;
  const p = scopeProjectOf(row);
  return !!p && team.projects.includes(p);
};
