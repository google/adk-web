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
 * Per-section inline card customization stores, built-in card descriptor mapping, and YAML round-trip helpers for
 * card-based sections (`KeyMetricsSection`, `ManagerDomainCardsSection`, and `AnalyticsBoardSection`).
 *
 * Every preference lives behind `createStoredState` (`platform/storage/storedState.ts`) under `<storeKey>.*`, so
 * `clearViewSectionStorage` (`sectionScope.ts`) forgets scoped copies automatically when a custom view is deleted:
 * - `<storeKey>.sizes`: per-card width & rowSpan (`CardSizeSpec`)
 * - `<storeKey>.overrides`: per-card `ViewCardSpec` replacements for edited built-in or tail cards
 * - `<storeKey>.tailHidden`: whether a Manager domain section's tail chart card is hidden
 * - `<storeKey>.title`: persisted section title for standalone sections outside a view canvas
 */
import { ACC_CUSTOM_SECTION_DEFAULT_TITLE } from '../../copy.ts';
import { isValidDataSourceId, type DataSourceId } from '../a2ui/types.ts';
import { createStoredState, type StoredState } from '../storage/storedState.ts';
import {
  EXTENSION_MEASURE_PREFIX,
  customModuleDefaultTitle,
  customModuleKey,
  customModuleMeasureOf,
  customModuleReadFields,
  customModulesStore,
  isCustomModuleKey,
} from './customModules.ts';
import { inferCustomSectionSources } from './customSectionModel.ts';
import { SECTION_TITLE_MAX } from './viewStore.ts';
import type {
  CustomSectionSource,
  ViewCardKind,
  ViewCardSort,
  ViewCardSpec,
  ViewCardWidth,
  ViewMetricId,
  ViewSectionSpec,
} from './viewTypes.ts';

// ── Shared validation helpers ───────────────────────────────────────────────────────────────────────────────────

export type CardSizeSpec = {
  readonly width: ViewCardWidth;
  /** Optional exact 12-track column span (3..12) so sibling-adjusted pairs like 5+7 or 7+5 persist exactly. */
  readonly colSpan?: number;
  readonly rowSpan?: 1 | 2;
};

const VALID_WIDTHS: ReadonlySet<ViewCardWidth> = new Set([
  'quarter',
  'third',
  'half',
  'two-thirds',
  'three-quarters',
  'full',
]);

const VALID_KINDS: ReadonlySet<ViewCardKind> = new Set([
  'kpi',
  'bar_breakdown',
  'donut_share',
  'time_series',
  'table',
  'meter',
  'key_value',
  'timeline',
  'notice',
  'connections',
]);

const VALID_GROUP_BY: ReadonlySet<NonNullable<ViewCardSpec['groupBy']>> = new Set([
  'none',
  'agent',
  'model',
  'env',
  'category',
  'stage',
  'extension',
]);

const VALID_METRICS: ReadonlySet<ViewMetricId> = new Set([
  'spend',
  'tokens',
  'requests',
  'error_rate',
  'failed_requests',
  'latency_p95',
  'active_agents',
  'pass_rate',
  'eval_coverage',
]);

const VALID_SORTS: ReadonlySet<ViewCardSort> = new Set(['desc', 'asc']);

const VALID_NOTICE_TONES: ReadonlySet<NonNullable<ViewCardSpec['noticeTone']>> = new Set([
  'neutral',
  'positive',
  'warning',
  'error',
]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isCardWidth = (v: unknown): v is ViewCardWidth =>
  typeof v === 'string' && VALID_WIDTHS.has(v as ViewCardWidth);

function normalizeCardSize(raw: unknown): CardSizeSpec | null {
  if (!isRecord(raw) || !isCardWidth(raw.width)) return null;
  if (raw.rowSpan !== undefined && raw.rowSpan !== 1 && raw.rowSpan !== 2) return null;
  const colSpan =
    typeof raw.colSpan === 'number' && Number.isFinite(raw.colSpan) && raw.colSpan >= 3 && raw.colSpan <= 12
      ? Math.round(raw.colSpan)
      : undefined;
  return {
    width: raw.width,
    ...(colSpan !== undefined ? { colSpan } : {}),
    ...(raw.rowSpan === 2 ? { rowSpan: 2 as const } : {}),
  };
}

function sanitizeCardSpec(raw: unknown): ViewCardSpec | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.kind !== 'string' || !VALID_KINDS.has(raw.kind as ViewCardKind)) return null;
  if (typeof raw.metric !== 'string' || !VALID_METRICS.has(raw.metric as ViewMetricId)) return null;
  if (!isCardWidth(raw.width)) return null;

  const source =
    typeof raw.source === 'string' && raw.source.trim() && isValidDataSourceId(raw.source.trim())
      ? (raw.source.trim() as DataSourceId)
      : undefined;
  const measure = typeof raw.measure === 'string' && raw.measure.trim() ? raw.measure.trim() : undefined;
  const groupBy =
    typeof raw.groupBy === 'string' &&
    VALID_GROUP_BY.has(raw.groupBy as NonNullable<ViewCardSpec['groupBy']>) &&
    raw.groupBy !== 'none'
      ? (raw.groupBy as ViewCardSpec['groupBy'])
      : undefined;
  const limit =
    typeof raw.limit === 'number' && Number.isFinite(raw.limit) && raw.limit >= 1
      ? Math.floor(raw.limit)
      : undefined;
  const sort =
    typeof raw.sort === 'string' && VALID_SORTS.has(raw.sort as ViewCardSort)
      ? (raw.sort as ViewCardSort)
      : undefined;
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined;
  const max = typeof raw.max === 'number' && Number.isFinite(raw.max) && raw.max > 0 ? raw.max : undefined;
  const noticeTone =
    typeof raw.noticeTone === 'string' &&
    VALID_NOTICE_TONES.has(raw.noticeTone as NonNullable<ViewCardSpec['noticeTone']>)
      ? (raw.noticeTone as NonNullable<ViewCardSpec['noticeTone']>)
      : undefined;
  const noticeText = typeof raw.noticeText === 'string' ? raw.noticeText : undefined;
  const rowSpan = raw.rowSpan === 2 ? (2 as const) : undefined;

  return {
    id: raw.id.trim(),
    kind: raw.kind as ViewCardKind,
    ...(source ? { source } : {}),
    ...(measure ? { measure } : {}),
    metric: raw.metric as ViewMetricId,
    ...(groupBy ? { groupBy } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(sort ? { sort } : {}),
    ...(title ? { title } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(noticeTone ? { noticeTone } : {}),
    ...(noticeText !== undefined ? { noticeText } : {}),
    width: raw.width,
    ...(rowSpan ? { rowSpan } : {}),
  };
}

function normalizeSectionTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const trimmed = title.trim().slice(0, SECTION_TITLE_MAX).trim();
  return trimmed || null;
}

// ── 1. Per-section card sizes store (`<storeKey>.sizes`) ────────────────────────────────────────────────────────

/** Storage key for a section's per-card width and rowSpan overrides. */
export const sectionCardSizesKey = (storeKey: string): string => `${storeKey}.sizes`;

const EMPTY_SIZES: Readonly<Record<string, CardSizeSpec>> = Object.freeze({});
const sizeStores = new Map<string, StoredState<Readonly<Record<string, CardSizeSpec>>>>();

const NO_SIZES = createStoredState<Readonly<Record<string, CardSizeSpec>>>({
  key: 'acc.sectionCardSizes.none',
  defaultValue: EMPTY_SIZES,
  storage: () => null,
  parse: () => EMPTY_SIZES,
  serialize: () => null,
});

/** Persisted per-card sizes map for a section (`<storeKey>.sizes`). */
export function sectionCardSizesStore(storeKey: string): StoredState<Readonly<Record<string, CardSizeSpec>>> {
  const key = sectionCardSizesKey(storeKey);
  let store = sizeStores.get(key);
  if (!store) {
    store = createStoredState<Readonly<Record<string, CardSizeSpec>>>({
      key,
      defaultValue: EMPTY_SIZES,
      parse: (raw) => {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (!isRecord(parsed)) return undefined;
          const out: Record<string, CardSizeSpec> = {};
          for (const [cardKey, value] of Object.entries(parsed)) {
            if (!cardKey) continue;
            const size = normalizeCardSize(value);
            if (size) out[cardKey] = size;
          }
          return Object.keys(out).length > 0 ? out : EMPTY_SIZES;
        } catch {
          return undefined;
        }
      },
      serialize: (map) => (Object.keys(map).length > 0 ? JSON.stringify(map) : null),
    });
    sizeStores.set(key, store);
  }
  return store;
}

/** Reactive per-card size overrides for a section; empty when `storeKey` is omitted. */
export const useSectionCardSizes = (storeKey?: string): Readonly<Record<string, CardSizeSpec>> =>
  (storeKey ? sectionCardSizesStore(storeKey) : NO_SIZES).useValue();

/** Stores a card's width and optional `rowSpan` (`1 | 2`). */
export function setSectionCardSize(storeKey: string, cardKey: string, size: CardSizeSpec): void {
  if (!cardKey) return;
  const normalized = normalizeCardSize(size);
  if (!normalized) return;
  const store = sectionCardSizesStore(storeKey);
  store.set({ ...store.get(), [cardKey]: normalized });
}

/** Atomically stores multiple card sizes in one update (used when resizing adjusts sibling cards on a row). */
export function setSectionCardSizesBatch(
  storeKey: string,
  updates: Readonly<Record<string, CardSizeSpec | null>>,
): void {
  const store = sectionCardSizesStore(storeKey);
  const next: Record<string, CardSizeSpec> = { ...store.get() };
  let changed = false;
  for (const [cardKey, size] of Object.entries(updates)) {
    if (!cardKey) continue;
    if (size === null) {
      if (cardKey in next) {
        delete next[cardKey];
        changed = true;
      }
      continue;
    }
    const normalized = normalizeCardSize(size);
    if (!normalized) continue;
    const prev = next[cardKey];
    if (prev?.width === normalized.width && prev?.colSpan === normalized.colSpan && prev?.rowSpan === normalized.rowSpan) {
      continue;
    }
    next[cardKey] = normalized;
    changed = true;
  }
  if (changed) store.set(Object.keys(next).length > 0 ? next : EMPTY_SIZES);
}

/** Removes one card's size override, returning it to its default span. */
export function removeSectionCardSize(storeKey: string, cardKey: string): void {
  const store = sectionCardSizesStore(storeKey);
  const prev = store.get();
  if (!(cardKey in prev)) return;
  const next: Record<string, CardSizeSpec> = { ...prev };
  delete next[cardKey];
  store.set(Object.keys(next).length > 0 ? next : EMPTY_SIZES);
}

/** Clears every card size override in the section. */
export function resetSectionCardSizes(storeKey: string): void {
  sectionCardSizesStore(storeKey).reset();
}

// ── 2. Per-section card overrides store (`<storeKey>.overrides`) ────────────────────────────────────────────────

/** Storage key for a section's in-place card configuration overrides. */
export const sectionCardOverridesKey = (storeKey: string): string => `${storeKey}.overrides`;

const EMPTY_OVERRIDES: Readonly<Record<string, ViewCardSpec>> = Object.freeze({});
const overrideStores = new Map<string, StoredState<Readonly<Record<string, ViewCardSpec>>>>();

const NO_OVERRIDES = createStoredState<Readonly<Record<string, ViewCardSpec>>>({
  key: 'acc.sectionCardOverrides.none',
  defaultValue: EMPTY_OVERRIDES,
  storage: () => null,
  parse: () => EMPTY_OVERRIDES,
  serialize: () => null,
});

/** Persisted per-card `ViewCardSpec` overrides for a section (`<storeKey>.overrides`). */
export function sectionCardOverridesStore(storeKey: string): StoredState<Readonly<Record<string, ViewCardSpec>>> {
  const key = sectionCardOverridesKey(storeKey);
  let store = overrideStores.get(key);
  if (!store) {
    store = createStoredState<Readonly<Record<string, ViewCardSpec>>>({
      key,
      defaultValue: EMPTY_OVERRIDES,
      parse: (raw) => {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (!isRecord(parsed)) return undefined;
          const out: Record<string, ViewCardSpec> = {};
          for (const [cardKey, value] of Object.entries(parsed)) {
            if (!cardKey) continue;
            const spec = sanitizeCardSpec(value);
            if (spec) out[cardKey] = spec;
          }
          return Object.keys(out).length > 0 ? out : EMPTY_OVERRIDES;
        } catch {
          return undefined;
        }
      },
      serialize: (map) => (Object.keys(map).length > 0 ? JSON.stringify(map) : null),
    });
    overrideStores.set(key, store);
  }
  return store;
}

/** Reactive per-card overrides for a section; empty when `storeKey` is omitted. */
export const useSectionCardOverrides = (storeKey?: string): Readonly<Record<string, ViewCardSpec>> =>
  (storeKey ? sectionCardOverridesStore(storeKey) : NO_OVERRIDES).useValue();

/** Stores an in-place `ViewCardSpec` override for any predefined KPI or tail chart card. */
export function setSectionCardOverride(storeKey: string, cardKey: string, spec: ViewCardSpec): void {
  if (!cardKey) return;
  const sanitized = sanitizeCardSpec(spec);
  if (!sanitized) return;
  const store = sectionCardOverridesStore(storeKey);
  store.set({ ...store.get(), [cardKey]: sanitized });
}

/** Removes one card's override, restoring its built-in presentation. */
export function removeSectionCardOverride(storeKey: string, cardKey: string): void {
  const store = sectionCardOverridesStore(storeKey);
  const prev = store.get();
  if (!(cardKey in prev)) return;
  const next: Record<string, ViewCardSpec> = { ...prev };
  delete next[cardKey];
  store.set(Object.keys(next).length > 0 ? next : EMPTY_OVERRIDES);
}

/** Clears every card override in the section. */
export function resetSectionCardOverrides(storeKey: string): void {
  sectionCardOverridesStore(storeKey).reset();
}

// ── 3. Per-section tail hidden store (`<storeKey>.tailHidden`) ──────────────────────────────────────────────────

/** Storage key for whether a Manager domain section's tail chart card is hidden. */
export const sectionTailHiddenKey = (storeKey: string): string => `${storeKey}.tailHidden`;

const tailHiddenStores = new Map<string, StoredState<boolean>>();

const NO_TAIL_HIDDEN = createStoredState<boolean>({
  key: 'acc.sectionTailHidden.none',
  defaultValue: false,
  storage: () => null,
  parse: () => false,
  serialize: () => null,
});

/** Persisted hidden flag for a Manager domain section's tail chart card (`<storeKey>.tailHidden`). */
export function sectionTailHiddenStore(storeKey: string): StoredState<boolean> {
  const key = sectionTailHiddenKey(storeKey);
  let store = tailHiddenStores.get(key);
  if (!store) {
    store = createStoredState<boolean>({
      key,
      defaultValue: false,
      parse: (raw) => {
        const trimmed = raw.trim().toLowerCase();
        if (trimmed === 'true' || trimmed === '1') return true;
        if (trimmed === 'false' || trimmed === '0') return false;
        return undefined;
      },
      serialize: (hidden) => (hidden ? 'true' : null),
    });
    tailHiddenStores.set(key, store);
  }
  return store;
}

/** Reactive hidden flag for a section's tail chart card; false when `storeKey` is omitted. */
export const useSectionTailHidden = (storeKey?: string): boolean =>
  (storeKey ? sectionTailHiddenStore(storeKey) : NO_TAIL_HIDDEN).useValue();

/** Hides or restores a section's tail chart card (`false` removes the storage key). */
export function setSectionTailHidden(storeKey: string, hidden: boolean): void {
  sectionTailHiddenStore(storeKey).set(Boolean(hidden));
}

/** Restores a section's tail chart card to visible. */
export function resetSectionTailHidden(storeKey: string): void {
  sectionTailHiddenStore(storeKey).reset();
}

// ── 4. Standalone section title store (`<storeKey>.title`) ──────────────────────────────────────────────────────

/** Storage key for a standalone section's inline-edited title. */
export const sectionStandaloneTitleKey = (storeKey: string): string => `${storeKey}.title`;

const standaloneTitleStores = new Map<string, StoredState<string | null>>();

const NO_STANDALONE_TITLE = createStoredState<string | null>({
  key: 'acc.sectionStandaloneTitle.none',
  defaultValue: null,
  storage: () => null,
  parse: () => null,
  serialize: () => null,
});

/** Persisted title for a section outside a view canvas (e.g. Home's global Key metrics). */
export function sectionStandaloneTitleStore(storeKey: string): StoredState<string | null> {
  const key = sectionStandaloneTitleKey(storeKey);
  let store = standaloneTitleStores.get(key);
  if (!store) {
    store = createStoredState<string | null>({
      key,
      defaultValue: null,
      parse: (raw) => normalizeSectionTitle(raw) ?? undefined,
      serialize: (value) => normalizeSectionTitle(value),
    });
    standaloneTitleStores.set(key, store);
  }
  return store;
}

/** Reactive standalone title override for a section; null when unset or `storeKey` is omitted. */
export const useSectionStandaloneTitle = (storeKey?: string): string | null =>
  (storeKey ? sectionStandaloneTitleStore(storeKey) : NO_STANDALONE_TITLE).useValue();

/** Sets or clears (`null` / empty string) a standalone section's title override. */
export function setSectionStandaloneTitle(storeKey: string, title: string | null): void {
  sectionStandaloneTitleStore(storeKey).set(normalizeSectionTitle(title));
}

/** Resets a standalone section's title override back to its default. */
export function resetSectionStandaloneTitle(storeKey: string): void {
  sectionStandaloneTitleStore(storeKey).reset();
}

/** Resets all inline card state stores (`sizes`, `overrides`, `tailHidden`, `title`) for a section. */
export function resetSectionCardState(storeKey: string): void {
  resetSectionCardSizes(storeKey);
  resetSectionCardOverrides(storeKey);
  resetSectionTailHidden(storeKey);
  resetSectionStandaloneTitle(storeKey);
}

// ── 5. Built-in card -> ViewCardSpec default mapper ─────────────────────────────────────────────────────────────

interface BuiltinCardDescriptor {
  readonly source: CustomSectionSource;
  readonly measure: string;
  readonly kind: ViewCardKind;
  readonly groupBy?: Exclude<ViewCardSpec['groupBy'], 'none' | undefined>;
  readonly defaultWidth?: ViewCardWidth;
}

/**
 * Closest real `CUSTOM_MODULE_MEASURES` descriptor for every known built-in Key metrics and Manager domain card key.
 * Every entry satisfies `customModuleFits` and `parseSectionYaml({ strictPairs: true })` so `CardConfigModal` and
 * `SectionYamlDialog` open with accurate, valid selections.
 */
const BUILTIN_CARD_DESCRIPTORS: Readonly<Record<string, BuiltinCardDescriptor>> = {
  // Key metrics (Builder & Manager Homes, Agent Overviews)
  active: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  active_deployments: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  active_agents: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  requests: { source: 'fleet_metrics', measure: 'requests', kind: 'kpi' },
  turns: { source: 'fleet_metrics', measure: 'requests', kind: 'kpi' },
  errors: { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  error_rate: { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  turn_error_rate: { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  latency: { source: 'fleet_metrics', measure: 'latency_p95', kind: 'kpi' },
  latency_p95: { source: 'fleet_metrics', measure: 'latency_p95', kind: 'kpi' },
  request_latency: { source: 'fleet_metrics', measure: 'latency_p95', kind: 'kpi' },
  turn_latency: { source: 'fleet_metrics', measure: 'latency_p95', kind: 'kpi' },
  spend: { source: 'fleet_metrics', measure: 'spend', kind: 'kpi' },
  spend_mtd: { source: 'fleet_metrics', measure: 'spend', kind: 'kpi' },
  'spend-mtd': { source: 'fleet_metrics', measure: 'spend', kind: 'kpi' },
  tokens: { source: 'fleet_metrics', measure: 'tokens', kind: 'kpi' },
  'ext-tokens': { source: 'fleet_metrics', measure: 'tokens', kind: 'kpi' },
  incidents: { source: 'signals', measure: 'open_signals', kind: 'kpi' },
  'pass-rate': { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  pass_rate: { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  'eval-score': { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  'eval-runs': { source: 'fleet_metrics', measure: 'requests', kind: 'kpi' },
  'eval-best': { source: 'fleet_metrics', measure: 'error_rate', kind: 'kpi' },
  eval_coverage: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  'eval-coverage': { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  revision: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  model: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  tools: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  'sub-agents': { source: 'agents', measure: 'active_agents', kind: 'kpi' },

  // Manager Group 1: Inventory & quality
  agents: { source: 'agents', measure: 'active_agents', groupBy: 'env', kind: 'bar_breakdown' },
  projects: { source: 'agents', measure: 'active_agents', kind: 'kpi' },
  cloud: { source: 'agents', measure: 'active_agents', groupBy: 'env', kind: 'bar_breakdown' },
  'in-dev': { source: 'agents', measure: 'active_agents', groupBy: 'env', kind: 'bar_breakdown' },
  'below-baseline': { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },

  // Manager Group 2: Cost & usage
  'usage-spikes': { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  spikes: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  'limit-breaches': { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  limits: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },

  // Manager Group 3: Active issues
  alerts: { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' },
  firing: { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' },
  'errors-latency': { source: 'fleet_metrics', measure: 'error_rate', kind: 'time_series' },
  health: { source: 'fleet_metrics', measure: 'error_rate', kind: 'time_series' },
  vulnerable: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  security: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  vulnerabilities: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },

  // Manager Group 4: Governance
  shadow: { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' },
  'no-identity': { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  identity: { source: 'signals', measure: 'open_signals', groupBy: 'agent', kind: 'bar_breakdown' },
  unapproved: { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' },
  models: { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' },

  // Manager domain tail charts
  tail: { source: 'fleet_metrics', measure: 'spend', groupBy: 'model', kind: 'bar_breakdown', defaultWidth: 'half' },
  'tail-inventory': { source: 'agents', measure: 'active_agents', groupBy: 'env', kind: 'bar_breakdown', defaultWidth: 'half' },
  'tail-cost': { source: 'fleet_metrics', measure: 'spend', groupBy: 'model', kind: 'bar_breakdown', defaultWidth: 'half' },
  'tail-issues': { source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown', defaultWidth: 'half' },
  'tail-governance': { source: 'fleet_metrics', measure: 'tokens', groupBy: 'model', kind: 'bar_breakdown', defaultWidth: 'half' },
};

/**
 * Maps any built-in catalog key (Key metrics, Manager domain cards, tail charts, or extension metrics) to the closest
 * valid `ViewCardSpec` so `CardConfigModal` and `SectionYamlDialog` open with meaningful initial selections.
 */
export function defaultCardSpecForKey(key: string, title?: string, defaultWidth?: ViewCardWidth): ViewCardSpec {
  const cleanKey = key.trim() || 'card';
  const lowered = cleanKey.toLowerCase();

  if (cleanKey.startsWith(EXTENSION_MEASURE_PREFIX) && cleanKey.length > EXTENSION_MEASURE_PREFIX.length) {
    const extMeasure = cleanKey.slice(EXTENSION_MEASURE_PREFIX.length);
    return {
      id: cleanKey,
      kind: 'kpi',
      source: 'extension_metrics',
      measure: extMeasure,
      metric: 'spend',
      width: defaultWidth ?? 'third',
      title: title?.trim() || customModuleDefaultTitle(cleanKey, 'none'),
    };
  }

  const descriptor = BUILTIN_CARD_DESCRIPTORS[cleanKey] ?? BUILTIN_CARD_DESCRIPTORS[lowered];
  if (descriptor) {
    const read = customModuleReadFields(descriptor.measure);
    const groupBy = descriptor.groupBy;
    return {
      id: cleanKey,
      kind: descriptor.kind,
      source: descriptor.source,
      measure: descriptor.measure,
      ...read,
      ...(groupBy ? { groupBy, limit: 5 } : {}),
      width: defaultWidth ?? descriptor.defaultWidth ?? 'third',
      title: title?.trim() || customModuleDefaultTitle(descriptor.measure, groupBy ?? 'none'),
    };
  }

  return {
    id: cleanKey,
    kind: 'kpi',
    source: 'fleet_metrics',
    measure: 'spend',
    metric: 'spend',
    width: defaultWidth ?? 'third',
    title: title?.trim() || customModuleDefaultTitle('spend', 'none'),
  };
}

// ── 6. Card section <-> YAML ViewSectionSpec round-trip helpers ─────────────────────────────────────────────────

export interface CardSectionYamlSnapshotInput {
  /** Section id in the view (or DOM id / slug fallback). */
  readonly sectionId: string;
  /** Live section title (including any view-level or standalone rename). */
  readonly title: string;
  /** Shown card keys in their current display order (built-in keys and `'custom.<id>'` keys). */
  readonly shownKeys: readonly string[];
  /** Built-in catalog titles by key, used when a card has no override. */
  readonly catalogTitles?: Readonly<Record<string, string>>;
  /** Custom modules stored in `<storeKey>.custom` (or board cards). */
  readonly customModules?: readonly ViewCardSpec[];
  /** Per-card overrides stored in `<storeKey>.overrides`. */
  readonly overrides?: Readonly<Record<string, ViewCardSpec>>;
  /** Per-card size overrides stored in `<storeKey>.sizes`. */
  readonly sizes?: Readonly<Record<string, CardSizeSpec>>;
  /** Default card width for cards without an explicit size override (`'quarter'` for 4-col, `'third'` for 3-col). */
  readonly defaultWidth?: ViewCardWidth;
  /** Optional tail chart card metadata (Manager domain sections). */
  readonly tail?: {
    readonly key?: string;
    readonly title: string;
    readonly hidden?: boolean;
    /** Number of cards preceding the tail, or null/undefined for end. */
    readonly at?: number | null;
    readonly defaultWidth?: ViewCardWidth;
  };
  /** Optional explicit data sources; inferred from the exported cards when omitted. */
  readonly sources?: readonly CustomSectionSource[];
}

function withSizeApplied(card: ViewCardSpec, size: CardSizeSpec | undefined, id: string): ViewCardSpec {
  const { rowSpan: existingRowSpan, ...rest } = card;
  const width = size?.width ?? card.width;
  const tall = size ? size.rowSpan === 2 : existingRowSpan === 2;
  return {
    ...rest,
    id,
    width,
    ...(tall ? { rowSpan: 2 as const } : {}),
  };
}

/**
 * Converts any card section's live state (Key metrics, Manager domain sections, or boards) into a valid
 * `ViewSectionSpec` (`type: 'board', reported: true`) ready for `serializeSectionYaml` / `SectionYamlDialog`.
 */
export function cardSectionToYamlSpec(
  input: CardSectionYamlSnapshotInput,
): Extract<ViewSectionSpec, { type: 'board' }> {
  const customById = new Map<string, ViewCardSpec>((input.customModules ?? []).map((card) => [card.id, card]));
  const cards: ViewCardSpec[] = [];

  for (const key of input.shownKeys) {
    if (isCustomModuleKey(key)) {
      const cardId = key.slice('custom.'.length);
      const base = input.overrides?.[key] ?? input.overrides?.[cardId] ?? customById.get(cardId);
      if (!base) continue;
      const size = input.sizes?.[key] ?? input.sizes?.[cardId];
      cards.push(withSizeApplied(base, size, cardId));
      continue;
    }

    const directCustom = customById.get(key);
    if (directCustom) {
      const base = input.overrides?.[key] ?? directCustom;
      cards.push(withSizeApplied(base, input.sizes?.[key], key));
      continue;
    }

    const base =
      input.overrides?.[key] ?? defaultCardSpecForKey(key, input.catalogTitles?.[key], input.defaultWidth);
    cards.push(withSizeApplied(base, input.sizes?.[key], key));
  }

  if (input.tail && !input.tail.hidden) {
    const tailKey = input.tail.key ?? 'tail';
    const base =
      input.overrides?.[tailKey] ??
      defaultCardSpecForKey(tailKey, input.tail.title, input.tail.defaultWidth ?? 'half');
    const tailCard = withSizeApplied(base, input.sizes?.[tailKey], tailKey);
    const at = input.tail.at;
    if (typeof at === 'number' && Number.isInteger(at) && at >= 0 && at <= cards.length) {
      cards.splice(at, 0, tailCard);
    } else {
      cards.push(tailCard);
    }
  }

  const sources =
    input.sources && input.sources.length > 0
      ? [...new Set(input.sources)]
      : inferCustomSectionSources(cards);

  return {
    id: input.sectionId.trim() || 'section',
    type: 'board',
    title: input.title.trim() || ACC_CUSTOM_SECTION_DEFAULT_TITLE,
    reported: true,
    ...(sources.length > 0 ? { sources } : {}),
    cards,
  };
}

export interface ApplyYamlToCardSectionOptions {
  /** Store key for the section (e.g. `'acc.kpis.builder.home'` or `'acc.managerHome.g2'`). */
  readonly storeKey: string;
  /** Built-in card keys recognized by this section's catalog. */
  readonly catalogKeys: readonly string[];
  /** Built-in catalog titles by key, used to detect whether a built-in card's data spec changed. */
  readonly catalogTitles?: Readonly<Record<string, string>>;
  /** Default card width for cards in this section (`'quarter'` for 4-col, `'third'` for 3-col). */
  readonly defaultWidth?: ViewCardWidth;
  /** Optional tail chart metadata when the section has a tail card. */
  readonly tail?: {
    readonly key?: string;
    readonly title?: string;
    readonly defaultWidth?: ViewCardWidth;
  };
  /**
   * Optional section rename callback (e.g. `sectionEdit.rename` inside a view canvas).
   * When omitted, updates `sectionStandaloneTitleStore(storeKey)`.
   */
  readonly onRename?: (nextTitle: string) => void;
  /** Default section title so restoring the default clears `sectionStandaloneTitleStore(storeKey)`. */
  readonly defaultTitle?: string;
  /** Optional callback to persist the updated shown keys order (e.g. `useKeyMetricList.change`). */
  readonly onShownKeysChange?: (shownKeys: string[]) => void;
  /** Optional callback to persist the tail card's position (`null` for end). */
  readonly onTailPlaceChange?: (at: number | null) => void;
}

export interface ApplyYamlToCardSectionResult {
  readonly applied: boolean;
  readonly title: string;
  readonly shownKeys: string[];
  readonly customModules: ViewCardSpec[];
  readonly overrides: Readonly<Record<string, ViewCardSpec>>;
  readonly sizes: Readonly<Record<string, CardSizeSpec>>;
  readonly tailHidden: boolean;
  readonly tailAt: number | null;
}

/**
 * Compares two `ViewCardSpec`s on their semantic data configuration (ignoring `width` and `rowSpan`),
 * so resizing an untouched built-in card via YAML writes only to `sizes` without shadowing the built-in card
 * with a spurious override.
 */
function sameSemanticCardSpec(a: ViewCardSpec, b: ViewCardSpec): boolean {
  if (a.kind !== b.kind) return false;
  if (customModuleMeasureOf(a) !== customModuleMeasureOf(b)) return false;
  const groupA = a.groupBy ?? 'none';
  const groupB = b.groupBy ?? 'none';
  if (groupA !== groupB) return false;
  if ((a.title?.trim() ?? '') !== (b.title?.trim() ?? '')) return false;
  const defaultLimit = groupA !== 'none' ? 5 : undefined;
  if ((a.limit ?? defaultLimit) !== (b.limit ?? defaultLimit)) return false;
  if ((a.sort ?? undefined) !== (b.sort ?? undefined)) return false;
  return true;
}

function uniqueCustomId(base: string, used: Set<string>): string {
  const clean = base.trim() || 'card';
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }
  for (let n = 2; ; n += 1) {
    const candidate = `${clean}-${n}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

/**
 * Applies a parsed `ViewSectionSpec` (`type: 'board'`) back onto a card section's persisted stores
 * (`customModulesStore`, `sectionCardOverridesStore`, `sectionCardSizesStore`, `sectionTailHiddenStore`, and
 * standalone title or `onRename` / `onShownKeysChange` / `onTailPlaceChange` callbacks).
 */
export function applyYamlToCardSection(
  nextSection: ViewSectionSpec,
  options: ApplyYamlToCardSectionOptions,
): ApplyYamlToCardSectionResult {
  if (nextSection.type !== 'board') {
    return {
      applied: false,
      title: '',
      shownKeys: [],
      customModules: [],
      overrides: EMPTY_OVERRIDES,
      sizes: EMPTY_SIZES,
      tailHidden: false,
      tailAt: null,
    };
  }

  const catalogSet = new Set(options.catalogKeys);
  const tailKey = options.tail ? (options.tail.key ?? 'tail') : null;
  const defaultWidth: ViewCardWidth = options.defaultWidth ?? 'third';
  const tailDefaultWidth: ViewCardWidth = options.tail?.defaultWidth ?? 'half';

  const shownKeys: string[] = [];
  const customModules: ViewCardSpec[] = [];
  const overrides: Record<string, ViewCardSpec> = {};
  const sizes: Record<string, CardSizeSpec> = {};

  const seenBuiltin = new Set<string>();
  const usedCustomIds = new Set<string>();
  let sawTail = false;
  let rawTailAt: number | null = null;

  for (const rawCard of nextSection.cards) {
    const sanitized = sanitizeCardSpec(rawCard);
    if (!sanitized) continue;

    // 1. Tail chart card (first matching occurrence)
    if (tailKey && sanitized.id === tailKey && !sawTail) {
      sawTail = true;
      rawTailAt = shownKeys.length;
      const tailDefault = defaultCardSpecForKey(tailKey, options.tail?.title, tailDefaultWidth);
      if (!sameSemanticCardSpec(sanitized, tailDefault)) {
        overrides[tailKey] = sanitized;
      }
      if (sanitized.width !== tailDefaultWidth || sanitized.rowSpan === 2) {
        sizes[tailKey] =
          sanitized.rowSpan === 2
            ? { width: sanitized.width, rowSpan: 2 }
            : { width: sanitized.width };
      }
      continue;
    }

    // 2. Built-in catalog card (first matching occurrence)
    if (catalogSet.has(sanitized.id) && !seenBuiltin.has(sanitized.id)) {
      const key = sanitized.id;
      seenBuiltin.add(key);
      shownKeys.push(key);
      const builtinDefault = defaultCardSpecForKey(key, options.catalogTitles?.[key], defaultWidth);
      if (!sameSemanticCardSpec(sanitized, builtinDefault)) {
        overrides[key] = sanitized;
      }
      if (sanitized.width !== defaultWidth || sanitized.rowSpan === 2) {
        sizes[key] =
          sanitized.rowSpan === 2
            ? { width: sanitized.width, rowSpan: 2 }
            : { width: sanitized.width };
      }
      continue;
    }

    // 3. Custom module card (new, existing, or duplicate id)
    const strippedId = isCustomModuleKey(sanitized.id)
      ? sanitized.id.slice('custom.'.length)
      : sanitized.id;
    const cardId = uniqueCustomId(strippedId, usedCustomIds);
    const customCard: ViewCardSpec = { ...sanitized, id: cardId };
    const listKey = customModuleKey(customCard);
    customModules.push(customCard);
    shownKeys.push(listKey);
    if (customCard.width !== defaultWidth || customCard.rowSpan === 2) {
      sizes[listKey] =
        customCard.rowSpan === 2
          ? { width: customCard.width, rowSpan: 2 }
          : { width: customCard.width };
    }
  }

  const tailHidden = tailKey ? !sawTail : false;
  const tailAt =
    tailKey && sawTail && rawTailAt !== null && rawTailAt < shownKeys.length ? rawTailAt : null;

  const finalOverrides = Object.keys(overrides).length > 0 ? overrides : EMPTY_OVERRIDES;
  const finalSizes = Object.keys(sizes).length > 0 ? sizes : EMPTY_SIZES;

  customModulesStore(options.storeKey).set(customModules);
  sectionCardOverridesStore(options.storeKey).set(finalOverrides);
  sectionCardSizesStore(options.storeKey).set(finalSizes);
  if (tailKey) {
    setSectionTailHidden(options.storeKey, tailHidden);
    options.onTailPlaceChange?.(tailAt);
  }

  const nextTitle = normalizeSectionTitle(nextSection.title) ?? '';
  if (options.onRename) {
    if (nextTitle) options.onRename(nextTitle);
  } else if (nextTitle) {
    const normalizedDefault = normalizeSectionTitle(options.defaultTitle);
    if (normalizedDefault && nextTitle === normalizedDefault) {
      setSectionStandaloneTitle(options.storeKey, null);
    } else {
      setSectionStandaloneTitle(options.storeKey, nextTitle);
    }
  }

  options.onShownKeysChange?.(shownKeys);

  return {
    applied: true,
    title: nextTitle,
    shownKeys,
    customModules,
    overrides: finalOverrides,
    sizes: finalSizes,
    tailHidden,
    tailAt,
  };
}
