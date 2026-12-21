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
 * "Other fields": every leaf of an ATIF object that no dedicated place in the view draws, so nothing the document holds
 * is dropped (the trajectory view shows what ATIF contains). A path is `a.b[].c`: arrays collapse to `[]`, so a pattern
 * names a field once however many items carry it. A pattern covers its own path and everything under it.
 */

const MAX_VALUE = 240;

/** The leaves of `value` as `[path, text]`, in document order. */
export function leavesOf(value: unknown, prefix = ''): [string, string][] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    // A list of plain values (token ids, logprobs) is one line, not a row each.
    if (value.length > 0 && value.every((v) => v === null || typeof v !== 'object')) {
      const text = value.map(String).join(', ');
      return [[`${prefix}[]`, text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}\u2026 (${value.length})` : text]];
    }
    return value.flatMap((v) => leavesOf(v, `${prefix}[]`));
  }
  if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => leavesOf(v, prefix ? `${prefix}.${k}` : k));
  const text = String(value);
  return [[prefix, text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}\u2026` : text]];
}

const covers = (pattern: string, path: string) => path === pattern || path.startsWith(`${pattern}.`) || path.startsWith(`${pattern}[]`);

/** The leaves of `raw` no pattern in `known` covers: the fields with no dedicated place. */
export function otherFields(raw: unknown, known: readonly string[]): [string, string][] {
  return leavesOf(raw).filter(([path]) => !known.some((k) => covers(k, path)));
}

/** What the step views draw (a 2.0 native step, then a 1.x step): everything else goes to Other fields. */
export const STEP_KNOWN: readonly string[] = [
  'step_id', 'source', 'agent_name', 'start_time', 'end_time', 'timestamp', 'model.name', 'model_name', 'message', 'reasoning_content', 'error',
  'content[].type', 'content[].text', 'content[].reasoning.text',
  'actions[].action_id', 'actions[].type', 'actions[].name', 'actions[].arguments', 'actions[].output[].type', 'actions[].output[].text', 'actions[].errored', 'actions[].error', 'actions[].start_time', 'actions[].end_time', 'actions[].extensions.com.google.adk.duration_ms', 'actions[].extensions.com.google.adk.effects',
  'tool_calls[].tool_call_id', 'tool_calls[].function_name', 'tool_calls[].arguments', 'observation.results[].content', 'observation.results[].source_call_id',
  'metrics.input_tokens', 'metrics.output_tokens', 'metrics.cache_read_tokens', 'metrics.reasoning_tokens', 'metrics.cost_usd',
  'metrics.prompt_tokens', 'metrics.completion_tokens', 'metrics.cached_tokens', 'metrics.extra.reasoning_tokens',
  'observation.results[].extra.effects', 'observation.results[].extra.is_error', 'observation.results[].extra.started_at', 'observation.results[].extra.ended_at', 'observation.results[].extra.duration_ms', 'observation.results[].source_call_id',
  // The ADK namespace's fields the view reads (its other fields, and every other namespace, are listed).
  ...['span', 'node', 'node_path', 'node_run', 'duration_ms', 'invocation_id', 'request', 'error', 'finish_reason', 'stop_reason', 'state_delta', 'transfer', 'escalate', 'confirmation', 'long_running', 'turn', 'gate', 'started_at', 'ended_at', 'request_shared', 'reader_notes', 'agent_tool', 'cache_break'].flatMap((k) => [`extensions.com.google.adk.${k}`, `extra.${k}`]),
];

/** What the run overview draws from the document's top level. */
const RUN_KNOWN: readonly string[] = [
  'schema_version', 'schema_kind', 'session_id', 'trajectory_id', 'trajectory_depth', 'ancestor_trajectory_ids', 'child_trajectory_ids', 'parent_trajectory_id', 'step_count',
  'start_time', 'end_time', 'agent.name', 'agent.version', 'agent.model.name', 'agent.model_name', 'agent.system_instructions', 'agent.tools', 'agent.skills', 'agent.mcp_servers', 'agent.subagents',
  'final_metrics.total_input_tokens', 'final_metrics.total_output_tokens', 'final_metrics.total_cache_read_tokens', 'final_metrics.total_cost_usd', 'final_metrics.total_steps', 'final_metrics.total_duration_ms',
  'final_metrics.extra.pricing.source', 'final_metrics.extra.pricing.snapshot_date', 'final_metrics.extra.pricing.assumptions', 'final_metrics.extra.pricing.fallback',
  'final_metrics.extensions.com.google.adk.pricing.source', 'final_metrics.extensions.com.google.adk.pricing.snapshot_date', 'final_metrics.extensions.com.google.adk.pricing.assumptions', 'final_metrics.extensions.com.google.adk.pricing.fallback',
  'steps', 'extra.request_shared', 'extra.reader_notes', 'extensions.com.google.adk.reader_notes', 'extensions.com.google.adk.request_shared',
  'agent.name', 'final_metrics.total_prompt_tokens', 'final_metrics.total_completion_tokens', 'final_metrics.total_cached_tokens',
];

/** The same, for a bundle's document: each trajectory's own top level, its steps left to the step views. */
export const BUNDLE_KNOWN: readonly string[] = [...RUN_KNOWN, ...RUN_KNOWN.map((k) => `trajectories[].${k}`), 'trajectories[].steps'];
