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

// User-facing copy for Traces (core run page) only.
// Re-exported from src/copy.ts: import it from there like any other string.

/** The run page's back link. */
export const TRACES_RUN_BACK = 'Traces';

/* Header */
/** The page title when the run has no ask (an empty first prompt). */
export const TRACES_RUN_UNTITLED = 'Run {id}';
export const TRACES_RUN_REFUSED_TITLE = 'This run isn’t shown to you';
export const TRACES_RUN_NOT_FOUND = 'This run isn’t in {app}’s traces.';
export const TRACES_RUN_NO_INGEST = 'No installed extension reads {format} runs, so this run can’t open.';
export const TRACES_RUN_PARSE_ERROR = 'This run can’t be read: {error}';

/* Step descriptors */
export const TRACES_RUN_GRAPH_STEP_LABEL = 'Step {step} of {total}: {transition}';
export const TRACES_RUN_GRAPH_STEP_LABEL_DURATION = 'Step {step} of {total}: {transition} ({duration})';
export const TRACES_RUN_GRAPH_STEP_ARIA = 'Step {step} of {total}: {transition}';
export const TRACES_RUN_INSPECT_NODE = '{node} in Inspector';
export const TRACES_RUN_REPLAY_STEP = 'Replay from this step';

/* Context view */
export const TRACES_RUN_CONTEXT_CALL_TITLE = 'Context in this call';
export const TRACES_RUN_CONTEXT_CALL_META = 'Step {step}, {actor}, {tokens} in';
export const TRACES_RUN_CONTEXT_CALL_META_CACHED = 'Step {step}, {actor}, {tokens} in ({pct}% cached)';
export const TRACES_RUN_CONTEXT_CALL_META_OUT = 'Step {step}, {actor}, {tokens} in, {out} out';
export const TRACES_RUN_CONTEXT_CALL_META_OUT_CACHED = 'Step {step}, {actor}, {tokens} in, {out} out ({pct}% cached)';
export const TRACES_RUN_CONTEXT_BAR_ARIA = 'Context breakdown for step {step}';
export const TRACES_RUN_CONTEXT_CALLS_TITLE = 'Model calls in this run';
export const TRACES_RUN_CONTEXT_CAT_SYSTEM = 'System';
export const TRACES_RUN_CONTEXT_CAT_SYSTEM_DESC = 'System instruction and role framing';
export const TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS = 'Tool schemas';
export const TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS_DESC = 'Declared tool definitions sent with the call';
export const TRACES_RUN_CONTEXT_CAT_CAPABILITIES = 'Capability items';
export const TRACES_RUN_CONTEXT_CAT_CAPABILITIES_DESC = 'Archetype capability declarations and active items';
export const TRACES_RUN_CONTEXT_CAT_HISTORY = 'History';
export const TRACES_RUN_CONTEXT_CAT_HISTORY_DESC = 'Prior user and agent messages and reasoning in window';
export const TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT = 'Tool output';
export const TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT_DESC = 'Tool call arguments and observation results in window';
export const TRACES_RUN_CONTEXT_CACHED_SHARE = 'Cached share';
export const TRACES_RUN_CONTEXT_CACHED_DETAIL = '{cached} of {prompt} prompt tokens served from cache ({pct}%)';
export const TRACES_RUN_CONTEXT_CACHED_UNMEASURED = 'Cache usage not reported on this call';
export const TRACES_RUN_CONTEXT_PEAK_BADGE = 'Peak';
export const TRACES_RUN_CONTEXT_COL_STEP = 'Call';
export const TRACES_RUN_CONTEXT_COL_COMPOSITION = 'Window fill';
export const TRACES_RUN_CONTEXT_COL_TOKENS = 'In context';
export const TRACES_RUN_CONTEXT_COL_CACHED = 'Cached';
export const TRACES_RUN_CONTEXT_SHARE_PCT = '{pct}%';

/* KPIs */
export const TRACES_KPI_STEPS = 'Steps';
export const TRACES_KPI_TOKENS = 'Tokens';
export const TRACES_KPI_COST = 'Cost';
export const TRACES_KPI_DURATION = 'Duration';
export const TRACES_KPI_ERRORS = 'Errors';
export const TRACES_KPI_TURNS_ONE = '1 turn';
export const TRACES_KPI_TURNS = '{count} turns';
export const TRACES_KPI_CACHED = '{pct}% cached';
export const TRACES_KPI_ESTIMATED = 'Estimated from text length';
export const TRACES_KPI_COST_ESTIMATED = 'Estimated (list price)';
export const TRACES_KPI_COST_ESTIMATED_FALLBACK = 'Estimated (list price, stale cache)';
export const TRACES_KPI_COST_MIXED = 'Mixed (list price and reported)';
export const TRACES_KPI_COST_MIXED_FALLBACK = 'Mixed (list price fallback and reported)';
export const TRACES_KPI_COST_REPORTED = 'Reported on trace';

/* Context chart */
export const TRACES_CHART_CUM_TOKENS = 'Tokens';
export const TRACES_CHART_CUM_COST = 'Cost';

/* Scrubber */
export const TRACES_SCRUB_PREV = 'Previous step';
export const TRACES_SCRUB_NEXT = 'Next step';
export const TRACES_FILTER_USER = 'User';
export const TRACES_FILTER_AGENT = 'Agent';
export const TRACES_FILTER_TOOLS = 'Reasoning & tools';

/* Steps */
export const TRACES_EMPTY_CELL = '–';
export const TRACES_KIND_COMPACTION = 'Compaction';
export const TRACES_STEP_RESULT = 'Result';

/* Run panel (no step open) */
export const TRACES_RAIL_ERRORS = 'Errors';
export const TRACES_RAIL_ERROR_ROW = 'Step {step}';

/* Gate (read-only fact; never an action) */
export const TRACES_GATE_WAITING = 'Waiting for approval: {what} (waited {wait})';
export const TRACES_GATE_APPROVED = 'Approved{by} via {via} after {wait}';
export const TRACES_GATE_DENIED = 'Denied{by} via {via} after {wait}';
export const TRACES_GATE_BY = ' by {by}';
/** Where a gate was decided, by `AtifGate.via`; an unknown channel shows as written. */
export const TRACES_GATE_CHANNELS: Readonly<Record<string, string>> = {
  slack: 'Slack',
  'google-chat': 'Google Chat',
  chat: 'Google Chat',
  google_chat: 'Google Chat',
  teams: 'Teams',
  playground: 'the Playground',
  client: 'their client',
};
export const TRACES_WAIT_UNDER_MINUTE = 'under a minute';
export const TRACES_WAIT_MINUTES = '{n} min';
export const TRACES_WAIT_HOURS = '{h} h {m} min';

export const TRACES_SNIPPET_WRAP = 'Wrap lines';
export const TRACES_SNIPPET_NO_WRAP = 'Scroll long lines';
export const TRACES_SNIPPET_EXPAND = 'Expand';
export const TRACES_SNIPPET_COLLAPSE = 'Collapse';

