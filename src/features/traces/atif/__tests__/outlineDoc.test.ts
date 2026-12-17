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

// An outline plus lazily filled steps is read by analyze() as the document it stands for (#672, Q12).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyze } from '../analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { blocksOf, fillDocument, lightDocument, type TraceOutlineDoc, type TraceStepsDoc } from '../outlineDoc.ts';
import { buildTrajectory } from '../../trajectory/model.ts';

const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as Record<string, unknown>;
const CASES: [string, string][] = [
  ['full_session.atif2', 'atif2/full_session.atif2.json'],
  ['workflow.atif2', 'atif2/workflow.atif2.json'],
  ['rfc_session.atif2', 'atif2/rfc_session.atif2.json'],
  ['langchain_tool_error.atif2', 'atif2/langchain_tool_error.atif2.json'],
  ['workflow.atif', 'atif2/workflow.atif.json'],
  ['adk_session.atif', 'golden/adk_session.atif.json'],
  ['claude_session.atif', 'golden/claude_session.atif.json'],
];
const modelOf = (doc: unknown): AtifModel => {
  const r = analyze(doc);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};
/** Route 8c's answer for ids `first` to `last`: whole steps, as the hub slices them. */
const stepsAnswer = (full: Record<string, unknown>, first: number, last: number): TraceStepsDoc => ({
  schema: 'trace-steps/v1',
  schema_version: full.schema_version as string,
  session_id: String(full.session_id ?? 's'),
  total_steps: (full.steps as unknown[]).length,
  steps: (full.steps as { step_id: number }[]).filter((s) => s.step_id >= first && s.step_id <= last),
  request_shared: ((full.extensions as Record<string, Record<string, unknown>> | undefined)?.['com.google.adk']?.request_shared ?? (full.extra as Record<string, unknown> | undefined)?.request_shared) as TraceStepsDoc['request_shared'],
});
const shape = (m: AtifModel) => buildTrajectory(m).rows.map((r) => [r.id, r.kind, r.name, r.parent, r.error, r.n]);

describe.each(CASES)('%s', (name, path) => {
  const full = read(path);
  const outline = read(`outline/${name}.outline.json`) as unknown as TraceOutlineDoc;
  const light = lightDocument(outline)!;

  it('opens from the outline with the same steps, tools, errors and totals as the whole document', () => {
    const a = modelOf(full);
    const b = modelOf(light);
    expect(b.steps.map((s) => [s.id, s.source, s.kind, s.calls.map((c) => c.name), s.error])).toEqual(a.steps.map((s) => [s.id, s.source, s.kind, s.calls.map((c) => c.name), s.error]));
    expect(b.errors).toEqual(a.errors);
    expect(b.tools.map((t) => t.name)).toEqual(a.tools.map((t) => t.name));
    expect(b.summary.sessionId).toBe(a.summary.sessionId);
    expect(b.summary.start).toBe(a.summary.start);
    expect(b.partial?.loaded.size).toBe(0);
    expect(a.partial).toBeUndefined();
  });

  it('draws the whole document’s context series and run end before any step is read', () => {
    const a = modelOf(full);
    const b = modelOf(light);
    expect([...b.series.context]).toEqual([...a.series.context]);
    expect(b.summary.peak).toBe(a.summary.peak);
    expect(b.summary.end).toBe(a.summary.end);
    expect(b.summary.duration).toBe(a.summary.duration);
  });

  it('draws the same tree rows', () => {
    expect(shape(modelOf(light)).map((r) => r.slice(0, 4))).toEqual(shape(modelOf(full)).map((r) => r.slice(0, 4)));
  });

  it('draws every row at the whole document’s time and length, tool calls by their own', () => {
    const times = (m: AtifModel) => buildTrajectory(m).rows.map((r) => [r.id, r.t, r.d]);
    expect(times(modelOf(light))).toEqual(times(modelOf(full)));
  });

  it('reads as the whole document once every step is filled', () => {
    const n = (full.steps as unknown[]).length;
    const filled = modelOf(fillDocument(light, stepsAnswer(full, 1, n)));
    const whole = modelOf(full);
    expect(filled.steps).toEqual(whole.steps);
    expect(filled.summary).toEqual(whole.summary);
    expect(filled.raw.steps).toEqual(whole.raw.steps);
    expect(filled.raw.extra).toEqual(whole.raw.extra);
    expect(filled.partial?.loaded.size).toBe(n);
  });
});

describe('a light document', () => {
  const outline: TraceOutlineDoc = {
    schema: 'trace-outline/v1',
    schema_version: 'ATIF-v1.8',
    session_id: 's',
    agent: { name: 'bot' },
    steps: [
      { step_id: 1, source: 'user', tool_names: [], error: false, preview: 'hi there', has_message: true, timestamp: '2026-01-01T00:00:00Z' },
      { step_id: 2, source: 'agent', tool_names: ['a'], error: true, preview: 'a result, not narration', timestamp: '2026-01-01T00:00:01Z', metrics: { prompt_tokens: 10, completion_tokens: 2 } },
      { step_id: 3, source: 'agent', tool_names: [], error: false, preview: 'done', has_message: true },
    ],
  };
  const light = lightDocument(outline)!;

  it('takes a preview for the message only when the row says it is one', () => {
    const m = modelOf(light);
    expect(m.steps.map((s) => s.kind)).toEqual(['user', 'tool', 'agent']);
    expect(m.steps[1].message).toBe('');
    expect(m.steps[0].message).toBe('hi there');
  });

  it('marks the failed step and keeps its metrics', () => {
    const m = modelOf(light);
    expect(m.errors).toEqual([1]);
    expect(m.steps[1].metrics?.prompt).toBe(10);
  });

  it('fills a step by id without touching the others, and says which are in', () => {
    const answer: TraceStepsDoc = { schema: 'trace-steps/v1', session_id: 's', total_steps: 3, steps: [{ step_id: 2, source: 'agent', message: 'looking', tool_calls: [{ tool_call_id: 'c', function_name: 'a', arguments: { q: 1 } }], observation: { results: [{ source_call_id: 'c', content: 'the result' }] } }], request_shared: { system: { s1: 'be brief' } } };
    const filled = fillDocument(light, answer);
    const m = modelOf(filled);
    expect([...m.partial!.loaded]).toEqual([2]);
    expect(m.steps[1].calls[0].result).toBe('the result');
    expect(m.steps[1].calls[0].argsText).toContain('"q"');
    expect(m.steps[0].message).toBe('hi there');
    expect((m.raw.extra as { request_shared: unknown }).request_shared).toEqual({ system: { s1: 'be brief' } });
    // The light document is not changed: each fill is a new document.
    expect(modelOf(light).partial!.loaded.size).toBe(0);
  });

  it('ignores a step the document does not hold', () => {
    const filled = fillDocument(light, { schema: 'trace-steps/v1', session_id: 's', total_steps: 3, steps: [{ step_id: 9, source: 'agent', message: 'x' }] });
    expect(modelOf(filled).steps).toHaveLength(3);
  });

  it('has no light form for a bundle', () => {
    expect(lightDocument({ ...outline, schema_version: 'ATIF-v2.0', trajectories: [{ trajectory_id: 'a' }] })).toBeNull();
  });
});

describe('blocksOf', () => {
  it('covers ids with aligned blocks of 100', () => {
    expect(blocksOf([1, 50, 100])).toEqual([[1, 100]]);
    expect(blocksOf([101, 3])).toEqual([[1, 100], [101, 200]]);
    expect(blocksOf([0, -1, 1.5])).toEqual([]);
  });
});
