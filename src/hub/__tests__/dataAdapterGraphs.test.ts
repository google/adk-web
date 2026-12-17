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

import { describe, expect, it } from 'vitest';
import { appInfoToAgentGraphDoc, toAdkAppGraph } from '../dataAdapterGraphs.ts';
import type { AgentGraphDoc } from '../types.ts';

describe('toAdkAppGraph & appInfoToAgentGraphDoc', () => {
  it('maps dag agent-graph/v1 docs preserving start, conditional labels (including false/0), and omits completeness when full', () => {
    const doc: AgentGraphDoc = {
      schema_version: 'agent-graph/v1',
      app: 'wf_demo',
      root_name: 'wf_demo',
      description: 'Workflow demo.',
      framework: 'adk',
      layout: 'dag',
      entry: '__START__',
      nodes: [
        { id: '__START__', kind: 'start' },
        { id: 'classify', kind: 'function', description: 'Classify.', parameter_binding: 'auto' },
        {
          id: 'review',
          kind: 'agent',
          model: 'gemini-2.5-flash',
          tools: [{ name: 'check_risk', description: 'Check risk.' }],
        },
        { id: 'join', kind: 'join', wait_for_output: true },
      ],
      edges: [
        { source: '__START__', target: 'classify', kind: 'direct' },
        { source: 'classify', target: 'review', kind: 'conditional', label: false },
        { source: 'classify', target: 'join', kind: 'conditional', label: 0 },
      ],
      provenance: { source: 'introspection', completeness: 'full' },
    };

    const mapped = toAdkAppGraph(doc);
    expect(mapped.source).toBeUndefined();
    expect(mapped.note).toBeUndefined();
    expect(mapped.completeness).toBeUndefined();
    expect(mapped.root_agent.graph?.nodes).toHaveLength(4);
    expect(mapped.root_agent.graph?.edges).toEqual([
      { from_node: '__START__', to_node: 'classify' },
      { from_node: 'classify', to_node: 'review', route: false },
      { from_node: 'classify', to_node: 'join', route: 0 },
    ]);
  });

  it('maps tree agent-graph/v1 partial workflows preserving partial-workflow-tree note and runtime_api source', () => {
    const doc: AgentGraphDoc = {
      schema_version: 'agent-graph/v1',
      app: 'wf_app',
      root_name: 'wf_root',
      framework: 'adk',
      layout: 'tree',
      entry: 'wf_root',
      nodes: [
        { id: 'wf_root', kind: 'workflow-agent' },
        { id: 'helper', kind: 'agent', model: 'gemini-2.5-flash', tools: [{ name: 'lookup' }] },
      ],
      edges: [{ source: 'wf_root', target: 'helper', kind: 'hierarchy' }],
      provenance: {
        source: 'runtime_api',
        completeness: 'partial',
        note_cause: 'partial-workflow-tree',
        note: 'Partial.',
      },
    };

    const mapped = toAdkAppGraph(doc);
    expect(mapped.source).toBe('app-info');
    expect(mapped.completeness).toBe('partial');
    expect(mapped.note).toBe('partial-workflow-tree');
    expect(mapped.root_agent.name).toBe('wf_root');
    expect(mapped.root_agent.sub_agents?.map((s) => s.name)).toEqual(['helper']);
  });

  it('converts ADK app-info (including partial workflow) into agent-graph/v1', () => {
    const partial = appInfoToAgentGraphDoc({
      name: 'wf_app',
      rootAgentName: 'wf_root',
      agents: {
        reviewer: { name: 'reviewer', description: 'Reviews.', tools: [] },
      },
    });
    expect(partial.layout).toBe('tree');
    expect(partial.provenance.completeness).toBe('partial');
    expect(partial.provenance.note_cause).toBe('partial-workflow-tree');
    expect(partial.nodes.map((n) => n.id)).toEqual(['wf_root', 'reviewer']);
  });
});
