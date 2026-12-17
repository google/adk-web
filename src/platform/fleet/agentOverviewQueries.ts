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

import { queryOptions } from '@tanstack/react-query';
import { revisionsQuery } from '../../hub/index.ts';
import { evalRunsListQuery } from '../evals/evalRunList.ts';
import { evalDatasetsListQuery } from '../evals/evalDatasetList.ts';
import { mapEvalDatasets } from '../core/hubMappers.ts';
import type { HubClient } from '../query/index.ts';
import { AGENTS_LIST_STALE_MS } from '../core/state.ts';

/** The hub's agent id for an app: a variant (`<agent>__variant_<n>`) reads its agent's records (as `runtimeScope.ts` does). */
export const hubAgent = (app: string) => app.split('__variant_')[0];

/**
 * The Overview's reads as query options under the hub's key factory (`hubKeys`), so a prefetch (`prefetch/prefetch.ts`)
 * fills the very entries the page reads. The eval runs read joins any `/evals/runs` read in flight for the agent (the
 * tab rules' eval check asks at the same moment), so the click asks the hub once.
 */
export const overviewEvalsQuery = (agent: string, client: HubClient) =>
  queryOptions({
    ...evalRunsListQuery(client, agent),
    staleTime: AGENTS_LIST_STALE_MS,
  });

/** The Datasets page's own read (`AdkDatasetsView`, same key), so the count here and the page's list agree. */
export const overviewDatasetsQuery = (app: string, client: HubClient) =>
  queryOptions({
    ...evalDatasetsListQuery(client, hubAgent(app)),
    select: mapEvalDatasets,
  });

export const overviewRevisionsQuery = (
  agent: string,
  env: string,
  resource: string | undefined,
  client: HubClient,
) => revisionsQuery(client, agent, env, resource);
