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

// The one trajectory view: header, tree, band, detail tabs, overview and states.

export const TRAJ_STATUS_COMPLETED = 'Completed';
export const TRAJ_STATUS_RUNNING = 'Running';
export const TRAJ_STATUS_FAILED = 'Failed';
export const TRAJ_FACT_STOP_REASON = 'Stop reason';
export const TRAJ_FACT_AGENTS = 'Agents';
export const TRAJ_FACT_PROBLEMS = 'Issues';
export const TRAJ_FACT_CHILD_RUNS = 'Child runs';
export const trajErrors = (n: number): string => (n === 1 ? '1 error' : `${n} errors`);
export const trajErrorsAria = (n: number): string => `${trajErrors(n)}. Jump to the next failing step`;
export const trajSteps = (n: number): string => (n === 1 ? '1 step' : `${n} steps`);
export const trajTokens = (tokens: string, cachedPct: number | null, estimated: boolean): string =>
  `${estimated ? '~' : ''}${tokens} tokens${cachedPct === null ? '' : ` (${cachedPct}% cached)`}`;
export const trajTokensWithCache = (tokens: string, cacheNote: string | null, estimated: boolean): string =>
  `${estimated ? '~' : ''}${tokens} tokens${cacheNote ? ` (${cacheNote})` : ''}`;
export const trajSoFar = (duration: string): string => `${duration} so far`;
export const TRAJ_SOURCE = 'Source: {source}';
export const TRAJ_FALLBACK_NOTE = 'Read as ATIF 1.8: the hub could not build 2.0 for this run.';
export const trajFormatTag = (version: string): string => (version ? version.replace(/^ATIF-v/, 'ATIF ') : 'No ATIF version');
export const TRAJ_OV_THIS_TRAJECTORY = 'This trajectory';
export const trajChildRuns = (n: number): string => (n === 1 ? '1 child run' : `${n} child runs`);
export const TRAJ_SUBAGENT = 'Sub-agent';
export const trajOpenChild = (agent: string): string => `Open ${agent || 'child'}'s run`;
export const trajBackToParent = (agent: string): string => `Back to ${agent || 'parent'}`;

export const TRAJ_DOWNLOAD = 'Download';
export const TRAJ_DOWNLOAD_JSON = 'Download JSON';
export const TRAJ_DOWNLOAD_ATIF = 'Download ATIF';
export const TRAJ_COPY_LINK = 'Copy link to trace';
export const TRAJ_COPY_STEP_LINK = 'Copy link to this step';
export const TRAJ_REPLAY_STEP = 'Replay from here';
export const TRAJ_REPLAY_HINT = 'Starts a new chat from this message. Earlier turns are copied, or re-run if the agent server cannot copy them.';

export const TRAJ_TABS_ARIA = 'Trajectory view';
export const TRAJ_TAB_CONTEXT = 'Context';
export const TRAJ_KPIS_ARIA = 'Run figures';
export const TRAJ_PLAY = 'Play';
export const TRAJ_PAUSE = 'Pause';
export const trajPlaySpeed = (x: number) => `Playback speed ${x}\u00d7`;
export const TRAJ_TAB_WATERFALL = 'Waterfall';
/** The Name header's Turn filter: "Filter by Turn", "Turn filter". */
export const TRAJ_FILTER_TURN = 'Turn';
export const TRAJ_OVERVIEW_BUTTON = 'Run overview';
export const TRAJ_SEARCH_ARIA = 'Search steps';
export const trajMatches = (n: number): string => (n === 0 ? 'No matches' : n === 1 ? '1 match' : `${n} matches`);
export const trajNoMatch = (q: string): string => `No steps match \u201c${q}\u201d.`;
export const TRAJ_CLEAR_SEARCH = 'Clear search';
export const TRAJ_STEPS_CARD = 'Steps';
export const TRAJ_WATERFALL_ARIA = 'Steps on a timeline';
export const TRAJ_COL_NAME = 'Name';
export const TRAJ_COL_TIME = 'Time';
export const TRAJ_COL_TIMELINE = 'Timeline';
export const trajGroupSteps = (n: number): string => (n === 1 ? '1 step' : `${n} steps`);
export const TRAJ_FAILED_WORD = 'failed';
export const TRAJ_EXIT_ONE = 'exit 1';
export const TRAJ_COMPACTED = 'Compacted';
export const TRAJ_APPROVED = 'Approved';
export const trajPassed = (n: number): string => `${n} passed`;
export const trajFailedCount = (n: number): string => `${n} failed`;
export const TRAJ_PARALLEL = 'parallel';
export const TRAJ_LIVE = 'live';
export const TRAJ_NO_TIME = '\u2013';
export const TRAJ_WHO_USER = 'User';
export const TRAJ_WHO_AGENT = 'Agent';
export const TRAJ_WHO_SYSTEM = 'System';
export const trajNodeRun = (name: string, n: string): string => (n && n !== '1' ? `${name} (run ${n})` : name);
export const trajUntitledTurn = (n: number): string => `Turn ${n}`;

export const TRAJ_KIND_MODEL = 'Model call';
export const TRAJ_KIND_TOOL = 'Tool call';
export const TRAJ_KIND_USER = 'User message';
export const TRAJ_KIND_REPLY = 'Agent reply';
export const TRAJ_KIND_TURN = 'Turn';
export const TRAJ_KIND_AGENT = 'Agent';
export const TRAJ_KIND_NODE = 'Workflow node';
export const TRAJ_KIND_RUN = 'Workflow run';
export const TRAJ_KIND_EPISODE = 'Episode';
export const trajStepTitle = (n: number, of: number | null, kind: string): string => `${n}${of ? ` of ${of}` : ''}: ${kind}`;
export const trajStepTitleLong = (n: number, kind: string): string => `Step ${n}: ${kind}`;
export const TRAJ_CLOSE_STEP = 'Close step, back to run overview (Esc)';
export const TRAJ_BACK_TO_STEPS = 'Back to steps (Esc)';
export const TRAJ_PREV_STEP = 'Previous step';
export const TRAJ_NEXT_STEP = 'Next step';
export const TRAJ_OVERVIEW_TITLE = 'Run overview';
export const TRAJ_STEP_DETAILS = 'Step details';
export const TRAJ_DETAIL_TABS = 'Step details';

export const TRAJ_TAB_REQUEST = 'Request';
export const TRAJ_TAB_RESPONSE = 'Response';
export const TRAJ_TAB_MESSAGE = 'Message';
export const TRAJ_TAB_TOOL = 'Tool';
export const TRAJ_TAB_USAGE = 'Usage';
export const TRAJ_TAB_RAW = 'Raw';

export const TRAJ_NOT_RECORDED = 'Not recorded';
export const TRAJ_PARTIAL_NOTE = 'Some figures appear as steps load.';
export const TRAJ_WHOLE_FAILED = 'The whole run could not be read, so nothing was downloaded or handed over. Try again.';
export const TRAJ_STEP_STALE = 'This run changed while it was open.';
export const TRAJ_RELOAD = 'Reload';
export const TRAJ_STEP_LOADING = 'Loading this step\u2026';
export const TRAJ_STEP_LOAD_FAILED = 'This step could not be loaded.';
export const TRAJ_SYSTEM_INSTRUCTION = 'System instruction';
export const trajToolsOffered = (n: number | null): string => (n === null ? 'Tools offered' : `Tools offered (${n})`);
export const trajHistory = (n: number | null): string => (n === null ? 'History' : `History (${n} message${n === 1 ? '' : 's'})`);
export const TRAJ_CTX_SYSTEM = 'System';
export const TRAJ_CTX_TOOLS = 'Tools';
export const TRAJ_CTX_HISTORY = 'History';
export const TRAJ_CTX_NEW = 'New';
export const trajCtxAria = (parts: string): string => `Context shares: ${parts}`;
export const trajInputTokens = (n: string): string => `${n} input tokens`;
export const TRAJ_CTX_ESTIMATED = 'Shares estimated from text length';
export const TRAJ_CTX_NEEDS_TEXT = "Shares need the prompt text, which this run doesn't include.";
export const TRAJ_MESSAGE_LABEL = 'Message';
export const TRAJ_MESSAGE_FORMAT = 'Message format';
export const TRAJ_PREVIEW_PILL = 'Preview';
export const TRAJ_SOURCE_PILL = 'Source';
export const TRAJ_THINKING = 'Reasoning';
export const TRAJ_TOOL_CALLS = 'Tool calls';
export const TRAJ_NO_MESSAGE = 'No message in this step';
export const TRAJ_FINISH_REASON = 'Finish reason';
export const TRAJ_ARGUMENTS = 'Arguments';
export const TRAJ_RESULT = 'Result';
export const TRAJ_RESULT_FAILED = 'Result (failed)';
export const TRAJ_NO_RESULT_YET = 'No result came back yet. Still running\u2026';
export const TRAJ_COMMAND = 'Command';
export const TRAJ_EXIT_STATUS = 'Exit status';
export const TRAJ_EXIT_OK = 'Succeeded';
export const TRAJ_APPROVAL = 'Approval';
export const TRAJ_TIME = 'Time';
export const TRAJ_IN_CONTEXT = 'In context';
export const TRAJ_THIS_CALL = 'This call';
export const trajThisCall = (inTok: string, outTok: string): string => `${inTok} in, ${outTok} out`;
export const TRAJ_COST = 'Cost';
export const TRAJ_CUMULATIVE = 'Cumulative';
export const TRAJ_CACHE_SHARE = 'Cache share';
export const TRAJ_CACHE_BREAK = 'Cache break';
export const TRAJ_CACHE_WARMING = 'Warming';
export const TRAJ_CACHE_MISS = 'Miss';
export const trajCacheShare = (pct: number, tokens: string): string => `${pct}% of input (${tokens} tokens)`;
export const trajCacheStepValue = (
  state: 'warming' | 'warm' | 'miss' | 'break',
  pct: number,
  cachedTokens: string,
  inputTokens: string,
): string => {
  if (state === 'warming') return `0% ${TRAJ_CACHE_WARMING} (0 / ${inputTokens})`;
  if (state === 'break') return `${pct}% ${TRAJ_CACHE_BREAK} (${cachedTokens} / ${inputTokens})`;
  if (state === 'miss') return `0% ${TRAJ_CACHE_MISS} (0 / ${inputTokens})`;
  return trajCacheShare(pct, cachedTokens);
};
export const trajCacheGroupValue = (
  state: 'warming' | 'warm' | 'miss' | 'break',
  overallPct: number | null,
  warmPct: number | null,
  cachedTokens: string,
  promptTokens: string,
  breakCount: number,
): string => {
  if (state === 'warming') return `0% ${TRAJ_CACHE_WARMING} (0 / ${promptTokens})`;
  const head =
    overallPct !== null && warmPct !== null && warmPct !== overallPct
      ? `${overallPct}% avg, ${warmPct}% warm`
      : state === 'miss'
        ? `0% ${TRAJ_CACHE_MISS}`
        : `${overallPct ?? 0}%`;
  const breaks = breakCount > 0 ? `, ${breakCount} ${breakCount === 1 ? 'break' : 'breaks'}` : '';
  return `${head} (${cachedTokens} / ${promptTokens})${breaks}`;
};
export const trajCacheRunNote = (
  state: 'warming' | 'warm' | 'miss' | 'break',
  overallPct: number | null,
  warmPct: number | null,
): string | null => {
  if (state === 'warming') return 'warming';
  if (overallPct === null) return null;
  if (warmPct !== null && warmPct !== overallPct) return `${overallPct}% cached, ${warmPct}% warm`;
  return `${overallPct}% cached`;
};
export const TRAJ_DURATION = 'Duration';
export const TRAJ_ESTIMATED = 'est.';
export const TRAJ_NO_TOKENS_NOTE = 'A tool step makes no model call, so it adds no tokens.';

export const TRAJ_G_KIND = 'Kind';
export const TRAJ_G_PHASE = 'Phase';
export const TRAJ_G_STEPS = 'Steps';
export const TRAJ_G_STATUS = 'Status';
export const TRAJ_G_SUCCEEDED = 'Succeeded';
export const TRAJ_G_FAILED_ENDS = 'Failed: ends on a failing test';
export const TRAJ_G_NODE_PATH = 'Node path';
export const TRAJ_G_RUNS = 'Runs';
export const TRAJ_G_PARALLEL = 'in parallel with a sibling node';
export const TRAJ_G_SEQUENTIAL = 'sequential';
export const TRAJ_G_STARTED_AT = 'Started at';
export const TRAJ_G_STEPS_IN = 'Steps in it';
export const TRAJ_G_TOKENS = 'Tokens';
export const TRAJ_G_COST = 'Cost';
export const TRAJ_G_TOOLS = 'Tools';
export const TRAJ_G_FILES = 'Files edited';
export const TRAJ_G_TESTS = 'Tests';
export const TRAJ_G_ERRORS = 'Errors';
export const TRAJ_G_USER = 'User';
export const TRAJ_G_AGENT = 'Agent';
export const TRAJ_G_RUNNING = 'running\u2026';

export const TRAJ_OV_RUN = 'Run';
export const TRAJ_OV_RUN_DETAILS = 'Run details';
export const TRAJ_OV_AGENT = 'Agent';
export const TRAJ_OV_MODEL = 'Model';
export const TRAJ_OV_MODEL_CALLS = 'Model calls';
export const TRAJ_OV_TOOL_CALLS = 'Tool calls';
export const TRAJ_OV_STARTED = 'Started';
export const TRAJ_OV_COST_BASIS = 'Cost basis';
export const TRAJ_OV_PRICE_SNAPSHOT = 'Price snapshot';
export const TRAJ_OV_PRICING_ASSUMPTIONS = 'Pricing assumptions';
export const TRAJ_COST_BASIS_CATALOG = 'List price (Cloud Billing Catalog)';
export const TRAJ_COST_BASIS_CATALOG_FALLBACK = 'List price (Cloud Billing Catalog, fallback cache)';
export const TRAJ_COST_BASIS_MIXED = 'Mixed (Cloud Billing list price and reported)';
export const TRAJ_COST_BASIS_MIXED_FALLBACK = 'Mixed (list price fallback and reported)';
export const TRAJ_COST_BASIS_REPORTED = 'Reported on trace';
export const TRAJ_COST_BASIS_ESTIMATED = 'Estimated (list price)';
export const TRAJ_COST_BASIS_ESTIMATED_FALLBACK = 'Estimated (list price, fallback cache)';
export const TRAJ_LIST_PRICE_BASIS = '(list price)';
export const trajStepLabel = (n: number): string => `Step ${n}`;

export const TRAJ_BAND_TITLE = 'Run timeline';
export const TRAJ_BAND_EXPAND = 'Expand the run timeline';
export const TRAJ_BAND_COLLAPSE = 'Collapse the run timeline';
export const TRAJ_BAND_SLIDER = 'Run timeline: context size by step';
export const trajBandValue = (i: number, n: number, ctx: string, phase: string): string => `Step ${i} of ${n}, ${ctx} in context${phase ? `, ${phase}` : ''}`;
export const trajBandNone = (n: number): string => `No step selected, ${n} steps`;
export const trajBandOf = (i: number, n: number): string => `Step ${i} of ${n}`;
export const trajBandSteps = (n: number): string => `${n} steps`;
export const trajBandShort = (i: number, n: number): string => `${i} / ${n}`;
export const trajInContext = (ctx: string): string => `${ctx} in context`;
export const TRAJ_LEGEND_FAILED = 'Failed step';
export const TRAJ_LEGEND_COMPACTION = 'Compaction';
export const TRAJ_LEGEND_APPROVAL = 'Approval';
export const trajPinStep = (n: number, tool: string): string => `Step ${n} failed: ${tool}`;
export const trajPinGroup = (n: number): string => `${n} marks close together`;
export const trajSegAria = (key: string, a: number, b: number, label: string, failed: boolean): string => `${key}, steps ${a} to ${b}, ${label}${failed ? ', failed' : ''}`;

export const TRAJ_LOADING = 'Loading trace';
export const TRAJ_ERROR_TITLE = "Couldn't load this trace";
export const TRAJ_ERROR_BODY = "The trace service didn't respond. Your data is safe; try again in a moment.";
export const TRAJ_RETRY = 'Retry';
export const TRAJ_EXPIRED_TITLE = "This trace isn't available";
export const TRAJ_EXPIRED_BODY = 'Traces are kept for 30 days. It may have expired, or the link may be wrong.';
export const TRAJ_EXPIRED_HEADING = 'Trace not found';
export const TRAJ_BACK_TO_TRACES = 'Back to traces';
export const TRAJ_EMPTY = 'This trace has no steps';
export const TRAJ_EMPTY_BODY = 'The run was recorded without any step, so there is nothing to show yet.';

export const TRAJ_MAKE_EVAL = 'Make an eval case';
export const TRAJ_OV_EVENTS = 'Events';
export const TRAJ_STATUS_WAITING = 'Waiting for approval';
/** A listed source as the Source pill names it. */
export const TRAJ_SOURCE_NAMES: Readonly<Record<string, string>> = { bigquery: 'BigQuery', cloud_trace: 'Cloud Trace', local: 'Local', gcs: 'Cloud Storage' };

// ── Restored with the run page's features ───────────────────
export const TRAJ_STATUS_WARNING = 'Needs a look';
export const TRAJ_GATE_WAITING_PIN = 'Waiting for approval';
export const TRAJ_GATE_DENIED_PIN = 'Denied';
export const TRAJ_WARNING_WORD = 'warning';
export const TRAJ_ESTIMATED_TIME = 'Estimated from neighboring steps';
export const trajMarkerTransfer = (to: string) => `Transfer to ${to}`;
export const trajMarkerState = (keys: string) => `State: ${keys}`;
export const trajMarkerConfirm = (tool: string) => (tool ? `Asked to confirm ${tool}` : 'Asked to confirm a call');
export const trajMarkerLongRunning = (tool: string) => `${tool} runs in the background`;
export const TRAJ_MARKER_ESCALATE = 'Escalated';

// Step detail depth
export const trajNewSince = (n: number) => `New since the previous call (${n})`;
export const TRAJ_SETTINGS = 'Settings';
export const trajShowEarlier = (n: number) => `Show ${n} earlier messages`;
export const TRAJ_ERROR_LABEL = 'Error';
export const TRAJ_WARNING_LABEL = 'Warning';
export const TRAJ_DECLARATION = 'Declaration the model was given';
export const TRAJ_EFFECTS = 'What it changed';
export const TRAJ_EFFECT_STATE = 'State';
export const TRAJ_EFFECT_TRANSFER = 'Transfer';
export const TRAJ_OPEN_INSPECT = 'Open in Inspect';
export const TRAJ_ENTERED_VIA = 'Entered by';
export const trajEnteredFrom = (from: string) => `Transfer from ${from}`;
export const TRAJ_ENTERED_ROOT = 'Start of the turn';
export const TRAJ_G_WORK = 'Work';
export const trajAgentWork = (llm: number, tools: number) => `${llm} model ${llm === 1 ? 'call' : 'calls'}, ${tools} tool ${tools === 1 ? 'call' : 'calls'}`;
export const TRAJ_USAGE_THOUGHTS = 'Thinking tokens';
export const TRAJ_USAGE_MODEL = 'Model';
export const TRAJ_USAGE_AGENT = 'Agent';
export const TRAJ_SHOW_MORE = 'Show more';
export const TRAJ_SHOW_LESS = 'Show less';

// The run's own tabs: the overview, the conversation, state and the document
export const TRAJ_OVTABS_ARIA = 'Run views';
export const TRAJ_OVTAB_OVERVIEW = 'Overview';
export const TRAJ_OVTAB_TRANSCRIPT = 'Transcript';
export const TRAJ_OVTAB_STATE = 'State';
export const TRAJ_OVTAB_RAW = 'Raw';
export const TRAJ_PROBLEMS = 'Problems';
export const TRAJ_STATE_EMPTY = 'Nothing in this run changed session state.';
export const TRAJ_STATE_FINAL = 'State after the run';
export const TRAJ_STATE_CHANGES = 'Changes';
export const trajStateBy = (by: string, turn: number) => (by ? `${by}, turn ${turn}` : `turn ${turn}`);
export const TRAJ_SHOW_THINKING = 'Show thinking';
export const TRAJ_HIDE_THINKING = 'Hide thinking';
export const TRAJ_TRANSCRIPT_EMPTY = 'Nothing was said in this part of the run.';
export const TRAJ_ROLE_USER = 'User';
export const TRAJ_ROLE_TOOL = 'Tool';
export const TRAJ_RAW_TRUNCATED = 'Showing the start of the document. Download it for the rest.';
export const TRAJ_GATE_ARIA = 'Approval';
export const TRAJ_PREV_PROBLEM = 'Previous problem (Shift+E)';
export const TRAJ_NEXT_PROBLEM = 'Next problem (E)';
export const trajWarnings = (n: number) => `${n} ${n === 1 ? 'warning' : 'warnings'}`;
export const trajWarningsAria = (n: number) => `${n} ${n === 1 ? 'warning' : 'warnings'}, go to the next problem`;

// The run band's detail
export const TRAJ_FILTERS_ARIA = 'Steps shown';
export const TRAJ_CUM_TOGGLE = 'Cumulative line';
export const trajPeakLabel = (value: string) => `Peak ${value}`;
export const trajBandTurnTick = (n: number) => `T${n}`;
export const TRAJ_SEARCH_PREV = 'Previous match';
export const TRAJ_SEARCH_NEXT = 'Next match';
export const TRAJ_SPLITTER_ARIA = 'Resize the steps and detail cards';
export const TRAJ_COPY_JSON = 'Copy JSON';
export const trajJumpToTurn = (n: string | number) => `Go to turn ${n}`;
export const trajTurnChip = (n: string | number) => `Turn ${n}`;
export const TRAJ_WHOLE_NOTE = 'This run was opened from its outline, so most steps are not read yet. The transcript, the state and the document need all of them.';
export const TRAJ_WHOLE_READ = 'Read the whole run';
export const TRAJ_WHOLE_LOADING = 'Reading the whole run';
export const TRAJ_WHOLE_READ_FAILED = 'The whole run could not be read.';
export const TRAJ_COPIED_JSON = 'JSON copied.';
export const TRAJ_COPY_JSON_FAILED = 'Couldn\u2019t copy the JSON.';
export const TRAJ_TOKENS_PER_CALL = 'Tokens per call';
export const TRAJ_BAND_SLIDER_CALLS = 'Run timeline: tokens per call by step';
export const trajBandValueCall = (i: number, n: number, tokens: string, phase: string): string => `Step ${i} of ${n}, ${tokens} tokens in the call${phase ? `, ${phase}` : ''}`;
export const trajTokensInCall = (tokens: string): string => `${tokens} in the call`;
export const TRAJ_OPTIONS = 'Options';
export const trajReadoutStep = (step: number, turn: number | null): string => (turn === null ? `Step ${step}` : `Step ${step}, Turn ${turn}`);
export const trajCumTokens = (tokens: string): string => `${tokens} so far`;
export const TRAJ_MODEL_CALLS_HEAD = 'Model calls {count}';
export const trajContextInNode = (node: string): string => `Context in this call: ${node}`;
export const TRAJ_NO_MODEL_CALL = 'No model call';
export const TRAJ_OTHER_FIELDS = 'Other fields';
export const TRAJ_ESTIMATED_TOKENS = 'Estimated: the document records no token counts for this step, so the figure is worked out from the length of its text.';
export const TRAJ_ESTIMATED_SPLIT_LABEL = 'Split estimated';
export const TRAJ_ESTIMATED_SPLIT = 'Estimated: the document records the call\u2019s input and cached tokens but no split by part, so each part\u2019s share is worked out from the length of its text.';
export const trajShowEarlierCalls = (n: number): string => `Show ${n} earlier calls`;
export const trajShowLaterCalls = (n: number): string => `Show ${n} later calls`;
