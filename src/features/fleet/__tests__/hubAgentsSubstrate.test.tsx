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

// Which Substrate rows from the hub reach the fleet views (`useHubAgents`): every one in a hub build, where ACC
// bundles no extension manifests to switch off, and none once the person turns the Substrate extension off.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, AgentsList } from '../../../hub/index.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const ROWS: AgentRow[] = [
  { agent: 'adk-sonar', env: 'dev', target: 'cloud_run', where: 'projects/acme/locations/us-central1/services/adk-sonar', state: 'deployed', you_can: ['view'], stage: 'Dev' },
  { agent: 'acli-substrate', target: 'substrate', where: 'acme/us-central1-a/c/acli-substrate', fleet: 'acme/us-central1-a/c/acli-substrate', kind: 'fleet', state: '6 agents', you_can: ['view'], stage: 'Dev' },
];

async function readRows(demo: boolean, turnOff?: string): Promise<string[]> {
  vi.resetModules();
  vi.stubGlobal('__ACC_DEMO__', demo);
  const { createFakeHubClient } = await import('../../../hub/testing/index.ts');
  const { clearAgentsListCache } = await import('../../../hub/agentsList.ts');
  const { PlatformQueryProvider } = await import('../../../platform/query/index.ts');
  const { useHubAgents } = await import('../../../platform/fleet/useHubAgents.ts');
  const { ExtensionHostProvider, createExtensionHost } = await import('../../../platform/extensions/index.ts');
  const host = createExtensionHost();
  if (turnOff) host.toggleExtension(turnOff, false);
  clearAgentsListCache();
  const list: AgentsList = { schema: 'agents-list/v1', rows: ROWS, notes: [] };
  const hub = createFakeHubClient({ transport: 'http', listAgents: async () => list });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ExtensionHostProvider host={host}>{children}</ExtensionHostProvider>
    </PlatformQueryProvider>
  );
  const { result } = renderHook(() => useHubAgents(), { wrapper });
  await waitFor(() => expect(result.current.data).toBeDefined());
  return result.current.data!.rows.map((r) => r.agent);
}

// Warm Vite's module transform cache outside per-test 5s timeouts; tests call vi.resetModules() before re-importing.
beforeAll(async () => {
  await Promise.all([
    import('../../../hub/testing/index.ts'),
    import('../../../hub/agentsList.ts'),
    import('../../../platform/fleet/useHubAgents.ts'),
    import('../../../platform/extensions/index.ts'),
  ]);
}, 20_000);

describe('Substrate rows on the fleet views', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps the hub Substrate rows in a hub build, which bundles no extension to switch off', async () => {
    expect(await readRows(false)).toEqual(['adk-sonar', 'acli-substrate']);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('drops them once the person turns the Substrate extension off', async () => {
    expect(await readRows(true, 'ax-substrate')).toEqual(['adk-sonar']);
  });
});
