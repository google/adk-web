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
 * Domain model for custom sections (`CustomSectionDialog`, `AddSectionSlot`, `AnalyticsBoardSection`):
 * - Defines the real data sources a custom section can read (`fleet_metrics`, `agents`, `signals`, and dynamic
 *   `extension_metrics` when installed extensions report metrics).
 * - Supplies curated preset modules per source (every pair allowed by the custom-module fit table, `customModuleFits`,
 *   so no custom section ever displays invented figures).
 * - Formats source summaries, readiness notices, default card widths, and stored `ViewSectionSpec` objects (`type:
 *   'board'`, `reported: true`).
 */
import type { SourceStatusDoc } from '../../hub/index.ts';
import {
  ACC_CUSTOM_SECTION_DEFAULT_TITLE,
  ACC_CUSTOM_SECTION_PRESET_SPEND_SERIES,
  ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS,
  ACC_CUSTOM_SECTION_SOURCES_ALL,
  ACC_VIEW_SOURCE_AGENTS_LABEL,
  ACC_VIEW_SOURCE_FLEET_LABEL,
  ACC_VIEW_SOURCE_SIGNALS_LABEL,
  accCustomSectionSourcesCount,
  accCustomSectionSourcesSetupNote,
} from '../../copy.ts';
import {
  EXTENSION_MEASURE_PREFIX,
  customModuleDefaultTitle,
  customModuleMeasure,
  customModuleMeasureOf,
  customModuleReadFields,
  type CustomModuleMeasure,
} from './customModules.ts';
import type { CustomSectionSource, ViewCardKind, ViewCardSpec, ViewCardWidth, ViewSectionSpec } from './viewTypes.ts';

export interface CustomSectionSourceMeta {
  readonly id: CustomSectionSource;
  readonly label: string;
  /** Backing source-status IDs from `/api/v1/sources` checked for setup notices. */
  readonly backingSourceIds: readonly string[];
}

export const CUSTOM_SECTION_SOURCE_CATALOG: readonly CustomSectionSourceMeta[] = [
  { id: 'fleet_metrics', label: ACC_VIEW_SOURCE_FLEET_LABEL, backingSourceIds: ['cloud_monitoring', 'cloud_trace'] },
  { id: 'agents', label: ACC_VIEW_SOURCE_AGENTS_LABEL, backingSourceIds: [] },
  { id: 'signals', label: ACC_VIEW_SOURCE_SIGNALS_LABEL, backingSourceIds: ['cloud_monitoring', 'scc', 'agent_anomaly_detection'] },
  { id: 'extension_metrics', label: ACC_CUSTOM_SECTION_SOURCE_EXTENSIONS, backingSourceIds: [] },
];

const SOURCE_META_BY_ID = new Map<CustomSectionSource, CustomSectionSourceMeta>(
  CUSTOM_SECTION_SOURCE_CATALOG.map((meta) => [meta.id, meta]),
);

/**
 * Available data sources for a custom section: the three core hub sources, plus `extension_metrics` whenever installed
 * extensions report metrics in `metrics/v1` (or when already enabled on an edited section).
 */
export function availableCustomSources(
  extras: readonly CustomModuleMeasure[] = [],
  include?: readonly CustomSectionSource[],
): readonly CustomSectionSourceMeta[] {
  const hasExt = extras.length > 0 || Boolean(include?.includes('extension_metrics'));
  return CUSTOM_SECTION_SOURCE_CATALOG.filter((meta) => meta.id !== 'extension_metrics' || hasExt);
}

/** Resolves which custom-section data source feeds a given card. */
export function cardSourceOf(
  card: Pick<ViewCardSpec, 'source' | 'measure' | 'metric'>,
  extras: readonly CustomModuleMeasure[] = [],
): CustomSectionSource {
  const measureId = customModuleMeasureOf(card);
  const meta = customModuleMeasure(measureId, extras);
  if (meta) return meta.source;
  if (card.source === 'signals' || card.source === 'core.signals') return 'signals';
  if (card.source === 'agents' || card.source === 'core.inventory') return 'agents';
  if (card.source === 'extension_metrics' || card.source?.startsWith('ext.')) return 'extension_metrics';
  return 'fleet_metrics';
}

/** Smart default card width for a module's visualization kind and breakdown. */
export function defaultCardWidthFor(kind: ViewCardKind, groupBy: string = 'none'): ViewCardWidth {
  if (kind === 'table') return 'full';
  if (kind === 'kpi' && groupBy === 'none') return 'third';
  return 'half';
}

/** Builds a preset card guaranteed to match `customModuleReadFields`. */
function presetCard(
  id: string,
  measure: string,
  kind: ViewCardKind,
  groupBy: ViewCardSpec['groupBy'] = 'none',
  title?: string,
  width: ViewCardWidth = defaultCardWidthFor(kind, groupBy),
): ViewCardSpec {
  const grouped = groupBy !== undefined && groupBy !== 'none';
  return {
    id,
    kind,
    title: title ?? customModuleDefaultTitle(measure, groupBy ?? 'none'),
    width,
    ...(grouped ? { groupBy, limit: 5 } : {}),
    ...customModuleReadFields(measure),
  };
}

/** Starter module IDs checked when opening "Custom section" fresh. */
export const DEFAULT_CUSTOM_SECTION_CARD_IDS: readonly string[] = [
  'preset-spend',
  'preset-error-rate',
  'preset-spend-by-model',
];

const CORE_PRESETS: Readonly<Record<Exclude<CustomSectionSource, 'extension_metrics'>, readonly ViewCardSpec[]>> = {
  fleet_metrics: [
    presetCard('preset-spend', 'spend', 'kpi', 'none'),
    presetCard('preset-error-rate', 'error_rate', 'kpi', 'none'),
    presetCard('preset-spend-by-model', 'spend', 'bar_breakdown', 'model'),
    presetCard('preset-tokens', 'tokens', 'kpi', 'none'),
    presetCard('preset-requests', 'requests', 'kpi', 'none'),
    presetCard('preset-latency-p95', 'latency_p95', 'kpi', 'none'),
    presetCard('preset-spend-series', 'spend', 'time_series', 'none', ACC_CUSTOM_SECTION_PRESET_SPEND_SERIES),
    presetCard('preset-error-by-agent', 'error_rate', 'bar_breakdown', 'agent'),
  ],
  agents: [
    presetCard('preset-active-agents', 'active_agents', 'kpi', 'none'),
    presetCard('preset-active-agents-env', 'active_agents', 'bar_breakdown', 'env'),
  ],
  signals: [
    presetCard('preset-open-signals', 'open_signals', 'kpi', 'none'),
    presetCard('preset-signals-category', 'open_signals', 'donut_share', 'category'),
  ],
};

/**
 * Curated preset modules available for the selected data sources, in deterministic source order. Extension presets are
 * generated dynamically from `extensionMeasuresOf(hubMetricsDoc)` without hardcoding extension names.
 */
export function presetModulesForSources(
  sources: readonly CustomSectionSource[],
  extras: readonly CustomModuleMeasure[] = [],
): readonly ViewCardSpec[] {
  const enabled = new Set(sources);
  const out: ViewCardSpec[] = [];
  for (const meta of CUSTOM_SECTION_SOURCE_CATALOG) {
    if (!enabled.has(meta.id)) continue;
    if (meta.id === 'extension_metrics') {
      for (const extra of extras) {
        const rawId = extra.id.startsWith(EXTENSION_MEASURE_PREFIX)
          ? extra.id.slice(EXTENSION_MEASURE_PREFIX.length)
          : extra.id;
        out.push({
          id: `preset-ext-${rawId.replace(/[^a-z0-9_-]/gi, '-')}`,
          kind: 'kpi',
          title: extra.label,
          width: 'third',
          source: 'extension_metrics',
          measure: rawId,
          metric: 'spend',
        });
      }
      continue;
    }
    out.push(...CORE_PRESETS[meta.id]);
  }
  return out;
}

/** Infers initial data sources for a board section that has no explicit `sources` field (e.g. from YAML). */
export function inferCustomSectionSources(
  cards: readonly ViewCardSpec[],
  extras: readonly CustomModuleMeasure[] = [],
): readonly CustomSectionSource[] {
  if (cards.length === 0) return availableCustomSources(extras).map((s) => s.id);
  const used = new Set(cards.map((c) => cardSourceOf(c, extras)));
  return CUSTOM_SECTION_SOURCE_CATALOG.map((s) => s.id).filter((id) => used.has(id));
}

/** Human summary text displayed inside the Data sources MultiSelectField button. */
export function formatSourcesSummary(
  selected: readonly CustomSectionSource[],
  available: readonly CustomSectionSourceMeta[],
): string | null {
  if (selected.length === 0) return null;
  if (available.length > 0 && selected.length >= available.length) return ACC_CUSTOM_SECTION_SOURCES_ALL;
  const labels = available.filter((m) => selected.includes(m.id)).map((m) => m.label);
  if (labels.length === 0) return null;
  if (labels.length <= 2) return labels.join(', ');
  return accCustomSectionSourcesCount(labels.length);
}

/** Quiet setup notice when any backing data source for the selected sources needs setup or lacks access. */
export function sourcesSetupNotice(
  selected: readonly CustomSectionSource[],
  sourceStatusDoc: SourceStatusDoc | null | undefined,
): string | null {
  if (!sourceStatusDoc || selected.length === 0) return null;
  const backing = new Set<string>();
  for (const id of selected) {
    for (const b of SOURCE_META_BY_ID.get(id)?.backingSourceIds ?? []) backing.add(b);
  }
  if (backing.size === 0) return null;
  const unready = sourceStatusDoc.sources
    .filter((s) => backing.has(s.id) && (s.status === 'needs_setup' || s.status === 'no_access'))
    .map((s) => s.label);
  if (unready.length === 0) return null;
  return accCustomSectionSourcesSetupNote([...new Set(unready)]);
}

const slugifySectionId = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '') || 'custom-section';

/** Builds the stored `board` section spec (`reported: true`) from the dialog draft. */
export function buildCustomSectionSpec(input: {
  readonly id?: string;
  readonly title: string;
  readonly sources: readonly CustomSectionSource[];
  readonly cards: readonly ViewCardSpec[];
}): Extract<ViewSectionSpec, { type: 'board' }> {
  const title = input.title.trim() || ACC_CUSTOM_SECTION_DEFAULT_TITLE;
  return {
    id: input.id?.trim() || slugifySectionId(title),
    type: 'board',
    title,
    reported: true,
    sources: [...input.sources],
    cards: input.cards.map((c) => ({ ...c })),
  };
}
