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

// Routes 8b and 8c through the hub source: same query as route 8, a hub without them is "no outline", not an error.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HubError, clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { hubTraceSource } from '../data/hubTraceSource.ts';
import { TraceSourceError, type TraceSourceContext } from '../data/traceSource.ts';

const ctx = {} as TraceSourceContext;
const row = (agent: string): AgentRow => ({ agent, target: 'cloud_run', state: 'live', stage: 'Dev' }) as AgentRow;
const OUTLINE = { schema: 'trace-outline/v1', schema_version: 'ATIF-v2.0', session_id: 's', steps: [] };

function source(over: Record<string, unknown> = {}) {
  clearAgentsListCache();
  const getTraceOutline = vi.fn(async () => OUTLINE as never);
  const getTraceSteps = vi.fn(async () => ({ steps: [] }) as never);
  const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1', rows: [row('bot')] }) as never);
  const client = createFakeHubClient({ transport: 'http', listAgents, getTraceOutline, getTraceSteps, ...over });
  return { src: hubTraceSource(client, () => undefined)(ctx), getTraceOutline, getTraceSteps };
}
const failing = (status: number, code: string) =>
  vi.fn(async () => {
    throw new HubError('nope', status, code);
  });

afterEach(() => clearAgentsListCache());

describe('hubTraceSource outline and steps', () => {
  it('reads the outline with route 8’s query, ATIF 2.0 asked for, and the bundle’s trajectory when named', async () => {
    const { src, getTraceOutline } = source();
    expect(await src.getOutline!('bot', 's1', { env: 'dev', trajectory: 'kid' })).toBe(OUTLINE);
    expect(getTraceOutline).toHaveBeenCalledWith('bot', 's1', { env: 'dev', atif: '2', trajectory: 'kid' }, undefined);
  });

  it('reads a range of steps with the same query', async () => {
    const { src, getTraceSteps } = source();
    await src.getSteps!('bot', 's1', 101, 200, { env: 'dev' });
    expect(getTraceSteps).toHaveBeenCalledWith('bot', 's1', 101, 200, { env: 'dev', atif: '2' }, undefined);
  });

  it.each([404, 400])('answers null for a hub that says %i, so the whole document is read', async (status) => {
    const { src } = source({ getTraceOutline: failing(status, 'not_found') });
    expect(await src.getOutline!('bot', 's1', { env: 'dev' })).toBeNull();
  });

  it('keeps a refusal and a server failure as errors', async () => {
    expect(await source({ getTraceOutline: failing(403, 'forbidden') }).src.getOutline!('bot', 's1', { env: 'dev' }).catch((e: unknown) => e)).toBeInstanceOf(TraceSourceError);
    expect(await source({ getTraceOutline: failing(502, 'command_failed') }).src.getOutline!('bot', 's1', { env: 'dev' }).catch((e: unknown) => e)).toBeInstanceOf(HubError);
  });
});
