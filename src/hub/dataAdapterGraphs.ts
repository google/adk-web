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

/**
 * Canonical `agent-graph/v1` mapper and tier-2 sample fixture adapter (`ui/src/hub/fixtures/data-adapters/<app>/graph.json`).
 * Owned here under `hub/` so both `OfflineHubClient` and `runtimeScope` convert `agent-graph/v1` and `AppInfo`
 * payloads into `AdkAppGraph` without upward imports.
 */
import type { AdkAppGraph, AdkGraphAgent, AdkGraphTool, AdkWorkflowGraphEdge, GraphNoteCause } from './adkTypes.ts';
import type { AgentGraphDoc, AgentGraphEdge, AgentGraphNode, AppInfo, AppInfoAgent } from './types.ts';

export interface AgentGraph {
  app: string;
  root_name?: string;
  description?: string;
  framework?: string;
  layout?: 'dag' | 'tree';
  /** The node a run starts at. */
  entry: string;
  nodes: AgentGraphNode[];
  edges: AgentGraphEdge[];
  provenance?: AgentGraphDoc['provenance'];
}

/** ADK's graph shape ranks its nodes from this start node (`graphModel.ts`). */
const ADK_START = '__START__';

function buildTreeAgent(
  id: string,
  nodeMap: ReadonlyMap<string, AgentGraphNode>,
  childrenMap: ReadonlyMap<string, string[]>,
  seen: Set<string>,
): AdkGraphAgent {
  seen.add(id);
  const node = nodeMap.get(id);
  const children = (childrenMap.get(id) ?? [])
    .filter((childId) => nodeMap.has(childId) && !seen.has(childId))
    .map((childId) => buildTreeAgent(childId, nodeMap, childrenMap, seen));
  return {
    name: id,
    type: node?.kind ?? 'agent',
    ...(node?.description ? { description: node.description } : {}),
    ...(node?.model ? { model: node.model } : {}),
    ...(node?.instruction ? { instruction: node.instruction } : {}),
    ...(node?.tools?.length ? { tools: node.tools } : {}),
    ...(children.length ? { sub_agents: children } : {}),
  };
}

/**
 * Maps `agent-graph/v1` (both `dag` and `tree` layouts) or fixture `AgentGraph` into `AdkAppGraph`, preserving
 * provenance (`source`, `note_cause`, `completeness`).
 */
export function toAdkAppGraph(graph: AgentGraph | AgentGraphDoc): AdkAppGraph {
  const rootName = graph.root_name || graph.app;
  const provenance = graph.provenance;
  const source: AdkAppGraph['source'] =
    provenance?.source === 'runtime_api' || provenance?.source === 'manifest_only' ? 'app-info' : undefined;
  const note: GraphNoteCause | undefined = provenance?.note_cause ? (provenance.note_cause as GraphNoteCause) : undefined;
  const completeness = provenance?.completeness;

  if (graph.layout === 'tree') {
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const childrenMap = new Map<string, string[]>();
    for (const edge of graph.edges) {
      const list = childrenMap.get(edge.source) ?? [];
      list.push(edge.target);
      childrenMap.set(edge.source, list);
    }
    const entryId = nodeMap.has(graph.entry) ? graph.entry : nodeMap.has(rootName) ? rootName : (graph.nodes[0]?.id ?? rootName);
    const rootAgent = nodeMap.has(entryId)
      ? buildTreeAgent(entryId, nodeMap, childrenMap, new Set<string>())
      : { name: entryId, type: 'unknown' };
    return {
      name: graph.app,
      root_agent: rootAgent,
      ...(source ? { source } : {}),
      ...(note ? { note } : {}),
      ...(completeness && completeness !== 'full' ? { completeness } : {}),
    };
  }

  const hasStart = graph.entry === ADK_START || graph.nodes.some((n) => n.id === ADK_START);
  const edges: AdkWorkflowGraphEdge[] = [
    ...(hasStart ? [] : [{ from_node: ADK_START, to_node: graph.entry }]),
    ...graph.edges.map((e) => ({
      from_node: e.source,
      to_node: e.target,
      ...(e.label !== undefined && e.label !== null && e.label !== '' ? { route: e.label } : {}),
    })),
  ];
  return {
    name: graph.app,
    root_agent: {
      name: rootName,
      ...(graph.description ? { description: graph.description } : {}),
      graph: {
        nodes: graph.nodes.map(
          ({ id, kind, description, model, instruction, tools, parameter_binding, rerun_on_resume, wait_for_output }) => ({
            name: id,
            type: kind,
            ...(description ? { description } : {}),
            ...(model ? { model } : {}),
            ...(instruction ? { instruction } : {}),
            ...(tools?.length ? { tools } : {}),
            ...(parameter_binding ? { parameter_binding } : {}),
            ...(rerun_on_resume !== undefined ? { rerun_on_resume } : {}),
            ...(wait_for_output !== undefined ? { wait_for_output } : {}),
          }),
        ),
        edges,
      },
    },
    ...(source ? { source } : {}),
    ...(note ? { note } : {}),
    ...(completeness && completeness !== 'full' ? { completeness } : {}),
  };
}

const appInfoChildNames = (agent: AppInfoAgent): string[] => agent.sub_agents ?? agent.subAgents ?? [];

const appInfoToolsOf = (agent: AppInfoAgent): AdkGraphTool[] =>
  (agent.tools ?? []).flatMap((tool) => tool.functionDeclarations ?? []).map(({ name, description }) => ({
    name,
    ...(description ? { description } : {}),
  }));

const endpointName = (n: unknown): string => {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (typeof n === 'object' && 'name' in n) return String((n as { name: string }).name);
  return String(n);
};

function collectAppInfoTree(
  name: string,
  agents: Record<string, AppInfoAgent>,
  nodes: AgentGraphNode[],
  edges: AgentGraphEdge[],
  seen: Set<string>,
): void {
  if (seen.has(name) || !(name in agents)) return;
  seen.add(name);
  const agent = agents[name];
  const tools = appInfoToolsOf(agent);
  nodes.push({
    id: name,
    kind: 'agent',
    ...(agent.description ? { description: agent.description } : {}),
    ...(agent.instruction ? { instruction: agent.instruction } : {}),
    ...(tools.length ? { tools } : {}),
  });
  for (const child of appInfoChildNames(agent)) {
    if (!(child in agents)) continue;
    edges.push({ source: name, target: child, kind: 'hierarchy' });
    collectAppInfoTree(child, agents, nodes, edges, seen);
  }
}

/** Converts an ADK `AppInfo` payload into canonical `agent-graph/v1` (for offline/fixture clients). */
export function appInfoToAgentGraphDoc(info: AppInfo): AgentGraphDoc {
  const agents = info.agents ?? {};
  const rootName = info.rootAgentName || info.name;

  if (rootName in agents) {
    const root = agents[rootName];
    if (root.graph) {
      const nodes: AgentGraphNode[] = (root.graph.nodes ?? []).map((n) => ({
        id: n.name,
        kind: n.type ?? (n.name === ADK_START ? 'start' : 'agent'),
        ...(n.description ? { description: n.description } : {}),
        ...(n.model ? { model: n.model } : {}),
        ...(n.instruction ? { instruction: n.instruction } : {}),
        ...(n.tools?.length ? { tools: n.tools } : {}),
        ...(n.parameter_binding ? { parameter_binding: n.parameter_binding } : {}),
        ...(n.rerun_on_resume !== undefined ? { rerun_on_resume: n.rerun_on_resume } : {}),
        ...(n.wait_for_output !== undefined ? { wait_for_output: n.wait_for_output } : {}),
      }));
      const hasStartNode = nodes.some((n) => n.id === ADK_START);
      const rawEdges: AgentGraphEdge[] = (root.graph.edges ?? [])
        .map((e): AgentGraphEdge | null => {
          const source = endpointName(e.from_node);
          const target = endpointName(e.to_node);
          if (!source || !target) return null;
          return e.route !== undefined && e.route !== null && e.route !== ''
            ? { source, target, kind: 'conditional', label: e.route }
            : { source, target, kind: 'direct' };
        })
        .filter((e): e is AgentGraphEdge => e !== null);
      const firstStartEdge = !hasStartNode ? rawEdges.find((e) => e.source === ADK_START) : undefined;
      const edges = firstStartEdge ? rawEdges.filter((e) => e !== firstStartEdge) : rawEdges;
      const entry = hasStartNode ? ADK_START : (firstStartEdge?.target ?? nodes[0]?.id ?? rootName);
      const desc = root.description ?? info.description;
      return {
        schema_version: 'agent-graph/v1',
        app: info.name,
        root_name: root.name || rootName,
        ...(desc ? { description: desc } : {}),
        framework: 'adk',
        layout: 'dag',
        entry,
        nodes,
        edges,
        provenance: { source: 'introspection', completeness: 'full' },
      };
    }

    const nodes: AgentGraphNode[] = [];
    const edges: AgentGraphEdge[] = [];
    collectAppInfoTree(rootName, agents, nodes, edges, new Set<string>());
    return {
      schema_version: 'agent-graph/v1',
      app: info.name,
      root_name: rootName,
      ...(info.description ? { description: info.description } : {}),
      framework: 'adk',
      layout: 'tree',
      entry: rootName,
      nodes,
      edges,
      provenance: { source: 'runtime_api', completeness: 'full' },
    };
  }

  const agentKeys = Object.keys(agents);
  if (agentKeys.length === 0) {
    return {
      schema_version: 'agent-graph/v1',
      app: info.name,
      root_name: rootName,
      ...(info.description ? { description: info.description } : {}),
      framework: 'adk',
      layout: 'tree',
      entry: rootName,
      nodes: [
        {
          id: rootName,
          kind: 'workflow-agent',
          ...(info.description ? { description: info.description } : {}),
        },
      ],
      edges: [],
      provenance: {
        source: 'runtime_api',
        completeness: 'root_only',
        note_cause: 'non-llm-root',
      },
    };
  }

  const listed = new Set(Object.values(agents).flatMap(appInfoChildNames));
  const tops = agentKeys.filter((name) => !listed.has(name));
  const nodes: AgentGraphNode[] = [
    {
      id: rootName,
      kind: 'workflow-agent',
      ...(info.description ? { description: info.description } : {}),
    },
  ];
  const edges: AgentGraphEdge[] = [];
  const seen = new Set<string>();
  for (const top of tops.length ? tops : agentKeys) {
    edges.push({ source: rootName, target: top, kind: 'hierarchy' });
    collectAppInfoTree(top, agents, nodes, edges, seen);
  }
  return {
    schema_version: 'agent-graph/v1',
    app: info.name,
    root_name: rootName,
    ...(info.description ? { description: info.description } : {}),
    framework: 'adk',
    layout: 'tree',
    entry: rootName,
    nodes,
    edges,
    provenance: {
      source: 'runtime_api',
      completeness: 'partial',
      note_cause: 'partial-workflow-tree',
    },
  };
}

const GRAPHS: Record<string, AgentGraph> = !__ACC_DEMO__
  ? {}
  : import.meta.glob<AgentGraph>('./fixtures/data-adapters/*/graph.json', {
      eager: true,
      import: 'default',
    });

const GRAPH_BY_APP = new Map(Object.values(GRAPHS).map((g) => [g.app, g]));

/** The tier-2 sample agent's graph; null for any other agent. */
export function dataAdapterGraph(app: string | undefined): AgentGraph | null {
  return (app && GRAPH_BY_APP.get(app)) || null;
}

/** The tier-2 sample agent's graph wrapped in `AppInfo` for `OfflineHubClient`'s fixture runtime. */
export function dataAdapterAppInfo(app: string): AppInfo | null {
  const sample = dataAdapterGraph(app);
  if (!sample) return null;
  const mapped = toAdkAppGraph(sample);
  return {
    name: mapped.name,
    rootAgentName: mapped.root_agent.name,
    ...(mapped.root_agent.description ? { description: mapped.root_agent.description } : {}),
    agents: {
      [mapped.root_agent.name]: {
        name: mapped.root_agent.name,
        ...(mapped.root_agent.description ? { description: mapped.root_agent.description } : {}),
        graph: mapped.root_agent.graph,
      },
    },
  };
}
