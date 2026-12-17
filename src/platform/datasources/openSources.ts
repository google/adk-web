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

import {
  ACC_METRIC_SECONDS,
  ACC_VIEW_BUILDER_NO_DATA_BASIS,
  ACC_VIEW_GROUP_BY_AGENT,
  ACC_VIEW_GROUP_BY_CATEGORY,
  ACC_VIEW_GROUP_BY_ENV,
  ACC_VIEW_GROUP_BY_ERROR_TYPE,
  ACC_VIEW_GROUP_BY_EXTENSION,
  ACC_VIEW_GROUP_BY_MODEL,
  ACC_VIEW_GROUP_BY_NONE,
  ACC_VIEW_GROUP_BY_STAGE,
  ACC_VIEW_GROUP_BY_TOOL,
  ACC_VIEW_WIDGET_LOADING,
} from '../../copy.ts';
import type {
  FleetMetricUnit,
  SourceCategory,
  SourceMeasureDef,
  SourceMetricKind,
  SourceMetricUnit,
  SourceQueryDoc,
  SourceQueryParams,
  SourceStatusEntry,
} from '../../hub/index.ts';
import type {
  A2uiQueryArgs,
  DataSourceBreakdownItem,
  DataSourceId,
  DataSourceMeasure,
  DataSourceReading,
  ExtractedSurfaceQuery,
} from '../a2ui/types.ts';
import { compactNumber } from '../core/format.ts';
import { formatReadoutBasis, formatReadoutValue, hasExplicitBasis } from '../metrics/readout/index.ts';
import { fill } from '../shared/evalFormat.ts';
import type { ViewCardKind, ViewScope } from '../views/viewTypes.ts';

export const DEFAULT_BREAKDOWN_LIMIT = 5;

const EMPTY_VALUE = '\u2013';

const LOWER_IS_BETTER_MEASURES: ReadonlySet<string> = new Set([
  'error_rate',
  'turn_error_rate',
  'failed_requests',
  'latency_p95',
  'turn_latency_p95',
  'spend',
  'spend_mtd',
  'run_spend',
  'spend_to_date',
  'active_issues',
  'firing_alerts',
  'security_incidents',
  'critical_signals',
  'open_signals',
]);

const HIGHER_IS_BETTER_MEASURES: ReadonlySet<string> = new Set([
  'pass_rate',
  'eval_coverage',
  'active_deployments',
  'deployed_agents',
  'agent_count',
  'active_agents',
  'fleet_coverage',
]);

const SERIES_LESS_CORE_SOURCES: ReadonlySet<string> = new Set([
  'core.signals',
  'core.agents',
  'core.evals',
]);

export interface HubQueryTarget {
  readonly source: DataSourceId;
  readonly measure: string;
}

/** Canonicalizes legacy core source aliases onto open data source IDs. */
export function normalizeCoreSourceId(source: DataSourceId): DataSourceId {
  if (source === 'core.telemetry') return 'fleet_metrics';
  if (source === 'signals') return 'core.signals';
  if (source === 'agents' || source === 'core.inventory') return 'core.agents';
  if (source === 'evals') return 'core.evals';
  return source;
}

/** Maps a widget `(source, measure)` pair (including saved-view aliases) to its hub `/api/v1/sources/{source}/query` target. */
export function resolveHubQueryTarget(source: DataSourceId, measure: string): HubQueryTarget {
  const normSource = normalizeCoreSourceId(source);
  if (normSource === 'fleet_metrics') {
    if (measure === 'pass_rate' || measure === 'eval_coverage') {
      return { source: 'core.evals', measure };
    }
    if (measure === 'active_agents') {
      return { source: 'fleet_metrics', measure: 'active_deployments' };
    }
  }
  if (normSource === 'core.signals' && measure === 'open_signals') {
    return { source: 'core.signals', measure: 'active_issues' };
  }
  if (normSource === 'core.agents') {
    if (measure === 'active_agents') {
      return { source: 'core.agents', measure: 'deployed_agents' };
    }
    if (measure === 'fleet_coverage') {
      return { source: 'core.agents', measure: 'eval_coverage' };
    }
  }
  return { source: normSource, measure };
}

/** True when breakdown bucket values can be summed into part-of-whole shares (e.g. for Donut charts or Table Share columns). */
export function isAdditiveMeasure(kind: SourceMetricKind, unit: SourceMetricUnit): boolean {
  if (kind === 'ratio' || kind === 'percentile') return false;
  if (kind === 'count' || kind === 'flow') return true;
  // Stocks are additive when each item belongs to a single bucket (counts, spend, tokens, bytes),
  // but not for `agents` where one agent can serve in multiple environments.
  return unit !== 'agents' && unit !== 'ms' && unit !== 'seconds';
}

function measureUpIsGood(measureId: string): boolean | null | undefined {
  if (LOWER_IS_BETTER_MEASURES.has(measureId)) return false;
  if (HIGHER_IS_BETTER_MEASURES.has(measureId)) return true;
  return undefined;
}

const KNOWN_DIMENSION_LABELS: Readonly<Record<string, string>> = {
  none: ACC_VIEW_GROUP_BY_NONE,
  agent: ACC_VIEW_GROUP_BY_AGENT,
  model: ACC_VIEW_GROUP_BY_MODEL,
  tool: ACC_VIEW_GROUP_BY_TOOL,
  error_type: ACC_VIEW_GROUP_BY_ERROR_TYPE,
  env: ACC_VIEW_GROUP_BY_ENV,
  category: ACC_VIEW_GROUP_BY_CATEGORY,
  stage: ACC_VIEW_GROUP_BY_STAGE,
  extension: ACC_VIEW_GROUP_BY_EXTENSION,
};

/** Formats a built-in or open source dimension key into a human-readable label. */
export function formatDimensionLabel(dim: string): string {
  const known = KNOWN_DIMENSION_LABELS[dim];
  if (known) return known;
  const normalized = dim.replace(/[._-]+/g, ' ').trim();
  if (!normalized) return dim;
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function formatBytes(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
  let scaled = abs;
  let idx = 0;
  while (scaled >= 1024 && idx < units.length - 1) {
    scaled /= 1024;
    idx += 1;
  }
  const formatted = idx === 0 || scaled >= 100 ? String(Math.round(scaled)) : scaled.toFixed(1).replace(/\.0$/, '');
  return `${sign}${formatted} ${units[idx]}`;
}

/** Formats a `source-query/v1` scalar or bucket value with optional custom `unit_label`. */
export function formatSourceMeasureValue(
  value: number | null | undefined,
  unit: SourceMetricUnit,
  unitLabel?: string,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY_VALUE;
  const trimmedLabel = unitLabel?.trim();
  if (unit === 'usd' || unit === 'ratio' || unit === 'ms') {
    return formatReadoutValue(value, unit as FleetMetricUnit);
  }
  if (unit === 'seconds') {
    return fill(ACC_METRIC_SECONDS, { n: compactNumber(Math.round(value * 10) / 10) });
  }
  if (unit === 'bytes') {
    return formatBytes(value);
  }
  if (unit === 'count' || unit === 'tokens' || unit === 'agents') {
    const base = compactNumber(Math.round(value));
    return trimmedLabel ? `${base} ${trimmedLabel}` : base;
  }
  const customFormatted = Number.isInteger(value)
    ? compactNumber(value)
    : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return trimmedLabel ? `${customFormatted} ${trimmedLabel}` : customFormatted;
}

/** True for extension or external status entries surfaced as first-class data sources. */
export function isOpenStatusSourceEntry(entry: SourceStatusEntry): boolean {
  return (
    entry.kind === 'extension' ||
    entry.kind === 'external' ||
    entry.id.startsWith('ext.') ||
    entry.dynamic_catalog === true
  );
}

export function mapSourceCategoryToMeasureCategory(
  kind: SourceStatusEntry['kind'],
  category: SourceCategory,
): DataSourceMeasure['category'] {
  if (kind === 'extension') return 'extension';
  if (category === 'cost' || category === 'quality' || category === 'reliability') {
    return category;
  }
  return 'reliability';
}

export function toDataSourceMeasureFromDef(
  def: SourceMeasureDef,
  sourceId: DataSourceId,
  category: DataSourceMeasure['category'],
): DataSourceMeasure {
  const unitDisplay = def.unit === 'ratio' ? '%' : def.unit_label?.trim() || def.unit;
  const rawDims = def.dimensions ?? [];
  const supportedGroupBy = ['none', ...new Set(rawDims.filter((d) => d && d !== 'none'))];
  const hasDimensions = supportedGroupBy.length > 1;
  const supportedKinds: ViewCardKind[] = ['kpi'];
  if (def.kind !== 'stock' && !SERIES_LESS_CORE_SOURCES.has(sourceId)) {
    supportedKinds.push('time_series');
  }
  if (hasDimensions) {
    supportedKinds.push('bar_breakdown');
    if (isAdditiveMeasure(def.kind, def.unit)) {
      supportedKinds.push('donut_share');
    }
    supportedKinds.push('table');
  }

  return {
    id: def.id,
    label: def.label,
    description: def.caveats?.[0] ?? `${def.kind} (${unitDisplay})`,
    category,
    supportedKinds,
    defaultKind: 'kpi',
    supportedGroupBy,
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId,
    unit: unitDisplay,
  };
}

export function finalizeBreakdown(
  items: readonly DataSourceBreakdownItem[],
  args: Pick<A2uiQueryArgs, 'limit' | 'sort'>,
  applyDefaultLimit: boolean,
  isAdditive = true,
): { readonly breakdown: readonly DataSourceBreakdownItem[]; readonly totalItems: number } {
  const dir = args.sort === 'asc' ? 1 : -1;
  const sorted = [...items].sort((a, b) => (a.value - b.value) * dir || a.label.localeCompare(b.label));
  const totalItems = sorted.length;
  const totalSum = isAdditive ? sorted.reduce((acc, item) => acc + Math.max(0, item.value), 0) : 0;
  const explicitLimit =
    typeof args.limit === 'number' && Number.isFinite(args.limit) && args.limit >= 1
      ? Math.floor(args.limit)
      : undefined;
  const limit = explicitLimit ?? (applyDefaultLimit ? DEFAULT_BREAKDOWN_LIMIT : undefined);
  const sliced = limit !== undefined && sorted.length > limit ? sorted.slice(0, limit) : sorted;
  return {
    breakdown: sliced.map((item) => {
      if (!isAdditive) {
        const { share: _omit, ...rest } = item;
        return rest;
      }
      const share =
        typeof item.share === 'number' && Number.isFinite(item.share)
          ? item.share
          : totalSum > 0
            ? item.value / totalSum
            : undefined;
      return {
        ...item,
        ...(share !== undefined ? { share } : {}),
      };
    }),
    totalItems,
  };
}

function formatSeriesLabel(isoStart: string): string {
  if (/^\d{4}-\d{2}-\d{2}T00:00:00Z$/.test(isoStart)) return isoStart.slice(5, 10);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(isoStart)) return isoStart.slice(5, 16).replace('T', ' ');
  return isoStart;
}

export function buildLoadingReading(args: Pick<A2uiQueryArgs, 'source' | 'measure'>): DataSourceReading {
  return {
    measureId: args.measure,
    source: args.source,
    provenance: 'live',
    value: 0,
    displayValue: EMPTY_VALUE,
    hasValue: false,
    loading: true,
    basisLabel: ACC_VIEW_WIDGET_LOADING,
  };
}

export function buildUnmeasuredReading(
  args: Pick<A2uiQueryArgs, 'source' | 'measure'>,
  reason?: string,
): DataSourceReading {
  const trimmed = reason?.trim();
  return {
    measureId: args.measure,
    source: args.source,
    provenance: 'live',
    value: 0,
    displayValue: EMPTY_VALUE,
    hasValue: false,
    ...(trimmed ? { unreadReason: trimmed } : {}),
    basisLabel: trimmed || ACC_VIEW_BUILDER_NO_DATA_BASIS,
  };
}

/** Projects one measure out of a batched `source-query/v1` response into a widget `DataSourceReading`. */
export function projectSourceQueryReading(
  doc: SourceQueryDoc,
  args: A2uiQueryArgs,
): DataSourceReading | null {
  const target = resolveHubQueryTarget(args.source, args.measure);
  const measure =
    doc.measures.find((m) => m.id === target.measure) ??
    doc.measures.find((m) => m.id === args.measure);
  if (!measure) return null;

  const hasValue = measure.value !== null && Number.isFinite(measure.value);
  const value = hasValue ? (measure.value as number) : 0;
  const displayValue = formatSourceMeasureValue(measure.value, measure.unit, measure.unit_label);
  const additive = isAdditiveMeasure(measure.kind, measure.unit);
  const upIsGood = measureUpIsGood(measure.id);
  const resolvedUnit =
    measure.unit === 'ratio'
      ? '%'
      : measure.unit_label?.trim() || (measure.unit !== 'custom' && measure.unit !== 'count' ? measure.unit : undefined);

  let deltaDirection: DataSourceReading['deltaDirection'];
  let deltaShort: string | undefined;
  let deltaText: string | undefined;
  if (typeof measure.delta === 'number' && Number.isFinite(measure.delta)) {
    if (measure.delta > 0) {
      deltaDirection = 'up';
      deltaShort = `+${formatSourceMeasureValue(measure.delta, measure.unit, measure.unit_label)}`;
    } else if (measure.delta < 0) {
      deltaDirection = 'down';
      deltaShort = `-${formatSourceMeasureValue(Math.abs(measure.delta), measure.unit, measure.unit_label)}`;
    } else {
      deltaDirection = 'flat';
      deltaShort = '0';
    }
    if (typeof measure.previous_value === 'number' && Number.isFinite(measure.previous_value)) {
      deltaText = `${deltaShort} vs ${formatSourceMeasureValue(measure.previous_value, measure.unit, measure.unit_label)}`;
    }
  }

  const series =
    measure.series
      ?.filter((pt) => typeof pt.value === 'number' && Number.isFinite(pt.value))
      .map((pt) => ({
        label: formatSeriesLabel(pt.start),
        value: pt.value as number,
        displayValue: formatSourceMeasureValue(pt.value, measure.unit, measure.unit_label),
      })) ?? undefined;

  let breakdown: readonly DataSourceBreakdownItem[] | undefined;
  let totalItems: number | undefined;
  const groupBy = args.groupBy && args.groupBy !== 'none' ? args.groupBy : undefined;
  if (groupBy && Array.isArray(measure.buckets)) {
    const raw: DataSourceBreakdownItem[] = measure.buckets
      .filter((b) => typeof b.value === 'number' && Number.isFinite(b.value))
      .map((b) => ({
        label: b.label || b.key,
        value: b.value as number,
        displayValue: formatSourceMeasureValue(b.value, measure.unit, measure.unit_label),
        ...(typeof b.share === 'number' && Number.isFinite(b.share) ? { share: b.share } : {}),
        ...(b.agent ? { agent: b.agent } : {}),
        ...(b.env ? { env: b.env } : {}),
      }));
    const finalized = finalizeBreakdown(raw, args, true, additive);
    breakdown = finalized.breakdown;
    totalItems = finalized.totalItems;
  }

  const basisParts: string[] = [];
  if (hasExplicitBasis(measure.basis)) {
    basisParts.push(formatReadoutBasis(measure.basis).text);
  } else {
    const rawBasisLabel = (measure.basis as { label?: string } | undefined)?.label?.trim();
    basisParts.push(rawBasisLabel || doc.source);
  }
  const firstCaveat = measure.basis?.caveats?.[0]?.trim();
  if (firstCaveat) basisParts.push(firstCaveat);
  const docUnreadReason = doc.unread?.[0]?.reason?.trim();
  if (docUnreadReason && !basisParts.includes(docUnreadReason)) {
    basisParts.push(docUnreadReason);
  }
  const unreadReason = docUnreadReason || (!hasValue ? firstCaveat : undefined);
  if (groupBy) {
    basisParts.push(`grouped by ${formatDimensionLabel(groupBy)}`);
  }

  return {
    measureId: args.measure,
    source: args.source,
    provenance: 'live',
    value,
    displayValue,
    hasValue,
    isAdditive: additive,
    ...(unreadReason ? { unreadReason } : {}),
    ...(resolvedUnit ? { unit: resolvedUnit } : {}),
    ...(upIsGood !== undefined ? { upIsGood } : {}),
    ...(deltaDirection ? { deltaDirection } : {}),
    ...(deltaShort ? { deltaShort } : {}),
    ...(deltaText ? { deltaText } : {}),
    ...(series && series.length > 0 ? { series } : {}),
    ...(breakdown ? { breakdown, totalItems } : {}),
    basisLabel: basisParts.join(', ') || ACC_VIEW_BUILDER_NO_DATA_BASIS,
  };
}

export function sourceQueryBatchKey(source: DataSourceId, groupBy?: string): string {
  const dim = groupBy && groupBy !== 'none' ? groupBy : '';
  return `${source}\0${dim}`;
}

export interface OpenSourceQueryBatch {
  readonly batchKey: string;
  readonly source: DataSourceId;
  readonly groupBy?: string;
  readonly measures: readonly string[];
  readonly params: SourceQueryParams;
}

/**
 * Groups widget queries into one `GET /api/v1/sources/{source}/query` call per canonical `(source, groupBy, scope)`.
 */
export function buildOpenSourceQueryBatches(
  queries: readonly ExtractedSurfaceQuery[],
  scope: ViewScope,
  includeSource: (source: DataSourceId) => boolean,
): readonly OpenSourceQueryBatch[] {
  const groups = new Map<string, { source: DataSourceId; groupBy?: string; measures: Set<string> }>();
  for (const q of queries) {
    const { source: rawSource, measure: rawMeasure, groupBy } = q.binding.args;
    if (!includeSource(rawSource)) continue;
    const target = resolveHubQueryTarget(rawSource, rawMeasure);
    if (!includeSource(target.source)) continue;
    const effectiveGroupBy = groupBy && groupBy !== 'none' ? groupBy : undefined;
    const key = sourceQueryBatchKey(target.source, effectiveGroupBy);
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = { source: target.source, ...(effectiveGroupBy ? { groupBy: effectiveGroupBy } : {}), measures: new Set() };
      groups.set(key, bucket);
    }
    if (target.measure) bucket.measures.add(target.measure);
  }

  const sortedAgents = [...scope.agents].sort();
  return [...groups.entries()].map(([batchKey, group]) => {
    const measures = [...group.measures].sort();
    const params: SourceQueryParams = {
      ...(measures.length > 0 ? { measure: measures } : {}),
      ...(group.groupBy ? { group_by: group.groupBy } : {}),
      range: scope.range,
      ...(sortedAgents.length > 0 ? { agent: sortedAgents } : {}),
      ...(scope.env !== 'all' ? { env: scope.env } : {}),
    };
    return {
      batchKey,
      source: group.source,
      ...(group.groupBy ? { groupBy: group.groupBy } : {}),
      measures,
      params,
    };
  });
}
