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

// Tier 2, proven (plan Phase 5.2; exit criterion "a non-ADK framework through data only renders its graph and
// Traces"): langgraph_triage is a LangGraph agent that provides only agents-cli's three standard shapes (facts, a
// graph, ATIF runs), from ui/src/hub/fixtures/data-adapters/langgraph_triage/.
// No archetype module claims its kinds, so every surface draws it through the generic module and core's own code
// paths: the Playground's Graph tab (the ADK Workflow graph layout, through `toAdkAppGraph`), the generic note, the
// Traces list and the run page. It is no fleet agent, so no list shows it; a direct URL opens it.
//
// The hub is the fixture transport here, so each surface reads the client's fallback: the same files the cloud mock
// serves (`dataAdapters.test.ts` checks the mock's routes). On http the graph comes only from the runtime.
import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { buildGraph } from '../../platform/core/runtimeScope.ts';
import { HubError, PlatformQueryProvider, type HubClient } from '../../platform/query/index.ts';
import { FLEET_SEEDS } from '../../platform/core/agentSeeds.ts';
import { factsFor, SAMPLE_AGENT_FACTS } from '../../platform/core/agentFacts.ts';
import { dataAdapterGraph, toAdkAppGraph } from '../../hub/dataAdapterGraphs.ts';
import { PlaygroundPanel } from '../../features/playground/PlaygroundPanel.tsx';
import { GraphTab } from '../../features/inspector/graph/GraphTab.tsx';
import { layoutGraph } from '../../features/inspector/graph/graphModel.ts';
import { TracesView } from '../../features/traces/TracesView.tsx';
import { fixturesFor } from '../../features/traces/fixtures/index.ts';
import { TraceRunPage } from '../../features/traces/run/TraceRunPage.tsx';
import { genericNoSupport } from '../generic/copy.ts';
import { archetypesFor } from '../registry.ts';

vi.setConfig({ testTimeout: 30_000 });
const SLOW = { timeout: 10_000 };
const APP = 'langgraph_triage';
const RUN = 'langgraph_triage_run.atif.json';
const NODES = ['classify', 'lookup_account', 'search_kb', 'draft_reply', 'escalate'];

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const innerWidthDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
  if (innerWidthDesc) Object.defineProperty(window, 'innerWidth', innerWidthDesc);
});
let testHubClient: HubClient | undefined;
beforeEach(() => {
  testHubClient = createFakeHubClient();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

const renderAt = (ui: React.ReactElement, entry: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
      <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
</ThemeProvider>
    </PlatformQueryProvider>,
  );

describe('a framework with no archetype module, through data only', () => {
  it('resolves every node to generic, from facts that name the framework and its kinds', () => {
    expect(factsFor(APP)?.framework).toBe('langgraph');
    expect(factsFor(APP)?.nodes.slice(1).map((n) => n.kind)).toEqual(NODES.map(() => 'langgraph-node'));
    const resolution = archetypesFor(APP);
    expect(resolution.modules.map((m) => m.id)).toEqual(['generic']);
    for (const name of NODES) expect(resolution.forNode(name).id).toBe('generic');
  });

  it('is no fleet agent: neither the fleet facts nor the fleet seeds list it', () => {
    expect(SAMPLE_AGENT_FACTS.map((f) => f.app)).not.toContain(APP);
    expect(Object.keys(FLEET_SEEDS)).not.toContain(APP);
  });

  it('draws the shared fixture graph on the fixture transport only; on http it asks the runtime and never falls back', async () => {
    const sample = dataAdapterGraph(APP)!;
    expect(await buildGraph(testHubClient!, APP)).toEqual(toAdkAppGraph(sample));

    const getAppInfo = vi.fn(async () => {
      throw new HubError('offline', 503, 'not_available');
    });
    const hub = createFakeHubClient({ transport: 'http', getAppInfo });
    const result = await buildGraph(hub, APP);
    expect(result.note).toBe('runtime-unreachable');
    expect(result.root_agent.name).toBe(APP);
    expect(getAppInfo).toHaveBeenCalledWith(APP, APP);
  });

  it('lays the graph out from its entry, as generic cards with their tools and routes', () => {
    const layout = layoutGraph(toAdkAppGraph(dataAdapterGraph(APP)!).root_agent, archetypesFor(APP));
    const cards = layout.nodes.filter((n) => n.kind !== 'tool');
    expect(cards.map((n) => n.name)).toEqual(expect.arrayContaining(NODES));
    expect(cards.every((n) => 'module' in n && n.module.id === 'generic' && n.view.shape === 'card')).toBe(true);
    const depth = Object.fromEntries(cards.map((n) => [n.name, n.depth]));
    expect(depth.classify).toBeLessThan(depth.lookup_account);
    expect(depth.lookup_account).toBeLessThan(depth.draft_reply);
    expect(layout.nodes.filter((n) => n.kind === 'tool').map((n) => n.name)).toEqual(['get_account', 'search_docs', 'page_oncall']);
    expect(layout.edges.filter((e) => e.route).map((e) => e.route)).toEqual(['billing', 'technical', 'urgent']);
  });

  it('lays out a graph with a cycle (a loop back to an earlier node) without hanging', () => {
    const sample = dataAdapterGraph(APP)!;
    const looped = { ...sample, edges: [...sample.edges, { source: 'draft_reply', target: 'classify', label: 'revise' }] };
    const layout = layoutGraph(toAdkAppGraph(looped).root_agent, archetypesFor(APP));
    expect(layout.nodes.filter((n) => n.kind !== 'tool').map((n) => n.name)).toEqual(expect.arrayContaining(NODES));
  });

  it('draws its graph on the Playground’s Graph tab', async () => {
    renderAt(<GraphTab app={APP} />, `/agents/${APP}${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    await waitFor(() => expect(document.body.textContent).toContain('lookup_account'), SLOW);
    for (const name of [...NODES, 'get_account', 'billing']) expect(document.body.textContent).toContain(name);
    expect(document.body.textContent).toContain('Labels the ticket billing, technical or urgent.');
  });

  it('gets the generic note in the Playground panel, naming its kinds', () => {
    const noop = vi.fn();
    render(
      <PlaygroundPanel
        app={APP}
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
    expect(document.getElementById('adk-playground-panel-generic-note')?.textContent).toBe(genericNoSupport(['langgraph-graph', 'langgraph-node']));
  });

  it('lists its ATIF runs in Traces', async () => {
    expect(fixturesFor(APP)).toEqual([{ file: RUN, format: 'atif' }]);
    renderAt(<TracesView />, `/agents/${APP}${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    await waitFor(() => expect(document.querySelectorAll('#adk-traces-table tbody tr[role="link"]').length).toBeGreaterThan(0), SLOW);
    const rows = [...document.querySelectorAll('#adk-traces-table tbody tr[role="link"]')].map((r) => r.id);
    expect(rows.every((id) => id.endsWith(`:${RUN}`))).toBe(true);
  });

  it('opens a run on the run page, whose kind is the generic note', async () => {
    const { container } = renderAt(
      <TraceRunPage app={APP} runId={RUN} onBack={() => {}} />,
      `/agents/${APP}${ROUTES.DEV_TOOLS_ADK_TRACES}?trace=${RUN}`,
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('I was billed for the Team plan'), SLOW);
    await waitFor(() => expect(container.textContent).toContain('get_account'), SLOW);
    // The run's kind sits in Run details inside Run overview.
    const rd = document.getElementById('adk-trace-run-view-detail-rd')!;
    fireEvent.click(rd);
    expect(rd.parentElement!.textContent).toContain(genericNoSupport(['langgraph-graph']));
  });
});
