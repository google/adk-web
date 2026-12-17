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
 * Visit recency tracking and recent-first ordering: remembers when the viewer last opened
 * an agent (`acc.visitAt` in localStorage) and orders agents by max(last visit, last change, latest eval),
 * falling back alphabetically by name.
 */
import type { AgentRow } from '../../hub/types.ts';
import { ACC_SCALE_DETAIL_CHECK_IN } from '../../copy.ts';
import { createStoredState } from '../storage/index.ts';

export const ACC_VISIT_TIMES_KEY = 'acc.visitAt';

type VisitMap = Readonly<Record<string, number>>;

const EMPTY_VISITS: VisitMap = {};

function parseVisits(raw: string): VisitMap {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_VISITS;
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof k === 'string' && typeof v === 'number' && Number.isFinite(v) && v > 0) next[k] = v;
  }
  return next;
}

const serializeVisits = (next: VisitMap): string | null => (Object.keys(next).length ? JSON.stringify(next) : null);

const visitTimesStore = createStoredState<VisitMap>({
  key: ACC_VISIT_TIMES_KEY,
  defaultValue: EMPTY_VISITS,
  parse: parseVisits,
  serialize: serializeVisits,
});

export function getAccVisitTimes(): VisitMap {
  return visitTimesStore.get();
}

export function useVisitTimes(): VisitMap {
  return visitTimesStore.useValue();
}

export function recordAccVisit(id: string, at = Date.now()): void {
  if (!id) return;
  visitTimesStore.set((current) => {
    const prev = current[id] ?? 0;
    const stamp = at > prev ? at : prev + 1;
    return { ...current, [id]: stamp };
  });
}

export function clearAccRecentVisits(): void {
  visitTimesStore.reset();
}

export function reloadAccVisitTimes(): void {
  visitTimesStore.reload();
}

/** Parses a timestamp from Hub `updated_at` / `deployed_at` / `Last check-in` detail values. */
export function parseRowTimestamp(row: AgentRow): number {
  const ext = row as AgentRow & { updated_at?: unknown; deployed_at?: unknown; update_time?: unknown };
  const raw = ext.updated_at ?? ext.deployed_at ?? ext.update_time;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  const checkIn = row.details?.find((d) => d.label.trim().toLowerCase() === ACC_SCALE_DETAIL_CHECK_IN.toLowerCase())?.value;
  if (checkIn) {
    const parsed = Date.parse(checkIn);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export interface RecentAgentLike {
  agent?: string;
  id?: string;
  name?: string;
  recentAt?: number;
  lastEvalAt?: number;
  lastDeployedAt?: number;
  envs?: readonly (string | { deployedAt?: number })[];
  rows?: readonly AgentRow[];
}

function itemKey(item: RecentAgentLike): string {
  return item.agent ?? item.id ?? item.name ?? '';
}

function itemLabel(item: RecentAgentLike): string {
  return item.name ?? item.agent ?? item.id ?? '';
}

/** Latest activity timestamp recorded on an agent (Hub `recentAt` / row updates / deploys / evals). */
export function agentLastChangeOf(item: RecentAgentLike): number {
  let latest = typeof item.recentAt === 'number' && Number.isFinite(item.recentAt) ? item.recentAt : 0;
  if (typeof item.lastEvalAt === 'number' && item.lastEvalAt > latest) latest = item.lastEvalAt;
  if (typeof item.lastDeployedAt === 'number' && item.lastDeployedAt > latest) latest = item.lastDeployedAt;
  if (item.envs) {
    for (const env of item.envs) {
      if (typeof env === 'object' && env !== null && typeof env.deployedAt === 'number' && env.deployedAt > latest) {
        latest = env.deployedAt;
      }
    }
  }
  if (item.rows) {
    for (const r of item.rows) {
      const ts = parseRowTimestamp(r);
      if (ts > latest) latest = ts;
    }
  }
  return latest;
}

/** Highest timestamp between the viewer's last visit and the agent's latest change. */
export function recencyOf(item: RecentAgentLike, visitAt: VisitMap, extraAt = 0): number {
  const key = itemKey(item);
  return Math.max(visitAt[key] ?? 0, agentLastChangeOf(item), extraAt);
}

/** Orders items most recently visited or changed first, breaking ties alphabetically. */
export function recentFirst<T extends RecentAgentLike>(
  items: readonly T[],
  visitAt: VisitMap,
  extraAt?: (item: T) => number,
): T[] {
  return [...items].sort((a, b) => {
    const da = recencyOf(a, visitAt, extraAt ? extraAt(a) : 0);
    const db = recencyOf(b, visitAt, extraAt ? extraAt(b) : 0);
    return db - da || itemLabel(a).localeCompare(itemLabel(b));
  });
}
