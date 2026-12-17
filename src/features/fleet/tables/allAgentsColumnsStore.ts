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
 * Per-surface column selection store for `AllAgentsTable`:
 *
 * - `Agent` always leads the table as the identifying column.
 * - Optional fields include built-in columns plus extension-contributed columns (`ext-<extension>`, such as Channels).
 * - Optional fields share one unified default list (`[lifecycle, status, runtime, latency, spend]`) plus any available
 *   extension columns (toggleable in Edit columns), and persist per table `id` under `acc.agentsTable.cols.<id>`.
 * - Saving a list equal to the defaults clears the stored override so future default updates apply.
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';

export const ALL_AGENTS_COLUMN_KEYS = [
  'lifecycle',
  'status',
  'runtime',
  'latency',
  'spend',
  'pass-rate',
  'revision',
  'model',
  'owner',
] as const;

export type BuiltinAllAgentsFieldKey = (typeof ALL_AGENTS_COLUMN_KEYS)[number];

/** Prefix for extension-contributed agent table columns (`extension-bindings/v1` `column`, such as `ext-agent-channels`). */
const EXT_COLUMN_PREFIX = 'ext-';
export type ExtensionFieldKey = `${typeof EXT_COLUMN_PREFIX}${string}`;
export type AllAgentsFieldKey = BuiltinAllAgentsFieldKey | ExtensionFieldKey;

const FIELD_KEY_SET: ReadonlySet<string> = new Set(ALL_AGENTS_COLUMN_KEYS);

export const extensionColumnKey = (extension: string): ExtensionFieldKey => `${EXT_COLUMN_PREFIX}${extension}`;

export const isBuiltinAllAgentsFieldKey = (k: string): k is BuiltinAllAgentsFieldKey => FIELD_KEY_SET.has(k);

const isExtensionFieldKey = (k: string): k is ExtensionFieldKey =>
  k.startsWith(EXT_COLUMN_PREFIX) && k.length > EXT_COLUMN_PREFIX.length && !/[\s,]/.test(k);

const isAllAgentsFieldKey = (k: string): k is AllAgentsFieldKey =>
  isBuiltinAllAgentsFieldKey(k) || isExtensionFieldKey(k);

const ALL_AGENTS_DEFAULT_COLUMNS: readonly BuiltinAllAgentsFieldKey[] = [
  'lifecycle',
  'status',
  'runtime',
  'latency',
  'spend',
];

const ALL_AGENTS_DEFAULT_COLUMNS_BY_MODE: Readonly<Record<'builder' | 'manager', readonly BuiltinAllAgentsFieldKey[]>> = {
  builder: ALL_AGENTS_DEFAULT_COLUMNS,
  manager: ALL_AGENTS_DEFAULT_COLUMNS,
};

export const allAgentsColumnsStorageKey = (tableViewId: string): string =>
  `acc.agentsTable.cols.${tableViewId}`;

function parseStoredColumns(raw: string | null): readonly AllAgentsFieldKey[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const out: AllAgentsFieldKey[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && isAllAgentsFieldKey(item) && !out.includes(item)) {
        out.push(item);
      }
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const memoryFallback = new Map<string, readonly AllAgentsFieldKey[]>();
const snapshotCache = new Map<string, { raw: string | null; parsed: readonly AllAgentsFieldKey[] | null }>();

const emit = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function getStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredAllAgentsColumns(tableViewId: string): readonly AllAgentsFieldKey[] | null {
  const key = allAgentsColumnsStorageKey(tableViewId);
  const ls = getStorage();
  if (ls) {
    try {
      const raw = ls.getItem(key);
      if (raw === null) return memoryFallback.get(key) ?? null;
      const cached = snapshotCache.get(key);
      if (cached && cached.raw === raw) return cached.parsed;
      const parsed = parseStoredColumns(raw);
      snapshotCache.set(key, { raw, parsed });
      return parsed;
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  }
  return memoryFallback.get(key) ?? null;
}

export function writeStoredAllAgentsColumns(tableViewId: string, keys: readonly AllAgentsFieldKey[] | null): void {
  const key = allAgentsColumnsStorageKey(tableViewId);
  const normalized = keys ? keys.filter((k, i, arr) => isAllAgentsFieldKey(k) && arr.indexOf(k) === i) : [];
  const ls = getStorage();
  if (ls) {
    try {
      if (normalized.length > 0) {
        const raw = JSON.stringify(normalized);
        ls.setItem(key, raw);
        snapshotCache.set(key, { raw, parsed: normalized });
      } else {
        ls.removeItem(key);
        snapshotCache.delete(key);
      }
      memoryFallback.delete(key);
      emit();
      return;
    } catch {
      // Fall back to in-memory session storage when quota/private mode blocks writes.
    }
  }
  if (normalized.length > 0) memoryFallback.set(key, normalized);
  else memoryFallback.delete(key);
  emit();
}

export function clearAllAgentsColumnsFallback(): void {
  memoryFallback.clear();
  snapshotCache.clear();
  emit();
}

const NO_EXTRA_KEYS: readonly ExtensionFieldKey[] = [];

export function useAllAgentsColumnList(
  tableViewId: string,
  mode: 'builder' | 'manager' = 'builder',
  defaultExtraKeys: readonly ExtensionFieldKey[] = NO_EXTRA_KEYS,
): {
  shown: readonly AllAgentsFieldKey[];
  defaults: readonly AllAgentsFieldKey[];
  change: (keys: readonly AllAgentsFieldKey[]) => void;
  reset: () => void;
} {
  const defaults = useMemo<readonly AllAgentsFieldKey[]>(() => {
    const base = ALL_AGENTS_DEFAULT_COLUMNS_BY_MODE[mode];
    if (defaultExtraKeys.length === 0) return base;
    const extras = defaultExtraKeys.filter((k, i, arr) => isExtensionFieldKey(k) && arr.indexOf(k) === i);
    return extras.length > 0 ? [...base, ...extras] : base;
  }, [mode, defaultExtraKeys]);
  const stored = useSyncExternalStore(
    subscribe,
    () => readStoredAllAgentsColumns(tableViewId),
    () => null,
  );
  const shown = useMemo(
    () => (stored && stored.length > 0 ? stored : defaults),
    [stored, defaults],
  );
  const reset = useCallback(() => writeStoredAllAgentsColumns(tableViewId, null), [tableViewId]);
  const change = useCallback(
    (keys: readonly AllAgentsFieldKey[]) => {
      if (keys.join('|') === defaults.join('|')) writeStoredAllAgentsColumns(tableViewId, null);
      else writeStoredAllAgentsColumns(tableViewId, keys);
    },
    [tableViewId, defaults],
  );
  return { shown, defaults, change, reset };
}
