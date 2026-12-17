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

// Facts from a contract: `useAgentFacts` answers the shared fixture (`factsFor`) on the fixture transport, which the
// synchronous resolvers read, and null on http. voice_concierge
// (kind `live`, no module) renders without crashing through `generic` on every surface (Traces, the
// graph, the Playground). An agent with no facts entry at all (any agent a user makes in adk web)
// resolves as ADK reports it: an `agent`, an LlmAgent.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
import type { AdkAppGraph } from '../../platform/core/adkTypes.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { createTestQueryWrapper } from '../../platform/query/index.ts';
import { useAgentFacts } from '../../platform/core/state.ts';
import { PlaygroundPanel } from '../../features/playground/PlaygroundPanel.tsx';
import { isToolNode, layoutGraph } from '../../features/inspector/graph/graphModel.ts';
import { resolveTraceContributions } from '../../features/traces/registry.ts';
import { factsFor } from '../../platform/core/agentFacts.ts';
import { archetypeById, archetypesFor, factsOrReported, registerArchetype, resolveArchetypes } from '../registry.ts';
import { genericNoSupport } from '../generic/copy.ts';

afterEach(() => {
  cleanup();
});

describe('useAgentFacts', () => {
  it('answers the shared fixture on the fixture transport (#107)', async () => {
    const { result } = renderHook(() => useAgentFacts('incident_responder'), {
      wrapper: createTestQueryWrapper(createFakeHubClient()),
    });
    expect(result.current.data).toEqual(factsFor('incident_responder'));
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(result.current.data).toEqual(factsFor('incident_responder'));
  });

  it('answers null on http, so a real agent never takes a sample’s facts', async () => {
    const { result } = renderHook(() => useAgentFacts('incident_responder'), {
      wrapper: createTestQueryWrapper(createFakeHubClient({ transport: 'http' })),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });
});

describe('archetype resolution reads the shared fixture', () => {
  it('marks harness nodes from the facts, not from tool or agent names', () => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({ id: 'harness', label: 'Harness', claims: (n) => (n.kind === 'harness' ? 2 : false) });
    try {
      const graph: AdkAppGraph = {
        name: 'order_workflow',
        root_agent: {
          name: 'order_workflow',
          graph: { nodes: [{ name: 'coding_assistant', type: 'agent', tools: [{ name: 'bash' }, { name: 'edit_file' }] }], edges: [] },
        },
      };
      expect(archetypesFor('order_workflow', graph).modules.map((m) => m.id)).not.toContain('harness');
      expect(archetypesFor('incident_hybrid').modules.map((m) => m.id)).toContain('harness');
    } finally {
      unregister?.();
    }
  });
});

describe('voice_concierge, a kind no module claims', () => {
  it("resolves through generic in Traces: generic's lens, never the LlmAgent one, naming the kind it lacks", () => {
    expect(archetypesFor('voice_concierge').root.id).toBe('generic');
    const lenses = resolveTraceContributions('voice_concierge').lenses;
    expect(lenses.map((l) => l.id)).toEqual(['generic']);
    expect(lenses[0].runLabel?.({ archetype: 'live' }, {} as never)).toBe(genericNoSupport(['live']));
  });

  it("renders the Playground panel through generic: no other module's rows, and generic's note", () => {
    expect(archetypesFor('voice_concierge').modules.map((m) => m.id)).toEqual(['generic']);
    renderPanel('voice_concierge');
    expect(document.body.textContent?.length).toBeGreaterThan(0);
    expect(document.getElementById('adk-playground-panel-workspace')).toBeNull();
    expect(document.getElementById('adk-playground-panel-harness')).toBeNull();
    expect(document.getElementById('adk-playground-panel-generic-note')?.textContent).toBe('No dedicated support for live yet');
  });

  it('keeps generic when the ADK graph gives the root a kind no module claims', () => {
    const graph: AdkAppGraph = { name: 'radio', root_agent: { name: 'radio', type: 'live' } };
    expect(resolveArchetypes(factsOrReported('radio', null, graph), graph).root.id).toBe('generic');
  });
});

describe('an adk web agent with no facts entry', () => {
  const APP = 'my_new_agent';
  const graph: AdkAppGraph = { name: APP, root_agent: { name: APP, tools: [{ name: 'lookup' }] } as AdkAppGraph['root_agent'] };

  it('resolves as ADK reports it: the root is an agent, which the LlmAgent module claims', () => {
    expect(factsFor(APP)).toBeNull();
    expect(factsOrReported(APP, null)).toEqual({ nodes: [{ name: APP, kind: 'agent' }] });
    const r = archetypesFor(APP);
    expect([r.root.id, r.modules.map((m) => m.id)]).toEqual(['llm-agent', ['llm-agent']]);
  });

  it('gets the LlmAgent Traces lens', () => {
    expect(resolveTraceContributions(APP).lenses.map((l) => [l.moduleId, l.id])).toEqual([['llm-agent', 'llm-agent']]);
  });

  it('wears the LlmAgent badge on the Graph tab', () => {
    const root = layoutGraph(graph.root_agent, archetypesFor(APP, graph)).nodes.find((n) => !isToolNode(n) && n.name === APP)!;
    const badge = archetypeById('llm-agent')!.build!.badge!({ name: APP, kind: 'agent' });
    expect(badge).toBeTruthy();
    expect(isToolNode(root) ? null : [root.kind, root.module.id, root.archetypeBadge]).toEqual(['agent', 'llm-agent', badge]);
  });

  it('takes the root type from the app graph when ADK gives one', () => {
    const typed: AdkAppGraph = { name: APP, root_agent: { name: APP, type: 'agent' } };
    expect(factsOrReported(APP, null, typed)).toEqual({ nodes: [{ name: APP, kind: 'agent' }] });
    // No app and no graph: nothing to resolve.
    expect(factsOrReported(undefined, null)).toEqual({ nodes: [] });
  });
});

function renderPanel(app: string) {
  const noop = vi.fn();
  render(
    React.createElement(PlaygroundPanel, {
      app,
      onClose: noop,
      onOpenTab: noop,
      userId: 'user',
      onUserChange: noop,
      streaming: false,
      onStreamingChange: noop,
      artifacts: [],
      onOpenArtifact: noop,
      entries: {},
      session: null,
      state: {},
    }),
  );
}
