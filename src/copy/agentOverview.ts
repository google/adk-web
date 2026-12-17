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

// Copy seam for the Agent Overview page: key metrics, lifecycle bar, next best action.
// Re-exported from src/copy.ts: import it from there like any other string.

/** The page's name, its title until the agent is known. */
export const ACC_OVERVIEW_NAV = 'Overview';
export const ADK_RAIL_DESC_OVERVIEW = 'How this agent is doing across Build, Evaluate, Ship, and Operate';

export const ACC_OVERVIEW_LOADING = 'Loading the agent';
/** One state for an agent the person's list doesn't hold, whether it exists or not: nothing says which. */
export const ACC_AGENT_PAGE_TITLE = 'Agent';
export const ACC_AGENT_LIST_FAILED = 'Couldn’t read your agents';
export const ACC_AGENT_NOT_FOUND_TITLE = 'Agent not found';
export const ACC_AGENT_NOT_FOUND_BODY = 'This agent wasn’t found, or you don’t have access to it';
export const accOverviewLoadFailed = (message: string) => `Couldn't read the agent: ${message}`;

export const ACC_OVERVIEW_SECTION_LIFECYCLE = 'Lifecycle';
export const ACC_OVERVIEW_STAGES_LABEL = 'Lifecycle stages';

/** A stage's status, the first line of its tooltip. */
export const ACC_OVERVIEW_STAGE_DONE = 'Finished';
export const ACC_OVERVIEW_STAGE_CURRENT = 'Current stage';
export const ACC_OVERVIEW_STAGE_AHEAD = 'Not ready';
export const ACC_OVERVIEW_STAGE_NA = 'Not applicable';
/** A stage behind the current one the agent passed without doing. */
export const ACC_OVERVIEW_STAGE_SKIPPED = 'Skipped';
/** A skipped Evaluate stage's line: the furthest environment the agent went to with no eval run. */
export const accOverviewSkippedEval = (env: string) => `Deployed to ${env} with no eval run`;
export const ACC_OVERVIEW_EVAL_PASSING = 'Latest eval passing';
export const ACC_OVERVIEW_NA_EVAL_ONLY = 'No endpoint: this entry has eval results only.';
export const ACC_OVERVIEW_NA_TRACES_ONLY = 'No endpoint: this entry has traces only.';
export const ACC_OVERVIEW_NA_EVAL_TRACES = 'No endpoint: this entry has eval results and traces only.';
export const ACC_OVERVIEW_NA_NO_ENDPOINT = 'No endpoint configured for this entry.';
export const ACC_OVERVIEW_ALL_DATASETS = 'all datasets';

/** What blocks a stage: the second line of its tooltip and the next best action's reason. */
export const accOverviewBlockNoEval = (env: string) => `No passing eval for ${env}`;
export const ACC_OVERVIEW_BLOCK_EVAL_REGRESSION = 'Latest eval regressed';
export const ACC_OVERVIEW_BLOCK_EVAL_BELOW_GATE = 'Latest eval failed';
export const ACC_OVERVIEW_BLOCK_EVAL_INCONCLUSIVE = 'Latest eval inconclusive';
export const accOverviewBlockNotDeployed = (env: string) => `Not deployed to ${env}`;
export const ACC_OVERVIEW_IN_PROD = 'Live in production; traces feed back into evaluations.';
export const accOverviewNext = (reason: string) => `Next: ${reason}`;
export const accOverviewBlocked = (reason: string) => `Blocked: ${reason}`;

/** The one next best action under the bar. */
export const ACC_OVERVIEW_NBA_LABEL = 'Next best action';
export const ACC_OVERVIEW_NBA_DEPLOY_FAILED = 'View deployments';
export const accOverviewNbaDeployFailedWhy = (env: string, state: string) => `${env} is ${state}`;
export const ACC_OVERVIEW_NBA_ATTENTION = 'Fix the attention item';
export const ACC_OVERVIEW_NBA_ATTENTION_WHY = 'One of this agent’s deployments reports a warning';
export const ACC_OVERVIEW_NBA_EVAL_FAILED = 'Fix the failing eval';
export const ACC_OVERVIEW_NBA_RUN_EVAL = 'Run an eval';
export const accOverviewNbaDeploy = (env: string) => `Deploy to ${env}`;
export const accOverviewNbaDeployWhy = (env: string) => `Evals pass for ${env}`;
export const ACC_OVERVIEW_NBA_MONITOR = 'Open monitoring';
export const ACC_OVERVIEW_NBA_MONITOR_WHY = 'Serving in production';
export const ACC_OVERVIEW_NBA_VIEW = 'Open deployments';
/** The view path when the step the viewer can't take is an eval (`view` on Eval runs). */
export const ACC_OVERVIEW_NBA_VIEW_EVALS = 'Open eval runs';
/** The view path when an entry has traces and no endpoint. */
export const ACC_OVERVIEW_NBA_VIEW_TRACES = 'Open traces';
/** The view path when the step the viewer can't take is adding an eval dataset (`view` on Datasets). */
export const ACC_OVERVIEW_NBA_VIEW_DATASETS = 'Open datasets';
/** Typed attention: the same classes Home's Needs attention routes (`classifyRowErrorKind`). */
export const ACC_OVERVIEW_NBA_ERROR_RATE = 'Fix the error rate';
export const ACC_OVERVIEW_NBA_LATENCY = 'Fix the latency spike';
export const ACC_OVERVIEW_NBA_EVAL_REGRESSED = 'Fix the eval regression';
/** An owner with no eval dataset: the first eval needs one. */
export const ACC_OVERVIEW_NBA_CREATE_DATASET = 'Create an eval dataset';
export const ACC_OVERVIEW_NBA_CREATE_DATASET_WHY = 'This agent has no eval dataset yet';
/** Continuous improvement: live traces feed back into evaluations (CUJ-1.5). */
export const ACC_OVERVIEW_NBA_IMPROVE = 'Turn failing traces into eval cases';
export const ACC_OVERVIEW_NBA_IMPROVE_WHY = 'Serving in production with passing evals';
export const accOverviewAskForRole = (reason: string, role: string) => `${reason}. Ask for ${role}`;
/** The row's accessible name: the action, why, and the page it opens. */
export const accOverviewNbaName = (title: string, why: string | undefined, page: string) =>
  why ? `${title}. ${why}. Opens ${page}` : `${title}. Opens ${page}`;

export const ACC_OVERVIEW_ABOUT_HARNESS = 'Harness';

/** Key metrics: the band's tiles. */
export const ACC_OVERVIEW_METRIC_MODEL = 'Model';
export const ACC_OVERVIEW_METRIC_TOOLS = 'Tools';
export const ACC_OVERVIEW_METRIC_SUB_AGENTS = 'Sub-agents';
export const ACC_OVERVIEW_METRIC_PASS_RATE = 'Eval pass rate';
export const ACC_OVERVIEW_METRIC_EVAL_RUNS = 'Eval runs';
export const ACC_OVERVIEW_METRIC_BEST_SCORE = 'Best score';
export const ACC_OVERVIEW_METRIC_DEPLOYMENTS = 'Active deployments';
export const ACC_OVERVIEW_METRIC_REVISION = 'Serving revision';
export const ACC_OVERVIEW_ROOT_AGENT = 'Root agent';
export const ACC_OVERVIEW_NO_TREE = 'Agent tree unavailable';
export const ACC_OVERVIEW_NO_EVAL_RUNS = 'No eval runs yet';
export const ACC_OVERVIEW_NOT_DEPLOYED = 'Not deployed';
export const ACC_OVERVIEW_NEEDS_REGISTRATION = 'Needs registration';
export const ACC_OVERVIEW_NOT_MEASURED = 'Not measured';
export const accOverviewCases = (passed: number, total: number, when: string) =>
  `${passed} of ${total} cases${when ? `, ${when.toLowerCase()}` : ''}`;
export const accOverviewOfEnvs = (n: number) => `of ${n} ${n === 1 ? 'environment' : 'environments'}`;
export const accOverviewInEnv = (env: string) => `In ${env}`;
export const accOverviewRunsIn7d = (n: number) => `${n.toLocaleString('en-US')} in last 7 days`;
/** When every recorded eval run fell in the last 7 days, omit the repeated count beside the figure. */
export const ACC_OVERVIEW_RUNS_ALL_IN_7D = 'in last 7 days';
export const accOverviewLastRun = (when: string) => (when ? `Last run ${when.toLowerCase()}` : '');

export const accOverviewOpenPage = (page: string) => `Open ${page.toLowerCase()}`;

/** An agent an extension serves: laid out as an ADK agent's Overview, from its row and its panels. `label` is the extension's own. */
export const ACC_OVERVIEW_EXT_STATE = 'State';
export const ACC_OVERVIEW_EXT_ATTENTION = 'Attention';
export const ACC_OVERVIEW_EXT_ATTENTION_NONE = 'None';
export const ACC_OVERVIEW_EXT_ATTENTION_NONE_SUB = 'Nothing needs you';
export const ACC_OVERVIEW_EXT_ATTENTION_FLAG_SUB = 'The extension flags it';
export const ACC_OVERVIEW_EXT_NO_HARNESS = 'As the extension reports it';
export const ACC_OVERVIEW_EXT_RECENT_ACTIVITY = 'Recent activity';
export const ACC_OVERVIEW_EXT_PANELS_LOADING = 'Reading the agent’s pages';
export const accOverviewExtPanelsFailed = (reason: string) => `Couldn’t read the agent’s pages: ${reason}`;
export const ACC_OVERVIEW_EXT_DETAILS = 'Details';
export const ACC_OVERVIEW_EXT_STATUS = 'Status';
export const ACC_OVERVIEW_EXT_FLEET = 'Fleet';
/** Status card: a `kind: "team"` row is the whole fleet's, so no owner line applies. */
export const ACC_OVERVIEW_EXT_KIND = 'Kind';
export const ACC_OVERVIEW_EXT_KIND_TEAM = 'Team agent, shared by everyone in the fleet';
/** Status card: where the extension reads the eval runs of an agent known only from eval sources. */
export const ACC_OVERVIEW_EXT_RESULTS = 'Results';
export const ACC_OVERVIEW_EXT_ACTIONS = 'Actions';
/** Another person's agent: its row says this person may not chat with it, and the extension lists them no actions. */
export const ACC_OVERVIEW_EXT_OWNER_ONLY = 'Only its owner can act on it';
/** The link-outs left once the agent's panels and pages are in its nav: the extension's pages ACC doesn't draw yet. */
export const ACC_OVERVIEW_EXT_LINKS = 'Links';
export const ACC_OVERVIEW_EXT_LINKS_LOADING = 'Loading the links';
export const accOverviewExtLinksFailed = (reason: string) => `Couldn’t read the links: ${reason}`;

// Agent overview strings.

export const ACC_OVERVIEW_ENV_LOCAL = 'Local';
export const ACC_OVERVIEW_ENV_DEV = 'Development';
export const ACC_OVERVIEW_ENV_STAGING = 'Staging';
export const ACC_OVERVIEW_ENV_PROD = 'Production';

/** Owner: someone else's agent, from the row's Owner detail. */
export const ACC_OVERVIEW_SECTION_OWNER = 'Owner';
export const ACC_OVERVIEW_OWNER_EMAIL = 'Email the owner';
export const accOverviewOwnerMailSubject = (agent: string) => `About ${agent}`;

// Monitoring.
/** The standing strips over the error rate and latency charts. */
export const accMonitoringErrorRateTitle = (rate: string, over: boolean) => (over ? `Error rate ${rate}, over the alert` : `Error rate ${rate}`);
export const accMonitoringLatencyTitle = (p95: string) => `Slow turns: p95 ${p95}`;
export const accMonitoringTypical = (rate: string) => `Typical ${rate}`;
export const ACC_MONITORING_OPEN_LOGS = 'Open logs';
export const ACC_MONITORING_ERROR_REASON = 'Error rate over the alert';
export const ACC_MONITORING_LATENCY_REASON = 'Slow turns';

export const ACC_MONITORING_ALL_COL_ENV = 'Environment';
export const ACC_MONITORING_ALL_EMPTY_TITLE = 'Nothing deployed yet';
export const ACC_MONITORING_ALL_EMPTY_BODY = 'Monitoring lists every deployed agent and environment. Deploy an agent to see it here.';
export const ACC_MONITORING_ALL_EMPTY_COMMAND = 'agents-cli deploy';
