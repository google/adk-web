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

// The span export the Playground's Trace tab falls back on: real ATIF steps that
// the analyzer reads, not a span list labelled ATIF.
import { describe, expect, it } from 'vitest';
import type { AdkEvent, AdkSpan } from '../../../platform/core/adkTypes.ts';
import { analyze, finishedRun } from '../atif/analyze.ts';
import { traceStatus } from '../data/traceList.ts';
import { BILLING_TRACE } from '../../inspector/graph/__tests__/graphTraceFixtures.ts';
import { runToAtif, sessionToAtif, spansToAtif } from '../../../platform/traces/spansToAtif.ts';

const NS = 1e6;
const T0 = Date.parse('2026-11-01T10:00:00Z') * NS;

const span = (name: string, id: string, parent: string | null, startMs: number, endMs: number, attributes: Record<string, unknown> = {}): AdkSpan => ({
  name,
  span_id: id,
  trace_id: 't1',
  parent_span_id: parent,
  start_time: T0 + startMs * NS,
  end_time: T0 + endMs * NS,
  attributes,
});

const SPANS: AdkSpan[] = [
  span('invoke_agent billing_agent', 's1', null, 0, 3000, { 'gen_ai.agent.name': 'billing_agent', 'gcp.vertex.agent.invocation_id': 'inv-1' }),
  span('call_llm', 's2', 's1', 10, 900, {
    'gen_ai.request.model': 'gemini-2.5-flash',
    'gen_ai.usage.input_tokens': 812,
    'gen_ai.usage.output_tokens': '24',
    'gcp.vertex.agent.llm_request': JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Why was I charged twice?' }] }] }),
    'gcp.vertex.agent.llm_response': JSON.stringify({
      content: { role: 'model', parts: [{ text: 'Checking.', thought: true }, { function_call: { id: 'fc-1', name: 'lookup_charges', args: { month: '2026-09' } } }] },
      usage_metadata: { cached_content_token_count: 400 },
    }),
  }),
  span('execute_tool lookup_charges', 's3', 's1', 950, 1400, {
    'gen_ai.tool.name': 'lookup_charges',
    'gen_ai.tool.call.id': 'fc-1',
    'gcp.vertex.agent.tool_call_args': JSON.stringify({ month: '2026-09' }),
    'gcp.vertex.agent.tool_response': JSON.stringify({ charges: [89.99, 89.99] }),
  }),
  span('execute_tool refund', 's4', 's1', 1500, 1700, {
    'gen_ai.tool.name': 'refund',
    'gcp.vertex.agent.tool_call_args': JSON.stringify({ amount: 89.99 }),
    'gcp.vertex.agent.tool_response': JSON.stringify({ error: 'PERMISSION_DENIED' }),
  }),
  span('call_llm', 's5', 's1', 1800, 2900, {
    'gen_ai.request.model': 'gemini-2.5-flash',
    'gen_ai.usage.input_tokens': 1020,
    'gen_ai.usage.output_tokens': 40,
    'gcp.vertex.agent.llm_response': JSON.stringify({ content: { role: 'model', parts: [{ text: 'You were charged twice; the refund needs approval.' }] } }),
  }),
];

describe('adkSpansToAtif', () => {
  const doc = spansToAtif(SPANS, { app: 'billing_assistant', sessionId: 'ses-1', invocationId: 'inv-1' });

  it('writes ATIF-v1.8 steps, not spans', () => {
    expect(doc.schema_version).toBe('ATIF-v1.8');
    expect(doc.agent).toEqual({ name: 'billing_agent', model_name: 'gemini-2.5-flash' });
    for (const s of doc.steps as Record<string, unknown>[]) {
      expect(['user', 'agent']).toContain(s.source);
      for (const key of ['span_id', 'name', 'kind', 'duration_ms', 'attributes']) expect(s).not.toHaveProperty(key);
    }
  });

  it('reads back through the analyzer: ask, tool calls with results, metrics, the failed tool', () => {
    const r = analyze(doc);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.model;
    expect(m.version).toBe('current');
    expect(m.turns[0].ask).toBe('Why was I charged twice?');
    expect(m.steps.map((s) => s.kind)).toEqual(['user', 'tool', 'agent']);
    expect(m.steps[1].reasoning).toBe('Checking.');
    expect(m.steps[1].calls[0]).toMatchObject({ name: 'lookup_charges', result: JSON.stringify({ charges: [89.99, 89.99] }), error: false });
    // A tool span no model call asked for joins its agent's latest model step, and its error response fails it.
    expect(m.steps[1].calls[1]).toMatchObject({ name: 'refund', error: true });
    expect(m.summary).toMatchObject({ prompt: 812 + 1020, completion: 24 + 40, cached: 400, model: 'gemini-2.5-flash' });
    expect(m.steps.every((s) => s.extra && typeof s.extra.span === 'object')).toBe(true);
  });

  it('has no steps for spans with no model or tool call', () => {
    expect(spansToAtif([SPANS[0]], { app: 'a', sessionId: 's' }).steps).toEqual([]);
  });
});

describe('several runs in one session', () => {
  const run = (trace: string, inv: string, ask: string, at: number): AdkSpan[] => [
    { ...span('invoke_agent a', `${trace}-1`, null, at, at + 900, { 'gcp.vertex.agent.invocation_id': inv }), trace_id: trace },
    {
      ...span('call_llm', `${trace}-2`, `${trace}-1`, at + 10, at + 800, {
        'gcp.vertex.agent.llm_request': JSON.stringify({ contents: [{ role: 'user', parts: [{ text: ask }] }] }),
        'gcp.vertex.agent.llm_response': JSON.stringify({ content: { role: 'model', parts: [{ text: `re: ${ask}` }] } }),
      }),
      trace_id: trace,
    },
  ];
  it('opens each trace with its ask and names its invocation', () => {
    const raw = spansToAtif([...run('ta', 'inv-a', 'first ask', 0), ...run('tb', 'inv-b', 'second ask', 5000)], { app: 'a', sessionId: 's' });
    const result = analyze(raw);
    if (result.ok === false) throw new Error(result.error);
    const steps = result.model.steps;
    expect(steps.map((s) => [s.source, s.message])).toEqual([['user', 'first ask'], ['agent', 're: first ask'], ['user', 'second ask'], ['agent', 're: second ask']]);
    expect(steps.map((s) => (s.extra as { invocation_id?: string }).invocation_id)).toEqual(['inv-a', 'inv-a', 'inv-b', 'inv-b']);
  });
});

describe('adkRunToAtif: a Playground run from its events and spans', () => {
  const opts = { app: 'billing_agent', sessionId: 's', invocationId: 'inv-1' };
  const events = [
    { id: 'u1', invocationId: 'inv-1', author: 'user', timestamp: 1_793_400_000, content: { role: 'user', parts: [{ text: 'Why was I charged twice?' }] } },
    { id: 'a1', invocationId: 'inv-1', author: 'billing_agent', timestamp: 1_793_400_001, content: { role: 'model', parts: [{ text: 'Two charges.' }] } },
  ] as AdkEvent[];
  const agentSteps = (raw: ReturnType<typeof runToAtif>) => (raw.steps as { source: string; extra?: Record<string, unknown> }[]).filter((st) => st.source === 'agent');

  it('has the spans alone when the events yield no steps', () => {
    const raw = runToAtif([], SPANS, opts);
    expect(raw.steps.length).toBe(spansToAtif(SPANS, opts).steps.length);
    expect(raw.steps.length).toBeGreaterThan(0);
  });

  it('puts the model call’s time from the spans on the events’ model step when both count one call', () => {
    const one = SPANS.filter((sp) => sp.span_id === 's1' || sp.span_id === 's5');
    const raw = runToAtif(events, one, opts);
    const [model] = agentSteps(raw);
    expect(model.extra?.duration_ms).toBe(1100);
    expect(typeof model.extra?.started_at).toBe('string');
  });

  it('leaves the events as they are when the model calls do not line up', () => {
    const extra = [...SPANS, span('call_llm', 's9', 's1', 2000, 2500, {})];
    const raw = runToAtif(events, extra, opts);
    expect(agentSteps(raw).every((st) => !('duration_ms' in (st.extra ?? {})))).toBe(true);
  });
});

describe('a recorded adk web run (call_llm with a generate_content child)', () => {
  const INV = 'e-963c10c3-9852-46be-b21a-870dd3ef21a3';
  const opts = { app: 'billing_assistant', sessionId: 's', invocationId: INV };
  const events = [
    { id: 'u1', invocationId: INV, author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'Show my recent charges' }] } },
    { id: 'a1', invocationId: INV, author: 'billing_assistant', timestamp: 2, content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'list_recent_charges', args: {} } }] } },
    { id: 't1', invocationId: INV, author: 'billing_assistant', timestamp: 3, content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'list_recent_charges', response: { ok: true } } }] } },
    { id: 'a2', invocationId: INV, author: 'billing_assistant', timestamp: 4, content: { role: 'model', parts: [{ text: 'Two charges.' }] } },
  ] as AdkEvent[];
  type S = { source: string; extra?: Record<string, unknown>; metrics?: { prompt_tokens?: number } };

  it('counts each model call once, with the child span’s time', () => {
    const steps = spansToAtif(BILLING_TRACE, opts).steps as S[];
    const models = steps.filter((st) => st.source === 'agent' && typeof st.extra?.duration_ms === 'number');
    expect(models).toHaveLength(2);
    const calls = BILLING_TRACE.filter((sp) => sp.name === 'call_llm').length;
    expect(models).toHaveLength(calls);
  });

  it('puts both model calls’ times on the events’ steps', () => {
    const models = (runToAtif(events, BILLING_TRACE, opts).steps as S[]).filter((st) => st.source === 'agent');
    expect(models.filter((st) => typeof st.extra?.duration_ms === 'number')).toHaveLength(2);
  });

  it('does not count tokens twice when both spans carry them', () => {
    const usage = { 'gen_ai.usage.input_tokens': 100, 'gen_ai.usage.output_tokens': 10 };
    const spans = [
      span('invoke_agent a', 'p1', null, 0, 3000, { 'gen_ai.agent.name': 'a' }),
      span('call_llm', 'p2', 'p1', 10, 2000, { ...usage, 'gcp.vertex.agent.llm_response': JSON.stringify({ content: { role: 'model', parts: [{ text: 'hi' }] } }) }),
      span('generate_content m', 'p3', 'p2', 20, 900, { ...usage, 'gen_ai.request.model': 'm' }),
    ];
    const steps = spansToAtif(spans, { app: 'a', sessionId: 's' }).steps as S[];
    expect(steps.filter((st) => st.source === 'agent')).toHaveLength(1);
    expect(steps.reduce((n, st) => n + (st.metrics?.prompt_tokens ?? 0), 0)).toBe(100);
    expect(steps.find((st) => st.source === 'agent')?.extra?.duration_ms).toBe(880);
  });

  it('keeps the events when the agents at an index differ', () => {
    const other = events.map((e) => (e.author === 'billing_assistant' ? { ...e, author: 'someone_else' } : e));
    const models = (runToAtif(other, BILLING_TRACE, opts).steps as S[]).filter((st) => st.source === 'agent');
    expect(models.every((st) => !('duration_ms' in (st.extra ?? {})))).toBe(true);
  });
});

describe('a run from spans with no message content (capture off)', () => {
  const trimmed = BILLING_TRACE.map((sp) => ({ ...sp, attributes: Object.fromEntries(Object.entries(sp.attributes).filter(([k]) => !/llm_request|llm_response|tool_call_args|tool_response/.test(k))) }));
  const opts = { app: 'billing_assistant', sessionId: 's', invocationId: 'e-963c10c3-9852-46be-b21a-870dd3ef21a3' };

  it('puts the tool on the previous model step of its agent, with no empty third model row', () => {
    const steps = spansToAtif(trimmed, opts).steps as { source: string; tool_calls?: unknown[] }[];
    const agents = steps.filter((st) => st.source === 'agent');
    expect(agents).toHaveLength(2);
    expect(agents[0].tool_calls).toHaveLength(1);
  });

  it('reads a session from the events with the spans’ times (Traces)', () => {
    const events = [
      { id: 'u1', invocationId: opts.invocationId, author: 'user', timestamp: 1, content: { role: 'user', parts: [{ text: 'Show my recent charges' }] } },
      { id: 'a1', invocationId: opts.invocationId, author: 'billing_assistant', timestamp: 2, content: { role: 'model', parts: [{ text: 'Two charges.' }] } },
    ] as AdkEvent[];
    const steps = sessionToAtif(events, trimmed, opts).steps as { source: string; message: string }[];
    expect(steps.map((st) => st.message)).toEqual(['Show my recent charges', 'Two charges.']);
  });

  it('reads as finished, not Running', () => {
    const r = analyze(spansToAtif(trimmed, opts));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(finishedRun(r.model.steps)).toBe(true);
      expect(traceStatus(r.model).status).toBe('succeeded');
    }
  });
});

describe('prompt-cache break OTEL events and cache_read_input_tokens', () => {
  it('ingests adk.experimental.prompt_cache.break span events and gen_ai.usage.cache_read_input_tokens', () => {
    const spans = [
      {
        name: 'call_llm',
        span_id: 's1',
        trace_id: 't1',
        parent_span_id: null,
        start_time: 1_000_000_000,
        end_time: 2_000_000_000,
        attributes: {
          'gen_ai.request.model': 'gemini-3.1-pro',
          'gen_ai.usage.input_tokens': 1000,
          'gen_ai.usage.output_tokens': 100,
          'gen_ai.usage.cache_read_input_tokens': 800,
        },
        events: [
          {
            name: 'adk.experimental.prompt_cache.break',
            attributes: {
              'adk.experimental.prompt_cache.change': 'system_instruction',
              'adk.experimental.prompt_cache.changed_by': 'WorkspaceSkills',
              'adk.experimental.prompt_cache.kept_messages': 2,
            },
          },
        ],
      },
    ];
    const doc = spansToAtif(spans, { app: 'coder', sessionId: 'sess-1' });
    const step = doc.steps[0] as { metrics?: { cached_tokens?: number }; extra?: { cache_break?: Record<string, unknown> } };
    expect(step.metrics?.cached_tokens).toBe(800);
    expect(step.extra?.cache_break).toEqual({
      reason: 'WorkspaceSkills',
      change: 'system_instruction',
      kept_messages: 2,
    });
  });
});
