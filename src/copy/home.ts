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

import { ACC_PICK_AGENTS } from './w2.ts';

// Copy for Home.
// Re-exported from src/copy.ts: import it from there like any other string.

export const ADK_HOME_A_OPEN_AGENT = 'Open agent';
export const ADK_HOME_A_OPEN_FLEET = 'Open fleet';

/** Home Needs attention todo list. */
export const ACC_HOME_ATTENTION_TITLE = 'Needs attention';
export const ACC_HOME_ATTENTION_EMPTY = "You're all caught up. No failing deployments, regressions, or active alerts.";
export const ACC_HOME_ATTENTION_SHOW_MORE = 'Show more';
export const ACC_HOME_ATTENTION_SHOW_FEWER = 'Show less';
export const ACC_HOME_ATTENTION_UNDO = 'Undo';
export const ACC_HOME_ATTENTION_UNDO_ARIA = 'Undo last completed item';
/**
 * A Needs attention item's headline: the agent, then what is wrong with it, never a verb, since the CTAs on the item's
 * right are the actions.
 */
export const accAttentionDeployFailed = (agent: string): string => `Deployment failed: ${agent}`;
/** Missing deployment in a catalog row or hub signal: matches the unified "Deployment missing" label. */
export const accAttentionDeployMissing = (agent: string, env?: string | null): string =>
  env ? `Deployment missing (${env}): ${agent}` : `Deployment missing: ${agent}`;
export const accAttentionErrorRateHigh = (agent: string): string => `High error rate: ${agent}`;
export const accAttentionEvalRegressed = (agent: string): string => `Eval regressed: ${agent}`;
export const accAttentionEvalFailing = (agent: string): string => `Eval failing: ${agent}`;
export const accAttentionEvalInconclusive = (agent: string): string => `Eval inconclusive: ${agent}`;
export const accAttentionEvalAllErrored = (agent: string, trials?: number): string =>
  trials === 1
    ? `Eval errored on 1 trial: ${agent}`
    : trials && trials > 1
      ? `Eval errored on all ${trials} trials: ${agent}`
      : `Eval errored on all trials: ${agent}`;
export const accAttentionLatencyHigh = (agent: string): string => `High latency: ${agent}`;
/** A reason the hub or an extension words itself, followed by the agent it concerns (alone when it names the agent). */
export const accAttentionReported = (agent: string, reason: string): string =>
  !agent || reason.toLowerCase().includes(agent.toLowerCase()) ? reason : `${reason}: ${agent}`;
export const accHomeDoneCount = (count: number): string => `${count} done`;
export const accHomeTodoDoneLabel = (headline: string): string => `Complete: ${headline}`;
export const accHomeTodoDoneSharedLabel = (headline: string): string => `Complete for everyone: ${headline}`;
/** A Needs attention item's name: its headline and its CTA, what the item shows (no sub text). */
export const accHomeTodoRowLabel = (headline: string, actionLabel: string): string => `${headline}. ${actionLabel}`;

/** A tool call waiting for the person's answer, as a Needs attention item. */
export const accAttentionApprovalWaiting = (agent: string, title: string): string => `Approval waiting (“${title}”): ${agent}`;
export const accAttentionApprovalSince = (when: string): string => `waiting since ${when}`;
export const accAttentionApprovalDetail = (when: string, runtimeName: string, where: string, startedBy?: string): string =>
  `Waiting for your answer since ${when} on ${runtimeName}${where ? ` (${where})` : ''}.${startedBy ? ` Started by ${startedBy}.` : ''}`;
export const accAttentionApprovalAnswerAria = (decision: string, title: string, agent: string): string =>
  `${decision} ${title} for ${agent}`;
export const accAttentionApprovalDialogTitle = (title: string): string => `Approve ${title}?`;
export const accAttentionApprovalDialogLead = (agent: string, when: string): string => `${agent}, waiting since ${when}.`;
export const accAttentionApprovalAnswered = (approved: boolean, title: string, agent: string): string =>
  `${approved ? 'Approved' : 'Denied'} ${title} for ${agent}.`;
export const accAttentionApprovalGone = (title: string, agent: string): string =>
  `${title} for ${agent} is no longer waiting: it was answered or it expired.`;

// ── Home and Fleet ────────────────────────────────────────────────────────────────────────────────────────

/** Needs attention as a table and its Manager follow-ups. */
export const ACC_HV2_ATTENTION_COL_TASK = 'Task';
export const ACC_HV2_ATTENTION_COL_DETAILS = 'Details';
export const ACC_HV2_ATTENTION_COL_ACTIONS = 'Actions';
export const ACC_HV2_MARK_DONE = 'Complete';
export const ACC_HV2_MARK_DONE_SHARED = 'Complete for everyone';
export const ACC_HV2_COPY_COMMAND = 'Copy command';
export const ACC_HV2_COPIED = 'Copied';
export const ACC_HV2_MESSAGE_OWNER = 'Message owner';
export const accHv2Open = (page: string): string => `Open ${page}`;
export const accHv2CopyAria = (headline: string): string => `Copy the agents-cli command: ${headline}`;
/**
 * The page an attention row opens, by `HomeWorkTarget.page`, named as the left panel names it: its CTA reads
 * `Open <page>` (guard: `attentionTable.test.tsx`).
 */
export const ACC_HV2_PAGE_NAME: Readonly<Record<string, string>> = {
  overview: 'Overview',
  playground: 'Playground',
  capabilities: 'Capabilities',
  traces: 'Traces',
  'eval-runs': 'Evaluations',
  datasets: 'Datasets',
  deployments: 'Deployments',
  sessions: 'Sessions',
  logs: 'Logs',
  monitoring: 'Monitoring',
  instances: 'Instances',
  fleet: 'Fleet',
};
/** The agents-cli command a read-only follow-up copies (H6), by attention kind. */
export const accHv2LogsCommand = (agent: string): string => `agents-cli deployments logs --agent ${agent}`;
export const ACC_HV2_EVAL_COMMAND = 'agents-cli eval run --dataset tests/eval/datasets/smoke.json';

/**
 * Needs attention as a connected suggested-todo list. An item's CTA names where it
 * lands: `Open <page>` (`accHv2Open`) or `Compare runs`, never a bare `Open`.
 */
export const ACC_ATTENTION_CTA_FIX = 'Fix';
export const ACC_ATTENTION_CTA_COMPARE = 'Compare runs';
export const ACC_ATTENTION_MORE_DISMISS = 'Remove';
export const ACC_ATTENTION_MORE_COPY = 'Copy CLI command';
export const ACC_ATTENTION_MORE_HELPFUL = 'Helpful';
export const ACC_ATTENTION_MORE_UNHELPFUL = 'Not helpful';
export const ACC_ATTENTION_FEEDBACK_SAID = 'Thanks for the feedback';
export const ACC_ATTENTION_COPIED_SAID = 'Copied CLI command';
export const accAttentionFixAria = (headline: string): string => `${ACC_ATTENTION_CTA_FIX}: ${headline}`;
export const accAttentionMoreAria = (headline: string): string => `More options: ${headline}`;

/** The All agents table at scale. */
export const ACC_HV2_ALL_AGENTS_TITLE = 'All agents';
/**
 * The header of a table that lists agents takes Home's words for the same set: Builder Home's
 * title in Builder (`ACC_PICK_AGENTS`; Builder lists every hub agent), "All agents" in Manager.
 */
export const accAgentsTableTitle = (builder: boolean): string => (builder ? ACC_PICK_AGENTS : ACC_HV2_ALL_AGENTS_TITLE);
export const ACC_HV2_COL_AGENT = 'Agent';
export const ACC_HV2_COL_STATUS = 'Status';
export const ACC_HV2_COL_RUNTIME = 'Runtime';
export const ACC_HV2_COL_PASS = 'Pass rate';
export const ACC_HV2_COL_SPEND = 'Spend';
export const ACC_HV2_COL_SPEND_HINT = 'Spend this month: reported by an extension when available';
/** The Status words for a hub `unlisted` row (one term, "Discovered", never "unlisted"). */
export const ACC_HV2_STATUS_UNLISTED = 'Discovered';
/** The Status words for an Agent Registry entry whose catalog record is missing (`registered, no record`). */
export const ACC_HV2_STATUS_RECORD_MISSING = 'Record missing';
/**
 * A Status cell's words, kept concise: the cause in two or
 * three words; its hover card keeps the hub's sentence. Where an agent runs is the Runtime column's, never a status.
 */
export const ACC_HV2_STATUS_DEPLOY_FAILED = 'Deployment failed';
export const ACC_HV2_STATUS_DEPLOY_MISSING = 'Deployment missing';
export const ACC_HV2_STATUS_EVAL_REGRESSED = 'Eval regressed';
export const ACC_HV2_STATUS_EVAL_FAILING = 'Eval failing';
export const ACC_HV2_STATUS_ERROR_RATE = 'High error rate';
export const ACC_HV2_STATUS_LATENCY = 'High latency';
export const ACC_HV2_STATUS_APPROVAL = 'Approval waiting';
/**
 * A Status card's sentence when the hub gives none: it states the fact, never an action
 * label, and the cell's words come from the same cause.
 */
export const accHv2DeployFailedIn = (_env: string): string => 'Deployment failed';
export const accHv2DeployMissingIn = (env: string): string => `Deployment missing in ${env}`;
export const ACC_HV2_STATUS_APPROVAL_DETAIL = 'A tool call is waiting for approval';
export const accHv2EvalFell = (from: string, to: string): string => `Eval pass rate fell from ${from} to ${to}`;
export const accHv2EvalCasesRegressed = (n: number): string =>
  n === 1 ? '1 case that passed before fails now' : `${n} cases that passed before fail now`;
/** A local agent's failing latest eval, as its Status card says it. */
export const accHv2EvalFailingDetail = (passed: number, total: number): string => `Latest eval passed ${passed} of ${total} cases`;
export const accUnlistedStatusDetail = (runtime: string, where: string): string =>
  where
    ? `Running on ${runtime} (${where}). Add to Command Center to group environments, view fleet metrics, and run evals.`
    : `Running on ${runtime}. Add to Command Center to group environments, view fleet metrics, and run evals.`;
export const accRecordMissingStatusDetail = (runtime: string, where: string): string =>
  where
    ? `Registered in ${runtime} (${where}) without a Command Center record. Add to Command Center to group environments, view fleet metrics, and run evals.`
    : `Registered in ${runtime} without a Command Center record. Add to Command Center to group environments, view fleet metrics, and run evals.`;
export const ACC_HV2_RUNTIME_LOCAL = 'Local';
export const ACC_HV2_CLEAR_FILTERS = 'Clear filters';
export const ACC_HV2_EMPTY_TITLE = 'No agents yet';
export const ACC_HV2_EMPTY_BODY = 'Create an agent in your workspace and start the hub: every agent it reads lists here.';
export const ACC_HV2_EMPTY_COMMAND = 'agents-cli create my_agent';
/** An agents table row's name: the agent, its status, its lifecycle stage (none for an extension's agent) and runtime. */
export const accHv2RowLabel = (agent: string, status: string, stage: string | null, runtime: string): string =>
  [agent, status, stage, runtime].filter(Boolean).join(', ');
export const ACC_AGENTS_COLS_EDIT = 'Edit columns';
export const ACC_AGENTS_COLS_DIALOG_TITLE = 'Columns';
export const ACC_AGENTS_COLS_DIALOG_LEAD = 'Pick the fields this table shows';
export const ACC_AGENTS_COLS_DIALOG_LIST = 'Fields';
export const ACC_AGENTS_COLS_DIALOG_MIN = 'Pick at least one field';

export const ACC_HV2_FLEET_EMPTY_TITLE = 'No fleet to show yet';
export const ACC_HV2_FLEET_EMPTY_BODY = 'Start the hub over the projects you watch: every agent it reads lands on the map and in the table.';
export const ACC_HV2_FLEET_EMPTY_COMMAND = 'agents-cli hub serve';

/**
 * Centered hero search bar on Home: plain "Search" ghost text matching all search instances. The
 * result groups are shared with the unified search engine (`features/ask/unifiedSearch.ts`).
 */
export const ACC_HOME_SEARCH_PLACEHOLDER_BUILDER = 'Search';
export const ACC_HOME_SEARCH_LABEL = 'Search';
export const ACC_HOME_SEARCH_CLEAR = 'Clear search';
export const ACC_HOME_SEARCH_GROUP_AGENTS = 'Agents';
export const ACC_HOME_SEARCH_GROUP_DESTINATIONS = 'Views and extensions';
export const ACC_HOME_SEARCH_EMPTY = 'No matching agents, views, or extensions';
export const ACC_TOP_NAV_FLEET_OVERVIEW = 'Fleet overview';
export const ACC_TOP_NAV_NEW_VIEW = 'New view';
