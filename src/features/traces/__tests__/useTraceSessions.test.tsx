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

import React from 'react';
import { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { useTraceSessions } from '../useTraceSessions.ts';

describe('useTraceSessions local runtime gating', () => {
  it('skips local listSessions when hub-info reports local_runtime_supported: false', async () => {
    const listRuntimeApps = vi.fn(async () => ['ts_agent']);
    const listSessions = vi.fn(async () => []);
    const hub = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'ts_agent',
            target: 'local',
            where: '~/ts_agent',
            repo: '/ws/ts_agent',
            state: 'not deployed',
            you_can: [],
            stage: 'Build',
          },
        ],
      }),
      getInfo: async () => ({
        schema: 'hub-info/v1',
        api_version: 'v1',
        contract_version: '1.0',
        min_contract_version: '1.0',
        cli: { cli_version: '2.0.0a1', extensions: [] },
        runtimes: [
          {
            agent: 'ts_agent',
            repo: '/ws/ts_agent',
            reachable: false,
            routes: [],
            harness: false,
            debug_trace: false,
            language: 'typescript',
            local_runtime_supported: false,
          },
        ],
      }),
      listRuntimeApps,
      listSessions,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformQueryProvider client={hub} queryClient={queryClient}>
        {children}
      </PlatformQueryProvider>
    );

    const { result } = renderHook(() => useTraceSessions('ts_agent', 'user'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.source).toBe('none');
    expect(result.current.sessions).toEqual([]);
    expect(listRuntimeApps).not.toHaveBeenCalled();
    expect(listSessions).not.toHaveBeenCalled();
  });
});
