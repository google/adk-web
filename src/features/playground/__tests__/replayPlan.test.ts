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

// "Replay from here": what the new chat starts from, and when a run's end should stop the re-run queue.
import { describe, expect, it } from 'vitest';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { eventsBefore, hasPendingTool, planReplay } from '../replayPlan.ts';
import { replayOffered } from '../useReplayFork.ts';

const text = (id: string, inv: string, author: string, t: string, extra: Partial<AdkEvent> = {}): AdkEvent => ({
  id,
  invocationId: inv,
  author,
  content: { role: author === 'user' ? 'user' : 'model', parts: [{ text: t }] },
  ...extra,
});
const EVENTS = [
  text('u1', 'i1', 'user', 'First'),
  text('m1', 'i1', 'bot', 'One', { actions: { stateDelta: { a: 1 }, artifactDelta: { f: 1 } }, turnKey: 'k' }),
  text('u2', 'i2', 'user', 'Second'),
  text('m2', 'i2', 'bot', 'Two', { actions: { stateDelta: { b: 2 } } }),
];

describe('planReplay', () => {
  it('seeds the events before the run, with state folded from their deltas and the actions dropped', () => {
    const plan = planReplay(EVENTS, 'i2');
    expect(plan.seed?.events.map((e) => e.id)).toEqual(['u1', 'm1']);
    expect(plan.seed?.state).toEqual({ a: 1 });
    expect(plan.seed?.events.every((e) => !('actions' in e) && !('turnKey' in e))).toBe(true);
    expect(plan.history).toEqual([[{ text: 'First' }]]);
  });

  it('has nothing to copy for the first run', () => {
    expect(planReplay(EVENTS, 'i1')).toEqual({ seed: null, history: [] });
    expect(planReplay(EVENTS, null)).toEqual({ seed: null, history: [] });
  });

  it('leaves partial chunks out', () => {
    expect(eventsBefore([text('p', 'i1', 'bot', 'x', { partial: true }), ...EVENTS], 'i2').map((e) => e.id)).toEqual(['u1', 'm1']);
  });

  it.each([
    ['a long-running tool id', { longRunningToolIds: ['c1'] }],
    ['an ADK confirmation call', { content: { role: 'model', parts: [{ functionCall: { id: 'c', name: 'adk_request_confirmation' } }] } }],
    ['an ADK confirmation answer', { content: { role: 'user', parts: [{ functionResponse: { id: 'c', name: 'adk_request_input', response: {} } }] } }],
  ] as Array<[string, Partial<AdkEvent>]>)('does not seed over %s: the earlier user messages are re-sent instead', (_name, extra) => {
    const plan = planReplay([EVENTS[0], { ...EVENTS[1], ...extra }, ...EVENTS.slice(2)], 'i2');
    expect(plan.seed).toBeNull();
    expect(plan.history).toEqual([[{ text: 'First' }]]);
  });

  it('keeps a user-authored approval answer in the re-sent history', () => {
    const answer: AdkEvent = { id: 'a1', invocationId: 'i1', author: 'user', content: { role: 'user', parts: [{ functionResponse: { id: 'c', name: 'confirm', response: { ok: true } } }] } };
    expect(planReplay([EVENTS[0], answer, ...EVENTS.slice(2)], 'i2').history[0]).toHaveLength(2);
  });
});

describe('planReplay state', () => {
  const withDeltas = (a: Record<string, unknown>, b: Record<string, unknown>) => [
    text('u1', 'i1', 'user', 'First'),
    text('m1', 'i1', 'bot', 'One', { actions: { stateDelta: a } }),
    text('u2', 'i2', 'user', 'Second'),
    text('m2', 'i2', 'bot', 'Two', { actions: { stateDelta: b } }),
  ];
  it('never writes app-wide, user-wide or temporary keys', () => {
    const plan = planReplay(withDeltas({ a: 1, 'app:g': 2, 'user:u': 3, 'temp:t': 4 }, {}), 'i2', { 'app:g': 9, 'user:u': 9, 'temp:t': 9, b: 5 });
    expect(plan.seed?.state).toEqual({ a: 1, b: 5 });
  });
  it('starts from the session’s state for keys the step’s run and later did not change, with the fold over it', () => {
    const plan = planReplay(withDeltas({ a: 1 }, { later: 'y' }), 'i2', { a: 'now', later: 'y', kept: 7 });
    expect(plan.seed?.state).toEqual({ a: 1, kept: 7 });
  });
  it('keeps a fork’s state: its copied events carry no deltas, so the session’s state is the base', () => {
    const fork = [text('u1', 'i1', 'user', 'First'), text('m1', 'i1', 'bot', 'One'), text('u2', 'i2', 'user', 'Second')];
    expect(planReplay(fork, 'i2', { topic: 'billing' }).seed?.state).toEqual({ topic: 'billing' });
  });
});

describe('planReplay of a fork', () => {
  it('keeps a seeded key a later run changed: the first copied event carries the seed state', () => {
    // Session A: run 1 sets topic=billing, run 2 sets topic=refund. Replaying run 2 seeds topic=billing.
    const original = [
      text('u1', 'i1', 'user', 'First'),
      text('m1', 'i1', 'bot', 'One', { actions: { stateDelta: { topic: 'billing' } } }),
      text('u2', 'i2', 'user', 'Second'),
      text('m2', 'i2', 'bot', 'Two', { actions: { stateDelta: { topic: 'refund' } } }),
    ];
    const first = planReplay(original, 'i2', { topic: 'refund' }).seed!;
    expect(first.state).toEqual({ topic: 'billing' });
    expect(first.events[0].customMetadata).toEqual({ 'acc.seedState': { topic: 'billing' } });
    // The fork: copied events (no deltas), then a run that changes topic. Replaying that run must still seed billing.
    const fork = [...first.events, text('u3', 'i3', 'user', 'Third'), text('m3', 'i3', 'bot', 'Three', { actions: { stateDelta: { topic: 'other' } } })];
    const again = planReplay(fork, 'i3', { topic: 'other' }).seed!;
    expect(again.state).toEqual({ topic: 'billing' });
  });
});

describe('hasPendingTool', () => {
  const call = (id: string): AdkEvent => ({ id: `c-${id}`, content: { role: 'model', parts: [{ functionCall: { id, name: 't' } }] } });
  const answer = (id: string): AdkEvent => ({ id: `r-${id}`, content: { role: 'user', parts: [{ functionResponse: { id, name: 't', response: {} } }] } });
  it('is true while a call has no answer', () => {
    expect(hasPendingTool([call('1')])).toBe(true);
    expect(hasPendingTool([call('1'), answer('1')])).toBe(false);
    expect(hasPendingTool([call('1'), answer('1'), call('2')])).toBe(true);
    expect(hasPendingTool(EVENTS)).toBe(false);
  });
});

describe('replayOffered', () => {
  const idle = { local: true, cloudOnly: false, live: false, running: false };
  it('is for an idle local chat only', () => {
    expect(replayOffered(idle)).toBe(true);
    expect(replayOffered({ ...idle, local: false })).toBe(false);
    expect(replayOffered({ ...idle, cloudOnly: true })).toBe(false);
    expect(replayOffered({ ...idle, live: true })).toBe(false);
    expect(replayOffered({ ...idle, running: true })).toBe(false);
  });
});
