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
 * The QueryClient that holds hub reads shared by pages and by code outside React (`readAgentsList` in a deployments
 * read, the traces source). The app registers its own (`main.tsx`), so a page's `useQuery` and an imperative read are
 * one entry; until then (tests) a client of its own stands in.
 */
import { QueryClient } from '@tanstack/react-query';
import type { HubClient } from './HubClient.ts';

const standIn = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

let registered: QueryClient | null = null;
let fallback = standIn();
let boundClients = new WeakMap<HubClient, QueryClient>();

/** The app's QueryClient, from `main.tsx`. */
export function setHubQueryClient(client: QueryClient | null): void {
  registered = client;
}

export const hubQueryClient = (): QueryClient => registered ?? fallback;

/** Associates a `HubClient` with its mounted provider's `QueryClient` so imperative reads share the same cache. */
export function bindHubQueryClient(hub: HubClient, queryClient: QueryClient): void {
  boundClients.set(hub, queryClient);
}

/** The `QueryClient` for `hub`: its bound provider `QueryClient` when mounted, else `hubQueryClient()`. */
export const hubQueryClientFor = (hub: HubClient): QueryClient => boundClients.get(hub) ?? hubQueryClient();

/** The `QueryClient` bound to `hub` or registered globally, or null in bare unit tests. */
export const registeredHubQueryClient = (hub?: HubClient): QueryClient | null =>
  (hub ? boundClients.get(hub) : undefined) ?? registered;

/** Distinct `QueryClient` targets owning reads/invalidations for `hub` (plus any explicit caller client). */
export function queryClientsFor(hub?: HubClient, extra?: QueryClient): QueryClient[] {
  const targets = new Set<QueryClient>();
  if (extra) targets.add(extra);
  const bound = hub ? boundClients.get(hub) : undefined;
  if (bound) targets.add(bound);
  targets.add(hubQueryClient());
  return [...targets];
}

/** A fresh stand-in client, so one test's answers never reach the next (`test/setup.ts`). */
export function resetHubQueryClientForTests(): void {
  fallback.clear();
  fallback = standIn();
  registered = null;
  boundClients = new WeakMap();
}
