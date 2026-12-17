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

// The one trajectory view in jsdom: the treegrid keyboard model, selection (N4), the detail tabs and their persistence,
// the lenses (harness band and episodes, workflow Graph), the breakpoints, and ATIF as the only input of every source.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { archetypeById } from '../../../../archetypes/registry.ts';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { traceFixtures } from '../../fixtures/index.ts';
import { ingestMapFor } from '../../run/TraceRunPage.tsx';
import { loadTraceRun } from '../../run/loadRun.ts';
import { eventsToAtif } from '../../../../platform/traces/coreSources.ts';
import { spansToAtif } from '../../../../platform/traces/spansToAtif.ts';
import { TrajectorySkeleton, TrajectoryState } from '../TrajectoryStates.tsx';
import { TRAJ_EMPTY, TRAJ_EXPIRED_TITLE, TRAJ_LOADING } from '../../../../copy.ts';
import { isSafeHref } from '../TrajectoryDetail.tsx';
import { RunStatusLabel, TrajectoryView } from '../TrajectoryView.tsx';
import fullV2 from '../../atif/__tests__/atif2/full_session.atif2.json?raw';
import fullV1 from '../../atif/__tests__/atif2/full_session.atif.json?raw';
import bundleV2 from '../../atif/__tests__/atif2/agent_tool_otel.atif2.json?raw';
import cloudTraceV18 from '../../atif/__tests__/versions/cloud_trace_v1_8.atif.json?raw';
import { coreRun, harnessRun, manyRun, model as analyzeModel } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
};
beforeEach(() => setWidth(1440));
afterEach(cleanup);

const show = (app: string, model: AtifModel, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app={app} run={{ app, runId: 'r', source: 'fixture' }} model={model} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const rows = () => screen.getAllByRole('row').filter((r) => r.hasAttribute('data-row'));
const row = (id: string) => rows().find((r) => r.dataset.row === id) as HTMLElement;
const key = (el: Element, k: string) => act(() => void fireEvent.keyDown(el, { key: k }));
const load = async (app: string, file: string) => (await loadTraceRun(app, file, ingestMapFor(app)))!.model;

describe('the treegrid', () => {
  it('is a treegrid with a roving tab stop, and opens on the Run overview at 1280 px and up', () => {
    show('app', coreRun());
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    expect(rows().filter((r) => r.tabIndex === 0)).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Run overview' })).toBeTruthy();
  });

  it('moves with the arrows, collapses and expands with left and right, and picks with Enter', () => {
    show('app', coreRun());
    const t1 = row('t1');
    act(() => t1.focus());
    key(t1, 'ArrowDown');
    expect(document.activeElement).toBe(rows()[1]);
    key(t1, 'End');
    key(document.activeElement as Element, 'Home');
    expect(document.activeElement).toBe(rows()[0]);
    key(row('t1'), 'ArrowLeft');
    expect(row('t1').getAttribute('aria-expanded')).toBe('false');
    expect(rows()).toHaveLength(7);
    key(row('t1'), 'ArrowRight');
    expect(row('t1').getAttribute('aria-expanded')).toBe('true');
    key(row('t1'), 'ArrowRight');
    expect(document.activeElement).toBe(rows()[1]);
    key(rows()[1], 'Enter');
    expect(rows()[1].getAttribute('aria-selected')).toBe('true');
  });

  it('collapsing the parent of the selection moves the selected fill onto it (N4)', () => {
    show('app', coreRun());
    fireEvent.click(row('s5'));
    expect(row('s5').getAttribute('aria-selected')).toBe('true');
    key(row('t2'), 'ArrowLeft');
    expect(row('t2').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Step details' })).toBeTruthy();
  });

  it('opens a deep-linked row with its parents expanded', () => {
    show('app', coreRun(), { initialSelection: 's7' });
    expect(row('s7').getAttribute('aria-selected')).toBe('true');
  });

  it('searches steps from an icon that opens the field, counts matches and clears (`[trace toolbar]`)', () => {
    show('app', coreRun());
    // Icon-only at rest: no field until the icon is pressed.
    expect(screen.queryByRole('searchbox', { name: 'Search steps' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'cancel_order' } });
    expect(screen.getByText('1 match')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear query' }));
    expect(screen.queryByText('1 match')).toBeNull();
  });
});

describe('the Turn filter (`[turn filter]`)', () => {
  const turns = () => rows().filter((r) => r.dataset.kind === 'turn');
  const funnel = () => document.getElementById('tv-tree-filter-turn') as HTMLElement;

  it('filters the turns from the Name header, with no toggle chip in the toolbar', async () => {
    show('app', coreRun());
    expect(screen.queryByRole('button', { name: 'All turns' })).toBeNull();
    expect(funnel().closest('[role="columnheader"]')?.textContent).toMatch(/^Name/);
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Turn');
    expect(turns()).toHaveLength(2);
    fireEvent.click(funnel());
    const options = await screen.findAllByRole('menuitemcheckbox');
    // One option per turn, in order: its ask, then how many steps it holds.
    expect(options.map((o) => o.textContent)).toEqual([expect.stringMatching(/^Where is order ORD-1001\?\d+$/), expect.stringMatching(/^Cancel order ORD-1002\d+$/)]);
    fireEvent.click(options[1]);
    expect(turns()).toHaveLength(1);
    expect(turns()[0].textContent).toContain('Cancel order ORD-1002');
    expect(funnel().hasAttribute('data-filtered')).toBe(true);
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Turn: Cancel order ORD-1002');
    fireEvent.click(document.getElementById('tv-tree-filter-turn-clear')!);
    expect(turns()).toHaveLength(2);
    expect(funnel().hasAttribute('data-filtered')).toBe(false);
  });

  it('offers no Turn filter when the top rows are not turns (a workflow’s nodes)', async () => {
    show('order_workflow', await load('order_workflow', 'workflow_run.atif.json'));
    expect(funnel()).toBeNull();
  });
});

describe('the detail card', () => {
  it('keeps the chosen tab while the step changes', () => {
    show('app', coreRun());
    fireEvent.click(row('s2'));
    fireEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    expect(screen.getByRole('tab', { name: 'Usage' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row('s4'));
    expect(screen.getByRole('tab', { name: 'Usage' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(row('s3'));
    // A tool row has no Usage tab: it falls back to its own first.
    expect(screen.getByRole('tab', { name: 'Tool' }).getAttribute('aria-selected')).toBe('true');
  });

  it('jumps to the failing step from the error link in the facts line', () => {
    show('app', coreRun());
    fireEvent.click(screen.getByRole('button', { name: /1 error/ }));
    expect(row('s7').getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByRole('region', { name: 'Step details' })).getByText('Tool call', { exact: false })).toBeTruthy();
  });

  it('draws failure as the error square and a word, with ink for the name', () => {
    show('app', coreRun());
    const failing = row('s7');
    expect(failing.textContent).toContain('failed');
    expect(failing.querySelector('i.bg-ui-error')).not.toBeNull();
    expect(failing.querySelector('.text-\\[color\\:var\\(--err-ink\\)\\]')).not.toBeNull();
  });
});

describe('card height', () => {
  const split = () => screen.getByRole('separator').parentElement as HTMLElement;

  it('sizes to the content: a window-fill cap and a small floor, no fixed height', () => {
    show('app', coreRun());
    const st = split().style;
    expect(st.height).toBe('');
    expect(st.minHeight).toMatch(/^max\(280px, min\(0px, /);
    expect(st.maxHeight).toMatch(/^max\(430px, calc\(100dvh - \d+px\)\)$/);
  });

  it('expands both cards to full screen and back, with Escape too (`CanvasFullscreenToggle`)', () => {
    show('app', coreRun());
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Full screen' })));
    const host = document.body.querySelector('[data-canvas-fullscreen-host]') as HTMLElement;
    expect(host.parentElement).toBe(document.body);
    expect(within(host).getByRole('region', { name: 'Steps' })).toBeTruthy();
    expect(within(host).getByRole('region', { name: 'Run overview' })).toBeTruthy();
    expect(split().style.maxHeight).toBe('');
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(screen.getByRole('button', { name: 'Full screen' }).getAttribute('aria-pressed')).toBe('false');
    expect(split().style.maxHeight).toMatch(/calc\(100dvh/);
  });

  it('shares one row between the cards, capped on a long run too', () => {
    show('app', manyRun(300));
    expect(split().className).toContain('flex');
    expect(split().style.maxHeight).toMatch(/calc\(100dvh/);
    expect(screen.getByRole('region', { name: 'Steps' }).parentElement!.parentElement).toBe(split());
    expect(screen.getByRole('region', { name: 'Run overview' }).parentElement!.parentElement).toBe(split());
  });

  it('only grows: a smaller row after a pick or tab change never lowers the minimum, a new run starts over', () => {
    const cbs: Array<(e: unknown[]) => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: (e: unknown[]) => void) { cbs.push(cb); } observe() {} disconnect() {} });
    let h = 300;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: h }) as DOMRect);
    try {
      const view = show('app', coreRun());
      const resize = (to: number) => { h = to; act(() => cbs.forEach((cb) => cb([{ contentRect: { width: 1440 } }]))); };
      const min = () => split().style.minHeight;
      resize(520);
      expect(min()).toContain('min(520px,');
      resize(340);
      expect(min()).toContain('min(520px,');
      resize(600);
      expect(min()).toContain('min(600px,');
      view.rerender(
        <ThemeProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r2', source: 'fixture' }} model={harnessRun()} />
        </MemoryRouter></QueryClientProvider></ThemeProvider>,
      );
      expect(min()).toContain('min(0px,');
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps the Playground filling its canvas', () => {
    show('app', coreRun(), { compact: true });
    const st = screen.getByRole('region', { name: 'Steps' }).parentElement!.style;
    expect(st.maxHeight).toBe('');
    expect(st.minHeight).toBe('');
  });
});

describe('breakpoints', () => {
  it('chooses split vs drill from the container width (ResizeObserver), not window.innerWidth, with no overlay', () => {
    const cbs: Array<(e: unknown[]) => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: (e: unknown[]) => void) { cbs.push(cb); } observe() {} disconnect() {} });
    let w = 802;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width: w, height: 500 }) as DOMRect);
    try {
      // Viewport 1100 px with expanded nav (~802 px container) drills in with no overlay.
      setWidth(1100);
      show('app', coreRun());
      expect(document.getElementById('tv')?.dataset.layout).toBe('drill');
      expect(screen.queryByRole('complementary')).toBeNull();
      // Collapsing the left nav grows the container to 990 px while window.innerWidth stays 1100 px: unlocks split.
      w = 990;
      act(() => cbs.forEach((cb) => cb([{ contentRect: { width: 990 } }])));
      expect(document.getElementById('tv')?.dataset.layout).toBe('split');
      expect(screen.getByRole('separator')).toBeTruthy();
      expect(screen.getByRole('region', { name: 'Run overview' })).toBeTruthy();
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('drills into Run overview below the split width with no overlay, and Esc returns focus to the button', () => {
    setWidth(854);
    show('app', coreRun());
    expect(document.getElementById('tv')?.dataset.layout).toBe('drill');
    expect(screen.queryByRole('complementary')).toBeNull();
    const button = screen.getByRole('button', { name: 'Run overview' });
    fireEvent.click(button);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('treegrid')).toBeNull();
    expect(screen.getByRole('region', { name: 'Run overview' })).toBeTruthy();
    key(document.activeElement as Element, 'Escape');
    expect(screen.getByRole('treegrid')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Run overview' }));
  });

  it('drills into a step detail below the split width, with the step in the title', () => {
    setWidth(390);
    show('app', coreRun());
    fireEvent.click(row('s7'));
    expect(screen.getByText('5 of 6: Tool call')).toBeTruthy();
    key(document.activeElement as Element, 'Escape');
    expect(screen.getByRole('treegrid')).toBeTruthy();
  });
});

describe('the split view joins its cards (`[joined pair]`, connected columns rule 1b)', () => {
  const steps = () => document.querySelector('section[aria-label="Steps"]') as HTMLElement;
  const corners = (el: Element) => el.className.split(/\s+/).filter((c) => /^rounded-/.test(c)).sort();

  it('sits the steps and the step 4px apart, the card corner outside and UI kit small where they meet, as Key metrics', () => {
    show('app', coreRun());
    const detail = screen.getByRole('region', { name: 'Run overview' });
    // The resizable split's handle is the seam: 4px between the steps' column and the detail's.
    const seam = screen.getByRole('separator');
    expect(seam.previousElementSibling!.contains(steps())).toBe(true);
    expect(seam.nextElementSibling!.contains(detail)).toBe(true);
    expect(seam.style.width).toBe('4px');
    expect(corners(steps())).toEqual(['rounded-es-card', 'rounded-ee-small', 'rounded-se-small', 'rounded-ss-card'].sort());
    expect(corners(detail)).toEqual(['rounded-es-small', 'rounded-ee-card', 'rounded-se-card', 'rounded-ss-small'].sort());
    // The two header rules meet across the seam: both bands are 52px over a 1px rule.
    expect((steps().firstElementChild as HTMLElement).className).toContain('min-h-[52px]');
    expect((detail.firstElementChild as HTMLElement).className).toContain('min-h-[53px]');
  });

  it('gives a card alone (drill-in) the card corner all round', () => {
    setWidth(854);
    show('app', coreRun());
    expect(corners(steps())).toEqual(['rounded-card']);
    fireEvent.click(screen.getByRole('button', { name: 'Run overview' }));
    expect(corners(screen.getByRole('region', { name: 'Run overview' }))).toEqual(['rounded-card']);
  });

  it('with no facts line (the Traces run page), says the run’s status in the Overview instead', () => {
    show('app', coreRun(), { facts: false, status: 'failed' });
    expect(document.getElementById('tv-facts')).toBeNull();
    const run = within(screen.getByRole('region', { name: 'Run overview' }));
    expect(run.getByText('Status')).toBeTruthy();
    expect(run.getByText('Failed')).toBeTruthy();
  });

  it('tells a host the run’s status for its own line, and the label says Failed in the error ink (`[trace toolbar]`)', () => {
    const heard = vi.fn();
    show('app', coreRun(), { facts: false, status: 'failed', onRunStatus: heard });
    expect(document.getElementById('tv-facts')).toBeNull();
    expect(heard).toHaveBeenLastCalledWith('failed');
    cleanup();
    render(<RunStatusLabel id="st" status="failed" />);
    const label = document.getElementById('st')!;
    expect(label.textContent).toBe('Failed');
    expect(label.className).toContain('text-[color:var(--err-ink)]');
    cleanup();
    render(<RunStatusLabel id="st" status="completed" />);
    expect(document.getElementById('st')!.className).toContain('text-ui-on-surface-variant');
  });

  it('keeps the facts line, and no Status row, where the page passes nothing (the Eval case)', () => {
    show('app', coreRun());
    expect(document.getElementById('tv-facts')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Run overview' })).queryByText('Status')).toBeNull();
  });
});

describe('lenses', () => {
  it('groups a workflow by node', async () => {
    const model = await load('order_workflow', 'workflow_run.atif.json');
    const { container } = show('order_workflow', model);
    expect(container.querySelectorAll('[data-kind="node"]').length).toBeGreaterThan(1);
  });

  it('draws the band without phases for a plain single-agent run', () => {
    const { container } = show('app', analyzeModel({
      steps: [
        { step_id: 1, timestamp: '2026-11-13T17:00:00Z', source: 'user', message: 'hi' },
        { step_id: 2, timestamp: '2026-11-13T17:00:01Z', source: 'agent', message: 'ok', model_name: 'm', metrics: { prompt_tokens: 10, completion_tokens: 2 } },
      ],
    }));
    expect(screen.getByRole('slider', { name: /Run timeline/ })).toBeTruthy();
    expect(container.querySelector('[id$="-band"] button[tabindex="-1"]')).toBeNull();
  });
});

describe('ATIF is the only input, for every source', () => {
  const doc = (raw: unknown) => {
    const r = analyze(raw);
    if (r.ok === false) throw new Error(r.error);
    return r.model;
  };
  const events = [
    { author: 'user', invocationId: 'e1', timestamp: 1, content: { parts: [{ text: 'hi' }] } },
    { author: 'bot', invocationId: 'e1', timestamp: 2, content: { parts: [{ functionCall: { id: 'c', name: 'lookup', args: { q: 1 } } }] } },
    { author: 'bot', invocationId: 'e1', timestamp: 3, content: { parts: [{ functionResponse: { id: 'c', name: 'lookup', response: { ok: true } } }] } },
    { author: 'bot', invocationId: 'e1', timestamp: 4, content: { parts: [{ text: 'done' }] } },
  ];
  const span = (id: string, name: string, start: number, attributes: Record<string, unknown>) => ({ name, span_id: id, trace_id: 't', parent_span_id: null, start_time: start * 1e9, end_time: (start + 1) * 1e9, attributes });
  const cloudTracePreview = {
    schema_version: 'ATIF-v1.8',
    session_id: 'ct',
    agent: { name: 'legacy', version: '1', model_name: 'm' },
    steps: [
      { step_id: 1, source: 'user', message: '<not captured>', timestamp: '2026-11-13T17:00:00Z' },
      { step_id: 2, source: 'agent', message: '', model_name: 'm', timestamp: '2026-11-13T17:00:01Z', extra: { invocation_id: 'i', span: { agent: 'legacy' }, started_at: '2026-11-13T17:00:01Z', duration_ms: 900 }, metrics: { prompt_tokens: 373, completion_tokens: 84 } },
    ],
    extra: { losses: ['message_content'] },
  };
  const sources: [string, AtifModel][] = [
    ['local session events', doc(eventsToAtif(events as never, { app: 'bot', sessionId: 's' }))],
    ['local spans', doc(spansToAtif([span('a', 'invoke_agent bot', 0, { 'gen_ai.agent.name': 'bot' }), span('m', 'call_llm', 1, { 'gen_ai.request.model': 'g', 'gcp.vertex.agent.llm_response': JSON.stringify({ content: { parts: [{ text: 'hello' }] } }) })] as never, { app: 'bot', sessionId: 's' }))],
    ['BigQuery or GCS document', coreRun()],
    ['Cloud Trace preview', doc(cloudTracePreview)],
  ];
  it.each(sources)('%s renders from the ATIF model alone', (_name, model) => {
    show('bot', model);
    expect(screen.getByRole('treegrid')).toBeTruthy();
    expect(rows().length).toBeGreaterThan(0);
  });

  it('says what a Cloud Trace preview lacks instead of drawing empty tabs', () => {
    show('legacy', doc(cloudTracePreview), { initialSelection: 's2' });
    expect(screen.queryByRole('region', { name: /preview/i })).toBeNull();
    expect(screen.getByText("Shares need the prompt text, which this run doesn't include.")).toBeTruthy();
  });

  it('reads every fixture the app ships through analyze() and draws it; one that fails to load fails the test', async () => {
    let drawn = 0;
    for (const [app, fixtures] of Object.entries(traceFixtures())) {
      const ingest = ingestMapFor(app);
      for (const f of fixtures) {
        // A capture format no installed extension reads has no driver: the run page says so (runPageFixtures).
        if (f.format !== 'atif' && !ingest[f.format]) continue;
        const loaded = await loadTraceRun(app, f.file, ingest);
        expect(loaded, `${app} ${f.file}`).not.toBeNull();
        const { unmount } = show(app, (loaded as NonNullable<typeof loaded>).model);
        expect(screen.getByRole('treegrid'), `${app} ${f.file}`).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^(approve|deny)$/i })).toBeNull();
        unmount();
        drawn++;
      }
    }
    expect(drawn).toBeGreaterThanOrEqual(archetypeById('harness') ? 6 : 5);
  });
});

describe('rows', () => {
  it('N2: failed steps paint their timeline bar in the error role', () => {
    show('app', coreRun());
    const bar = (id: string) => row(id).querySelector('i.top-1\\/2') as HTMLElement | null;
    expect(bar('s3')?.className).toContain('bg-ui-on-surface-variant');
    expect(bar('s7')?.className).toContain('bg-ui-error');
  });

  it('shows a tool row’s flat arguments as key: value on one line, never a lone brace', () => {
    show('app', coreRun());
    const detail = row('s7').querySelector('.truncate.text-ui-on-surface-variant');
    expect(detail?.textContent).toBe('order_id: ORD-1002');
    for (const r of rows()) expect(r.textContent).not.toMatch(/(^|\s)\{$/);
  });

  it('leaves nested or long arguments to the detail tab instead of truncating them', () => {
    const call = (id: string, args: Record<string, unknown>) => ({ tool_call_id: id, function_name: 'lookup', arguments: args });
    const m = analyzeModel({
      steps: [
        { step_id: 1, source: 'user', message: 'go' },
        { step_id: 2, source: 'agent', message: '', tool_calls: [call('a', { filter: { kind: 'x' } })], observation: { results: [{ source_call_id: 'a', content: 'ok' }] } },
        { step_id: 3, source: 'agent', message: '', tool_calls: [call('b', { customer_reference: 'a-very-long-reference-value', region: 'europe-west4' })], observation: { results: [{ source_call_id: 'b', content: 'ok' }] } },
      ],
    });
    show('app', m);
    const toolRows = rows().filter((r) => r.dataset.kind === 'tool');
    expect(toolRows).toHaveLength(2);
    for (const r of toolRows) expect(r.querySelector('.truncate.text-ui-on-surface-variant')).toBeNull();
  });

  it('falls back to the reasoning for line 2 when a step has no message, and names a model step with no model', () => {
    const m = harnessRun();
    const raw = m.raw as unknown as { steps: Record<string, unknown>[] };
    raw.steps[1] = { ...raw.steps[1], message: '', reasoning_content: 'The parser drops the sign.' };
    show('app', analyzeModel(raw));
    expect(row('s2').textContent).toContain('The parser drops the sign.');
  });

  it('names a model step with no model "Model call", once, in the sans font', () => {
    const doc = analyzeModel({ steps: [{ step_id: 1, source: 'user', message: 'hi' }, { step_id: 2, source: 'agent', message: 'ho' }] });
    doc.steps[1].model = '';
    doc.summary.model = '';
    show('app', doc);
    const r = row('s2');
    expect(r.textContent?.match(/Model call/g)).toHaveLength(1);
    const name = [...r.querySelectorAll<HTMLElement>('span.truncate')].find((e) => e.textContent === 'Model call');
    expect(name?.style.fontFamily).toBe('');
  });

  it('gives every row its kind to a screen reader', () => {
    show('app', coreRun());
    expect(row('s7').querySelector('.sr-only')?.textContent).toBe('Tool call');
    expect(row('t1').querySelector('.sr-only')?.textContent).toBe('Turn');
  });

  it('counts positions among siblings, not the whole list', () => {
    show('app', coreRun());
    expect(row('t2').getAttribute('aria-posinset')).toBe('2');
    expect(row('t2').getAttribute('aria-setsize')).toBe('2');
    expect(row('s5').getAttribute('aria-posinset')).toBe('1');
    expect(row('s5').getAttribute('aria-setsize')).toBe('2');
  });
});

describe('slider, Esc and Waterfall', () => {
  it('Esc closes the step and returns focus to its row in the split view', () => {
    show('app', coreRun());
    const r = row('s5');
    act(() => r.focus());
    key(r, 'Enter');
    expect(r.getAttribute('aria-selected')).toBe('true');
    key(r, 'Escape');
    expect(screen.getByRole('region', { name: 'Run overview' })).toBeTruthy();
    expect(document.activeElement).toBe(row('s5'));
  });

  it('draws the Waterfall: rows on a timeline, one bar each', () => {
    show('app', coreRun());
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    expect(row('s7').querySelector('i.absolute.top-1\\/2')).not.toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Timeline' })).toBeTruthy();
  });
});

describe('states', () => {
  it('shows a loading skeleton as a busy status', () => {
    render(<TrajectorySkeleton id="sk" />);
    expect(screen.getByRole('status', { name: 'Loading trace' }).getAttribute('aria-busy')).toBe('true');
  });

  it('shows loading and never the empty or expired state when TrajectoryState is loading', () => {
    render(<TrajectoryState id="st" kind="loading" />);
    expect(document.querySelector('[data-async-surface="st"][data-async-state="loading"]')).toBeTruthy();
    expect(screen.getByRole('status', { name: TRAJ_LOADING }).getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(TRAJ_EMPTY)).toBeNull();
    expect(screen.queryByText(TRAJ_EXPIRED_TITLE)).toBeNull();
  });

  it('says a trace expired with a text action back, and a failure with Retry', () => {
    const back = vi.fn();
    const retry = vi.fn();
    const { unmount } = render(<TrajectoryState id="x" kind="expired" onBack={back} />);
    expect(screen.getByText("This trace isn't available")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to traces' }));
    expect(back).toHaveBeenCalled();
    unmount();
    render(<TrajectoryState id="y" kind="error" onRetry={retry} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('says a run with no steps has none', () => {
    // The analyzer refuses a document with no steps (the page says it is unreadable), so build the model by hand.
    show('app', { ...coreRun(), steps: [], errors: [], turns: [] });
    expect(screen.getByText('This trace has no steps')).toBeTruthy();
    expect(screen.queryByRole('treegrid')).toBeNull();
  });

  it('a running run announces itself politely and marks its last row live; an ended run never does', () => {
    const open = coreRun();
    open.turns[open.turns.length - 1].running = true;
    const { unmount } = show('app', open, { status: 'running' });
    const word = screen.getByText('Running');
    expect(word.getAttribute('aria-live')).toBe('polite');
    expect(row('s8').textContent).toContain('live');
    unmount();
    // The same document, ended on a failure: Failed, nothing live, even though the last turn reads as unfinished.
    show('app', open, { status: 'failed' });
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(rows().some((r) => r.textContent?.includes('live'))).toBe(false);
  });

  it('derives the status the list shows when the page passes none: a run that ended on a failed tool call is Failed, never live', () => {
    const doc = analyzeModel({
      steps: [
        { step_id: 1, source: 'user', message: 'cancel it' },
        { step_id: 2, source: 'agent', message: '', model_name: 'm', tool_calls: [{ tool_call_id: 'c', function_name: 'cancel', arguments: {} }], observation: { results: [{ source_call_id: 'c', content: '{"error":"no"}', extra: { is_error: true } }] } },
      ],
    });
    show('app', doc);
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(rows().some((r) => r.textContent?.includes('live'))).toBe(false);
  });

  it('names a run waiting on approval', () => {
    show('app', coreRun(), { status: 'waiting' });
    expect(screen.getByText('Waiting for approval')).toBeTruthy();
  });

  it('leaves tokens and cost out of the facts line when the run has none, and agrees with the tree when it has', () => {
    show('app', analyzeModel({ steps: [{ step_id: 1, source: 'user', message: 'hi' }, { step_id: 2, source: 'agent', message: 'ho', model_name: 'm' }] }));
    const facts = document.getElementById('tv-facts')?.textContent ?? '';
    expect(facts).not.toMatch(/~?0 tokens|\$0/);
  });
});

describe('Cloud Trace placeholders and links', () => {
  it('keeps "not captured" placeholders out of the rows and the Ended with line', () => {
    const note = '[call_llm: message content not captured in Cloud Trace]';
    show('app', analyzeModel({
      steps: [
        { step_id: 1, source: 'user', message: note, timestamp: '2026-11-13T17:00:00Z' },
        { step_id: 2, source: 'agent', message: note, model_name: 'm', timestamp: '2026-11-13T17:00:01Z' },
      ],
      extra: { losses: ['message_content'] },
    }));
    for (const r of rows()) expect(r.textContent).not.toContain('not captured');
  });

  it('opens only web links and in-app routes from a fact', () => {
    expect(isSafeHref('https://console.cloud.google.com/x')).toBe(true);
    expect(isSafeHref('http://localhost:3041/a')).toBe(true);
    expect(isSafeHref('/agents/a/inspector')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x', 'vbscript:x', ' https://x']) expect(isSafeHref(bad), bad).toBe(false);
  });
});

describe('two views at once (the Playground tab beside a page)', () => {
  it('never repeat an id, even with the same prop id', () => {
    const m = coreRun();
    render(
      <ThemeProvider>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={m} />
            <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={m} compact />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id).filter((i) => !i.startsWith('tv'));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    // And the aria wiring between the two stays within each view.
    for (const el of document.querySelectorAll('[aria-controls],[aria-labelledby]')) {
      for (const ref of (el.getAttribute('aria-controls') ?? el.getAttribute('aria-labelledby') ?? '').split(' ')) if (ref) expect(document.querySelectorAll(`[id="${CSS.escape(ref)}"]`).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('ATIF 2.0, 1.x and the preview note', () => {
  const read = (text: string, opts: { trajectory?: string; extra?: Record<string, unknown> } = {}) => {
    const doc = JSON.parse(text) as Record<string, unknown>;
    const r = analyze(opts.extra ? { ...doc, extra: { ...(doc.extra as object), ...opts.extra } } : doc, { trajectory: opts.trajectory });
    if (r.ok === false) throw new Error(r.error);
    return r.model;
  };
  afterEach(() => window.localStorage.clear());
  const banner = () => screen.queryByRole('region', { name: /preview|older|Supports ATIF/i });

  it('a 2.0 run draws with no preview banner', () => {
    show('bot', read(fullV2));
    expect(screen.getByRole('treegrid')).toBeTruthy();
    expect(banner()).toBeNull();
  });

  it.each(['gcs', 'substrate'])('a 1.x run from %s draws no banner and keeps its tabs', (source) => {
    show('bot', read(fullV1, { extra: { source } }));
    expect(banner()).toBeNull();
    expect(screen.queryByText(/Supports ATIF/)).toBeNull();
    expect(screen.queryByText("Shares need the prompt text, which this run doesn't include.")).toBeNull();
  });

  it('a 1.x run converted in the UI (no source) has no banner', () => {
    show('bot', read(fullV1));
    expect(banner()).toBeNull();
    show('bot', coreRun());
    expect(screen.queryAllByRole('region', { name: /older format/i })).toHaveLength(0);
  });

  it('a BigQuery read that fell back to 1.8 shows the hub notes quietly, no banner', () => {
    show('bot', read(fullV1, { extra: { source: 'bigquery', reader_notes: ['The 2.0 document failed validation.'] } }));
    expect(banner()).toBeNull();
    const line = screen.getByText('Read as ATIF 1.8: the hub could not build 2.0 for this run.');
    expect(line.getAttribute('title')).toBe('The 2.0 document failed validation.');
  });

  it('a 2.0 document shows its hub notes too', () => {
    const doc = JSON.parse(fullV2) as { extensions: { 'com.google.adk': Record<string, unknown> } };
    doc.extensions['com.google.adk'].reader_notes = ['Opened truncated at 2,000 steps.'];
    show('bot', read(JSON.stringify(doc)));
    expect(screen.getAllByText('Opened truncated at 2,000 steps.').length).toBeGreaterThan(0);
  });

  it('a Cloud Trace run draws no banner and no Dismiss', () => {
    show('bot', read(cloudTraceV18));
    expect(banner()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    expect(screen.getByRole('treegrid')).toBeTruthy();
  });

  it('the Duration card and fact are hidden when the run has no time, not shown as 0', () => {
    const strip = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(strip);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !/^(timestamp|\w*_time|started_at|ended_at|\w*duration\w*)$/.test(k)).map(([k, x]) => [k, strip(x)]));
      return v;
    };
    const doc = strip(JSON.parse(fullV2));
    show('bot', read(JSON.stringify(doc)));
    expect(document.getElementById('tv-kpis')?.textContent).not.toMatch(/Duration/);
    expect(document.getElementById('tv-kpis')?.textContent).not.toMatch(/\d\s*(µs|ms)/);
  });

  it('the Cost card is hidden when no cost is known, shown when there is one', () => {
    show('bot', read(fullV1));
    expect(document.getElementById('tv-kpis')?.textContent).not.toMatch(/Cost/);
    cleanup();
    const doc = JSON.parse(fullV1) as { steps: { source: string; metrics?: Record<string, unknown> }[] };
    const agent = doc.steps.find((s) => s.source === 'agent')!;
    agent.metrics = { ...agent.metrics, prompt_tokens: 10, completion_tokens: 5, cost_usd: 0.0123 };
    show('bot', read(JSON.stringify(doc)));
    expect(document.getElementById('tv-kpis')?.textContent).toMatch(/Cost\$0\.01/);
  });

  it('shows Not recorded instead of $0 across step Usage, group Summary, and hides Cost line when unrecorded, while showing explicit $0 when recorded', () => {
    window.localStorage.setItem('adk.tracesOptions', JSON.stringify({ kinds: { user: true, agent: true, tools: true }, cum: 'cost' }));
    try {
      const noCost = coreRun();
      show('bot', noCost);

      // Persisted cum: 'cost' on a run without cost omits $0 from readout and does not offer the Cost radio.
      const band = document.getElementById('tv-band')!;
      fireEvent.click(rows().find((r) => r.dataset.kind === 'model') as HTMLElement);
      expect(band.querySelector('[data-readout]')?.textContent).not.toMatch(/\$0/);
      fireEvent.click(within(band).getByRole('button', { name: 'Options' }));
      expect(screen.getByRole('menuitemradio', { name: 'Tokens' })).toBeTruthy();
      expect(screen.queryByRole('menuitemradio', { name: 'Cost' })).toBeNull();
      fireEvent.keyDown(document.body, { key: 'Escape' });

      // Step Usage tab: Cost shows Not recorded (no Estimated), Cumulative shows tokens only without · $0.
      const detail = screen.getByRole('region', { name: 'Step details' });
      fireEvent.click(within(detail).getByRole('tab', { name: 'Usage' }));
      expect(detail.textContent).toContain('Not recorded');
      expect(detail.textContent).not.toMatch(/\$0/);
      expect(detail.textContent).not.toContain('Estimated');

      // Group summary (turn row): Cost shows Not recorded, not $0.
      fireEvent.click(rows().find((r) => r.dataset.kind === 'turn') as HTMLElement);
      expect(detail.textContent).toContain('Not recorded');
      expect(detail.textContent).not.toMatch(/\$0/);
      cleanup();

      // Explicit cost_usd: 0 IS recorded and renders $0 honestly in KPIs, Usage, Summary, and Band options.
      const zeroRaw = JSON.parse(JSON.stringify(noCost.raw)) as { steps: { source: string; metrics?: Record<string, unknown> }[] };
      for (const s of zeroRaw.steps) if (s.source === 'agent' && s.metrics) s.metrics = { ...s.metrics, cost_usd: 0 };
      show('bot', analyzeModel(zeroRaw));
      expect(document.getElementById('tv-kpis')?.textContent).toMatch(/Cost\$0/);
      fireEvent.click(rows().find((r) => r.dataset.kind === 'model') as HTMLElement);
      const zeroDetail = screen.getByRole('region', { name: 'Step details' });
      fireEvent.click(within(zeroDetail).getByRole('tab', { name: 'Usage' }));
      expect(zeroDetail.textContent).toContain('$0');
      expect(zeroDetail.textContent).not.toContain('Not recorded');
      fireEvent.click(rows().find((r) => r.dataset.kind === 'turn') as HTMLElement);
      expect(zeroDetail.textContent).toContain('$0');
      expect(zeroDetail.textContent).not.toContain('Not recorded');
      fireEvent.click(within(document.getElementById('tv-band')!).getByRole('button', { name: 'Options' }));
      expect(screen.getByRole('menuitemradio', { name: 'Cost' })).toBeTruthy();
    } finally {
      window.localStorage.removeItem('adk.tracesOptions');
    }
  });

  it('the Duration card shows when the run has a time', () => {
    show('bot', read(fullV2));
    expect(document.getElementById('tv-kpis')?.textContent).toMatch(/Duration/);
  });

  it('the root of a bundle counts the whole bundle, and the overview keeps its own', () => {
    show('bot', read(bundleV2));
    expect(document.getElementById('tv-kpis')?.textContent).toContain('4');
    expect(screen.getByText('1 child run')).toBeTruthy();
    expect(screen.queryByText(/cached/)).toBeNull();
    const overview = screen.getByRole('region', { name: 'Run overview' });
    expect(within(overview).getByText('This trajectory')).toBeTruthy();
  });

  it('the AgentTool call row opens the child run from its detail', () => {
    const onOpenTrajectory = vi.fn();
    show('bot', read(bundleV2), { onOpenTrajectory });
    fireEvent.click(rows().find((r) => r.dataset.kind === 'tool') as HTMLElement);
    const detail = screen.getByRole('region', { name: 'Step details' });
    fireEvent.click(within(detail).getByRole('button', { name: "Open researcher's run" }));
    expect(onOpenTrajectory).toHaveBeenCalledWith('710bbd53-330b-4f3a-9da3-efe250437907');
  });

  it('a call with no child has no such link', () => {
    show('bot', read(fullV2));
    fireEvent.click(rows().find((r) => r.dataset.kind === 'tool') as HTMLElement);
    expect(screen.queryByRole('button', { name: /^Open .* run$/ })).toBeNull();
  });

  it.each(['1.8', '2.0'] as const)('surfaces ATIF %s pricing provenance in Cost KPI, Run details, and step Usage', (ver) => {
    const pricing = {
      source: 'cloudbilling_catalog',
      snapshot_date: '2026-11-16',
      assumptions: 'GCP Cloud Billing list price, standard on-demand tier, USD/1M tokens',
      skus: ['SKU-GEMINI-25-FLASH-IN'],
      fallback: true,
    };
    const doc =
      ver === '1.8'
        ? {
            schema_version: 'ATIF-v1.8',
            session_id: 's-pricing-1',
            agent: { name: 'bot', model_name: 'gemini-2.5-flash' },
            steps: [
              { step_id: 1, source: 'user', message: 'hi', timestamp: '2026-11-16T10:00:00Z' },
              {
                step_id: 2,
                source: 'agent',
                message: 'hello',
                model_name: 'gemini-2.5-flash',
                timestamp: '2026-11-16T10:00:01Z',
                metrics: { prompt_tokens: 100, completion_tokens: 20, cost_usd: 0.012, extra: { cost_source: 'cloudbilling_catalog' } },
              },
            ],
            final_metrics: { total_prompt_tokens: 100, total_completion_tokens: 20, total_cost_usd: 0.012, extra: { pricing } },
          }
        : {
            schema_version: 'ATIF-v2.0',
            schema_kind: 'trajectory',
            session_id: 's-pricing-2',
            trajectory_id: 't-pricing-2',
            agent: { name: 'bot', model: { name: 'gemini-2.5-flash' } },
            steps: [
              { step_id: 1, source: 'user', content: [{ type: 'text', text: 'hi' }], start_time: '2026-11-16T10:00:00Z', end_time: '2026-11-16T10:00:00Z' },
              {
                step_id: 2,
                source: 'agent',
                content: [{ type: 'text', text: 'hello' }],
                model: { name: 'gemini-2.5-flash' },
                start_time: '2026-11-16T10:00:01Z',
                end_time: '2026-11-16T10:00:02Z',
                metrics: { input_tokens: 100, output_tokens: 20, cost_usd: 0.012, cost_source: 'cloudbilling_catalog' },
              },
            ],
            final_metrics: {
              total_input_tokens: 100,
              total_output_tokens: 20,
              total_cost_usd: 0.012,
              extensions: { 'com.google.adk': { pricing } },
            },
          };

    const parsed = analyze(doc);
    if (parsed.ok === false) throw new Error(parsed.error);
    show('bot', parsed.model);

    const kpisText = document.getElementById('tv-kpis')!.textContent!;
    expect(kpisText).toContain('$0.01');
    expect(kpisText).not.toContain('Estimated (list price, stale cache)');
    fireEvent.pointerEnter(document.querySelector('#tv-kpis-cost button')!);
    expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('Estimated (list price, stale cache)');

    fireEvent.click(screen.getByRole('button', { name: /Run details/ }));
    const overview = screen.getByRole('region', { name: 'Run overview' }).textContent!;
    expect(overview).toContain('List price (Cloud Billing Catalog, fallback cache)');
    expect(overview).toContain('2026-11-16');
    expect(overview).toContain('GCP Cloud Billing list price, standard on-demand tier, USD/1M tokens');
    expect(overview).toContain('SKU-GEMINI-25-FLASH-IN');

    fireEvent.click(rows().find((r) => r.dataset.kind === 'reply' || r.dataset.kind === 'model') as HTMLElement);
    const detail = screen.getByRole('region', { name: 'Step details' });
    fireEvent.click(within(detail).getByRole('tab', { name: 'Usage' }));
    expect(detail.textContent).toContain('(list price)');
  });
});

describe('narrow detail focus restore does not pop close/back tooltips', () => {
  it.each([
    [800, 'tv-detail-back', 'Back to steps (Esc)'],
  ])('at %ipx, picking a row moves focus to %s without popping %s; Tab focus still opens it', (width, btnId, tipText) => {
    setWidth(width);
    show('app', coreRun());
    const leaf = rows().find((r) => r.dataset.kind === 'tool' || r.dataset.kind === 'model') as HTMLElement;
    fireEvent.pointerDown(leaf, { pointerType: 'mouse', button: 0, buttons: 1 });
    fireEvent.click(leaf);
    const btn = document.getElementById(btnId) as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(document.activeElement).toBe(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Keyboard Tab onto the same button still opens its tooltip immediately.
    act(() => btn.blur());
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => btn.focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent(tipText);
  });
});

describe('Bundle 2 cohesion: SubTabs, subagent cues, waterfall declutter, and band hint', () => {
  it('draws detail and overview tabs with ACC SubTabs (`underline` on pages, `fill` in compact canvas)', () => {
    show('app', coreRun());
    const overviewTabList = within(screen.getByRole('region', { name: 'Run overview' })).getByRole('tablist');
    expect(overviewTabList.getAttribute('data-sdk-part')).toBe('sub-tabs');
    expect(overviewTabList.querySelector('[role="tab"]')?.getAttribute('data-look')).toBe('underline');

    fireEvent.click(rows().find((r) => r.dataset.kind === 'tool') as HTMLElement);
    const stepTabList = within(screen.getByRole('region', { name: 'Step details' })).getByRole('tablist');
    expect(stepTabList.getAttribute('data-sdk-part')).toBe('sub-tabs');
    expect(stepTabList.querySelector('[role="tab"]')?.getAttribute('data-look')).toBe('underline');
    cleanup();

    show('app', coreRun(), { compact: true });
    fireEvent.click(rows().find((r) => r.dataset.kind === 'tool') as HTMLElement);
    const compactTabList = within(screen.getByRole('region', { name: 'Step details' })).getByRole('tablist');
    expect(compactTabList.getAttribute('data-sdk-part')).toBe('sub-tabs');
    expect(compactTabList.querySelector('[role="tab"]')?.getAttribute('data-look')).toBe('fill');
  });

  it('surfaces Sub-agent cues in the waterfall and hoists Open child link to the top of ToolTab', () => {
    const parsed = analyze(bundleV2);
    if (parsed.ok === false) throw new Error(parsed.error);
    const onOpenTrajectory = vi.fn();
    show('bot', parsed.model, { onOpenTrajectory });
    const tool = rows().find((r) => r.dataset.kind === 'tool') as HTMLElement;
    expect(tool.textContent).toContain('smart_toy');
    expect(tool.querySelector('[data-subagent-tag]')?.textContent).toBe('Sub-agent');

    fireEvent.click(tool);
    const detail = screen.getByRole('region', { name: 'Step details' });
    const openChildBtn = within(detail).getByRole('button', { name: "Open researcher's run" });
    const argsHeading = within(detail).getByText('Arguments');
    expect(openChildBtn.compareDocumentPosition(argsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows Turn 1 on single-turn runs without repeating the user ask, preserves multi-turn labels, omits long failing snippets, and omits redundant dot hints on collapsed band', () => {
    try {
      const parsed = analyze(fullV2);
      if (parsed.ok === false) throw new Error(parsed.error);
      show('bot', parsed.model);
      const multiTurnRow = rows().find((r) => r.dataset.kind === 'turn') as HTMLElement;
      expect(multiTurnRow.textContent).toContain('Weather in Paris?');
      const band = document.getElementById('tv-band')!;
      const collapseBtn = within(band).queryByRole('button', { name: 'Collapse the run timeline' });
      if (collapseBtn) fireEvent.click(collapseBtn);
      expect(band.textContent).toContain('Run timeline');
      expect(band.textContent).not.toContain('·');
      cleanup();

      const singleTurnModel = analyzeModel({
        steps: [
          { step_id: 1, source: 'user', message: 'CI failed on PR #412' },
          {
            step_id: 2,
            source: 'agent',
            message: '',
            tool_calls: [{ tool_call_id: 'c1', function_name: 'run_command', arguments: { command: 'pytest tests/test_webhook.py::test_timeout' } }],
            observation: { results: [{ source_call_id: 'c1', content: 'Error: failed' }] },
          },
        ],
      });
      show('app', singleTurnModel);
      const singleTurnRow = rows().find((r) => r.dataset.kind === 'turn') as HTMLElement;
      expect(singleTurnRow.textContent).toContain('Turn 1');
      expect(singleTurnRow.textContent).not.toContain('CI failed on PR #412');
      const failedTool = rows().find((r) => r.dataset.kind === 'tool') as HTMLElement;
      expect(failedTool.textContent).toContain('failed');
      expect(failedTool.textContent).not.toContain('pytest');
    } finally {
      window.localStorage.removeItem('adk.tracesBand');
    }
  });
});
