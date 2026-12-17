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

import { describe, expect, it, vi } from 'vitest';
import { HttpHubClient } from '../HttpHubClient.ts';

function deferredResponse() {
  let resolve!: (value: Response) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const okJson = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('HttpHubClient in-flight GET coalescing', () => {
  it('coalesces concurrent identical GETs into one fetch call and fetches again after settlement', async () => {
    const first = deferredResponse();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(okJson(['app_v2']));

    const hub = new HttpHubClient('/api/v1', fetchImpl);
    const p1 = hub.listApps('my_agent');
    const p2 = hub.listApps('my_agent');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    first.resolve(okJson(['app_v1']));
    expect(await Promise.all([p1, p2])).toEqual([['app_v1'], ['app_v1']]);

    expect(await hub.listApps('my_agent')).toEqual(['app_v2']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('bypasses coalescing when refresh=1 is requested', async () => {
    const first = deferredResponse();
    const second = deferredResponse();
    const fetchImpl = vi.fn<typeof fetch>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const hub = new HttpHubClient('/api/v1', fetchImpl);
    const doc = { schema: 'eval-runs-list/v1', agent: 'my_agent', runs: [], notes: [] };
    const p1 = hub.listEvalRuns('my_agent', { refresh: true });
    const p2 = hub.listEvalRuns('my_agent', { refresh: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    first.resolve(okJson(doc));
    second.resolve(okJson(doc));
    await Promise.all([p1, p2]);
  });

  it('keeps shared fetch alive when one of multiple callers aborts', async () => {
    let seenSignal: AbortSignal | undefined;
    const gate = deferredResponse();
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      seenSignal = init?.signal ?? undefined;
      return gate.promise;
    });

    const hub = new HttpHubClient('/api/v1', fetchImpl);
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    const pA = hub.listApps('my_agent', ctrlA.signal);
    const pB = hub.listApps('my_agent', ctrlB.signal);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    ctrlA.abort(new DOMException('Caller A cancelled', 'AbortError'));
    await expect(pA).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(false);

    gate.resolve(okJson(['app']));
    expect(await pB).toEqual(['app']);
  });

  it('aborts the underlying fetch only once every caller aborts', async () => {
    let seenSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => {
      seenSignal = init?.signal ?? undefined;
      return new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    });

    const hub = new HttpHubClient('/api/v1', fetchImpl);
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    const pA = hub.listApps('my_agent', ctrlA.signal);
    const pB = hub.listApps('my_agent', ctrlB.signal);

    ctrlA.abort();
    await expect(pA).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(false);

    ctrlB.abort();
    await expect(pB).rejects.toThrow();
    expect(seenSignal?.aborted).toBe(true);
  });
});
