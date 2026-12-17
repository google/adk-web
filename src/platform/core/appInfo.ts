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
 * The Graph tab's agent tree from the runtime's own `GET /apps/{app}/app-info`, read through the hub's runtime
 * proxy. app-info lists LLM agents only, by name, each with its child names and its tools' function declarations, so
 * the tree has parent-to-child links and no flow edges.
 *
 * - Python writes `sub_agents`, Go writes `subAgents`.
 * - Go walks into a workflow root and leaves the root out of `agents`: the root becomes a `workflow-agent` node whose
 *   children are the agents no other agent lists.
 * - Python answers 400 for a non-LLM root, and some runtimes don't serve the route: `rootOnlyGraph` draws the root
 *   alone, and the tab says why.
 */
import type { AppInfo, AppInfoAgent } from '../../hub/index.ts';
import type { AdkAppGraph, AdkGraphAgent, AdkGraphTool } from './adkTypes.ts';

/** The node type of an LLM agent, as ADK's graph names it (the LlmAgent module claims it). */
const APP_INFO_AGENT_KIND = 'agent';
/** The node type of a root app-info leaves out (Go's workflow root). The Workflow module claims it. */
export const APP_INFO_WORKFLOW_KIND = 'workflow-agent';
/** The node type of a root Python app-info refuses (a workflow or a custom agent). No module claims it. */
export const APP_INFO_NON_LLM_KIND = 'non-llm-agent';
/** The node type of a root whose runtime doesn't serve app-info, so nothing is known about it. No module claims it. */
export const APP_INFO_UNKNOWN_KIND = 'unknown';

const childNames = (agent: AppInfoAgent): string[] => agent.sub_agents ?? agent.subAgents ?? [];

const toolsOf = (agent: AppInfoAgent): AdkGraphTool[] =>
  (agent.tools ?? []).flatMap((tool) => tool.functionDeclarations ?? []).map(({ name, description }) => ({ name, ...(description ? { description } : {}) }));

/** One agent and, depth first, its children. `seen` draws each agent once, so a cycle or a shared child ends there. */
function agentNode(name: string, agents: Record<string, AppInfoAgent>, seen: Set<string>): AdkGraphAgent {
  seen.add(name);
  const agent = agents[name];
  const tools = toolsOf(agent);
  const children = childNames(agent)
    .filter((child) => child in agents)
    .map((child) => (seen.has(child) ? null : agentNode(child, agents, seen)))
    .filter((child): child is AdkGraphAgent => child !== null);
  return {
    name,
    type: APP_INFO_AGENT_KIND,
    ...(agent.description ? { description: agent.description } : {}),
    ...(agent.instruction ? { instruction: agent.instruction } : {}),
    ...(tools.length ? { tools } : {}),
    ...(children.length ? { sub_agents: children } : {}),
  };
}

/** The app's agent tree, rooted at `rootAgentName`, tagged `source: 'app-info'`. */
export function appInfoToGraph(info: AppInfo): AdkAppGraph {
  const agents = info.agents ?? {};
  const seen = new Set<string>();
  if (info.rootAgentName in agents) {
    const root = agents[info.rootAgentName];
    if (root.graph) {
      return {
        name: info.name,
        root_agent: {
          name: root.name,
          ...(root.description ? { description: root.description } : {}),
          graph: root.graph,
        },
      };
    }
    return { name: info.name, source: 'app-info', root_agent: agentNode(info.rootAgentName, agents, seen) };
  }
  // Go's workflow root: the agents no other agent lists hang off a synthesized workflow node.
  const listed = new Set(Object.values(agents).flatMap(childNames));
  const tops = Object.keys(agents).filter((name) => !listed.has(name));
  const children = (tops.length ? tops : Object.keys(agents))
    .map((name) => (seen.has(name) ? null : agentNode(name, agents, seen)))
    .filter((child): child is AdkGraphAgent => child !== null);
  return {
    name: info.name,
    source: 'app-info',
    root_agent: {
      name: info.rootAgentName,
      type: APP_INFO_WORKFLOW_KIND,
      ...(info.description ? { description: info.description } : {}),
      ...(children.length ? { sub_agents: children } : {}),
    },
  };
}

/** The root alone, for a runtime that won't describe it. `note` says why (`AdkAppGraph.note`). */
export function rootOnlyGraph(app: string, note: NonNullable<AdkAppGraph['note']>): AdkAppGraph {
  const type = note === 'non-llm-root' ? APP_INFO_NON_LLM_KIND : APP_INFO_UNKNOWN_KIND;
  return { name: app, source: 'app-info', note, root_agent: { name: app, type } };
}
