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

// User-facing copy for the Traces list page only.
// Re-exported from src/copy.ts: import it from there like any other string.

/** The failure patterns section. */
export const TRACES_LIST_WHAT_WENT_WRONG = 'What went wrong';

// Toolbar
export const TRACES_LIST_RANGE_1H = 'Last hour';
export const TRACES_LIST_RANGE_24H = 'Last 24 hours';
export const TRACES_LIST_RANGE_7D = 'Last 7 days';
export const TRACES_LIST_RANGE_30D = 'Last 30 days';
export const TRACES_LIST_SEARCH = 'Search';
export const TRACES_LIST_ADD_BIGQUERY = 'Add BigQuery history';
/** The source picker: the environment's telemetry, or a source an installed extension declares. */
export const TRACES_LIST_SOURCE_LABEL = 'Source';
/** The source line when a platform source lists the runs. */
export const TRACES_LIST_SOURCE_PLATFORM = 'Source: {source} (sample data)';
/** The source line in the hub build: what the hub read the runs from, and whether it kept message content. */
export const TRACES_LIST_HUB_SOURCE_LINE = 'Source: {source}, {content}';
/** The hub's core `source` values; any other value is an extension's name (`TRACES_LIST_HUB_SOURCE_EXTENSION`). */
export const TRACES_LIST_HUB_SOURCE_NAMES: Readonly<Record<string, string>> = {
  cloud_trace: 'Cloud Trace',
  bigquery: 'BigQuery telemetry',
  gcs: 'Cloud Storage trajectories',
  local: 'Local runs',
};
/** An extension's traces hook listed the runs; `{extension}` is the extension's label from the agent's row. */
export const TRACES_LIST_HUB_SOURCE_EXTENSION = '{extension} trajectories';
/** The notes the hub returns with a trace list (a partial read, a missing capture), shown as sentences. */
export const TRACES_LIST_HUB_NOTES = 'Notes from the source';
/** The hub had more runs than one list holds (`next_page_token`): the ranges and the summary cover only the newest. */
export const TRACES_LIST_HUB_TRUNCATED = 'Showing the newest {count} runs. Older runs are not listed, so the totals cover only these.';
/** Table foot action to fetch the next older page using `next_page_token`. */
export const TRACES_LIST_LOAD_MORE = 'Load older runs';
/** An agent the hub lists with no environment to read telemetry from. */
export const TRACES_LIST_NO_ENV_TITLE = 'No environment to read traces from';
export const TRACES_LIST_NO_ENV_BODY = '{agent} has no deployed environment. Deploy it, or open it where it runs, and its runs show up here.';
/** An extension's list that its hook will not show this person; the body is the hook's plain sentence. */
export const TRACES_LIST_REFUSED_TITLE = 'These runs aren’t shown to you';
/** The hub build's list error; `{reason}` is the hub's own sentence. */
export const TRACES_LIST_HUB_ERROR = 'Couldn\u2019t list runs for {agent} in {env}. {reason}';
/** The hub's sentence when Cloud Trace's per-project read quota is spent: the list retries by itself after a minute. */
export const TRACES_QUOTA_PATTERN = /read quota is used up/;
export const TRACES_QUOTA_RETRY_MS = 60_000;
export const TRACES_QUOTA_RETRYING = 'Trying again in a minute.';
export const TRACES_LIST_SOURCE_ERROR = 'Couldn\u2019t list runs from {source}.';

// Outcomes: the column's marks and the count filters ({count} runs).
export const TRACES_LIST_OUTCOME_SUCCEEDED = 'Succeeded';
export const TRACES_LIST_OUTCOME_FAILED = 'Failed';
export const TRACES_LIST_OUTCOME_WAITING = 'Waiting for approval';
export const TRACES_LIST_OUTCOME_RUNNING = 'Running';
/** A source that stores trajectories but not how each run ended (an extension's store). */
export const TRACES_LIST_OUTCOME_UNKNOWN = 'Unknown';
export const TRACES_LIST_FILTER_FAILED = '{count} failed';
export const TRACES_LIST_FILTER_WAITING = '{count} waiting for approval';
export const TRACES_LIST_FILTER_RUNNING = '{count} running';

// Summary strip
export const TRACES_LIST_KPI_RUNS = 'Runs';
export const TRACES_LIST_KPI_SUCCESS = 'Success rate';
export const TRACES_LIST_KPI_COST = 'Median cost per run';
export const TRACES_LIST_KPI_DURATION = 'p95 duration';
export const TRACES_LIST_KPI_TOKENS = 'Tokens';
export const TRACES_LIST_KPI_RUNS_DETAIL = '{count} finished';
export const TRACES_LIST_KPI_RUNS_ALL_FINISHED = 'All finished';
export const TRACES_LIST_KPI_SUCCESS_DETAIL = 'of {count} finished runs';
export const TRACES_LIST_KPI_COST_DETAIL = '{total} in all';
export const TRACES_LIST_KPI_DURATION_DETAIL = 'Median {median}';
export const TRACES_LIST_KPI_TOKENS_DETAIL = '{share} from cache';
export const TRACES_LIST_KPI_TOKENS_NO_CACHE = 'None from cache';
export const TRACES_LIST_SPARK_ARIA = '{label} over the range, latest {value}';

// What went wrong
export const TRACES_LIST_PATTERN_TOOL = '{tool} failed';
export const TRACES_LIST_PATTERN_RUNS_ONE = '1 run';
export const TRACES_LIST_PATTERN_RUNS = '{count} runs';

// Table
export const TRACES_LIST_COL_ASK = 'Ask';
export const TRACES_LIST_COL_OUTCOME = 'Outcome';
export const TRACES_LIST_COL_STEPS = 'Steps';
export const TRACES_LIST_COL_DURATION = 'Duration';
export const TRACES_LIST_COL_COST = 'Cost';
export const TRACES_LIST_COL_CACHE = 'Cache %';
export const TRACES_LIST_COL_WHEN = 'When';
export const TRACES_LIST_OPEN_RUN = 'Open run: {ask}';
export const TRACES_LIST_EMPTY_TITLE = 'No runs in this environment';
export const TRACES_LIST_EMPTY_BODY = 'Runs show up here once the agent serves traffic in {env}.';
/** An extension's agent with no runs listed: its runs come from the extension, so no command or traffic hint. */
export const tracesEmptyForExtension = (agent: string) => `No traces yet for ${agent}.`;
export const TRACES_TELEMETRY_OFF_TITLE = 'Tracing is turned off';
export const TRACES_TELEMETRY_API_DISABLED_BODY = 'Cloud Trace API is disabled in {project}. Enable it to record runs.';
export const TRACES_TELEMETRY_AGENT_DISABLED_BODY =
  'Telemetry export is disabled on this deployment. Enable it to record traces.';
export const TRACES_TELEMETRY_OFF_BODY = 'Telemetry is disabled on this deployment. Enable it to record traces.';
export const TRACES_NO_TRAFFIC_TITLE = 'No traces in this time range';
export const TRACES_NO_TRAFFIC_BODY =
  'Telemetry is enabled for this deployment. Send traffic or widen the time range to see runs.';
export const TRACES_OBS_STATUS_ARIA = 'Observability status';
export const TRACES_OBS_WAITING_LABEL = 'BigQuery observability waiting';
export const TRACES_OBS_WAITING_BODY =
  'BigQuery Agent Analytics is enabled for {env}, but setup is incomplete. Showing Cloud Trace preview until finished.';
export const TRACES_OBS_OFF_LABEL = 'BigQuery observability off';
export const TRACES_OBS_OFF_BODY =
  'Showing Cloud Trace preview. Enable BigQuery Agent Analytics for full prompts, tool calls, and search.';
export const TRACES_OBS_OFF_HISTORY_BODY =
  'BigQuery Agent Analytics is turned off for {env}. Existing sessions remain readable.';
export const TRACES_OBS_ON_LABEL = 'BigQuery observability on';
export const TRACES_OBS_ON_BODY = 'Recording full trajectories to BigQuery dataset {dataset}.';
export const TRACES_LIST_NO_MATCH = 'No runs match. Clear a filter or widen the time range.';
/** A lens column's cell for a run whose trajectory is not opened yet. */
export const TRACES_LIST_CELL_NOT_LOADED = 'Not loaded yet';
export const TRACES_LIST_LENS_NOTE = 'Columns filled for {filled} of {total} runs.';
export const TRACES_LIST_LENS_FILTER_NOTE = 'This filter checked {n} of {total} runs.';
/** Replaces `{count}` in a lens filter's label while some rows are unopened. */
export const TRACES_LIST_FILTER_PARTIAL = '{count} of {n} opened';
export const TRACES_LIST_LOADING = 'Loading runs';
/** What a run's messages say in an environment that does not capture content. */
export const TRACES_LIST_REDACTED_MESSAGE = '(message content not captured)';

// BigQuery dialog
export const TRACES_LIST_BIGQUERY_TITLE = 'Add BigQuery history to {env}';
export const TRACES_LIST_BIGQUERY_RUN = 'Run this once from the agent folder:';
export const TRACES_LIST_BIGQUERY_DONE = 'Mark as provisioned';
export const TRACES_LIST_BIGQUERY_CLOSE = 'Close';
