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

// What the converters carry onto an ATIF step for the restored trajectory features (error, finish reason, state, transfer,
// escalation, confirmation, long-running calls, effects, thinking tokens, request settings and declarations), and how
// the view reads them back (`stepFacts.ts`). ATIF only: no reader looks at spans or events.
import { describe, expect, it } from 'vitest';
import { analyze } from '../atif/analyze.ts';
import type { AdkEvent, AdkSpan } from '../../../platform/core/adkTypes.ts';
import { eventsToAtif } from '../../../platform/traces/coreSources.ts';
import { sessionToAtif, spansToAtif } from '../../../platform/traces/spansToAtif.ts';
import { declarationOf, effectsOf, finishOf, generationConfig, markersOf, problemOf, reasoningTokens, stateChangesOf, transcriptOf } from '../trajectory/stepFacts.ts';
import { richRun } from '../trajectory/__tests__/fixtures.ts';

const read = (raw: unknown) => {
  const r = analyze(raw);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};
const text = (t: string) => ({ parts: [{ text: t }] });
const ev = (id: string, over: Partial<AdkEvent>): AdkEvent => ({ id, invocationId: 'inv', author: 'bot', timestamp: 1_760_000_000, ...over });

describe('the events converter', () => {
  const events: AdkEvent[] = [
    ev('u', { author: 'user', content: { role: 'user', ...text('Do it') } }),
    ev('a', {
      content: { role: 'model', parts: [{ text: 'Thinking aloud', thought: true }, { text: 'Cut', thought: false }, { functionCall: { id: 'f1', name: 'adk_request_confirmation', args: { originalFunctionCall: { name: 'delete_all' } } } }] },
      finishReason: 'MAX_TOKENS',
      longRunningToolIds: ['f1'],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, thoughtsTokenCount: 6 },
      actions: { stateDelta: { stage: 'one' }, transferToAgent: 'helper', escalate: true },
    }),
    ev('b', { content: { role: 'model', ...text('') }, errorCode: 'SAFETY', errorMessage: 'blocked by policy', finishReason: 'SAFETY' }),
  ];
  const model = read(eventsToAtif(events, { app: 'bot', sessionId: 's' }));
  const [, first, second] = model.steps;

  it('carries the finish reason, as the stop reason too, and a failed call as `error`', () => {
    expect(finishOf(first)).toBe('MAX_TOKENS');
    expect(problemOf(first)).toEqual({ severity: 'warning', code: 'MAX_TOKENS', message: 'MAX_TOKENS' });
    expect(problemOf(second)).toEqual({ severity: 'error', code: 'SAFETY', message: 'blocked by policy' });
  });

  it('carries state, transfer, escalation, a confirmation and a long-running call', () => {
    expect(markersOf(first).map((m) => [m.kind, m.text])).toEqual([['transfer', 'helper'], ['state', 'stage'], ['confirmation', 'delete_all'], ['longRunning', 'adk_request_confirmation'], ['escalate', '']]);
  });

  it('keeps the thinking part of the completion tokens apart', () => {
    expect(reasoningTokens(model, first)).toBe(6);
    expect(model.series.completion[first.i]).toBe(16);
  });

  it('puts what a tool changed on its result', () => {
    const doc = read(
      eventsToAtif(
        [
          ev('u', { author: 'user', content: { role: 'user', ...text('go') } }),
          ev('c', { content: { role: 'model', parts: [{ functionCall: { id: 'f9', name: 'save', args: {} } }] } }),
          ev('r', { author: 'bot', content: { role: 'user', parts: [{ functionResponse: { id: 'f9', name: 'save', response: { ok: true } } }] }, actions: { stateDelta: { saved: 1 }, transferToAgent: 'other' } }),
        ],
        { app: 'bot', sessionId: 's' },
      ),
    );
    const step = doc.steps.find((s) => s.calls.length)!;
    expect(effectsOf(doc, step, step.calls[0])).toEqual({ state: { saved: 1 }, transfer: 'other' });
  });
});

describe('the spans converter', () => {
  const span = (id: string, name: string, attrs: Record<string, unknown>, parent: string | null = null, start = 1): AdkSpan => ({ name, span_id: id, trace_id: 't', parent_span_id: parent, start_time: start * 1e9, end_time: (start + 1) * 1e9, attributes: attrs });
  const request = {
    model: 'gemini',
    config: { system_instruction: 'Be brief', temperature: 0.1, tools: [{ function_declarations: [{ name: 'lookup', description: 'Look up', parameters: { type: 'object', properties: { q: { type: 'string' } } } }] }] },
    contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
  };
  const spans = [
    span('agent', 'invoke_agent bot', { 'gen_ai.agent.name': 'bot' }),
    span('llm', 'call_llm', { 'gcp.vertex.agent.llm_request': JSON.stringify(request), 'gcp.vertex.agent.llm_response': JSON.stringify({ content: { parts: [{ text: 'cut' }] }, finish_reason: 'MAX_TOKENS', usage_metadata: { prompt_token_count: 10, candidates_token_count: 5, thoughts_token_count: 3 } }) }, 'agent', 2),
  ];
  const model = read(spansToAtif(spans, { app: 'bot', sessionId: 's' }));
  const step = model.steps.find((s) => s.source === 'agent')!;

  it('carries the finish reason and the thinking tokens', () => {
    expect(finishOf(step)).toBe('MAX_TOKENS');
    expect(problemOf(step)?.severity).toBe('warning');
    expect(reasoningTokens(model, step)).toBe(3);
  });

  it('carries the generation settings and the tool declaration with its parameter schema', () => {
    expect(generationConfig(step)).toEqual({ temperature: 0.1 });
    expect(declarationOf(model, step, 'lookup')?.parameters).toContain('"properties"');
    expect(declarationOf(model, step, 'nope')).toBeNull();
  });

  it('carries a failed call as `error`', () => {
    const failing = [spans[0], span('llm2', 'call_llm', { 'gcp.vertex.agent.llm_response': JSON.stringify({ content: { parts: [] }, error_code: '429', error_message: 'Quota' }) }, 'agent', 2)];
    const m = read(spansToAtif(failing, { app: 'bot', sessionId: 's' }));
    expect(problemOf(m.steps.find((s) => s.source === 'agent')!)).toEqual({ severity: 'error', code: '429', message: 'Quota' });
  });

  it('adds what only the session events know to the span steps of a session', () => {
    const events: AdkEvent[] = [
      ev('u', { author: 'user', content: { role: 'user', ...text('hi') } }),
      ev('a', { author: 'bot', timestamp: 3, content: { role: 'model', ...text('cut') }, actions: { stateDelta: { k: 'v' }, transferToAgent: 'next' } }),
    ];
    const withSpans = sessionToAtif(events, spans.map((s) => ({ ...s, attributes: { ...s.attributes, 'gcp.vertex.agent.invocation_id': 'inv' } })), { app: 'bot', sessionId: 's' });
    const m = read(withSpans);
    const agentStep = m.steps.find((s) => s.source === 'agent')!;
    expect(markersOf(agentStep).map((x) => x.kind)).toEqual(expect.arrayContaining(['transfer', 'state']));
    // The span's own facts stay: the finish reason came from the spans.
    expect(finishOf(agentStep)).toBe('MAX_TOKENS');
  });
});

describe('reading a 2.0 document', () => {
  it('reads `error` and the stop reason the CLI fold writes, and the reasoning tokens', () => {
    const m = read({
      schema_version: 'ATIF-v1.8',
      session_id: 's',
      agent: { name: 'a', version: '1' },
      steps: [
        { step_id: 1, source: 'user', message: 'hi' },
        { step_id: 2, source: 'agent', message: 'x', extra: { error: 'RESOURCE_EXHAUSTED: slow down', stop_reason: 'error' }, metrics: { prompt_tokens: 1, completion_tokens: 2, extra: { reasoning_tokens: 1 } } },
        { step_id: 3, source: 'agent', message: 'y', extra: { stop_reason: 'max_tokens' } },
      ],
    });
    expect(problemOf(m.steps[1])).toEqual({ severity: 'error', code: 'RESOURCE_EXHAUSTED', message: 'slow down' });
    expect(problemOf(m.steps[2])?.severity).toBe('warning');
    expect(reasoningTokens(m, m.steps[1])).toBe(1);
  });

  it('surfaces explicit extra.cache_break as a CACHE_BREAK warning without flagging healthy steps', () => {
    const m = read({
      schema_version: 'ATIF-v1.8',
      session_id: 's',
      agent: { name: 'a', version: '1' },
      steps: [
        { step_id: 1, source: 'user', message: 'hi' },
        { step_id: 2, source: 'agent', message: 'ok', metrics: { prompt_tokens: 1000, completion_tokens: 20, cached_tokens: 0 } },
        {
          step_id: 3,
          source: 'agent',
          message: 'next',
          metrics: { prompt_tokens: 1500, completion_tokens: 20, cached_tokens: 0 },
          extra: { cache_break: { reason: 'WorkspaceSkills' } },
        },
      ],
    });
    expect(problemOf(m.steps[1])).toBeNull();
    expect(problemOf(m.steps[2])).toEqual({ severity: 'warning', code: 'CACHE_BREAK', message: 'WorkspaceSkills' });
  });
});

describe('the readers on a run with nothing to read', () => {
  const plain = read({ schema_version: 'ATIF-v1.8', session_id: 's', agent: { name: 'a', version: '1' }, steps: [{ step_id: 1, source: 'user', message: 'hi' }, { step_id: 2, source: 'agent', message: 'ok', model_name: 'm' }] });
  it('finds no problem, marker, state or settings, and invents none', () => {
    expect(problemOf(plain.steps[1])).toBeNull();
    expect(markersOf(plain.steps[1])).toEqual([]);
    expect(stateChangesOf(plain, () => undefined).changes).toEqual([]);
    expect(generationConfig(plain.steps[1])).toBeNull();
    expect(reasoningTokens(plain, plain.steps[1])).toBeNull();
    expect(declarationOf(plain, plain.steps[1], 'x')).toBeNull();
  });
});

describe('state changes and the transcript', () => {
  const model = richRun();
  it('lists every state change in order, with the agent and turn, and the state after the run', () => {
    const { changes, final } = stateChangesOf(model, (s) => (s.extra?.span as { agent?: string } | undefined)?.agent);
    expect(changes).toEqual([{ key: 'plan', value: 'search', by: 'router', turn: 1, step: 2 }]);
    expect(final).toEqual({ plan: 'search' });
  });

  it('lines the conversation up in order, thinking apart, and limits it to a turn', () => {
    expect(transcriptOf(model).map((l) => l.kind)).toEqual(['user', 'model', 'tool', 'model', 'model', 'user', 'model']);
    expect(transcriptOf(model)[1].thinking).toBe('I should search first.');
    expect(transcriptOf(model, 1).map((l) => l.text)).toEqual(['Thanks', 'You are welcome.']);
  });
});
