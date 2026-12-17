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

// How the Graph tab draws a workflow's own nodes (ADK graph types `start`, `function`, `join`):
// their badges and boxes. Agent nodes inside a workflow belong to their own modules.
import type { ArchetypeGraphNode, GraphNodeView } from '../../contract.ts';
import {
  ADK_GRAPH_ARCHETYPE_FUNCTION,
  ADK_GRAPH_ARCHETYPE_JOIN,
  ADK_GRAPH_ARCHETYPE_START,
  ADK_GRAPH_FLOW_LABEL,
  ADK_GRAPH_FUNCTION_SUBTITLE,
  ADK_GRAPH_JOIN_SUBTITLE,
  ADK_GRAPH_START_TITLE,
} from '../copy.ts';

/** ADK's entry node in a graph of nodes and edges. */
export const START_NODE = '__START__';

/** The node's workflow role: its ADK graph type, `start` for ADK's entry node. */
export const workflowType = (node: Pick<ArchetypeGraphNode, 'name' | 'type'>): string | undefined =>
  node.name === START_NODE ? 'start' : node.type;

const BADGES: Readonly<Record<string, string>> = {
  start: ADK_GRAPH_ARCHETYPE_START,
  join: ADK_GRAPH_ARCHETYPE_JOIN,
  function: ADK_GRAPH_ARCHETYPE_FUNCTION,
};

export function workflowBadge(node: ArchetypeGraphNode): string | null {
  const type = workflowType(node);
  return type ? (BADGES[type] ?? null) : null;
}

export function workflowNodeView(node: ArchetypeGraphNode): GraphNodeView | null {
  switch (workflowType(node)) {
    case 'start':
      return { shape: 'marker', icon: 'play_arrow', title: node.name === START_NODE ? ADK_GRAPH_START_TITLE : node.name, subtitle: ADK_GRAPH_FLOW_LABEL };
    case 'function':
      return { shape: 'step', icon: 'data_object', subtitle: ADK_GRAPH_FUNCTION_SUBTITLE };
    case 'join': {
      const waitingOn = node.predecessors ?? [];
      return { shape: 'step', icon: 'alt_route', subtitle: waitingOn.length ? `${ADK_GRAPH_JOIN_SUBTITLE}: ${waitingOn.join(', ')}` : ADK_GRAPH_JOIN_SUBTITLE };
    }
    default:
      return null;
  }
}
