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

import React, { createContext, useContext, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { bindHubQueryClient, type HubClient } from '../../hub/index.ts';
import { getDefaultHubClient, hubQueryClient } from './hubClientRegistry.ts';
import { createAppQueryClient } from './queryClientConfig.ts';

interface PlatformQueryContextValue {
  client: HubClient;
  queryClient: QueryClient;
}

const PlatformQueryContext = createContext<PlatformQueryContextValue | null>(null);

export interface PlatformQueryProviderProps {
  /** HubClient for this subtree; defaults to the canonical default HubClient. */
  client?: HubClient;
  /** TanStack QueryClient for this subtree; defaults to a fresh instance-scoped QueryClient. */
  queryClient?: QueryClient;
  children: React.ReactNode;
}

/**
 * Provides an instance-scoped `HubClient` and TanStack `QueryClient` to a React subtree.
 * Multiple concurrently mounted providers remain isolated in both client identity and query cache.
 */
export const PlatformQueryProvider: React.FC<PlatformQueryProviderProps> = ({
  client,
  queryClient,
  children,
}) => {
  const [defaultQueryClient] = useState<QueryClient>(() => queryClient ?? createAppQueryClient());
  const activeQueryClient = queryClient ?? defaultQueryClient;
  const activeClient = client ?? getDefaultHubClient();

  const value = useMemo<PlatformQueryContextValue>(() => {
    bindHubQueryClient(activeClient, activeQueryClient);
    return { client: activeClient, queryClient: activeQueryClient };
  }, [activeClient, activeQueryClient]);

  return (
    <PlatformQueryContext.Provider value={value}>
      <QueryClientProvider client={activeQueryClient}>{children}</QueryClientProvider>
    </PlatformQueryContext.Provider>
  );
};

/**
 * Reads the `HubClient` from the nearest `PlatformQueryProvider`, falling back to
 * the canonical default client outside a provider so non-wrapped legacy callers keep working.
 */
export function useHubClient(): HubClient {
  const ctx = useContext(PlatformQueryContext);
  return ctx ? ctx.client : getDefaultHubClient();
}

/**
 * Reads the `QueryClient` from the nearest `PlatformQueryProvider`, falling back to
 * the canonical hub `QueryClient` outside a provider.
 */
export function useHubQueryClient(): QueryClient {
  const ctx = useContext(PlatformQueryContext);
  return ctx ? ctx.queryClient : hubQueryClient();
}

/**
 * Test helper that wraps children in a `<PlatformQueryProvider>` with `retry: false`
 * and an isolated `QueryClient`, without mutating any global state.
 */
export function createTestQueryWrapper(
  client: HubClient,
  queryClient?: QueryClient,
): React.FC<{ children: React.ReactNode }> {
  const testQueryClient =
    queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false },
      },
    });

  const TestQueryWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <PlatformQueryProvider client={client} queryClient={testQueryClient}>
      {children}
    </PlatformQueryProvider>
  );

  return TestQueryWrapper;
}
