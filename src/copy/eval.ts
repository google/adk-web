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

// Copy for Eval.

// The experiments list: one row per experiment, a folder of runs for one agent and one dataset.
export const ADK_EXPS_SEARCH = 'Search experiments';
export const ADK_EXPS_COL_EXPERIMENT = 'Experiment';
export const ADK_EXPS_COL_SCORE = 'Latest score';
export const ADK_EXPS_RUNNING_HELP = 'The latest run is still running; this score is from the latest finished run.';

// An experiment's runs: one table per dataset, under the header "Evaluation runs" (the page title names the experiment).
export const ADK_EXP_RUNS_TITLE = 'Evaluation runs';
export const ADK_EXP_COL_EXPERIMENT = 'Run';
export const ADK_EXP_COL_CANDIDATE = 'Candidate';
export const ADK_EXP_COL_EXPERIMENTS = 'Experiments';
export const ADK_EXP_DATASET_VERSION_CURRENT = 'Current ({version})';
export const ADK_EXP_EXPERIMENT_OPEN = 'Show only runs in {experiment}';
export const ADK_EXP_COMPARE_FILTERED = 'Compare these runs';
export const ADK_EXP_COMPARE_SAME_VERSION = 'Runs compare only on the same dataset version';
export const ADK_EXP_COL_SCORE = 'Score';
export const ADK_EXP_COL_VS_BEST = 'Vs best';
export const ADK_EXP_COL_ERRORS = 'Errors';
export const ADK_EXP_COL_COST = 'Cost / trial';
export const ADK_EXP_COL_TIME = 'Time / trial';
export const ADK_EXP_COL_TRIALS = 'Trials';
export const ADK_EXP_COL_STARTED = 'Started';
export const ADK_EXP_BASELINE = 'Baseline';
export const ADK_EXP_RUNNING = 'Running';
export const adkExpRunningProgress = (completed: number, scheduled: number, grading: boolean): string =>
  grading ? 'Running (grading)' : `Running (${completed}/${scheduled})`;
export const adkExpRunningDetail = (completed: number, scheduled: number, grading: boolean): string =>
  grading ? `Grading ${scheduled} ${scheduled === 1 ? 'trial' : 'trials'}` : `${completed} of ${scheduled} ${scheduled === 1 ? 'trial' : 'trials'} completed`;
export const ADK_EXP_STOPPED = 'Stopped';
export const ADK_EXP_STOPPED_HELP = 'The runner stopped writing this run before it finished.';
export const ADK_EXP_STOPPED_COUNTS = '{completed} completed, {errored} errored';
export const ADK_EXP_STOPPED_PENDING = '{pending} pending';
export const ADK_EXP_BEST = 'Best';
export const ADK_EXP_BEHIND_BEST_HELP = 'Behind the best run on this dataset';
export const ADK_EXP_COMPARE = 'Compare';
export const ADK_EXP_COMPARE_NEED_TWO = 'Check two or more runs to compare them';
export const ADK_EXP_COMPARE_SAME_DATASET = 'Runs compare only over the same dataset';
export const ADK_EXP_COMPARE_RUNNING = 'Wait for running evals to finish before comparing';
export const ADK_EXP_ERRORS_INFRA = '{count} infra';
export const ADK_EXP_ERRORS_JUDGE = '{count} judge';
export const adkExpJudgeErrorNote = (count: number): string =>
  count === 1
    ? '1 judge call failed during grading. Error rate counts agent errors only.'
    : `${count} judge calls failed during grading. Error rate counts agent errors only.`;
export const ADK_EXP_SOURCE_AGENTS_CLI = 'agents-cli';
export const ADK_EXP_INCOMPLETE = 'Incomplete';
export const ADK_EXP_INCOMPLETE_HELP = 'The converter could not read every trial of this run, so the scores cover part of it.';
export const ADK_EXP_TIMEOUT = 'Listing this agent’s eval runs took too long and the hub stopped waiting. Point the results location at a single Harbor job folder, then reload.';
export const ADK_EXP_READING = 'Reading eval runs. A large results location can take a few minutes.';
export const ADK_EXP_REFRESH_FAILED = 'Couldn’t refresh eval runs, so the list is from the last read: {message}';
export const ADK_EXP_LOAD_FAILED = 'Couldn’t read this agent’s eval runs: {message}';

// Search and filters over every run; the URL holds them.
export const ADK_EXP_SEARCH = 'Search runs';
export const ADK_EXP_FILTER_HARNESS = 'Harness';
export const ADK_EXP_FILTER_MODEL = 'Model';
export const ADK_EXP_FILTER_STATUS = 'Status';
export const ADK_EXP_STATUS_ERRORED = 'Errored';
export const ADK_EXP_STATUS_FINISHED = 'Finished';
export const ADK_EXP_STATUS_RUNNING = 'Running';
export const ADK_EXP_STATUS_STOPPED = 'Stopped';
export const ADK_EXP_STATUS_ERRORS = 'With errors';
export const ADK_EXP_FILTER_COUNT = '{shown} of {total} runs';
export const ADK_EXP_FILTER_NONE = 'No run matches these filters.';
// Numeric and date filters.
export const ADK_EXP_FILTER_TOKENS = 'Tokens / trial';
export const ADK_EXP_FILTER_LOWEST = 'Lowest {name}';
export const ADK_EXP_FILTER_HIGHEST = 'Highest {name}';
export const ADK_EXP_FILTER_FROM_DAY = 'Started on or after';
export const ADK_EXP_FILTER_TO_DAY = 'Started on or before';
export const ADK_EXP_FILTER_CLEAR = 'Clear these filters';
export const ADK_EXP_FILTER_MIN = 'Lowest';
export const ADK_EXP_FILTER_MAX = 'Highest';
export const ADK_EXP_FILTER_FROM = 'From';
export const ADK_EXP_FILTER_UNTIL = 'To';
/** A range header filter's pick in words: "0.8 to 1", "0.8 or more", "Up to 1". */
export const adkExpRangeWords = (min: string | null, max: string | null): string =>
  min !== null && max !== null ? `${min} to ${max}` : min !== null ? `${min} or more` : `Up to ${max ?? ''}`;
/** A start-day header filter's pick in words: "Nov 1 to Nov 9", "From Nov 1", "Until Nov 9". */
export const adkExpDaysWords = (from: string | null, to: string | null): string =>
  from !== null && to !== null ? `${from} to ${to}` : from !== null ? `From ${from}` : `Until ${to ?? ''}`;
// One case across runs, read on demand like Compare.
export const ADK_EXP_TASK_OPEN = 'This case across runs';
/** The case page's action that shows the trial's session, read only, in the Playground. */
export const ADK_EXP_CASE_OPEN_PLAYGROUND = 'Open in Playground';
export const ADK_EXP_TASK_TITLE = 'Case {name}';
export const ADK_EXP_TASK_SUMMARY = '{with} of {read} runs read ran this case, mean score {score}';
export const ADK_EXP_TASK_HELP = 'Each run’s trials are read when you open this view, {page} runs at a time, newest first, from the runs the list’s filters keep.';
export const ADK_EXP_TASK_READING = 'Reading {count} runs’ trials.';
export const ADK_EXP_TASK_READ_MORE = 'Read {count} more runs ({left} left)';
export const ADK_EXP_TASK_NONE = 'None of the runs read so far ran this case.';
export const ADK_EXP_TASK_FAILED = 'Couldn’t read some of the runs: {message}';
export const ADK_EXP_TASK_COL_RUN = 'Candidate';
export const ADK_EXP_TASK_COL_DATASET = 'Dataset';
export const ADK_EXP_TASK_COL_TRIALS = 'Trials';
export const ADK_EXP_TASK_OPEN_RUN = 'Open {name} at this case';
export const ADK_EXP_SHOW_MORE = 'Show more';
// The progress chart above the list: each finished run's score over time and the best so far.
export const ADK_EXP_CLIMB_TITLE = 'Score over time';
export const ADK_EXP_CLIMB_CAPTION = '{dataset}, {headline} ({count})';
export const ADK_EXP_CLIMB_TAKEAWAY = 'Best {score}, from {name}, {date}';
export const ADK_EXP_CLIMB_POINT = '{name}: {score}, {candidate} ({date})';
export const ADK_EXP_CLIMB_BEST = 'Best {score}';
export const ADK_EXP_CLIMB_CANDIDATE = 'Candidate';
export const ADK_EXP_CLIMB_ALL = 'All candidates';
export const adkExpClimbCount = (n: number) => (n === 1 ? '1 run' : `${n} runs`);
export const ADK_EXP_CLIMB_ARIA = 'Each finished run’s {headline} over time, with the best so far. Arrow keys move between runs; Enter opens one.';
export const ADK_EXP_CLIMB_ONE_RUN = '1 completed run on this dataset. Run another eval to track trends over time.';
export const ADK_EXP_CLIMB_NO_SCORED = 'Trends appear after 2 completed runs.';
export const ADK_EXP_CLIMB_FILTERED_PRELIMINARY = 'Fewer than 2 runs match the current filters.';
export const ADK_EXP_LOADING_TRIALS = 'Reading this run’s trials.';
export const ADK_EXP_TRIALS_FAILED = 'Couldn’t read this run’s trials: {message}';
export const ADK_EXP_PEEK_TRAJECTORY_LOADING = 'Reading the trajectory.';
export const ADK_EXP_PEEK_TRAJECTORY_FAILED = 'Couldn’t read the trajectory: {message}';
export const ADK_EXP_PEEK_TRAJECTORY_NONE = 'This trial has no trajectory.';
export const ADK_EXP_PEEK_TRAJECTORY_AGENT_ERROR = 'No trajectory recorded: the agent errored before responding.';
export const ADK_EXP_PEEK_TRAJECTORY_FROM_LOG = 'Converted from the agent’s event log.';
export const ADK_EXP_PEEK_LANGFUSE = 'Langfuse trace {id}';
export const ADK_EXP_PEEK_ERROR = 'Error';

// The results page: one run or several.
export const ADK_EXP_COMPARE_TITLE = 'Compare runs';
export const ADK_EXP_HEADLINE = 'Sort and chart by';
export const ADK_EXP_HEADLINE_PREFIX = 'Score:';
export const ADK_EXP_NOT_SCORED_ON = 'Not scored on {metric}';
export const ADK_EXP_COL_METRIC_META = 'Eval metric';
export const ADK_EXP_COL_HEADLINE_META = '{metric} (headline)';
export const ADK_EXP_CHIPS_LABEL = 'Runs in this view';
export const ADK_EXP_CHIP_EXPERIMENT = 'Run';
export const ADK_EXP_CHIP_BASELINE = 'Baseline';
export const ADK_EXP_CHIP_REFERENCE = 'Reference';
export const ADK_EXP_CHIPS_COMPARE = 'Compare';
export const ADK_EXP_CHANGE_BASELINE = 'Change the baseline';
export const ADK_EXP_SET_BASELINE = 'Set as baseline';
export const ADK_EXP_SET_BASELINE_ARIA = 'Set as baseline: {name}';
export const ADK_EXP_REMOVE = 'Remove {name} from the comparison';
export const ADK_EXP_REMOVED_TOAST = 'Removed {name}.';
export const ADK_EXP_UNDO_ACTION = 'Undo';
export const ADK_EXP_ADD = 'Add run';
export const ADK_EXP_ADD_NONE = 'Every run of this dataset is already here';

// The summary.
export const ADK_EXP_SUMMARY = 'Summary';
export const ADK_EXP_CASES_MOVED = '{worse} worse, {better} better';
export const ADK_EXP_ROW_COST = 'Cost per completed trial';
export const ADK_EXP_ROW_TIME = 'Time per completed trial';
export const ADK_EXP_ROW_ERRORS = 'Errors';
export const ADK_EXP_NOISE_SIGNIFICANT = 'Significant';
export const ADK_EXP_NOISE_WITHIN = 'Within noise';
export const ADK_EXP_NOISE_NONE = 'No shared cases';
export const ADK_EXP_NOISE_HELP =
  'p {p}: a stratified permutation test over the cases both runs scored (20,000 shuffles, seed 0). Below 0.05 is beyond noise.';
export const ADK_EXP_NOISE_CI = '95% t-interval of per-case changes: {parts}.';
export const ADK_EXP_NOISE_CI_SCORE = 'score';
export const ADK_EXP_NOISE_CI_COST = 'cost';
export const ADK_EXP_NOISE_CI_PART = '{name} {lo} to {hi}';
export const ADK_EXP_NOISE_CI_JOIN = ', ';
export const ADK_EXP_TOKENS_CACHED = '{pct}% of input cached';
export const ADK_EXP_COST_SPLIT = 'Uncached input {uncached}, cached input {cached}, output {output}';
export const ADK_EXP_COST_SPLIT_UNCACHED = 'Uncached input {value}';
export const ADK_EXP_COST_SPLIT_CACHED = 'cached input {value}';
export const ADK_EXP_COST_SPLIT_OUTPUT = 'output {value}';
export const ADK_EXP_COST_SPLIT_PART_JOIN = ', ';
export const ADK_EXP_COST_SPLIT_ESTIMATE = 'List-price estimate {total}; recorded {recorded}';
export const ADK_EXP_CALLS = '{calls} calls: {prompt} prompt, {output} output per call';
export const ADK_EXP_CALLS_ONE = '1 call: {prompt} prompt, {output} output per call';
export const ADK_EXP_COST_SPLIT_UNRECORDED = 'List-price estimate, no recorded cost';
export const ADK_EXP_CALLS_THINKING = ' ({thinking} thinking)';
export const ADK_EXP_ROW_CALLS = 'Calls / trial';
export const ADK_EXP_ROW_COST_SPLIT = 'Cost split / trial';
export const ADK_EXP_DELTA_HELP = 'Mean change over the {count} cases both scored';
export const ADK_EXP_SCORE_DETAIL = 'Mean over {count} cases';
export const ADK_EXP_TILE_ERRORS_DETAIL = '{agent} agent, {infra} infra';
export const ADK_EXP_TILE_ERRORS_DETAIL_JUDGE = '{agent} agent, {infra} infra, {judge} judge';
export const ADK_EXP_TILE_COST = 'Cost per completed trial';
export const ADK_EXP_TILE_TIME = 'Agent time per completed trial';
export const ADK_EXP_TILE_TOTAL = '{value} total';
export const ADK_EXP_TILE_TRIALS = 'Trials scored';
export const ADK_EXP_TILE_OF = '{n} of {total}';
export const ADK_EXP_VS_PREVIOUS = 'vs previous run ({name})';
export const ADK_EXP_VS_PREVIOUS_SHARED = 'vs previous run ({name}), {shared}';
export const ADK_EXP_VS_PREVIOUS_UNPAIRED = 'vs previous run ({name}, difference of means)';
export const adkExpOnSharedCases = (count: number) => (count === 1 ? 'on 1 shared case' : `on ${count} shared cases`);
export const ADK_EXP_CASES_ERRORED_IN = '{count} errored in {letter}';
export const ADK_EXP_CASES_ERRORED_BOTH = '{count} errored in both';
export const ADK_EXP_NO_PREVIOUS = 'No earlier run of this harness on this dataset';
export const ADK_EXP_NOT_IN_PREVIOUS = 'Not measured in previous run';
/** Shown on single-run metric cards when earlier runs exist on the dataset only with a different dataset version. */
export const ADK_EXP_DATASET_CHANGED = 'Dataset changed';
/** Labeled inline error counts for case rows in Run detail and Compare (never bare numbers). */
export const ADK_EXP_CASE_ERROR_ONE = '1 error';
export const ADK_EXP_CASE_ERROR_MANY = '{count} errors';
export const ADK_EXP_CASE_ERROR_INFRA_ONE = '1 infra error';
export const ADK_EXP_CASE_ERROR_INFRA_MANY = '{count} infra errors';
/** Run verdict labels (from wire `run.verdict`: `PASS`, `FAIL`, `INCONCLUSIVE`). */
export const ADK_EXP_VERDICT_PASS = 'Pass';
export const ADK_EXP_VERDICT_FAIL = 'Fail';
export const ADK_EXP_VERDICT_INCONCLUSIVE = 'Inconclusive';
export const ADK_EXP_VERDICT_CASES_FAILED = '{failed} of {total} cases failed';
export const ADK_EXP_VERDICT_TRIALS_FAILED = '{failed} of {total} trials failed';
/** Shown on a case row in Run detail when the case failed one or more gated metrics. */
export const ADK_EXP_CASE_FAILED_METRIC = 'Failed {metrics}';

// The cases table.
export const ADK_EXP_CASES = 'Cases';
export const ADK_EXP_COL_CASE = 'Case';
export const ADK_EXP_FILTER_REGRESSIONS = '{count} worse';
export const ADK_EXP_FILTER_IMPROVEMENTS = '{count} better';
export const ADK_EXP_FILTER_ERRORS = '{count} with errors';
export const ADK_EXP_SPREAD = 'Within the trials’ spread, {min} to {max} (n={n})';
export const ADK_EXP_RANGE = '{n} trials from {min} to {max}, mean {mean}';
export const ADK_EXP_NO_TRIAL = 'No trial';
export const ADK_EXP_CASES_NONE = 'No cases match this filter.';
export const ADK_EXP_CELL_FIGS = '{cost}, {time}';

// The configuration that differs.
export const ADK_EXP_CONFIG = 'Configuration';
export const ADK_EXP_CONFIG_CAPTION = '{changed} changed, {same} same';
export const ADK_EXP_CONFIG_DEF_INCOMPARABLE = 'Definition versions are not comparable (different definition scope).';
export const ADK_EXP_CONFIG_SAME = 'These runs share one configuration: the difference is the model’s own variation.';
export const ADK_EXP_CONFIG_OPAQUE_GENERIC = 'Agent code or definition changed. Detailed diff is unavailable for this run.';
export const ADK_EXP_CONFIG_OPAQUE_DIR = 'Agent code or definition changed in {dir}. Detailed diff is unavailable for this run.';
export const adkExpConfigOpaqueDirFiles = (dir: string, count: number): string =>
  count === 1
    ? `Agent code or definition changed in ${dir} (1 file). Detailed diff is unavailable for this run.`
    : `Agent code or definition changed in ${dir} (${count} files). Detailed diff is unavailable for this run.`;
export const ADK_EXP_CONFIG_SETTING = 'Setting';
export const ADK_EXP_NOT_SET = 'not set';
export const ADK_EXP_UNCHANGED = 'same';
export const ADK_EXP_SETTING_AGENT = 'Agent';
export const ADK_EXP_SETTING_MODEL = 'Model';
export const ADK_EXP_SETTING_CONFIGURED_MODEL = 'Configured model';
export const ADK_EXP_SETTING_INSTRUCTIONS = 'Instructions';
export const ADK_EXP_SETTING_INSTRUCTIONS_AGENT = 'Instructions ({agent})';
export const ADK_EXP_SETTING_TOOLS = 'Tools';
export const ADK_EXP_SETTING_SUB_AGENTS = 'Sub-agents';
export const ADK_EXP_SETTING_MCP_SERVERS = 'MCP servers';
export const ADK_EXP_SETTING_ENV = 'Environment variables';
export const ADK_EXP_SETTING_REVISION = 'Code revision';
export const ADK_EXP_SETTING_CHANGED_FILES = 'Modified files';
export const ADK_EXP_DIFF_SHOW_FULL = 'Show full diff';
export const ADK_EXP_DIFF_SHOW_LESS = 'Show less';
export const ADK_EXP_COMPARE_COMMITS = 'Compare commits';
export const ADK_EXP_FACT_DEFINITION = 'Definition';
export const ADK_EXP_FACT_DEFINITION_SCOPE = '{sources} ({count} files)';
export const ADK_EXP_FACT_DEFINITION_SCOPE_ONE = '{sources} (1 file)';

// Compare: the Summary card, then one connected column per run on the wave band.
export const ADK_EXP_RUNS_LABEL = 'Runs side by side';
export const ADK_EXP_GLANCE = 'Every metric, run against run';
export const ADK_EXP_GLANCE_ROW = '{metric}: {values}';
export const ADK_EXP_GLANCE_PAIR = '{a} \u2192 {b}';
export const ADK_EXP_GLANCE_THRESHOLD = 'Pass bar';
export const ADK_EXP_VERDICT_NONE = '{run} and {base} share no scored case on {metric}.';
export const ADK_EXP_PANE_METRICS = 'Metrics';
export const ADK_EXP_FACT_RUN = 'Run';
export const ADK_EXP_FACT_TRIAL = 'Trial';
export const ADK_EXP_FACT_COST = 'Cost';
export const ADK_EXP_FACT_MEAN = 'Mean ({metric})';
export const ADK_EXP_FACT_HARNESS = 'Harness';
export const ADK_EXP_FACT_MODEL = 'Model';
export const ADK_EXP_FACT_REVISION = 'Revision';
export const ADK_EXP_FACT_REVISION_ON = '{commit} on {branch}';
export const ADK_EXP_FACT_REVISION_DIRTY = '{revision}, with uncommitted changes';
export const ADK_EXP_FACT_DATASET_VERSION = '{dataset} (version {version})';
export const ADK_EXP_FACT_ENGINE = '{source} {version}';
/** A run an extension read (`source`) that another engine scored, such as Harbor runs of an AX fleet. */
export const ADK_EXP_FACT_SOURCE_ENGINE = '{source} ({engine} {version})';
export const ADK_EXP_FACT_DURATION = 'Duration';
export const ADK_EXP_FACT_LOCATION = 'Location';
export const ADK_EXP_FACT_LINKS = 'Links';
export const ADK_EXP_FACT_LABELS = 'Labels';
export const ADK_EXP_LABEL_PAIR = '{key}: {value}';
export const ADK_EXP_ROW_TOKENS = 'Tokens per completed trial';
export const ADK_EXP_ROW_TOKENS_DETAIL = '{input} in, {output} out';
export const ADK_EXP_ROW_PASSED = 'Cases passed';
export const ADK_EXP_ROW_TRIALS_PASSED = 'Trials passed';
export const adkExpCasesTimesTrials = (cases: number, trials: number): string =>
  `${cases === 1 ? '1 case' : `${cases} cases`} \u00d7 ${trials}`;
export const ADK_EXP_METRIC_BAR = '{share} pass (bar {threshold})';
export const ADK_EXP_METRIC_THRESHOLD = '{share} passed, threshold {threshold}';
export const ADK_EXP_METRIC_THRESHOLD_ONLY = 'Threshold {threshold}';
export const ADK_EXP_SORT_BY_METRIC = 'Sort cases by this metric';
export const ADK_EXP_CASE_SHOW_NOTE = 'Show note';
export const ADK_EXP_CASE_HIDE_NOTE = 'Hide note';
export const ADK_EXP_VS_BASE = '{change} vs {letter}';
export const ADK_EXP_BETTER = 'Better';
export const ADK_EXP_GROUP_ERRORED_IN = 'Errored in {letter}';
export const ADK_EXP_GROUP_ERRORED_BOTH = 'Errored in both';
export const ADK_EXP_GROUP_ERRORED_PAIR = 'Errored in {base} and {letter}';
export const ADK_EXP_GROUP_ERRORED_ALL = 'Errored in every run';
export const ADK_EXP_GROUP_WORSE = 'Worse in {letter}';
export const ADK_EXP_GROUP_BETTER = 'Better in {letter}';
export const ADK_EXP_GROUP_SAME = 'Same score';
export const ADK_EXP_GROUP_BOTH_FAIL = 'Failed in both';
export const ADK_EXP_GROUP_BOTH_PASS = 'Passed in both';
export const ADK_EXP_GROUP_ALL_FAIL = 'Failed in every run';
export const ADK_EXP_GROUP_ALL_PASS = 'Passed in every run';
export const ADK_EXP_GROUP_MISSING = 'Not in every run';
export const ADK_EXP_CASE_OPEN = '{name}: {scores}';
export const ADK_EXP_NOW_BASELINE = '{name} is the baseline now.';
export const ADK_EXP_SWAP = 'Swap the runs';

// The peek drawer: one case across the runs.
export const ADK_EXP_PEEK_PREV = 'Previous case (K)';
export const ADK_EXP_PEEK_NEXT = 'Next case (J)';
export const ADK_EXP_PEEK_INPUT = 'Input';
export const ADK_EXP_PEEK_NO_TRIAL = 'This run has no trial of the case.';
export const ADK_EXP_PEEK_TRIAL = 'Trial {id}';
export const ADK_EXP_PEEK_TRIAL_OF = '{n} of {total}';
export const ADK_EXP_PEEK_PREV_TRIAL = 'Previous trial';
export const ADK_EXP_PEEK_NEXT_TRIAL = 'Next trial';
export const ADK_EXP_PEEK_CRITERIA = 'Metrics';
export const ADK_EXP_PEEK_CRITERIA_TRIAL = 'Trial {n} metrics';
export const ADK_EXP_CASE_RUNS_LABEL = 'Compared runs';
export const ADK_EXP_CASE_MEAN_OF = 'mean of {n} trials';
export const ADK_EXP_PEEK_NO_SCORES = 'No metric scored this trial.';
/** Under a metric row on the case page: whether the score met its pass bar, as the grader decided. */
export const ADK_EXP_PEEK_BAR_MISSED = 'Misses the pass bar of {threshold}';
export const ADK_EXP_PEEK_BAR_MET = 'Meets the pass bar of {threshold}';
export const ADK_EXP_PEEK_BAR_MISSED_PLAIN = 'Misses its pass bar';
export const ADK_EXP_PEEK_BAR_MET_PLAIN = 'Meets its pass bar';
export const ADK_EXP_PEEK_TRIAL_FAILED = 'Trial failed';
export const ADK_EXP_PEEK_TRIAL_PASSED = 'Trial passed';
export const ADK_EXP_PEEK_OUTPUT = 'Final message';
export const ADK_EXP_PEEK_NO_OUTPUT = 'The trace has no final agent message.';
export const ADK_EXP_PEEK_TRAJECTORY = 'Trajectory';
/** A criterion chip's verdict, spoken for a score of 1 or 0 (the glyph is hidden from readers). */
export const ADK_EXP_PEEK_FIGS = '{cost}, {time} per completed trial';
export const ADK_EXP_KIND_AGENT = 'Agent error';
export const ADK_EXP_KIND_INFRA = 'Infrastructure error';
export const ADK_EXP_KIND_EXCLUDED = 'Excluded';

// ── Eval UX v2: Key metrics, Spot, Get-started, and All-agents views ─────────
export const ACC_EVAL_KM_TITLE = 'Key metrics';
export const ACC_EVAL_KM_NOTE_LATEST = 'Latest run: {name}';
export const ACC_EVAL_KM_SCORE = 'Score';
export const ACC_EVAL_KM_COST = 'Cost per completed trial';
export const ACC_EVAL_KM_DURATION = 'Time per completed trial';
export const ACC_EVAL_KM_ERRORS = 'Errors';
export const ACC_EVAL_KM_VS_BASELINE = 'vs {name}';
export const ACC_EVAL_KM_BASELINE_ROW = 'Previous run ({name})';
export const ACC_EVAL_KM_RUN_ROW = 'Latest run';
export const ACC_EVAL_KM_DATASET_ROW = 'Dataset';
export const ACC_EVAL_KM_CHANGE_UP = 'Up {amount} vs {basis}';
export const ACC_EVAL_KM_CHANGE_DOWN = 'Down {amount} vs {basis}';
export const ACC_EVAL_KM_CHANGE_FLAT = 'No change vs {basis}';
export const ACC_EVAL_KM_NOT_MEASURED = 'Not measured';
export const ACC_EVAL_METRIC_SCALE_LINE = 'Scale: {min} to {max}';

export const ACC_EVAL_START_TITLE = 'Run your first evaluation';
export const ACC_EVAL_START_BODY =
  'Run an evaluation with Agents CLI to score your agent.';
export const ACC_EVAL_START_CMD_RUN = 'agents-cli eval run';

export const ACC_DATASETS_START_TITLE = 'Create your first eval dataset';
export const ACC_DATASETS_START_BODY =
  'Add a JSON or .evalset.json dataset file in an agent repo, then inspect datasets with Agents CLI.';
export const ACC_DATASETS_AGENT_EMPTY_BODY =
  'Add a JSON or .evalset.json dataset file in this agent repo, then inspect it with Agents CLI.';
export const ACC_DATASETS_START_CMD_LIST = 'agents-cli eval dataset list';

/** The all-agents Evaluations table lists only agents with an eval run or gate: the Key metrics card's words. */
export const ACC_EVAL_ALL_SECTION = 'Agents with evals';
export const ACC_EVAL_RANGE_24H = 'Last 24h';
export const ACC_EVAL_RANGE_7D = 'Last 7 days';
export const ACC_EVAL_RANGE_30D = 'Last 30 days';
export const ACC_EVAL_ALL_SEARCH = 'Search';
export const ACC_EVAL_ALL_COL_AGENT = 'Agent';
export const ACC_EVAL_ALL_COL_TARGET = 'Dataset';
export const ACC_EVAL_ALL_COL_ENV = 'Env';
export const ACC_EVAL_ALL_COL_SCORE = 'Score';
export const ACC_EVAL_ALL_COL_BASELINE = 'Baseline';
export const ACC_EVAL_ALL_COL_STATUS = 'Status';
/**
 * The one set of eval verdict words: Evaluations, Datasets and Manager's Eval results
 * say these, and each Status filter lists them. Home's agents table says "Eval regressed" and "Eval failing" for the same
 * verdicts. Never "Needs attention" or "Below gate": a failed gate is Failing.
 */
export const ACC_EVAL_VERDICT_REGRESSED = 'Regressed';
export const ACC_EVAL_VERDICT_FAILING = 'Failing';
export const ACC_EVAL_VERDICT_PASSING = 'Passing';
export const ACC_EVAL_VERDICT_NEVER_RUN = 'Never run';
/** The Evaluations key metric that counts both verdicts under the bar; its drill checks both in the Status filter. */
export const ACC_EVAL_KPI_REGRESSED_OR_FAILING = 'Regressed or failing';
/** Why a verdict is what it is, in the Status cell's hover: the same facts Home's Status hover states. */
export const accEvalVerdictFell = (from: string, to: string): string => `Pass rate fell from ${from} to ${to} against its baseline`;
export const accEvalVerdictRose = (from: string, to: string): string => `Score rose from ${from} to ${to} against its baseline`;
export const accEvalVerdictAllErrored = (count: number): string =>
  count === 1 ? 'Agent errored on 1 trial' : `Agent errored on all ${count} trials`;
export const accEvalVerdictUnderBar = (
  passed: number,
  total: number,
  cases?: number | null,
  trialsPerCase?: number | null,
): string => {
  if (total <= 0) return 'Latest eval is under its bar';
  const multi = (typeof trialsPerCase === 'number' && trialsPerCase > 1) || (typeof cases === 'number' && total > cases);
  if (!multi) return `Latest eval passed ${passed} of ${total} cases, under its bar`;
  if (typeof cases === 'number' && typeof trialsPerCase === 'number' && trialsPerCase > 1) {
    const caseWord = cases === 1 ? '1 case' : `${cases} cases`;
    return `Latest eval passed ${passed} of ${total} trials (${caseWord} \u00d7 ${trialsPerCase}), under its bar`;
  }
  return `Latest eval passed ${passed} of ${total} trials, under its bar`;
};
export const ACC_EVAL_ALL_SHOW_MORE = 'Show more';
export const ACC_EVAL_ALL_NO_MATCH = 'No agents match these filters.';
export const ACC_EVAL_ALL_OPEN_ARIA = 'Open eval runs for {agent}';
export const ACC_EVAL_ALL_LOADING = 'Loading evaluations across agents';

export const ACC_DATASETS_ALL_SECTION = 'Datasets across agents';
export const ACC_DATASETS_ALL_SEARCH = 'Search';
export const ACC_DATASETS_ALL_COL_AGENT = 'Agent';
export const ACC_DATASETS_ALL_COL_DATASET = 'Dataset';
export const ACC_DATASETS_ALL_COL_ENV = 'Env';
export const ACC_DATASETS_ALL_COL_CASES = 'Cases';
export const ACC_DATASETS_ALL_COL_LAST_RUN = 'Last run';
export const ACC_DATASETS_ALL_COL_STATUS = 'Status';
export const ACC_DATASETS_ALL_NONE_YET = 'No dataset yet';
export const ACC_DATASETS_ALL_NO_MATCH = 'No datasets match these filters.';
export const ACC_DATASETS_ALL_OPEN_ARIA = 'Open datasets for {agent}';
export const ACC_DATASETS_ALL_LOADING = 'Loading datasets across agents';

// ── Datasets directory and detail (`datasets/DatasetsView.tsx`, `DatasetDetail.tsx`) ──
export const ACC_DS_OPEN_ARIA = 'Open {name}';
export const ACC_DS_DIR_SEARCH = 'Search datasets';
export const ACC_DS_DIR_NO_MATCH = 'No datasets match these filters.';
export const ACC_DS_COL_ID = 'ID';
export const ACC_DS_COL_RUNS = 'Runs';
export const accDsViewRunsInEvals = (count: number): string =>
  count === 1 ? 'View 1 run in Evaluations' : `View ${count} runs in Evaluations`;
export const ACC_DS_FACT_FORMAT = 'Format';
export const ACC_DS_FACT_VERSION = 'Version';
export const ACC_DS_FACT_LATEST = 'Latest';
export const ACC_DS_FACT_UPDATED = 'Updated';
export const ACC_DS_FACT_FILE = 'File';
export const ACC_DS_SECTION_CASES = 'Cases';
export const ACC_DS_LOAD_FAILED = 'Couldn’t read this dataset: {message}';
export const ACC_DS_COL_TASK = 'Task';
export const ACC_DS_COL_TOOLS = 'Expected tools';
export const ACC_DS_COL_REFERENCE = 'Reference';
export const ACC_DS_COL_RUBRICS = 'Rubrics';
export const ACC_DS_COL_TURNS = 'Turns';
export const ACC_DS_COL_SPLIT = 'Split';
export const ACC_DS_COL_TAGS = 'Tags';
export const ACC_DS_COL_LATEST = 'Latest eval';
export const ACC_DS_TURNS = '{count} turns';
export const accDsRubricCount = (count: number): string => (count === 1 ? '1 rubric' : `${count} rubrics`);
export const ACC_DS_NO_MESSAGE = 'No message';
export const ACC_DS_CASES_SEARCH = 'Search cases';
export const accDsCasesCount = (count: number): string => (count === 1 ? '1 case' : `${count} cases`);
export const ACC_DS_CASES_NO_MATCH = 'No cases match these filters.';
export const ACC_DS_CASES_EMPTY_TITLE = 'No cases yet';
export const ACC_DS_CASES_EMPTY_BODY =
  'Add cases to this dataset file in the agent repo, then inspect datasets with Agents CLI.';
export const ACC_DS_CASES_CMD = 'agents-cli eval dataset list';
export const ACC_DS_CASE_EXPAND_ARIA = 'Show case {name}';
export const ACC_DS_CASE_COLLAPSE_ARIA = 'Hide case {name}';
export const ACC_DS_CASE_VIEW_FORMATTED = 'Formatted';
export const ACC_DS_CASE_VIEW_JSON = 'JSON';
export const ACC_DS_CASE_CONVERSATION = 'Conversation';
export const ACC_DS_CASE_TURN = 'Turn {n}';
export const ACC_DS_CASE_PROMPT = 'User prompt';
export const ACC_DS_CASE_EXPECTED_TOOLS = 'Expected tool calls';
export const ACC_DS_CASE_REFERENCE = 'Reference response';
export const ACC_DS_CASE_RUBRICS = 'Rubrics';
export const ACC_DS_CASE_EXPECTED_FINAL_STATE = 'Expected final state';
export const ACC_DS_CASE_DETAILS = 'Details';
export const ACC_DS_CASE_ADDITIONAL_METADATA = 'Case metadata';
export const ACC_DS_CASE_VERSION = 'Case version';
export const ACC_DS_CASE_TAGS = 'Tags';
export const ACC_DS_CASE_SPLIT = 'Split';
export const ACC_DS_CASE_SOURCE = 'Source';
export const ACC_DS_CASE_STATE = 'Initial session state';
export const ACC_DS_CASE_SCENARIO = 'User scenario';
export const ACC_DS_CASE_VIEW_EVALS = 'View in Evaluations';
// ─── Run eval from ACC: the New eval run dialog over `agents-cli eval run` ──────────
export const ACC_EVAL_RUN_ACTION = 'Run eval';
export const ACC_EVAL_RUN_DIALOG_TITLE = 'New eval run';
export const ACC_EVAL_RUN_DIALOG_LEAD = 'Runs agents-cli eval run in your repo. It keeps going if you close the page.';
export const ACC_EVAL_RUN_DATASET = 'Dataset';
export const accEvalRunDatasetOption = (name: string, cases: number): string =>
  `${name} (${cases === 1 ? '1 case' : `${cases} cases`})`;
export const ACC_EVAL_RUN_METRICS = 'Metrics';
export const accEvalRunMetricsSelected = (selected: number) => `${selected} selected`;
export const ACC_EVAL_RUN_METRIC_NEEDED = 'Pick at least one metric.';
export const ACC_EVAL_RUN_METRIC_HELP = 'Scores each case with {name}.';
export const ACC_EVAL_RUN_METRIC_LAST_BAR = 'Its last run on this dataset passed at {value} or higher.';
export const ACC_EVAL_RUN_METRIC_LAST_BAR_LOWER = 'Its last run on this dataset passed at {value} or lower.';
export const ACC_EVAL_RUN_METRIC_CONFIG_BAR = 'Pass bar from eval config: {value} or higher.';
export const ACC_EVAL_RUN_METRIC_CONFIG_BAR_LOWER = 'Pass bar from eval config: {value} or lower.';
export const ACC_EVAL_RUN_METRIC_NO_BAR = 'No pass bar unless you set one in eval config.';
export const ACC_EVAL_RUN_AT_LEAST = '≥';
export const ACC_EVAL_RUN_EXEC_CUSTOM = 'Custom';
export const ACC_EVAL_RUN_EXEC_LOCAL = 'Local';
export const ACC_EVAL_RUN_EXEC_VERTEX = 'Vertex';
export const ACC_EVAL_RUN_CONFIG_SOURCE = 'Eval config';
export const ACC_EVAL_RUN_GROUP_CONFIG = 'Project config';
export const ACC_EVAL_RUN_GROUP_LOCAL = 'Local';
export const ACC_EVAL_RUN_GROUP_VERTEX = 'Vertex';
export const ACC_EVAL_RUN_SCALE_TIP = 'Scale: {min} to {max}.';
export const ACC_EVAL_RUN_TRIALS = 'Trials per case';
export const ACC_EVAL_RUN_TRIALS_HELP = 'Number of times to run each case (passes --trials N when above 1).';
export const ACC_EVAL_RUN_TRIALS_ERROR = 'Enter a whole number of 1 or more.';
export const ACC_EVAL_RUN_EXPERIMENT = 'Experiment';
export const ACC_EVAL_RUN_EXPERIMENT_HELP = 'Adds this run to a saved experiment on this dataset (passes --experiment ID).';
export const ACC_EVAL_RUN_EXPERIMENT_NONE = 'None';
export const ACC_EVAL_RUN_EXPERIMENT_NEW = 'New experiment';
export const ACC_EVAL_RUN_EXPERIMENT_NEW_LABEL = 'New experiment ID';
export const ACC_EVAL_RUN_EXPERIMENT_NEW_PLACEHOLDER = 'For example, prompt-v12';
export const ACC_EVAL_RUN_EXPERIMENT_NEW_HELP = 'Lowercase letters, digits, and single hyphens between them (up to 64 characters).';
export const ACC_EVAL_RUN_EXPERIMENT_NEW_ERROR = 'Use 1 to 64 lowercase letters, digits, or single hyphens between them.';
export const ACC_EVAL_RUN_EXPERIMENT_NEW_TAKEN = 'An experiment with this ID already exists.';
export const ACC_EVAL_RUN_EXPERIMENT_TAG = 'Experiment: {name}';
export const ACC_EVAL_RUN_THRESHOLD_HELP = 'The bar from the eval config, as its last run on this dataset held it. Change it in the config.';
export const ACC_EVAL_RUN_COMMAND = 'Command';
export const ACC_EVAL_RUN_START = 'Run';
export const ACC_EVAL_RUN_READING = 'Reading datasets and metrics…';
export const ACC_EVAL_RUN_NO_DATASETS = 'This agent has no dataset to run yet. Add a JSON or .evalset.json dataset file in the agent repo.';
export const ACC_EVAL_RUN_METRICS_FAILED = 'Couldn’t read the metric list: {message}';
export const ACC_EVAL_RUN_DATASETS_FAILED = 'Couldn’t read the datasets: {message}';
export const ACC_EVAL_RUN_START_FAILED = 'Couldn’t start the run: {message}';
export const ACC_EVAL_RUN_STARTING = 'Starting the eval run…';
export const ACC_EVAL_RUN_RUNNING = 'Eval run in progress';
export const ACC_EVAL_RUN_PHASE_GENERATE = 'Step 1 of 2: running cases';
export const ACC_EVAL_RUN_PHASE_GRADE = 'Step 2 of 2: grading';
export const ACC_EVAL_RUN_CANCEL = 'Cancel run';
export const ACC_EVAL_RUN_CANCELLING = 'Canceling…';
export const ACC_EVAL_RUN_DONE = 'Eval run finished: {passed} of {total} cases passed';
export const accEvalRunDoneTrials = (
  passed: number,
  total: number,
  cases?: number | null,
  trialsPerCase?: number | null,
): string => {
  if (typeof cases === 'number' && typeof trialsPerCase === 'number' && trialsPerCase > 1) {
    const caseWord = cases === 1 ? '1 case' : `${cases} cases`;
    return `Eval run finished: ${passed} of ${total} trials passed (${caseWord} \u00d7 ${trialsPerCase})`;
  }
  return `Eval run finished: ${passed} of ${total} trials passed`;
};
export const ACC_EVAL_RUN_DONE_PLAIN = 'Eval run finished';
export const ACC_EVAL_RUN_INCONCLUSIVE = 'Eval run inconclusive';
export const accEvalRunInconclusiveErrors = (errors: number): string =>
  errors === 1 ? 'Eval run inconclusive (1 judge error)' : `Eval run inconclusive (${errors} judge errors)`;
export const ACC_EVAL_RUN_FAILED = 'Eval run failed: {message}';
export const ACC_EVAL_RUN_FAILED_PLAIN = 'Eval run failed';
export const ACC_EVAL_RUN_CANCELLED = 'Evaluation run canceled';
export const ACC_EVAL_RUN_INTERRUPTED = 'Eval run interrupted: the stream closed before the run finished. Check the runs list for its final state.';
export const ACC_EVAL_RUN_INTERRUPTED_ERROR = 'Eval run interrupted: {message}';
export const ACC_EVAL_RUN_OPEN = 'Open run';
export const ACC_EVAL_RUN_DISMISS = 'Dismiss';
export const ACC_EVAL_RUN_OFF_MANAGER = 'Read-only mode is on. Turn off read-only to run an eval.';
export const ACC_EVAL_RUN_OFF_TEAM = 'The team instance runs no evals. Run agents-cli eval run in your repo.';
export const ACC_EVAL_RUN_OFF_NO_REPO = 'Runs need the agent’s repo on this machine. Run agents-cli eval run where it lives.';
export const accEvalRunOffExtension = (extension: string) =>
  `${extension} runs this agent, not a repo on this machine, so its evals can’t start here.`;
export const ACC_EVAL_RUN_OFF_RUNNING = 'An eval run is already going for this agent.';
// ── Every metric on the run page, a verdict per metric in Compare ──
/** The run page's Error rate card: crashed trials over the trials that count. */
export const ADK_EXP_TILE_ERROR_RATE = 'Error rate';
/** What a metric is, under its card's figure. */
export const ADK_EXP_METRIC_KIND_LLM_JUDGE = 'LLM judge';
export const ADK_EXP_METRIC_KIND_CODE = 'Code';
export const ADK_EXP_METRIC_KIND_CUSTOM = 'Custom';
export const ADK_EXP_METRIC_JUDGE = 'judge {model}';
export const ADK_EXP_METRIC_HIGHER = 'Higher is better';
export const ADK_EXP_METRIC_LOWER = 'Lower is better';
/** Compare's verdict, one statement per metric both runs scored (`compareRuns`). */
export const ADK_EXP_VERDICT_WORD_BETTER = 'better';
export const ADK_EXP_VERDICT_WORD_WORSE = 'worse';
export const ADK_EXP_VERDICT_WORD_SAME = 'same';
export const ADK_EXP_VERDICT_WORD_UNCLEAR = 'no clear change';
export const ADK_EXP_COMPARE_AGENT_ERRORS = 'Agent errors';
export const ADK_EXP_VERDICT_METRIC = '{metric} {verdict} ({delta})';
export const ADK_EXP_VERDICT_RUN = '{run} against {base}: {metrics}.';
export const ADK_EXP_VERDICT_CASES = 'Cases on {metric}: {moved}.';
export const ADK_EXP_VERDICT_MULTI_LEAD = '{leader} leads on {metric} at {score} ({delta} vs {base}); {summary}.';
export const ADK_EXP_VERDICT_MULTI_LEAD_BASE = '{leader} leads on {metric} at {score}; {summary}.';
export const ADK_EXP_VERDICT_MULTI_TIE = '{leaders} tie for best on {metric} at {score}; {summary}.';
export const ADK_EXP_VERDICT_MULTI_NO_CLEAR = 'No clear change on {metric} across {count} runs.';
export const ADK_EXP_VERDICT_MULTI_NO_SHARED_ALL = 'No shared scored cases with {base} on {metric}.';
export const ADK_EXP_VERDICT_MULTI_NONE = 'No scores recorded on {metric} across {count} runs.';
export const ADK_EXP_VERDICT_MULTI_PAIR_JOIN = '{a} and {b}';
export const ADK_EXP_VERDICT_MULTI_NO_CHANGE = 'no clear change vs {base}';
export const ADK_EXP_VERDICT_MULTI_NO_SHARED = 'no shared cases with {base}';
export const adkExpMultiBeat = (count: number, base: string): string =>
  count === 1 ? `1 run beat ${base}` : `${count} runs beat ${base}`;
export const adkExpMultiRegressed = (count: number, base: string | null): string =>
  base
    ? count === 1
      ? `1 run regressed against ${base}`
      : `${count} runs regressed against ${base}`
    : count === 1
      ? '1 run regressed'
      : `${count} runs regressed`;
export const adkExpMultiOtherRegressed = (count: number): string =>
  count === 1 ? '1 run regressed on another metric' : `${count} runs regressed on other metrics`;
export const adkExpMultiTiedCount = (count: number): string => `${count} runs`;
export const ADK_EXP_GLANCE_MULTI_BEST = 'Best {letter} {value}';
export const ADK_EXP_GLANCE_MULTI_RANGE = '{min} to {max}';
export const ADK_EXP_MATRIX_LABEL = 'Metrics by run';
export const ADK_EXP_MATRIX_COL_METRIC = 'Metric';
export const ADK_EXP_MATRIX_PASS_BAR = 'Pass bar {bar}';
export const ADK_EXP_MATRIX_BEST_SR = 'Best in row';
/** The verdict mark at a Summary row's end. */
export const ADK_EXP_MARK_WORSE = 'Worse';
export const ADK_EXP_MARK_SAME = 'Same';
export const ADK_EXP_MARK_UNCLEAR = 'No clear change';
/** Short reason shown beside "No clear change" and full tooltip copy explaining the stratified permutation verdict. */
export const ADK_EXP_UNCLEAR_NOISE = 'within noise: {trials} trials, p={p}';
export const ADK_EXP_UNCLEAR_NOISE_HELP =
  'Within noise across {cases} shared cases ({trials} trials, stratified permutation p = {p}; significant below 0.05).';
export const ADK_EXP_UNCLEAR_SAME_HELP = 'Same mean across {cases} shared cases ({trials} trials).';
export const ADK_EXP_UNCLEAR_NO_SHARED = 'no shared cases';
export const ADK_EXP_UNCLEAR_NO_SHARED_HELP = 'Runs share no scored cases on this metric.';
export const ADK_EXP_UNCLEAR_UNSHARED_ERRORS = 'errors only in unshared cases';
export const ADK_EXP_UNCLEAR_UNSHARED_ERRORS_HELP =
  'Shared cases ({cases}) had no agent errors; errors occurred only in cases not run in both.';
export const ADK_EXP_VERDICT_SIG_HELP = 'Beyond noise across {cases} shared cases ({trials} trials, stratified permutation p = {p}).';
/** Quality next to cost in the Summary: "Cost / trial $0.012 → $0.014". */
export const ADK_EXP_VERDICT_FIGURE = '{label} {values}';
/** Marks the permutation-test comparison sentence as ACC's own calculation. */
export const ADK_EXP_COMPUTED_IN_ACC = 'Computed in Agent Command Center';
export const ADK_EXP_COMPUTED_HELP =
  'Agent Command Center calculates this comparison from the trials read: a permutation test per metric, better or worse only beyond noise (p < 0.05), in the direction each metric names.';
/** Tooltip on Compare's wire CLI verdict chip naming the baseline run it compared against. */
export const adkExpHubVerdictBaselineTip = (baselineRunId: string | null): string =>
  baselineRunId ? `Agents CLI verdict against baseline run ${baselineRunId}` : 'Agents CLI verdict (no earlier passing run)';
/** What changed between the candidates, word by word, at the top of Compare. */
export const ADK_EXP_CHANGES = 'What changed';
export const ADK_EXP_CHANGES_CAPTION = '{count} settings changed';
export const ADK_EXP_CHANGES_CAPTION_ONE = '1 setting changed';
// ─── All runs, batches and saved experiments ─────────────────────────────────────────────
/** The header picker that scopes Eval runs to one dataset (shown with two datasets or more). */
export const ADK_EXP_DATASET_MENU = 'Dataset';
export const ADK_EXP_DATASET_PREFIX = 'Dataset:';
/** The sweep that wrote a run: a Harbor job or an `--experiment` name (`batch_id`). */
export const ADK_EXP_COL_BATCH = 'Batch';
export const ADK_EXP_BATCH_OPEN = 'Show only batch {batch}';
export const ADK_EXP_COL_VERSION = 'Dataset version';
export const ACC_PAGE_ABOUT_BATCH = 'Batch';
export const ADK_SAVED_SECTION = 'Saved experiments';
export const ADK_SAVED_COL_NAME = 'Experiment';
export const ADK_SAVED_COL_DATASET = 'Dataset';
export const ADK_SAVED_COL_RUNS = 'Runs';
export const ADK_SAVED_COL_BASELINE = 'Baseline';
export const ADK_SAVED_COL_STATUS = 'Status';
export const ADK_SAVED_COL_SAVED = 'Saved';
export const ADK_SAVED_CANT_OPEN = "Can't compare";
export const ADK_SAVED_OPEN = 'Compare the runs of {name}';
export const adkSavedCount = (n: number) => (n === 1 ? '1 saved experiment' : `${n} saved experiments`);
export const ADK_SAVED_INVALID_NO_RUNS = 'It pins no runs.';
export const ADK_SAVED_INVALID_MISSING = "Run {run} is not among this agent's runs.";
export const ADK_SAVED_INVALID_DATASET = "Run {run} is on {dataset}, not {expected}: an experiment's runs share one dataset.";
export const ADK_SAVED_INVALID_NO_VERSION = 'Run {run} records no dataset version: an experiment compares runs on one dataset version.';
export const ADK_SAVED_DATASET_VERSION = '{dataset} ({version})';
export const ADK_SAVED_INVALID_VERSION = 'Run {run} is on another version of {dataset}: an experiment compares runs on one dataset version.';
export const ADK_SAVED_NOT_FOUND = 'Saved experiment {id} was not found.';
export const ADK_EXP_SAVE_ACTION = 'Save as experiment';
export const ADK_EXP_SAVE_TITLE = 'Save as experiment';
export const ADK_EXP_SAVE_LEAD = 'Pins these runs as a named comparison on one dataset version.';
export const ADK_EXP_SAVE_NAME = 'Experiment name';
export const ADK_EXP_SAVE_NAME_PLACEHOLDER = 'For example, Prompt v12 vs baseline';
export const ADK_EXP_SAVE_DEFAULT_NAME = '{challenger} vs {base}';
export const ADK_EXP_SAVE_NAME_REQUIRED = 'Enter an experiment name.';
export const ADK_EXP_SAVE_DATASET = 'Dataset';
export const ADK_EXP_SAVE_BASELINE = 'Baseline run';
export const ADK_EXP_SAVE_RUNS = 'Pinned runs';
export const ADK_EXP_SAVE_SUBMIT = 'Save experiment';
export const ADK_EXP_SAVE_SAVING = 'Saving…';
export const ADK_EXP_SAVE_COMMAND = 'CLI command';
export const ADK_EXP_SAVE_CLI = 'agents-cli eval experiment save';
export const ADK_EXP_SAVE_COPY = 'Copy command';
export const ADK_EXP_SAVE_COPIED = 'Copied';
export const ADK_EXP_SAVE_READONLY = 'Saving experiments is read-only here. Run this command locally to save it.';
export const ADK_EXP_SAVE_NEED_VERSION = 'Every run needs a matching dataset version before it can be saved as an experiment.';
export const ADK_EXP_SAVE_FAILED = 'Could not save this experiment: {message}';
export const ADK_EXP_SAVED_TOAST = 'Saved {name}.';
export const ADK_EXP_UPDATE_ACTION = 'Update experiment';
export const ADK_EXP_UPDATING = 'Updating…';
export const ADK_EXP_RENAME_ACTION = 'Rename experiment';
export const ADK_EXP_RENAME_TITLE = 'Rename experiment';
export const ADK_EXP_RENAME_LEAD = 'Changes the display name shown for this saved experiment.';
export const ADK_EXP_RENAME_SAVING = 'Renaming…';
export const ADK_EXP_RENAMED_TOAST = 'Renamed experiment to {name}.';
export const ADK_EXP_DELETE_ACTION = 'Delete experiment';
export const ADK_EXP_DELETE_TITLE = 'Delete {name}?';
export const ADK_EXP_DELETE_BODY = 'This removes the saved experiment only. Its eval runs stay in All runs.';
export const ADK_EXP_DELETED_TOAST = 'Deleted experiment {name}.';
export const ADK_EXP_DELETE_FAILED = 'Could not delete {name}: {message}';
export const ADK_SAVED_ROW_MORE = 'More for {name}';
export const ADK_EXP_SAVE_NEW_ACTION = 'Save as new experiment';
export const ADK_EXP_CLEAR_BASELINE_ACTION = 'Clear saved baseline';
export const ADK_EXP_UPDATED_TOAST = 'Updated experiment {name}.';
export const ADK_EXP_BASELINE_CLEARED_TOAST = 'Cleared saved baseline for {name}.';
export const ADK_EXP_UPDATE_FAILED = 'Could not update {name}: {message}';
export const ADK_EXP_UPDATE_NEED_VERSION = 'Every run needs dataset version {version} to update {name}.';
export const ADK_EXP_UPDATE_OFF_DATASET = 'Every run must stay on {dataset} to update {name}.';
export const ADK_EXP_ADD_TO_ACTION = 'Add to experiment';
export const ADK_EXP_ADD_TO_TITLE = 'Add to experiment';
export const ADK_EXP_ADD_TO_LEAD = 'Pins the selected runs to a saved experiment on this dataset version.';
export const ADK_EXP_ADD_TO_TARGET = 'Saved experiment';
export const ADK_EXP_ADD_TO_RUNS = 'Runs to add';
export const ADK_EXP_ADD_TO_SUBMIT = 'Add runs';
export const ADK_EXP_ADD_TO_SAVING = 'Adding…';
export const ADK_EXP_ADD_TO_NEED_VERSION = 'Selected runs must share a recorded dataset version to join a saved experiment.';
export const ADK_EXP_ADD_TO_NO_MATCH = 'No saved experiment matches dataset version {version}.';
export const ADK_EXP_ADD_TO_DONE_ONE = 'Added 1 run to {name}.';
export const ADK_EXP_ADD_TO_DONE_MANY = 'Added {count} runs to {name}.';
export const ADK_EXP_ADD_TO_ALREADY = 'All selected runs are already in {name}.';
export const ADK_SAVED_LOAD_FAILED = 'Couldn\u2019t read saved experiments: {message}';
export const ACC_EVAL_SUMMARY_LOAD_FAILED = 'Couldn\u2019t read eval summaries: {message}';
export const accEvalSummaryPartialFailed = (agents: readonly string[], message: string): string => {
  const shown = agents.slice(0, 3).join(', ');
  const rest = agents.length - 3;
  const who = rest > 0 ? `${shown} and ${rest} more` : shown;
  return `Couldn\u2019t read eval summaries for ${who}: ${message}`;
};
export const accDatasetsAllPartialFailed = (count: number, message: string): string =>
  count === 1
    ? `Couldn\u2019t read datasets for 1 agent: ${message}`
    : `Couldn\u2019t read datasets for ${count} agents: ${message}`;
// ─── end All runs ───────────────────────────────────────────────────────────────────────────────────────────────────

// ── Dataset authoring via `agents-cli eval dataset create` / `add-case` ───────────────────────────────────
export const ACC_DATASET_NEW_ACTION = 'New dataset';
export const ACC_DATASET_NEW_TITLE = 'New dataset';
export const ACC_DATASET_NEW_LEAD = 'Creates a dataset file in this agent\u2019s local project via Agents CLI.';
export const ACC_DATASET_ID_LABEL = 'Dataset ID';
export const ACC_DATASET_ID_PLACEHOLDER = 'smoke';
export const ACC_DATASET_ID_REQUIRED = 'Enter a dataset ID.';
export const ACC_DATASET_FORMAT_LABEL = 'Format';
export const ACC_DATASET_FORMAT_AUTO = 'Auto (project default)';
export const ACC_DATASET_FORMAT_CLI = 'Canonical JSON (agents-cli)';
export const ACC_DATASET_FORMAT_ADK = 'ADK evalset (.evalset.json)';
export const ACC_DATASET_NAME_LABEL = 'Display name (optional)';
export const ACC_DATASET_DESC_LABEL = 'Description (optional)';
export const ACC_DATASET_CREATE_SUBMIT = 'Create dataset';
export const ACC_DATASET_CREATING = 'Creating\u2026';
export const ACC_DATASET_CREATED_TOAST = 'Created dataset {name}.';
export const ACC_DATASET_CREATE_FAILED = 'Could not create dataset: {message}';

export const ACC_DATASET_SAVE_ACTION = 'Save to dataset';
export const ACC_DATASET_SAVE_TITLE = 'Save to dataset';
export const ACC_DATASET_SAVE_LEAD = 'Appends this conversation as an eval case in the agent\u2019s local dataset.';
export const ACC_DATASET_TARGET_LABEL = 'Dataset';
export const ACC_DATASET_TARGET_NEW = 'Create new dataset';
export const ACC_DATASET_CASE_ID_LABEL = 'Case ID (optional)';
export const ACC_DATASET_OVERWRITE_LABEL = 'Replace existing case with the same ID';
export const ACC_DATASET_SAVE_SUBMIT = 'Save case';
export const ACC_DATASET_SAVING = 'Saving\u2026';
export const ACC_DATASET_SAVED_TOAST = 'Saved case {caseId} to {dataset}.';
export const ACC_DATASET_SAVE_FAILED = 'Could not save case: {message}';
export const ACC_DATASET_OPEN_ACTION = 'Open dataset';
export const ACC_DATASET_CANCEL = 'Cancel';
export const ACC_DATASET_TURNS_LABEL = 'Turns';
export const ACC_DATASET_TURNS_ALL = 'All turns ({count})';
export const ACC_DATASET_TURN_ONE = 'Turn {index}';

// Manual Add case and Remove case.
export const ACC_DS_CASE_ADD_ACTION = 'Add case';
export const ACC_DS_CASE_ADD_TITLE = 'Add case';
export const ACC_DS_CASE_ADD_LEAD = 'Adds a single-turn eval case to {dataset}.';
export const ACC_DS_CASE_ADD_PROMPT = 'Prompt';
export const ACC_DS_CASE_ADD_PROMPT_PLACEHOLDER = 'Enter the user message to evaluate';
export const ACC_DS_CASE_ADD_PROMPT_REQUIRED = 'Enter a prompt.';
export const ACC_DS_CASE_ADD_EXPECTED = 'Expected response (optional)';
export const ACC_DS_CASE_ADD_EXPECTED_PLACEHOLDER = 'Optional reference answer';
export const ACC_DS_CASE_ADD_SUBMIT = 'Add case';
export const ACC_DS_CASE_REMOVE_ACTION = 'Remove case';
export const ACC_DS_CASE_REMOVE_TITLE = 'Remove case?';
export const ACC_DS_CASE_REMOVE_BODY = 'Remove case {caseId} from {dataset}? This updates the local dataset file.';
export const ACC_DS_CASE_REMOVE_CONFIRM = 'Remove case';
export const ACC_DS_CASE_REMOVE_REMOVING = 'Removing\u2026';
export const ACC_DS_CASE_REMOVE_FAILED = 'Could not remove case: {message}';
export const ACC_DS_CASE_REMOVE_TOAST = 'Removed case {caseId} from {dataset}.';

// ─── Human reviews and annotations ────────────────────────────────────────────────────────────────────────────────
export const ADK_EXP_LABELS_SECTION = 'Reviews & annotations';
export const ADK_EXP_LABELS_EMPTY = 'No human reviews yet. Add a review to record qualitative notes or calibrate automated judges.';
export const ADK_EXP_LABELS_LOADING = 'Loading reviews and annotations\u2026';
export const ADK_EXP_LABELS_FAILED = 'Could not load reviews and annotations: {message}';
export const ADK_EXP_LABELS_ADD = 'Add review';
export const ADK_EXP_LABELS_CLI_OPEN = 'CLI command';
export const ADK_EXP_LABELS_REVISE = 'Revise';
export const ADK_EXP_LABELS_BLIND_TOGGLE = 'Blind review';
export const ADK_EXP_LABELS_BLIND_TIP = 'Hides automated scores on this case and records blind review on labels you add.';
export const ADK_EXP_LABELS_BLIND_HIDDEN = 'Automated scores are hidden during blind review.';
export const ADK_EXP_LABELS_BLIND_REVEAL = 'Show automated scores';
export const ADK_EXP_LABELS_BLIND_TAG = 'Blind';
export const ADK_EXP_LABELS_HISTORY_SHOW = 'Show superseded ({count})';
export const ADK_EXP_LABELS_HISTORY_HIDE = 'Hide superseded ({count})';
export const ADK_EXP_LABELS_SUPERSEDED = 'Superseded';
export const ADK_EXP_LABELS_SUPERSEDES = 'Supersedes {id}';
export const ADK_EXP_LABELS_EXTERNAL = 'External';
export const ADK_EXP_LABELS_ROLE_ANNOTATOR = 'Annotator';
export const ADK_EXP_LABELS_ROLE_ADJUDICATOR = 'Adjudicator';
export const ADK_EXP_LABELS_ORIGIN_LOCAL = 'Local';
export const ADK_EXP_LABELS_ORIGIN_REMOTE = 'Remote';
export const ADK_EXP_LABELS_ORIGIN_BOTH = 'Local + remote';
export const ADK_EXP_LABELS_STEP_SINGLE = 'Step {step}';
export const ADK_EXP_LABELS_STEP_RANGE = 'Steps {start} to {end}';
export const ADK_EXP_LABELS_STEP_ACTION = '{step}: {action}';
export const ADK_EXP_LABELS_STEP_JUMP = 'Open {anchor} in trajectory';
export const ADK_EXP_LABELS_CHILD_TRAJECTORY = 'Child trajectory {id}';
export const ADK_EXP_LABELS_CHILD_ANCHOR = 'Child {id}: {anchor}';
export const ADK_EXP_LABELS_VERDICT_POSITIVE = 'Positive';
export const ADK_EXP_LABELS_VERDICT_NEGATIVE = 'Negative';
export const ADK_EXP_LABELS_VERDICT_INFO = 'Informational';
export const ADK_EXP_LABELS_VERDICT_REVIEW = 'Needs review';
export const ADK_EXP_LABELS_VERDICT_NONE = 'No verdict';
export const ADK_EXP_LABEL_DIALOG_TITLE = 'Add trajectory label';
export const ADK_EXP_LABEL_DIALOG_REVISE_TITLE = 'Revise trajectory label';
export const ADK_EXP_LABEL_DIALOG_LEAD = 'Appends a human label without changing automated scores or run totals.';
export const ADK_EXP_LABEL_DIALOG_REVISE_LEAD = 'Appends a new human label that supersedes {id}. Automated scores stay unchanged.';
export const ADK_EXP_LABEL_TARGET = 'Trial';
export const ADK_EXP_LABEL_TARGET_VALUE = '{case}, trial {trial}';
export const ADK_EXP_LABEL_KEY_PRESET = 'Label target';
export const ADK_EXP_LABEL_KEY_REVIEW = 'General review (label/review)';
export const ADK_EXP_LABEL_KEY_METRIC = 'Metric: {name} (metric/{name})';
export const ADK_EXP_LABEL_KEY_CUSTOM_OPT = 'Custom key';
export const ADK_EXP_LABEL_KEY_CUSTOM = 'Custom key';
export const ADK_EXP_LABEL_KEY_CUSTOM_PLACEHOLDER = 'For example, label/safety or expected/tool_call';
export const ADK_EXP_LABEL_VERDICT = 'Verdict';
export const ADK_EXP_LABEL_SCORE = 'Score (optional)';
export const ADK_EXP_LABEL_SCORE_PLACEHOLDER = 'For example, 1 or 0.5';
export const ADK_EXP_LABEL_REASON = 'Reason';
export const ADK_EXP_LABEL_REASON_PLACEHOLDER = 'Why did this trial or step pass or fail?';
export const ADK_EXP_LABEL_TAGS = 'Tags (optional)';
export const ADK_EXP_LABEL_TAGS_PLACEHOLDER = 'Comma-separated, such as hallucination, retry';
export const ADK_EXP_LABEL_ANCHOR_STEP = 'Step anchor';
export const ADK_EXP_LABEL_ANCHOR_WHOLE = 'Whole trajectory';
export const ADK_EXP_LABEL_ANCHOR_STEP_OPT = 'Step {step}: {label}';
export const ADK_EXP_LABEL_ANCHOR_STEP_END = 'End step (optional)';
export const ADK_EXP_LABEL_ANCHOR_ACTION = 'Tool call (optional)';
export const ADK_EXP_LABEL_ANCHOR_ACTION_NONE = 'All actions in step';
export const ADK_EXP_LABEL_ROLE = 'Reviewer role';
export const ADK_EXP_LABEL_BLIND_SWITCH = 'Record as blind review (automated scores hidden)';
export const ADK_EXP_LABEL_SUPERSEDES_FACT = 'Supersedes';
export const ADK_EXP_LABEL_SUBMIT = 'Save label';
export const ADK_EXP_LABEL_SAVING = 'Saving…';
export const ADK_EXP_LABEL_CLI = 'agents-cli eval annotate';
export const ADK_EXP_LABEL_READONLY = 'Adding labels is read-only here. Run this command locally to append it.';
export const ADK_EXP_LABEL_ERROR_EMPTY = 'Choose a verdict, enter a score, write a reason, or add a tag.';
export const ADK_EXP_LABEL_ERROR_KEY = 'Key must start with metric/, label/, or expected/.';
export const ADK_EXP_LABEL_ERROR_SCORE = 'Score must be a valid number.';
export const ADK_EXP_LABEL_ERROR_STEP_END = 'End step must be greater than or equal to the start step.';
export const ADK_EXP_LABEL_ERROR_REASON_DASH = 'Reason can’t start with a hyphen (-)';
export const ADK_EXP_LABEL_ERROR_TAG_DASH = 'Tags can’t start with a hyphen (-)';
export const ADK_EXP_LABEL_ERROR_TAG_LENGTH = 'Each tag must be 128 characters or fewer.';
export const ADK_EXP_LABEL_ERROR_TAGS_LIMIT = 'At most 50 tags are allowed.';
export const ADK_EXP_LABEL_FAILED = 'Could not save this label: {message}';
export const ADK_EXP_LABEL_SAVED_TOAST = 'Saved label on {target}.';
export const ADK_EXP_LABEL_REVISED_TOAST = 'Saved revised label on {target}.';
/** A Fleet pass rate's run link (#481): "Open run nightly-42, 3 days ago". */
export const ACC_EVAL_SCORE_OPEN_RUN = 'Open run {run}, {when}';
/** A Fleet pass rate's run time, after the score: "92%, 3d". */
export const ACC_EVAL_SCORE_WHEN = '{score}, {when}';
/** Key metrics card for how many gated checks pass in the latest run. */
export const ACC_EVAL_KM_CHECKS_PASSING = 'Checks passing';
/** Key metrics card value when gated metrics pass out of total gated checks. */
export const accEvalChecksPassingValue = (passing: number, total: number): string => `${passing} of ${total}`;
/** Key metrics card detail explaining Checks passing. */
export const ACC_EVAL_KM_CHECKS_DETAIL = 'Gated metrics meeting threshold in latest run';
/** Header Compare button label when two or more runs are selected. */
export const adkExpCompareCount = (count: number): string => `Compare (${count})`;
/** Tooltip on the Screen 1 Compare button when fewer than two runs are checked. */
export const ADK_EXP_COMPARE_LATEST_TIP = 'Compare the two latest compatible runs';
/** Reset chip in the Score over time legend to show all normalized metrics together. */
export const ADK_EXP_CLIMB_ALL_METRICS = 'All metrics';
/** Supporting label when a multi-metric group uses a custom non-0-1 unit. */
export const ADK_EXP_CLIMB_UNIT_GROUP = '{unit} scale';
/** Status label when a run fails because metrics not shown as table columns missed threshold. */
export const adkExpStatusFailHidden = (metrics: string): string => `Fail (${metrics})`;
/** Single-run header switcher label. */
export const ADK_EXP_RUN_SWITCHER_LABEL = 'Run';
/** Quick Compare action menu item comparing the current run against its predecessor. */
export const ADK_EXP_COMPARE_WITH_PREVIOUS = 'Compare with previous ({name})';
/** Screen 2 section sub-tabs aria label. */
export const ADK_EXP_TAB_LIST_LABEL = 'Run sections';
/** Screen 2 primary tab label for test cases. */
export const ADK_EXP_TAB_CASES = 'Cases';
/** Screen 2 secondary tab label for run configuration. */
export const ADK_EXP_TAB_CONFIGURATION = 'Configuration';
/** Grouped configuration section headings and labels on single-run Configuration tab. */
export const ADK_EXP_CFG_GROUP_AGENT_CONFIG = 'Agent configuration';
export const ADK_EXP_CFG_GROUP_RUNTIME = 'Runtime settings';
export const ADK_EXP_CFG_GROUP_INSTRUCTIONS = 'Instructions';
export const ADK_EXP_CFG_RUNNER = 'Runner';
export const ADK_EXP_CFG_TRIALS_PER_CASE = 'Trials per case';
export const ADK_EXP_CFG_SCORING = 'Scoring';
export const ADK_EXP_CFG_RUN_ID = 'Run ID';
export const ADK_EXP_CFG_FRAMEWORK = 'Framework';
export const ADK_EXP_CFG_REDACTED = 'Redacted';
export const ADK_EXP_CFG_METRIC_UNIT = 'Unit: {unit}';
export const ADK_EXP_CFG_METRIC_RECORDED = 'Recorded';
export const adkExpCfgCasesCount = (count: number): string => (count === 1 ? '1 case' : `${count} cases`);
/** Single-run Cases table Status and Calls columns. */
export const ADK_EXP_COL_STATUS = 'Status';
export const ADK_EXP_COL_CALLS = 'Calls';
export const ADK_EXP_CASE_STATUS_PASS = 'Pass';
export const ADK_EXP_CASE_STATUS_FAIL = 'Fail';
export const ADK_EXP_CASE_STATUS_ERROR = 'Error';
export const ADK_EXP_CASE_STATUS_SKIPPED = 'Skipped';
/** Case inspector header switcher, judge explanation toggle, and overflow blind-review toggles. */
export const ADK_EXP_CASE_SWITCHER_LABEL = 'Case';
export const ADK_EXP_EVALUATION_SECTION = 'Evaluation';
export const ADK_EXP_EXPLAIN = 'Explain';
export const ADK_EXP_HIDE_EXPLAIN = 'Hide explanation';
export const ADK_EXP_EXPLAIN_REGION = 'Judge explanation';
export const ADK_EXP_LABELS_BLIND_ENABLE = 'Enable blind review';
export const ADK_EXP_LABELS_BLIND_DISABLE = 'Exit blind review';
export const ADK_EXP_PEEK_PASSED_LINE = 'Meets pass bar of {threshold}';
export const ADK_EXP_CLIMB_NORMALIZED_CAPTION = 'Normalized to % of metric scale';
export const ADK_EXP_CLIMB_METRICS_PICKER = 'Metrics';
export const ADK_EXP_CLIMB_METRICS_GROUP_SCORED = 'Scored (% of scale)';
export const ADK_EXP_CLIMB_METRICS_GROUP_SINGLE = 'Single metric (native scale)';
export const ADK_EXP_CLIMB_MAX_SELECTED = 'Up to 4 metrics can be plotted together';
export const adkExpClimbMoreMetrics = (count: number) => `+${count}`;
export const adkExpClimbBelowGate = (threshold: string) => `below ${threshold}`;
export const adkExpClimbGate = (threshold: string) => `gate ${threshold}`;
export const adkExpClimbScaleRange = (min: string, max: string) => `scale ${min} to ${max}`;
export const adkExpClimbHoverLine = (metric: string, value: string, detail?: string) =>
  detail ? `${metric}: ${value} (${detail})` : `${metric}: ${value}`;
