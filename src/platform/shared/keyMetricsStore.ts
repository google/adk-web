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
 * A person's pick and order of a Key metrics section's metrics: which metrics show, in what order,
 * by key, kept in localStorage. An edit stays where it was made:
 *
 * - **Homes & Agent Overviews** (`overviewKeyMetricsStore`, `acc.kpis.<mode>.home` or
 *   `acc.kpis.<mode>.agent.<id>`): Builder Home, Manager Home, and each agent's Overview per mode keep their own
 *   list and open on the mode's default (`KEY_METRICS_DEFAULTS_BY_MODE`).
 * - **One-time migration.** When initializing `acc.kpis.*`, if valid picks exist in the legacy shared keys
 *   (`acc.kpis`, `acc.kpis.mode.<mode>`, `acc.kpis.mine`, `acc.kpis.fleet`,
 *   `acc.overview.metrics.v1`) or page keys (`acc.kpis.<page>` for a per-agent page store), they are copied once
 *   into the `acc.kpis.*` store(s) and the legacy keys are removed once written cleanly. If any storage write
 *   throws (`QuotaExceededError`), legacy keys are preserved so picks are never lost.
 * - **A page's own list** (`pageKeyMetricsStore`, `acc.kpis.<page>` or `acc.kpis.<page>.agent.<agent>`), for
 *   a page whose metrics are its own (Eval runs, Pick pages, Manager sections). Read through `useKeyMetricList` or
 *   `usePageKeyMetrics`.
 * - **Skip, never drop.** A key the page's catalog lacks stays in the stored list on writes (`withUnshown`).
 */
import { useCallback, useSyncExternalStore } from 'react';
import { createStoredState } from '../storage/index.ts';

/** A stored list: each valid key once, in its order; null when nothing valid is stored. */
export function readKeyMetrics(raw: string | null, isKey: (k: string) => boolean = isMetricKey, translate: (k: string) => string | null = (k) => k): string[] | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(parsed)) return null;
    const keys = [
      ...new Set(
        parsed.flatMap((x) => {
          if (typeof x !== 'string') return [];
          const k = translate(x);
          return k !== null && isKey(k) ? [k] : [];
        }),
      ),
    ];
    return keys.length ? keys : null;
  } catch {
    return null;
  }
}

/** A key a list may hold: a short slug (`tokens`, `pass-rate`, an archetype KPI's id). */
export const isMetricKey = (k: string): boolean => /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(k);

export interface KeyMetricsLegacy {
  /** The older list's storage key. */
  key: string;
  /** Its id to today's key, or null to leave it out. Unset: the id is the key. */
  translate?: (id: string) => string | null;
}

export interface KeyMetricsStore {
  storageKey: string;
  /** The stored list, or null while nothing is stored (the page's default shows). Re-renders on a change. */
  use: () => readonly string[] | null;
  get: () => readonly string[] | null;
  /** Listens for a change (for `useSyncExternalStore`). */
  subscribe: (listener: () => void) => () => void;
  /** Stores a list; an empty one clears it, so the default shows. */
  set: (keys: readonly string[]) => void;
  /** Back to the default: writes an empty list, so older lists are not read again. */
  reset: () => void;
  /** Reads storage again (tests that seed localStorage before a page loads). */
  reload: () => void;
}

const storage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

/**
 * One list under `storageKey`. `legacy` names older lists to take over once: while nothing is stored under the key, the
 * first valid legacy list is copied once under `storageKey` and all `legacy` keys are removed when the write succeeds.
 */
export function keyMetricsStore(
  storageKey: string,
  opts: { isKey?: (k: string) => boolean; legacy?: readonly KeyMetricsLegacy[]; onInitMigrate?: (ls: Storage) => string[] | null } = {},
): KeyMetricsStore {
  const isKey = opts.isKey ?? isMetricKey;
  const legacy = opts.legacy ?? [];

  const stored = createStoredState<readonly string[] | null>({
    key: storageKey,
    defaultValue: null,
    parse: (raw) => readKeyMetrics(raw, isKey),
    serialize: (keys) => (keys && keys.length > 0 ? JSON.stringify(keys) : null),
  });

  const migrateLegacy = (): void => {
    const ls = storage();
    if (!ls) return;
    let raw: string | null;
    try {
      raw = ls.getItem(storageKey);
    } catch {
      return;
    }
    if (raw !== null) return;
    if (opts.onInitMigrate) {
      const migrated = opts.onInitMigrate(ls);
      if (migrated) {
        // If `onInitMigrate` succeeded in writing to storage, `stored.reload()` picks it up.
        // If `setItem` threw (`QuotaExceededError`), keep the resolved list in memory for this visit.
        let persisted = false;
        try {
          persisted = ls.getItem(storageKey) !== null;
        } catch {
          // Keep `persisted = false`.
        }
        if (persisted) stored.reload();
        else stored.set(migrated);
      }
      return;
    }
    for (const l of legacy) {
      let legacyRaw: string | null;
      try {
        legacyRaw = ls.getItem(l.key);
      } catch {
        continue;
      }
      const old = readKeyMetrics(legacyRaw, isKey, l.translate);
      if (!old) continue;
      let wrote = false;
      try {
        ls.setItem(storageKey, JSON.stringify(old));
        wrote = true;
      } catch {
        // Keep `wrote = false`.
      }
      if (wrote) {
        try {
          for (const k of legacy) ls.removeItem(k.key);
        } catch {
          // Best-effort cleanup after copy.
        }
        stored.reload();
      } else {
        stored.set(old);
      }
      return;
    }
  };

  migrateLegacy();

  return {
    storageKey,
    use: stored.useValue,
    get: stored.get,
    subscribe: stored.subscribe,
    set: (next) => {
      const keys = [...new Set(next.filter(isKey))];
      stored.set(keys.length ? keys : null);
    },
    reset: () => {
      const ls = storage();
      if (ls) {
        try {
          for (const l of legacy) ls.removeItem(l.key);
        } catch {
          /* private mode */
        }
      }
      stored.reset();
    },
    reload: () => {
      migrateLegacy();
      stored.reload();
    },
  };
}

/**
 * The keys a page shows: the stored ones its catalog holds, in their order; else its default (every metric in the
 * catalog's order unless the page names fewer). Never empty while the catalog holds a metric.
 */
export function shownKeysOf(stored: readonly string[] | null, catalog: readonly string[], defaults: readonly string[] = catalog): string[] {
  const known = (keys: readonly string[]) => keys.filter((k) => catalog.includes(k));
  const kept = known(stored ?? []);
  if (kept.length) return kept;
  const fallback = known(defaults);
  return fallback.length ? fallback : [...catalog];
}

/** A page's new list with the stored keys its catalog doesn't hold kept after it, in their order (skip, never drop). */
export function withUnshown(stored: readonly string[] | null, catalog: readonly string[], next: readonly string[]): string[] {
  return [...next, ...(stored ?? []).filter((k) => !catalog.includes(k) && !next.includes(k))];
}

// ── The shared list ─────────────────────────────────────────────────────────────────────────────────────────────

/** The metrics every Home and Overview catalog keys alike: the base seven, then ACC's own, merged. */
export const KEY_METRIC_KEYS = [
  'tokens',
  'spend',
  'active',
  'incidents',
  'requests',
  'errors',
  'latency',
  'pass-rate',
  'revision',
  'model',
  'tools',
  'sub-agents',
] as const;
export type KeyMetricKey = (typeof KEY_METRIC_KEYS)[number];

/** What the Homes and Overviews show until the person changes it. */
export const KEY_METRICS_DEFAULT: readonly KeyMetricKey[] = ['tokens', 'spend', 'active'];
/** Per-mode defaults: Builder tracks live agent health; Manager tracks usage, spend, deployments. */
export const KEY_METRICS_DEFAULTS_BY_MODE: Readonly<Record<'builder' | 'manager', readonly KeyMetricKey[]>> = {
  builder: ['active', 'errors', 'incidents', 'latency'],
  manager: ['tokens', 'spend', 'active'],
};

/** The one list the Homes and every Overview read. */
export const KEY_METRICS_STORE_KEY = 'acc.kpis';
/** ACC's Overview picks before the shared list: `useOverviewMetricPicks` re-exports it as `OVERVIEW_METRICS_KEY`. */
export const OVERVIEW_PICKS_LEGACY_KEY = 'acc.overview.metrics.v1';

/** ACC's old Overview ids whose name changed in the shared list; every other `<pillar>.<name>` keeps its name. */
const LEGACY_RENAMES: Record<string, string> = { 'ship.deployments': 'active' };

/** An old Overview pick (`operate.requests`) as a shared key (`requests`). */
export const legacyKeyOf = (id: string): string | null => {
  if (LEGACY_RENAMES[id]) return LEGACY_RENAMES[id];
  const dot = id.indexOf('.');
  return dot > 0 ? id.slice(dot + 1) || null : id;
};

/** Legacy overview keys migrated once into `acc.kpis.<mode>.home` (and `.agent.<id>` if opened first). */
const KEY_METRICS_LEGACY: readonly KeyMetricsLegacy[] = [
  { key: 'acc.kpis.mine' },
  { key: 'acc.kpis.fleet' },
  { key: OVERVIEW_PICKS_LEGACY_KEY, translate: legacyKeyOf },
];

const OVERVIEW_LEGACY_MODE_KEYS: Readonly<Record<'builder' | 'manager', string>> = {
  builder: `${KEY_METRICS_STORE_KEY}.mode.builder`,
  manager: `${KEY_METRICS_STORE_KEY}.mode.manager`,
};

const ALL_LEGACY_OVERVIEW_KEYS: readonly string[] = [
  KEY_METRICS_STORE_KEY,
  OVERVIEW_LEGACY_MODE_KEYS.builder,
  OVERVIEW_LEGACY_MODE_KEYS.manager,
  'acc.kpis.mine',
  'acc.kpis.fleet',
  OVERVIEW_PICKS_LEGACY_KEY,
];

/** Storage key for scoped Home (`acc.kpis.<mode>.home`) or agent Overview (`acc.kpis.<mode>.agent.<id>`). */
export const overviewKeyMetricsKey = (mode: 'builder' | 'manager', agent?: string): string =>
  agent ? `acc.kpis.${mode}.agent.${agent}` : `acc.kpis.${mode}.home`;

function readFirstLegacy(ls: Storage, keys: readonly (KeyMetricsLegacy | string)[]): string[] | null {
  for (const item of keys) {
    const key = typeof item === 'string' ? item : item.key;
    const translate = typeof item === 'string' ? undefined : item.translate;
    try {
      const parsed = readKeyMetrics(ls.getItem(key), isMetricKey, translate);
      if (parsed) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * One-time migration from `acc.kpis*` / `acc.kpis.*` / `acc.overview.metrics.v1` into `acc.kpis.*`.
 * Copies picks into both mode Homes (plus the target agent store if an Overview initializes first), then removes all
 * legacy shared keys once written. Preserves legacy keys if `setItem` throws (e.g. quota exceeded).
 */
function migrateLegacyOverview(ls: Storage, targetMode: 'builder' | 'manager', targetKey: string, agent?: string): string[] | null {
  try {
    if (!ALL_LEGACY_OVERVIEW_KEYS.some((k) => ls.getItem(k) !== null)) return null;
  } catch {
    return null;
  }

  const builderList = readFirstLegacy(ls, [
    OVERVIEW_LEGACY_MODE_KEYS.builder,
    KEY_METRICS_STORE_KEY,
    'acc.kpis.mine',
    { key: OVERVIEW_PICKS_LEGACY_KEY, translate: legacyKeyOf },
    'acc.kpis.fleet',
  ]);
  const managerList = readFirstLegacy(ls, [
    OVERVIEW_LEGACY_MODE_KEYS.manager,
    KEY_METRICS_STORE_KEY,
    'acc.kpis.fleet',
    { key: OVERVIEW_PICKS_LEGACY_KEY, translate: legacyKeyOf },
    'acc.kpis.mine',
  ]);
  const targetList = targetMode === 'builder' ? (builderList ?? managerList) : (managerList ?? builderList);

  const pendingWrites: Array<[string, readonly string[]]> = [];
  const builderHome = overviewKeyMetricsKey('builder');
  const managerHome = overviewKeyMetricsKey('manager');
  try {
    if (builderList && ls.getItem(builderHome) === null) pendingWrites.push([builderHome, builderList]);
    if (managerList && ls.getItem(managerHome) === null) pendingWrites.push([managerHome, managerList]);
    if (agent && targetList && ls.getItem(targetKey) === null) pendingWrites.push([targetKey, targetList]);
    for (const [k, list] of pendingWrites) {
      ls.setItem(k, JSON.stringify(list));
    }
    for (const k of ALL_LEGACY_OVERVIEW_KEYS) ls.removeItem(k);
  } catch {
    // QuotaExceededError or private mode: keep old keys intact and return the resolved list for this session.
  }
  return targetList;
}

const overviews = new Map<string, KeyMetricsStore>();
/** Scoped list for Builder/Manager Home (`acc.kpis.<mode>.home`) or Agent Overview (`acc.kpis.<mode>.agent.<id>`). */
export function overviewKeyMetricsStore(mode: 'builder' | 'manager', agent?: string): KeyMetricsStore {
  const key = overviewKeyMetricsKey(mode, agent);
  let store = overviews.get(key);
  if (!store) {
    store = keyMetricsStore(key, {
      onInitMigrate: (ls) => migrateLegacyOverview(ls, mode, key, agent),
    });
    overviews.set(key, store);
  }
  return store;
}

let shared: KeyMetricsStore | null = null;
/** The legacy default shared store, kept for non-scoped tests/fallback callers. */
export const sharedKeyMetrics = (): KeyMetricsStore => (shared ??= keyMetricsStore(KEY_METRICS_STORE_KEY, { legacy: KEY_METRICS_LEGACY }));

const pages = new Map<string, KeyMetricsStore>();
/**
 * The storage key of a page's own list: `acc.kpis.<page>`; on a page about one agent, that agent's list,
 * `acc.kpis.<page>.agent.<agent>`.
 */
export const pageKeyMetricsKey = (page: string, agent?: string) =>
  agent ? `acc.kpis.${page}.agent.${agent}` : `${KEY_METRICS_STORE_KEY}.${page}`;

/**
 * A page's own list (Eval runs, Pick pages, Manager sections), or one agent's list on that page.
 * When initializing an agent-scoped store for the first time, copies & cleans any legacy `acc.kpis.<page>`.
 */
export function pageKeyMetricsStore(page: string, agent?: string): KeyMetricsStore {
  const key = pageKeyMetricsKey(page, agent);
  let store = pages.get(key);
  if (!store) {
    const legacy: KeyMetricsLegacy[] = agent ? [{ key: `${KEY_METRICS_STORE_KEY}.${page}` }] : [];
    store = keyMetricsStore(key, { legacy });
    pages.set(key, store);
  }
  return store;
}

/** React hook wrapper around `pageKeyMetricsStore(page, agent)` returning `[shownOrNull, setKeys]`. */
export function usePageKeyMetrics(page: string, agent?: string): [readonly string[] | null, (keys: readonly string[]) => void] {
  const store = pageKeyMetricsStore(page, agent);
  const stored = useSyncExternalStore(store.subscribe, store.get, () => null);
  return [stored, store.set];
}

/** Resets every page-scoped KPI store to its default (used in tests). */
export function resetPageKeyMetrics() {
  for (const store of pages.values()) store.reset();
}

/** Forgets every store, so the next read starts from localStorage (tests clear localStorage themselves). */
export function resetKeyMetricsForTests() {
  shared = null;
  overviews.clear();
  pages.clear();
}

export interface KeyMetricList {
  /** The keys the page shows, in their order. */
  shown: string[];
  /** A new pick or order from the page (a drop, an arrow key, the dialog's Save); unshown stored keys are kept. */
  change: (keys: readonly string[]) => void;
  /** Back to the default (a Save of the default in the dialog). */
  reset: () => void;
  /** The page's default keys, in their order (catalog keys only): what the dialog's Reset to default brings back. */
  defaults: string[];
}

/**
 * A list as a page reads it: the shown keys for its catalog, and the setters. `store` defaults to the shared list, with
 * its default; pass `pageKeyMetricsStore(page)` (and that page's default) for a page of its own.
 */
export function useKeyMetricList(catalog: readonly string[], opts: { store?: KeyMetricsStore; defaults?: readonly string[] } = {}): KeyMetricList {
  const store = opts.store ?? sharedKeyMetrics();
  const defaults = opts.defaults ?? (opts.store ? catalog : KEY_METRICS_DEFAULT);
  const stored = useSyncExternalStore(store.subscribe, store.get, () => null);
  const shown = shownKeysOf(stored, catalog, defaults);
  const catalogKey = catalog.join('|');
  const change = useCallback(
    (keys: readonly string[]) => store.set(withUnshown(store.get(), catalogKey ? catalogKey.split('|') : [], keys)),
    [store, catalogKey],
  );
  const reset = useCallback(() => store.reset(), [store]);
  return { shown, change, reset, defaults: shownKeysOf(null, catalog, defaults) };
}
