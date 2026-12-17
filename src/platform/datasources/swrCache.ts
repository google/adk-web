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

import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import type { A2uiQueryArgs, DataSourceId, DataSourceReading } from '../a2ui/types.ts';
import type { ViewScope } from '../views/viewTypes.ts';

export const SWR_STORAGE_KEY = 'acc.ds.swr.v1' as const;
export const SWR_TTL_MS = 5 * 60 * 1000;
export const SWR_MAX_ENTRIES = 32;

interface SwrCacheEntry {
  readonly source: DataSourceId;
  readonly scopeKey: string;
  readonly updatedAt: number;
  readonly readings: Readonly<Record<string, DataSourceReading>>;
}

const memoryCache = new Map<string, SwrCacheEntry>();
let hydrated = false;

function buildScopeKey(scope: ViewScope): string {
  const agents = [...scope.agents].sort().join(',');
  return `${scope.range}|${scope.env}|${agents}`;
}

export function queryReadingKey(
  args: Pick<A2uiQueryArgs, 'measure' | 'groupBy' | 'limit' | 'sort'>,
): string {
  return `${args.measure}|${args.groupBy ?? 'none'}|${args.limit ?? ''}|${args.sort ?? ''}`;
}

function entryKey(source: DataSourceId, scopeKey: string): string {
  return `${source}::${scopeKey}`;
}

function isValidEntry(value: unknown): value is SwrCacheEntry {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SwrCacheEntry>;
  return (
    typeof candidate.source === 'string' &&
    typeof candidate.scopeKey === 'string' &&
    typeof candidate.updatedAt === 'number' &&
    Number.isFinite(candidate.updatedAt) &&
    candidate.readings !== null &&
    typeof candidate.readings === 'object'
  );
}

function ensureHydrated(now: number): void {
  if (hydrated) return;
  hydrated = true;
  const raw = readPref(SWR_STORAGE_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!isValidEntry(item)) continue;
      if (now - item.updatedAt > SWR_TTL_MS) continue;
      const key = entryKey(item.source, item.scopeKey);
      memoryCache.set(key, item);
      while (memoryCache.size > SWR_MAX_ENTRIES) {
        const oldest = memoryCache.keys().next().value;
        if (oldest === undefined) break;
        memoryCache.delete(oldest);
      }
    }
  } catch {
    // Ignore malformed persisted snapshot.
  }
}

function persistSnapshot(): void {
  try {
    writePref(SWR_STORAGE_KEY, JSON.stringify([...memoryCache.values()]));
  } catch {
    // Ignore persistence failures when storage is full or blocked.
  }
}

export function getSwrReadings(
  source: DataSourceId,
  scope: ViewScope,
  now = Date.now(),
): Readonly<Record<string, DataSourceReading>> | null {
  ensureHydrated(now);
  const key = entryKey(source, buildScopeKey(scope));
  const existing = memoryCache.get(key);
  if (!existing) return null;
  if (now - existing.updatedAt > SWR_TTL_MS) {
    memoryCache.delete(key);
    persistSnapshot();
    return null;
  }
  // Refresh LRU order on read.
  memoryCache.delete(key);
  memoryCache.set(key, existing);
  return existing.readings;
}

export function setSwrReadings(
  source: DataSourceId,
  scope: ViewScope,
  readings: Readonly<Record<string, DataSourceReading>>,
  now = Date.now(),
): void {
  ensureHydrated(now);
  const scopeKey = buildScopeKey(scope);
  const key = entryKey(source, scopeKey);
  const existing = memoryCache.get(key);
  const merged: Record<string, DataSourceReading> = {
    ...(existing && now - existing.updatedAt <= SWR_TTL_MS ? existing.readings : {}),
    ...readings,
  };
  if (existing) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, {
    source,
    scopeKey,
    updatedAt: now,
    readings: merged,
  });
  while (memoryCache.size > SWR_MAX_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
  persistSnapshot();
}

export function clearSwrCache(): void {
  memoryCache.clear();
  hydrated = false;
  writePref(SWR_STORAGE_KEY, null);
}
