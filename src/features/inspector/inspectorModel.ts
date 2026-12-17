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

// Pure model helpers for Build > Inspector: version options, run options, default node selection,
// and deterministic fixed-cost-per-call token counts (fixture until the hub serves count_tokens).
import type { TraceListEntry, TraceOutlineDoc } from '../../hub/index.ts';
import {
  ADK_INSPECTOR_DEBUG_RUN_SUPPORTING,
  ADK_INSPECTOR_VERSION_LOCAL,
  adkInspectorVersionEnv,
  adkInspectorVersionRevision,
} from '../../copy/inspector.ts';
import { TARGET_GLYPH, TARGET_LABEL } from '../../platform/core/format.ts';
import type { AdkAppGraph, AdkGraphTool, AdkSession, Deployment } from '../../platform/core/adkTypes.ts';
import { FLEET_SEEDS } from '../../platform/core/agentSeeds.ts';
import type { AgentFacts, GraphViewRun } from '../../archetypes/contract.ts';
import { archetypesFor } from '../../archetypes/registry.ts';
import {
  isToolNode,
  visibleTools,
  type GraphAgentNode,
  type GraphLayout,
  type GraphNode,
} from './graph/graphModel.ts';
import { environments } from '../../platform/shared/EnvPicker.tsx';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { fixturesFor } from '../traces/fixtures/index.ts';
import { traceDisplayId } from '../traces/run/TraceRunPage.tsx';

export interface InspectorFixedCost {
  instruction: number;
  toolSchemas: number;
  capabilityDeclarations: number;
  total: number;
  capabilitiesCount: number;
  toolsCount: number;
}

export interface InspectorSelectOption {
  value: string;
  label: string;
  supporting?: string;
  icon?: string;
}

interface ParsedToolArg {
  name: string;
  description: string;
}

export interface ParsedToolDoc {
  summary: string;
  shortSummary: string;
  args: ParsedToolArg[];
  returns?: string;
}

interface InspectorEdgeTarget {
  node: GraphAgentNode;
  route?: string;
}

export interface InspectorNodeTopology {
  ownerNode: GraphAgentNode | null;
  parent: GraphAgentNode | null;
  subAgents: GraphAgentNode[];
  incoming: InspectorEdgeTarget[];
  outgoing: InspectorEdgeTarget[];
  isWorkflowStep: boolean;
}

/** Demo heuristic for a tool schema's token footprint (null outside fixture transport until hub exposes count_tokens). */
export function toolSchemaTokens(tool: AdkGraphTool, isFixture: boolean): number | null {
  if (!__ACC_DEMO__ || !isFixture) return null;
  return 96 + tool.name.length * 3 + Math.round((tool.description?.length ?? 24) * 1.2);
}

/**
 * Parses a Python/ADK docstring (`Summary. Args: a: desc. b: desc. Returns: desc.`)
 * into a concise summary, structured parameter list, and return description.
 */
export function parseToolDocstring(raw?: string): ParsedToolDoc {
  const text = (raw ?? '').trim();
  if (!text) {
    return { summary: '', shortSummary: '', args: [] };
  }

  let body = text;
  let returns: string | undefined;
  const returnsMatch = /\bReturns:\s*([\s\S]*)$/i.exec(body);
  if (returnsMatch) {
    returns = returnsMatch[1].trim();
    body = body.slice(0, returnsMatch.index).trim();
  }

  let summary = body;
  const args: ParsedToolArg[] = [];
  const argsMatch = /\bArgs:\s*([\s\S]*)$/i.exec(body);
  if (argsMatch) {
    summary = body.slice(0, argsMatch.index).trim();
    const argsText = argsMatch[1].trim();
    const paramRegex = /(?:^|\n\s*|\.\s+)([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*/g;
    const matches: { name: string; start: number; contentStart: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = paramRegex.exec(argsText)) !== null) {
      const lead = m[0];
      const nameOffset = lead.search(/[a-zA-Z_]/);
      matches.push({
        name: m[1],
        start: m.index + (nameOffset >= 0 ? nameOffset : 0),
        contentStart: m.index + lead.length,
      });
    }
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const nextStart = i + 1 < matches.length ? matches[i + 1].start : argsText.length;
      const desc = argsText.slice(cur.contentStart, nextStart).trim();
      args.push({ name: cur.name, description: desc });
    }
  }

  const firstSentence = summary.split(/(?<=[.!?])\s+/)[0]?.trim() || summary;
  return {
    summary,
    shortSummary: firstSentence,
    args,
    ...(returns ? { returns } : {}),
  };
}

/** Computes a node's incoming/outgoing wiring and parent/sub-agent relationships from the laid-out graph. */
export function inspectorNodeTopology(
  node: GraphNode,
  layout?: GraphLayout | null,
): InspectorNodeTopology {
  if (!layout) {
    return {
      ownerNode: null,
      parent: null,
      subAgents: [],
      incoming: [],
      outgoing: [],
      isWorkflowStep: false,
    };
  }
  const agentNodes = new Map<string, GraphAgentNode>();
  for (const n of layout.nodes) {
    if (!isToolNode(n)) agentNodes.set(n.id, n);
  }

  if (isToolNode(node)) {
    return {
      ownerNode: agentNodes.get(node.parentId) ?? null,
      parent: null,
      subAgents: [],
      incoming: [],
      outgoing: [],
      isWorkflowStep: false,
    };
  }

  if (layout.directed) {
    const incoming: InspectorEdgeTarget[] = [];
    const outgoing: InspectorEdgeTarget[] = [];
    for (const edge of layout.edges) {
      if (edge.isTool) continue;
      if (edge.toId === node.id) {
        const from = agentNodes.get(edge.fromId);
        if (from) incoming.push({ node: from, route: edge.route });
      } else if (edge.fromId === node.id) {
        const to = agentNodes.get(edge.toId);
        if (to) outgoing.push({ node: to, route: edge.route });
      }
    }
    const isWorkflowStep =
      (incoming.length > 0 || outgoing.length > 0) && node.view.shape === 'card';
    return {
      ownerNode: null,
      parent: null,
      subAgents: [],
      incoming,
      outgoing,
      isWorkflowStep,
    };
  }

  const parent = node.parentId ? (agentNodes.get(node.parentId) ?? null) : null;
  const subAgents = Array.from(agentNodes.values()).filter((n) => n.parentId === node.id);
  return {
    ownerNode: null,
    parent,
    subAgents,
    incoming: [],
    outgoing: [],
    isWorkflowStep: false,
  };
}

/**
 * Deterministic per-node fixed token cost per call (instruction + tool schemas + capability declarations).
 * Demo-only fixture heuristic until the hub exposes per-node `count_tokens`; returns null outside fixture transport.
 */
export function fixedCostForNode(node: GraphNode, facts: AgentFacts | null | undefined, isFixture: boolean): InspectorFixedCost | null {
  if (!__ACC_DEMO__ || !isFixture) return null;
  if (isToolNode(node)) {
    const toolSchemas = toolSchemaTokens(node.tool, isFixture) ?? 0;
    return {
      instruction: 0,
      toolSchemas,
      capabilityDeclarations: 0,
      total: toolSchemas,
      capabilitiesCount: 0,
      toolsCount: 1,
    };
  }

  const tools = visibleTools(node.agent);
  const toolsCount = tools.length;
  const nodeFacts = facts?.nodes?.find((n) => n.name === node.name);
  const nodeBlock = nodeFacts?.blocks?.[node.node.kind] as { capabilities?: readonly string[] } | undefined;
  const appBlock = facts?.blocks?.[node.node.kind] as { capabilities?: readonly string[] } | undefined;
  const capabilities = nodeBlock?.capabilities ?? appBlock?.capabilities;
  const fromFacts = Array.isArray(capabilities) ? capabilities.length : 0;
  const fromToolTypes =
    fromFacts === 0 && tools.some((t) => t.type?.includes(' · '))
      ? new Set(tools.map((t) => t.type?.split(' · ')[0]).filter(Boolean)).size
      : 0;
  const capabilitiesCount = fromFacts || fromToolTypes;

  const instructionText = node.agent.instruction ?? (node.view.shape === 'card' ? node.agent.description : '') ?? '';
  const instruction =
    node.view.shape === 'card'
      ? instructionText
        ? Math.max(120, 140 + Math.round(instructionText.length * 1.8))
        : 180
      : node.agent.instruction
        ? Math.max(48, 80 + Math.round(node.agent.instruction.length * 1.6))
        : 0;

  const toolSchemas = tools.reduce((sum, t) => sum + (toolSchemaTokens(t, isFixture) ?? 0), 0);
  const capabilityDeclarations = capabilitiesCount * 106;
  const total = instruction + toolSchemas + capabilityDeclarations;

  return {
    instruction,
    toolSchemas,
    capabilityDeclarations,
    total,
    capabilitiesCount,
    toolsCount,
  };
}

/** Enriches a graph node with a fallback model from `AgentFacts` when the runtime graph omits it. */
export function enrichInspectorNode(node: GraphNode, facts?: AgentFacts | null): GraphNode {
  if (isToolNode(node) || node.view.shape !== 'card') return node;
  const fallbackModel = node.agent.model ?? facts?.model;
  if (fallbackModel === node.agent.model) {
    return node;
  }
  return {
    ...node,
    agent: {
      ...node.agent,
      ...(fallbackModel ? { model: fallbackModel } : {}),
    },
  };
}

/** Default selected node when Inspector opens: the root node if placed, else the first card node, else the first node. */
export function defaultInspectorNode(nodes: readonly GraphNode[], rootName?: string): GraphNode | null {
  if (nodes.length === 0) return null;
  return (
    nodes.find((n) => !isToolNode(n) && n.name === rootName) ??
    nodes.find((n) => !isToolNode(n) && n.view.shape === 'card') ??
    nodes.find((n) => !isToolNode(n)) ??
    nodes[0] ??
    null
  );
}

/** Version picker options: Local code first when the agent has a local checkout, then deployed environments. */
export function inspectorVersionOptions(
  app: string,
  deployments: readonly Deployment[],
  options: { hasLocal?: boolean; defaultEnv?: string; isFixture: boolean },
): InspectorSelectOption[] {
  const hasLocal = options.hasLocal ?? true;
  const deployedOptions: InspectorSelectOption[] = [];
  const seedRev = __ACC_DEMO__ && options.isFixture ? FLEET_SEEDS[app]?.deployedRevision : undefined;
  if (seedRev) {
    deployedOptions.push({
      value: `rev:${seedRev}`,
      label: adkInspectorVersionRevision(seedRev),
      icon: 'cloud_done',
    });
  }
  const envs = environments(app, deployments);
  for (const { env, deployment } of envs) {
    deployedOptions.push({
      value: env,
      label: adkInspectorVersionEnv(envLabelOf(env), deployment.labels?.revision),
      supporting: `${TARGET_LABEL[deployment.target]}, ${deployment.region}`,
      icon: TARGET_GLYPH[deployment.target],
    });
  }
  if (!hasLocal) {
    if (deployedOptions.length > 0) return deployedOptions;
    if (options.defaultEnv) {
      return [{ value: options.defaultEnv, label: envLabelOf(options.defaultEnv), icon: 'cloud_done' }];
    }
  }
  return [{ value: 'local', label: ADK_INSPECTOR_VERSION_LOCAL, icon: 'code' }, ...deployedOptions];
}

/** Converts a hub `trace-outline/v1` response into a module graph view run (lighting tool calls of its latest turn). */
export function graphViewRunFromOutline(outline: TraceOutlineDoc, label?: string): GraphViewRun {
  const steps = outline.steps;
  const lastInv = [...steps].reverse().find((s) => Boolean(s.invocation_id))?.invocation_id;
  const turnSteps = lastInv ? steps.filter((s) => s.invocation_id === lastInv) : steps;
  const toolCalls = turnSteps.flatMap((s) => {
    const status = s.error ? ('error' as const) : undefined;
    return s.tool_names.filter(Boolean).map((name) => ({ name, ...(status ? { status } : {}) }));
  });
  return {
    id: lastInv ?? outline.session_id,
    label: label?.trim() || traceDisplayId(outline.session_id, outline.session_id),
    toolCalls,
  };
}

/** Runs available for "Debug a run" in the header picker and the right panel's latest-run link. */
export function inspectorRunOptions(
  app: string,
  graph: AdkAppGraph | null | undefined,
  sessions: readonly AdkSession[] | undefined,
  traces: readonly TraceListEntry[] | undefined,
  isFixture: boolean,
): InspectorSelectOption[] {
  const demoFixture = __ACC_DEMO__ && isFixture;
  // Map trace ids and session ids to their prompt titles so live runtime sessions inherit their trace title.
  const traceTitleById = new Map<string, string>();
  for (const t of traces ?? []) {
    const title = t.title?.trim();
    if (!title) continue;
    if (!traceTitleById.has(t.id)) traceTitleById.set(t.id, title);
    if (t.session_id && !traceTitleById.has(t.session_id)) traceTitleById.set(t.session_id, title);
  }
  const seenIds = new Set<string>();
  const sessionOptions: InspectorSelectOption[] = (sessions ?? []).map((s) => {
    seenIds.add(s.id);
    return {
      value: `local:${s.id}`,
      label: traceDisplayId(s.id, s.id),
      supporting: traceTitleById.get(s.id) || ADK_INSPECTOR_DEBUG_RUN_SUPPORTING,
      icon: 'account_tree',
    };
  });
  const traceOptions: InspectorSelectOption[] = (traces ?? [])
    .filter((t) => !seenIds.has(t.id) && (!t.session_id || !seenIds.has(t.session_id)))
    .map((t) => ({
      value: t.id,
      label: traceDisplayId(t.id, t.id),
      supporting: t.title?.trim() || ADK_INSPECTOR_DEBUG_RUN_SUPPORTING,
      icon: 'account_tree',
    }));
  if (!demoFixture) {
    return [...sessionOptions, ...traceOptions];
  }
  const direct = fixturesFor(app);
  const sampleApp = direct.length === 0 ? archetypesFor(app, graph).root.catalog?.sampleApp : undefined;
  const fixtures = direct.length > 0 ? direct : sampleApp ? fixturesFor(sampleApp) : [];
  if (fixtures.length > 0) {
    return [
      ...fixtures.map((f) => ({
        value: f.file,
        label: traceDisplayId(undefined, f.file),
        supporting: ADK_INSPECTOR_DEBUG_RUN_SUPPORTING,
        icon: 'account_tree',
      })),
      ...sessionOptions,
    ];
  }
  if (sessionOptions.length > 0) return sessionOptions;
  const fallback = `${app || 'agent'}:0:run.atif.json`;
  return [
    {
      value: fallback,
      label: traceDisplayId(undefined, fallback),
      supporting: ADK_INSPECTOR_DEBUG_RUN_SUPPORTING,
      icon: 'account_tree',
    },
  ];
}
