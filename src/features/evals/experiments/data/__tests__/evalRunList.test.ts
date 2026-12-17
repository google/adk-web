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
import { listEvalRunsShared } from '../../../../../platform/evals/evalRunList.ts';
import type { EvalRunListDoc, HubClient } from '../../../../../hub/index.ts';

const doc = (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [] }) as unknown as EvalRunListDoc;

function fakeHub() {
  const calls: { agent: string; query: unknown; signal: AbortSignal; resolve: () => void; reject: (e: Error) => void }[] = [];
  const hub = {
    listEvalRuns: vi.fn(
      (agent: string, query: unknown, signal: AbortSignal) =>
        new Promise<EvalRunListDoc>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          calls.push({ agent, query, signal, resolve: () => resolve(doc(agent)), reject });
        }),
    ),
  };
  return { hub: hub as unknown as HubClient, calls, listEvalRuns: hub.listEvalRuns };
}

describe('listEvalRunsShared', () => {
  it('joins callers of the same agent and query, and splits other agents and queries', async () => {
    const { hub, calls, listEvalRuns } = fakeHub();
    const a = listEvalRunsShared(hub, 'a');
    const b = listEvalRunsShared(hub, 'a');
    listEvalRunsShared(hub, 'b');
    listEvalRunsShared(hub, 'a', { env: 'prod' });
    expect(listEvalRuns).toHaveBeenCalledTimes(3);
    calls[0].resolve();
    expect(await a).toBe(await b);
  });

  it('keeps no entry or failure once a read ends: the next call reads again', async () => {
    const { hub, calls, listEvalRuns } = fakeHub();
    const first = listEvalRunsShared(hub, 'a');
    calls[0].reject(new Error('boom'));
    await expect(first).rejects.toThrow('boom');
    const second = listEvalRunsShared(hub, 'a');
    expect(listEvalRuns).toHaveBeenCalledTimes(2);
    calls[1].resolve();
    await second;
    void listEvalRunsShared(hub, 'a');
    expect(listEvalRuns).toHaveBeenCalledTimes(3);
  });

  it('rejects an already aborted caller without reading', async () => {
    const { hub, listEvalRuns } = fakeHub();
    const controller = new AbortController();
    controller.abort();
    await expect(listEvalRunsShared(hub, 'a', undefined, controller.signal)).rejects.toBeDefined();
    expect(listEvalRuns).not.toHaveBeenCalled();
  });

  it('stops the read only when every caller has aborted', async () => {
    const { hub, calls } = fakeHub();
    const one = new AbortController();
    const two = new AbortController();
    const p1 = listEvalRunsShared(hub, 'a', undefined, one.signal);
    const p2 = listEvalRunsShared(hub, 'a', undefined, two.signal);
    one.abort();
    await expect(p1).rejects.toBeDefined();
    expect(calls[0].signal.aborted).toBe(false);
    two.abort();
    await expect(p2).rejects.toBeDefined();
    expect(calls[0].signal.aborted).toBe(true);
    // The aborted read is gone: a new caller starts its own.
    void listEvalRunsShared(hub, 'a');
    expect(calls).toHaveLength(2);
  });

  it('keeps reading for a caller with no signal when the others abort', async () => {
    const { hub, calls } = fakeHub();
    const one = new AbortController();
    const p1 = listEvalRunsShared(hub, 'a', undefined, one.signal);
    const p2 = listEvalRunsShared(hub, 'a');
    one.abort();
    await expect(p1).rejects.toBeDefined();
    expect(calls[0].signal.aborted).toBe(false);
    calls[0].resolve();
    await expect(p2).resolves.toBeTruthy();
  });
});
