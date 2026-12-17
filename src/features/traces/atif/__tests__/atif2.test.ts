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

// ATIF 2.0 (RFC 0004 at harbor d618a64) is read through the same front door as 1.x: analyze() takes a Trajectory or a
// TrajectoryBundle and returns the model the viewer already reads. The CLI's goldens come in pairs (the 1.8 document
// and the 2.0 one made from it), so the check is parity: both read to the same steps, calls, metrics and ADK facts.
import { describe, expect, it } from 'vitest';
import { analyze, parseAtif } from '../analyze.ts';
import { buildTrajectory } from '../../trajectory/model.ts';
import { problemOf } from '../../trajectory/stepFacts.ts';
import { contextGroupOf } from '../../trajectory/stepViewsModel.ts';
import { stepActors } from '../../run/traceRunModel.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import fullV1 from './atif2/full_session.atif.json?raw';
import fullV2 from './atif2/full_session.atif2.json?raw';
import workflowV1 from './atif2/workflow.atif.json?raw';
import workflowV2 from './atif2/workflow.atif2.json?raw';
import toolErrV1 from './atif2/langchain_tool_error.atif.json?raw';
import toolErrV2 from './atif2/langchain_tool_error.atif2.json?raw';
import bundleV2 from './atif2/agent_tool_otel.atif2.json?raw';
import rfcSession from './atif2/rfc_session.atif2.json?raw';
import rfcBundle from './atif2/rfc_bundle.atif2.json?raw';
import cloudTrace from './versions/cloud_trace_v1_8.atif.json?raw';
import harborV17 from './versions/harbor_trial_v1_7.atif.json?raw';

const read = (text: string, opts?: { trajectory?: string }): AtifModel => {
  const r = analyze(text, opts);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};

const facts = (m: AtifModel) => ({
  steps: m.steps.map((s) => ({
    kind: s.kind,
    source: s.source,
    message: s.message,
    reasoning: s.reasoning,
    model: s.model,
    error: s.error,
    metrics: s.metrics,
    calls: s.calls.map((c) => ({ id: c.id, name: c.name, args: c.args, result: c.result, error: c.error })),
    adk: Object.fromEntries(['invocation_id', 'node', 'node_path', 'node_run', 'route', 'request', 'span', 'duration_ms', 'transfer'].map((k) => [k, s.extra?.[k]])),
    // A 2.0 step ends with its last action (RFC R2) and a user step has a time, so only an agent step's start is compared.
    start: s.source === 'agent' && s.extra?.started_at ? Date.parse(String(s.extra.started_at)) : null,
  })),
  tools: m.tools,
  errors: m.errors,
  turns: m.turns.map((t) => [t.ask, t.ended, t.tokens, t.errors]),
  tokens: [m.summary.tokens, m.summary.prompt, m.summary.completion, m.summary.cached, m.summary.calls, m.summary.agentName, m.summary.model, m.summary.sessionId],
  shared: (m.raw.extra as Record<string, unknown> | null)?.request_shared,
});

describe('a 2.0 trajectory reads like the 1.8 document it was made from', () => {
  it.each([
    ['full_session', fullV1, fullV2],
    ['workflow', workflowV1, workflowV2],
    ['langchain_tool_error', toolErrV1, toolErrV2],
  ])('%s', (_name, v1, v2) => {
    const a = read(v1);
    const b = read(v2);
    expect(facts(b)).toEqual(facts(a));
    // 1.x stamps the model call's end, 2.0 the step's, which waits for its actions.
    b.steps.forEach((s, i) => expect(Math.abs((s.ts ?? 0) - (a.steps[i].ts ?? 0))).toBeLessThan(50));
    expect(b.summary.schema).toBe('ATIF-v2.0');
    expect(b.summary.cost).toBe(a.summary.cost);
  });

  it('draws the same rows in the tree', () => {
    for (const [v1, v2] of [[fullV1, fullV2], [workflowV1, workflowV2]]) {
      const rows = (m: AtifModel) => buildTrajectory(m).rows.map((r) => [r.id, r.kind, r.name, r.parent, r.error]);
      expect(rows(read(v2))).toEqual(rows(read(v1)));
    }
  });

  it('keeps the tool error and stop reason', () => {
    const m = read(toolErrV2);
    expect(m.errors.length).toBeGreaterThan(0);
    expect(m.steps.some((s) => s.extra?.stop_reason === 'tool_use')).toBe(true);
    expect(m.steps.some((s) => s.extra?.finish_reason === 'tools')).toBe(true);
  });

  it('reads the version as the format', () => {
    expect(read(fullV2).format).toEqual({ kind: 'atif2', version: 'ATIF-v2.0' });
    expect(read(fullV2).version).toBe('current');
  });
});

describe('the RFC examples', () => {
  it('a trajectory: reasoning, text, an action with its output, cached tokens and cost', () => {
    const m = read(rfcSession);
    expect(m.steps).toHaveLength(3);
    const step = m.steps[1];
    expect(step.reasoning).toBe("I'll run pytest on test_auth.py.");
    expect(step.message).toBe('Running pytest now.');
    expect(m.summary.model).toBe('claude-sonnet-4-5');
    expect(step.calls).toHaveLength(1);
    expect(step.calls[0]).toMatchObject({ id: 'toolu_01', name: 'Bash', result: '1 passed in 0.12s', error: false, kind: 'run' });
    expect(step.metrics).toMatchObject({ prompt: 1200, completion: 45, cached: 1000, cost: 0.0015 });
    expect(m.summary).toMatchObject({ agentName: 'claude-code', agentVersion: '2.0.15', sessionId: 'sess-1' });
    expect(m.bundle).toBeUndefined();
  });

  it('a bundle: the root trajectory renders, a retry is listed but not a child of an action', () => {
    const m = read(rfcBundle);
    expect(m.steps).toHaveLength(3);
    expect(m.bundle?.current).toBe('traj-1');
    expect(m.bundle?.trajectories.map((t) => t.id)).toEqual(['traj-1', 'traj-1#retry-1']);
    expect(m.bundle?.children.size).toBe(0);
  });
});

describe('a bundle with an AgentTool child', () => {
  it('opens the root, and the parent action links to the child', () => {
    const m = read(bundleV2);
    expect(m.summary.agentName).toBe('coordinator');
    expect(m.bundle?.current).toBe('sess-agent_tool');
    expect(m.bundle?.parent).toBeNull();
    const call = m.steps[1].calls[0];
    expect(call).toMatchObject({ id: '497b4f5b22cd4a9c', name: 'researcher', result: 'child answer' });
    expect(m.bundle?.children.get(call.id)).toEqual({ trajectoryId: '710bbd53-330b-4f3a-9da3-efe250437907', agentName: 'researcher' });
  });

  it('opens a child by id, with the way back to its parent action', () => {
    const m = read(bundleV2, { trajectory: '710bbd53-330b-4f3a-9da3-efe250437907' });
    expect(m.summary.agentName).toBe('researcher');
    expect(m.steps.map((s) => s.message)).toEqual(['find it', 'child answer']);
    expect(m.bundle?.parent).toEqual({ trajectoryId: 'sess-agent_tool', actionId: '497b4f5b22cd4a9c', agentName: 'coordinator', ask: 'go' });
    expect(m.bundle?.children.size).toBe(0);
    // The child's own request tables, not the root's.
    expect(JSON.stringify(m.raw.extra)).toContain('sce6bae520bddb03a');
    expect(JSON.stringify(m.raw.extra)).not.toContain('s6717dcf9c54e629e');
  });

  it('says so when the trajectory is not in the bundle', () => {
    const r = analyze(bundleV2, { trajectory: 'nope' });
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error).toContain('nope');
  });
});

describe('bundle details', () => {
  it('keys children by action id in a Map, so `constructor` and `__proto__` are ids like any other', () => {
    const doc = JSON.parse(bundleV2) as { trajectories: { steps: { actions?: { action_id: string; canonical?: { subagent: { trajectory_id: string } } }[] }[]; parent_action_id?: string }[] };
    const [root, child] = doc.trajectories;
    for (const id of ['__proto__', 'constructor']) {
      root.steps[1].actions![0].action_id = id;
      child.parent_action_id = id;
      const m = read(JSON.stringify(doc));
      expect([...m.bundle!.children.keys()]).toEqual([id]);
      expect(m.steps[1].calls[0].id).toBe(id);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('sums the bundle for the root header: every trajectory, native steps only', () => {
    const m = read(bundleV2);
    expect(m.bundle?.totals).toEqual({ tokens: 36, cost: 0 });
    expect(read(bundleV2, { trajectory: '710bbd53-330b-4f3a-9da3-efe250437907' }).bundle?.totals).toEqual({ tokens: 36, cost: 0 });
  });

  it('keeps a content part that has no type but has data', () => {
    const doc = { schema_version: 'ATIF-v2.0', schema_kind: 'trajectory', session_id: 's', trajectory_id: 't', agent: { name: 'a' }, steps: [{ step_id: 1, source: 'agent', content: [{ data: { ok: true } }] }] };
    expect(read(JSON.stringify(doc)).steps[0].message).toContain('"ok": true');
  });
});

describe('what is not read', () => {
  it('rejects a 2.0 document that is not a trajectory or bundle, and another major', () => {
    expect(parseAtif({ schema_version: 'ATIF-v2.0', schema_kind: 'event' }).ok).toBe(false);
    expect(parseAtif({ schema_version: 'ATIF-v2.0', schema_kind: 'bundle', trajectories: [] }).ok).toBe(false);
    expect(parseAtif({ schema_version: 'ATIF-v3.0', steps: [{ source: 'user' }] }).ok).toBe(false);
  });

  it('reads a later 2.x minor best effort', () => {
    const doc = JSON.parse(rfcSession) as Record<string, unknown>;
    const m = read(JSON.stringify({ ...doc, schema_version: 'ATIF-v2.1' }));
    expect(m.version).toBe('newer_minor');
  });

  it('survives a step with no content, an action with no output and a part it does not know', () => {
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's',
      trajectory_id: 't',
      agent: { name: 'a' },
      steps: [
        { step_id: 1, source: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image', source: { media_type: 'image/png', uri: 'img/a.png' } }] },
        { step_id: 2, source: 'agent', content: [{ type: 'action', action_id: 'x' }], actions: [{ action_id: 'x', name: 'go' }], error: 'boom' },
        { step_id: 3, source: 'agent' },
      ],
    };
    const m = read(JSON.stringify(doc));
    expect(m.steps[0].message).toContain('hi');
    expect(m.steps[0].media?.[0]).toMatchObject({ type: 'image', mediaType: 'image/png', path: 'img/a.png' });
    expect(m.steps[1].calls[0]).toMatchObject({ id: 'x', name: 'go', result: null });
    expect(m.steps[1].extra?.error).toBe('boom');
  });

  it('reads RFC 0004 ErrorInfo objects on steps and actions', () => {
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's',
      trajectory_id: 't',
      agent: { name: 'a' },
      steps: [
        {
          step_id: 1,
          source: 'agent',
          content: [{ type: 'action', action_id: 'a1' }],
          actions: [
            {
              action_id: 'a1',
              name: 'fetch',
              error: { code: 'TIMEOUT', message: 'upstream timed out' },
            },
          ],
          error: { code: 'RATE_LIMIT', message: '429' },
          stop_reason: 'errored',
        },
      ],
    };
    const m = read(JSON.stringify(doc));
    expect(m.steps[0].error).toBe(true);
    expect(m.steps[0].extra?.error).toBe('RATE_LIMIT: 429');
    expect(m.steps[0].calls[0].error).toBe(true);
    expect(m.steps[0].calls[0].result).toBe('TIMEOUT: upstream timed out');
  });

  it('maps native ATIF 2.0 step.agent_name to step.extra.author, stepActors, and multiAgent without poisoning user steps', () => {
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's-multi',
      trajectory_id: 't-multi',
      agent: { name: 'coordinator' },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Check weather and book' }],
          extensions: { 'com.google.agent-eval': { author: 'user', invocation_id: 'inv-1' } },
        },
        { step_id: 2, source: 'agent', agent_name: 'weather_agent', content: [{ type: 'text', text: '18C in Paris.' }] },
        { step_id: 3, source: 'agent', agent_name: 'booking_agent', content: [{ type: 'text', text: 'Booked.' }] },
      ],
    };
    const m = read(JSON.stringify(doc));
    expect(m.steps[0].extra?.invocation_id).toBe('inv-1');
    expect(m.steps[1].extra?.author).toBe('weather_agent');
    expect(m.steps[2].extra?.author).toBe('booking_agent');
    expect(stepActors(m, 'coordinator')).toEqual(['coordinator', 'weather_agent', 'booking_agent']);
    const traj = buildTrajectory(m);
    expect(traj.multiAgent).toBe(true);
  });

  it('projects extensions["com.google.agent-eval"] onto AtifRaw (with com.google.adk precedence) and skips synthetic observations', () => {
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's-eval',
      trajectory_id: 'eval:run-1:paris:0',
      agent: {
        name: 'weather_agent',
        version: 'def:1234',
        model: { name: 'gemini-2.5-flash' },
        extensions: { 'com.google.agent-eval': { agents: [{ name: 'weather_agent' }] } },
      },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Weather in Paris?' }],
          extensions: { 'com.google.agent-eval': { turn_index: 0, invocation_id: 'e-1' } },
        },
        {
          step_id: 2,
          source: 'agent',
          agent_name: 'weather_agent',
          content: [
            { type: 'reasoning', reasoning: { text: 'Need weather tool.' } },
            { type: 'action', action_id: 'call-1' },
          ],
          actions: [
            {
              action_id: 'call-1',
              type: 'tool',
              name: 'get_weather',
              arguments: { city: 'Paris' },
              output: [{ type: 'text', text: '{"temp_c": 18}' }],
              extensions: { 'com.google.agent-eval': { function_name: 'get_weather' } },
            },
            {
              action_id: '2-obs-0',
              type: 'custom',
              name: 'synth',
              output: [{ type: 'text', text: 'out-of-band note' }],
              extensions: { 'com.google.agent-eval': { synthetic_observation: true } },
            },
          ],
          metrics: {
            input_tokens: 100,
            output_tokens: 30,
            reasoning_tokens: 20,
            extensions: { 'com.google.agent-eval': { candidates_tokens: 10, thoughts_tokens: 20 } },
          },
          extensions: {
            'com.google.agent-eval': { turn_index: 0, author: 'eval_author', final_response: false },
            'com.google.adk': { author: 'adk_author' },
          },
        },
      ],
      extensions: {
        'com.google.agent-eval': {
          conventions: 'rfc1167-shared-scorer-ext/v0',
          losses: ['message_content'],
          eval: { final_state: { last_city: 'Paris' } },
        },
      },
    };
    const m = read(JSON.stringify(doc));
    expect(m.agentExtra).toEqual({ agents: [{ name: 'weather_agent' }] });
    expect((m.raw.extra as Record<string, unknown>)?.eval).toEqual({ final_state: { last_city: 'Paris' } });
    expect((m.raw.extra as Record<string, unknown>)?.losses).toEqual(['message_content']);
    expect(m.steps[0].extra?.invocation_id).toBe('e-1');
    // `com.google.adk` overrides `com.google.agent-eval` on key overlap.
    expect(m.steps[1].extra?.author).toBe('adk_author');
    expect(m.steps[1].extra?.turn_index).toBe(0);
    // Synthetic observation action is excluded from `calls` (only `get_weather` remains).
    expect(m.steps[1].calls.map((c) => c.name)).toEqual(['get_weather']);
    expect(m.steps[1].calls[0].result).toBe('{"temp_c": 18}');
    expect(contextGroupOf(m.steps[1])).toBe('adk_author');
  });

  it('prevents unanswered calls from stealing synthetic observations, keeps action.error when output is [], flags stop_reason=refused, and merges bundle extensions', () => {
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'bundle',
      session_id: 's-bundle',
      extensions: {
        'com.google.agent-eval': { losses: ['message_content'], conventions: 'v1' },
      },
      trajectories: [
        {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          session_id: 's-bundle',
          trajectory_id: 't-root',
          agent: { name: 'coordinator' },
          steps: [
            {
              step_id: 1,
              source: 'agent',
              agent_name: 'worker',
              content: [{ type: 'action', action_id: 'unanswered' }, { type: 'action', action_id: 'errored-empty' }],
              actions: [
                { action_id: 'unanswered', type: 'tool', name: 'slow_tool', arguments: {} },
                {
                  action_id: 'errored-empty',
                  type: 'tool',
                  name: 'flaky_tool',
                  arguments: {},
                  output: [],
                  errored: true,
                  error: { code: 'TIMEOUT', message: 'upstream timed out' },
                },
                {
                  action_id: '1-obs-0',
                  type: 'internal',
                  name: 'observation',
                  output: [{ type: 'text', text: 'Error: synthetic failure' }],
                },
              ],
              stop_reason: 'refused',
            },
            {
              step_id: 2,
              source: 'agent',
              agent_name: 'worker',
              content: [{ type: 'text', text: 'Explicit finish preserved' }],
              stop_reason: 'refused',
              extensions: { 'com.google.adk': { finish_reason: 'RECITATION' } },
            },
          ],
        },
      ],
    };
    const m = read(JSON.stringify(doc));
    // Bundle-level extensions flow onto root `raw.extra`.
    expect((m.raw.extra as Record<string, unknown>)?.losses).toEqual(['message_content']);
    // Unanswered `slow_tool` must NOT steal the synthetic observation's output or error.
    expect(m.steps[0].calls.map((c) => c.name)).toEqual(['slow_tool', 'flaky_tool']);
    expect(m.steps[0].calls[0].result).toBeNull();
    expect(m.steps[0].calls[0].error).toBe(false);
    // Errored action with empty `output: []` surfaces `error` text rather than blank string.
    expect(m.steps[0].calls[1].error).toBe(true);
    expect(m.steps[0].calls[1].result).toBe('TIMEOUT: upstream timed out');
    // `stop_reason: 'refused'` triggers `problemOf` as an error, and never clobbers explicit `finish_reason`.
    expect(problemOf(m.steps[0])).toEqual({ severity: 'error', code: 'REFUSED', message: 'REFUSED' });
    expect(problemOf(m.steps[1])).toEqual({ severity: 'error', code: 'RECITATION', message: 'RECITATION' });
  });
});

describe('format: what the header says about the document', () => {
  it('1.x reads as an older format, Cloud Trace as Cloud Trace', () => {
    expect(read(harborV17).format).toEqual({ kind: 'atif1', version: 'ATIF-v1.7' });
    expect(read(JSON.stringify({ ...JSON.parse(harborV17), extra: { source: 'gcs' } })).format).toEqual({ kind: 'atif1', version: 'ATIF-v1.7', source: 'gcs' });
    expect(read(fullV1).format).toEqual({ kind: 'atif1', version: 'ATIF-v1.8' });
    expect(read(cloudTrace).format).toEqual({ kind: 'cloud_trace', version: 'ATIF-v1.8', source: 'cloud_trace' });
  });
});
