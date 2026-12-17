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

// User-facing copy for the LlmAgent module only: its Traces lens and its
// graph node badge. Allowed outside src/copy.ts by the copy rule (root AGENTS.md); import it from
// here. Strings the LlmAgent and Workflow lenses share stay in src/copy/tracesWorkflowLlm.ts.

/** The module's name, as surfaces that list modules show it. */
export const LLM_AGENT_ARCHETYPE_LABEL = 'LlmAgent';
/** Its row among the Extensions page's built-in archetypes. */
export const LLM_AGENT_CATALOG_TITLE = 'ADK LlmAgent loop';
/** What its lens draws, as the Extensions page's Traces table names it (step panel blocks). */
export const TRACES_LLM_STEP_MODEL_CALL = 'Model call';
export const TRACES_LLM_STEP_TRANSFER = 'Agent transfer';

// Graph node badge
export const ADK_GRAPH_ARCHETYPE_LLMAGENT = 'LlmAgent';

// Traces lens
/** The LlmAgent rail section: calls per tool. */
export const TRACES_LLM_TOOL_CALLS = 'Tool calls';
/** The LlmAgent rail section: the agents a run passed through. */
export const TRACES_LLM_AGENT_PATH = 'Agent path';
/** The LlmAgent KPI: the fullest the context window got. */
export const TRACES_LLM_PEAK_CONTEXT = 'Peak context';
export const TRACES_LLM_COMPACTIONS_ONE = '1 compaction';
export const TRACES_LLM_COMPACTIONS_MANY = '{count} compactions';
/** Step panel block: one model call. */
export const TRACES_LLM_MODEL_CALL = 'Model call';
export const TRACES_LLM_AGENT = 'Agent';
export const TRACES_LLM_MODEL = 'Model';
export const TRACES_LLM_REQUEST = 'Request';
export const TRACES_LLM_RESPONSE = 'Response';
/** `{tokens} tokens ({cached} cached)`. */
export const TRACES_LLM_REQUEST_TOKENS = '{tokens} tokens ({cached} cached)';
/** A response without tool calls: `Reply ({tokens} tokens)`. */
export const TRACES_LLM_RESPONSE_REPLY = 'Reply ({tokens} tokens)';
/** Step panel block: an agent handing the conversation to another. */
export const TRACES_LLM_TRANSFER = 'Transfer';
export const TRACES_LLM_TRANSFER_FROM = 'From';
export const TRACES_LLM_TRANSFER_TO = 'To';
