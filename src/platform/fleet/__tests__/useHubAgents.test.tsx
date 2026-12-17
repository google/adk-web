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

import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAgentsListCache, type AgentRow, type ListAgentsOptions } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { createTestQueryWrapper } from '../../query/index.ts';
import { useAgentsLifecycle, useHubAgents } from '../useHubAgents.ts';

const KNOWN_ROW: AgentRow = {
  agent: 'known-bot',
  target: 'cloud_run',
  where: 'proj / us-central1',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
};

const UNLISTED_ROW: AgentRow = {
  agent: 'shadow-svc',
  target: 'cloud_run',
  where: 'proj / us-central1',
  state: 'unlisted',
  state_kind: 'unlisted',
  you_can: ['view'],
  stage: 'Prod',
};

afterEach(() => {
  cleanup();
  clearAgentsListCache();
});

describe('useHubAgents unlistedIfMissing', () => {
  it('skips ?unlisted=1 when unlistedIfMissing is empty or the agent is in the main list', async () => {
    const listAgents = vi.fn(async (opts?: ListAgentsOptions) => ({
      schema: 'agents-list/v1' as const,
      rows: opts?.unlisted ? [UNLISTED_ROW] : [KNOWN_ROW],
      notes: [],
    }));
    const client = createFakeHubClient({ transport: 'http', listAgents });
    const wrapper = createTestQueryWrapper(client);

    const { result: emptyScope } = renderHook(() => useHubAgents({ unlistedIfMissing: '' }), { wrapper });
    await waitFor(() => expect(emptyScope.current.data?.rows).toHaveLength(1));

    const { result: listedScope } = renderHook(() => useHubAgents({ unlistedIfMissing: 'known-bot' }), { wrapper });
    await waitFor(() => expect(listedScope.current.data?.rows).toHaveLength(1));

    expect(listAgents.mock.calls.filter(([opts]) => opts?.unlisted)).toHaveLength(0);
  });

  it('fetches ?unlisted=1 once only when the named agent is absent from the main list', async () => {
    const listAgents = vi.fn(async (opts?: ListAgentsOptions) => ({
      schema: 'agents-list/v1' as const,
      rows: opts?.unlisted ? [UNLISTED_ROW] : [KNOWN_ROW],
      notes: [],
    }));
    const client = createFakeHubClient({ transport: 'http', listAgents });
    const wrapper = createTestQueryWrapper(client);

    const { result } = renderHook(() => useHubAgents({ unlistedIfMissing: 'shadow-svc' }), { wrapper });

    await waitFor(() => expect(result.current.data?.rows.some((r) => r.agent === 'shadow-svc')).toBe(true));
    expect(listAgents.mock.calls.filter(([opts]) => opts?.unlisted)).toHaveLength(1);
  });
});

describe('useAgentsLifecycle parallel startup on HTTP hubs', () => {
  it('starts ?lifecycle=1 immediately without waiting for main stream and avoids duplicate refetch on settle', async () => {
    let resolveMain!: () => void;
    const mainGate = new Promise<void>((r) => {
      resolveMain = r;
    });
    let lifecycleCalls = 0;
    const listAgents = vi.fn(async (opts?: ListAgentsOptions) => {
      if (opts?.lifecycle) {
        lifecycleCalls += 1;
        return {
          schema: 'agents-list/v1' as const,
          rows: [
            {
              ...KNOWN_ROW,
              lifecycle: {
                stage: 'Operate' as const,
                gates: [],
                blockers: [],
                next_action: { label: 'Review', route: 'overview' },
                loop: { closes: { done: true }, lap: 1 },
              },
            },
          ],
          notes: [],
        };
      }
      await mainGate;
      return { schema: 'agents-list/v1' as const, rows: [KNOWN_ROW], notes: [] };
    });
    const client = createFakeHubClient({ transport: 'http', listAgents });
    const wrapper = createTestQueryWrapper(client);

    const { result } = renderHook(
      () => ({
        hub: useHubAgents({ includeUnlisted: false }),
        lifecycle: useAgentsLifecycle(true),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.lifecycle.byAgent?.get('known-bot')?.stage).toBe('Operate'));
    expect(lifecycleCalls).toBe(1);
    expect(result.current.hub.data).toBeUndefined();

    resolveMain();
    await waitFor(() => expect(result.current.hub.data?.rows).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 80));
    expect(lifecycleCalls).toBe(1);
  });
});
