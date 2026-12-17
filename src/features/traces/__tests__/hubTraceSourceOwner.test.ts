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

// An extension's agent reads its traces through the row's own target and fleet, and a refusal keeps the hook's words.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HubError, clearAgentsListCache, readAgentsList, type AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { hubTraceSource } from '../data/hubTraceSource.ts';
import { TraceSourceError, type TraceSourceContext } from '../data/traceSource.ts';

const ctx = {} as TraceSourceContext;
const row = (agent: string, extra: Partial<AgentRow> = {}): AgentRow => ({ agent, target: 'cloud_run', state: 'live', stage: 'Dev', ...extra }) as AgentRow;
const EXT = row('elia', { target: 'fleetext', extension: 'fleetext', kind: 'agent', fleet: 'p/z/c/n', where: 'p/z/c/n' });
const LIST = { schema: 'trace-list/v1', agent: 'elia', env: 'dev', source: 'fleetext', traces: [] };

function source(rows: AgentRow[], listTraces = vi.fn(async () => LIST as never), getTrace = vi.fn(async () => ({}) as never)) {
  clearAgentsListCache();
  const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1', rows }) as never);
  const client = createFakeHubClient({ transport: 'http', listAgents, listTraces, getTrace });
  return { src: hubTraceSource(client, () => undefined)(ctx), listTraces, getTrace, client, listAgents };
}

afterEach(() => clearAgentsListCache());

describe('hubTraceSource for an extension’s agent', () => {
  it('lists with the row’s target and fleet, so the hub never asks core’s catalog', async () => {
    const { src, listTraces } = source([EXT]);
    await src.listTraces('elia', { env: 'dev' });
    expect(listTraces).toHaveBeenCalledWith('elia', expect.objectContaining({ env: 'dev', target: 'fleetext', fleet: 'p/z/c/n' }), undefined);
  });

  it('opens one run with the same target and fleet', async () => {
    const { src, getTrace } = source([EXT], undefined, vi.fn(async () => ({ schema_version: 'ATIF-v1.8', steps: [] }) as never));
    await src.getTrace('elia', 'ses_1', { env: 'dev' });
    expect(getTrace).toHaveBeenCalledWith('elia', 'ses_1', expect.objectContaining({ target: 'fleetext', fleet: 'p/z/c/n' }), undefined);
  });

  it('sends neither for an agent of core’s own', async () => {
    const { src, listTraces } = source([row('bot')]);
    await src.listTraces('bot', { env: 'dev' });
    const query = (listTraces.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(query).not.toHaveProperty('target');
    expect(query).not.toHaveProperty('fleet');
  });

  it('turns the hook’s refusal into a refused error with its own message', async () => {
    const refuse = vi.fn(async () => {
      throw new HubError('Private to its owner.', 403, 'forbidden');
    });
    const { src } = source([EXT], refuse as never);
    const err = await src.listTraces('elia', { env: 'dev' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TraceSourceError);
    expect(err).toMatchObject({ code: 'refused', message: 'Private to its owner.' });
  });

  it('keeps a missing run (404) as not found, never as a refusal', async () => {
    const missing = vi.fn(async () => {
      throw new HubError('no trajectory for ann', 404, 'not_found');
    });
    const { src } = source([EXT], undefined, missing as never);
    expect(await src.getTrace('elia', 'ses_1', { env: 'dev' })).toBeNull();
    const list = vi.fn(async () => {
      throw new HubError('not available', 404, 'not_found');
    });
    const { src: other } = source([EXT], list as never);
    await expect(other.listTraces('elia', { env: 'dev' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('uses the URL’s fleet and target for a finished run with no row, and reads no list', async () => {
    const { src, listTraces, getTrace, listAgents } = source([row('mine')], undefined, vi.fn(async () => ({ schema_version: 'ATIF-v1.8', steps: [] }) as never));
    const scope = { target: 'fleetext', fleet: 'p/z/c/n' };
    await src.listTraces('task-ab12', { env: 'dev', scope });
    await src.getTrace('task-ab12', 'ses_1', { env: 'dev', scope });
    expect(listTraces).toHaveBeenCalledWith('task-ab12', expect.objectContaining(scope), undefined);
    expect(getTrace).toHaveBeenCalledWith('task-ab12', 'ses_1', expect.objectContaining(scope), undefined);
    expect(listAgents).not.toHaveBeenCalled();
  });

  it('decides from the rows the page already holds, without another list read', async () => {
    const { src, client, listAgents, listTraces } = source([row('bot'), EXT]);
    await readAgentsList(client);
    listAgents.mockClear();
    await src.listTraces('bot', { env: 'dev' });
    await src.listTraces('elia', { env: 'dev' });
    expect(listAgents).not.toHaveBeenCalled();
    expect((listTraces.mock.calls[0] as unknown[])[1]).not.toHaveProperty('target');
    expect((listTraces.mock.calls[1] as unknown[])[1]).toMatchObject({ target: 'fleetext' });
  });

  it('takes the fleet of the scope when two fleets hold the agent', async () => {
    const other = { ...EXT, fleet: 'p/z/c/other', where: 'p/z/c/other' } as AgentRow;
    const { src, listTraces } = source([EXT, other]);
    await src.listTraces('elia', { env: 'dev', scope: { target: null, fleet: 'p/z/c/other' } });
    expect(listTraces).toHaveBeenCalledWith('elia', expect.objectContaining({ fleet: 'p/z/c/other' }), undefined);
  });
});
