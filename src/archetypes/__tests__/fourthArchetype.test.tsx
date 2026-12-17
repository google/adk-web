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

// The fourth-archetype test: a test-only module of a
// kind no real module claims (`example`, fakeModule.ts) is registered cleanly through the registry, with
// no core edit, and every surface finds what it contributes for an agent whose facts say `example`: the real
// resolvers, and the real components rendering it (Playground panel and canvas, Graph tab, thread marker, Traces run
// page, Monitoring, the Deploy dialog, the nav and the routed page). Agents of other kinds don't see it.
//
// Only the agent's facts are a test double: agents-cli's facts file (`agentFacts.ts`) gains `example_agent`.
import { hubClientId, hubKeys, type HubSession } from '../../hub/index.ts';
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { QueryClient } from '@tanstack/react-query';
import { createFakeHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { ROUTES } from '../../routes.ts';
import { keys } from '../../platform/core/state.ts';
import { setAgentsListForTests } from '../../platform/fleet/useHubAgents.ts';
import type { AdkAppGraph, Deployment, MetricsResponse } from '../../platform/core/adkTypes.ts';
import { NewDeployDialog } from '../../features/deployments/NewDeployDialog.tsx';
import { AgentOverviewPage } from '../../features/agent/overview/AgentOverviewPage.tsx';
import { modulePagesFor, navModelFor, navItems } from '../../features/navigation/navModel.ts';
import { MonitoringView } from '../../features/monitoring/MonitoringView.tsx';
import { PlaygroundPanel } from '../../features/playground/PlaygroundPanel.tsx';
import { ActionMarker } from '../../features/playground/Markers.tsx';
import { buildTurns, toolAction } from '../../features/traces/thread.ts';
import { Canvas } from '../../features/playground/canvas/Canvas.tsx';
import { GraphTab } from '../../features/inspector/graph/GraphTab.tsx';
import type { CanvasControls } from '../../features/playground/useCanvasTabs.ts';
import { fixturesFor } from '../../features/traces/fixtures/index.ts';
import { ingestFor, resolveTraceContributions } from '../../features/traces/registry.ts';
import { TraceRunPage } from '../../features/traces/run/TraceRunPage.tsx';
import type { AgentFacts } from '../contract.ts';
import {
  ARCHETYPES,
  archetypesFor,
  inspectorNodeSectionsFor,
  inspectorViewsFor,
  moduleCanvasTab,
  moduleInspectorView,
  modulePages,
  overviewSectionsFor,
  registerArchetype,
  resolveArchetypes,
  runViewsFor,
  threadActionSets,
} from '../registry.ts';
import { EXAMPLE_APP, EXAMPLE_COPY, EXAMPLE_KIND, EXAMPLE_RUN_FILE, fakeModule } from './fakeModule.ts';

vi.mock('../../platform/core/agentFacts.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../platform/core/agentFacts.ts')>();
  const example: AgentFacts = {
    app: 'example_agent',
    framework: 'adk-python',
    model: 'gemini-3.8-flash',
    nodes: [{ name: 'example_agent', kind: 'example' }],
    targets: ['local', 'cloud_run'],
    files: [],
    telemetry: [],
    labels: {},
    blocks: {},
  };
  return { ...real, factsFor: (app: string | undefined) => (app === 'example_agent' ? example : real.factsFor(app)) };
});

vi.setConfig({ testTimeout: 30_000 });
const SLOW = { timeout: 10_000 };

let unregister: () => void = () => {};
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  unregister = registerArchetype(fakeModule);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  unregister();
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
afterEach(cleanup);

const DEPLOYMENT: Deployment = {
  id: 'example-dep-1',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'trailhead-agents-prod',
  resourceName: 'example-agent',
  displayName: EXAMPLE_APP,
  state: 'ready',
  matchesApp: true,
} as Deployment;

const METRICS: MetricsResponse = {
  start: '2026-11-01T12:00:00Z',
  end: '2026-11-02T12:00:00Z',
  bucketSeconds: 3600,
  summaries: [{ id: 'requests', label: 'Requests', value: 100, unit: 'count' }],
  charts: [],
};

const GRAPH: AdkAppGraph = { name: EXAMPLE_APP, root_agent: { name: EXAMPLE_APP, type: 'agent' } };

/** A client that answers from what's seeded and never fetches. */
function seededClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(keys.apps, [EXAMPLE_APP]);
  client.setQueryData(hubKeys.evalRuns(EXAMPLE_APP), {
    schema: 'eval-runs-list/v1',
    agent: EXAMPLE_APP,
    runs: [],
    notes: [],
  });
  const hub = createFakeHubClient();
  client.setQueryData<HubSession>(hubKeys.session(hubClientId(hub)), {
    schema: 'hub-session/v1',
    host: 'local',
    signed_in: true,
    credential_source: 'adc_user',
    email: 'dev@acme.com',
    catalog_projects: ['trailhead-agents-prod'],
    capabilities: { cloud_writes: true },
  });
  client.setQueryData(keys.deployments(EXAMPLE_APP), { project: 'trailhead-agents-prod', region: 'us-central1', deployments: [DEPLOYMENT] });
  client.setQueryData(keys.metrics(EXAMPLE_APP, DEPLOYMENT.id, '1d'), METRICS);
  client.setQueryData(keys.graph(EXAMPLE_APP), GRAPH);
  // The agent is in the person's list, which every page of an agent checks.
  setAgentsListForTests(
    {
      schema: 'agents-list/v1',
      rows: [{ agent: EXAMPLE_APP, target: 'local', where: `agents/${EXAMPLE_APP}`, state: 'not deployed', you_can: ['build', 'eval', 'deploy'], stage: 'Build' }],
    } as never,
    { client: hub, queryClient: client },
  );
  return { client, hub };
}

const renderAt = (ui: React.ReactElement, entry = `/agents/${EXAMPLE_APP}${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`) => {
  const { client, hub } = seededClient();
  return render(
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

describe('a fourth archetype, registered with no core edit', () => {
  it('joins the registry before generic, and resolves an agent whose facts say `example`', () => {
    expect(ARCHETYPES.slice(-2).map((m) => m.id)).toEqual([EXAMPLE_KIND, 'generic']);
    const resolution = archetypesFor(EXAMPLE_APP);
    expect(resolution.root).toBe(fakeModule);
    expect(resolution.modules).toEqual([fakeModule]);
    // Hybrid: an `example` node inside a workflow resolves to the module, the workflow root to its own.
    const hybrid = resolveArchetypes({ nodes: [{ name: 'flow', kind: 'workflow' }, { name: 'helper', kind: EXAMPLE_KIND }] });
    expect(hybrid.forNode('helper')).toBe(fakeModule);
    expect(hybrid.root.id).toBe('workflow');
    // Other agents don't see it.
    for (const app of ['llm_assistant', 'order_workflow', 'incident_responder', 'voice_concierge']) {
      expect(archetypesFor(app).modules, app).not.toContain(fakeModule);
      expect(modulePagesFor(app).map((p) => p.id), app).not.toContain('example-page');
    }
  });

  it('shows up in every registry resolver core reads', () => {
    expect(moduleCanvasTab('example-tab')?.label).toBe(EXAMPLE_COPY.tab);
    expect(moduleInspectorView('example-inspector-view')?.label).toBe(EXAMPLE_COPY.inspectorView);
    expect(inspectorViewsFor(EXAMPLE_APP).map((v) => [v.id, v.label, v.module.id])).toEqual([
      ['example-inspector-view', EXAMPLE_COPY.inspectorView, EXAMPLE_KIND],
    ]);
    expect(
      inspectorNodeSectionsFor(EXAMPLE_APP, { name: EXAMPLE_APP, kind: EXAMPLE_KIND }).map((s) => [s.id, s.badge, s.module.id]),
    ).toEqual([['example-node-section', EXAMPLE_COPY.badge, EXAMPLE_KIND]]);
    expect(runViewsFor(EXAMPLE_APP).map((v) => [v.id, v.label, v.module.id])).toEqual([
      ['example-run-view', EXAMPLE_COPY.runView, EXAMPLE_KIND],
    ]);
    expect(overviewSectionsFor(EXAMPLE_APP).map((s) => [s.id, s.label, s.module.id])).toEqual([
      ['example-overview-section', EXAMPLE_COPY.overviewSection, EXAMPLE_KIND],
    ]);
    expect(threadActionSets()).toContain(fakeModule.playground!.actions);
    expect(modulePages().map((p) => p.id)).toContain('example-page');
    expect(modulePagesFor(EXAMPLE_APP).map((p) => [p.id, p.route])).toEqual([['example-page', `${ROUTES.DEV_TOOLS_ADK}/example-page`]]);
    expect(resolveTraceContributions(EXAMPLE_APP).lenses.map((l) => [l.id, l.moduleId])).toEqual([[EXAMPLE_KIND, EXAMPLE_KIND]]);
    expect(fixturesFor(EXAMPLE_APP)).toEqual([{ file: EXAMPLE_RUN_FILE, format: 'atif' }]);
    expect(ingestFor(EXAMPLE_APP, 'atif')).toBeNull();
  });

  it('adds its canvas tab row and its panel section to the Playground panel', () => {
    const noop = vi.fn();
    renderAt(
      <PlaygroundPanel
        app={EXAMPLE_APP}
        onClose={noop}
        onOpenTab={noop}
        userId="user"
        onUserChange={noop}
        streaming={false}
        onStreamingChange={noop}
        artifacts={[]}
        onOpenArtifact={noop}
        entries={{}}
        session={null}
        state={{}}
      />,
    );
    const row = document.getElementById('adk-playground-panel-example-tab');
    expect(row?.textContent).toContain(EXAMPLE_COPY.tab);
    expect(row?.textContent).toContain(EXAMPLE_COPY.tabSummary);
    fireEvent.click(row!.querySelector('button') ?? row!);
    expect(noop).toHaveBeenCalledWith('example-tab');
    expect(document.body.textContent).toContain(EXAMPLE_COPY.section);
    const body = document.getElementById('adk-playground-panel-example-section-nodes');
    expect(body?.textContent).toBe(EXAMPLE_COPY.sectionBody);
    expect(body?.getAttribute('data-nodes')).toBe(EXAMPLE_APP);
    // No other module's rows or sections.
    expect(document.getElementById('adk-playground-panel-workspace')).toBeNull();
    expect(document.querySelector('[id^="adk-playground-panel-generic"]')).toBeNull();
  });

  it('opens its canvas tab in the Playground canvas, named and drawn by the module', () => {
    const canvas = { tabs: ['graph', 'trace', 'event', 'example-tab'], open: vi.fn(), close: vi.fn() } as unknown as CanvasControls;
    renderAt(
      <Canvas canvas={canvas} eventId={null} active="example-tab" onCollapse={vi.fn()} onClose={vi.fn()} app={EXAMPLE_APP} sessionId={null} events={[]} local />,
    );
    expect(document.getElementById('adk-canvas-tab-example-tab')?.textContent).toContain(EXAMPLE_COPY.tab);
    expect(document.getElementById('example-tab-body')?.getAttribute('data-app')).toBe(EXAMPLE_APP);
  });

  it('draws its node on the Graph tab with its badge and box, and its details section', async () => {
    renderAt(<GraphTab app={EXAMPLE_APP} />);
    await waitFor(() => expect(document.body.textContent).toContain(EXAMPLE_COPY.badge), SLOW);
    expect(document.body.textContent).toContain(EXAMPLE_COPY.nodeSubtitle);
    fireEvent.click(screen.getAllByText(EXAMPLE_APP)[0]);
    await waitFor(() => expect(document.getElementById(`example-details-${EXAMPLE_APP}`)?.textContent).toBe(EXAMPLE_COPY.details), SLOW);
  });

  it('draws its tool calls in the Playground thread through its thread actions', () => {
    const turns = buildTurns(
      [
        {
          id: 'e-1',
          invocationId: 'inv-1',
          author: EXAMPLE_APP,
          content: { role: 'model', parts: [{ functionCall: { id: 'c-1', name: 'example_tool', args: { q: 'loop' } } }] },
        },
      ] as never,
      false,
    );
    const unit = turns.flatMap((t) => t.units).find((u) => u.kind === 'tool');
    expect(unit).toBeDefined();
    const action = toolAction({ name: 'example_tool', args: { q: 'loop' }, running: false });
    expect(action?.marker.text).toBe(EXAMPLE_COPY.action);
    render(<ActionMarker id="example-unit" action={action!} selected={false} />);
    expect(document.getElementById('adk-example-unit')?.textContent).toContain(EXAMPLE_COPY.action);
    expect(document.getElementById('adk-example-unit-view-example')?.textContent).toBe(EXAMPLE_COPY.action);
  });

  it('draws its rail section in the Run overview and its runViews on the Traces run page', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    const { container } = renderAt(
      <TraceRunPage app={EXAMPLE_APP} runId={EXAMPLE_RUN_FILE} onBack={() => {}} />,
      `/agents/${EXAMPLE_APP}/traces?trace=${EXAMPLE_RUN_FILE}`,
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(`What does ${EXAMPLE_APP} do?`), SLOW);
    await waitFor(() => expect(container.textContent).toContain(EXAMPLE_COPY.rail), SLOW);
    expect(container.textContent).toContain(EXAMPLE_COPY.runView);
    expect(container.querySelector('[role="treegrid"]')).not.toBeNull();
    // The module's run view is a closed section of the overview until opened.
    expect(document.getElementById('adk-trace-run-view-example-run-view-content')).toBeNull();
    fireEvent.click(container.querySelector('[id$="-x-example-run-view"]') as HTMLElement);
    const runViewBody = document.getElementById('adk-trace-run-view-example-run-view-content');
    expect(runViewBody?.textContent).toBe(EXAMPLE_COPY.runViewBody);
    expect(runViewBody?.getAttribute('data-app')).toBe(EXAMPLE_APP);
    expect(runViewBody?.getAttribute('data-run')).toBe(EXAMPLE_RUN_FILE);
    // The run's kind sits in Run details inside Run overview.
    const rd = document.getElementById('adk-trace-run-view-detail-rd')!;
    fireEvent.click(rd);
    expect(rd.parentElement!.textContent).toContain(EXAMPLE_COPY.runLabel);
  });

  it('adds its overview section to the Agent Overview page', async () => {
    renderAt(<AgentOverviewPage />, `/agents/${EXAMPLE_APP}`);
    await waitFor(() => expect(document.getElementById('adk-agent-overview-example-overview-section-title')).not.toBeNull(), SLOW);
    expect(document.body.textContent).toContain(EXAMPLE_COPY.overviewSection);
    const nodesEl = document.getElementById('adk-agent-overview-example-overview-section-nodes');
    expect(nodesEl?.textContent).toBe(EXAMPLE_COPY.overviewSectionBody);
    expect(nodesEl?.getAttribute('data-nodes')).toBe(EXAMPLE_APP);
  });

  it('adds its KPI to Monitoring', async () => {
    renderAt(<MonitoringView />, `/agents/${EXAMPLE_APP}${ROUTES.DEV_TOOLS_ADK_MONITORING}`);
    await waitFor(() => expect(document.body.textContent).toContain(EXAMPLE_COPY.kpiSummary), SLOW);
  });

  it('adds its field to the Deploy dialog', async () => {
    renderAt(<NewDeployDialog open onClose={vi.fn()} app={EXAMPLE_APP} project="trailhead-agents-prod" region="us-central1" runtimes={[]} />);
    await waitFor(() => expect(document.getElementById('adk-deploy-example-bundle')?.textContent).toContain(EXAMPLE_COPY.deployField), SLOW);
  });

  it('adds its page to the agent’s nav, and the ADK routes serve it', async () => {
    const nav = navModelFor({
      path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
      app: EXAMPLE_APP,
      localApps: [EXAMPLE_APP],
      modulePages: modulePagesFor(EXAMPLE_APP),
      extensionModules: [],
    });
    expect(navItems(nav).map((i) => i.label)).toContain(EXAMPLE_COPY.page);
    const { AppRoutes } = await import('../../app/Routes.tsx');
    renderAt(
      <Routes>
        <Route path="/*" element={<AppRoutes />} />
      </Routes>,
      `/agents/${EXAMPLE_APP}${ROUTES.DEV_TOOLS_ADK}/example-page`,
    );
    await waitFor(() => expect(document.getElementById('example-page-body')?.textContent).toBe(EXAMPLE_COPY.pageBody), SLOW);
  });
});
