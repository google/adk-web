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

// Archetype module conformance (plan Phase 4.3): every registered module against the fixture agents (pure LlmAgent,
// Workflow and Harness, the hybrid incident_responder, voice_concierge whose kind no module claims, and an agent with
// no facts nodes). It checks what the contract promises and no type can:
//   - a module claims only its own nodes, and no two modules claim a kind equally;
//   - every slot renders or computes without throwing: canvas tabs, panel sections, node details, badges and boxes,
//     thread actions, sample sessions, the trace lens over the module's own sample runs, KPIs, log filters, deploy
//     fields and pages;
//   - ids are unique across modules (and clear of core's), where a surface keys or routes by them;
//   - every copy constant a module imports exists and is non-empty.
// New modules are covered with no edit here: the list comes from the registry.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as ts from 'typescript';
import { ROUTES } from '../../routes.ts';
import { SAMPLE_AGENT_FACTS, factsFor } from '../../platform/core/agentFacts.ts';
import type { AdkEvent, MetricsResponse } from '../../platform/core/adkTypes.ts';
import { analyze } from '../../features/traces/atif/analyze.ts';
import type { AtifModel } from '../../platform/traces/atifModel.ts';
import { runSpanMeta, stepExtra } from '../../platform/traces/contract.ts';
import { lensScopes, resolveTraceContributions, rootKind } from '../../features/traces/registry.ts';
import { ingestMapFor } from '../../features/traces/run/TraceRunPage.tsx';
import { loadTraceRun } from '../../features/traces/run/loadRun.ts';
import { traceSlots } from '../../features/traces/run/traceRunModel.ts';
import type { AgentFacts, AgentNodeFacts, ArchetypeModule, TraceLens } from '../contract.ts';
import { ARCHETYPES, resolveArchetypes } from '../registry.ts';
import { exampleRun } from './fakeModule.ts';
import { ARCH, SRC, adkRel, parse, sources } from './sourceScan.ts';

vi.setConfig({ testTimeout: 60_000 });

/** The fixture agents: each archetype pure, the hybrid, a kind no module claims, and no nodes at all. */
const AGENTS = ['llm_assistant', 'order_workflow', 'incident_responder', 'voice_concierge'] as const;
const EMPTY: Pick<AgentFacts, 'nodes'> = { nodes: [] };
const factsOf = (app: string): Pick<AgentFacts, 'nodes'> => {
  const facts = factsFor(app);
  if (!facts) throw new Error(`no facts for ${app}`);
  return facts;
};
/** Every agent the module tests run against: the fixture agents by app, and the empty agent as ''. */
const APPS = [...AGENTS, ''];
const resolutionOf = (app: string) => resolveArchetypes(app ? factsOf(app) : EMPTY);

const METRICS: MetricsResponse = {
  start: '2026-11-01T12:00:00Z',
  end: '2026-11-02T12:00:00Z',
  bucketSeconds: 3600,
  summaries: [{ id: 'requests', label: 'Requests', value: 1200, unit: 'count' }],
  charts: [],
};

const fetchStub = vi.fn(async () => new Response('{}', { status: 404 }));
beforeAll(() => vi.stubGlobal('fetch', fetchStub));
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

/** Renders `ui` the way the ADK mounts its pages: a query client (no retries) and a router at `entry`. */
const renderIn = (ui: React.ReactElement, entry: string = ROUTES.DEV_TOOLS_ADK_PLAYGROUND) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

const withApp = (route: string, app: string) => (app ? `/agents/${app}${route}` : route);

/** A module's nodes in an agent: those that resolved to it (none for an agent it has no part in). */
function nodesFor(module: ArchetypeModule, app: string): AgentNodeFacts[] {
  return resolutionOf(app)
    .nodes.filter((n) => n.module === module)
    .map((n) => n.node);
}

describe.each(ARCHETYPES.map((m) => [m.id, m] as const))('module %s', (_id, module) => {
  it('has a label and claims only its own nodes', () => {
    expect(module.label.trim()).not.toBe('');
    for (const app of AGENTS) {
      for (const { node, module: owner } of resolutionOf(app).nodes) {
        if (owner === module) {
          // A node resolves to a module that claims it, or to the fallback when nothing does.
          const claimed = Number(module.claims(node)) > 0;
          const unclaimed = ARCHETYPES.every((m) => !(Number(m.claims(node)) > 0));
          expect(claimed || unclaimed, `${app}/${node.name}`).toBe(true);
        }
      }
    }
  });

  it('renders its canvas tabs and panel sections for every fixture agent', () => {
    for (const app of APPS) {
      for (const tab of module.build?.canvasTabs ?? []) {
        expect(tab.label.trim(), tab.id).not.toBe('');
        expect(() => renderIn(<tab.Component app={app} />, withApp(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, app)), `${tab.id} · ${app}`).not.toThrow();
        cleanup();
      }
      for (const section of module.build?.panelSections ?? []) {
        expect(section.label.trim(), section.id).not.toBe('');
        const nodes = nodesFor(module, app);
        expect(() => renderIn(<section.Component app={app} id={`conformance-${section.id}`} nodes={nodes} />), `${section.id} · ${app}`).not.toThrow();
        cleanup();
      }
      for (const view of module.inspector?.views ?? []) {
        expect(view.label.trim(), view.id).not.toBe('');
        const nodes = nodesFor(module, app);
        expect(() => renderIn(<view.Component app={app} id={`conformance-${view.id}`} nodes={nodes} />), `${view.id} · ${app}`).not.toThrow();
        cleanup();
      }
      for (const section of module.overview?.sections ?? []) {
        expect(section.label.trim(), section.id).not.toBe('');
        const nodes = nodesFor(module, app);
        expect(() => renderIn(<section.Component app={app} id={`conformance-${section.id}`} nodes={nodes} />), `${section.id} · ${app}`).not.toThrow();
        cleanup();
      }
      for (const runView of module.operate?.runViews ?? []) {
        expect(runView.label.trim(), runView.id).not.toBe('');
        expect(() => renderIn(<runView.Component id={`conformance-${runView.id}`} app={app} />), `${runView.id} · ${app}`).not.toThrow();
        cleanup();
      }
    }
  });

  it('draws every node it resolves: badge, box and details', () => {
    const nodes = [...new Map(AGENTS.flatMap((app) => nodesFor(module, app).map((n) => [`${app}/${n.name}`, { app, node: n }] as const))).values()];
    for (const { app, node } of nodes) {
      const graphNode = { name: node.name, kind: node.kind };
      const badge = module.build?.badge?.(graphNode) ?? null;
      expect(badge === null || badge.trim() !== '', node.name).toBe(true);
      expect(() => module.build?.nodeRenderer?.(graphNode)).not.toThrow();
      for (const section of module.build?.nodeDetails ?? []) {
        if (section.matches && !section.matches(graphNode)) continue;
        expect(() => renderIn(<section.Component app={app} node={graphNode} badge={badge} />), `${section.id} · ${node.name}`).not.toThrow();
        cleanup();
      }
      for (const section of module.inspector?.nodeSections ?? []) {
        if (section.matches && !section.matches(graphNode)) continue;
        expect(() => renderIn(<section.Component app={app} node={graphNode} badge={badge} />), `${section.id} · ${node.name}`).not.toThrow();
        cleanup();
      }
    }
  });

  it('renders its thread actions and serves its sample sessions', async () => {
    const actions = module.playground?.actions;
    const samples = module.playground?.samples ?? [];
    const events: AdkEvent[] = samples.flatMap((s) => s.session('pr_reviewer', 'user').events ?? []);
    if (actions) {
      const calls = events.flatMap((e) => (e.content?.parts ?? []).flatMap((p) => (p.functionCall ? [p.functionCall] : [])));
      for (const call of [...calls, { name: 'bash', args: { command: 'ls' } }, { name: 'no_such_tool', args: {} }]) {
        const action = actions.tool({ name: call.name ?? '', args: (call.args ?? {}) as Record<string, unknown>, running: false });
        if (action) {
          expect(action.marker.text.trim(), call.name).not.toBe('');
          expect(() => renderIn(<>{action.render({ id: 'conformance-action' })}</>), call.name).not.toThrow();
          cleanup();
        }
      }
      for (const event of events) expect(() => actions.inEvent?.(events, event, false)).not.toThrow();
      const code = actions.code?.({ code: 'print(1)', language: 'PYTHON', output: '1', outcome: 'OUTCOME_OK', settled: true });
      if (code) expect(() => renderIn(<>{code.render({ id: 'conformance-code' })}</>)).not.toThrow();
      expect(() => actions.waitsOnUser?.({ error: 'x' })).not.toThrow();
    }
    for (const sample of samples) {
      expect(sample.title.trim()).not.toBe('');
      for (const app of APPS) {
        expect(() => [sample.listedFor(app), sample.opensFor?.(app), sample.summary(app, 'user')]).not.toThrow();
      }
      const session = sample.session('pr_reviewer', 'user');
      for (const event of session.events ?? []) expect(sample.ownsEvent(event.id), event.id).toBe(true);
      expect(sample.ownsEvent('not-a-sample-event')).toBe(false);
      const traced = (session.events ?? []).find((e) => e.author !== 'user');
      if (traced) expect(() => sample.eventTrace('pr_reviewer', traced.id!)).not.toThrow();
      for (const Part of [sample.Banner]) {
        if (Part) {
          expect(() => renderIn(<Part />)).not.toThrow();
          cleanup();
        }
      }
    }
  });

  it('draws its trace lens over its own sample runs', async () => {
    const lens = module.operate?.traces;
    if (!lens) return;
    expect(lens.id).toBe(module.id);
    const runs = Object.entries(module.operate?.traceFixtures?.runs ?? {}).flatMap(([app, fixtures]) => fixtures.map((f) => ({ app, file: f.file })));
    const models: { app: string; model: AtifModel }[] = [];
    for (const { app, file } of runs) {
      const loaded = await loadTraceRun(app, file, ingestMapFor(app));
      expect(loaded, `${app}/${file}`).not.toBeNull();
      models.push({ app, model: loaded!.model });
    }
    // A module with a lens and no sample runs (generic) is drawn over a run of a kind no module claims.
    if (!models.length) {
      const result = analyze(exampleRun('voice_concierge', 'live'));
      if (result.ok === false) throw new Error(result.error);
      models.push({ app: 'voice_concierge', model: result.model });
    }
    for (const { app, model } of models) {
      // Core's own computation of the run page's slots from the app's resolved lenses.
      const contributions = resolveTraceContributions(app);
      const lenses = contributions.lenses;
      expect(() => traceSlots(model, contributions, lensScopes(model, lenses, app), rootKind(app)), `${app}`).not.toThrow();
      // And every slot of this module's lens on its own.
      exerciseLens(lens, model, app);
    }
  });

  it('computes its KPIs and log filters, and labels its deploy fields, for every fixture agent', () => {
    for (const app of APPS) {
      for (const kpi of module.operate?.kpis ?? []) {
        expect(kpi.label.trim()).not.toBe('');
        const summaries = kpi.summaries(app, METRICS, true);
        for (const s of summaries) expect(s.label.trim(), `${kpi.id} · ${app}`).not.toBe('');
      }
      for (const filter of module.operate?.logFilters ?? []) {
        expect(filter.label.trim()).not.toBe('');
        expect(typeof filter.query(app)).toBe('string');
      }
    }
    for (const field of module.ship?.deployFields ?? []) expect(field.label.trim(), field.id).not.toBe('');
  });

  it('renders its pages and monitoring sections for every fixture agent', () => {
    for (const page of [...(module.build?.pages ?? []), ...(module.operate?.pages ?? [])]) {
      expect(page.label.trim()).not.toBe('');
      expect(page.description.trim()).not.toBe('');
      for (const app of APPS) {
        expect(() => renderIn(<page.Component />, withApp(`${ROUTES.DEV_TOOLS_ADK}/${page.path}`, app)), `${page.id} · ${app}`).not.toThrow();
        cleanup();
      }
    }
    for (const section of module.operate?.monitoringSections ?? []) {
      for (const app of APPS) {
        if (section.matches && !section.matches(app)) continue;
        expect(() => renderIn(<section.Component id={`conformance-${section.id}`} app={app} />, withApp(ROUTES.DEV_TOOLS_ADK_MONITORING, app)), `${section.id} · ${app}`).not.toThrow();
        cleanup();
      }
    }
  });
});

function exerciseLens(lens: TraceLens, model: AtifModel, app: string) {
  const all = [{ start: 0, end: model.steps.length - 1 }];
  expect(() => lens.segments?.(model)).not.toThrow();
  expect(() => lens.segments?.(model, all)).not.toThrow();
  expect(() => lens.runLabel?.(runSpanMeta(model, rootKind(app)), model)).not.toThrow();
  for (const key of Object.keys(lens.palette)) expect(() => lens.segmentLabel?.(key)).not.toThrow();
  for (const section of lens.railSections ?? []) expect(() => section.rows(model)).not.toThrow();
  for (const kpi of lens.kpis ?? []) expect(() => kpi.value(model)).not.toThrow();
  for (const renderer of lens.stepRenderers ?? []) {
    for (const step of model.steps) {
      if (!renderer.kinds.includes(step.kind) || (renderer.matches && !renderer.matches(step, model))) continue;
      expect(() => renderer.blocks(step, model), `${renderer.id} · step ${step.id}`).not.toThrow();
    }
  }
  for (const overlay of lens.overlays ?? []) {
    expect(() => overlay.marks?.(model)).not.toThrow();
    expect(() => overlay.gate?.(model)).not.toThrow();
  }
  const ref = { app, runId: 'conformance', source: 'fixture' as const };
  for (const column of lens.listColumns ?? []) expect(() => [column.cell(ref, model), column.cell(ref, null)]).not.toThrow();
  for (const filter of lens.listFilters ?? []) expect(() => [filter.test(ref, model), filter.test(ref, null)]).not.toThrow();
  expect(() => model.steps.map((s) => stepExtra(s))).not.toThrow();
}

describe('across modules', () => {
  it('resolves the fixture agents, and the agent with no nodes, through the registry', () => {
    expect(resolveArchetypes(EMPTY).modules).toEqual([]);
    expect(resolveArchetypes(EMPTY).root.id).toBe('generic');
    expect(resolutionOf('voice_concierge').modules.map((m) => m.id)).toEqual(['generic']);
    expect(resolutionOf('incident_responder').modules.length).toBeGreaterThan(1);
  });

  it('never has two modules claim a kind equally (registry order would hide it)', () => {
    const kinds = new Set([...SAMPLE_AGENT_FACTS.flatMap((f) => f.nodes.map((n) => n.kind)), 'agent', 'start', 'function', 'join', 'live', '']);
    for (const kind of kinds) {
      const node = { name: 'n', kind };
      const scores = ARCHETYPES.map((m) => Number(m.claims(node))).filter((s) => s > 0);
      const top = Math.max(0, ...scores);
      expect(scores.filter((s) => s === top).length <= 1, `kind ${kind}`).toBe(true);
    }
  });

  it('keeps ids unique across modules, and clear of core’s, wherever a surface keys or routes by them', () => {
    const unique = (label: string, ids: string[], reserved: readonly string[] = []) => {
      const dupes = ids.filter((id, i) => ids.indexOf(id) !== i || reserved.includes(id));
      expect(dupes, label).toEqual([]);
    };
    const all = <T,>(pick: (m: ArchetypeModule) => T[] | undefined) => ARCHETYPES.flatMap((m) => pick(m) ?? []);
    // Core's own pages: the literal `<Route path>`s in AdkRoutes.tsx (module pages are routed from the registry).
    const coreSegments: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText() === 'path' && node.initializer && ts.isStringLiteral(node.initializer)) {
        coreSegments.push(node.initializer.text.split('/')[0]);
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(path.join(SRC, 'app/Routes.tsx')));
    expect(coreSegments).toContain('playground');
    unique('module ids', ARCHETYPES.map((m) => m.id));
    unique('canvas tabs', all((m) => m.build?.canvasTabs).map((t) => t.id), ['graph', 'trace', 'event', 'events']);
    unique('panel sections', all((m) => m.build?.panelSections).map((s) => s.id), ['ext-debug', 'settings', 'state', 'artifacts', 'evals', 'session']);
    unique('node details', all((m) => m.build?.nodeDetails).map((s) => s.id));
    unique('inspector views', all((m) => m.inspector?.views).map((v) => v.id), ['details', 'agent']);
    unique('inspector node sections', all((m) => m.inspector?.nodeSections).map((s) => s.id));
    unique('run views', all((m) => m.operate?.runViews).map((v) => v.id), ['view', 'panel', 'step', 'rail']);
    unique('overview sections', all((m) => m.overview?.sections).map((s) => s.id), ['metrics', 'lifecycle', 'pillars', 'powered-by']);
    unique('KPIs', all((m) => m.operate?.kpis).map((k) => k.id));
    unique('log filters', all((m) => m.operate?.logFilters).map((f) => f.id));
    unique('deploy fields', all((m) => m.ship?.deployFields).map((f) => f.id));
    unique('pages', all((m) => [...(m.build?.pages ?? []), ...(m.operate?.pages ?? [])]).map((p) => p.id));
    unique('page routes', all((m) => [...(m.build?.pages ?? []), ...(m.operate?.pages ?? [])]).map((p) => p.path), [...coreSegments, ...ARCHETYPES.map((m) => m.id)]);
    unique('sample sessions', all((m) => m.playground?.samples).map((s) => s.id));
    unique('trace fixtures', all((m) => Object.values(m.operate?.traceFixtures?.runs ?? {}).flat()).map((f) => f.file));
  });
});

/* Copy */

const OWN_COPY = import.meta.glob<Record<string, unknown>>(['../*/copy.ts', '../../_internal/*/copy.ts'], { eager: true });
const SHARED_COPY = import.meta.glob<Record<string, unknown>>(['../../copy.ts', '../../copy/*.ts'], { eager: true });
const HERE = path.join(ARCH, '__tests__');
const COPY_FILES = new Map(Object.entries({ ...OWN_COPY, ...SHARED_COPY }).map(([key, mod]) => [path.resolve(HERE, key), mod]));
const moduleDir = (id: string) => {
  const pub = path.join(ARCH, id);
  return fs.existsSync(pub) ? pub : path.join(SRC, '_internal', id);
};

/** Every name a file imports from a copy file, with the copy file. */
function copyImports(file: string): { copy: string; name: string }[] {
  const out: { copy: string; name: string }[] = [];
  parse(file).forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
    const target = path.resolve(path.dirname(file), node.moduleSpecifier.text);
    if (!COPY_FILES.has(target)) return;
    const named = node.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const e of named.elements) out.push({ copy: target, name: (e.propertyName ?? e.name).text });
  });
  return out;
}

/** A copy constant: a non-empty string, a function that fills one, or a table of them (`TRACES_GATE_CHANNELS`). */
function expectCopy(value: unknown, where: string) {
  if (typeof value === 'string') expect(value.trim(), where).not.toBe('');
  else if (typeof value === 'function') return;
  else if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    expect(entries.length, where).toBeGreaterThan(0);
    for (const [key, v] of entries) expectCopy(v, `${where}.${key}`);
  } else expect.fail(`${where}: ${String(value)} is not copy`);
}

describe('module copy', () => {
  it('finds the copy files (the glob paths are right)', () => {
    expect(COPY_FILES.has(path.join(SRC, 'copy.ts'))).toBe(true);
    for (const m of ARCHETYPES) expect(COPY_FILES.has(path.join(moduleDir(m.id), 'copy.ts')), m.id).toBe(true);
  });

  it.each(ARCHETYPES.map((m) => [m.id] as const))('%s: every copy constant it imports exists and is non-empty', (id) => {
    const files = sources(moduleDir(id)).filter((f) => !/[\\/]__tests__[\\/]/.test(f) && fs.existsSync(f));
    const imports = files.flatMap((f) => copyImports(f).map((i) => ({ ...i, file: adkRel(f) })));
    expect(imports.length).toBeGreaterThan(0);
    for (const { copy, name, file } of imports) {
      const value = COPY_FILES.get(copy)![name];
      const where = `${file}: ${name} from ${path.relative(SRC, copy)}`;
      expect(value, where).toBeDefined();
      expectCopy(value, where);
    }
  });

  it.each(ARCHETYPES.map((m) => [m.id] as const))('%s: its own copy.ts has no empty string', (id) => {
    const own = COPY_FILES.get(path.join(moduleDir(id), 'copy.ts'))!;
    for (const [name, value] of Object.entries(own)) expectCopy(value, name);
  });
});
