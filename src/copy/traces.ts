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
 * Copy for the two-stage ADK Traces experience (`TracesHistogram`, `TracesToolbar`, `TracesTable`,
 * `TracesWaterfallSection`, `tracesWaterfallModel`, and `AdkTracesView`).
 * Re-exported from `ui/src/copy.ts`.
 */

export const ACC_INSPECTOR_OPEN_PLAYGROUND = 'Open Playground';
export const ACC_INSPECTOR_TRACES_EMPTY_BODY =
  'Each conversation with the agent records a run of its model calls and tool calls.';
export const ACC_INSPECTOR_TRACES_EMPTY_TITLE = 'No traces yet';
export const ACC_TRACES_LOADING = 'Loading traces';
export const ACC_TRACES_NO_INPUT = 'No message';
export const ACC_TRACES_SWIM_CLEAR_FILTERS = 'Clear filters';
export const ACC_TRACES_SWIM_COL_AGENT = 'Agent';
export const ACC_TRACES_SWIM_COL_ASKED = 'Asked';
export const ACC_TRACES_SWIM_COL_DURATION = 'Duration';
export const ACC_TRACES_SWIM_COL_TOKENS = 'Tokens';
export const ACC_TRACES_SWIM_COL_TOOLS = 'Tools';
export const ACC_TRACES_SWIM_COL_TROUBLE = 'Trouble';
export const ACC_TRACES_CONVERSATIONS_TITLE = 'Conversations';
export const ACC_TRACES_FILTER_ANY_TROUBLE = 'Any trouble';
export const ACC_TRACES_FILTER_NO_TROUBLE = 'No trouble';
export const ACC_TRACES_SWIM_COL_TURNS = 'Turns';
export const ACC_TRACES_SWIM_COL_WHEN = 'When';
export const ACC_TRACES_SWIM_HISTOGRAM_ARIA = 'Conversation volume and trouble over time';
export const ACC_TRACES_SWIM_JUST_NOW = 'just now';
export const ACC_TRACES_SWIM_RESET_WINDOW = 'Reset window';
export const ACC_TRACES_SWIM_SEARCH_CONV = 'Search';
export const ACC_TRACES_SWIM_SOURCE_CLOUD_TRACE = 'Cloud Trace';
export const ACC_TRACES_SWIM_SOURCE_LOCAL = 'Local runtime';
export const ACC_TRACES_SWIM_SOURCE_LOCAL_FILES = 'Local files';
export const ACC_TRACES_SWIM_SQL_LEAD =
  'Query this agent’s conversation traces and trouble codes directly in BigQuery.';
export const ACC_TRACES_SWIM_SQL_TITLE = 'BigQuery telemetry query';
export const ACC_TRACES_SWIM_TABLE_ARIA = 'Conversation traces';
export const ACC_TRACES_SWIM_WIN_24H = 'Last 24 hours';
export const ACC_TRACES_SWIM_WIN_30D = 'Last 30 days';
export const ACC_TRACES_SWIM_WIN_7D = 'Last 7 days';
export const ACC_TRACES_SWIM_WIN_90D = 'Last 90 days';
export const ACC_TRACES_SWIM_WIN_CUSTOM = 'Custom window';
export const ACC_TRACES_VIEW_LOGS = 'View logs';
export const ACC_TRAJ_UNREADABLE = 'This trajectory could not be read';
export const BUTTON_DONE = 'Done';
export const accTracesSwimAgo = (value: number, unit: 'm' | 'h' | 'd' | 'mo') => `${value}${unit} ago`;
export const accTracesSwimBucketAria = (label: string, total: number, trouble: number) =>
  `${label}: ${total} ${total === 1 ? 'conversation' : 'conversations'}${trouble > 0 ? `, ${trouble} with trouble` : ''}`;
export const accTracesSwimConvNoun = (n: number, formatted: string) =>
  `${formatted} ${n === 1 ? 'conversation' : 'conversations'}`;
export const accTracesSwimReadout = (label: string, total: number, trouble: number) =>
  `${label}: ${total} ${total === 1 ? 'conversation' : 'conversations'}${trouble > 0 ? `, ${trouble} trouble` : ''}`;
export const accTracesSwimTokenFlow = (input: string, output: string) => `${input} → ${output}`;

// Make an eval case (Stage 2): ACC never writes datasets, it hands the case over.
export const ACC_TRACES_MAKE_EVAL = 'Make an eval case';
export const ACC_TRACES_MAKE_EVAL_TITLE = 'Make an eval case from this trace';
export const ACC_TRACES_MAKE_EVAL_LEAD =
  'The first message is the prompt; what the agent answered and the tools it called become the reference. Save it as a dataset file in the agent\'s project, then run it with agents-cli.';
export const ACC_TRACES_MAKE_EVAL_SAVE_AS = 'Save as';
export const ACC_TRACES_MAKE_EVAL_RUN = 'Then run';
export const ACC_TRACES_MAKE_EVAL_DOWNLOAD = 'Download';
export const ACC_TRACES_MAKE_EVAL_CLOSE = 'Close';
export const ACC_TRACES_MAKE_EVAL_NONE = 'This trace has no user message to replay, so it cannot become an eval case.';
export const accTracesMakeEvalRunCmd = (path: string) => `agents-cli eval run --dataset ${path}`;

// Traces detail tree: how a user's reply that isn't text reads as a turn.
export const TRACE_TREE_CONFIRMED = 'Confirmed the tool call';
export const TRACE_TREE_REJECTED = 'Rejected the tool call';
export const TRACE_TREE_ANSWERED = (tool: string) => `Answered ${tool}`;
export const TRAJ_LABEL_STEP = 'Add label on this step';
