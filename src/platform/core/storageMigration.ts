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
 * One-time, idempotent migration from legacy dated browser storage keys
 * (`acc.nov*` / `acc.oct*`) to clean domain keys (`acc.*`).
 *
 * Runs at app boot before any `persistedChoice` or feature store reads storage
 * (`bootStorageMigration.ts`, imported first in `main.tsx`).
 *
 * Guarantees:
 * - Never overwrites an existing value at the new key.
 * - Preserves the old key if `setItem` throws (e.g. `QuotaExceededError`).
 * - Removes retired prototype override keys.
 * - Safe to call repeatedly: a second run makes zero writes or removals.
 */

export const LEGACY_LOCAL_STORAGE_KEY_MAP: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['acc.nov2.attention.done', 'acc.attention.done'],
  ['acc.nov3.owned', 'acc.owned'],
  ['acc.nov5.visitAt', 'acc.visitAt'],
  ['acc.nov6.kpis', 'acc.kpis'],
  ['acc.nov9.kpiFooter', 'acc.kpiFooter'],
  ['acc.nov10.attention.deferred', 'acc.attention.deferred'],
  ['acc.nov10.viewPins', 'acc.viewPins'],
  ['acc.managerHome.order', 'acc.views.layout.fleet.order'],
  ['acc.managerHome.folded', 'acc.views.layout.fleet.folded'],
  ['acc.managerHome.hidden', 'acc.views.layout.fleet.hidden'],
  ['acc.views.layout.manager.order', 'acc.views.layout.fleet.order'],
  ['acc.views.layout.manager.folded', 'acc.views.layout.fleet.folded'],
  ['acc.views.layout.manager.hidden', 'acc.views.layout.fleet.hidden'],
  ['acc.nov11.managerHome.order', 'acc.views.layout.fleet.order'],
  ['acc.nov11.managerHome.folded', 'acc.views.layout.fleet.folded'],
  ['acc.nov11.managerHome.hidden', 'acc.views.layout.fleet.hidden'],
  ['acc.views.layout.builder.order', 'acc.views.layout.agents.order'],
  ['acc.views.layout.builder.folded', 'acc.views.layout.agents.folded'],
  ['acc.views.layout.builder.hidden', 'acc.views.layout.agents.hidden'],
  ['acc.nov13.builderHome.order', 'acc.builderHome.order'],
  ['acc.nov13.builderHome.folded', 'acc.builderHome.folded'],
  ['acc.nov13.builderHome.hidden', 'acc.builderHome.hidden'],
  ['acc.nov13.managerHome.g1', 'acc.managerHome.g1'],
  ['acc.nov13.managerHome.g2', 'acc.managerHome.g2'],
  ['acc.nov13.managerHome.g3', 'acc.managerHome.g3'],
  ['acc.nov13.managerHome.g4', 'acc.managerHome.g4'],
  ['acc.nov17.traces.cols', 'acc.traces.cols'],
]);

/**
 * Dynamic prefix migrations, ordered newest-first so newer dated prefixes win
 * when an older prefix maps to the same target key.
 */
const LEGACY_LOCAL_STORAGE_PREFIX_MAP: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['acc.views.board.manager.', 'acc.views.board.fleet.'],
  ['acc.views.board.builder.', 'acc.views.board.agents.'],
  ['acc.nov11.kpis.', 'acc.kpis.'],
  ['acc.nov6.kpis.', 'acc.kpis.'],
  ['acc.nov5.kpis.', 'acc.kpis.'],
  ['acc.nov13.agentsTable.cols.', 'acc.agentsTable.cols.'],
  ['acc.nov15.columns.', 'acc.columns.'],
]);

const VIEW_ID_MAP_KEYS: readonly string[] = Object.freeze([
  'acc.views.env.v1',
  'acc.views.added.v1',
  'acc.views.titles.v1',
]);

const LEGACY_VIEW_ID_RENAMES: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['manager', 'fleet'],
  ['builder', 'agents'],
]);

/** Retired legacy localStorage keys removed on boot. */
export const RETIRED_LOCAL_STORAGE_KEYS: readonly string[] = Object.freeze([
  'acc.nov13.waveBandPadTop',
  // Builder Home's sections no longer fold or reorder.
  'acc.builderHome.order',
  'acc.builderHome.folded',
  'acc.builderHome.hidden',
  // A revision row opens no side panel any more: its width has no reader.
  'adk.deploymentsInspectorWidth',
  // Design options and tuners left the gear; their one look is baked in code.
  'acc.topBarSpacing',
  'acc.nov13.topBarSpacing',
  'acc.modeSwitch',
  'acc.nov9.modeSwitch',
  'acc.onboardingGradient',
  'acc.nov16.onboardingGradient',
  'acc.mapFace',
  'acc.nov11.mapFace',
  'acc.gestureSound',
  'acc.nov13.gestureSound',
  // Baked design values the shipped-defaults file still named: nothing reads them.
  'acc.cardCorner',
  'acc.nov6.cardCorner',
  'acc.sectionGap',
  'acc.nov6.sectionGap',
  'acc.pageTitleType',
  'acc.nov7.pageTitleType',
  'acc.sectionTitleType',
  'acc.nov7.sectionTitleType',
  'acc.cardGap',
  'acc.nov9.cardGap',
  'acc.tabCorner',
  'acc.nov9.tabCorner',
  'acc.heroMark',
  'acc.nov11.heroMark',
  'acc.inspectorRow',
  'acc.homeBandTune',
  'acc.nov13.homeBandTune',
  'acc.homeBandTuner',
  'acc.nov13.homeBandTuner',
  // The lifecycle ring tuner's fields and its open state.
  'acc.ring.size',
  'acc.nov11.ring.size',
  'acc.ring.band',
  'acc.nov11.ring.band',
  'acc.ring.gap',
  'acc.nov11.ring.gap',
  'acc.ring.arrow',
  'acc.nov11.ring.arrow',
  'acc.ring.corner',
  'acc.nov11.ring.corner',
  'acc.ring.pad',
  'acc.nov11.ring.pad',
  'acc.ring.icon',
  'acc.nov11.ring.icon',
  'acc.ring.hub',
  'acc.nov11.ring.hub',
  'acc.ring.hubFollows',
  'acc.nov11.ring.hubFollows',
  'acc.ring.hubSize',
  'acc.nov11.ring.hubSize',
  'acc.ring.focus',
  'acc.nov11.ring.focus',
  'acc.ring.lift',
  'acc.nov11.ring.lift',
  'acc.ring.align',
  'acc.nov11.ring.align',
  'acc.ring.side',
  'acc.nov11.ring.side',
  'acc.ring.action',
  'acc.nov11.ring.action',
  'acc.ring.lead',
  'acc.nov11.ring.lead',
  'acc.ring.tuner',
  'acc.nov11.ring.tuner',
  // Home's open tab lives in the address (`?view=`), so the stored active and default view have no reader.
  'acc.views.active',
  'acc.views.default',
]);

export const LEGACY_SESSION_STORAGE_KEY_MAP: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['acc.nov9.cameFrom', 'acc.cameFrom'],
]);

export interface StorageMigrationOptions {
  local?: Storage | null;
  session?: Storage | null;
}

function migrateExactKey(storage: Storage, oldKey: string, newKey: string): void {
  let oldValue: string | null;
  try {
    oldValue = storage.getItem(oldKey);
  } catch {
    return;
  }
  if (oldValue === null) return;

  try {
    if (storage.getItem(newKey) === null) {
      storage.setItem(newKey, oldValue);
    }
    storage.removeItem(oldKey);
  } catch {
    // QuotaExceededError or restricted storage: leave oldKey intact.
  }
}

function migratePrefix(storage: Storage, oldPrefix: string, newPrefix: string): void {
  const matched: string[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(oldPrefix)) {
        matched.push(key);
      }
    }
  } catch {
    return;
  }

  for (const oldKey of matched) {
    const newKey = `${newPrefix}${oldKey.slice(oldPrefix.length)}`;
    migrateExactKey(storage, oldKey, newKey);
  }
}

function defaultStorage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window[kind];
  } catch {
    return null;
  }
}

function migrateViewIdJsonMaps(storage: Storage): void {
  for (const storageKey of VIEW_ID_MAP_KEYS) {
    let raw: string | null;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      return;
    }
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
    const record = parsed as Record<string, unknown>;
    let changed = false;
    for (const [oldId, newId] of LEGACY_VIEW_ID_RENAMES) {
      if (!Object.hasOwn(record, oldId)) continue;
      if (!Object.hasOwn(record, newId)) {
        record[newId] = record[oldId];
      }
      delete record[oldId];
      changed = true;
    }
    if (!changed) continue;
    try {
      storage.setItem(storageKey, JSON.stringify(record));
    } catch {
      // QuotaExceededError or restricted storage: leave existing entry intact.
    }
  }
}

/**
 * Migrates any legacy dated storage keys in `localStorage` and `sessionStorage`
 * to their date-free domain keys. Idempotent and safe under storage errors.
 */
export function migrateLegacyStorageKeys(opts?: StorageMigrationOptions): void {
  const local = opts && 'local' in opts ? opts.local : defaultStorage('localStorage');
  if (local) {
    for (const [oldKey, newKey] of LEGACY_LOCAL_STORAGE_KEY_MAP) {
      migrateExactKey(local, oldKey, newKey);
    }
    for (const [oldPrefix, newPrefix] of LEGACY_LOCAL_STORAGE_PREFIX_MAP) {
      migratePrefix(local, oldPrefix, newPrefix);
    }
    migrateViewIdJsonMaps(local);
    for (const retiredKey of RETIRED_LOCAL_STORAGE_KEYS) {
      try {
        if (local.getItem(retiredKey) !== null) {
          local.removeItem(retiredKey);
        }
      } catch {
        // Ignore blocked storage.
      }
    }
  }

  const session = opts && 'session' in opts ? opts.session : defaultStorage('sessionStorage');
  if (session) {
    for (const [oldKey, newKey] of LEGACY_SESSION_STORAGE_KEY_MAP) {
      migrateExactKey(session, oldKey, newKey);
    }
  }
}
