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

import type { QueryClient } from '@tanstack/react-query';
import { agentsListQuery, hubClientId, hubKeys, staleFor, type FleetMetricsRange, type HubClient } from '../../hub/index.ts';
import type { A2uiComponentNode, A2uiCreateSurfaceMessage, DataSourceId, ExtractedSurfaceQuery } from '../a2ui/types.ts';
import { DEFAULT_VIEW_SCOPE } from '../views/builtinViews.ts';
import type { ViewScope } from '../views/viewTypes.ts';
import { buildOpenSourceQueryBatches, resolveHubQueryTarget } from './openSources.ts';
import { isQueryBackedDataSource } from './registry.ts';

function prefetchQueryBatches(
  queries: readonly ExtractedSurfaceQuery[],
  scope: ViewScope,
  queryClient: QueryClient,
  hubClient: HubClient,
): void {
  const clientId = hubClientId(hubClient);
  const batches = buildOpenSourceQueryBatches(queries, scope, isQueryBackedDataSource);
  for (const batch of batches) {
    void queryClient.prefetchQuery({
      queryKey: hubKeys.sourceQuery(clientId, batch.source, batch.params),
      queryFn: ({ signal }) => hubClient.querySource(batch.source, batch.params, signal),
      staleTime: staleFor('detail'),
    });
  }
}

export function prefetchViewCardsSources(
  cards: readonly {
    readonly id?: string;
    readonly source?: DataSourceId;
    readonly measure?: string;
    readonly metric?: string;
    readonly groupBy?: string;
    readonly limit?: number;
    readonly sort?: 'asc' | 'desc';
  }[],
  range: FleetMetricsRange,
  queryClient: QueryClient,
  hubClient: HubClient,
): void {
  const queries: ExtractedSurfaceQuery[] = [];
  let needsAgents = false;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const source = card.source ?? 'fleet_metrics';
    const measure = card.measure ?? card.metric;
    if (!measure) continue;
    const target = resolveHubQueryTarget(source, measure);
    if (
      target.source === 'core.agents' ||
      target.source === 'fleet_metrics' ||
      target.source === 'core.evals' ||
      card.groupBy === 'agent'
    ) {
      needsAgents = true;
    }
    if (isQueryBackedDataSource(source)) {
      queries.push({
        componentId: card.id ?? `card-${i}`,
        binding: {
          '@call': 'acc.query',
          args: {
            source,
            measure,
            ...(card.groupBy ? { groupBy: card.groupBy } : {}),
            ...(card.limit !== undefined ? { limit: card.limit } : {}),
            ...(card.sort !== undefined ? { sort: card.sort } : {}),
            scope: { '@path': '/scope' },
          },
        },
      });
    }
  }

  if (needsAgents) {
    void queryClient.prefetchQuery(agentsListQuery(hubClient));
  }
  if (queries.length > 0) {
    prefetchQueryBatches(queries, { ...DEFAULT_VIEW_SCOPE, range }, queryClient, hubClient);
  }
}

function extractBindingQueries(
  components: readonly A2uiComponentNode[] | undefined,
): ExtractedSurfaceQuery[] {
  const queries: ExtractedSurfaceQuery[] = [];
  if (!components) return queries;
  for (const node of components) {
    if (node.binding?.['@call'] === 'acc.query') {
      queries.push({ componentId: node.id, binding: node.binding });
    }
  }
  return queries;
}

export function prefetchSurfaceSources(
  surface: A2uiCreateSurfaceMessage,
  queryClient: QueryClient,
  hubClient: HubClient,
): void {
  const { components, dataModel } = surface.createSurface;
  const rawScope = (dataModel as { scope?: Partial<ViewScope> } | undefined)?.scope;
  const scope: ViewScope = {
    agents: rawScope?.agents ?? [],
    env: rawScope?.env ?? DEFAULT_VIEW_SCOPE.env,
    range: rawScope?.range ?? DEFAULT_VIEW_SCOPE.range,
  };
  const extracted = extractBindingQueries(components);
  const targets = extracted.map((q) => resolveHubQueryTarget(q.binding.args.source, q.binding.args.measure));
  const needsAgents =
    targets.some((t) => t.source === 'core.agents' || t.source === 'fleet_metrics' || t.source === 'core.evals') ||
    extracted.some((q) => q.binding.args.groupBy === 'agent') ||
    scope.agents.length > 0;

  if (needsAgents) {
    void queryClient.prefetchQuery(agentsListQuery(hubClient));
  }
  if (extracted.length > 0) {
    prefetchQueryBatches(extracted, scope, queryClient, hubClient);
  }
}
