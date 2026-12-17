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

// A test-only fourth archetype (plan Phase 4.4): `example`, a kind no real module claims. It fills every contract
// slot with something small and recognizable, so a test can find each contribution in the real resolvers and the
// rendered surfaces. It is registered through the registry's composition seam (`registerArchetype`) only, with no
// core edit: the proof that adding an archetype is a module folder plus one line in the registry.
//
// Its words stand in for a module's own `copy.ts` (EXAMPLE_COPY); its sample run is ATIF built here (exampleRun).
import React from 'react';
import type { ArchetypeModule, TraceLens } from '../contract.ts';

export const EXAMPLE_KIND = 'example';
export const EXAMPLE_APP = 'example_agent';
export const EXAMPLE_RUN_FILE = 'example_run.atif.json';

export const EXAMPLE_COPY = {
  label: 'Example',
  badge: 'Example node',
  nodeSubtitle: 'Runs the example loop',
  details: 'Example details',
  tab: 'Example tab',
  tabSummary: 'Example tab summary',
  tabBody: 'Example canvas body',
  section: 'Example section',
  sectionBody: 'Example section body',
  inspectorView: 'Example inspector view',
  inspectorViewSummary: 'Example inspector summary',
  inspectorViewBody: 'Example inspector view body',
  inspectorNodeSection: 'Example node section',
  inspectorNodeSectionBody: 'Example node section body',
  runView: 'Example run view',
  runViewBody: 'Example run view body',
  overviewSection: 'Example overview section',
  overviewSectionBody: 'Example overview section body',
  action: 'Example action',
  deployField: 'Example bundle',
  deployFieldSummary: 'Ships the example bundle',
  kpi: 'Example KPI',
  kpiSummary: 'Example scorecard',
  logFilter: 'Example filter',
  page: 'Example page',
  pageDescription: 'What the example module adds to the nav',
  pageBody: 'Example page body',
  runLabel: 'Example run',
  traceKpi: 'Example steps',
  rail: 'Example rail',
  railRow: 'Example rail row',
  segment: 'Example loop',
} as const;

/** A minimal ATIF-v1.8 run of `app`, its spans of `kind`: an ask, a tool call and an answer. */
export function exampleRun(app: string, kind: string): string {
  return JSON.stringify({
    schema_version: 'ATIF-v1.8',
    session_id: `ses_${app}`,
    agent: { name: app, version: '1.0.0', model_name: 'gemini-3.8-flash', extra: { span: { archetype: kind, agent: app } } },
    steps: [
      { step_id: 1, timestamp: '2026-10-30T13:40:00Z', source: 'user', message: `What does ${app} do?` },
      {
        step_id: 2,
        timestamp: '2026-10-30T13:40:02Z',
        source: 'agent',
        message: '',
        model_name: 'gemini-3.8-flash',
        metrics: { prompt_tokens: 1200, completion_tokens: 20, cached_tokens: 0, cost_usd: 0.0004 },
        tool_calls: [{ tool_call_id: 'c-1', function_name: 'example_tool', arguments: { q: 'loop' } }],
        observation: { results: [{ source_call_id: 'c-1', content: '{"ok": true}' }] },
      },
      {
        step_id: 3,
        timestamp: '2026-10-30T13:40:04Z',
        source: 'agent',
        message: 'It runs the example loop.',
        model_name: 'gemini-3.8-flash',
        metrics: { prompt_tokens: 1400, completion_tokens: 40, cached_tokens: 1024, cost_usd: 0.0003 },
      },
    ],
    final_metrics: { total_prompt_tokens: 2600, total_completion_tokens: 60, total_cached_tokens: 1024, total_cost_usd: 0.0007, total_steps: 3 },
  });
}

const exampleLens: TraceLens = {
  id: EXAMPLE_KIND,
  matches: (span) => span.archetype === EXAMPLE_KIND,
  palette: {},
  segments: (model, scope) => {
    const ranges = scope ?? [{ start: 0, end: model.steps.length - 1 }];
    return ranges.map((r) => ({ start: r.start, end: r.end, key: 'loop', label: EXAMPLE_COPY.segment, token: null }));
  },
  runLabel: () => EXAMPLE_COPY.runLabel,
  kpis: [{ id: 'example-steps', label: EXAMPLE_COPY.traceKpi, value: (model) => ({ figure: String(model.steps.length) }) }],
  railSections: [{ id: 'example-rail', title: EXAMPLE_COPY.rail, rows: (model) => [{ label: EXAMPLE_COPY.railRow, value: String(model.steps.length) }] }],
};

export const fakeModule: ArchetypeModule = {
  id: EXAMPLE_KIND,
  label: EXAMPLE_COPY.label,
  icon: 'science',
  // A number, not `true`: a more specific claim than any built-in module makes.
  claims: (node) => (node.kind === EXAMPLE_KIND ? 2 : false),
  build: {
    badge: () => EXAMPLE_COPY.badge,
    nodeRenderer: () => ({ icon: 'science', subtitle: EXAMPLE_COPY.nodeSubtitle }),
    nodeDetails: [
      {
        id: 'example-details',
        Component: ({ node }) => React.createElement('p', { id: `example-details-${node.name}` }, EXAMPLE_COPY.details),
      },
    ],
    canvasTabs: [
      {
        id: 'example-tab',
        label: EXAMPLE_COPY.tab,
        icon: 'science',
        summary: EXAMPLE_COPY.tabSummary,
        Component: ({ app }) => React.createElement('div', { id: 'example-tab-body', 'data-app': app }, EXAMPLE_COPY.tabBody),
      },
    ],
    panelSections: [
      {
        id: 'example-section',
        label: EXAMPLE_COPY.section,
        Component: ({ id, nodes }) => React.createElement('p', { id: `${id}-nodes`, 'data-nodes': nodes.map((n) => n.name).join(',') }, EXAMPLE_COPY.sectionBody),
      },
    ],
  },
  inspector: {
    views: [
      {
        id: 'example-inspector-view',
        label: EXAMPLE_COPY.inspectorView,
        icon: 'science',
        summary: EXAMPLE_COPY.inspectorViewSummary,
        Component: ({ app }) => React.createElement('div', { id: 'example-inspector-view-body', 'data-app': app }, EXAMPLE_COPY.inspectorViewBody),
      },
    ],
    nodeSections: [
      {
        id: 'example-node-section',
        label: EXAMPLE_COPY.inspectorNodeSection,
        Component: ({ node, badge }) =>
          React.createElement('p', { id: `example-node-section-${node.name}`, 'data-badge': badge ?? '' }, EXAMPLE_COPY.inspectorNodeSectionBody),
      },
    ],
  },
  playground: {
    actions: {
      tool: (call) =>
        call.name === 'example_tool'
          ? {
              marker: { glyph: 'science', text: EXAMPLE_COPY.action, subject: call.name, status: call.running ? 'running' : 'done' },
              render: ({ id }) => React.createElement('span', { id: `${id}-example` }, EXAMPLE_COPY.action),
            }
          : null,
    },
  },
  ship: { deployFields: [{ id: 'example-bundle', label: EXAMPLE_COPY.deployField, summary: EXAMPLE_COPY.deployFieldSummary }] },
  operate: {
    traces: exampleLens,
    traceFixtures: {
      runs: { [EXAMPLE_APP]: [{ file: EXAMPLE_RUN_FILE, format: 'atif' }] },
      load: async (file) => (file === EXAMPLE_RUN_FILE ? exampleRun(EXAMPLE_APP, EXAMPLE_KIND) : null),
    },
    runViews: [
      {
        id: 'example-run-view',
        label: EXAMPLE_COPY.runView,
        icon: 'science',
        Component: ({ id, app, run }) =>
          React.createElement('div', { id: `${id}-content`, 'data-app': app, 'data-run': run?.runId ?? '' }, EXAMPLE_COPY.runViewBody),
      },
    ],
    kpis: [
      {
        id: 'example-kpi',
        label: EXAMPLE_COPY.kpi,
        summaries: () => [{ id: 'example-kpi', label: EXAMPLE_COPY.kpiSummary, value: 42, unit: 'count' }],
      },
    ],
    logFilters: [{ id: 'example', label: EXAMPLE_COPY.logFilter, icon: 'science', query: () => 'example_tool' }],
    pages: [
      {
        id: 'example-page',
        group: 'operate',
        label: EXAMPLE_COPY.page,
        description: EXAMPLE_COPY.pageDescription,
        icon: 'science',
        path: 'example-page',
        Component: () => React.createElement('div', { id: 'example-page-body' }, EXAMPLE_COPY.pageBody),
      },
    ],
  },
  overview: {
    sections: [
      {
        id: 'example-overview-section',
        label: EXAMPLE_COPY.overviewSection,
        Component: ({ id, nodes }) =>
          React.createElement('p', { id: `${id}-nodes`, 'data-nodes': nodes.map((n) => n.name).join(',') }, EXAMPLE_COPY.overviewSectionBody),
      },
    ],
  },
};
