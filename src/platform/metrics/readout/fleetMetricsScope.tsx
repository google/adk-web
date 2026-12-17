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
 * The `fleet-metrics/v1` query a surface reads: Builder's 7 days by default, Manager Home's team
 * scope where its provider sets one. Its cards and its tables read through the same query, so one hub read and one
 * cached document serve both, and a card's footer and a table cell show the same figure.
 */
import React, { createContext, useContext, useMemo } from 'react';
import type { FleetMetricsQuery } from '../../../hub/index.ts';

export const DEFAULT_FLEET_METRICS_QUERY: FleetMetricsQuery = Object.freeze({ range: '7d' });

export interface FleetMetricsScope {
  query: FleetMetricsQuery;
  /** False while the surface has nothing to read (a team with no agents yet): its reads wait. */
  enabled: boolean;
}

const DEFAULT_SCOPE: FleetMetricsScope = Object.freeze({ query: DEFAULT_FLEET_METRICS_QUERY, enabled: true });

/** Whether two queries ask for the same read (the same fields; an agent list in the same order). */
export function sameFleetMetricsQuery(a: FleetMetricsQuery, b: FleetMetricsQuery): boolean {
  if (a === b) return true;
  const agents = (q: FleetMetricsQuery) => (q.agent === undefined ? '' : typeof q.agent === 'string' ? q.agent : q.agent.join('\n'));
  return a.range === b.range && a.project === b.project && a.catalog_project === b.catalog_project && agents(a) === agents(b);
}

const FleetMetricsScopeContext = createContext<FleetMetricsScope>(DEFAULT_SCOPE);

/** Scopes every fleet read below it to `query`; keep `query` stable (memoized) so the read is not keyed anew. */
export const FleetMetricsScopeProvider: React.FC<{ query: FleetMetricsQuery; enabled?: boolean; children: React.ReactNode }> = ({
  query,
  enabled = true,
  children,
}) => {
  const scope = useMemo(() => ({ query, enabled }), [query, enabled]);
  return <FleetMetricsScopeContext.Provider value={scope}>{children}</FleetMetricsScopeContext.Provider>;
};

export function useFleetMetricsScope(): FleetMetricsScope {
  return useContext(FleetMetricsScopeContext);
}
