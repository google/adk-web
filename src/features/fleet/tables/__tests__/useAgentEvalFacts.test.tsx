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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { EvalRunSummaryDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { fleetEvalDocOf } from '../../../../platform/fleet/useFleetEvals.tsx';
import { useAgentEvalRead } from '../useAgentEvalFacts.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</PlatformQueryProvider>
);

afterEach(() => {
  testHubClient = undefined;
});

describe('useAgentEvalRead pending and errors', () => {
  it('is not pending when the query is disabled', () => {
    const { result } = renderHook(() => useAgentEvalRead(['a', 'b'], false), { wrapper });
    expect(result.current.pending).toBe(false);
  });

  it('surfaces hub errors and retry instead of swallowing summarizeEvalRuns failures', async () => {
    let fail = true;
    const summarizeEvalRuns = vi.fn(async () => {
      if (fail) throw new Error('eval summary 502');
      return {
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: [
          {
            schema: 'eval-runs-list/v1' as const,
            agent: 'alpha',
            notes: [],
            runs: [
              {
                run_id: 'r1',
                engine: 'agents-cli',
                state: 'COMPLETED',
                verdict: 'PASS',
                created_at: new Date().toISOString(),
                dataset: { id: 'smoke', name: 'smoke' },
                counts: { total: 2, passed: 2, failed: 0 },
              },
            ],
          },
        ],
      } as unknown as EvalRunSummaryDoc;
    });
    testHubClient = createFakeHubClient({ transport: 'http', summarizeEvalRuns });

    const { result, rerender } = renderHook(() => useAgentEvalRead(['alpha']), { wrapper });
    await waitFor(() => expect(result.current.error?.message).toBe('eval summary 502'));
    const firstRetry = result.current.retry;
    rerender();
    expect(result.current.retry).toBe(firstRetry);

    fail = false;
    await act(async () => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.evals.alpha?.runs).toBe(1);
    expect(summarizeEvalRuns).toHaveBeenCalledTimes(2);
  });

  it('keeps chunk 1 eval facts, exposes failedAgents, and never marks failed agents unlisted when chunk 2 rejects', async () => {
    const agents = Array.from({ length: 150 }, (_, i) => `agent_${String(i).padStart(3, '0')}`);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const qcWrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>{children}</PlatformQueryProvider>
    );
    const summarizeEvalRuns = vi.fn(async (chunk: readonly string[]) => {
      if (chunk.includes('agent_100')) throw new Error('chunk 2 503');
      return {
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: [
          {
            schema: 'eval-runs-list/v1' as const,
            agent: 'agent_000',
            notes: [],
            runs: [
              {
                run_id: 'r0',
                engine: 'agents-cli',
                state: 'COMPLETED',
                verdict: 'PASS',
                created_at: new Date().toISOString(),
                dataset: { id: 'smoke', name: 'smoke' },
                counts: { total: 2, passed: 2, failed: 0 },
              },
            ],
          },
        ],
      } as unknown as EvalRunSummaryDoc;
    });
    testHubClient = createFakeHubClient({ transport: 'http', summarizeEvalRuns });

    const { result } = renderHook(() => useAgentEvalRead(agents), { wrapper: qcWrapper });
    await waitFor(() => expect(result.current.evals.agent_000?.runs).toBe(1));
    expect(result.current.error?.message).toBe('chunk 2 503');
    expect(result.current.failedAgents).toHaveLength(50);
    expect(result.current.failedAgents).toContain('agent_100');
    expect(fleetEvalDocOf(qc, 'agent_000')).not.toBeNull();
    expect(fleetEvalDocOf(qc, 'agent_001')).toBe('unlisted');
    expect(fleetEvalDocOf(qc, 'agent_100')).toBeNull();
  });

  it('surfaces per-agent errors from a 200 summary without marking them unlisted', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const qcWrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>{children}</PlatformQueryProvider>
    );
    testHubClient = createFakeHubClient({
        transport: 'http',
        summarizeEvalRuns: async () =>
          ({
            schema: 'eval-runs-summary/v1' as const,
            errors: [{ agent: 'broken_bot', message: 'corrupt bundle' }],
            agents: [
              {
                schema: 'eval-runs-list/v1' as const,
                agent: 'alpha',
                notes: [],
                runs: [
                  {
                    run_id: 'r1',
                    engine: 'agents-cli',
                    state: 'COMPLETED',
                    verdict: 'PASS',
                    created_at: new Date().toISOString(),
                    dataset: { id: 'smoke', name: 'smoke' },
                    counts: { total: 2, passed: 2, failed: 0 },
                  },
                ],
              },
            ],
          }) as unknown as EvalRunSummaryDoc,
      });

    const { result } = renderHook(() => useAgentEvalRead(['alpha', 'broken_bot']), { wrapper: qcWrapper });
    await waitFor(() => expect(result.current.evals.alpha?.runs).toBe(1));
    expect(result.current.error?.message).toBe('corrupt bundle');
    expect(result.current.failedAgents).toEqual(['broken_bot']);
    expect(fleetEvalDocOf(qc, 'broken_bot')).toBeNull();
  });

  it('reads a summary once: a table mounted again over the same summary gets the same facts, and a new summary new ones', async () => {
    // The Undo of a deleted Agents section mounts its table again over the cached summary; it decoded every agent's
    // runs again at the press. The facts are read once per summary document now.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const qcWrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>{children}</PlatformQueryProvider>
    );
    let verdict = 'PASS';
    // `verdict` only makes the second summary a new document.
    const summarizeEvalRuns = vi.fn(async () =>
      ({
        schema: 'eval-runs-summary/v1' as const,
        errors: [],
        agents: [
          {
            schema: 'eval-runs-list/v1' as const,
            agent: 'alpha',
            notes: [],
            runs: [
              {
                run_id: 'r1',
                engine: 'agents-cli',
                state: 'COMPLETED',
                verdict,
                created_at: new Date().toISOString(),
                dataset: { id: 'smoke', name: 'smoke' },
                counts: { total: 2, passed: verdict === 'PASS' ? 2 : 0, failed: verdict === 'PASS' ? 0 : 2 },
              },
            ],
          },
        ],
      }) as unknown as EvalRunSummaryDoc,
    );
    testHubClient = createFakeHubClient({ transport: 'http', summarizeEvalRuns });
    const first = renderHook(() => useAgentEvalRead(['alpha']), { wrapper: qcWrapper });
    await waitFor(() => expect(first.result.current.evals.alpha?.runs).toBe(1));
    const facts = first.result.current.evals;
    first.unmount();
    const again = renderHook(() => useAgentEvalRead(['alpha']), { wrapper: qcWrapper });
    expect(again.result.current.evals).toBe(facts);
    expect(again.result.current.evals.alpha).toBe(facts.alpha);
    // A new summary (a refetch with other runs) is read anew.
    verdict = 'FAIL';
    await act(async () => {
      again.result.current.retry();
    });
    await waitFor(() => expect(again.result.current.evals).not.toBe(facts));
    expect(again.result.current.evals.alpha).not.toBe(facts.alpha);
    expect(again.result.current.evals.alpha?.runs).toBe(1);
  });
});
