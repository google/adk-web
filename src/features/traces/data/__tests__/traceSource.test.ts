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

// The trace source adapter: routes 7 and 8 behind one lane-local adapter. The list is built from
// `trace-list/v1` summary rows; a trajectory loads only when a run opens. Rows and trajectories agree.
import { afterEach, describe, expect, it } from 'vitest';
import { createFixtureHubClient } from '../../../../hub/index.ts';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/index.ts';
import { agentEnvironments } from '../../../../hub/fixtureEnvironments.ts';
import { archetypeById, registerArchetype } from '../../../../archetypes/registry.ts';
import goldenClaude from '../../atif/__tests__/golden/claude_session.atif.json';
import { analyze } from '../../atif/analyze.ts';
import { ingestFor } from '../../registry.ts';
import { fixturesFor } from '../../fixtures/index.ts';
import type { TraceIngest } from '../../list/sampleRuns.ts';
import { loadListRun } from '../../run/TracesRoute.tsx';
import { TRACE_LIST_SCHEMA, traceListItem, traceListRow, type TraceListRow } from '../traceList.ts';
import { defaultTraceSourceContext, fixtureTraceSource, platformTraceSources, seenTraceRow, setTraceSourceFactory, traceSourceFor } from '../traceSource.ts';

const ingestMap = (app: string): TraceIngest =>
  Object.fromEntries(fixturesFor(app).flatMap((f) => (f.format === 'atif' ? [] : [[f.format, ingestFor(app, f.format)!]]))) as TraceIngest;

const hub = createFixtureHubClient();

const ctxFor = (app: string) => defaultTraceSourceContext(app, ingestMap(app));

/** The route table's proposed fields, plus the schema's envelope. */
const REQUIRED: (keyof TraceListRow)[] = ['id', 'start', 'duration_ms', 'status', 'source'];

let undo: (() => void) | null = null;
afterEach(() => {
  undo?.();
  undo = null;
});

describe('fixture trace source: route 7', () => {
  it('answers trace-list/v1: required fields on every row, newest first', async () => {
    const list = await traceSourceFor(hub, ctxFor('order_workflow')).listTraces('order_workflow', { env: 'prod' });
    expect(list).toMatchObject({ schema: TRACE_LIST_SCHEMA, agent: 'order_workflow', env: 'prod', notes: [] });
    expect(list.rows.length).toBeGreaterThan(0);
    for (const row of list.rows) {
      for (const key of REQUIRED) expect(row[key], `${row.id}.${key}`).toBeDefined();
      expect(Number.isFinite(Date.parse(row.start))).toBe(true);
      expect(['succeeded', 'failed', 'waiting', 'running']).toContain(row.status);
      expect(row.source).toBe(list.source);
    }
    const starts = list.rows.map((r) => Date.parse(r.start));
    expect(starts).toEqual([...starts].sort((a, b) => b - a));
  });

  it('rejects an environment the agent does not have', async () => {
    await expect(traceSourceFor(hub, ctxFor('order_workflow')).listTraces('order_workflow', { env: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('fixture trace source: route 8', () => {
  it('opens the trajectory a row summarizes, with the same numbers', async () => {
    const source = traceSourceFor(hub, ctxFor('llm_assistant'));
    const list = await source.listTraces('llm_assistant', { env: 'prod' });
    for (const row of list.rows.slice(0, 6)) {
      const raw = await source.getTrace('llm_assistant', row.id);
      const result = analyze(raw);
      expect(result.ok, row.id).toBe(true);
      if (!result.ok) continue;
      const again = traceListRow(row.id, result.model, { source: row.source, startedAt: Date.parse(row.start), redacted: row.ask === null });
      expect(again).toEqual(row);
    }
    expect(await source.getTrace('llm_assistant', 'nope')).toBeNull();
  });

  it('remembers the row for the run page: same source, env and start', async () => {
    const env = ctxFor('order_workflow').envs.at(-1)!.id;
    const list = await traceSourceFor(hub, ctxFor('order_workflow')).listTraces('order_workflow', { env });
    const row = list.rows[1];
    expect(seenTraceRow('order_workflow', row.id)).toEqual({ row, env });
    const loaded = await loadListRun(hub, 'order_workflow', row.id, ingestMap('order_workflow'));
    expect(loaded?.ref).toMatchObject({ runId: row.id, source: row.source, env, startedAt: Date.parse(row.start) });
    expect(loaded?.model.summary.steps).toBe(row.total_steps);
  });
});

describe('platform sources (Substrate trajectories open in the native view, #4)', () => {
  const withSubstrateFixture = async <T,>(fn: () => Promise<T>): Promise<T> => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: {
            traceFixtures: {
              runs: { pr_reviewer: [{ file: 'claude_session.jsonl', format: 'claude-jsonl' }] },
              load: async (file) => (file === 'claude_session.jsonl' ? JSON.stringify(goldenClaude) : null),
            },
          },
          ingest: {
            'claude-jsonl': () => goldenClaude as never,
          },
        });
    try {
      return await fn();
    } finally {
      unregister?.();
    }
  };

  it.skipIf(!HAS_OPTIONAL_MODULES)('lists a declared platform source on its own, with its rows summarized from its documents', () =>
    withSubstrateFixture(async () => {
      const app = 'pr_reviewer';
      const [substrate] = platformTraceSources(app);
      expect(substrate).toBeDefined();
      const source = traceSourceFor(hub, ctxFor(app));
      const list = await source.listTraces(app, { env: 'prod', source: substrate.id });
      expect(list.source).toBe(substrate.id);
      expect(list.rows.length).toBe(fixturesFor(app).length);
      for (const row of list.rows) {
        expect(row.source).toBe(substrate.id);
        expect(row.attrs?.actor).toMatch(/^u-[0-9a-f]{12}$/);
        expect(row.total_steps).toBeGreaterThan(0);
      }
      // Driver captures (claude-jsonl, adk-session, agy-acp) come back from route 8 as ATIF.
      const raw = await source.getTrace(app, list.rows[0].id);
      expect(analyze(raw).ok).toBe(true);
      const loaded = await loadListRun(hub, app, list.rows[0].id, ingestMap(app));
      expect(loaded?.ref).toMatchObject({ source: substrate.id, attrs: list.rows[0].attrs });
    }));

  it.skipIf(!HAS_OPTIONAL_MODULES)('opens a platform run from a link with no listing first', () =>
    withSubstrateFixture(async () => {
      const app = 'pr_reviewer';
      const [substrate] = platformTraceSources(app);
      const ref = (await substrate.list(app, 'prod'))[0];
      const fresh = fixtureTraceSource(ctxFor(app));
      expect(analyze(await fresh.getTrace(app, ref.runId)).ok).toBe(true);
    }));

  it('rejects a source the agent does not declare', async () => {
    await expect(traceSourceFor(hub, ctxFor('order_workflow')).listTraces('order_workflow', { env: 'prod', source: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the transport is pluggable (#24 is open)', () => {
  it('routes every list and open through the installed factory', async () => {
    const row: TraceListRow = { id: 'r-1', start: '2026-11-01T10:00:00Z', duration_ms: 1200, status: 'failed', source: 'gcs', failure: { tool: 'lookup', message: 'Error: 503', step: 2 } };
    const calls: string[] = [];
    undo = setTraceSourceFactory(() => ({
      listTraces: async (agent, q) => {
        calls.push(`list ${agent} ${q.env}`);
        return { schema: TRACE_LIST_SCHEMA, agent, env: q.env, source: 'gcs', rows: [row], notes: [] };
      },
      getTrace: async (agent, id) => {
        calls.push(`get ${agent} ${id}`);
        return null;
      },
    }));
    const source = traceSourceFor(hub, ctxFor('order_workflow'));
    const list = await source.listTraces('order_workflow', { env: 'prod' });
    expect(await source.getTrace('order_workflow', 'r-1')).toBeNull();
    expect(calls).toEqual(['list order_workflow prod', 'get order_workflow r-1']);
    // A row needs nothing but itself to draw.
    const item = traceListItem('order_workflow', list.rows[0], list.env);
    expect(item).toMatchObject({ outcome: 'failed', ask: null, firstTool: '', failure: row.failure, ref: { runId: 'r-1', source: 'gcs', env: 'prod', startedAt: Date.parse(row.start) } });
  });

  it('stands in for every environment the fleet declares', () => {
    const envs = agentEnvironments({ app: 'order_workflow', deployments: [], deployedRevision: null });
    expect(ctxFor('order_workflow').envs.map((e) => e.id)).toEqual(envs.map((e) => e.id));
  });
});
