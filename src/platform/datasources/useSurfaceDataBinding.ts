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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  agentsListQuery,
  hubClientId,
  hubKeys,
  staleFor,
  type AgentRow,
  type AgentsList,
  type SourceCatalogDoc,
  type SourceQueryDoc,
} from '../../hub/index.ts';
import { envKeyOf } from '../../ui/shared/environment.ts';
import type {
  A2uiMessage,
  DataSourceId,
  DataSourceReading,
  ExtractedSurfaceQuery,
  SurfaceDataBindingResult,
} from '../a2ui/types.ts';
import { useHubCapabilitiesVersion } from '../core/state.ts';
import { useExtensions } from '../extensions/index.ts';
import { isRowExtensionOff } from '../extensions/spec.ts';
import { isListedAgentRow, listedAgentNames } from '../fleet/fleetFacts.ts';
import { useBuilderSources } from '../metrics/fleetKpis.ts';
import { useHubClient, useHubQueryClient } from '../query/index.ts';
import type { ViewScope } from '../views/viewTypes.ts';
import {
  buildLoadingReading,
  buildOpenSourceQueryBatches,
  isOpenStatusSourceEntry,
  resolveHubQueryTarget,
  sourceQueryBatchKey,
} from './openSources.ts';
import {
  buildDataSourceDescriptors,
  isQueryBackedDataSource,
  normalizeDataSourceId,
  resolveQueryWithProviders,
} from './registry.ts';
import { getSwrReadings, queryReadingKey, setSwrReadings } from './swrCache.ts';

const NO_ROWS: readonly AgentRow[] = [];

interface SurfaceDispatchTarget {
  readonly surfaceId?: string;
  readonly dispatch: (msg: A2uiMessage) => void;
}

export interface UseSurfaceDataBindingOptions {
  readonly surfaceId?: string;
  readonly surface?: SurfaceDispatchTarget;
  readonly dispatch?: (msg: A2uiMessage) => void;
  readonly queries: readonly ExtractedSurfaceQuery[];
  readonly scope: ViewScope;
  readonly enabled?: boolean;
  /** When true (builder Configure/Add inspector active), enables on-demand dynamic catalog discovery. */
  readonly catalogActive?: boolean;
}

export function useSurfaceDataBinding({
  surfaceId,
  surface,
  dispatch,
  queries,
  scope,
  enabled = true,
  catalogActive = false,
}: UseSurfaceDataBindingOptions): SurfaceDataBindingResult {
  useHubCapabilitiesVersion();
  const client = useHubClient();
  const clientId = hubClientId(client);
  const queryClient = useHubQueryClient();
  const extensions = useExtensions();

  const resolvedSurfaceId = surfaceId ?? surface?.surfaceId ?? '';
  const dispatchFn = dispatch ?? surface?.dispatch;

  const [dynamicCatalogRequested, setDynamicCatalogRequested] = useState(false);
  const refreshCatalogPendingRef = useRef<Set<string>>(new Set());

  const normalizedActiveSources = useMemo(() => {
    const set = new Set<DataSourceId>();
    for (const q of queries) {
      const target = resolveHubQueryTarget(q.binding.args.source, q.binding.args.measure);
      set.add(target.source);
    }
    return set;
  }, [queries]);

  const needsAgents = useMemo(
    () =>
      enabled &&
      (normalizedActiveSources.has('core.agents') ||
        normalizedActiveSources.has('fleet_metrics') ||
        normalizedActiveSources.has('core.evals') ||
        queries.some((q) => q.binding.args.groupBy === 'agent') ||
        scope.agents.length > 0),
    [enabled, normalizedActiveSources, queries, scope.agents.length],
  );

  // Uses agentsListQuery directly (never unlistedAgentsQuery) so unlisted=true is never called.
  const agentsQuery = useQuery<AgentsList, Error>(
    {
      ...agentsListQuery(client),
      enabled: needsAgents,
      refetchOnWindowFocus: false,
      retry: false,
    },
    queryClient,
  );

  // Keep source-status metadata warm even outside edit mode so source labels and extension descriptors stay accurate.
  const sourcesQuery = useBuilderSources(undefined, { enabled });

  const queryBatches = useMemo(
    () => (enabled ? buildOpenSourceQueryBatches(queries, scope, isQueryBackedDataSource) : []),
    [enabled, queries, scope],
  );

  const queryResults = useQueries(
    {
      queries: queryBatches.map((batch) => ({
        queryKey: hubKeys.sourceQuery(clientId, batch.source, batch.params),
        queryFn: ({ signal }: { signal: AbortSignal }) => client.querySource(batch.source, batch.params, signal),
        staleTime: staleFor('detail'),
        refetchOnWindowFocus: false,
        retry: false,
        enabled,
      })),
    },
    queryClient,
  );

  const { sourceQueryDocs, sourceQuerySettled, sourceQueryErrors } = useMemo(() => {
    const docs: Record<string, SourceQueryDoc> = {};
    const settled: Record<string, boolean> = {};
    const errors: Record<string, unknown> = {};
    for (let i = 0; i < queryBatches.length; i += 1) {
      const batch = queryBatches[i]!;
      const res = queryResults[i];
      const isSettled = Boolean(res && !res.isLoading && (res.data !== undefined || res.isError));
      settled[batch.batchKey] = isSettled;
      if (res?.data !== undefined) {
        docs[batch.batchKey] = res.data;
      }
      if (res?.isError) {
        errors[batch.batchKey] = res.error;
      }
    }
    return {
      sourceQueryDocs: docs,
      sourceQuerySettled: settled,
      sourceQueryErrors: errors,
    };
  }, [queryBatches, queryResults]);

  const dynamicCatalogSourceIds = useMemo(
    () =>
      (sourcesQuery.data?.sources ?? [])
        .filter((s) => isOpenStatusSourceEntry(s) && s.dynamic_catalog === true)
        .map((s) => s.id),
    [sourcesQuery.data],
  );

  const catalogQueries = useQueries(
    {
      queries: dynamicCatalogSourceIds.map((srcId) => ({
        queryKey: hubKeys.sourceCatalog(clientId, srcId),
        queryFn: ({ signal }: { signal: AbortSignal }) => {
          const refresh = refreshCatalogPendingRef.current.delete(srcId);
          return client.getSourceCatalog(srcId, refresh ? { refresh: true } : undefined, signal);
        },
        staleTime: staleFor('catalog'),
        refetchOnWindowFocus: false,
        retry: false,
        enabled: enabled && catalogActive && dynamicCatalogRequested,
      })),
    },
    queryClient,
  );

  const { sourceCatalogs, catalogLoadingSources } = useMemo(() => {
    const map: Record<string, SourceCatalogDoc> = {};
    const loading = new Set<DataSourceId>();
    for (let i = 0; i < dynamicCatalogSourceIds.length; i += 1) {
      const srcId = dynamicCatalogSourceIds[i]!;
      const res = catalogQueries[i];
      if (res?.data) map[srcId] = res.data;
      if (dynamicCatalogRequested && (res?.isLoading || res?.isFetching)) {
        loading.add(srcId as DataSourceId);
      }
    }
    return { sourceCatalogs: map, catalogLoadingSources: loading };
  }, [dynamicCatalogSourceIds, catalogQueries, dynamicCatalogRequested]);

  const discoverDynamicCatalogs = useCallback(() => {
    if (dynamicCatalogSourceIds.length === 0) return;
    setDynamicCatalogRequested(true);
  }, [dynamicCatalogSourceIds.length, setDynamicCatalogRequested]);

  const refreshDynamicCatalogs = useCallback(() => {
    if (dynamicCatalogSourceIds.length === 0) return;
    for (const srcId of dynamicCatalogSourceIds) {
      refreshCatalogPendingRef.current.add(srcId);
    }
    if (dynamicCatalogRequested) {
      void queryClient.refetchQueries({ queryKey: hubKeys.sourceCatalogAll(clientId) });
    } else {
      setDynamicCatalogRequested(true);
    }
  }, [clientId, dynamicCatalogRequested, dynamicCatalogSourceIds, queryClient]);

  const allRows = useMemo<readonly AgentRow[]>(() => {
    const rows = agentsQuery.data?.rows ?? NO_ROWS;
    return rows.filter((r) => !isRowExtensionOff(extensions, r));
  }, [agentsQuery.data?.rows, extensions]);

  const listedRows = useMemo(() => allRows.filter(isListedAgentRow), [allRows]);

  const availableAgents = useMemo(
    () => listedAgentNames(listedRows).sort((a, b) => a.localeCompare(b)),
    [listedRows],
  );

  const availableEnvs = useMemo(() => {
    const envSet = new Set<string>();
    for (const row of listedRows) {
      const env = row.env ? envKeyOf(row.env) : '';
      if (env) envSet.add(env);
    }
    return [...envSet];
  }, [listedRows]);

  const descriptors = useMemo(
    () => buildDataSourceDescriptors(sourcesQuery.data, sourceCatalogs, catalogLoadingSources),
    [sourcesQuery.data, sourceCatalogs, catalogLoadingSources],
  );

  const loadingSources = useMemo<ReadonlySet<DataSourceId>>(() => {
    const loading = new Set<DataSourceId>();
    if (!enabled) return loading;
    for (const q of queries) {
      const { source, measure, groupBy } = q.binding.args;
      if (!isQueryBackedDataSource(source)) continue;
      const target = resolveHubQueryTarget(source, measure);
      const batchKey = sourceQueryBatchKey(target.source, groupBy);
      if (!sourceQuerySettled[batchKey]) {
        loading.add(source);
        loading.add(target.source);
      }
    }
    return loading;
  }, [enabled, queries, sourceQuerySettled]);

  const lastDispatchedRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    if (!enabled || !dispatchFn || !resolvedSurfaceId || queries.length === 0) return;

    const settledBySource: Partial<Record<DataSourceId, Record<string, DataSourceReading>>> = {};
    const queryCtx = {
      scope,
      sourceQueryDocs,
      sourceQuerySettled,
      sourceQueryErrors,
    };

    for (const q of queries) {
      const { args } = q.binding;
      const target = resolveHubQueryTarget(args.source, args.measure);
      const cacheSource = normalizeDataSourceId(target.source);
      const cacheKey = queryReadingKey({ ...args, measure: target.measure });
      const resolved = resolveQueryWithProviders(args, queryCtx);
      let reading: DataSourceReading | null = resolved.reading;
      const shouldPersist = resolved.shouldPersist;
      const sigKey = `${resolvedSurfaceId}\0${q.componentId}`;

      if (!reading) {
        const swr =
          getSwrReadings(cacheSource, scope)?.[cacheKey] ??
          getSwrReadings(args.source, scope)?.[queryReadingKey(args)] ??
          null;
        if (swr) {
          reading = { ...swr, loading: true };
        } else if (lastDispatchedRef.current.has(sigKey)) {
          reading = buildLoadingReading(args);
        }
      }

      if (!reading) continue;

      if (shouldPersist) {
        const bucket = settledBySource[cacheSource] ?? {};
        bucket[cacheKey] = reading;
        settledBySource[cacheSource] = bucket;
      }

      const serialized = JSON.stringify(reading);
      if (lastDispatchedRef.current.get(sigKey) === serialized) continue;
      lastDispatchedRef.current.set(sigKey, serialized);

      dispatchFn({
        updateDataModel: {
          surfaceId: resolvedSurfaceId,
          path: `/data/${q.componentId}`,
          value: reading,
        },
      });
    }

    for (const [source, readingsMap] of Object.entries(settledBySource)) {
      if (readingsMap && Object.keys(readingsMap).length > 0) {
        setSwrReadings(source as DataSourceId, scope, readingsMap);
      }
    }
  }, [
    enabled,
    dispatchFn,
    resolvedSurfaceId,
    queries,
    scope,
    sourceQueryDocs,
    sourceQuerySettled,
    sourceQueryErrors,
  ]);

  return {
    descriptors,
    loadingSources,
    availableAgents,
    availableEnvs,
    hasDynamicCatalogSources: dynamicCatalogSourceIds.length > 0,
    catalogLoadingSources,
    discoverDynamicCatalogs,
    refreshDynamicCatalogs,
  };
}
