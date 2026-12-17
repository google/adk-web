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

// The agent in scope for the feed: the path's agent and its local repo, from `?repo=` or from the one local row of that name.
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { agentsListQuery, type AgentRow, type AgentsList } from '../../hub/index.ts';
import { useHubClient, useHubQueryClient, type HubClient } from '../../platform/query/index.ts';
import { useApp } from '../../platform/core/state.ts';
import type { ActivityScope } from './activityFormat.ts';

const reposIn = (rows: readonly AgentRow[], app: string): string[] => [...new Set(rows.filter((r) => r.agent === app && r.repo).map((r) => r.repo!))];

/** The same, read fresh (a switch may name a repo the hub just learned) without touching the shared list's cache. */
export async function freshReposOfAgent(hub: HubClient, app: string): Promise<string[]> {
  return reposIn((await hub.listAgents({ extensions: false })).rows, app);
}

export function useActivityScope(): ActivityScope {
  const hub = useHubClient();
  const hubQc = useHubQueryClient();
  const [params] = useSearchParams();
  const app = useApp();
  const urlRepo = params.get('repo');
  const list = useQuery(
    { ...agentsListQuery(hub), select: (l: AgentsList) => reposIn(l.rows, app), enabled: !!app && !urlRepo, retry: false, refetchOnWindowFocus: false },
    hubQc,
  );
  // Two repos of one name and no `?repo=`: the page is not about one repo, so match by name.
  return { app, repo: urlRepo ?? (list.data?.length === 1 ? list.data[0]! : null) };
}
