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

// User-facing copy for the Workflow module only: its Traces lens and its
// graph nodes (badges, node lines, details). Allowed outside src/copy.ts by the copy rule (root AGENTS.md); import it from
// here. Strings the LlmAgent and Workflow lenses share stay in src/copy/tracesWorkflowLlm.ts.

/** The module's name, as surfaces that list modules show it. */
export const WORKFLOW_ARCHETYPE_LABEL = 'Workflow';
/** Its row among the Extensions page's built-in archetypes. */
export const WORKFLOW_CATALOG_TITLE = 'ADK workflow graph';
/** What its lens draws, as the Extensions page's Traces table names it (step panel blocks, chart overlays). */
export const TRACES_WORKFLOW_STEP_NODE_IO = 'Node input and output';
export const TRACES_WORKFLOW_STEP_ROUTE = 'Route taken';
export const TRACES_WORKFLOW_STEP_GATE = 'Gate';
export const TRACES_WORKFLOW_OVERLAY_GATES = 'Approval gates';

// Graph node badges
export const ADK_GRAPH_ARCHETYPE_FUNCTION = 'FunctionNode';
export const ADK_GRAPH_ARCHETYPE_JOIN = 'JoinNode';
export const ADK_GRAPH_ARCHETYPE_START = 'Start';

// Graph nodes: the line under each node's name, and the start marker
export const ADK_GRAPH_FUNCTION_SUBTITLE = 'State transition function';
export const ADK_GRAPH_JOIN_SUBTITLE = 'Parallel join barrier';
/** The start marker's title for ADK's `__START__` node. */
export const ADK_GRAPH_START_TITLE = 'Start';
/** The tag on the start marker. */
export const ADK_GRAPH_FLOW_LABEL = 'Flow';

// Graph node details
export const ADK_GRAPH_START_SUBTITLE = 'Workflow entry point';
export const ADK_GRAPH_BARRIER_TITLE = 'Join barrier synchronization';
export const ADK_GRAPH_WAITING_PREDECESSORS = 'Waiting for parallel predecessors:';
export const ADK_WORKFLOW_JOIN_BARRIER = 'Barrier timing';
export const ADK_WORKFLOW_BARRIER_DETAIL = 'order_lookup: 180ms, waited 340ms at JoinNode for fraud_check: 520ms';
export const ADK_WORKFLOW_COLLISION_CHECK = '0 parallel state key collisions';
export const ADK_WORKFLOW_INPUT_STATE = 'Input state';
export const ADK_WORKFLOW_STATE_DELTA = 'State delta';
export const ADK_WORKFLOW_FILE_INPUT_STATE = 'input_state.json';
export const ADK_WORKFLOW_FILE_STATE_DELTA = 'state_delta.json';

// Traces lens
/** The workflow list column: the nodes a run took. */
export const TRACES_WORKFLOW_PATH = 'Path';
/** The workflow rail section: how long each node run took. */
export const TRACES_WORKFLOW_NODE_TIMINGS = 'Node timings';
/** The workflow rail section: the nodes whose run failed. */
export const TRACES_WORKFLOW_FAILED_NODE = 'Failed node';
/** A node's second and later runs: `{node} (run {n})`. */
export const TRACES_WORKFLOW_NODE_RUN = '{node} (run {n})';
/** Step panel block: the node a step runs in. */
export const TRACES_WORKFLOW_NODE = 'Node';
export const TRACES_WORKFLOW_NODE_INPUT = 'Input';
export const TRACES_WORKFLOW_NODE_OUTPUT = 'Output';
/** Step panel block: where the workflow went next and why. */
export const TRACES_WORKFLOW_ROUTE = 'Route decision';
export const TRACES_WORKFLOW_ROUTE_FROM = 'From';
export const TRACES_WORKFLOW_ROUTE_TO = 'To';
export const TRACES_WORKFLOW_ROUTE_REASON = 'Reason';
/** Step panel block: a human-in-the-loop node's gate, read-only. */
export const TRACES_WORKFLOW_GATE = 'Approval';
export const TRACES_WORKFLOW_GATE_STATUS = 'Status';
export const TRACES_WORKFLOW_GATE_REQUEST = 'Request';
export const TRACES_WORKFLOW_GATE_BY = 'Decided by';
export const TRACES_WORKFLOW_GATE_WAITED = 'Waited';
export const TRACES_WORKFLOW_GATE_WAITING = 'Waiting for approval';
export const TRACES_WORKFLOW_GATE_APPROVED = 'Approved';
export const TRACES_WORKFLOW_GATE_DENIED = 'Denied';
/*
 * A gate in one line, worded and rounded like the harness lens's (archetypes/harness/copy.ts):
 * `Waiting for approval, {request}, waited 4 min`, `Approved by u-1 via Slack after 4 min`.
 * Parts with no value are left out.
 */
export const TRACES_WORKFLOW_GATE_PART_BY = 'by {by}';
export const TRACES_WORKFLOW_GATE_PART_VIA = 'via {via}';
export const TRACES_WORKFLOW_GATE_PART_AFTER = 'after {wait}';
export const TRACES_WORKFLOW_GATE_PART_WAITED = 'waited {wait}';
/** Joins the parts of a waiting gate's line. */
export const TRACES_WORKFLOW_GATE_PART_SEPARATOR = ', ';
/** A wait, in whole minutes. */
export const TRACES_WORKFLOW_GATE_WAIT_MIN = '{n} min';
export const TRACES_WORKFLOW_GATE_WAIT_UNDER_MIN = 'under a minute';
/** Who decided and where: `{by} via {via}`. */
export const TRACES_WORKFLOW_GATE_BY_VIA = '{by} via {via}';
