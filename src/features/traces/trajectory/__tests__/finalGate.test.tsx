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

// The final-gate fixes: the band counts ATIF steps, one legend of pin kinds, estimates marked, a 1.x AgentTool run has no
// one context, the Context table windows around the open call, Other fields fold plain lists.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import type { AdkSpan } from '../../../../platform/core/adkTypes.ts';
import { spansToAtif } from '../../../../platform/traces/spansToAtif.ts';
import { niceMax } from '../TrajectoryBand.tsx';
import { buildTrajectory } from '../model.ts';
import { defaultContextStepIndex, hasRunContext } from '../stepViewsModel.ts';
import { leavesOf } from '../otherFields.ts';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun, manyRun, richRun } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterEach(() => {
  cleanup();
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});

const show = (model: AtifModel, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={model} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

describe('the band axis counts ATIF steps', () => {
  it('labels ticks with step ids up to the step count, and the slider spans the steps', () => {
    const model = coreRun();
    show(model);
    const band = document.getElementById('tv-band')!;
    const ticks = Array.from(band.querySelectorAll('[data-ticks] span')).map((e) => Number(e.textContent));
    expect(ticks.length).toBeGreaterThan(0);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(model.steps.length);
    const slider = screen.getByRole('slider', { name: /Run timeline/ });
    expect(slider.getAttribute('aria-valuemax')).toBe(String(model.steps.length));
  });

  it('Next moves one ATIF step, so "Step N of M" changes each press', () => {
    const model = richRun();
    show(model);
    const slider = screen.getByRole('slider', { name: /Run timeline/ });
    const seen: string[] = [];
    for (let k = 0; k < 3; k++) {
      act(() => void fireEvent.click(document.getElementById('tv-band-next')!));
      seen.push(slider.getAttribute('aria-valuenow') ?? '');
    }
    expect(new Set(seen).size).toBe(3);
    expect(Number(seen[2])).toBeLessThanOrEqual(model.steps.length);
  });
});

describe('the legend and the strips', () => {
  it('names only pin kinds, never the strips’ own names, and titles each strip button', () => {
    show(richRun());
    const legend = document.querySelector('[data-legend]');
    const strips = Array.from(document.querySelectorAll('[data-strip] button'));
    for (const b of strips) expect(b.getAttribute('title')).toBeTruthy();
    const names = strips.map((b) => b.getAttribute('title')?.split(' \u00b7 ')[0] ?? '');
    for (const n of names) expect(legend?.textContent ?? '').not.toContain(n);
  });
});

describe('the chart scale', () => {
  it('rounds the top gridline in finer steps (2.7k reads 3k, not 5k)', () => {
    expect(niceMax(2700)).toBe(3000);
    expect(niceMax(1800)).toBe(2000);
    expect(niceMax(120)).toBe(150);
  });
});

describe('estimates are marked', () => {
  it('prefixes the band peak and readout with ~ and names the basis, when the run has no measured tokens', () => {
    const doc = JSON.parse(JSON.stringify(coreRun().raw));
    for (const st of doc.steps) delete st.metrics;
    const r = analyze(doc);
    if (r.ok === false) throw new Error(r.error);
    expect(r.model.summary.measured).toBe(false);
    show(r.model);
    const label = document.querySelector('[data-peak-label]') as HTMLElement | null;
    expect(label?.textContent).toMatch(/^~Peak /);
    expect(label?.getAttribute('title')).toBeNull();
    fireEvent.mouseEnter(label!);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toMatch(/text length/i);
  });
});

describe('an AgentTool run in a 1.x document has no one context', () => {
  const NS = 1e6;
  const T0 = Date.parse('2026-11-01T10:00:00Z') * NS;
  const sp = (name: string, id: string, parent: string | null, a: number, b: number, attributes: Record<string, unknown> = {}): AdkSpan => ({ name, span_id: id, trace_id: 't1', parent_span_id: parent, start_time: T0 + a * NS, end_time: T0 + b * NS, attributes });
  const llm = (id: string, parent: string, a: number, text: string, extra: unknown[] = []) =>
    sp('call_llm', id, parent, a, a + 100, {
      'gen_ai.usage.input_tokens': 100,
      'gen_ai.usage.output_tokens': 10,
      'gcp.vertex.agent.llm_response': JSON.stringify({ content: { role: 'model', parts: [{ text }, ...extra] } }),
    });

  it('marks the child agent’s model calls and drops the run-level line', () => {
    const spans = [
      sp('invoke_agent coordinator', 'a', null, 0, 900, { 'gen_ai.agent.name': 'coordinator' }),
      llm('l1', 'a', 10, 'asking', [{ function_call: { id: 'fc', name: 'researcher', args: { request: 'x' } } }]),
      sp('execute_tool researcher', 't', 'a', 200, 700, { 'gen_ai.tool.name': 'researcher', 'gen_ai.tool.call.id': 'fc' }),
      sp('invoke_agent researcher', 'b', 't', 210, 690, { 'gen_ai.agent.name': 'researcher' }),
      llm('l2', 'b', 220, 'child answer'),
      llm('l3', 'a', 750, 'done'),
    ];
    const doc = spansToAtif(spans, { app: 'app', sessionId: 's' });
    const r = analyze(doc);
    if (r.ok === false) throw new Error(r.error);
    const marked = r.model.steps.filter((st) => (st.extra as { agent_tool?: unknown } | null)?.agent_tool);
    expect(marked.length).toBe(1);
    expect(hasRunContext(buildTrajectory(r.model))).toBe(false);
    show(r.model);
    const band = document.getElementById('tv-band')!;
    expect(band.textContent).toContain('Tokens per call');
    expect(band.querySelector('[data-peak]')).toBeNull();
  });
});

describe('Context reads around the open call', () => {
  it('a step with no model call opens at the next model call, not the peak', () => {
    const model = manyRun(60);
    const user = model.steps.findIndex((s) => s.source !== 'agent');
    const next = model.steps.findIndex((s, i) => i > user && s.source === 'agent');
    expect(defaultContextStepIndex(model, user)).toBe(next);
  });

  it('draws a window of calls with Show later, not the whole table', () => {
    const model = manyRun(400);
    show(model, { initialMode: 'context' });
    const rowsDrawn = document.querySelectorAll('[id^="adk-trace-run-context-row-"]').length;
    expect(rowsDrawn).toBeGreaterThan(0);
    expect(rowsDrawn).toBeLessThanOrEqual(101);
  });
});

describe('Other fields fold a list of plain values into one line', () => {
  it('keeps token ids as one row', () => {
    const rows = leavesOf({ metrics: { prompt_token_ids: Array.from({ length: 500 }, (_, i) => i), cost_source: 'x' } });
    expect(rows.filter(([p]) => p.startsWith('metrics.prompt_token_ids'))).toHaveLength(1);
    expect(rows.length).toBe(2);
  });
});

describe('the card header', () => {
  it('holds only the full-screen toggle when the mode switch is in the page header and the mode is Context', () => {
    show(richRun(), { modeSwitch: 'external', mode: 'context', onModeChange: () => {} });
    const card = screen.getByRole('region', { name: 'Steps' });
    const head = card.firstElementChild as HTMLElement;
    expect(within(head).queryByRole('radiogroup')).toBeNull();
    expect(within(head).queryByRole('tablist')).toBeNull();
    expect(within(head).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Full screen']);
  });
});
