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
 * `GET /api/v1/metrics?window=` (`HubClient.getMetrics`, `metrics/v1`): every extension's metrics, merged by the hub, as
 * the signed-in person. One read per window, shared by Home, Fleet, the agent tables and the Overview, kept as long as
 * the hub keeps it (30 s). An extension the person turned off in ACC loses its share, as its rows do (`useHubAgents`).
 */
import { useEffect, useMemo } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { readUnread, staleFor, type HubUnread, type MetricsDoc, type MetricsWindow } from '../../hub/index.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { isRowExtensionOff } from '../extensions/spec.ts';
import { useExtensions } from '../extensions/index.ts';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import { drawableMetrics, metricColumns, metricColumnsOf, narrowMetrics, type MetricColumn } from './metricsModel.ts';

const METRICS_STALE_MS = staleFor('catalog');
const DEFAULT_METRICS_WINDOW: MetricsWindow = '7d';

const metricsKeys = { window: (window: MetricsWindow) => ['hub', 'metrics', window] as const };

export const metricsQuery = (client: HubClient, window: MetricsWindow) =>
  queryOptions({
    queryKey: metricsKeys.window(window),
    queryFn: async ({ signal }) => drawableMetrics(await client.getMetrics(window, undefined, signal)),
    staleTime: METRICS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });

/** The merged metrics for `window`, or null while loading, on a failed read or with nothing measured. */
export function useHubMetrics(window: MetricsWindow = DEFAULT_METRICS_WINDOW, enabled = true): MetricsDoc | null {
  const hub = useHubClient();
  const extensions = useExtensions();
  const query = useQuery({ ...metricsQuery(hub, window), enabled });
  return useMemo(() => {
    const doc = query.data ?? null;
    if (!doc) return null;
    const narrowed = narrowMetrics(doc, (s) => !isRowExtensionOff(extensions, { target: s.extension, extension: s.extension }));
    return narrowed.metrics.length ? narrowed : null;
  }, [query.data, extensions]);
}

/** True while the first read of `window` is out: `useHubMetrics` is null then too, which is not "nothing measured". */
export function useHubMetricsPending(window: MetricsWindow = DEFAULT_METRICS_WINDOW, enabled = true): boolean {
  const hub = useHubClient();
  return useQuery({ ...metricsQuery(hub, window), enabled }).isLoading;
}

/** The metric sources whose hook failed for `window`: their numbers are unknown, so ACC says "Couldn't read", not "–". */
export function useHubMetricsUnread(window: MetricsWindow = DEFAULT_METRICS_WINDOW): HubUnread[] {
  const hub = useHubClient();
  const extensions = useExtensions();
  const query = useQuery(metricsQuery(hub, window));
  return useMemo(
    () => readUnread(query.data).filter((u) => !isRowExtensionOff(extensions, { target: u.source, extension: u.source })),
    [query.data, extensions],
  );
}

const COLUMNS_KEY = 'acc.metrics.columns';
const COLUMN_UNITS: readonly MetricColumn['unit'][] = ['usd', 'tokens'];

/**
 * The agent tables' metric columns (`metricColumns`). While the first read is out, the columns the last read had, so a
 * table keeps its shape and fills its cells instead of swapping one column for two. Only a view of every fleet's
 * metrics (`remember`) records its columns: a fleet's own page shows a narrower set.
 */
export function useMetricColumns(doc: MetricsDoc | null, pending: boolean, remember = true): MetricColumn[] {
  const settled = useMemo(() => metricColumns(doc), [doc]);
  const units = settled.map((c) => c.unit).join(',');
  const read = doc !== null;
  useEffect(() => {
    // A failed read (null) keeps the last shape for the next load.
    if (remember && !pending && read) writePref(COLUMNS_KEY, units || null);
  }, [remember, pending, read, units]);
  return useMemo(() => {
    if (!pending) return settled;
    const last = (readPref(COLUMNS_KEY) ?? '').split(',').filter((u): u is MetricColumn['unit'] => COLUMN_UNITS.includes(u as MetricColumn['unit']));
    return metricColumnsOf(last, DEFAULT_METRICS_WINDOW);
  }, [pending, settled]);
}
