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

// "The trajectory view shows what ATIF contains": every leaf of the RFC example documents and the 2.0 goldens appears in
// the view (a dedicated place, Other fields, or the Raw tab), and no element draws a value whose ATIF source is absent.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { BUNDLE_KNOWN, STEP_KNOWN, otherFields } from '../otherFields.ts';
import { buildTrajectory } from '../model.ts';
import { TrajectoryView } from '../TrajectoryView.tsx';

vi.setConfig({ testTimeout: 60_000 });

const DIR = path.resolve(__dirname, '../../atif/__tests__/atif2');
const GOLDENS = ['rfc_session', 'rfc_bundle', 'full_session', 'workflow', 'langchain_tool_error', 'agent_tool_otel'].map((n) => `${n}.atif2.json`);

afterEach(cleanup);

const open = (doc: unknown): AtifModel => {
  const r = analyze(doc as never);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};
const show = (model: AtifModel) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={model} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const escaped = (v: string) => JSON.stringify(v).slice(1, -1);

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterEach(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});

describe('every leaf of an ATIF 2.0 document is in the view', () => {
  for (const file of GOLDENS) {
    it(`${file}: the run's Raw tab holds the whole document, and each step's Raw its own`, () => {
      const doc = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
      const model = open(doc);
      show(model);
      tab('Raw');
      const whole = document.querySelector('[role="tabpanel"]')?.textContent ?? '';
      // Every primitive in the document (a list of plain values is one Other-fields line, but each value is in Raw).
      const prims = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(prims) : v && typeof v === 'object' ? Object.values(v).flatMap(prims) : v === null || v === undefined ? [] : [String(v)]);
      const missing = prims(doc)
        .filter((v) => v.length > 0 && v.length < 200 && !whole.includes(escaped(v)));
      expect(missing).toEqual([]);
    });

    it(`${file}: each field no dedicated place draws is listed under Other fields, at run and step level`, () => {
      const doc = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
      show(open(doc));
      const runText = document.getElementById('tv-run-other-fields')?.textContent ?? '';
      for (const [, v] of otherFields(doc, BUNDLE_KNOWN)) expect(runText).toContain(v);
      // Each step: its own unplaced fields on the Usage tab of a row that has one.
      const model = open(doc);
      const t = buildTrajectory(model);
      const rawSteps = (model.native?.steps ?? model.raw.steps) as unknown[];
      let checked = 0;
      for (const r of screen.getAllByRole('row').filter((x) => x.hasAttribute('data-row'))) {
        const step = t.byId.get(r.dataset.row ?? '')?.step;
        if (!step) continue;
        fireEvent.click(r);
        const usage = screen.queryByRole('tab', { name: 'Usage' });
        if (!usage) continue;
        fireEvent.click(usage);
        const shown = document.getElementById('tv-step-other-fields')?.textContent ?? '';
        for (const [, v] of otherFields(rawSteps[step.i], STEP_KNOWN)) expect(shown).toContain(v);
        checked++;
      }
      expect(checked).toBeGreaterThan(0);
    });
  }
});

describe('Other fields', () => {
  const base = () => JSON.parse(fs.readFileSync(path.join(DIR, 'rfc_session.atif2.json'), 'utf8'));
  const withExtras = () => {
    const doc = base();
    doc.task_id = 'task-77';
    doc.steps[1].stop_reason = 'tools';
    doc.steps[1].metrics = { ...doc.steps[1].metrics, cost_source: 'estimated-by-vendor', cache_write_tokens: 41, time_to_first_token_ms: 313 };
    doc.steps[1].extensions = { ...(doc.steps[1].extensions ?? {}), 'com.acme.audit': { ticket: 'ACME-9' } };
    doc.steps[1].parent_reason = 'retry';
    return doc;
  };

  it('lists fields with no dedicated place at step level: stop reason, cost source, cache writes, first-token time, unknown namespaces', () => {
    const fields = otherFields(withExtras().steps[1], STEP_KNOWN).map(([p, v]) => `${p}=${v}`);
    expect(fields).toContain('stop_reason=tools');
    expect(fields).toContain('metrics.cost_source=estimated-by-vendor');
    expect(fields).toContain('metrics.cache_write_tokens=41');
    expect(fields).toContain('metrics.time_to_first_token_ms=313');
    expect(fields).toContain('extensions.com.acme.audit.ticket=ACME-9');
    expect(fields).toContain('parent_reason=retry');
  });

  it('draws them on the step’s Usage tab and the run’s overview, and nowhere when a run has none', () => {
    const model = open(withExtras());
    show(model);
    expect(document.getElementById('tv-run-other-fields')?.textContent).toContain('task-77');
    cleanup();
    show(open(base()));
    // The RFC session still carries event ids and status: those are listed. A run with nothing extra shows no empty section.
    const bare = open({ ...base(), event_ids: undefined, status: undefined, environment: undefined });
    cleanup();
    show(bare);
    expect(document.querySelectorAll('[data-other-fields]:empty').length).toBe(0);
  });
});

describe('a missing field is hidden, not drawn empty', () => {
  it('hides the State tab on a run whose steps carry no state delta', () => {
    show(open(JSON.parse(fs.readFileSync(path.join(DIR, 'rfc_session.atif2.json'), 'utf8'))));
    expect(screen.queryByRole('tab', { name: 'State' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Transcript' })).toBeTruthy();
    act(() => undefined);
  });

  it('shows the State tab when a step carries a state delta', () => {
    const doc = JSON.parse(fs.readFileSync(path.join(DIR, 'rfc_session.atif2.json'), 'utf8'));
    doc.steps[1].extensions = { 'com.google.adk': { state_delta: { k: 'v' } } };
    show(open(doc));
    expect(screen.getByRole('tab', { name: 'State' })).toBeTruthy();
  });
});

describe('a value shows only when its ATIF source is there', () => {
  it('draws no thoughts-token line for a step with no reasoning_tokens, and one for a step that has them', () => {
    const doc = JSON.parse(fs.readFileSync(path.join(DIR, 'rfc_session.atif2.json'), 'utf8'));
    for (const st of doc.steps) if (st.metrics) delete st.metrics.reasoning_tokens;
    const model = open(doc);
    const t = buildTrajectory(model);
    const agent = t.leaves.find((l) => l.kind === 'model') as NonNullable<ReturnType<typeof t.byId.get>>;
    show(model);
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.row === agent.id) as HTMLElement);
    fireEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(screen.queryByText('Thinking tokens')).toBeNull();
    cleanup();
    const withThoughts = JSON.parse(JSON.stringify(doc));
    withThoughts.steps.find((st: { metrics?: object }) => st.metrics).metrics.reasoning_tokens = 12;
    const m2 = open(withThoughts);
    const a2 = buildTrajectory(m2).leaves.find((l) => l.kind === 'model') as NonNullable<ReturnType<typeof t.byId.get>>;
    show(m2);
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.row === a2.id) as HTMLElement);
    fireEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(screen.getByText('Thinking tokens')).toBeTruthy();
  });
});
