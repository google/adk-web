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

// The archetype registry resolves per node: each facts node goes to the module with the most
// specific claim, registry order breaks ties, and a node no module claims goes to `generic`.
// Pure, hybrid, unknown and empty agents, over the shared facts fixture and test-only modules.
import { describe, expect, it } from 'vitest';
import type { AdkAppGraph } from '../../platform/core/adkTypes.ts';
import { archetypesOf, type AgentFacts, type ArchetypeModule } from '../contract.ts';
import { factsFor, SAMPLE_AGENT_FACTS } from '../../platform/core/agentFacts.ts';
import {
  ARCHETYPES,
  archetypeById,
  bestClaim,
  inspectorNodeSectionsFor,
  inspectorViewsFor,
  moduleInspectorView,
  overviewSectionsFor,
  registerArchetype,
  resolveArchetypes,
  runViewsFor,
} from '../registry.ts';

const ids = (modules: readonly ArchetypeModule[]) => modules.map((m) => m.id);
const facts = (app: string): AgentFacts => {
  const f = factsFor(app);
  if (!f) throw new Error(`no facts for ${app}`);
  return f;
};
const fake = (id: string, claims: ArchetypeModule['claims']): ArchetypeModule => ({ id, label: id, claims });

const hasHarness = Boolean(archetypeById('harness'));
const withTestHarness = <T,>(fn: () => T): T => {
  if (hasHarness) return fn();
  const unregister = registerArchetype(fake('harness', (n) => (n.kind === 'harness' ? 2 : false)));
  try {
    return fn();
  } finally {
    unregister();
  }
};

describe('ARCHETYPES', () => {
  it('lists the registered modules, with generic last', () => {
    // Surfaces list several modules' contributions in this order (a hybrid's Traces columns).
    expect(ids(ARCHETYPES)).toEqual(
      hasHarness ? ['harness', 'workflow', 'llm-agent', 'generic'] : ['workflow', 'llm-agent', 'generic'],
    );
  });

  it('has unique ids', () => {
    expect(new Set(ids(ARCHETYPES)).size).toBe(ARCHETYPES.length);
  });
});

describe('resolveArchetypes', () => {
  it('resolves a pure agent to its one module', () =>
    withTestHarness(() => {
      for (const [app, id] of [
        ['llm_assistant', 'llm-agent'],
        ['order_workflow', 'workflow'],
        ['pr_reviewer', 'harness'],
      ] as const) {
        const r = resolveArchetypes(facts(app));
        expect(ids(r.modules), app).toEqual([id]);
        expect(r.root.id, app).toBe(id);
      }
    }));

  it('resolves a hybrid per node, root first, with no archetype-named fields', () =>
    withTestHarness(() => {
      const r = resolveArchetypes(facts('incident_responder'));
      expect(ids(r.modules)).toEqual(['workflow', 'harness', 'llm-agent']);
      expect(r.root.id).toBe('workflow');
      expect(r.nodes.map((n) => `${n.node.name}:${n.module.id}`)).toEqual([
        'incident_responder:workflow',
        'coding_assistant:harness',
        'triage_analyst:llm-agent',
      ]);
      expect(r.forNode('coding_assistant').id).toBe('harness');
      // A node the facts don't list (a FunctionNode, a tool) belongs to the root's module.
      expect(r.forNode('check_slo_metrics').id).toBe('workflow');
      expect(Object.keys(r).sort()).toEqual(['forNode', 'forSpan', 'modules', 'nodes', 'root']);
    }));

  it('resolves spans by their kind, then their agent, then the root', () =>
    withTestHarness(() => {
      const r = resolveArchetypes(facts('incident_responder'));
      expect(r.forSpan({ archetype: 'harness', agent: 'coding_assistant' }).id).toBe('harness');
      expect(r.forSpan({ archetype: 'llm-agent' }).id).toBe('llm-agent');
      expect(r.forSpan({ agent: 'triage_analyst' }).id).toBe('llm-agent');
      expect(r.forSpan({}).id).toBe('workflow');
      expect(r.forSpan({ archetype: 'live' }).id).toBe('generic');
    }));

  it('sends a kind no module claims to generic, never to another archetype', () => {
    const r = resolveArchetypes(facts('voice_concierge'));
    expect(archetypesOf(facts('voice_concierge'))).toEqual(['live']);
    expect(ids(r.modules)).toEqual(['generic']);
    expect(r.root.id).toBe('generic');
  });

  it('resolves an agent without facts or nodes to nothing, with generic as root', () => {
    for (const empty of [null, undefined, { nodes: [] }]) {
      const r = resolveArchetypes(empty);
      expect(r.modules).toEqual([]);
      expect(r.nodes).toEqual([]);
      expect(r.root.id).toBe('generic');
      expect(r.forNode('anything').id).toBe('generic');
    }
  });

  it('lets the most specific claim win, and registry order break ties', () => {
    const broad = fake('broad', (n) => (n.kind === 'harness' || n.kind === 'llm-agent' ? 1 : false));
    const narrow = fake('narrow', (n) => (n.kind === 'harness' ? 2 : 0));
    const twin = fake('twin', (n) => n.kind === 'llm-agent');
    const hybrid = facts('incident_responder');
    const r = resolveArchetypes(hybrid, null, [broad, narrow, twin]);
    expect(r.nodes.map((n) => `${n.node.kind}:${n.module.id}`)).toEqual([
      'workflow:generic',
      'harness:narrow',
      'llm-agent:broad',
    ]);
    expect(bestClaim({ name: 'x', kind: 'llm-agent' }, [twin, broad])?.id).toBe('twin');
    expect(bestClaim({ name: 'x', kind: 'nope' }, [broad, narrow])).toBeNull();
  });

  it('adds graph nodes the facts miss only when a module claims their declared type', () =>
    withTestHarness(() => {
      const graph: AdkAppGraph = {
        name: 'order_workflow',
        root_agent: {
          name: 'order_workflow',
          graph: {
            nodes: [
              { name: 'intake', type: 'function' },
              { name: 'repair_bot', type: 'harness' },
              { name: 'audit_bot', type: 'agent' },
              { name: 'custom_step', type: 'custom' },
            ],
            edges: [],
          },
        },
      };
      const r = resolveArchetypes(facts('order_workflow'), graph);
      expect(r.nodes.map((n) => `${n.node.name}:${n.module.id}`)).toEqual([
        'order_workflow:workflow',
        'intake:workflow',
        'repair_bot:harness',
        'audit_bot:llm-agent',
      ]);
      // A graph node no module claims by its type belongs to the root's module.
      expect(r.forNode('custom_step').id).toBe('workflow');
      expect(ids(r.modules)).toEqual(['workflow', 'harness', 'llm-agent']);
    }));

  it('resolves every sample agent without throwing', () => {
    for (const f of SAMPLE_AGENT_FACTS) expect(resolveArchetypes(f).modules.length, f.app).toBeGreaterThan(0);
  });
});

describe('the registered modules', () => {
  it('claim only their own kind', () => {
    for (const m of ARCHETYPES) {
      for (const kind of ['llm-agent', 'workflow', 'harness', 'live']) {
        expect(Boolean(m.claims({ name: 'n', kind })), `${m.id} on ${kind}`).toBe(m.id === kind);
      }
    }
  });

  it("claim the ADK graph's node types they are made of", () => {
    const owner = (kind: string) => bestClaim({ name: 'n', kind })?.id ?? null;
    expect(['start', 'function', 'join', 'agent', 'loop'].map(owner)).toEqual(['workflow', 'workflow', 'workflow', 'llm-agent', null]);
  });

  it('wire their trace lens under operate.traces, with the matching id', () => {
    for (const m of ARCHETYPES.filter((x) => x.id !== 'generic')) expect(m.operate?.traces?.id, m.id).toBe(m.id);
  });

  it('give the workflow badges and boxes by graph node type', () => {
    const workflow = ARCHETYPES.find((m) => m.id === 'workflow')!;
    const types = ['start', 'join', 'function', 'agent'];
    expect(types.map((type) => workflow.build?.badge?.({ name: 'n', kind: type, type }))).toEqual(['Start', 'JoinNode', 'FunctionNode', null]);
    expect(types.map((type) => workflow.build?.nodeRenderer?.({ name: 'n', kind: type, type })?.shape ?? null)).toEqual(['marker', 'step', 'step', null]);
    // ADK's entry node is the start marker whatever its type says.
    expect(workflow.build?.nodeRenderer?.({ name: '__START__', kind: 'agent' })).toMatchObject({ shape: 'marker', title: 'Start' });
  });

  it('list their sample runs under operate.traceFixtures, each file loadable', async () => {
    for (const m of ARCHETYPES.filter((x) => x.operate?.traceFixtures)) {
      const set = m.operate!.traceFixtures!;
      for (const f of Object.values(set.runs).flat()) expect(await set.load(f.file), `${m.id}: ${f.file}`).not.toBeNull();
      expect(await set.load('no_such_file.json')).toBeNull();
    }
  });

  it('resolves inspector.views, inspector.nodeSections, operate.runViews and overview.sections with matches filters', () => {
    const Nop = () => null;
    const unregister = registerArchetype({
      id: 'slot-test',
      label: 'Slot test',
      claims: (n) => (n.kind === 'harness' ? 3 : false),
      build: { badge: () => 'SlotBadge' },
      inspector: {
        views: [
          { id: 'v-all', label: 'All view', Component: Nop },
          { id: 'v-pr', label: 'PR view', matches: (app) => app === 'pr_reviewer', Component: Nop },
        ],
        nodeSections: [
          { id: 'ns-all', label: 'All node', Component: Nop },
          { id: 'ns-named', label: 'Named node', matches: (node) => node.name === 'coding_assistant', Component: Nop },
        ],
      },
      operate: {
        runViews: [
          { id: 'rv-all', label: 'All run view', Component: Nop },
          { id: 'rv-pr', label: 'PR run view', matches: (app) => app === 'pr_reviewer', Component: Nop },
        ],
      },
      overview: {
        sections: [
          { id: 'ov-all', label: 'All overview', Component: Nop },
          { id: 'ov-pr', label: 'PR overview', matches: (app) => app === 'pr_reviewer', Component: Nop },
        ],
      },
    });
    try {
      expect(moduleInspectorView('v-all')?.label).toBe('All view');
      expect(inspectorViewsFor('incident_responder').map((v) => v.id)).toContain('v-all');
      expect(inspectorViewsFor('incident_responder').map((v) => v.id)).not.toContain('v-pr');
      expect(inspectorViewsFor('pr_reviewer').map((v) => v.id)).toEqual(expect.arrayContaining(['v-all', 'v-pr']));

      expect(inspectorNodeSectionsFor('pr_reviewer', { name: 'pr_reviewer', kind: 'harness' }).map((s) => [s.id, s.badge])).toContainEqual([
        'ns-all',
        'SlotBadge',
      ]);
      expect(inspectorNodeSectionsFor('pr_reviewer', { name: 'pr_reviewer', kind: 'harness' }).map((s) => s.id)).not.toContain('ns-named');
      expect(inspectorNodeSectionsFor('incident_responder', { name: 'coding_assistant', kind: 'harness' }).map((s) => s.id)).toEqual(
        expect.arrayContaining(['ns-all', 'ns-named']),
      );

      expect(runViewsFor('incident_responder').map((v) => v.id)).toContain('rv-all');
      expect(runViewsFor('incident_responder').map((v) => v.id)).not.toContain('rv-pr');
      expect(runViewsFor('pr_reviewer').map((v) => v.id)).toEqual(expect.arrayContaining(['rv-all', 'rv-pr']));

      expect(overviewSectionsFor('incident_responder').map((s) => s.id)).toContain('ov-all');
      expect(overviewSectionsFor('incident_responder').map((s) => s.id)).not.toContain('ov-pr');
      const hybridOv = overviewSectionsFor('incident_responder').find((s) => s.id === 'ov-all');
      expect(hybridOv?.nodes.map((n) => n.name)).toEqual(['coding_assistant']);
    } finally {
      unregister();
    }
  });
});
