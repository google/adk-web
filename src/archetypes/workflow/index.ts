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
 * The Workflow module: ADK Workflow graphs of nodes, routes and joins. It claims nodes
 * whose facts kind is `workflow`, the graph's own node types (`start`, `function`, `join`), which it
 * draws on the Graph tab, and a `workflow-agent` root that the runtime's app-info leaves out.
 */
import type { ArchetypeModule } from '../contract.ts';
import { WORKFLOW_ARCHETYPE_LABEL, WORKFLOW_CATALOG_TITLE } from './copy.ts';
import { workflowTraceFixtures } from './fixtures/index.ts';
import { workflowBadge, workflowNodeView } from './graph/nodes.ts';
import { WORKFLOW_INSPECTOR_NODE_SECTIONS, WORKFLOW_NODE_DETAILS } from './graph/WorkflowNodeDetails.tsx';
import { workflowLens } from './traces/index.ts';

/** The kinds it claims: its facts kind, the ADK graph node types a workflow is made of, and app-info's workflow root. */
const KINDS: ReadonlySet<string> = new Set(['workflow', 'start', 'function', 'join', 'workflow-agent']);

export const workflowArchetype: ArchetypeModule = {
  id: 'workflow',
  label: WORKFLOW_ARCHETYPE_LABEL,
  icon: 'account_tree',
  catalog: { title: WORKFLOW_CATALOG_TITLE, version: '1.0.0', sampleApp: 'order_workflow' },
  claims: (node) => KINDS.has(node.kind),
  build: {
    badge: workflowBadge,
    nodeRenderer: workflowNodeView,
    nodeDetails: WORKFLOW_NODE_DETAILS,
  },
  inspector: {
    nodeSections: WORKFLOW_INSPECTOR_NODE_SECTIONS,
  },
  operate: { traces: workflowLens, traceFixtures: workflowTraceFixtures },
};
