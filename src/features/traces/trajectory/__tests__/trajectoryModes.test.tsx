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

// The one trajectory view's modes: KPI cards, the run band for every run
// of two or more steps, and Waterfall | Context on the one selection, in jsdom.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { archetypeById } from '../../../../archetypes/registry.ts';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import type { AdkAppGraph, AdkEvent } from '../../../../platform/core/adkTypes.ts';
import { eventsToAtif } from '../../../../platform/traces/coreSources.ts';
import { keys } from '../../../../platform/core/state.ts';
import { ingestMapFor } from '../../run/TraceRunPage.tsx';
import { loadTraceRun } from '../../run/loadRun.ts';
import { viewModeOf, viewParamOf } from '../../../../platform/traces/modes.ts';
import { buildTrajectory } from '../model.ts';
import { hasRunContext } from '../stepViewsModel.ts';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun, model as analyzeModel } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const LLM_FIXTURE = path.resolve(__dirname, '../../../../archetypes/llm-agent/fixtures/llm_run.atif.json');
const GRAPH: AdkAppGraph = { name: 'solo', root_agent: { name: 'solo', tools: [{ name: 'bash' }, { name: 'read' }] } };

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
};
beforeEach(() => {
  setWidth(1440);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});

const Where: React.FC = () => {
  const loc = useLocation();
  return <div id="where" data-pathname={loc.pathname} data-search={loc.search} />;
};

const show = (app: string, model: AtifModel, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(keys.apps, [app]);
  client.setQueryData(keys.graph(app), { ...GRAPH, name: app, root_agent: { ...GRAPH.root_agent, name: app } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/agents/${app}/traces`]}>
          <Where />
          <TrajectoryView id="tv" app={app} run={{ app, runId: 'r', source: 'fixture' }} model={model} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
};

const mode = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const selectedRow = () => document.querySelector('[role="row"][aria-selected="true"]') as HTMLElement | null;
const load = async (app: string, file: string) => (await loadTraceRun(app, file, ingestMapFor(app)))!.model;
const twoSteps = () =>
  analyzeModel({
    steps: [
      { step_id: 1, timestamp: '2026-11-13T17:00:00Z', source: 'user', message: 'hi' },
      { step_id: 2, timestamp: '2026-11-13T17:00:01Z', source: 'agent', message: 'ok', model_name: 'm', metrics: { prompt_tokens: 10, completion_tokens: 2 } },
    ],
  });

describe('the mode and its URL value', () => {
  it('reads ?view=, sends legacy views to Waterfall and keeps Waterfall out of the URL', () => {
    expect(viewModeOf('context')).toBe('context');
    expect(viewModeOf('waterfall')).toBe('waterfall');
    expect(viewModeOf('tree')).toBe('waterfall');
    expect(viewModeOf('story')).toBe('waterfall');
    expect(viewModeOf('graph')).toBe('waterfall');
    expect(viewModeOf('timeline')).toBe('waterfall');
    expect(viewModeOf('slow')).toBe('waterfall');
    expect(viewModeOf(null)).toBe('waterfall');
    expect(viewParamOf('waterfall')).toBeNull();
    expect(viewParamOf('context')).toBe('context');
  });

  it('offers Waterfall and Context on every run, and reports a pick', () => {
    const onModeChange = vi.fn();
    show('app', coreRun(), { onModeChange });
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Waterfall', 'Context']);
    expect(screen.getByRole('radio', { name: 'Waterfall' }).getAttribute('aria-checked')).toBe('true');
    mode('Context');
    expect(onModeChange).toHaveBeenLastCalledWith('context');
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens on the mode it is given', () => {
    show('app', coreRun(), { initialMode: 'context' });
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
    expect(document.getElementById('adk-trace-run-context-calls')).toBeTruthy();
  });
});

describe('the KPI cards', () => {
  it('sit under the header on a core run, with core’s numbers and Peak context (no Cost card when no cost is known)', () => {
    show('app', coreRun());
    const kpis = document.getElementById('tv-kpis')!;
    expect(within(kpis).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Steps', 'Tokens', 'Duration', 'Errors', 'Peak context']);
    expect(kpis.textContent).toContain('2 turns');
    // Peak context matches the largest call's input tokens (1260 -> 1.3k), not in+out (1410 -> 1.4k).
    expect(kpis.textContent).toContain('1.3k');
    // The facts line stays.
    expect(document.getElementById('tv-facts')).toBeTruthy();
  });

  it('are left out of the Playground canvas', () => {
    show('app', coreRun(), { compact: true });
    expect(document.getElementById('tv-kpis')).toBeNull();
  });
});

describe('the run band', () => {
  it('draws on a core run with the chart, the slider, Play and the step stepper, and no phase strip', () => {
    const { container } = show('app', coreRun());
    const band = document.getElementById('tv-band')!;
    expect(within(band).getByRole('slider', { name: /Run timeline/ })).toBeTruthy();
    expect(within(band).getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(within(band).getByRole('button', { name: 'Next step' })).toBeTruthy();
    expect(container.querySelector('#tv-band button[tabindex="-1"]')).toBeNull();
    expect(band.querySelector('svg path')).toBeTruthy();
  });

  it('is left out of a one-step run', () => {
    show('app', analyzeModel({ steps: [{ step_id: 1, timestamp: '2026-11-13T17:00:00Z', source: 'agent', message: 'ok', model_name: 'm' }] }));
    expect(document.getElementById('tv-band')).toBeNull();
  });

  it('draws on a two-step run', () => {
    show('app', twoSteps());
    expect(document.getElementById('tv-band')).toBeTruthy();
  });

  it('plays: one step per tick through the one selection, to the last step', () => {
    vi.useFakeTimers();
    show('app', coreRun());
    const slider = screen.getByRole('slider', { name: /Run timeline/ });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    // One tick per render pass: React re-schedules the next after each.
    const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    for (let k = 0; k < 4; k++) tick(125);
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThan(1);
    expect(selectedRow()).toBeTruthy();
    for (let k = 0; k < 20; k++) tick(125);
    expect(slider.getAttribute('aria-valuenow')).toBe(slider.getAttribute('aria-valuemax'));
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });
});

describe('one selection across the modes', () => {
  it('a step picked in Context is selected in Waterfall, open in the detail card and shown by the slider', () => {
    show('app', coreRun());
    mode('Context');
    fireEvent.click(document.getElementById('adk-trace-run-context-row-3')!);
    expect(document.getElementById('adk-trace-run-context-call')?.getAttribute('data-step')).toBe('3');
    expect(screen.getByRole('slider', { name: /Run timeline/ }).getAttribute('aria-valuetext')).toContain('3');
    expect(screen.getByRole('region', { name: 'Step details' })).toBeTruthy();
    mode('Waterfall');
    expect(selectedRow()?.dataset.kind).toBe('model');
  });

  it('a step picked in Waterfall is the current call in Context', () => {
    show('app', coreRun());
    fireEvent.click(document.querySelector('[role="row"][data-kind="tool"]') as HTMLElement);
    mode('Context');
    expect(document.getElementById('adk-trace-run-context-call')?.getAttribute('data-step')).toBe('2');
  });

  it('the band’s slider moves Context too', () => {
    show('app', coreRun());
    mode('Context');
    const slider = screen.getByRole('slider', { name: /Run timeline/ });
    act(() => void fireEvent.keyDown(slider, { key: 'End' }));
    expect(document.getElementById('adk-trace-run-context-call')?.getAttribute('data-step')).toBe(slider.getAttribute('aria-valuemax'));
  });
});

describe('Search box availability', () => {
  it('stays on Waterfall and hides in Context', () => {
    show('app', coreRun(), { initialMode: 'context' });
    expect(screen.queryByRole('button', { name: 'Search steps' })).toBeNull();
    mode('Waterfall');
    // Icon-only until pressed, then the field.
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    expect(screen.getByRole('searchbox', { name: 'Search steps' })).toBeTruthy();
  });
});

describe('Context', () => {
  it('shows what filled each model call, with the peak, the cached share and the calls table', async () => {
    const model = analyze(fs.readFileSync(LLM_FIXTURE, 'utf8'));
    if (model.ok === false) throw new Error(model.error);
    show('llm_assistant', model.model, { initialMode: 'context' });
    expect(document.getElementById('adk-trace-run-context-summary')?.textContent).toMatch(/^Model calls \d+/);
    expect(document.getElementById('adk-trace-run-context-summary')?.textContent).not.toMatch(/Peaked/);
    expect(document.getElementById('adk-trace-run-context-cat-system')).toBeTruthy();
    expect(document.getElementById('adk-trace-run-context-cached')).toBeTruthy();
    expect(document.querySelectorAll('[id^="adk-trace-run-context-row-"]').length).toBeGreaterThan(1);
  });

  it('steps through the model calls with its arrows', () => {
    show('app', coreRun(), { initialMode: 'context' });
    const call = () => document.getElementById('adk-trace-run-context-call')?.getAttribute('data-step');
    const first = call();
    fireEvent.click(document.getElementById('adk-trace-run-context-prev')!);
    expect(call()).not.toBe(first);
    fireEvent.click(document.getElementById('adk-trace-run-context-next')!);
    expect(call()).toBe(first);
  });
});

describe('Context on narrow layouts', () => {
  it('on a phone a call picked in Context opens the detail in place of the card, and Back returns to Context', () => {
    setWidth(390);
    show('app', coreRun(), { initialMode: 'context' });
    fireEvent.click(document.getElementById('adk-trace-run-context-row-3')!);
    expect(screen.getByRole('region', { name: 'Step details' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Context' })).toBeNull();
    act(() => void fireEvent.keyDown(screen.getByRole('region', { name: 'Step details' }), { key: 'Escape' }));
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
  });
});

// The run page's Context tests, restored for the one view: the Inspector link, no replay outside the Playground, and
// the breakdown of a model call.
describe('Context on a Playground run and an Eval trial (restored)', () => {
  const CODING_GRAPH: AdkAppGraph = {
    name: 'coding_assistant',
    root_agent: { name: 'coding_assistant', tools: [{ name: 'bash' }, { name: 'read_file' }, { name: 'edit_file' }, { name: 'Skill' }] },
  };
  const HARBOR = path.resolve(__dirname, '../../atif/__tests__/versions/harbor_trial_v1_7.atif.json');
  const showWith = (app: string, model: AtifModel, graph: AdkAppGraph, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(keys.apps, [app]);
    client.setQueryData(keys.graph(app), graph);
    return render(
      <ThemeProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[`/agents/${app}/traces`]}>
            <Where />
            <TrajectoryView id="tv" app={app} run={{ app, runId: 'r', source: 'playground' }} model={model} {...props} />
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>,
    );
  };
  const playgroundRun = () => {
    const events: AdkEvent[] = [
      { id: 'u', invocationId: 'i', author: 'user', timestamp: 1730295600, content: { role: 'user', parts: [{ text: 'Fix the failing retry test in payment_client.py' }] } },
      { id: 'c', invocationId: 'i', author: 'coding_assistant', timestamp: 1730295602, modelVersion: 'gemini-3.8-flash', content: { role: 'model', parts: [{ functionCall: { id: 'call-bash-1', name: 'bash', args: { command: 'pytest -q' } } }] }, usageMetadata: { promptTokenCount: 4200, candidatesTokenCount: 45 } },
      { id: 'r', invocationId: 'i', author: 'coding_assistant', timestamp: 1730295603, content: { role: 'user', parts: [{ functionResponse: { id: 'call-bash-1', name: 'bash', response: { output: '1 passed in 0.4s' } } }] } },
      { id: 'a', invocationId: 'i', author: 'coding_assistant', timestamp: 1730295605, modelVersion: 'gemini-3.8-flash', content: { role: 'model', parts: [{ text: 'The retry test passes now.' }] }, usageMetadata: { promptTokenCount: 4800, candidatesTokenCount: 30 } },
    ];
    const r = analyze(eventsToAtif(events, { app: 'coding_assistant', sessionId: 'ses_pg_42' }));
    if (r.ok === false) throw new Error(r.error);
    return r.model;
  };

  it('breaks a model call’s context into categories with the peak, the cache share and the calls table', async () => {
    const { container } = showWith('coding_assistant', playgroundRun(), CODING_GRAPH, { initialMode: 'context' });
    expect(document.getElementById('adk-trace-run-context')?.getAttribute('data-peak-step') ?? document.querySelector('[data-peak-step]')?.getAttribute('data-peak-step')).toBe('3');
    expect(document.getElementById('adk-trace-run-context-cat-system')?.getAttribute('data-tokens')).not.toBe('0');
    expect(document.getElementById('adk-trace-run-context-cat-toolSchemas')?.getAttribute('data-tokens')).not.toBe('0');
    expect(container.querySelectorAll('[id^="adk-trace-run-context-row-"]').length).toBe(2);
  });

  it('draws Context for an Eval trial, listing the capability items of the call', () => {
    const r = analyze(fs.readFileSync(HARBOR, 'utf8'));
    if (r.ok === false) throw new Error(r.error);
    const { container } = showWith('coding_assistant', r.model, CODING_GRAPH, { initialMode: 'context' });
    expect(document.querySelector('[data-peak-step]')?.getAttribute('data-peak-step')).toBe('6');
    expect(Array.from(container.querySelectorAll('[data-context-item]')).map((el) => el.textContent)).toContain('google-agents-cli-scaffold');
    fireEvent.click(document.getElementById('adk-trace-run-context-row-2')!);
    expect(document.getElementById('adk-trace-run-context-call')?.getAttribute('data-step')).toBe('2');
    expect(document.getElementById('adk-trace-run-context-cached')?.getAttribute('data-cached-pct')).toBe('100');
  });

  it('links its node to the Inspector, offers no step replay on Traces, and offers replay in Playground', () => {
    show('solo', twoSteps(), { initialMode: 'context' });
    expect(document.getElementById('adk-trace-run-context-replay-step')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Replay from this step' })).toBeNull();
    fireEvent.click(document.getElementById('adk-trace-run-context-inspect-node')!);
    const where = document.getElementById('where')!;
    expect(where.getAttribute('data-pathname')).toMatch(/\/inspector$/);
    expect(where.getAttribute('data-search')).toContain('node=');

    cleanup();
    const onReplay = vi.fn();
    show('solo', twoSteps(), { initialMode: 'context', replay: { onReplay } });
    fireEvent.click(screen.getByRole('button', { name: 'Replay from this step' }));
    expect(onReplay).toHaveBeenCalledWith(expect.objectContaining({ stepId: expect.any(Number) }));
  });
});

describe('one context, or none (hasRunContext)', () => {
  const build = (app: string, model: AtifModel, nodes?: boolean) => buildTrajectory(model, nodes ? { nodes: true } : {});

  it('is false for a workflow, true for an LLM run, a harness run and a bundle’s agents', async () => {
    // The lens's `nodes` flag, not a step's `extra.node` (every OTel agent step names one): an agent's name is not a workflow node.
    expect(hasRunContext(build('order_workflow', await load('order_workflow', 'workflow_run.atif.json'), true))).toBe(false);
    expect(hasRunContext(build('llm_assistant', await load('llm_assistant', 'llm_run.atif.json')))).toBe(true);
    const bundle = analyze(fs.readFileSync(path.resolve(__dirname, '../../atif/__tests__/atif2/agent_tool_otel.atif2.json'), 'utf8'));
    if (bundle.ok === false) throw new Error(bundle.error);
    expect(hasRunContext(build('bot', bundle.model))).toBe(true);
  });

  it('plots a workflow’s tokens per call: no peak, no takeaway, no context axis', async () => {
    show('order_workflow', await load('order_workflow', 'workflow_run.atif.json'));
    const band = document.getElementById('tv-band')!;
    expect(band.textContent).toContain('Tokens per call');
    expect(band.querySelector('[data-peak]')).toBeNull();
    expect(band.querySelector('[data-peak-label]')).toBeNull();
    expect(band.textContent).not.toMatch(/in context|Peak/);
    expect(band.querySelector('[data-bars]')).toBeTruthy();
    expect(document.getElementById('tv-kpis')?.textContent ?? '').not.toMatch(/Peak context/);
  });

  it('keeps the line and the peak label on an LLM run', async () => {
    show('llm_assistant', await load('llm_assistant', 'llm_run.atif.json'));
    const band = document.getElementById('tv-band')!;
    expect(band.querySelector('[data-peak-label]')?.textContent).toMatch(/^Peak /);
    expect(band.textContent).toContain('Run timeline');
  });

  it('shows a workflow’s Context per node: no peak badge, no run header peak', async () => {
    show('order_workflow', await load('order_workflow', 'workflow_run.atif.json'), { initialMode: 'context' });
    expect(document.getElementById('adk-trace-run-context-summary')?.textContent).toMatch(/^Model calls \d+/);
    expect(document.getElementById('adk-trace-run-context-calls')?.textContent).not.toMatch(/Peak/);
    expect(document.getElementById('adk-trace-run-context-call')?.textContent).toMatch(/Context in this call: /);
  });

  it('partitions only input tokens in Context buckets and shows output tokens separately', () => {
    const parsed = analyze({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 'pirate-deployed-1',
      agent: { name: 'pirate-r7b-86cf', model: { name: 'gemini-2.5-flash-lite' } },
      steps: [
        { step_id: 1, source: 'user', content: [{ type: 'text', text: 'Translate this to pirate slang' }] },
        {
          step_id: 2,
          source: 'agent',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'text', text: 'Ahoy matey!' }],
          metrics: { input_tokens: 734, output_tokens: 132, cached_tokens: 0 },
        },
      ],
    });
    if (parsed.ok === false) throw new Error(parsed.error);
    show('pirate-r7b-86cf', parsed.model, { initialMode: 'context' });
    const meta = document.getElementById('adk-trace-run-context-call-meta')?.textContent ?? '';
    expect(meta).toContain('734 in');
    expect(meta).toContain('132 out');
    expect(meta).not.toContain('866');
    const bucketSum = [...document.querySelectorAll<HTMLElement>('[data-context-category]')].reduce(
      (sum, el) => sum + Number(el.getAttribute('data-tokens') ?? 0),
      0,
    );
    expect(bucketSum).toBe(734);
    expect(document.getElementById('adk-trace-run-context-cached')?.textContent).toContain('0 of 734 prompt tokens served from cache (0%)');
    // M6 + L1: Peak context KPI, Run timeline peak label, and Context tab all show 734 (input tokens only), never 866 (in+out).
    const kpis = document.getElementById('tv-kpis')!;
    expect(kpis.textContent).toMatch(/Peak context\s*734/);
    expect(kpis.textContent).not.toMatch(/Peak context\s*866/);
    expect(document.querySelector('[data-peak-label]')?.textContent).toBe('Peak 734');
  });

  it('shows the same input-only Peak context KPI on both harness (local) and llm-agent (deployed BigQuery) traces', () => {
    const makeTrace = (source: string, inputTokens: number, outputTokens: number) => {
      const parsed = analyze({
        schema_version: 'ATIF-v2.0',
        schema_kind: 'trajectory',
        session_id: `pirate-${source}`,
        agent: { name: 'pirate-r9-b01f', model: { name: 'gemini-2.5-flash-lite' } },
        steps: [
          { step_id: 1, source: 'user', content: [{ type: 'text', text: 'Translate to pirate slang' }] },
          {
            step_id: 2,
            source: 'agent',
            model: { name: 'gemini-2.5-flash-lite' },
            content: [{ type: 'text', text: 'Working...' }],
            metrics: { input_tokens: 494, output_tokens: 120, cached_tokens: 0 },
            extensions: { 'com.google.adk': { span: { agent: 'pirate_r9_b01f' } } },
          },
          {
            step_id: 3,
            source: 'agent',
            model: { name: 'gemini-2.5-flash-lite' },
            content: [{ type: 'text', text: 'Ahoy matey!' }],
            metrics: { input_tokens: inputTokens, output_tokens: outputTokens, cached_tokens: 0 },
            extensions: { 'com.google.adk': { span: { agent: 'pirate_r9_b01f' } } },
          },
        ],
      });
      if (parsed.ok === false) throw new Error(parsed.error);
      return parsed.model;
    };

    if (archetypeById('harness')) {
      // Harness (local) trace: 740 in + 123 out = 863 -> Peak context must be 740.
      const localView = show('coding_assistant', makeTrace('local', 740, 123), { initialMode: 'context' });
      const localKpis = document.getElementById('tv-kpis')!;
      expect(within(localKpis).getByText('Peak context')).toBeTruthy();
      expect(localKpis.textContent).toContain('740');
      expect(localKpis.textContent).not.toContain('863');
      expect(document.querySelector('[data-peak-label]')?.textContent).toBe('Peak 740');
      expect(document.getElementById('adk-trace-run-context-row-3')?.textContent).toContain('740');
      localView.unmount();
    }

    // Deployed BigQuery trace (llm-agent lens, no harness span): 734 in + 126 out = 860 -> Peak context must be shown and equal 734.
    show('pirate-r9-b01f', makeTrace('bigquery', 734, 126), { initialMode: 'context' });
    const deployedKpis = document.getElementById('tv-kpis')!;
    expect(within(deployedKpis).getByText('Peak context')).toBeTruthy();
    expect(deployedKpis.textContent).toContain('734');
    expect(deployedKpis.textContent).not.toContain('860');
    expect(document.querySelector('[data-peak-label]')?.textContent).toBe('Peak 734');
    expect(document.getElementById('adk-trace-run-context-row-3')?.textContent).toContain('734');
  });
});
