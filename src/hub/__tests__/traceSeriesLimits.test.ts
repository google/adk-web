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

// Trace series are the one read a page fans out by the dozen (a card per agent and window), so the client holds them to a
// few in flight, and a 429 from the front end (it has no room for another request) pauses them instead of being
// retried in a burst.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpHubClient, TRACE_SERIES_MAX_IN_FLIGHT, RATE_LIMIT_BACKOFF_MS, RETRY_AFTER_MAX_MS } from '../index.ts';

const SERIES = (agent: string) => ({ schema: 'trace-series/v1', agent, env: 'dev', buckets: [] });
const ok = (agent: string) => new Response(JSON.stringify(SERIES(agent)), { status: 200, headers: { 'Content-Type': 'application/json' } });
const limited = (headers: Record<string, string> = {}) =>
  new Response('Too many requests', { status: 429, headers: { 'Content-Type': 'text/plain', ...headers } });

/** A fetch whose calls the test answers one by one, in the order they were made. */
function manualFetch() {
  const calls: { url: string; answer: (r: Response) => void; signal?: AbortSignal | null }[] = [];
  const fetchImpl = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    return new Promise<Response>((resolve) => calls.push({ url: String(url), answer: resolve, signal: init?.signal }));
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch, spy: fetchImpl };
}
const agentOf = (url: string) => decodeURIComponent(url.split('/agents/')[1].split('/')[0]);
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('trace series reads', () => {
  it('keeps at most the cap in flight, starting the next as one finishes', async () => {
    const { calls, fetchImpl, spy } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const reads = Array.from({ length: 10 }, (_, i) => client.getTraceSeries(`a${i}`, { env: 'dev' }));
    await flush();
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT);

    calls[0].answer(ok('a0'));
    await flush();
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT + 1);
    expect(agentOf(calls[TRACE_SERIES_MAX_IN_FLIGHT].url)).toBe(`a${TRACE_SERIES_MAX_IN_FLIGHT}`);

    // The rest go through, never more than the cap at once.
    for (let i = 1; i < 10; i++) {
      while (calls.length <= i) await flush();
      calls[i].answer(ok(`a${i}`));
      await flush();
      expect(spy.mock.calls.length - (i + 1)).toBeLessThanOrEqual(TRACE_SERIES_MAX_IN_FLIGHT);
    }
    await expect(Promise.all(reads)).resolves.toHaveLength(10);
  });

  it('leaves other reads alone: an eval summary is not queued behind series', async () => {
    const { calls, fetchImpl, spy } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    for (let i = 0; i < 8; i++) void client.getTraceSeries(`a${i}`, { env: 'dev' });
    void client.summarizeEvalRuns(['a0']);
    await flush();
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT + 1);
    expect(calls.filter((c) => c.url.includes('/evals/summary'))).toHaveLength(1);
  });

  it('on a 429 fails that read, starts no other until the pause is over, and does not retry it', async () => {
    const { calls, fetchImpl, spy } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const first = client.getTraceSeries('a0', { env: 'dev' });
    const rest = Array.from({ length: 6 }, (_, i) => client.getTraceSeries(`b${i}`, { env: 'dev' }));
    void rest.map((r) => r.catch(() => undefined));
    await flush();
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT);

    calls[0].answer(limited());
    await expect(first).rejects.toMatchObject({ status: 429, details: { retry_after_ms: RATE_LIMIT_BACKOFF_MS } });
    // The three others in flight finish; nothing new starts while the hub is asked to wait.
    for (const c of calls.slice(1, TRACE_SERIES_MAX_IN_FLIGHT)) c.answer(ok(agentOf(c.url)));
    await flush();
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_BACKOFF_MS - 1);
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT);

    await vi.advanceTimersByTimeAsync(2);
    expect(spy.mock.calls.length).toBeGreaterThan(TRACE_SERIES_MAX_IN_FLIGHT);
    // The 429'd read itself was never asked for again.
    expect(calls.filter((c) => agentOf(c.url) === 'a0')).toHaveLength(1);
  });

  it("waits as long as the front end says (Retry-After, in seconds)", async () => {
    const { calls, fetchImpl, spy } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const a = client.getTraceSeries('a', { env: 'dev' });
    void client.getTraceSeries('b', { env: 'dev' }).catch(() => undefined);
    await flush();
    calls[0].answer(limited({ 'Retry-After': '12' }));
    await expect(a).rejects.toMatchObject({ details: { retry_after_ms: 12000 } });
    calls[1].answer(ok('b'));
    await flush();
    void client.getTraceSeries('c', { env: 'dev' }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(11999);
    expect(spy).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('never pauses longer than the ceiling, however long the front end asks', async () => {
    const { calls, fetchImpl } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const a = client.getTraceSeries('a', { env: 'dev' });
    await flush();
    calls[0].answer(limited({ 'Retry-After': '86400' }));
    await expect(a).rejects.toMatchObject({ details: { retry_after_ms: RETRY_AFTER_MAX_MS } });
    expect(RETRY_AFTER_MAX_MS).toBe(60_000);
  });

  it('drops a queued read whose caller gave up, without asking the hub', async () => {
    const { calls, fetchImpl, spy } = manualFetch();
    const client = new HttpHubClient('/api/v1', fetchImpl);
    for (let i = 0; i < TRACE_SERIES_MAX_IN_FLIGHT; i++) void client.getTraceSeries(`a${i}`, { env: 'dev' });
    const gone = new AbortController();
    const queued = client.getTraceSeries('late', { env: 'dev' }, gone.signal);
    void queued.catch(() => undefined);
    await flush();
    gone.abort();
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    calls[0].answer(ok('a0'));
    await flush();
    expect(spy).toHaveBeenCalledTimes(TRACE_SERIES_MAX_IN_FLIGHT);
  });
});
