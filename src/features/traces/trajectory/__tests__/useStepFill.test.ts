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

// A run opened from its outline fills steps by block of 100, once each, and keeps them (#672).
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { lightDocument, type TraceOutlineDoc, type TraceStepsDoc } from '../../atif/outlineDoc.ts';
import type { StepLoader } from '../../data/openTrace.ts';
import { useStepFill } from '../useStepFill.ts';

const N = 250;
const outline: TraceOutlineDoc = {
  schema: 'trace-outline/v1',
  schema_version: 'ATIF-v1.8',
  session_id: 's',
  agent: { name: 'bot' },
  steps: Array.from({ length: N }, (_, i) => ({ step_id: i + 1, source: i === 0 ? 'user' : 'agent', tool_names: ['t'], error: false, preview: '→ t' })),
};
const modelOf = (doc: unknown): AtifModel => {
  const r = analyze(doc);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};
const full = (id: number) => ({ step_id: id, source: id === 1 ? 'user' : 'agent', message: `m${id}`, tool_calls: [{ tool_call_id: `c${id}`, function_name: 't', arguments: { id } }], observation: { results: [{ source_call_id: `c${id}`, content: `r${id}` }] } });

const light = (): AtifModel => modelOf(lightDocument(outline));

function loader(over: Partial<StepLoader> = {}) {
  const steps = vi.fn(async (first: number, last: number): Promise<TraceStepsDoc> => ({ schema: 'trace-steps/v1', session_id: 's', total_steps: N, steps: Array.from({ length: Math.min(last, N) - first + 1 }, (_, i) => full(first + i)) }));
  return { steps, whole: vi.fn(async () => ({ schema_version: 'ATIF-v1.8', session_id: 's', steps: Array.from({ length: N }, (_, i) => full(i + 1)) })), ...over } as StepLoader & { steps: typeof steps };
}

describe('useStepFill', () => {
  it('reads the block of an opened step once, and the model then holds its content', async () => {
    const l = loader();
    const first = light();
    const { result } = renderHook(() => useStepFill(first, l));
    expect(result.current.stateOf(5)).toBe('loading');
    act(() => result.current.ensure([5]));
    act(() => result.current.ensure([6]));
    await waitFor(() => expect(result.current.stateOf(5)).toBe('full'));
    expect(l.steps).toHaveBeenCalledTimes(1);
    expect(l.steps).toHaveBeenCalledWith(1, 100, expect.anything());
    expect(result.current.model.steps[4].calls[0].result).toBe('r5');
    expect(result.current.stateOf(150)).toBe('loading');
  });

  it('reads the next block too when the step is near the edge', async () => {
    const l = loader();
    const first = light();
    const { result } = renderHook(() => useStepFill(first, l));
    act(() => result.current.ensure([95]));
    await waitFor(() => expect(result.current.stateOf(101)).toBe('full'));
    expect(l.steps.mock.calls.map((c) => c[0]).sort()).toEqual([1, 101]);
  });

  it('keeps the outline model while nothing is read, and a whole document untouched', () => {
    const light = modelOf(lightDocument(outline));
    const a = renderHook(() => useStepFill(light, loader()));
    expect(a.result.current.model).toBe(light);
    const whole = modelOf({ schema_version: 'ATIF-v1.8', session_id: 's', steps: [full(1)] });
    const l = loader();
    const b = renderHook(() => useStepFill(whole, l));
    act(() => b.result.current.ensure([1]));
    expect(l.steps).not.toHaveBeenCalled();
    expect(b.result.current.model).toBe(whole);
    expect(b.result.current.stateOf(1)).toBe('full');
  });

  it('says a read failed, and reads again on retry', async () => {
    const l = loader();
    l.steps.mockRejectedValueOnce(new Error('boom'));
    const first = light();
    const { result } = renderHook(() => useStepFill(first, l));
    act(() => result.current.ensure([3]));
    await waitFor(() => expect(result.current.stateOf(3)).toBe('failed'));
    act(() => result.current.retry(3));
    await waitFor(() => expect(result.current.stateOf(3)).toBe('full'));
    expect(l.steps).toHaveBeenCalledTimes(2);
  });

  it('hands over the whole document and model from one read of route 8 for a download and an eval case', async () => {
    const l = loader();
    const first = light();
    const { result } = renderHook(() => useStepFill(first, l));
    expect(((await result.current.document()) as { steps: unknown[] }).steps).toHaveLength(N);
    expect((await result.current.whole())?.steps[200].calls[0].result).toBe('r201');
    expect(l.whole).toHaveBeenCalledTimes(1);
  });

  it('rejects when route 8 cannot be read, never handing over the outline, and reads again after a failure', async () => {
    const whole = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(null);
    const l = loader({ whole });
    const first = light();
    const { result } = renderHook(() => useStepFill(first, l));
    await expect(result.current.document()).rejects.toThrow();
    await waitFor(() => expect(result.current.wholeState).toBe('failed'));
    await expect(result.current.document()).rejects.toThrow('could not be read');
    expect(whole).toHaveBeenCalledTimes(2);
    await expect(result.current.whole()).rejects.toThrow();
  });

  it('starts clean when the outline changes: a new run reads its own blocks, and a late answer of the old one is dropped', async () => {
    let tag = 'A';
    let release: () => void = () => {};
    const slow = new Promise<void>((r) => (release = r));
    const steps = vi.fn(async (first: number, last: number): Promise<TraceStepsDoc> => {
      if (tag === 'A' && first === 101) await slow;
      return { schema: 'trace-steps/v1', session_id: 's', total_steps: N, steps: Array.from({ length: Math.min(last, N) - first + 1 }, (_, i) => ({ ...full(first + i), message: `${tag}${first + i}` })) };
    });
    const l = loader({ steps });
    const a = light();
    const b = light();
    const { result, rerender } = renderHook(({ m }) => useStepFill(m, l), { initialProps: { m: a } });
    act(() => result.current.ensure([5]));
    act(() => result.current.ensure([150]));
    await waitFor(() => expect(result.current.stateOf(5)).toBe('full'));
    tag = 'B';
    rerender({ m: b });
    expect(result.current.stateOf(5)).toBe('loading');
    act(() => result.current.ensure([5]));
    await waitFor(() => expect(result.current.stateOf(5)).toBe('full'));
    expect(result.current.model.steps[4].message).toBe('B5');
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.stateOf(150)).toBe('loading');
  });

  it('fails a block that leaves a step out at the same count, and reads again on retry with the block loading meanwhile', async () => {
    let calls = 0;
    const steps = vi.fn(async (f: number, t: number): Promise<TraceStepsDoc> => {
      calls++;
      if (calls > 1) await new Promise((r) => setTimeout(r, 30));
      return { schema: 'trace-steps/v1', session_id: 's', total_steps: N, steps: Array.from({ length: Math.min(t, N) - f + 1 }, (_, i) => full(f + i)).slice(calls === 1 ? 1 : 0) };
    });
    const first = light();
    const a = renderHook(() => useStepFill(first, loader({ steps })));
    act(() => a.result.current.ensure([1]));
    await waitFor(() => expect(a.result.current.stateOf(1)).toBe('failed'));
    act(() => a.result.current.retry(1));
    expect(a.result.current.stateOf(1)).toBe('loading');
    await waitFor(() => expect(a.result.current.stateOf(1)).toBe('full'));
  });

  it('accepts a run that grew while every asked-for step is there', async () => {
    const grown = loader({ steps: vi.fn(async (f: number, t: number) => ({ total_steps: N + 40, steps: Array.from({ length: Math.min(t, N) - f + 1 }, (_, i) => full(f + i)) })) as never });
    const first = light();
    const { result } = renderHook(() => useStepFill(first, grown));
    act(() => result.current.ensure([1]));
    await waitFor(() => expect(result.current.stateOf(1)).toBe('full'));
  });

  it('says the run changed when it has fewer steps, or a step is gone next to another count, and Reload asks the page to read the outline again', async () => {
    const reload = vi.fn();
    const fewer = loader({ steps: vi.fn(async () => ({ total_steps: N - 5, steps: [] })) as never });
    const a = light();
    const x = renderHook(() => useStepFill(a, fewer, reload));
    act(() => x.result.current.ensure([1]));
    await waitFor(() => expect(x.result.current.stateOf(1)).toBe('stale'));
    act(() => x.result.current.reload());
    expect(reload).toHaveBeenCalledTimes(1);
    const gone = loader({ steps: vi.fn(async () => ({ total_steps: N + 1, steps: [full(2)] })) as never });
    const b = light();
    const y = renderHook(() => useStepFill(b, gone));
    act(() => y.result.current.ensure([1]));
    await waitFor(() => expect(y.result.current.stateOf(1)).toBe('stale'));
  });

  it('drops the whole read of a run that was left, so an eval case never opens for the wrong run', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const l = loader({ whole: vi.fn(async () => { await gate; return { schema_version: 'ATIF-v1.8', session_id: 's', steps: [full(1)] }; }) as never });
    const a = light();
    const b = light();
    const { result, rerender } = renderHook(({ m }) => useStepFill(m, l), { initialProps: { m: a } });
    const read = result.current.whole();
    const settled = expect(read).rejects.toThrow('changed');
    rerender({ m: b });
    release();
    await settled;
  });
});
