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

// User-facing copy for the Build > Inspector page and nav row.

/** Nav row under Build (`Show Inspect` toggle). */
export const ADK_NAV_INSPECTOR = 'Inspect';
export const ADK_RAIL_DESC_INSPECTOR = 'An agent’s graph, traces and tools';

/** Inspector page shell header and landmarks (`C2`: renamed from "Inspector" to "Inspect", no subtitle). */
export const ADK_INSPECTOR_TITLE = 'Inspect';
export const ADK_INSPECTOR_CANVAS_ARIA = 'Agent graph canvas';
export const ADK_INSPECTOR_PANEL_TITLE = 'Details';
export const ADK_INSPECTOR_PANEL_TABS_ARIA = 'Inspector views';

/** Header controls: version picker and debug-a-run picker. */
export const ADK_INSPECTOR_VERSION_LABEL = 'Version';
export const ADK_INSPECTOR_VERSION_LOCAL = 'Local code';
export const adkInspectorVersionRevision = (revision: string) => `Deployed (${revision})`;
export const adkInspectorVersionEnv = (env: string, revision?: string) => (revision ? `${env} (${revision})` : env);
export const ADK_INSPECTOR_DEBUG_RUN = 'Debug a run';
export const ADK_INSPECTOR_DEBUG_RUN_SUPPORTING = 'Open on the run page (Graph view)';
export const ADK_INSPECTOR_DEBUG_RUN_EMPTY = 'No runs yet';
export const ADK_INSPECTOR_DEBUG_RUN_EMPTY_SUPPORTING = 'Run a turn in Playground first';
export const ADK_INSPECTOR_BACK_TO_AGENT = 'Back to agent';

/** Fixed cost per call, a Details panel section whose total sits on its title's line. */
export const adkInspectorArgCount = (count: number) => (count === 1 ? '1 arg' : `${count} args`);
export const ADK_INSPECTOR_FIXED_COST_TITLE = 'Fixed cost per call';
export const ADK_INSPECTOR_COST_INSTRUCTION = 'System prompt';
export const ADK_INSPECTOR_COST_TOOLS = 'Tool schemas';
export const ADK_INSPECTOR_COST_CAPABILITIES = 'Capability declarations';
export const ADK_INSPECTOR_FIXED_COST_FIXTURE_NOTE = 'Sample token counts (count_tokens fixture)';
export const adkInspectorTokens = (tokens: number) => `${tokens.toLocaleString('en-US')} tok`;
export const ADK_INSPECTOR_SUBAGENT_FOOTPRINT = 'Sub-agent footprint';
export const ADK_INSPECTOR_TOOL_FOOTPRINT_TITLE = 'Schema footprint';
export const adkInspectorToolPromptShare = (owner: string) => `Included in ${owner} prompt`;

/** Sidebar sections: routing, tools, and instruction disclosure. */
export const ADK_INSPECTOR_SECTION_ROUTING = 'Routing & handoffs';
export const ADK_INSPECTOR_ROUTING_PARENT = 'Parent';
export const ADK_INSPECTOR_ROUTING_SUBAGENTS = 'Sub-agents';
export const ADK_INSPECTOR_ROUTING_INCOMING = 'Incoming';
export const ADK_INSPECTOR_ROUTING_OUTGOING = 'Outgoing';
export const ADK_INSPECTOR_TOOL_ARGS_TITLE = 'Arguments';
export const ADK_INSPECTOR_TOOL_RETURNS_TITLE = 'Returns';
export const ADK_INSPECTOR_INSTRUCTION_EXPAND = 'Show full instruction';
export const ADK_INSPECTOR_INSTRUCTION_COLLAPSE = 'Show less';
export const ADK_INSPECTOR_WORKFLOW_STEP_BADGE = 'Workflow step';

/** Cross-surface links, an agent's Runs section in the Details panel. */
export const ADK_INSPECTOR_SECTION_RUNS = 'Runs';
export const ADK_INSPECTOR_LINK_EVAL = 'Efficiency across eval runs';
export const ADK_INSPECTOR_LINK_LATEST_RUN = 'Latest run';
