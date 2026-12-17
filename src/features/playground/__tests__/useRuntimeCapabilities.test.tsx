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

// Same-name local repos each have their own runtime entry; the page's `repo` picks it.
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActivityFeed, type ActivityFeed, type FeedSnapshot } from '../../../hub/activityStore.ts';
import { hubKeys } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import {
  PENDING_RUNTIME_POLL_DELAYS_MS,
  isLocalRuntimeSupported,
  useRuntimeCapabilities,
} from '../../../platform/shared/useRuntimeCapabilities.ts';

const runtime = (repo: string, reachable: boolean) => ({ agent: 'bot', repo, reachable, routes: reachable ? ['GET /debug/trace/{event_id}'] : [], harness: false, debug_trace: reachable });

let mockGetInfo: () => Promise<{ runtimes: Record<string, unknown>[] }> = () =>
  Promise.resolve({ runtimes: [runtime('/code/main', false), runtime('/code/wt', true)] });

const makeWrapper = (queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  const hub = createFakeHubClient({ getInfo: (() => mockGetInfo()) as never });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PlatformQueryProvider client={hub} queryClient={queryClient}>
      {children}
    </PlatformQueryProvider>
  );
  return { wrapper, client: queryClient };
};

afterEach(() => {
  vi.useRealTimers();
  setActivityFeed(undefined);
  mockGetInfo = () => Promise.resolve({ runtimes: [runtime('/code/main', false), runtime('/code/wt', true)] });
});

const capabilitiesFor = async (repo?: string) => {
  const { wrapper } = makeWrapper();
  const { result } = renderHook(() => useRuntimeCapabilities('bot', undefined, repo), { wrapper });
  await waitFor(() => expect(result.current.runtimeInfo).not.toBeNull());
  return result.current.runtimeInfo;
};

describe('useRuntimeCapabilities with same-name repos', () => {
  it('matches the runtime of the page repo', async () => {
    expect((await capabilitiesFor('/code/wt'))?.repo).toBe('/code/wt');
    expect((await capabilitiesFor('/code/main'))?.repo).toBe('/code/main');
  });
  it('takes the first entry of the name when the page has no repo', async () => {
    expect((await capabilitiesFor())?.repo).toBe('/code/main');
  });
});

describe('useRuntimeCapabilities pending deployed probe polling', () => {
  it('treats pending: true as loading and re-reads /info until settled', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      if (calls < 3) {
        return {
          runtimes: [{ agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false }],
        };
      }
      return {
        runtimes: [
          { agent: 'bot', env: 'prod', reachable: true, routes: ['GET /list-apps', 'POST /run_sse'], harness: false, debug_trace: false },
        ],
      };
    });

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRuntimeCapabilities('bot', 'prod'), { wrapper });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.pending).toBe(true);
    expect(result.current.pendingExhausted).toBe(false);
    expect(result.current.runtimeInfo?.reachable).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RUNTIME_POLL_DELAYS_MS[0] + PENDING_RUNTIME_POLL_DELAYS_MS[1] + 50);
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.pendingExhausted).toBe(false);
    expect(result.current.runtimeInfo?.reachable).toBe(true);
    expect(calls).toBe(3);

    // Stops polling once settled.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(calls).toBe(3);
  });

  it('bounds re-reads with ~10 s backoff and marks pendingExhausted when a deployed runtime stays pending', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      return {
        runtimes: [{ agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false }],
      };
    });

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRuntimeCapabilities('bot', 'prod'), { wrapper });

    const totalBudgetMs = PENDING_RUNTIME_POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    expect(totalBudgetMs).toBeGreaterThanOrEqual(10_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(totalBudgetMs + 10_000);
    });
    // Initial fetch + at most PENDING_RUNTIME_POLL_DELAYS_MS.length re-reads.
    expect(calls).toBe(1 + PENDING_RUNTIME_POLL_DELAYS_MS.length);
    expect(result.current.pending).toBe(true);
    expect(result.current.pendingExhausted).toBe(true);
  });

  it('counts failed /info refetches toward the polling budget so errors never poll forever', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          runtimes: [{ agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false }],
        };
      }
      throw new Error('hub temporarily unavailable');
    });

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRuntimeCapabilities('bot', 'prod'), { wrapper });

    const totalBudgetMs = PENDING_RUNTIME_POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(totalBudgetMs + 10_000);
    });
    expect(calls).toBe(1 + PENDING_RUNTIME_POLL_DELAYS_MS.length);
    expect(result.current.pendingExhausted).toBe(true);
  });

  it('resets pendingExhausted once pending clears so a later pending cycle polls again', async () => {
    vi.useFakeTimers();
    let mode: 'pending' | 'settled' = 'pending';
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      if (mode === 'pending') {
        return {
          runtimes: [{ agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false }],
        };
      }
      return {
        runtimes: [{ agent: 'bot', env: 'prod', reachable: true, routes: ['GET /list-apps'], harness: false, debug_trace: false }],
      };
    });

    const { wrapper, client } = makeWrapper();
    const { result } = renderHook(() => useRuntimeCapabilities('bot', 'prod'), { wrapper });

    const totalBudgetMs = PENDING_RUNTIME_POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(totalBudgetMs + 2_000);
    });
    expect(result.current.pendingExhausted).toBe(true);

    // Probe settles on an explicit re-read -> clears pendingExhausted.
    mode = 'settled';
    await act(async () => {
      await client.invalidateQueries({ queryKey: hubKeys.infoAll });
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.pendingExhausted).toBe(false);

    // A later pending cycle starts fresh (pendingExhausted=false) and polls again.
    const beforeSecondCycle = calls;
    mode = 'pending';
    await act(async () => {
      await client.invalidateQueries({ queryKey: hubKeys.infoAll });
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.pending).toBe(true);
    expect(result.current.pendingExhausted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RUNTIME_POLL_DELAYS_MS[0] + 50);
    });
    expect(calls).toBeGreaterThan(beforeSecondCycle + 1);
  });

  it('resets pendingExhausted on scope switch so each scope gets a fresh polling budget', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      return {
        runtimes: [
          { agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false },
          { agent: 'bot', env: 'staging', reachable: false, pending: true, routes: [], harness: false, debug_trace: false },
        ],
      };
    });

    const { wrapper } = makeWrapper();
    const { result, rerender } = renderHook(
      ({ env }: { env: string }) => useRuntimeCapabilities('bot', env),
      { wrapper, initialProps: { env: 'prod' } },
    );

    const totalBudgetMs = PENDING_RUNTIME_POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(totalBudgetMs + 2_000);
    });
    expect(result.current.pendingExhausted).toBe(true);
    const callsAfterProd = calls;

    // Switch to staging: exhaustion resets immediately and polls fresh.
    rerender({ env: 'staging' });
    expect(result.current.pending).toBe(true);
    expect(result.current.pendingExhausted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RUNTIME_POLL_DELAYS_MS[0] + 50);
    });
    expect(calls).toBeGreaterThan(callsAfterProd);

    // Switch back to prod: prod is no longer stuck in exhausted state either.
    const callsBeforeReturn = calls;
    rerender({ env: 'prod' });
    expect(result.current.pending).toBe(true);
    expect(result.current.pendingExhausted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PENDING_RUNTIME_POLL_DELAYS_MS[0] + 50);
    });
    expect(calls).toBeGreaterThan(callsBeforeReturn);
  });

  it('fails closed on debug trace capabilities for reachable multi-language runtimes and unreachable local runtimes', async () => {
    mockGetInfo = vi.fn(async () => ({
      runtimes: [
        { agent: 'go_bot', reachable: true, routes: [], harness: false, debug_trace: false, local_traces: false },
        { agent: 'py_bot', reachable: true, routes: [], harness: false, debug_trace: false, local_traces: true },
        { agent: 'legacy_reachable', reachable: true, routes: ['GET /list-apps'], harness: false, debug_trace: false },
        { agent: 'asleep_bot', reachable: false, routes: [], harness: false, debug_trace: false },
      ],
    }));

    const { wrapper } = makeWrapper();
    const goHook = renderHook(() => useRuntimeCapabilities('go_bot'), { wrapper });
    await waitFor(() => expect(goHook.result.current.runtimeInfo).not.toBeNull());
    expect(goHook.result.current.sessionTrace).toBe(false);
    expect(goHook.result.current.eventTrace).toBe(false);
    expect(goHook.result.current.localTraces).toBe(false);

    const pyHook = renderHook(() => useRuntimeCapabilities('py_bot'), { wrapper });
    await waitFor(() => expect(pyHook.result.current.runtimeInfo).not.toBeNull());
    expect(pyHook.result.current.localTraces).toBe(true);

    const legacyHook = renderHook(() => useRuntimeCapabilities('legacy_reachable'), { wrapper });
    await waitFor(() => expect(legacyHook.result.current.runtimeInfo).not.toBeNull());
    expect(legacyHook.result.current.localTraces).toBe(true);

    const asleepHook = renderHook(() => useRuntimeCapabilities('asleep_bot'), { wrapper });
    await waitFor(() => expect(asleepHook.result.current.runtimeInfo).not.toBeNull());
    expect(asleepHook.result.current.sessionTrace).toBe(false);
    expect(asleepHook.result.current.eventTrace).toBe(false);
    expect(asleepHook.result.current.localTraces).toBe(false);
  });

  it('skips pending /info timer polling while SSE activity feed state is live', async () => {
    vi.useFakeTimers();
    let calls = 0;
    mockGetInfo = vi.fn(async () => {
      calls += 1;
      return {
        runtimes: [{ agent: 'bot', env: 'prod', reachable: false, pending: true, routes: [], harness: false, debug_trace: false }],
      };
    });

    let snap: FeedSnapshot = { state: 'live', rows: [], focus: null, frozen: new Map(), invalidated: null };
    const listeners = new Set<() => void>();
    const fakeFeed: ActivityFeed = {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      getSnapshot: () => snap,
      start: () => () => undefined,
    };
    setActivityFeed(fakeFeed);

    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useRuntimeCapabilities('bot', 'prod'), { wrapper });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(calls).toBe(1);
    expect(result.current.pending).toBe(true);

    // No background timer polling while SSE stream is live.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(calls).toBe(1);

    // Falling back off live re-enables bounded polling.
    await act(async () => {
      snap = { ...snap, state: 'reconnecting' };
      listeners.forEach((l) => l());
      await vi.advanceTimersByTimeAsync(PENDING_RUNTIME_POLL_DELAYS_MS[0] + 50);
    });
    expect(calls).toBeGreaterThan(1);
  });

  it('reports localRuntimeSupported and language when local_runtime_supported is false', async () => {
    mockGetInfo = vi.fn(async () => ({
      runtimes: [
        {
          agent: 'ts_bot',
          repo: '/ws/ts_bot',
          reachable: false,
          routes: [],
          harness: false,
          debug_trace: false,
          language: 'typescript',
          local_runtime_supported: false,
        },
        {
          agent: 'py_bot',
          repo: '/ws/py_bot',
          reachable: false,
          routes: [],
          harness: false,
          debug_trace: false,
          language: 'python',
          local_runtime_supported: true,
        },
      ],
    }));

    const { wrapper } = makeWrapper();
    const tsHook = renderHook(() => useRuntimeCapabilities('ts_bot'), { wrapper });
    await waitFor(() => expect(tsHook.result.current.runtimeInfo).not.toBeNull());
    expect(tsHook.result.current.localRuntimeSupported).toBe(false);
    expect(tsHook.result.current.language).toBe('typescript');
    expect(tsHook.result.current.sessionTrace).toBe(false);
    expect(tsHook.result.current.eventTrace).toBe(false);
    expect(tsHook.result.current.localTraces).toBe(false);

    expect(
      isLocalRuntimeSupported(
        [
          {
            agent: 'ts_bot',
            reachable: false,
            routes: [],
            harness: false,
            debug_trace: false,
            language: 'typescript',
            local_runtime_supported: false,
          },
        ],
        'ts_bot',
      ),
    ).toBe(false);
    expect(isLocalRuntimeSupported(undefined, 'ts_bot')).toBe(true);

    const pyHook = renderHook(() => useRuntimeCapabilities('py_bot'), { wrapper });
    await waitFor(() => expect(pyHook.result.current.runtimeInfo).not.toBeNull());
    expect(pyHook.result.current.localRuntimeSupported).toBe(true);
    expect(pyHook.result.current.language).toBe('python');
  });

  it.each(['java', 'kotlin', 'typescript'] as const)(
    'treats %s local runtimes with local_runtime_supported: true at Go parity (no localTraces)',
    async (language) => {
      mockGetInfo = vi.fn(async () => ({
        runtimes: [
          {
            agent: `${language}_bot`,
            repo: `/ws/${language}_bot`,
            reachable: true,
            routes: ['GET /list-apps', 'POST /run_sse'],
            harness: false,
            debug_trace: false,
            local_traces: false,
            language,
            local_runtime_supported: true,
          },
        ],
      }));

      const { wrapper } = makeWrapper();
      const hook = renderHook(() => useRuntimeCapabilities(`${language}_bot`), { wrapper });
      await waitFor(() => expect(hook.result.current.runtimeInfo).not.toBeNull());
      expect(hook.result.current.localRuntimeSupported).toBe(true);
      expect(hook.result.current.language).toBe(language);
      expect(hook.result.current.localTraces).toBe(false);
    },
  );
});
