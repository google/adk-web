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

// Copy for Manager Home one-pager, tick rail, catalog columns, and detail pages.
// Re-exported from src/copy.ts: keep all export names unique across copy/*.ts.

const mhN = (n: number): string => n.toLocaleString('en-US');
const mhPlural = (n: number, one: string, many = `${one}s`): string => `${mhN(n)} ${n === 1 ? one : many}`;

// ── Frame, rail, drill & fact table ──────────────────────────────────────────────────────────────────────────────────
export const accHomeCollapse = (section: string): string => `Collapse ${section}`;
export const accHomeExpand = (section: string): string => `Expand ${section}`;
export const ACC_HOME_RAIL = 'Sections on this page';
export const accDetailLinkName = (label: string, group: string): string => `${label} in ${group}`;
export const accQueueAllIssues = (n: number, narrowed: boolean): string =>
  `All ${narrowed ? mhPlural(n, 'matching issue') : mhPlural(n, 'issue')}`;
export const accFactNoMatch = (query: string): string => `Nothing matches “${query}”`;
export const ACC_HUB_FOOTER_NONE = 'Not reported by the hub';
export const ACC_OPEN_IN = (page: string): string => `Open ${page}`;

// ── Catalog columns ──────────────────────────────────────────────────────────────────────
export const ACC_COL_REVISION = 'Revision';
export const accCatalogDeployedTo = (n: number): string => `Deployed to ${mhPlural(n, 'environment')}`;
export const accCatalogEnvLine = (
  env: string,
  revision: string,
  state: string,
  project: string,
  region: string,
  when: string,
): string => [env, revision, state, project, region, when].filter(Boolean).join(', ');
export const ACC_CATALOG_ROLLING = 'A deploy is rolling out';

// ── Group & detail titles ────────────────────────────────────────────────────────────────────────────────────────────
export const ACC_GROUP_INVENTORY = 'Inventory & quality';
export const ACC_GROUP_COST = 'Cost & usage';
export const ACC_GROUP_ISSUES = 'Active issues';
export const ACC_GROUP_GOVERNANCE = 'Governance';
export const ACC_DETAIL_EVAL_RESULTS = 'Eval results';
export const ACC_DETAIL_SPIKES = 'Usage spikes';
export const ACC_DETAIL_LIMITS = 'Limit breaches';
export const ACC_DETAIL_MODELS = 'Unapproved models';
export const ACC_STAGE_KPI_SHADOW = 'Shadow agents';
export const ACC_STAGE_KPI_IN_DEV = 'In development';
export const ACC_STAGE_MODEL_MIX = 'Model mix';
export const ACC_STAGE_KPI_EVAL_COVERAGE = 'Eval coverage';
export const ACC_EVAL_BELOW_BASELINE = 'Below baseline';

// ── Section count ──────────────────────────────────────────────────────────────────────────
/** The figure after an agents section's title ("2,400"), and what a screen reader hears for it ("2,400 agents"). */
export const accSectionCount = (agents: number): string => mhN(agents);
export const accSectionCountLabel = (agents: number): string => mhPlural(agents, 'agent');

// ── Folded group lines ───────────────────────────────────────────────────────────────────────────────────────────────
export const accFoldedInventory = (agents: number, coverage: string): string =>
  `${mhPlural(agents, 'agent')}, ${coverage} eval coverage`;
export const accFoldedInventoryCountOnly = (agents: number): string => mhPlural(agents, 'agent');
/**
 * Fleet map folded: how many agents have a warning or an error, in the Status column's vocabulary (no
 * "needs attention"); the agent total stays after the title.
 */
export const accFoldedMapAttention = (issues: number): string => (issues ? `${mhN(issues)} with issues` : 'No issues');
export const ACC_FOLDED_KPI: Readonly<Record<string, (value: string) => string>> = {
  tokens: (v) => `${v} tokens`,
  spend: (v) => `${v} spend`,
  active: (v) => `${v} deployed`,
  incidents: (v) => (/^\d+$/.test(v) ? mhPlural(Number(v), 'incident') : `${v} incidents`),
  requests: (v) => `${v} requests`,
  errors: (v) => `${v} errors`,
  latency: (v) => `p95 ${v}`,
  'pass-rate': (v) => `${v} pass rate`,
};
export const accFoldedKpis = (figures: readonly string[]): string => figures.join(', ');
export const accFoldedIssues = (open: number, deploys: number): string =>
  open ? `${mhN(open)} open, ${deploys ? `${mhPlural(deploys, 'failed deploy')}` : 'no failed deploy'}` : 'No open issues';
export const accFoldedGovernance = (shadow: number, unapproved: number): string =>
  !shadow && !unapproved
    ? 'No shadow agents or unapproved models'
    : `${shadow ? mhPlural(shadow, 'shadow agent') : 'No shadow agents'}, ${unapproved ? `${mhN(unapproved)} on unapproved models` : 'all models approved'}`;

// ── Shared stage & delta phrasing ────────────────────────────────────────────────────────────────────────────────────
export const accStageAcrossTeams = (teams: number): string => `across ${mhPlural(teams, 'team')}`;
export const accChange = (direction: 'up' | 'down' | 'none', amount: string, basis: string): string =>
  direction === 'none' ? `No change ${basis}` : `${direction === 'up' ? 'Up' : 'Down'} ${amount} ${basis}`;

// ── Group 1: Inventory & quality (`g1`) ──────────────────────────────────────────────────────────────────────────────
export const ACC_CARD_AGENTS = 'Agents';
export const ACC_CARD_CLOUD = 'Cloud agents';
export const ACC_FIX4_CARD_PROJECTS = 'Projects';
export const ACC_FIX4_F_PROJECTS = 'Projects with the most agents';
export const ACC_FIX4_NO_PROJECTS = 'No agent runs in a cloud project';
export const accOfAgents = (n: number): string => `of ${mhPlural(n, 'agent')}`;
export const ACC_ENV_EVAL_ONLY = 'Eval only';
export const accAgentsUnregisteredNote = (n: number): string => `+ ${mhN(n)} discovered`;
export const accAgentsExtrasNote = (extensions: number, discovered: number): string => {
  if (extensions > 0 && discovered > 0) return `${mhN(extensions)} in extensions, ${mhN(discovered)} discovered`;
  if (extensions > 0) return `${mhN(extensions)} in extensions`;
  return accAgentsUnregisteredNote(discovered);
};
/** The Agents card's bars: where agents run furthest, in environment words. */
export const ACC_F_KINDS = 'Agents by environment';
export const ACC_F_RUNTIMES = 'Cloud agents by runtime';
export const ACC_F_STEPS = 'Agents by eval coverage';
export const ACC_F_BELOW = 'Furthest below baseline or failing';
export const ACC_NO_CLOUD = 'No cloud agents yet';
export const ACC_NO_PROD = 'No agents in scope';
export const ACC_F_IN_DEV = 'In development by environment';
export const ACC_NO_IN_DEV = 'Every agent is in production';
export const ACC_NO_BELOW = 'No agent below baseline';
export const ACC_G1_EVAL_SEARCH = 'Search';
export const ACC_G1_NO_EVALS = 'No eval runs recorded yet';
export const ACC_G1_COL_PASS_RATE = 'Pass rate';
export const ACC_G1_COL_LAST_RUN = 'Last run';

// ── Group 2: Cost & usage (`g2`) ─────────────────────────────────────────────────────────────────────────────────────
export const ACC_COST_F_SPEND = 'Top agents by spend';
export const ACC_COST_NO_SPEND = 'No spend data';
export const ACC_COST_F_SPIKES = 'Largest rises in spend, last 24 hours against the 7-day daily average';
export const ACC_COL_SPEND_DAY = 'Spend, 24 hours';
export const ACC_SEARCH_SPIKES = 'Search';
export const ACC_COST_NO_BUDGETS = 'No agent budgets set';
export const ACC_COST_COL_LIMIT = 'Limit';
export const ACC_COST_COL_NOW = 'Now';
export const ACC_COST_COL_ALLOWED = 'Allowed';
export const ACC_COST_HINT_NOW = 'Reported spend to date or current reading against limit';
export const ACC_COST_BUDGET = 'Budget';
export const accCostOpenAgent = (agent: string): string => `Open ${agent} in Deployments`;
export const ACC_COST_F_BREACHES = 'Breaches by limit';

// ── Group 3: Active issues (`g3`) ────────────────────────────────────────────────────────────────────────────────────
export const ACC_KPI_FIRING = 'Alerts firing';
export const ACC_ISSUES_HEALTH = 'Errors & latency';
export const ACC_ISSUES_SECURITY = 'Vulnerable agents';
export const ACC_F_FIRING = 'Agents with an alert firing by unit';
export const ACC_ISSUES_F_HEALTH = 'Agents over an error or latency threshold by worst cause';
export const ACC_ISSUES_F_SECURITY = 'Agents with an open critical or high CVE by worst severity';
export const ACC_NO_FIRING = 'No alert firing';
export const ACC_ISSUES_NO_HEALTH = 'No agent over an error or latency threshold';
export const ACC_ISSUES_NO_SECURITY = 'No open critical or high CVE';
export const ACC_ISSUES_SEARCH = 'Search';

// ── Group 4: Governance (`g4`) ───────────────────────────────────────────────────────────────────────────────────────
export const accG4InProjects = (n: number): string => `in ${mhPlural(n, 'project')}`;
export const ACC_G4_F_SHADOW = 'Unregistered services running in watched projects';
export const ACC_G4_F_IDENTITY = 'Production agents with no identity of their own, by spend to date';
export const ACC_G4_F_MODELS = 'Agents using models outside policy';
export const ACC_G4_NO_IDENTITY = 'Every production agent has its own identity';
/** No agent identity: the figure's context, the default accounts by name, and its detail table. */
export const accG4OfProduction = (n: number): string => `of ${mhN(n)} in production`;
export const ACC_IDENTITY_COMPUTE_DEFAULT = 'Compute Engine default account';
export const ACC_IDENTITY_RUNTIME_DEFAULT = 'Agent Runtime service agent';
export const ACC_COL_RUNS_AS = 'Runs as';
export const ACC_COL_ACCOUNT = 'Account';
export const ACC_G4_SEARCH_IDENTITY = 'Search';
export const ACC_G4_NO_MODELS = 'Every model in use is approved';
export const ACC_G4_NOT_APPROVED = 'Not approved';
export const ACC_G4_APPROVED = 'Approved';
export const accG4ModelRow = (model: string, state: string, share: string): string => `${model}: ${state}, ${share}`;
export const ACC_G4_COL_PROJECT = 'Project';
export const ACC_G4_COL_RUNTIME = 'Runtime';
export const ACC_G4_COL_MODEL = 'Model';
export const ACC_G4_COL_POLICY = 'Policy';
export const ACC_G4_COL_COMMAND = 'Register command';
export const ACC_G4_SEARCH_SHADOW = 'Search';
export const ACC_G4_SEARCH_MODELS = 'Search';
export const ACC_G4_NO_SHADOW = 'No shadow agents';
export const accG4CopyHubAdd = (agent: string): string => `Copy hub add command for ${agent}`;
export const accG4OpenModelAgent = (agent: string): string => `Open ${agent} in Cost`;
export const ACC_G4_MODEL_POLICY_LABEL = 'Model policy';
export const ACC_G4_SHADOW_SCANNER_FALLBACK = 'Active scanners: Agent Runtime and labeled Cloud Run (watched projects)';
export const ACC_G4_SHADOW_SCANNER_EXPANDS = 'Discovery coverage expands as additional scanners are enabled in Sources.';

export const ACC_MGR_HOME_REGISTER_LEAD =
  'Add discovered or external deployments to group environments, unlock fleet metrics, link source repos, and run evals.';
export const ACC_MGR_HOME_REGISTER_PROMPT_LABEL = 'Ask your coding agent';
export const ACC_MGR_HOME_REGISTER_PROMPT =
  'Use agents-cli to scan and add my deployed agents to Agent Command Center. Run agents-cli hub add --scan --dry-run --json first, propose clean agent names and environment groupings, skip stale or test services, and confirm with me before writing.';
export const accRegisterBulkPrompt = (project?: string | null): string =>
  project
    ? `Use agents-cli to scan and add my deployed agents in GCP project ${project} to Agent Command Center. Run agents-cli hub add --scan --catalog-project ${project} --dry-run --json first, propose clean agent names and environment groupings, skip stale or test services, and confirm with me before writing.`
    : ACC_MGR_HOME_REGISTER_PROMPT;
export const accRegisterSinglePrompt = (name: string, resource: string, project?: string | null): string =>
  `Use agents-cli to add ${name} (${resource}) to Agent Command Center${project ? ` under catalog project ${project}` : ''}. Check for a matching local repo, preview agents-cli hub add --dry-run --json, and confirm the agent name and environment with me before writing.`;
export const ACC_MGR_HOME_REGISTER_SETUP =
  'Install Agents CLI skills so your coding agent knows these workflows automatically:';
export const ACC_MGR_HOME_REGISTER_COMMAND = 'agents-cli setup';
export const ACC_MGR_HOME_REGISTER_DONE = 'Done';
export const REGISTER_BUTTON = 'Add agent';
export const REGISTER_TITLE = 'Add to Command Center';
export const ACC_MGR_HOME_REGISTER_DIRECT = 'Or run directly in your terminal:';

// ── Nov 13 Manager section cards, footer charts, section charts & second-level detail pages ─────────────────────────
export const accOpenDetail = (title: string): string => `Open ${title} details`;

export const accFooterStages = (
  prod: number,
  nonProd: number,
  local: number,
  missing = 0,
  evalOnly = 0,
): string => {
  const parts = [
    `${mhN(prod)} Production`,
    `${mhN(nonProd)} Staging & development`,
    ...(local > 0 || (missing === 0 && evalOnly === 0) ? [`${mhN(local)} Local`] : []),
    ...(missing > 0 ? [`${mhN(missing)} missing`] : []),
    ...(evalOnly > 0 ? [`${mhN(evalOnly)} eval-only`] : []),
  ];
  return parts.join(', ');
};
export const accFooterProjects = (projects: number, cloudAgents: number, topAgents: number): string => {
  if (projects <= 0) return 'No cloud projects';
  const agentsLabel = mhPlural(cloudAgents, 'cloud agent');
  if (projects === 1) return `${agentsLabel} in 1 project`;
  return `${agentsLabel} across ${mhPlural(projects, 'project')}, up to ${mhN(topAgents)} per project`;
};
export const accFooterCloud = (runtimes: number): string => `${mhPlural(runtimes, 'runtime')} serving`;
export const accFooterInDev = (local: number, dev: number, missing = 0, evalOnly = 0): string =>
  [
    `${mhN(local)} Local`,
    `${mhN(dev)} Development & staging`,
    ...(missing > 0 ? [`${mhN(missing)} missing`] : []),
    ...(evalOnly > 0 ? [`${mhN(evalOnly)} eval-only`] : []),
  ].join(', ');
export const accFooterEvalSteps = (evaluated: number, passing: number): string =>
  `${mhN(evaluated)} evaluated, ${mhN(passing)} passing`;
export const accFooterFiring = (errors: number, runtime: number): string =>
  errors + runtime > 0 ? `${mhN(errors)} error rate, ${mhN(runtime)} runtime & deploy` : '0 alerts firing across watched projects';
export const accFooterHealth = (over: number, checked: number): string =>
  over > 0 ? `${mhN(over)} of ${mhN(checked)} over threshold` : `All ${mhN(checked)} within threshold`;

// Inventory & quality section chart: Agents by environment and 30-day passing eval coverage
export const ACC_INV_CHART_TITLE = 'Agents by environment & eval coverage';
export const ACC_INV_CHART_ARIA = 'Agents by environment and evaluation coverage';
export const ACC_INV_LEGEND_COVERED = 'Passing evals (30d)';
export const ACC_INV_LEGEND_UNCOVERED = 'Not covered';
export const ACC_INV_LEGEND_EVAL = 'Eval coverage';
export const accInvChartCallout = (pct: number | string): string =>
  `${typeof pct === 'string' ? pct : `${pct}%`} covered`;
export const accInvChartTakeaway = (
  deployed: number,
  prod: number,
  nonProd: number,
  covPct: number | string | null,
): string =>
  covPct !== null
    ? `${mhPlural(deployed, 'cloud agent')} deployed (${mhN(prod)} production, ${mhN(nonProd)} staging & development), ${typeof covPct === 'string' ? covPct : `${covPct}%`} eval coverage`
    : `${mhPlural(deployed, 'cloud agent')} deployed (${mhN(prod)} production, ${mhN(nonProd)} staging & development), no eval runs yet`;
export const accInvChartBucket = (
  env: string,
  total: number,
  covered: number,
  uncovered: number,
  covPct: number | string | null,
): string => {
  if (total === 0) return `${env}: 0 agents`;
  const counts = `${env}: ${mhPlural(total, 'agent')} (${mhN(covered)} passing evals, ${mhN(uncovered)} not covered)`;
  return covPct !== null
    ? `${counts}, ${typeof covPct === 'string' ? covPct : `${covPct}%`} eval coverage`
    : counts;
};

// Active issues section chart: Issue volume by severity & alert threshold
export const ACC_ISSUES_CHART_TITLE = 'Active issues by cause, 7 days';
export const ACC_ISSUES_CHART_ARIA = 'Active issues by cause and SLA threshold over the last 7 days';
export const ACC_ISSUES_LEGEND_CRITICAL = 'Critical & errors';
export const ACC_ISSUES_LEGEND_WARNING = 'Latency & runtime';
export const ACC_ISSUES_LEGEND_SECURITY = 'Security & policy';
export const ACC_ISSUES_THRESHOLD_LABEL = 'Alert threshold';
export const accIssuesChartTakeaway = (open: number, critical: number, warning: number): string =>
  open > 0
    ? `${mhPlural(open, 'active issue')} open now (${mhN(critical)} critical, ${mhN(warning)} runtime & policy)`
    : '0 active issues open across watched projects over the last 7 days';
export const accIssuesChartBucket = (
  when: string,
  total: number,
  critical: number,
  warning: number,
  security: number,
): string =>
  `${when}: ${mhPlural(total, 'issue')} (${mhN(critical)} critical, ${mhN(warning)} latency & runtime, ${mhN(security)} security)`;

// Second-level detail tables
export const ACC_COL_AGENTS_COUNT = 'Agents';
export const ACC_COL_SERVING_COUNT = 'Serving';
export const ACC_COL_SHADOW_COUNT = 'Shadow agents';
export const ACC_COL_ENVIRONMENTS = 'Environments';
export const ACC_SEARCH_PROJECTS = 'Search';
export const ACC_SEARCH_SPEND = 'Search';
export const ACC_SEARCH_DEPLOYMENTS = 'Search';
export const ACC_SEARCH_METRICS = 'Search';

// Trace-derived 7d list-price spend fallback in Cost & usage
export const ACC_COST_COL_BASIS = 'Basis';
export const ACC_COST_ESTIMATE_NOTE =
  '7-day spend estimates use Google Cloud Billing list prices from trace telemetry, not billed invoice charges.';

/** A page narrowed by a footer item, as its last crumb's name: "Tokens, 7 days: gemini-3.8-flash-lite". */
export const accNarrowedCrumbName = (title: string, narrowing: string): string => `${title}: ${narrowing}`;

// Manager Home partial read errors
export const ACC_MGR_READ_PART_METRICS = 'fleet metrics';
export const ACC_MGR_READ_PART_SIGNALS = 'signals';
export const ACC_MGR_READ_PART_SOURCES = 'data sources';
export const ACC_MGR_READ_PART_EVALS = 'eval summaries';
export const ACC_MGR_READ_FAILED = 'Couldn\u2019t read {parts}: {message}';

// Fleet overview onboarding & environment scoping
export const ACC_FLEET_CONNECT_CLOUD_TITLE = 'Connect Google Cloud to see your fleet';
export const ACC_FLEET_CONNECT_CLOUD_BODY =
  'Fleet overview tracks deployed agents, live latency, spend, eval coverage, and governance across your Google Cloud projects.';
export const ACC_FLEET_CONNECT_CLOUD_ACTION = 'Connect Google Cloud';
export const ACC_FLEET_VIEW_LOCAL_AGENTS = 'View local agents';
export const accFleetConnectCloudLocalBody = (count: number): string =>
  `${mhPlural(count, 'local agent')} ready in All agents. Connect Google Cloud for deployed latency, spend, and governance.`;
export const ACC_FLEET_ZERO_BOTH_BODY =
  'Create a local agent with Agents CLI or connect Google Cloud to discover deployed agents.';
export const ACC_FLEET_ENV_EMPTY_TITLE = 'No agents in this environment';
export const ACC_FLEET_ENV_EMPTY_BODY = 'Try another environment filter or switch back to all environments.';
export const ACC_FLEET_ENV_CLEAR = 'Show all environments';
