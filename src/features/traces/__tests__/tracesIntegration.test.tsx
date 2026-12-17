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

// Traces integration: one trajectory view everywhere. Playground sessions and Eval cases become ATIF through
// Core's sources; the canvas Trace tab opens on the run; the Eval case panel draws
// the case's run; and every fleet agent's list opens a run page for each of its fixtures through the list's loader.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { QueryClient } from '@tanstack/react-query';
import { archetypeById } from '../../../archetypes/registry.ts';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { hasMaterialSymbol } from '../../../styles/materialSymbolsSubset.ts';
import { CrumbBack } from '../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { BILLING_TRACE } from '../../inspector/graph/__tests__/graphTraceFixtures.ts';
import { analyze } from '../atif/analyze.ts';
import { parseSampleRunId } from '../list/sampleRuns.ts';
import { resolveTraceContributions } from '../registry.ts';
import { eventsToAtif } from '../../../platform/traces/coreSources.ts';
import { defaultExtensionSpecs } from '../../../platform/extensions/index.ts';
import { tracePlatformFor } from '../traceSlots.ts';

import { HubError, type HubClient, PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.setConfig({ testTimeout: 60_000 });

vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: [], isLoading: false }) };
});

// After the mock: the list reads the fleet.
const { TracesRoute } = await import('../run/TracesRoute.tsx');
const { TraceTab } = await import('../../playground/canvas/TraceTab.tsx');

const INV = 'e-963c10c3-9852-46be-b21a-870dd3ef21a3';
const T0 = 1_793_400_000;

/** A Playground session: one run that calls a tool, gets its result, and replies; plus a second run. */
const EVENTS: AdkEvent[] = [
  { id: 'u1', invocationId: INV, author: 'user', timestamp: T0, content: { role: 'user', parts: [{ text: 'Show my recent charges' }] } },
  {
    id: 'a1',
    invocationId: INV,
    author: 'billing_assistant',
    timestamp: T0 + 1,
    modelVersion: 'gemini-flash-latest',
    usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 30 },
    content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'list_recent_charges', args: { days: 30 } } }] },
  },
  { id: 'a1p', invocationId: INV, author: 'billing_assistant', timestamp: T0 + 1.5, partial: true, content: { role: 'model', parts: [{ text: 'Your rec' }] } },
  { id: 't1', invocationId: INV, author: 'billing_assistant', timestamp: T0 + 2, content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'list_recent_charges', response: { charges: [89.99, 89.99] } } }] } },
  {
    id: 'a2',
    invocationId: INV,
    author: 'billing_assistant',
    timestamp: T0 + 3,
    modelVersion: 'gemini-flash-latest',
    usageMetadata: { promptTokenCount: 1500, candidatesTokenCount: 60 },
    content: { role: 'model', parts: [{ text: 'You were charged $89.99 twice.' }] },
  },
  { id: 'u2', invocationId: 'e-other', author: 'user', timestamp: T0 + 60, content: { role: 'user', parts: [{ text: 'Thanks' }] } },
];

// Charts measure their box; jsdom lays nothing out.
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 640 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  vi.unstubAllGlobals();
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('Core trace sources', () => {
  it('writes one Playground run as ATIF: prompt, tool call with its result, reply, tokens; no lens assumed', () => {
    const raw = eventsToAtif(EVENTS, { app: 'billing_assistant', sessionId: 's1', invocationId: INV });
    const r = analyze(raw);
    if (r.ok === false) throw new Error(r.error);
    const m = r.model;
    expect(m.steps.map((s) => s.source)).toEqual(['user', 'agent', 'agent']);
    expect(m.steps[1].calls[0]).toMatchObject({ name: 'list_recent_charges', error: false });
    expect(m.steps[1].calls[0].result).toContain('89.99');
    expect(m.steps[2].message).toBe('You were charged $89.99 twice.');
    expect(m.summary.prompt).toBe(2700);
    // No span archetype: the agent's own decides, so strict gating stays the registry's.
    expect(JSON.stringify(raw)).not.toContain('archetype');
  });

  it('marks a tool response that reports an error as an error step', () => {
    const failing = EVENTS.map((e) => (e.id === 't1' ? { ...e, content: { parts: [{ functionResponse: { id: 'c1', name: 'list_recent_charges', response: { error: 'PERMISSION_DENIED' } } }] } } : e));
    const r = analyze(eventsToAtif(failing, { app: 'billing_assistant', sessionId: 's1', invocationId: INV }));
    if (r.ok === false) throw new Error(r.error);
    expect(r.model.errors).toEqual([1]);
  });
});

describe('platform sample data stays on sample runs', () => {
  it('rejects with HubError when an extension has no matching command fixtures', async () => {
    const ext = tracePlatformFor({
      ...defaultExtensionSpecs()[0],
      id: 'partner-ext',
      name: 'partner-ext',
      manifest: {
        schema: 'agents-cli-extension/v1alpha1',
        name: 'partner-ext',
        acc: { traces: { run_facts: 'partner-facts', timeline_marks: 'partner-marks' } },
      },
    })!;
    await expect(ext.runFacts!({ app: 'llm_assistant', runId: `s1:${INV}`, source: 'playground' })).rejects.toThrow(HubError);
    await expect(ext.timelineMarks!({ app: 'llm_assistant', runId: 'run-1:case-1', source: 'eval' })).rejects.toThrow(HubError);
  });
});

describe('Playground canvas → Trace tab', () => {
  const baseHub = createFakeHubClient();
  const stubSessionTrace = () =>
    { testHubClient = createFakeHubClient({
        runtime: (target) => ({
          ...baseHub.runtime(target),
          request: (async (reqPath: string) => {
            if (reqPath === '/debug/trace/session/s1') return BILLING_TRACE;
            throw new HubError('not available', 503, 'not_available');
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
      }); }

  const renderTab = (events: AdkEvent[] = EVENTS) =>
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client()}>
        <ThemeProvider>
        <MemoryRouter>
          <TraceTab app="billing_assistant" sessionId="s1" events={events} invocationId={null} onInvocationChange={vi.fn()} local />
        </MemoryRouter>
</ThemeProvider>
      </PlatformQueryProvider>,
    );

  const viewEl = () => document.getElementById('adk-trace-view');
  /**
   * The canvas measured 640px wide, so the run figures show (they need 560px; jsdom has no ResizeObserver, so the view
   * stays narrow without one): every observer hears that width at once.
   */
  const wideCanvas = () =>
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly cb: ResizeObserverCallback) {}
        observe(el: Element) {
          this.cb([{ target: el, contentRect: { width: 640, height: 400 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      },
    );

  it('opens on the run in the one trajectory view, compact (drill-in always)', async () => {
    stubSessionTrace();
    const wide = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    try {
      renderTab();
      await waitFor(() => expect(viewEl()).toBeTruthy());
      // Drill-in even on a wide window: the list alone, no overview card beside it, no Run overview button.
      expect(viewEl()!.getAttribute('data-layout')).toBe('drill');
      expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Run overview' })).toBeNull();
      expect(screen.queryByRole('columnheader', { name: 'Tokens' })).toBeNull();
      expect(document.querySelector('[data-trace-density]')).toBeNull();
      // Waterfall | Context sit on the steps' own header row with the search, not in the toolbar; OTel spans is gone.
      expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Waterfall', 'Context']);
      expect(document.getElementById('adk-trace-toolbar')!.querySelector('[role="radio"]')).toBeNull();
      const stepsHead = screen.getByRole('region', { name: 'Steps' }).firstElementChild!;
      expect(stepsHead.querySelector('[role="radiogroup"]')).toBeTruthy();
      expect(stepsHead.querySelector('#adk-trace-view-q-toggle')).toBeTruthy();
      fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
      expect(document.getElementById('adk-trace-run-context-call')).toBeTruthy();
      fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
      expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: wide });
    }
  });

  it('says the run’s status as one quiet word after the run picker, with no facts line over the figures (`[trace toolbar]`)', async () => {
    stubSessionTrace();
    renderTab();
    await waitFor(() => expect(document.getElementById('adk-trace-status')).toBeTruthy());
    const status = document.getElementById('adk-trace-status')!;
    expect(status.textContent).toBe('Completed');
    expect(status.closest('#adk-trace-toolbar')).toBeTruthy();
    expect(document.getElementById('adk-trace-run')!.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Quiet: Body S muted, no tag, pill or mark.
    expect(status.className).toMatch(/\bbody-small\b/);
    expect(status.className).toMatch(/text-ui-on-surface-variant/);
    expect(status.querySelector('[aria-hidden]')).toBeNull();
    expect(document.getElementById('adk-trace-view-facts')).toBeNull();
    // The OTel spans view and its span count are gone.
    expect(screen.queryByRole('radio', { name: 'OTel spans' })).toBeNull();
    expect(document.getElementById('adk-trace-toolbar')?.textContent).not.toMatch(/\d+ spans/);
    expect(document.querySelectorAll('[id^="adk-trace-span-"]')).toHaveLength(0);
  });

  it('joins the run figures like Key metrics, the run band as their last card, on the canvas’s 16px edge (`[joined run figures]`)', async () => {
    stubSessionTrace();
    wideCanvas();
    renderTab();
    await waitFor(() => expect(document.getElementById('adk-trace-view-kpis')).toBeTruthy());
    const figures = document.querySelector('[data-run-figures]')!;
    expect(figures.className).toMatch(/\bmx-4\b/);
    expect(figures.className).toContain('gap-[4px]');
    const tiles = [...document.getElementById('adk-trace-view-kpis')!.children] as HTMLElement[];
    expect(tiles.length).toBeGreaterThan(1);
    // On one row: the first tile rounds its top start corner as the group's outline; where tiles meet, UI kit small.
    expect(tiles[0].className).toContain('rounded-ss-card');
    expect(tiles[0].className).toContain('rounded-se-small');
    // The band under them takes the bottom corners; the tiles' bottoms meet it small.
    expect(tiles[0].className).toContain('rounded-es-small');
    const band = document.getElementById('adk-trace-view-band')!;
    expect(band.parentElement).toBe(figures);
    expect(band.className).toContain('rounded-es-card');
    expect(band.className).toContain('rounded-ss-small');
    // Smaller tiles for the narrow column: 12px in, a Body S label, the figure in Emphasized Body L.
    expect(tiles[0].className).toMatch(/\bp-3\b/);
    expect(tiles[0].querySelector('h3')!.className).toMatch(/\bbody-small\b/);
    expect(tiles[0].querySelector('.body-large-emphasized')).toBeTruthy();
  });

  it('draws the run from its spans when the session has no events for it', async () => {
    stubSessionTrace();
    renderTab([]);
    await waitFor(() => expect(viewEl()).toBeTruthy());
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    expect(document.getElementById('adk-trace-empty')).toBeNull();
  });

  it('opens a step in place of the list and goes back, as a session reopened in the Playground does', async () => {
    stubSessionTrace();
    const first = renderTab();
    await waitFor(() => expect(viewEl()).toBeTruthy());
    first.unmount();
    // Reopening the session mounts the tab again on the same run: the same compact view comes back.
    renderTab();
    await waitFor(() => expect(viewEl()).toBeTruthy());
    const row = screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool')!;
    fireEvent.click(row);
    expect(screen.getByRole('region', { name: 'Step details' })).toBeTruthy();
    expect(screen.queryByRole('treegrid')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to steps (Esc)' }));
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
  });

  it('sits flat on the canvas: no wrapper or card of its own; one divider over the steps’ header row (canvas rule 6a, `[trace toolbar]`)', async () => {
    stubSessionTrace();
    wideCanvas();
    renderTab();
    await waitFor(() => expect(viewEl()).toBeTruthy());
    const FRAME = /(^|\s)(ring-1|ring-inset|rounded-large|bg-ui-surface-bright|border-b|border-t)(?=\s|$)/;
    const framed = (...els: (Element | null)[]) => els.filter((el) => FRAME.test(el?.getAttribute('class') ?? '')).map((el) => el?.getAttribute('class'));
    // The view is the tab body itself, beside the toolbar.
    expect(viewEl()!.parentElement).toBe(document.getElementById('adk-trace-toolbar')!.parentElement);
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(framed(steps, steps.firstElementChild)).toEqual([]);
    // The header row under the run figures draws the one divider over it, across the text's edge (`DIVIDER_ABOVE`).
    expect(steps.firstElementChild!.className).toContain('acc-line-above');
    expect(steps.firstElementChild!.className).toMatch(/\bmx-4\b/);
    // A step opened in place of the list: no card, and no rule under its header or its tabs.
    fireEvent.click(screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool')!);
    const step = screen.getByRole('region', { name: 'Step details' });
    expect(framed(step, step.firstElementChild, screen.getByRole('tablist'))).toEqual([]);
  });

  it('offers Open full page as an icon at the toolbar’s end when the Playground can open the run on Traces', async () => {
    stubSessionTrace();
    const onOpen = vi.fn();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client()}>
        <ThemeProvider>
          <MemoryRouter>
            <TraceTab app="billing_assistant" sessionId="s1" events={EVENTS} invocationId={null} onInvocationChange={vi.fn()} local onOpenInTraces={onOpen} />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(viewEl()).toBeTruthy());
    const open = screen.getByRole('button', { name: 'Open full page' });
    // Icon-only: the glyph, its name in the tooltip and the accessible name, no visible label.
    expect(open.textContent).not.toContain('Open full page');
    expect(open.closest('#adk-trace-toolbar')).toBeTruthy();
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledOnce();
  });
});

describe('every fleet agent: list → run page for each fixture → back', () => {
  const FLEET = archetypeById('harness')
    ? ['llm_assistant', 'order_workflow', 'incident_hybrid', 'pr_reviewer', 'inventory_agent']
    : ['llm_assistant', 'order_workflow', 'incident_hybrid', 'inventory_agent'];
  const rowIds = () => [...document.querySelectorAll('#adk-traces-table tbody tr[role="link"]')].map((r) => r.id.replace('adk-traces-table-row-', ''));

  const renderRoute = (app: string, env: string) =>
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client()}>
        <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_TRACES}?env=${env}`]}>
          <TracesRoute />
          <CrumbBack />
        </MemoryRouter>
</ThemeProvider>
      </PlatformQueryProvider>,
    );

  for (const app of FLEET) {
    it(`${app}: opens a run page for every fixture its list shows, core plus only what it declares`, async () => {
      // prod first; an environment you can't read (inventory_agent's prod) falls back to dev.
      let ids: string[] = [];
      for (const env of ['prod', 'dev']) {
        renderRoute(app, env);
        await waitFor(() => expect(document.querySelector('#adk-traces-table, #adk-traces-empty, #adk-traces-denied')).toBeTruthy());
        ids = rowIds();
        if (ids.length) break;
        cleanup();
      }
      expect(ids.length).toBeGreaterThan(0);
      const byFile = new Map<string, string>();
      for (const id of ids) {
        const file = parseSampleRunId(id)!.file;
        if (!byFile.has(file)) byFile.set(file, id);
      }
      const resolved = resolveTraceContributions(app);
      for (const id of byFile.values()) {
        fireEvent.click(document.getElementById(`adk-traces-table-row-${id}`)!);
        await waitFor(() => expect(document.querySelector('[role="treegrid"]')).toBeTruthy(), { timeout: 30_000 });
        expect(document.getElementById('adk-trace-run-error')).toBeNull();
        expect(screen.queryByText('Approve')).toBeNull();
        expect(screen.queryByText('Deny')).toBeNull();
        // Strict gating: platform actions only from the platforms this agent resolves.
        const actions = [...document.querySelectorAll('[id^="adk-trace-run-action-"]')].map((b) => b.id.replace('adk-trace-run-action-', ''));
        const declared = new Set(resolved.platform.flatMap((p) => (p.actions ?? []).map((a) => a.id)));
        for (const a of actions) expect(declared.has(a)).toBe(true);
        // A clean title and no fixture filename anywhere on the page.
        expect(document.querySelector('#adk-trace-run h1')).toBeTruthy();
        expect(document.getElementById('adk-trace-run')?.textContent).not.toMatch(/\.atif\.json|\.jsonl/);
        fireEvent.click(document.getElementById(ACC_BREADCRUMB_BACK_ID)!);
        await waitFor(() => expect(document.getElementById('adk-traces-table')).toBeTruthy());
      }
    });
  }
});

describe('old ?view=timeline|graph|tree|context links', () => {
  it.each([
    ['timeline', 'Waterfall'],
    ['graph', 'Waterfall'],
    ['story', 'Waterfall'],
    ['tree', 'Waterfall'],
    ['context', 'Context'],
    ['slow', 'Waterfall'],
  ])('?view=%s on a run lands on the %s mode of the one trajectory view, whose header matches the core page', async (view, mode) => {
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client()}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[`/agents/llm_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?env=prod&trace=${encodeURIComponent('prod:0:llm_run.atif.json')}&view=${view}`]}>
            <TracesRoute />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(screen.getByRole('radio', { name: mode })).toBeTruthy(), { timeout: 30_000 });
    expect(screen.getByRole('radio', { name: mode }).getAttribute('aria-checked')).toBe('true');
    expect(document.getElementById('adk-trace-run-graph-view')).toBeNull();
    expect(document.getElementById('adk-trace-run-context-view')).toBeNull();
    // The run page has the core page's header: the Download icon and its menu, no pills and no line under the title.
    expect(screen.getByRole('button', { name: 'Download' }).getAttribute('aria-haspopup')).toBe('menu');
    expect(document.getElementById('adk-trace-run-tag')).toBeNull();
    expect(document.getElementById('adk-trace-run-view-facts')).toBeNull();
  });
});

describe('the mode in the URL', () => {
  it('writes the picked mode to ?view= and leaves Tree out', async () => {
    const Where = () => <div id="where-search">{useLocation().search}</div>;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client()}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[`/agents/llm_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}?env=prod&trace=${encodeURIComponent('prod:0:llm_run.atif.json')}`]}>
            <Where />
            <TracesRoute />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Context' })).toBeTruthy(), { timeout: 30_000 });
    fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
    expect(document.getElementById('where-search')?.textContent).toContain('view=context');
    fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
    expect(document.getElementById('where-search')?.textContent).not.toContain('view=');
  });
});

describe('icon font guard: adk/traces and adk/extensions', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const roots = [path.resolve(here, '..'), path.resolve(here, '../../extensions')];
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(p);
      return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
    });

  it('resolves every icon literal under adk/traces and adk/extensions in Material Symbols Rounded', () => {
    const missing: string[] = [];
    const patterns = [
      /<Icon\b[^>]*>\s*([a-z0-9_]+)\s*<\/Icon>/g,
      /\bicon=["']([a-z0-9_]+)["']/g,
      /\bicon:\s*["']([a-z0-9_]+)["']/g,
    ];
    for (const root of roots) {
      for (const file of walk(root)) {
        const text = fs.readFileSync(file, 'utf8');
        for (const re of patterns) {
          for (const m of text.matchAll(re)) {
            const name = m[1];
            if (!hasMaterialSymbol(name)) {
              missing.push(`${path.relative(roots[0], file)}: ${name}`);
            }
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
