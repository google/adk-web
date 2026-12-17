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
  ACC_VIEW_GROUP_BY_AGENT,
  ACC_VIEW_GROUP_BY_CATEGORY,
  ACC_VIEW_GROUP_BY_ENV,
  ACC_VIEW_GROUP_BY_MODEL,
  ACC_VIEW_GROUP_BY_NONE,
  ACC_VIEW_GROUP_BY_STAGE,
  ACC_VIEW_METRIC_EVAL_COVERAGE,
  ACC_VIEW_METRIC_EVAL_COVERAGE_DESC,
  ACC_VIEW_METRIC_PASS_RATE,
  ACC_VIEW_METRIC_PASS_RATE_DESC,
  ACC_VIEW_SOURCE_AGENTS_DESC,
  ACC_VIEW_SOURCE_AGENTS_LABEL,
  ACC_VIEW_SOURCE_EVALS_DESC,
  ACC_VIEW_SOURCE_EVALS_LABEL,
  ACC_VIEW_SOURCE_EXTENSION_DESC,
  ACC_VIEW_SOURCE_EXTERNAL_DESC,
  ACC_VIEW_SOURCE_FLEET_DESC,
  ACC_VIEW_SOURCE_FLEET_LABEL,
  ACC_VIEW_SOURCE_SIGNALS_DESC,
  ACC_VIEW_SOURCE_SIGNALS_LABEL,
} from '../../copy.ts';
import type {
  SourceCatalogDoc,
  SourceQueryDoc,
  SourceStatusDoc,
} from '../../hub/index.ts';
import type {
  A2uiQueryArgs,
  DataSourceDescriptor,
  DataSourceDimension,
  DataSourceId,
  DataSourceMeasure,
  DataSourceReadiness,
  DataSourceReading,
} from '../a2ui/types.ts';
import { VIEW_METRIC_CATALOG, type ViewMetricMeta } from '../views/builtinViews.ts';
import type { ViewMetricId, ViewScope } from '../views/viewTypes.ts';
import {
  buildUnmeasuredReading,
  formatDimensionLabel,
  isOpenStatusSourceEntry,
  mapSourceCategoryToMeasureCategory,
  normalizeCoreSourceId,
  projectSourceQueryReading,
  resolveHubQueryTarget,
  sourceQueryBatchKey,
  toDataSourceMeasureFromDef,
} from './openSources.ts';

const FLEET_DIMENSIONS: readonly DataSourceDimension[] = [
  { id: 'none', label: ACC_VIEW_GROUP_BY_NONE },
  { id: 'agent', label: ACC_VIEW_GROUP_BY_AGENT },
  { id: 'model', label: ACC_VIEW_GROUP_BY_MODEL },
  { id: 'env', label: ACC_VIEW_GROUP_BY_ENV },
];

const EVALS_DIMENSIONS: readonly DataSourceDimension[] = [
  { id: 'none', label: ACC_VIEW_GROUP_BY_NONE },
  { id: 'agent', label: ACC_VIEW_GROUP_BY_AGENT },
  { id: 'env', label: ACC_VIEW_GROUP_BY_ENV },
  { id: 'stage', label: ACC_VIEW_GROUP_BY_STAGE },
];

const SIGNALS_DIMENSIONS: readonly DataSourceDimension[] = [
  { id: 'none', label: ACC_VIEW_GROUP_BY_NONE },
  { id: 'agent', label: ACC_VIEW_GROUP_BY_AGENT },
  { id: 'category', label: ACC_VIEW_GROUP_BY_CATEGORY },
  { id: 'env', label: ACC_VIEW_GROUP_BY_ENV },
];

const AGENTS_DIMENSIONS: readonly DataSourceDimension[] = [
  { id: 'none', label: ACC_VIEW_GROUP_BY_NONE },
  { id: 'agent', label: ACC_VIEW_GROUP_BY_AGENT },
  { id: 'env', label: ACC_VIEW_GROUP_BY_ENV },
  { id: 'stage', label: ACC_VIEW_GROUP_BY_STAGE },
];

const EVAL_METRIC_IDS: ReadonlySet<ViewMetricId> = new Set(['pass_rate', 'eval_coverage']);

export interface DataSourceProviderContext {
  readonly sourceStatusDoc?: SourceStatusDoc | null;
  readonly sourceCatalogs?: Readonly<Record<string, SourceCatalogDoc>>;
  readonly catalogLoadingSources?: ReadonlySet<string>;
}

export interface DataSourceQueryContext {
  readonly scope: ViewScope;
  readonly sourceQueryDocs?: Readonly<Record<string, SourceQueryDoc>>;
  readonly sourceQuerySettled?: Readonly<Record<string, boolean>>;
  readonly sourceQueryErrors?: Readonly<Record<string, unknown>>;
}

export interface DataSourceResolveResult {
  readonly reading: DataSourceReading | null;
  readonly shouldPersist: boolean;
}

export interface DataSourceProvider {
  readonly id: string;
  matches(sourceId: DataSourceId): boolean;
  describe(ctx: DataSourceProviderContext): readonly DataSourceDescriptor[];
  resolve(args: A2uiQueryArgs, ctx: DataSourceQueryContext): DataSourceResolveResult;
}

export function normalizeDataSourceId(id: DataSourceId): DataSourceId {
  return normalizeCoreSourceId(id);
}

export function hasCustomDataSourceProvider(sourceId: DataSourceId): boolean {
  return customProviders.some((p) => p.matches(sourceId));
}

/** True for any data source served through `GET /api/v1/sources/{source}/query`. */
export function isQueryBackedDataSource(sourceId: DataSourceId): boolean {
  return sourceId !== 'extension_panels' && !hasCustomDataSourceProvider(sourceId);
}

export function isExtensionDataSource(id: DataSourceId): boolean {
  return id === 'extension_metrics' || id.startsWith('ext.');
}

export function extensionIdFromDataSource(id: DataSourceId): string | null {
  return id.startsWith('ext.') ? id.slice(4) : null;
}

function resolveSourceReadiness(
  sourceStatusDoc: SourceStatusDoc | null | undefined,
  backingIds: readonly string[],
): { readonly readiness?: DataSourceReadiness; readonly setupSourceLabel?: string } {
  if (!sourceStatusDoc || backingIds.length === 0) return {};
  const matching = sourceStatusDoc.sources.filter((s) => backingIds.includes(s.id));
  if (matching.length === 0) return {};
  const unready = matching.find((s) => s.status === 'needs_setup' || s.status === 'no_access');
  if (unready) {
    return {
      readiness: unready.status,
      setupSourceLabel: unready.label,
    };
  }
  const blocked = matching.find((s) => s.status === 'unavailable' || s.status === 'off');
  if (blocked) {
    return {
      readiness: blocked.status,
      setupSourceLabel: blocked.label,
    };
  }
  return { readiness: 'ready' };
}

function unitForFleetMetric(id: ViewMetricId): string | undefined {
  if (id === 'spend') return 'usd';
  if (id === 'error_rate' || id === 'pass_rate' || id === 'eval_coverage') {
    return '%';
  }
  if (id === 'latency_p95') return 'ms';
  return undefined;
}

function toFleetMeasure(meta: ViewMetricMeta): DataSourceMeasure {
  const unit = unitForFleetMetric(meta.id);
  const canonicalId = meta.id === 'active_agents' ? 'active_deployments' : meta.id;
  return {
    id: canonicalId,
    label: meta.label,
    description: meta.description,
    category: meta.category,
    supportedKinds: meta.supportedKinds,
    defaultKind: meta.defaultKind,
    supportedGroupBy: meta.supportedGroupBy,
    defaultGroupBy: meta.defaultGroupBy,
    defaultWidth: meta.defaultWidth,
    provenance: meta.provenance,
    sourceId: 'fleet_metrics',
    ...(unit ? { unit } : {}),
    ...(meta.pickerHidden ? { hiddenInPicker: true } : {}),
  };
}

const FLEET_MEASURES: readonly DataSourceMeasure[] = VIEW_METRIC_CATALOG.filter(
  (meta) => !EVAL_METRIC_IDS.has(meta.id),
).map(toFleetMeasure);

const EVALS_MEASURES: readonly DataSourceMeasure[] = [
  {
    id: 'pass_rate',
    label: ACC_VIEW_METRIC_PASS_RATE,
    description: ACC_VIEW_METRIC_PASS_RATE_DESC,
    category: 'quality',
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.evals',
    unit: '%',
  },
  {
    id: 'eval_coverage',
    label: ACC_VIEW_METRIC_EVAL_COVERAGE,
    description: ACC_VIEW_METRIC_EVAL_COVERAGE_DESC,
    category: 'quality',
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env', 'stage'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.evals',
    unit: '%',
  },
];

const SIGNALS_MEASURES: readonly DataSourceMeasure[] = [
  {
    id: 'active_issues',
    label: 'Active issues',
    description: 'Open alerts, regressions, and attention signals across scoped agents',
    category: 'reliability',
    supportedKinds: ['kpi', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'category', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.signals',
  },
  {
    id: 'firing_alerts',
    label: 'Firing alerts',
    description: 'Open Cloud Monitoring alerts across scoped agents',
    category: 'reliability',
    supportedKinds: ['kpi', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'category', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.signals',
  },
  {
    id: 'security_incidents',
    label: 'Security incidents',
    description: 'Open security findings across scoped agents',
    category: 'reliability',
    supportedKinds: ['kpi', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'category', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.signals',
  },
  {
    id: 'critical_signals',
    label: 'Critical signals',
    description: 'Open critical-severity alerts and incidents across scoped agents',
    category: 'reliability',
    supportedKinds: ['kpi', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'category', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.signals',
  },
];

const AGENTS_MEASURES: readonly DataSourceMeasure[] = [
  {
    id: 'agent_count',
    label: 'Registered agents',
    description: 'Distinct listed agents registered in scope',
    category: 'inventory',
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env', 'stage'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.agents',
  },
  {
    id: 'deployed_agents',
    label: 'Deployed agents',
    description: 'Distinct listed agents actively deployed in scope',
    category: 'inventory',
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env', 'stage'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.agents',
  },
  {
    id: 'eval_coverage',
    label: ACC_VIEW_METRIC_EVAL_COVERAGE,
    description: ACC_VIEW_METRIC_EVAL_COVERAGE_DESC,
    category: 'inventory',
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env', 'stage'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    sourceId: 'core.agents',
    unit: '%',
    hiddenInPicker: true,
  },
];

function dimensionsFromMeasures(measures: readonly DataSourceMeasure[]): readonly DataSourceDimension[] {
  const seen = new Set<string>(['none']);
  const out: DataSourceDimension[] = [{ id: 'none', label: ACC_VIEW_GROUP_BY_NONE }];
  for (const m of measures) {
    for (const dim of m.supportedGroupBy) {
      if (!dim || seen.has(dim)) continue;
      seen.add(dim);
      out.push({ id: dim, label: formatDimensionLabel(dim) });
    }
  }
  return out;
}

const hubSourceProvider: DataSourceProvider = {
  id: 'hub_sources',
  matches: (sourceId) => sourceId !== 'extension_panels',
  describe: (ctx) => {
    const descriptors: DataSourceDescriptor[] = [
      {
        id: 'fleet_metrics',
        label: ACC_VIEW_SOURCE_FLEET_LABEL,
        description: ACC_VIEW_SOURCE_FLEET_DESC,
        kind: 'core',
        ...resolveSourceReadiness(ctx.sourceStatusDoc, ['cloud_monitoring', 'cloud_trace']),
        measures: FLEET_MEASURES,
        dimensions: FLEET_DIMENSIONS,
      },
      {
        id: 'core.evals',
        label: ACC_VIEW_SOURCE_EVALS_LABEL,
        description: ACC_VIEW_SOURCE_EVALS_DESC,
        kind: 'core',
        readiness: 'ready',
        measures: EVALS_MEASURES,
        dimensions: EVALS_DIMENSIONS,
      },
      {
        id: 'core.signals',
        label: ACC_VIEW_SOURCE_SIGNALS_LABEL,
        description: ACC_VIEW_SOURCE_SIGNALS_DESC,
        kind: 'core',
        ...resolveSourceReadiness(ctx.sourceStatusDoc, ['cloud_monitoring', 'scc', 'agent_anomaly_detection']),
        measures: SIGNALS_MEASURES,
        dimensions: SIGNALS_DIMENSIONS,
      },
      {
        id: 'core.agents',
        label: ACC_VIEW_SOURCE_AGENTS_LABEL,
        description: ACC_VIEW_SOURCE_AGENTS_DESC,
        kind: 'core',
        readiness: 'ready',
        measures: AGENTS_MEASURES,
        dimensions: AGENTS_DIMENSIONS,
      },
    ];

    const entries = ctx.sourceStatusDoc?.sources ?? [];
    for (const entry of entries) {
      if (!isOpenStatusSourceEntry(entry)) continue;
      const sourceId = entry.id as DataSourceId;
      const kind =
        entry.kind === 'extension'
          ? 'extension'
          : entry.kind === 'external'
            ? 'external'
            : isExtensionDataSource(sourceId)
              ? 'extension'
              : 'core';
      const measureCategory = mapSourceCategoryToMeasureCategory(entry.kind, entry.category);
      const catalogDoc = ctx.sourceCatalogs?.[entry.id];
      const defSource =
        catalogDoc && catalogDoc.measures.length > 0
          ? catalogDoc.measures
          : entry.measures ?? [];
      const measures: DataSourceMeasure[] = defSource.map((def) =>
        toDataSourceMeasureFromDef(def, sourceId, measureCategory),
      );
      const extId = extensionIdFromDataSource(sourceId);

      descriptors.push({
        id: sourceId,
        label: entry.label,
        description:
          kind === 'extension' ? ACC_VIEW_SOURCE_EXTENSION_DESC : ACC_VIEW_SOURCE_EXTERNAL_DESC,
        kind,
        ...(extId ? { extensionId: extId } : {}),
        readiness: entry.status,
        ...(entry.status !== 'ready' ? { setupSourceLabel: entry.label } : {}),
        ...(entry.dynamic_catalog !== undefined ? { dynamicCatalog: entry.dynamic_catalog } : {}),
        ...(ctx.catalogLoadingSources?.has(entry.id) ? { catalogLoading: true } : {}),
        measures,
        dimensions: dimensionsFromMeasures(measures),
      });
    }

    return descriptors;
  },
  resolve: (args, ctx) => {
    const target = resolveHubQueryTarget(args.source, args.measure);
    const batchKey = sourceQueryBatchKey(target.source, args.groupBy);
    const settled = Boolean(ctx.sourceQuerySettled?.[batchKey]);
    const doc = ctx.sourceQueryDocs?.[batchKey];

    if (doc) {
      const projected = projectSourceQueryReading(doc, args);
      if (projected) {
        return {
          reading: projected,
          shouldPersist: Boolean(projected.hasValue) && !doc.unread?.length,
        };
      }
      const unreadReason = doc.unread?.[0]?.reason?.trim();
      return {
        reading: buildUnmeasuredReading(
          args,
          unreadReason || `Measure '${target.measure}' is not reported by ${target.source}.`,
        ),
        shouldPersist: false,
      };
    }

    if (!settled) {
      return { reading: null, shouldPersist: false };
    }

    const err = ctx.sourceQueryErrors?.[batchKey];
    const reason =
      err instanceof Error && err.message.trim()
        ? err.message.trim()
        : `Unable to load data from ${target.source}.`;
    return {
      reading: buildUnmeasuredReading(args, reason),
      shouldPersist: false,
    };
  },
};

const extensionPanelsProvider: DataSourceProvider = {
  id: 'extension_panels',
  matches: (sourceId) => sourceId === 'extension_panels',
  describe: () => [
    {
      id: 'extension_panels',
      label: 'Extension modules',
      description: 'Static operational panels provided by installed extensions',
      kind: 'extension',
      measures: [],
      dimensions: [],
    },
  ],
  resolve: () => ({ reading: null, shouldPersist: false }),
};

const BUILTIN_PROVIDERS: readonly DataSourceProvider[] = [
  hubSourceProvider,
  extensionPanelsProvider,
];

const customProviders: DataSourceProvider[] = [];

/** Registers a pluggable data source provider for custom views and A2UI `acc.query` bindings. */
export function registerDataSourceProvider(provider: DataSourceProvider): () => void {
  const existingIdx = customProviders.findIndex((p) => p.id === provider.id);
  if (existingIdx >= 0) {
    customProviders.splice(existingIdx, 1, provider);
  } else {
    customProviders.unshift(provider);
  }
  return () => {
    const idx = customProviders.indexOf(provider);
    if (idx >= 0) customProviders.splice(idx, 1);
  };
}

export function getRegisteredDataSourceProviders(): readonly DataSourceProvider[] {
  return [...customProviders, ...BUILTIN_PROVIDERS];
}

export function buildDataSourceDescriptors(
  sourceStatusDoc?: SourceStatusDoc | null,
  sourceCatalogs?: Readonly<Record<string, SourceCatalogDoc>>,
  catalogLoadingSources?: ReadonlySet<string>,
): readonly DataSourceDescriptor[] {
  const ctx: DataSourceProviderContext = {
    sourceStatusDoc,
    sourceCatalogs,
    catalogLoadingSources,
  };
  const providers = getRegisteredDataSourceProviders();
  const seen = new Set<string>();
  const out: DataSourceDescriptor[] = [];

  for (const provider of providers) {
    for (const desc of provider.describe(ctx)) {
      if (seen.has(desc.id)) continue;
      seen.add(desc.id);
      out.push(desc);
    }
  }
  return out;
}

export function findDataSourceDescriptor(
  descriptors: readonly DataSourceDescriptor[],
  source: DataSourceId,
): DataSourceDescriptor | undefined {
  const normalized = normalizeDataSourceId(source);
  return descriptors.find((d) => d.id === normalized || d.id === source);
}

export function findDataSourceMeasure(
  descriptors: readonly DataSourceDescriptor[],
  source: DataSourceId,
  measureId: string,
): { readonly descriptor: DataSourceDescriptor; readonly measure: DataSourceMeasure } | undefined {
  const target = resolveHubQueryTarget(source, measureId);
  const direct = findDataSourceDescriptor(descriptors, target.source);
  if (direct) {
    const m =
      direct.measures.find((item) => item.id === target.measure) ??
      direct.measures.find((item) => item.id === measureId);
    if (m) return { descriptor: direct, measure: m };
  }
  const rawDesc = findDataSourceDescriptor(descriptors, source);
  if (rawDesc && rawDesc !== direct) {
    const m = rawDesc.measures.find((item) => item.id === measureId);
    if (m) return { descriptor: rawDesc, measure: m };
  }
  if (normalizeDataSourceId(source) === 'extension_metrics') {
    for (const desc of descriptors) {
      if (desc.kind !== 'extension') continue;
      const m = desc.measures.find((item) => item.id === measureId);
      if (m) return { descriptor: desc, measure: m };
    }
  }
  return undefined;
}

export function resolveQueryWithProviders(
  args: A2uiQueryArgs,
  ctx: DataSourceQueryContext,
): DataSourceResolveResult {
  const providers = getRegisteredDataSourceProviders();
  for (const provider of providers) {
    if (provider.matches(args.source)) {
      return provider.resolve(args, ctx);
    }
  }
  return { reading: null, shouldPersist: false };
}
