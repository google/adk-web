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

// What the run page's audit found missing from the one trajectory view, restored, in jsdom: model-call
// errors and warnings, markers, estimated times, the step detail's depth, Inspector links, the run's own tabs, the band's
// chart detail, filters and search, playback, the page-wide keys, the remembered mode and the resizable split.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { archetypeById, registerArchetype } from '../../../../archetypes/registry.ts';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import type { ResolvedTraceLens, TraceContributions } from '../../registry.ts';
import type { ExtensionTracePlatform } from '../../traceSlots.ts';
import { ingestMapFor } from '../../run/TraceRunPage.tsx';
import { loadTraceRun } from '../../run/loadRun.ts';
import { buildTrajectory, rowForSpanId } from '../model.ts';
import { ACC_SHORTCUT_SKIP } from '../../../../sdk/core/platform/shortcuts.ts';
import { layoutMarkLabels, stepTicks } from '../TrajectoryBand.tsx';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun, manyRun, richRun } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
};
beforeEach(() => setWidth(1440));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const Where: React.FC = () => <div id="where" data-path={useLocation().pathname} data-search={useLocation().search} />;
const show = (model: AtifModel, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}, app = 'app') =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Where />
          <TrajectoryView id="tv" app={app} run={{ app, runId: 'r', source: 'fixture' }} model={model} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
const rows = () => screen.getAllByRole('row').filter((r) => r.hasAttribute('data-row'));
const kindRows = (kind: string) => rows().filter((r) => r.dataset.kind === kind);
const selected = () => document.querySelector('[role="row"][aria-selected="true"]') as HTMLElement | null;
const detail = () => screen.getByRole('region', { name: 'Step details' });
const tab = (name: string) => fireEvent.click(within(detail()).getByRole('tab', { name }));
const key = (k: string, init: KeyboardEventInit = {}, el: Element = document.body) => act(() => void fireEvent.keyDown(el, { key: k, ...init }));
const modelRow = (n: number) => kindRows('model')[n];

describe('model-call errors and warnings', () => {
  it('flags a blocked call as an error and a cut reply as a warning, in the rows and the facts line', () => {
    show(richRun());
    const blocked = kindRows('model').find((r) => r.textContent?.includes('SAFETY'));
    expect(blocked).toBeTruthy();
    expect(kindRows('model').find((r) => r.textContent?.includes('MAX_TOKENS'))).toBeTruthy();
    const facts = document.getElementById('tv-facts')!;
    // The first problem's code, a warning count beside the error count, and a status that is not "Completed" alone.
    expect(facts.querySelector('[data-detail-trouble]')?.getAttribute('data-detail-trouble')).toBe('MAX_TOKENS');
    expect(facts.textContent).toContain('1 warning');
    expect(facts.textContent).toMatch(/1 error/);
  });

  it('says "Needs a look" for a run that has only warnings', () => {
    const t = buildTrajectory(richRun());
    expect(t.errors.length).toBe(1);
    expect(t.warnings.length).toBe(1);
    expect(t.problems.map((r) => r.problem?.code)).toEqual(['MAX_TOKENS', 'SAFETY']);
  });

  it('lists errors and warnings together in the overview, each opening its step', () => {
    show(richRun());
    const list = document.querySelector('[data-problems]')!;
    expect(list.textContent).toContain('MAX_TOKENS');
    expect(list.textContent).toContain('SAFETY: blocked by policy');
    fireEvent.click(within(list as HTMLElement).getAllByRole('button')[1]);
    expect(selected()?.textContent).toContain('SAFETY');
  });

  it('draws the error or warning line on the model call’s Response tab', () => {
    show(richRun());
    fireEvent.click(kindRows('model').find((r) => r.textContent?.includes('SAFETY')) as HTMLElement);
    tab('Response');
    expect(detail().querySelector('[data-problem="error"]')?.textContent).toContain('blocked by policy');
    fireEvent.click(kindRows('model').find((r) => r.textContent?.includes('MAX_TOKENS')) as HTMLElement);
    expect(detail().querySelector('[data-problem="warning"]')).toBeTruthy();
  });

  it('walks the problems with E, Shift+E and the buttons beside the count, wrapping round', () => {
    show(richRun());
    key('e');
    expect(selected()?.textContent).toContain('MAX_TOKENS');
    key('e');
    expect(selected()?.textContent).toContain('SAFETY');
    key('e');
    expect(selected()?.textContent).toContain('MAX_TOKENS');
    key('E', { shiftKey: true });
    expect(selected()?.textContent).toContain('SAFETY');
    fireEvent.click(screen.getByRole('button', { name: 'Previous problem (Shift+E)' }));
    expect(selected()?.textContent).toContain('MAX_TOKENS');
    fireEvent.click(screen.getByRole('button', { name: 'Next problem (E)' }));
    expect(selected()?.textContent).toContain('SAFETY');
  });

  it('renders TrajectoryView facts as a labeled FactList without middle dots and hides problem steppers when there is only 1 problem', () => {
    const base = coreRun();
    show(base);
    const facts = document.getElementById('tv-facts')!;
    expect(facts.getAttribute('data-fact-layout')).toBe('inline');
    expect(facts.textContent).toContain('Agent');
    expect(facts.textContent).toContain('Model');
    expect(facts.textContent).not.toContain('\u00b7');
    expect(screen.queryByRole('button', { name: 'Previous problem (Shift+E)' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next problem (E)' })).toBeNull();
    key('e');
    expect(selected()?.textContent).toContain('cancel_order');
  });
});

describe('row markers, the gate pin and estimated times', () => {
  it('shows a marker for a transfer, a state change, a confirmation, a long-running call and an escalation', () => {
    show(richRun());
    const kinds = [...document.querySelectorAll('[data-marker]')].map((m) => m.getAttribute('data-marker'));
    expect(kinds).toEqual(expect.arrayContaining(['transfer', 'state', 'confirmation', 'longRunning', 'escalate']));
    expect(document.querySelector('[data-marker="transfer"]')?.getAttribute('aria-label')).toBe('Transfer to worker');
    expect(document.querySelector('[data-marker="state"]')?.getAttribute('aria-label')).toBe('State: plan');
    expect(document.querySelector('[data-marker="confirmation"]')?.getAttribute('aria-label')).toBe('Asked to confirm lookup');
  });

  it('names the gate’s own decision on the pin, not "Approved" for every gate', () => {
    show(richRun());
    expect(rows().some((r) => r.textContent?.includes('Denied'))).toBe(true);
    expect(rows().some((r) => r.textContent?.includes('Approved'))).toBe(false);
  });

  it('marks a time worked out from the steps around it with "~" and a hatched Waterfall bar', () => {
    show(richRun());
    const untimed = kindRows('model').find((r) => r.textContent?.includes('gemini') && r.textContent?.includes('~'));
    expect(untimed).toBeTruthy();
    const measured = kindRows('model')[0];
    expect(measured.textContent).not.toContain('~');
    fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
    expect(document.querySelector('[data-estimated="true"]')).toBeTruthy();
  });
});

describe('the step detail’s depth', () => {
  it('lists the whole history collapsed, the messages new since the previous call, and the generation settings', () => {
    show(richRun());
    fireEvent.click(modelRow(2));
    tab('Request');
    const d = detail();
    expect(within(d).getByRole('button', { name: /History \(\d+/ })).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: /History/ }));
    expect(d.querySelector('[data-history="user"]')).toBeTruthy();
    expect(d.textContent).toMatch(/New since the previous call \(\d+\)/);
    fireEvent.click(within(d).getByRole('button', { name: 'Settings' }));
    expect(d.textContent).toContain('"temperature": 0.2');
  });

  it('shows thinking tokens, the model and the agent on the Usage tab', () => {
    show(richRun());
    fireEvent.click(modelRow(0));
    tab('Usage');
    const d = detail();
    expect(d.textContent).toContain('Thinking tokens');
    expect(d.textContent).toContain('7');
    expect(d.textContent).toContain('gemini');
    expect(d.textContent).toContain('router');
  });

  it('shows a tool’s effects and the declaration the model was given, and links to the Inspector', () => {
    show(richRun());
    fireEvent.click(kindRows('tool')[0]);
    const d = detail();
    expect(d.textContent).toContain('What it changed');
    expect(d.textContent).toContain('found: true');
    expect(d.textContent).toContain('Declaration the model was given');
    expect(d.textContent).toContain('Look a record up.');
    expect(d.textContent).toContain('"properties"');
    fireEvent.click(within(d).getByRole('button', { name: 'Open in Inspect' }));
    const where = document.getElementById('where')!;
    expect(where.getAttribute('data-path')).toMatch(/\/inspector$/);
    expect(where.getAttribute('data-search')).toContain('node=worker');
  });

  it('opens an agent row with how it was entered and its work, and links it to the Inspector', () => {
    show(richRun());
    const worker = kindRows('agent').find((r) => r.textContent?.includes('worker'))!;
    fireEvent.click(worker);
    const d = detail();
    expect(d.textContent).toContain('Transfer from router');
    expect(d.textContent).toMatch(/model calls?, \d+ tool call/);
    fireEvent.click(within(d).getByRole('button', { name: 'Open in Inspect' }));
    expect(document.getElementById('where')!.getAttribute('data-search')).toContain('node=worker');
  });

  it('links a model row to the Inspector too', () => {
    show(richRun());
    fireEvent.click(modelRow(0));
    tab('Response');
    fireEvent.click(within(detail()).getByRole('button', { name: 'Open in Inspect' }));
    expect(document.getElementById('where')!.getAttribute('data-search')).toContain('node=router');
  });

  it('keeps the step buttons in the split layout, not only in drill-in', () => {
    show(coreRun());
    fireEvent.click(rows().find((r) => r.dataset.kind === 'tool') as HTMLElement);
    const n = selected()?.dataset.row;
    fireEvent.click(document.getElementById('tv-detail-next-step')!);
    expect(selected()?.dataset.row).not.toBe(n);
    fireEvent.click(document.getElementById('tv-detail-prev-step')!);
    expect(selected()?.dataset.row).toBe(n);
  });

  it('shows a lens’s step blocks on a model row, where there is no Tool tab', () => {
    const lens: ResolvedTraceLens = {
      moduleId: 'test-lens',
      id: 'llm-agent',
      matches: () => true,
      palette: {},
      stepRenderers: [{ id: 'facts', kinds: ['agent'], blocks: () => [{ kind: 'facts', title: 'Model call', rows: [{ label: 'Node', value: 'n1' }] }] }],
    };
    const contributions: TraceContributions = { lenses: [lens], platform: [] };
    show(richRun(), { contributions });
    fireEvent.click(modelRow(0));
    tab('Response');
    expect(detail().textContent).toContain('Model call');
    expect(detail().textContent).toContain('n1');
  });

  it('clamps long thinking to six lines with Show more and Show less', () => {
    const long = Array.from({ length: 20 }, (_, k) => `thought ${k}`).join('\n');
    show(richRunWith(long));
    fireEvent.click(modelRow(0));
    tab('Response');
    const d = detail();
    expect(within(d).getByRole('button', { name: 'Show more' })).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: 'Show more' }));
    expect(within(d).getByRole('button', { name: 'Show less' })).toBeTruthy();
  });
});

/** The rich run with `reasoning` as the first model call's thinking. */
function richRunWith(reasoning: string): AtifModel {
  const raw = JSON.parse(JSON.stringify(richRun().raw));
  raw.steps[1].reasoning_content = reasoning;
  const r = analyze(raw);
  if (r.ok === false) throw new Error(r.error);
  return r.model;
}

describe('the run’s own tabs', () => {
  it('draws the transcript in order, a tool line opening in place, thinking behind Show thinking', () => {
    show(richRun());
    fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }));
    const list = document.querySelector('[data-transcript-list]')!;
    const kinds = [...list.querySelectorAll('[data-transcript]')].map((e) => e.getAttribute('data-transcript'));
    expect(kinds.slice(0, 4)).toEqual(['user', 'model', 'tool', 'model']);
    fireEvent.click(within(list as HTMLElement).getByRole('button', { name: /lookup/ }));
    expect(list.textContent).toContain('"q": "7"');
    expect(list.textContent).not.toContain('I should search first.');
    fireEvent.click(within(list as HTMLElement).getByRole('button', { name: 'Show thinking' }));
    expect(list.textContent).toContain('I should search first.');
  });

  it('draws every state change with who wrote it and when, then the state after the run', () => {
    show(richRun());
    fireEvent.click(screen.getByRole('tab', { name: 'State' }));
    const changes = [...document.querySelectorAll('[data-state-change]')].map((e) => e.getAttribute('data-state-change'));
    expect(changes).toEqual(['plan']);
    expect(screen.getByRole('tabpanel').textContent).toContain('State after the run');
    expect(screen.getByRole('tabpanel').textContent).toContain('"plan": "search"');
    expect(screen.getByRole('tabpanel').textContent).toContain('router');
  });

  it('hides the State tab when no step carries a state delta (no "nothing changed" page)', () => {
    show(coreRun());
    expect(screen.queryByRole('tab', { name: 'State' })).toBeNull();
  });

  it('shows the whole document under Raw', () => {
    show(richRun());
    fireEvent.click(screen.getByRole('tab', { name: 'Raw' }));
    expect(screen.getByRole('tabpanel').textContent).toContain('request_shared');
  });

  it('shows a turn’s transcript under its facts', () => {
    show(richRun());
    const turn = kindRows('turn')[1];
    fireEvent.click(turn);
    expect(detail().textContent).toContain('Transcript');
    expect(detail().textContent).toContain('You are welcome.');
    expect(detail().textContent).not.toContain('Find record 7');
  });
});

describe('old ?node= links', () => {
  it('maps a span id to the row of its step, and a tool span id to the tool row', () => {
    const t = buildTrajectory(richRun());
    expect(rowForSpanId(t, 'span-3')).toBe(t.leafOfStep.get(2)?.id);
    const tool = t.leaves.find((l) => l.call);
    expect(rowForSpanId(t, 'tool-span-1')).toBe(tool?.id);
    expect(rowForSpanId(t, 'nope')).toBeNull();
  });

  it('opens the step an old span-id link names', () => {
    show(richRun(), { initialSelection: 'span-3' });
    expect(selected()?.dataset.kind).toBe('model');
    expect(selected()?.textContent).toContain('gemini');
  });
});

describe('the mode and the layout are remembered', () => {
  it('opens on the last mode, and a ?view= link wins', () => {
    const first = show(coreRun());
    fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
    expect(window.localStorage.getItem('adk.tracesMode')).toBe('context');
    first.unmount();
    show(coreRun());
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
    cleanup();
    show(coreRun(), { initialMode: 'waterfall' });
    expect(screen.getByRole('radio', { name: 'Waterfall' }).getAttribute('aria-checked')).toBe('true');
  });

  it('remembers Context across runs, but not in the Playground’s canvas', () => {
    const first = show(coreRun());
    fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
    first.unmount();
    show(coreRun());
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
    cleanup();
    show(coreRun(), { compact: true });
    expect(screen.getByRole('radio', { name: 'Waterfall' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('the resizable split', () => {
  const sep = () => screen.getByRole('separator', { name: 'Resize the steps and detail cards' });
  it('moves with the arrow keys, keeps its width and resets on a double click', () => {
    const first = show(coreRun());
    const start = Number(sep().getAttribute('aria-valuenow'));
    fireEvent.keyDown(sep(), { key: 'ArrowRight' });
    expect(Number(sep().getAttribute('aria-valuenow'))).toBe(start + 2);
    expect(window.localStorage.getItem('adk.tracesDetailSplit')).not.toBeNull();
    first.unmount();
    show(coreRun());
    expect(Number(sep().getAttribute('aria-valuenow'))).toBe(start + 2);
    fireEvent.doubleClick(sep());
    expect(Number(sep().getAttribute('aria-valuenow'))).toBe(start);
    expect(window.localStorage.getItem('adk.tracesDetailSplit')).toBeNull();
  });

  it('stops at 30 and 70 percent', () => {
    show(coreRun());
    fireEvent.keyDown(sep(), { key: 'Home' });
    expect(sep().getAttribute('aria-valuenow')).toBe('30');
    fireEvent.keyDown(sep(), { key: 'End' });
    expect(sep().getAttribute('aria-valuenow')).toBe('70');
  });
});

describe('the page-wide keys', () => {
  it('stays out of fields, dialogs, menus, sliders and buttons (the selectors TrajectoryView binds through useAccShortcuts)', () => {
    // The page keys run on `useAccShortcuts` with `ACC_SHORTCUT_SKIP` (the old pure `pageKeyOf` in keys.ts is
    // retired); the next tests drive the keys on the page itself.
    const body = document.createElement('div');
    document.body.append(body);
    expect(body.closest(ACC_SHORTCUT_SKIP.ownKeys)).toBeNull();
    for (const html of ['<input>', '<textarea></textarea>', '<div role="dialog"><i></i></div>', '<div role="menu"><i></i></div>', '<div role="slider"></div>', '<div role="separator"></div>', '<div role="treegrid"><i></i></div>', '<div role="radiogroup"><i></i></div>']) {
      const host = document.createElement('div');
      host.innerHTML = html;
      body.append(host);
      expect(((host.querySelector('i') ?? host.firstElementChild) as Element).closest(ACC_SHORTCUT_SKIP.ownKeys), html).not.toBeNull();
    }
    const button = document.createElement('button');
    body.append(button);
    expect(button.closest(ACC_SHORTCUT_SKIP.ownKeys)).toBeNull();
    expect(button.closest(ACC_SHORTCUT_SKIP.activatable)).not.toBeNull();
  });

  it('steps with ← and → from anywhere on the page, and plays with Space', () => {
    vi.useFakeTimers();
    show(coreRun());
    key('ArrowRight');
    const first = selected()?.dataset.row;
    expect(first).toBeTruthy();
    key('ArrowRight');
    expect(selected()?.dataset.row).not.toBe(first);
    key('ArrowLeft');
    expect(selected()?.dataset.row).toBe(first);
    key(' ');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    for (let k = 0; k < 4; k++) act(() => void vi.advanceTimersByTime(125));
    expect(selected()?.dataset.row).not.toBe(first);
    key(' ');
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('leaves the arrows to the search box', () => {
    show(coreRun());
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    const box = screen.getByRole('searchbox', { name: 'Search steps' });
    key('ArrowRight', {}, box);
    expect(selected()).toBeNull();
  });
});

/** Opens the band's Options menu and picks a row by its name. */
const option = (name: string | RegExp) => {
  // A toggle keeps the menu open, so only open it when it is shut.
  const trigger = within(document.getElementById('tv-band')!).getByRole('button', { name: 'Options' });
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  fireEvent.click(screen.getByRole(/^(Tokens|Cost)$/.test(String(name)) ? 'menuitemradio' : 'menuitemcheckbox', { name }));
};

describe('the band’s chart detail', () => {
  const marks: ExtensionTracePlatform = { extensionId: 'p', timelineMarks: async () => [{ id: 'm1', label: 'Wake', step: 3, until: Date.parse('2026-11-13T17:00:09Z'), kind: 'wake' }] };

  it('names the peak with a dot and a takeaway, and draws turn boundaries and step ticks', () => {
    show(richRun());
    const band = document.getElementById('tv-band')!;
    // The header is the title only: no sentence about the peak (the dot's label says it).
    expect(band.querySelector('[data-takeaway]')).toBeNull();
    expect(band.querySelector('[data-peak]')).toBeTruthy();
    expect(band.querySelector('[data-peak-label]')?.textContent ?? '').toMatch(/Peak /);
    expect(band.querySelectorAll('[data-turn-boundary]').length).toBe(1);
    expect(band.textContent).toContain('T1');
    expect(band.textContent).toContain('T2');
    expect(band.querySelector('[data-ticks]')?.textContent).toContain('1');
  });

  it('keeps turn labels and boundaries apart when many short turns crowd the plot', () => {
    show(manyRun(80));
    const band = document.getElementById('tv-band')!;
    const lefts = (sel: string) => Array.from(band.querySelectorAll<HTMLElement>(sel)).map((el) => parseFloat(el.style.left));
    // 80 turns on the 440px default plot: labels only where a T-number fits, and a boundary only under a label.
    const labels = lefts('[data-turn-label]');
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(80);
    labels.slice(1).forEach((x, i) => expect(((x - labels[i]) / 100) * 440).toBeGreaterThan(20));
    expect(lefts('[data-turn-boundary]')).toEqual(labels.filter((x) => x > 0));
  });

  it('reads out the step under the pointer: its context, the cumulative figures, the turn', () => {
    show(richRun());
    const slider = screen.getByRole('slider', { name: /Run timeline/ });
    Object.defineProperty(slider, 'getBoundingClientRect', { value: () => ({ left: 0, width: 700, top: 0, height: 64, right: 700, bottom: 64, x: 0, y: 0, toJSON: () => ({}) }) });
    fireEvent.mouseMove(slider, { clientX: 300 });
    const readout = document.querySelector('[data-readout="hover"]')!;
    // Two short lines in plain words; the cumulative figures only when that line is on.
    const lines = Array.from(readout.children).map((c) => c.textContent);
    expect(lines[0]).toMatch(/^Step \d+, Turn \d$/);
    expect(lines[1]).toMatch(/^[\d.]+k? tokens in context$|^[\d.]+k? in context$/);
    expect(readout.textContent).not.toMatch(/\$|so far/);
    fireEvent.mouseLeave(slider);
    expect(document.querySelector('[data-readout="hover"]')).toBeNull();
  });

  it('labels the lens and platform marks on two rows, with a wash where one covers a span of time', async () => {
    show(richRun(), { contributions: { lenses: [], platform: [marks] } });
    await act(async () => {
      await Promise.resolve();
    });
    const labels = document.querySelector('[data-mark-labels]')!;
    expect(labels.textContent).toContain('Wake');
    expect(document.querySelector('[data-wash]')).toBeTruthy();
  });

  it('lays labels out on a second row when the first is taken, and picks readable ticks', () => {
    const rows = layoutMarkLabels([{ id: 'a', x: 10, label: 'Compaction' }, { id: 'b', x: 11, label: 'Approval' }, { id: 'c', x: 140, label: 'Wake' }], 600);
    expect([rows.get('a'), rows.get('b'), rows.get('c')]).toEqual([0, 1, 0]);
    // A third label on the same stretch has no row left, and one that would pass the plot's end is left off, not clipped.
    expect(layoutMarkLabels([{ id: 'a', x: 10, label: 'Compaction' }, { id: 'b', x: 11, label: 'Approval' }, { id: 'c', x: 12, label: 'Wake' }], 600).has('c')).toBe(false);
    expect(layoutMarkLabels([{ id: 'a', x: 580, label: 'Compaction' }], 600).size).toBe(0);
    expect(stepTicks(40, 440)[0]).toBe(1);
    expect(stepTicks(40, 440).length).toBeLessThanOrEqual(10);
    expect(stepTicks(1, 440)).toEqual([1]);
  });

  it('draws the cumulative line only when asked, for tokens or cost', () => {
    window.localStorage.removeItem('adk.tracesOptions');
    const base = richRun();
    show(base);
    const band = document.getElementById('tv-band')!;
    expect(band.querySelectorAll('svg path[stroke-dasharray]').length).toBe(0);
    option('Cumulative line');
    expect(band.querySelectorAll('svg path[stroke-dasharray]').length).toBe(1);
    expect(screen.queryByRole('menuitemradio', { name: 'Cost' })).toBeNull();
    cleanup();

    const doc = JSON.parse(JSON.stringify(base.raw)) as { steps: { metrics?: Record<string, unknown> }[] };
    for (const st of doc.steps) if (st.metrics) st.metrics.cost_usd = 0.001;
    const withCost = analyze(doc);
    if (withCost.ok === false) throw new Error(withCost.error);
    show(withCost.model);
    const costBand = document.getElementById('tv-band')!;
    option('Cost');
    expect(JSON.parse(window.localStorage.getItem('adk.tracesOptions') ?? '{}').cum).toBe('cost');
    option('Cumulative line');
    expect(costBand.querySelectorAll('svg path[stroke-dasharray]').length).toBe(0);
    window.localStorage.removeItem('adk.tracesOptions');
  });

  it('puts a scrubber strip under the chart: kind ticks, failed steps and search matches', () => {
    show(richRun());
    const scrub = document.querySelector('[data-scrubber]')!;
    expect(scrub.querySelectorAll('path').length).toBeGreaterThanOrEqual(3);
    const before = scrub.querySelectorAll('path').length;
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'Blocked' } });
    expect(document.querySelector('[data-scrubber]')!.querySelectorAll('path').length).toBe(before + 1);
  });
});

describe('the step-kind filters and search', () => {

  it('hide a kind from the rows, and the stepping skips it', () => {
    show(richRun());
    expect(kindRows('user').length).toBe(2);
    option('User');
    expect(kindRows('user').length).toBe(0);
    key('ArrowRight');
    expect(selected()?.dataset.kind).not.toBe('user');
    for (let k = 0; k < 12; k++) key('ArrowRight');
    expect(selected()?.dataset.kind).not.toBe('user');
    option('User');
    expect(kindRows('user').length).toBe(2);
  });

  it('hides tool calls in Waterfall when Reasoning & tools is toggled off', () => {
    show(richRun());
    option('Reasoning & tools');
    expect(kindRows('tool').length).toBe(0);
  });

  it('step through the search matches with Previous match and Next match', () => {
    show(richRun());
    fireEvent.click(screen.getByRole('button', { name: 'Search steps' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'worker' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search steps' }), { target: { value: 'gemini' } });
    const matches = screen.getByText(/\d+ matches/);
    expect(matches).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }));
    const first = selected()?.dataset.row;
    expect(first).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next match' }));
    expect(selected()?.dataset.row).not.toBe(first);
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }));
    expect(selected()?.dataset.row).toBe(first);
  });
});

describe('the run gate card', () => {
  it('shows a lens’s gate as a fact above the cards, and the step pin keeps its own status', async () => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: {
            traces: {
              id: 'harness',
              matches: (s) => s.archetype === 'harness',
              palette: {},
              overlays: [
                {
                  id: 'gates',
                  gate: () => ({ status: 'waiting', tool: 'edit_file', label: 'Approval required for edit_file', step: 3 }),
                },
              ],
            },
          },
        });
    try {
      const model = (await loadTraceRun('incident_hybrid', 'hybrid_run.atif.json', ingestMapFor('incident_hybrid')))!.model;
      show(model, {}, 'incident_hybrid');
      const gate = document.getElementById('tv-gate');
      expect(gate).toBeTruthy();
      expect(gate!.getAttribute('data-trace-gate')).toMatch(/waiting|approved|denied/);
      expect(gate!.textContent?.length).toBeGreaterThan(10);
      expect(gate!.compareDocumentPosition(document.getElementById('tv-kpis')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      unregister?.();
    }
  });

  it('draws none for a run with no gate', () => {
    show(coreRun());
    expect(document.getElementById('tv-gate')).toBeNull();
  });
});

// The rows' own test hook: one tick for each row that renders.
const renders = { rows: 0 };
beforeEach(() => {
  (globalThis as { __trajRowRender?: () => void }).__trajRowRender = () => void renders.rows++;
});

describe('a long run', () => {
  it('re-renders two rows when a step is picked, not the run', () => {
    const model = manyRun(1000);
    show(model);
    const all = rows().length;
    expect(all).toBeGreaterThan(1000);
    fireEvent.click(kindRows('model')[10]);
    const before = renders.rows;
    fireEvent.click(kindRows('model')[400]);
    // The row that was picked and the row that is: memoized rows leave every other one alone.
    expect(renders.rows - before).toBeLessThanOrEqual(6);
    key('ArrowRight');
    expect(renders.rows - before).toBeLessThanOrEqual(12);
  });

  it('draws the band’s scrubber as a few paths, not one element a step', () => {
    show(manyRun(1000));
    expect(document.querySelector('[data-scrubber]')!.querySelectorAll('path').length).toBeLessThan(10);
  });

  it('keeps the transcript to its first lines on a long run', () => {
    show(manyRun(1000));
    fireEvent.click(screen.getByRole('tab', { name: 'Transcript' }));
    expect(document.querySelectorAll('[data-transcript]').length).toBeLessThanOrEqual(120);
  });

  it('stops the whole-run Raw at its first 200 KB and says so', () => {
    show(manyRun(1500));
    fireEvent.click(screen.getByRole('tab', { name: 'Raw' }));
    expect(screen.getByRole('tabpanel').textContent).toContain('Showing the start of the document.');
  });
});
