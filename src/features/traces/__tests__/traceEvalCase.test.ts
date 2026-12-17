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

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../atif/analyze.ts';
import type { AtifModel, AtifRaw } from '../../../platform/traces/atifModel.ts';
import { evalCaseOfTrace, evalDatasetJsonOf, evalTurnsOf } from '../traceEvalCase.ts';

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');
const readFixture = (name: string): string => fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8').trimEnd();

const modelOf = (steps: unknown[]): AtifModel => {
  const raw: AtifRaw = { schema_version: 'ATIF-v1.8', session_id: 's1', agent: { name: 'support_router' }, steps };
  const res = analyze(raw);
  if (!res.ok) throw new Error('unreadable ATIF');
  return res.model;
};

const ONE_TURN = [
  { step_id: 1, source: 'user', message: 'Where is order 42?' },
  {
    step_id: 2,
    source: 'agent',
    message: '',
    tool_calls: [
      { tool_call_id: 'a', function_name: 'lookup_order', arguments: { order_id: '42' } },
      { tool_call_id: 'b', function_name: 'get_shipment', arguments: { order_id: '42' } },
    ],
    observation: { results: [{ source_call_id: 'a', content: '{}' }, { source_call_id: 'b', content: '{}' }] },
  },
  { step_id: 3, source: 'agent', message: 'It ships tomorrow.' },
];

describe('evalCaseOfTrace', () => {
  it('turns a one-turn trace into prompt, reference response and tool calls in call order', () => {
    const c = evalCaseOfTrace(modelOf(ONE_TURN), 'trace-1')!;
    expect(c.eval_case_id).toBe('where-is-order-42');
    expect(c.prompt).toEqual({ role: 'user', parts: [{ text: 'Where is order 42?' }] });
    expect(c.reference.response).toEqual({ role: 'model', parts: [{ text: 'It ships tomorrow.' }] });
    expect(c.reference.tool_calls).toEqual([
      { name: 'lookup_order', args: { order_id: '42' } },
      { name: 'get_shipment', args: { order_id: '42' } },
    ]);
    expect(c.reference.turns).toBeUndefined();
    expect(c.metadata).toEqual({ source: 'trace', trace_id: 'trace-1', tags: ['from-trace'] });
    expect(evalDatasetJsonOf(c)).toBe(readFixture('trace_eval_case_single_turn.json'));
  });

  it('emits agent_data.turns and Content reference.turns for a multi-turn trace', () => {
    const steps = [...ONE_TURN, { step_id: 4, source: 'user', message: 'And order 7?' }, { step_id: 5, source: 'agent', message: 'Delivered.' }];
    const c = evalCaseOfTrace(modelOf(steps), 'trace-multi')!;
    expect(c.prompt).toBeUndefined();
    expect(c.agent_data).toEqual({
      turns: [
        { turn_index: 0, events: [{ author: 'user', content: { role: 'user', parts: [{ text: 'Where is order 42?' }] } }] },
        { turn_index: 1, events: [{ author: 'user', content: { role: 'user', parts: [{ text: 'And order 7?' }] } }] },
      ],
    });
    expect(c.reference.turns).toEqual([
      {
        response: { role: 'model', parts: [{ text: 'It ships tomorrow.' }] },
        tool_calls: [{ name: 'lookup_order', args: { order_id: '42' } }, { name: 'get_shipment', args: { order_id: '42' } }],
      },
      { response: { role: 'model', parts: [{ text: 'Delivered.' }] }, tool_calls: [] },
    ]);
    expect(c.reference.response).toBeUndefined();
    expect(evalDatasetJsonOf(c)).toBe(readFixture('trace_eval_case_multiturn.json'));
  });

  it('omits response on a multi-turn reference turn that had no final agent text', () => {
    const steps = [
      { step_id: 1, source: 'user', message: 'First question' },
      { step_id: 2, source: 'agent', message: '', tool_calls: [{ tool_call_id: 'a', function_name: 'ping', arguments: {} }] },
      { step_id: 3, source: 'user', message: 'Second question' },
      { step_id: 4, source: 'agent', message: 'Done.' },
    ];
    const c = evalCaseOfTrace(modelOf(steps), 'trace-partial')!;
    expect(c.reference.turns).toEqual([
      { tool_calls: [{ name: 'ping', args: {} }] },
      { response: { role: 'model', parts: [{ text: 'Done.' }] }, tool_calls: [] },
    ]);
  });

  it('returns null when nothing was asked, and drops agent steps before the first user message', () => {
    expect(evalCaseOfTrace(modelOf([{ step_id: 1, source: 'agent', message: 'Hello' }]), 't')).toBeNull();
    expect(evalTurnsOf(modelOf([{ step_id: 1, source: 'agent', message: 'Hi' }, ...ONE_TURN]).steps)).toHaveLength(1);
  });
});
