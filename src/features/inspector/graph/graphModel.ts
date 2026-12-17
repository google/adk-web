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

// The Graph tab's model: the agent tree and ADK 2.x graphs of nodes and edges laid out with each tool as its own
// node, and the path one turn took through it, read from the same trace the Trace tab shows. What each node is
// (its kind, badge and box) comes from the archetype module it resolves to (`archetypes/registry.ts`); a node no
// module claims resolves to `generic` and draws as a plain card.
import type { AdkGraphAgent, AdkGraphTool, AdkSpan, AdkWorkflowGraphNode } from '../../../platform/core/adkTypes.ts';
import type { ArchetypeGraphNode, ArchetypeModule, GraphNodeView } from '../../../archetypes/contract.ts';
import type { ArchetypeResolution } from '../../../archetypes/registry.ts';
import { buildTraceRuns, spanKind, spanLabel, type TraceRun } from '../../traces/thread.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import { parseNodePathLeaf, stepExtra } from '../../../platform/traces/contract.ts';

export const AGENT_W = 240;
export const AGENT_H = 128;
const TOOL_H = 40;
/** Between an agent card and its tool column. */
export const TOOL_GAP_X = 48;
/** Between tools in a column. */
const TOOL_GAP_Y = 8;
/** Between sibling sub-agents' clusters. */
const GAP_X = 32;
/** Between an agent's cluster and its sub-agents' row. */
const GAP_Y = 56;
/**
 * A tool node fits its name in the 13px code face (~8px a character) beside its glyph, its outcome mark and
 * its step marker, so a called tool's name never truncates; between 176 and 320px.
 */
const toolWidth = (name: string) => Math.min(320, Math.max(176, Math.ceil(112 + name.length * 8.4)));

/** Agent transfers aren't tools a person wrote: the edges to sub-agents already show them. */
export const TRANSFER_TOOL = 'transfer_to_agent';
export const visibleTools = (agent: AdkGraphAgent) => (agent.tools ?? []).filter((t) => t.name !== TRANSFER_TOOL);

export const agentNodeId = (agent: string) => `agent:${agent}`;
/** Two agents can carry a tool of the same name (support_agent and refunds_agent both have lookup_order). */
export const toolNodeId = (agent: string, tool: string) => `tool:${agent}/${tool}`;

interface GraphEdge {
  id: string;
  fromId: string;
  toId: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  route?: string;
  directed?: boolean;
  isTool?: boolean;
}

interface GraphBox {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  parentId?: string;
}

/** A tool's one-line node beside its agent. */
export interface GraphToolNode extends GraphBox {
  kind: 'tool';
  tool: AdkGraphTool;
  owner: string;
  parentId: string;
}

/** An agent, or a node of a graph of nodes and edges, drawn the way the module it resolves to says. */
export interface GraphAgentNode extends GraphBox {
  /** Its facts kind, else the ADK graph's node type, else `agent`: an open set. */
  kind: string;
  /** What its module sees: name, kind, the ADK graph type and the nodes with an edge into it. */
  node: ArchetypeGraphNode;
  /** The module it resolves to (`generic` when none claims it). */
  module: ArchetypeModule;
  /** Its box and words; `shape` is always set. */
  view: GraphNodeView & { shape: NonNullable<GraphNodeView['shape']> };
  /** The agent's own fields (description, model, instruction, tools) as the graph gives them. */
  agent: AdkGraphAgent;
  archetypeBadge?: string;
}

export type GraphNode = GraphToolNode | GraphAgentNode;

export const isToolNode = (node: GraphNode): node is GraphToolNode => node.kind === 'tool' && 'tool' in node;

/** The node's kind, module, badge and box, from the resolution (`archetypes/registry.ts`). */
function claim(
  archetypes: ArchetypeResolution,
  name: string,
  type?: string,
  predecessors?: readonly string[],
): Pick<GraphAgentNode, 'kind' | 'node' | 'module' | 'view' | 'archetypeBadge'> {
  const kind = archetypes.nodes.find((n) => n.node.name === name)?.node.kind ?? type ?? 'agent';
  const node: ArchetypeGraphNode = { name, kind, ...(type ? { type } : {}), ...(predecessors ? { predecessors } : {}) };
  const module = archetypes.forNode(name);
  const view = { shape: 'card' as const, ...module.build?.nodeRenderer?.(node) };
  const badge = module.build?.badge?.(node);
  return { kind, node, module, view, ...(badge ? { archetypeBadge: badge } : {}) };
}

/** A node's size in a graph of nodes and edges, by its box. */
const BOX: Record<GraphAgentNode['view']['shape'], { w: number; h: number }> = {
  card: { w: AGENT_W, h: 120 },
  step: { w: AGENT_W, h: 88 },
  marker: { w: 140, h: 44 },
};

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  directed?: boolean;
}

interface Measured {
  agent: AdkGraphAgent;
  tools: AdkGraphTool[];
  toolW: number;
  /** The agent card and its tool column. */
  clusterW: number;
  clusterH: number;
  /** The cluster over its sub-agents' row. */
  width: number;
  height: number;
  subs: Measured[];
}

const measure = (agent: AdkGraphAgent): Measured => {
  const tools = visibleTools(agent);
  const toolW = tools.length ? Math.max(...tools.map((t) => toolWidth(t.name))) : 0;
  const clusterW = AGENT_W + (tools.length ? TOOL_GAP_X + toolW : 0);
  const clusterH = Math.max(AGENT_H, tools.length * TOOL_H + Math.max(0, tools.length - 1) * TOOL_GAP_Y);
  const subs = (agent.sub_agents ?? []).map(measure);
  const subsW = subs.reduce((sum, m) => sum + m.width, 0) + Math.max(0, subs.length - 1) * GAP_X;
  const subsH = subs.length ? GAP_Y + Math.max(...subs.map((m) => m.height)) : 0;
  return { agent, tools, toolW, clusterW, clusterH, width: Math.max(clusterW, subsW), height: clusterH + subsH, subs };
};

const normalizeEndpoint = (n: unknown): string => {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (typeof n === 'object' && 'name' in n) return String((n as { name: string }).name);
  return String(n);
};

/**
 * Lays out an ADK 2.x graph of nodes and edges:
 * - Directed nodes rank-ordered top-to-bottom from the start node
 * - Parallel branches (e.g. order_lookup and fraud_check) laid out side-by-side
 * - Each node sized by the box its module draws (`BOX`), centered in its rank
 * - Nodes with tools have tools aligned in a column to their right
 * - Directed bezier curves connect from_node to to_node
 */
function layoutWorkflowGraph(root: AdkGraphAgent, archetypes: ArchetypeResolution): GraphLayout {
  const rawNodes = root.graph?.nodes ?? [];
  const rawEdges = root.graph?.edges ?? [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  // Build adjacency and predecessors
  const succs = new Map<string, string[]>();
  const preds = new Map<string, string[]>();
  for (const edge of rawEdges) {
    const fromName = normalizeEndpoint(edge.from_node);
    const toName = normalizeEndpoint(edge.to_node);
    if (!fromName || !toName) continue;
    succs.set(fromName, [...(succs.get(fromName) ?? []), toName]);
    preds.set(toName, [...(preds.get(toName) ?? []), fromName]);
  }

  // Layer assignment (longest path ranking from START). No path in an acyclic graph is longer than its node count,
  // so that cap changes nothing there and stops a cycle (a loop back to an earlier node) from ranking forever.
  const startNode = rawNodes.find((n) => n.type === 'start' || n.name === '__START__') ?? { name: '__START__', type: 'start' };
  const ranks = new Map<string, number>();
  ranks.set(startNode.name, 0);

  const queue = [startNode.name];
  while (queue.length > 0) {
    const u = queue.shift()!;
    const r = ranks.get(u) ?? 0;
    for (const v of succs.get(u) ?? []) {
      const currentR = ranks.get(v) ?? 0;
      if (r + 1 > currentR && r + 1 <= rawNodes.length) {
        ranks.set(v, r + 1);
        queue.push(v);
      }
    }
  }

  let maxRank = Math.max(...Array.from(ranks.values()), 0);
  for (const n of rawNodes) {
    if (!ranks.has(n.name)) {
      maxRank += 1;
      ranks.set(n.name, maxRank);
    }
  }

  // Group nodes by layer
  const layersMap = new Map<number, AdkWorkflowGraphNode[]>();
  for (const n of rawNodes) {
    const rank = ranks.get(n.name) ?? 0;
    layersMap.set(rank, [...(layersMap.get(rank) ?? []), n]);
  }
  const layerKeys = Array.from(layersMap.keys()).sort((a, b) => a - b);

  // Each node's claim, then its dimensions & cluster width
  const claims = new Map(rawNodes.map((n) => [n.name, claim(archetypes, n.name, n.type, preds.get(n.name) ?? [])]));
  const nodeMetrics = new Map<string, { w: number; h: number; clusterW: number; tools: AdkGraphTool[]; toolW: number }>();
  for (const n of rawNodes) {
    const tools = (n.tools ?? []).filter((t) => t.name !== TRANSFER_TOOL);
    const toolW = tools.length ? Math.max(...tools.map((t) => toolWidth(t.name))) : 0;
    const { w, h } = BOX[claims.get(n.name)!.view.shape];
    const clusterW = w + (tools.length ? TOOL_GAP_X + toolW : 0);
    nodeMetrics.set(n.name, { w, h, clusterW, tools, toolW });
  }

  // Measure stage width
  let maxLayerWidth = 0;
  for (const lk of layerKeys) {
    const layer = layersMap.get(lk)!;
    const totalW = layer.reduce((sum, n) => sum + (nodeMetrics.get(n.name)?.clusterW ?? AGENT_W), 0) + Math.max(0, layer.length - 1) * GAP_X;
    if (totalW > maxLayerWidth) maxLayerWidth = totalW;
  }
  const stageWidth = Math.max(760, maxLayerWidth + 120);
  const centerX = stageWidth / 2;

  // Place nodes layer by layer
  let currentY = 32;
  const placedMap = new Map<string, GraphNode>();

  for (const lk of layerKeys) {
    const layer = layersMap.get(lk)!;
    const layerW = layer.reduce((sum, n) => sum + (nodeMetrics.get(n.name)?.clusterW ?? AGENT_W), 0) + Math.max(0, layer.length - 1) * GAP_X;
    let cursorX = centerX - layerW / 2;
    let layerMaxH = 0;

    for (const n of layer) {
      const metrics = nodeMetrics.get(n.name)!;
      if (metrics.h > layerMaxH) layerMaxH = metrics.h;
      const x = cursorX;
      const y = currentY;
      const id = n.name === '__START__' ? 'start:__START__' : agentNodeId(n.name);

      const graphNode: GraphAgentNode = {
        ...claims.get(n.name)!,
        id,
        name: n.name,
        agent: {
          name: n.name,
          description: n.description,
          model: n.model,
          instruction: n.instruction,
          tools: n.tools,
          sub_agents: n.sub_agents,
        },
        x,
        y,
        w: metrics.w,
        h: metrics.h,
        depth: lk,
      };

      nodes.push(graphNode);
      placedMap.set(n.name, graphNode);

      // Place tools in a column to the right
      if (metrics.tools.length > 0) {
        const colH = metrics.tools.length * TOOL_H + Math.max(0, metrics.tools.length - 1) * TOOL_GAP_Y;
        const toolTop = y + Math.max(0, (metrics.h - colH) / 2);
        metrics.tools.forEach((tool, ti) => {
          const tid = toolNodeId(n.name, tool.name);
          const tx = x + metrics.w + TOOL_GAP_X;
          const ty = toolTop + ti * (TOOL_H + TOOL_GAP_Y);
          const tNode: GraphToolNode = {
            kind: 'tool',
            id: tid,
            name: tool.name,
            tool,
            owner: n.name,
            x: tx,
            y: ty,
            w: metrics.toolW,
            h: TOOL_H,
            depth: lk,
            parentId: id,
          };
          nodes.push(tNode);

          edges.push({
            id: `${id}->${tid}`,
            fromId: id,
            toId: tid,
            from: { x: x + metrics.w, y: y + metrics.h / 2 },
            to: { x: tx, y: ty + TOOL_H / 2 },
            isTool: true,
          });
        });
      }

      cursorX += metrics.clusterW + GAP_X;
    }

    currentY += layerMaxH + GAP_Y;
  }

  // Create workflow edges
  for (const edge of rawEdges) {
    const fromName = normalizeEndpoint(edge.from_node);
    const toName = normalizeEndpoint(edge.to_node);
    const fromNode = placedMap.get(fromName);
    const toNode = placedMap.get(toName);
    if (!fromNode || !toNode) continue;

    edges.push({
      id: `${fromNode.id}->${toNode.id}`,
      fromId: fromNode.id,
      toId: toNode.id,
      from: { x: fromNode.x + fromNode.w / 2, y: fromNode.y + fromNode.h },
      to: { x: toNode.x + toNode.w / 2, y: toNode.y },
      route: edge.route !== undefined && edge.route !== null && edge.route !== '' ? String(edge.route) : undefined,
      directed: true,
    });
  }

  return { nodes, edges, width: stageWidth, height: currentY + 40, directed: true };
}

/**
 * Lays the tree out top-down, sized for the canvas' tall column: each agent card with its tools stacked in a
 * column to its right (one cluster), its sub-agents' clusters side by side in the row under it, every cluster
 * centered over its sub-agents.
 */
export function layoutGraph(root: AdkGraphAgent, archetypes: ArchetypeResolution): GraphLayout {
  if (root.graph?.nodes && root.graph.nodes.length > 0) {
    return layoutWorkflowGraph(root, archetypes);
  }

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const place = (m: Measured, x: number, y: number, depth: number, parentId?: string) => {
    const left = x + (m.width - m.clusterW) / 2;
    const id = agentNodeId(m.agent.name);
    nodes.push({
      ...claim(archetypes, m.agent.name, m.agent.type),
      id,
      name: m.agent.name,
      agent: m.agent,
      x: left,
      y,
      w: AGENT_W,
      h: AGENT_H,
      depth,
      ...(parentId ? { parentId } : {}),
    });

    if (parentId) {
      const p = nodes.find((n) => n.id === parentId);
      if (p) {
        edges.push({
          id: `${parentId}->${id}`,
          fromId: parentId,
          toId: id,
          from: { x: p.x + p.w / 2, y: p.y + p.h },
          to: { x: left + AGENT_W / 2, y },
        });
      }
    }

    // The column centers on the card while it's shorter, else starts level with the card's top.
    const columnH = m.tools.length * TOOL_H + Math.max(0, m.tools.length - 1) * TOOL_GAP_Y;
    const top = y + Math.max(0, (AGENT_H - columnH) / 2);
    m.tools.forEach((tool, i) => {
      const tid = toolNodeId(m.agent.name, tool.name);
      const tx = left + AGENT_W + TOOL_GAP_X;
      const ty = top + i * (TOOL_H + TOOL_GAP_Y);
      nodes.push({
        kind: 'tool',
        id: tid,
        name: tool.name,
        tool,
        owner: m.agent.name,
        x: tx,
        y: ty,
        w: m.toolW,
        h: TOOL_H,
        depth,
        parentId: id,
      });

      edges.push({
        id: `${id}->${tid}`,
        fromId: id,
        toId: tid,
        from: { x: left + AGENT_W, y: y + AGENT_H / 2 },
        to: { x: tx, y: ty + TOOL_H / 2 },
        isTool: true,
      });
    });

    const subsW = m.subs.reduce((sum, s) => sum + s.width, 0) + Math.max(0, m.subs.length - 1) * GAP_X;
    let cursor = x + (m.width - subsW) / 2;
    for (const sub of m.subs) {
      place(sub, cursor, y + m.clusterH + GAP_Y, depth + 1, id);
      cursor += sub.width + GAP_X;
    }
  };
  const measured = measure(root);
  place(measured, 0, 0, 0);
  return { nodes, edges, width: measured.width, height: measured.height, directed: false };
}

type ToolCallStatus = 'success' | 'error';

/** One stop on the turn's path: an agent taking over, or a tool it called. */
export type PathStep =
  | { kind: 'agent'; nodeId: string; name: string; spanId: string }
  | { kind: 'tool'; nodeId: string; name: string; owner: string; spanId: string; args: unknown; result: unknown; status: ToolCallStatus };

export interface GraphPath {
  invocationId?: string;
  steps: PathStep[];
}

const parseJson = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

/** A tool's call failed when its result carries an error (ADK's tool error shape) or adk web recorded one. */
const callStatus = (result: unknown, attributes: Record<string, unknown>): ToolCallStatus => {
  if (attributes['error.type']) return 'error';
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const r = result as Record<string, unknown>;
    if (r.error != null && r.error !== false) return 'error';
    if (r.status === 'error') return 'error';
  }
  return 'success';
};

/**
 * The path a run took, in call order: each agent as it takes over (`invoke_agent`) and each tool it calls
 * (`execute_tool`), numbered by position. Transfers are the edges between agents, not stops; adk web's
 * `execute_tool (merged)` span repeats parallel calls already listed.
 */
export function runPath(run: TraceRun): GraphPath {
  const steps: PathStep[] = [];
  // The agent each depth runs under, so a tool span without an agent name still finds its owner.
  const owners: string[] = [];
  for (const row of run.rows) {
    const { span } = row;
    owners.length = row.depth;
    const kind = spanKind(span.name);
    if (kind === 'agent') {
      const name = (span.attributes['gen_ai.agent.name'] as string | undefined) ?? spanLabel(span.name);
      owners[row.depth] = name;
      steps.push({ kind: 'agent', nodeId: agentNodeId(name), name, spanId: span.span_id });
      continue;
    }
    if (kind !== 'tool') continue;
    const name = (span.attributes['gen_ai.tool.name'] as string | undefined) ?? spanLabel(span.name);
    if (name === TRANSFER_TOOL || name.startsWith('(')) continue;
    const owner = (span.attributes['gen_ai.agent.name'] as string | undefined) ?? owners.filter(Boolean).pop() ?? '';
    const args = parseJson(span.attributes['gcp.vertex.agent.tool_call_args']);
    const result = parseJson(span.attributes['gcp.vertex.agent.tool_response']);
    steps.push({ kind: 'tool', nodeId: toolNodeId(owner, name), name, owner, spanId: span.span_id, args, result, status: callStatus(result, span.attributes) });
  }
  return { invocationId: run.invocationId, steps };
}

/** The path of the run `invocationId` names, else the latest run; null while the session has no trace. */
export function graphPath(spans: AdkSpan[], invocationId: string | null): GraphPath | null {
  const runs = buildTraceRuns(spans);
  if (runs.length === 0) return null;
  const picked = invocationId ? runs.find((r) => r.invocationId === invocationId) : undefined;
  return runPath(picked ?? runs[runs.length - 1]);
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

const stepInvocationId = (step: AtifStep): string | undefined => nonEmpty(step.extra?.invocation_id);

const explicitStepAgent = (step: AtifStep): string | undefined => {
  const extra = stepExtra(step);
  return nonEmpty(extra.node) ?? parseNodePathLeaf(extra.node_path)?.node ?? nonEmpty(extra.span?.agent) ?? (step.source === 'agent' ? nonEmpty(extra.author) : undefined);
};

/**
 * The path one run took, derived from an analyzed ATIF trajectory (local `agent_events`, `adkRunToAtif`,
 * deployed Cloud Trace / BigQuery, or ATIF 2.0). Picks `invocationId` when present, else the latest run
 * (or latest turn when steps carry no `invocation_id`). AgentTool child steps (`extra.agent_tool`) are
 * skipped because the parent agent's tool call already represents that tool node on the graph.
 *
 * In Cloud Trace ATIF 1.8, sibling `execute_tool` steps may omit `extra.invocation_id` while sitting
 * chronologically inside an invocation's `user` / `call_llm` steps; each such step inherits the active
 * invocation seen immediately before it.
 */
export function graphPathFromAtif(
  model: AtifModel | null | undefined,
  invocationId: string | readonly string[] | null,
): GraphPath | null {
  if (!model || model.steps.length === 0) return null;

  const effectiveInv: Array<string | undefined> = [];
  const invocations: string[] = [];
  let currentInv: string | undefined;
  for (const step of model.steps) {
    const explicit = stepInvocationId(step);
    if (explicit) {
      currentInv = explicit;
      if (!invocations.includes(explicit)) invocations.push(explicit);
    }
    effectiveInv.push(currentInv);
  }

  let runSteps: readonly AtifStep[];
  let pickedInvocation: string | undefined;
  if (invocations.length > 0) {
    const requested: string[] =
      typeof invocationId === 'string'
        ? invocationId
          ? [invocationId]
          : []
        : Array.isArray(invocationId)
          ? invocationId.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : [];
    const matched = requested.filter((id) => invocations.includes(id));
    if (matched.length > 0) {
      const allowed = new Set(matched);
      pickedInvocation = matched[0];
      runSteps = model.steps.filter((_, idx) => Boolean(effectiveInv[idx] && allowed.has(effectiveInv[idx]!)));
    } else {
      pickedInvocation = invocations[invocations.length - 1];
      runSteps = model.steps.filter((_, idx) => effectiveInv[idx] === pickedInvocation);
    }
  } else {
    const lastTurn = model.turns.length > 1 ? model.turns[model.turns.length - 1] : null;
    runSteps = lastTurn ? model.steps.slice(lastTurn.start, lastTurn.end + 1) : model.steps;
    pickedInvocation = isObj(model.raw.extra) ? nonEmpty(model.raw.extra.invocation_id) : undefined;
  }

  const hasExplicitAgents = model.steps.some((s) => s.source === 'agent' && Boolean(explicitStepAgent(s)));
  const fallbackAgent = hasExplicitAgents ? '' : model.summary.agentName;

  const steps: PathStep[] = [];
  let currentAgent: string | null = null;
  for (const step of runSteps) {
    if (step.source !== 'agent') continue;
    if (step.extra && step.extra.agent_tool != null) continue;
    const span = stepExtra(step).span ?? null;
    const agent = explicitStepAgent(step) ?? fallbackAgent;
    if (agent && agent !== currentAgent) {
      currentAgent = agent;
      const spanId = nonEmpty(span?.spanId) ?? `step-${step.id}`;
      steps.push({ kind: 'agent', nodeId: agentNodeId(agent), name: agent, spanId });
    }
    for (let k = 0; k < step.calls.length; k++) {
      const call = step.calls[k];
      if (!call.name || call.name === TRANSFER_TOOL || call.name.startsWith('(')) continue;
      const owner = agent || currentAgent || '';
      const result = call.result !== null ? parseJson(call.result) : undefined;
      const status: ToolCallStatus = call.error ? 'error' : callStatus(result, {});
      steps.push({
        kind: 'tool',
        nodeId: toolNodeId(owner, call.name),
        name: call.name,
        owner,
        spanId: call.id || `step-${step.id}-call-${k}`,
        args: call.args,
        result,
        status,
      });
    }
  }

  return steps.length > 0 ? { invocationId: pickedInvocation, steps } : null;
}

/** Each node's step numbers on the path (1-based); an agent handed back to shows two. */
export function stepsByNode(path: GraphPath | null): Map<string, number[]> {
  const map = new Map<string, number[]>();
  path?.steps.forEach((step, i) => map.set(step.nodeId, [...(map.get(step.nodeId) ?? []), i + 1]));
  return map;
}
