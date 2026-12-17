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

// Copy strings for the Cmd+K command bar & search.
// Re-exported from src/copy.ts: import from there like any other string.

const askPlural = new Intl.PluralRules('en-US');
const askCount = (n: number, one: string, other: string) =>
  `${n.toLocaleString('en-US')} ${askPlural.select(n) === 'one' ? one : other}`;

// ── Chips (adk/ask/askChips.ts): what a filter reads as ──────────────────────────────────────────────────────────
export const accAskChipSpendOver = (usd: string) => `Spend over ${usd}`;
export const accAskChipSpendUnder = (usd: string) => `Spend under ${usd}`;
export const accAskChipPassUnder = (pct: string) => `Pass rate under ${pct}`;
export const accAskChipAdkBelow = (version: string) => `ADK below ${version}`;
export const accAskChipCheckIn = (days: number) => `No check-in for ${askCount(days, 'day', 'days')}`;
export const accAskChipField = (field: string, value: string) => `${field}: ${value}`;
export const accAskChipText = (text: string) => `Contains “${text}”`;
export const ACC_ASK_CHIP_EVALS_NONE = 'No evals';
export const ACC_ASK_CHIP_EVALS_SOME = 'Has evals';
export const ACC_ASK_CHIP_POLICY_BAD = 'Out of policy';
export const ACC_ASK_CHIP_POLICY_OK = 'In policy';
export const ACC_ASK_CHIP_CVES = 'Open CVEs';
export const ACC_ASK_CHIP_IDENTITY_NONE = 'No agent identity';
export const ACC_ASK_CHIP_GUARDRAILS_OFF = 'Guardrails off';
export const ACC_ASK_CHIP_ENV_PROD = 'In production';
export const ACC_ASK_CHIP_ENV_STAGING = 'In staging';
export const ACC_ASK_CHIP_ENV_NONE = 'Never deployed';
export const ACC_ASK_CHIP_MINE = 'Mine';
export const ACC_ASK_CHIP_OUTCOME_ERROR = 'Failed';
export const ACC_ASK_CHIP_OUTCOME_NO_REPLY = 'No reply';
export const ACC_ASK_CHIP_OUTCOME_REPLIED = 'Replied';
export const ACC_ASK_F_AGENT = 'Agent';
export const ACC_ASK_F_OWNER = 'Owner';
export const ACC_ASK_F_UNIT = 'Business unit';
export const ACC_ASK_F_TEAM = 'Team';
export const ACC_ASK_F_RUNTIME = 'Runtime';
export const ACC_ASK_F_USER = 'User';
export const ACC_ASK_TIME_1H = 'Last hour';
export const ACC_ASK_TIME_TODAY = 'Today';
export const ACC_ASK_TIME_YESTERDAY = 'Yesterday';
export const ACC_ASK_TIME_24H = 'Last 24 hours';
export const ACC_ASK_TIME_7D = 'Last 7 days';
export const ACC_ASK_TIME_30D = 'Last 30 days';
export const ACC_ASK_RUNTIME_AGENT_RUNTIME = 'Agent Runtime';
export const ACC_ASK_RUNTIME_CLOUD_RUN = 'Cloud Run';
export const ACC_ASK_RUNTIME_GKE = 'GKE';
export const ACC_ASK_RUNTIME_LOCAL = 'Local';

// ── Resolver (adk/ask/askResolver.ts): results and Read as ──────────────────────────────────────────────────────
export const accAskActionRunEvals = (agent: string) => `Run evals on ${agent}`;
export const accAskActionRunEvalsMany = (n: number) => `Run evals on ${askCount(n, 'agent', 'agents')}`;
export const accAskActionDeploy = (agent: string) => `Deploy ${agent}`;
export const accAskActionEvalSet = (agent: string) => `Make an eval set from ${agent}’s failed sessions`;
export const accAskActionNewSession = (agent: string) => `New session with ${agent}`;
export const ACC_ASK_ACTION_ADD_AGENT = 'Add an agent to the hub';
export const accAskCountAgents = (n: number) => askCount(n, 'agent', 'agents');
export const accAskSearchFleet = (text: string) => `Search the fleet for “${text}”`;
export const ACC_ASK_READ_RUN_EVALS = 'Run evals';
export const ACC_ASK_READ_DEPLOY = 'Deploy';
export const ACC_ASK_READ_EVAL_SET = 'Make an eval set';
export const ACC_ASK_READ_NEW_SESSION = 'New session';
export const ACC_ASK_READ_ADD_AGENT = 'Add agent';
export const ACC_ASK_DETAIL_OPENS_RUN = 'Opens Evaluations';
export const ACC_ASK_DETAIL_OPENS_DEPLOY = 'Opens Deployments';
export const ACC_ASK_DETAIL_OPENS_DATASETS = 'Opens Datasets';
export const ACC_ASK_DETAIL_COPIES = 'Copies the command';
export const ACC_ASK_DETAIL_READ_ONLY = 'Read-only: copies the command';
export const ACC_ASK_DETAIL_SAMPLE_AGENT = 'Sample agent, on the fleet';
export const ACC_ASK_PROD_SCOPE = 'Production';

// ── Read as (adk/ask/AskReadAs.tsx) ──────────────────────────────────────────────────────────────────────────────
export const ACC_ASK_READ_AS = 'Read as';
export const accAskReadUnparsed = (word: string) => `“${word}”`;
export const accAskNotRead = (words: string) => `Not read: ${words}`;
export const accAskGuessed = (label: string) => `${label} (guessed)`;
export const accAskIgnored = (label: string) => `${label} (not used here)`;

// ── Command bar (adk/ask/AccCommandBar.tsx) ──────────────────────────────────────────────────────────────────────
export const ACC_ASK_BAR_LABEL = 'Go to';
export const ACC_ASK_BAR_PLACEHOLDER = 'Search';
export const ACC_ASK_BAR_READ_HINT = 'Try an agent, a page, a filter, and a time: “billing traces today”';
export const ACC_ASK_BAR_CLOSE = 'Close Go to';
export const ACC_ASK_BAR_ALL_AGENTS = 'all agents';
export const accAskBarScope = (agent: string) => `In ${agent}`;
export const ACC_ASK_BAR_SCOPE_REMOVE = 'Search all agents';
export const ACC_ASK_BAR_GO = 'Go to';
export const ACC_ASK_BAR_ACTIONS = 'Actions';
export const ACC_ASK_BAR_AGENTS = 'Agents';
export const ACC_ASK_GROUP_VIEWS = 'Views';
export const ACC_ASK_GROUP_SWITCH_AGENT = 'Switch agent';
export const ACC_ASK_STATUS_EVALUATING = 'Evaluating';
export const ACC_ASK_STATUS_DEPLOYING = 'Deploying';
export const ACC_ASK_STATUS_RUNNING = 'Running';
export const accAskExtNoticeWaiting = (count: number) => `${count.toLocaleString('en-US')} waiting`;
export const accAskExtNoticeIssues = (count: number) => askCount(count, 'issue', 'issues');
export const ACC_ASK_BAR_COPY_LINK = 'Copy link';
export const ACC_ASK_BAR_COPY_COMMAND = 'Copy command';
export const ACC_ASK_BAR_COPIED_LINK = 'Link copied';
export const ACC_ASK_BAR_COPIED_COMMAND = 'Command copied';
export const ACC_ASK_BAR_HINT_GO = 'Go';
export const ACC_ASK_BAR_HINT_NARROW = 'Search in this agent';
export const ACC_ASK_CONFIRMS = 'Requires confirmation';
export const accAskBarAnnounce = (n: number, top: string) => `${askCount(n, 'result', 'results')}. First: ${top}`;
export const accAskBarNoMatch = (text: string) =>
  `No place matches “${text}”. Try an agent, a view, or a filter, like “billing deployments”.`;
export const ACC_ASK_KEY_COPY_LINK = '⌘C';
export const ACC_ASK_KEY_COPY_COMMAND = '⌘⇧C';
export const ACC_ASK_KEY_GO = '↵';
export const ACC_ASK_KEY_NARROW = 'Tab';
export const ACC_ASK_KEY_CLOSE = 'esc';
export const ACC_ASK_NOTHING_HIGHLIGHTED = 'Highlight a result to copy its link or command';
