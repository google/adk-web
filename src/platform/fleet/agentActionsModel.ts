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
 * Pure rules for the agent actions on an extension row (routes 17 and 18, `agent-actions/v1` and
 * `agent-action-result/v1`): which actions need a dialog first, and what an error means in words.
 */
import { HubError, type AgentActionInfo, type AgentActionParam, type AgentActionSpec, type AgentRow, type WaitingApproval } from '../../hub/index.ts';
import { fill } from '../shared/evalFormat.ts';
import { sinceTime } from '../core/format.ts';
import {
  ADK_FLEET_APPROVAL_ALLOW,
  ADK_FLEET_APPROVAL_CHOICE,
  ADK_FLEET_APPROVAL_DENY,
  ADK_FLEET_ACTION_CONFIRM_DEFAULT,
  ADK_FLEET_ACTION_ERR_CONFLICT,
  ADK_FLEET_ACTION_ERR_FAILED,
  ADK_FLEET_ACTION_ERR_FORBIDDEN,
  ADK_FLEET_ACTION_ERR_NEEDS_UPDATE,
  ADK_FLEET_ACTION_ERR_NOT_FOUND,
  ADK_FLEET_ACTION_ERR_OTHER,
  ADK_FLEET_ACTION_ERR_PARAM,
  ADK_FLEET_ACTION_ERR_REMOTE,
  ADK_FLEET_ACTION_ERR_TIMEOUT,
  ADK_FLEET_ACTION_ERR_UNKNOWN,
  ADK_FLEET_ACTION_TEXT_HINT,
  ADK_FLEET_ACTION_TEXT_PATTERN,
  ADK_FLEET_ACTION_TEXT_TOO_LONG,
} from '../../copy.ts';

/**
 * A row with the key the action routes need: an extension fleet's agent or the fleet's own row. The owning
 * extension's hook decides what fits each, so ACC asks for both and gates on no kind.
 */
export const hasActions = (row: AgentRow): row is AgentRow & { fleet: string } => !!row.fleet;

/** The row's main action: the first its extension marks `primary` (core sends at most one per row). */
export const primaryAction = (actions: readonly AgentActionSpec[]): AgentActionSpec | null => actions.find((a) => a.primary === true) ?? null;

/** Only https links open: the extension's page asks the person to sign in. */
export function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// Core's own words for an action it drops on the team instance (`remote_only` in cli/.../hub/actions.py).
const NOT_REMOTE = 'does not run on the team instance';

/**
 * Whether the hub listed no action because the team instance runs none of the extension's actions here: it dropped
 * each one the hook did not mark `"remote": true`, with a note saying so.
 */
export const noneRunRemotely = (actions: readonly AgentActionSpec[], notes: readonly string[]): boolean =>
  actions.length === 0 && notes.some((n) => n.includes(NOT_REMOTE));

type ChoiceParam = AgentActionParam & { choices: string[] };

const isChoice = (p: AgentActionParam): p is ChoiceParam => Array.isArray(p.choices);

/** Whether `p` picks zero or more choices as a comma-separated string. */
export const isMultiChoice = (p: AgentActionParam): p is ChoiceParam & { multi: true } => isChoice(p) && p.multi === true;

/** Initial param values for an action dialog: hook `default`s, overridden by `preset`. */
export function initialParamValues(action: AgentActionSpec, preset?: Readonly<Record<string, string>>): Record<string, string> {
  const initial: Record<string, string> = {};
  for (const p of dialogParams(action)) {
    if (Array.isArray(p.default)) initial[p.name] = p.default.join(',');
    else if (typeof p.default === 'string') initial[p.name] = p.default;
  }
  return { ...initial, ...preset };
}

/** Active warning lines for the choices currently picked for `param`. */
export function paramWarnings(param: AgentActionParam, value: string): string[] {
  if (!param.warnings || !isChoice(param) || !value) return [];
  const picked = isMultiChoice(param) ? value.split(',').filter(Boolean) : [value];
  const out: string[] = [];
  for (const choice of param.choices) {
    if (!picked.includes(choice)) continue;
    const text = Object.hasOwn(param.warnings, choice) ? param.warnings[choice] : undefined;
    if (typeof text === 'string' && text && !out.includes(text)) out.push(text);
  }
  return out;
}

/**
 * The parameters the dialog asks for, in the hook's order: one picked from the hub's `choices`, or free text the person
 * types (`text`). A parameter with neither is never asked for: the UI sends no value for it.
 */
export const dialogParams = (action: AgentActionSpec): AgentActionParam[] => action.params.filter((p) => isChoice(p) || p.text === true);

/** An action that runs nothing: it opens the dialog its `info` describes, and route 18 is never called for it. */
export const isInfoAction = (action: AgentActionSpec): action is AgentActionSpec & { info: AgentActionInfo } => action.result === 'info' && !!action.info;

/** Whether the action asks something first: a destructive one confirms, one with parameters collects them, an info one shows. */
export const needsDialog = (action: AgentActionSpec): boolean => isInfoAction(action) || action.destructive || dialogParams(action).length > 0;

/** The question a destructive action asks: the hub's own, else a plain one. */
export const confirmQuestion = (action: AgentActionSpec, agent: string): string | null =>
  action.destructive ? action.confirm || fill(ADK_FLEET_ACTION_CONFIRM_DEFAULT, { action: action.title, agent }) : null;

/** Whether `param` is enabled given the dialog's current `values`. */
export function isParamEnabled(param: AgentActionParam, values: Readonly<Record<string, string>>): boolean {
  if (!param.enabled_when) return true;
  return Object.entries(param.enabled_when).every(([dep, allowed]) => allowed.includes(values[dep] ?? ''));
}

/** The parameters the person still has to give: each enabled required one with no value yet. */
export const missingParams = (action: AgentActionSpec, values: Readonly<Record<string, string>>): string[] =>
  dialogParams(action)
    .filter((p) => p.required && isParamEnabled(p, values) && !values[p.name])
    .map((p) => p.name);

// Core's hard cap on a text param (`hub/action_text.py`), for a hub that sends no `max_length`.
export const MAX_TEXT_LENGTH = 1024;

/**
 * Why the dialog holds back a typed value, or null: too long, or not matching the hook's `pattern` (said in its
 * `hint` when it has one). Empty is `missingParams`' business. Core checks again and has the last word: a pattern
 * this browser can't compile is left to it.
 */
export function textProblem(p: AgentActionParam, value: string): string | null {
  if (p.text !== true || !value) return null;
  const max = p.max_length ?? MAX_TEXT_LENGTH;
  // Characters as core counts them (code points), not UTF-16 units.
  if ([...value].length > max) return fill(ADK_FLEET_ACTION_TEXT_TOO_LONG, { max: String(max) });
  // The browser's engine backtracks: with two or more variable repeats a value can take exponential time, so core alone checks it.
  if (p.pattern === undefined || variableRepeats(p.pattern) > 1) return null;
  let whole: RegExp;
  try {
    // Core's safe subset means what it means as a JavaScript `u` expression, matched against the whole value.
    whole = new RegExp('^(?:' + p.pattern + ')$', 'u');
  } catch {
    return null;
  }
  if (whole.test(value)) return null;
  return p.hint ? fill(ADK_FLEET_ACTION_TEXT_HINT, { hint: p.hint }) : fill(ADK_FLEET_ACTION_TEXT_PATTERN, { pattern: p.pattern });
}

/** The `?`, `*`, `+`, `{m,}` and `{m,n}` (m < n) repeats in a pattern, outside classes and escapes. */
function variableRepeats(pattern: string): number {
  let count = 0;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') i++;
    else if (inClass) inClass = c !== ']';
    else if (c === '[') {
      inClass = true;
      // A `]` first in a class is a literal one.
      if (pattern[i + 1] === '^') i++;
      if (pattern[i + 1] === ']') i++;
    } else if (c === '?' || c === '*' || c === '+') count++;
    else if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
      if (m && m[2] !== undefined && m[3] !== m[1]) count++;
    }
  }
  return count;
}

/** A hint completes "must be ...", so it starts lowercase; the line under the field starts it with a capital. */
export const hintLine = (hint: string | undefined): string | undefined => (hint ? hint[0].toUpperCase() + hint.slice(1) : undefined);

/** Only the parameters with a value go in the body. */
export const paramBody = (values: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));

/** What the hook said in a failed action's result, else the error's own message. */
export const hubReason = (err: unknown): string =>
  err instanceof HubError ? ((err.details as { result?: { message?: string } } | undefined)?.result?.message ?? err.message) : err instanceof Error ? err.message : '';

/** An error from either action route, as a sentence and whether the list of actions is now stale. */
export function actionFailure(err: unknown, action: Pick<AgentActionSpec, 'title'>, agent: string): { message: string; refresh: boolean } {
  const vars = { action: action.title, agent, reason: err instanceof Error ? err.message : '' };
  const say = (template: string, refresh = false) => ({ message: fill(template, vars).trim(), refresh });
  if (!(err instanceof HubError)) return say(ADK_FLEET_ACTION_ERR_OTHER);
  if (err.code === 'writes_refused') return say(ADK_FLEET_ACTION_ERR_REMOTE);
  switch (err.status) {
    case 403:
      return say(ADK_FLEET_ACTION_ERR_FORBIDDEN);
    case 400:
      return err.code === 'unknown_action' ? say(ADK_FLEET_ACTION_ERR_UNKNOWN, true) : say(ADK_FLEET_ACTION_ERR_PARAM);
    case 404:
      return say(ADK_FLEET_ACTION_ERR_NOT_FOUND, true);
    case 409:
      // An agent on an older build that must move first changed nothing.
      return err.code === 'needs_update' ? say(ADK_FLEET_ACTION_ERR_NEEDS_UPDATE) : say(ADK_FLEET_ACTION_ERR_CONFLICT, true);
    case 502:
      return say(ADK_FLEET_ACTION_ERR_FAILED);
    case 504:
      return say(ADK_FLEET_ACTION_ERR_TIMEOUT);
    default:
      return say(ADK_FLEET_ACTION_ERR_OTHER);
  }
}

// ── Approval actions (`kind: "approval"`): the tool calls waiting for the person, for Home's Needs you list ──

export type ApprovalAction = AgentActionSpec & { kind: 'approval'; waiting: WaitingApproval[] };
export type ApprovalDecision = 'allow' | 'deny';

/** An action that answers waiting tool calls: core holds it to one shape (`approval` and `decision`, never destructive). */
export const isApprovalAction = (action: AgentActionSpec): action is ApprovalAction => action.kind === 'approval' && Array.isArray(action.waiting);

/** Whether Home asks the row for its approval action: a row with a fleet key whose extension says approvals wait there. */
export const asksForApprovals = (row: AgentRow): row is AgentRow & { fleet: string } => hasActions(row) && (row.approvals_waiting ?? 0) > 0;

const DECISION_ORDER: readonly ApprovalDecision[] = ['allow', 'deny'];

/** The decisions the hook offers, Approve first. */
export const decisionsOf = (action: ApprovalAction): ApprovalDecision[] => {
  const offered = action.params.find((p) => p.name === 'decision')?.choices ?? [];
  return DECISION_ORDER.filter((d) => offered.includes(d));
};

export const decisionLabel = (decision: ApprovalDecision): string => (decision === 'allow' ? ADK_FLEET_APPROVAL_ALLOW : ADK_FLEET_APPROVAL_DENY);

/** What the dialog calls a param: the hook's `label`, else its name with `_` as spaces. */
export const paramLabel = (param: AgentActionParam): string => param.label || param.name.replace(/_/g, ' ');

/**
 * How the dialog's picker names a choice: an approval action's by what waits and its decisions in words, any other by
 * the hook's label for it (`labels`), else as sent.
 */
export function choiceLabel(action: AgentActionSpec, param: string, choice: string): string {
  if (!isApprovalAction(action)) {
    const labels = action.params.find((p) => p.name === param)?.labels;
    const label = labels && Object.hasOwn(labels, choice) ? labels[choice] : undefined;
    return typeof label === 'string' && label ? label : choice;
  }
  if (param === 'approval') {
    const waiting = action.waiting.find((w) => w.id === choice);
    return waiting ? fill(ADK_FLEET_APPROVAL_CHOICE, { title: waiting.title, when: sinceTime(waiting.since) }) : choice;
  }
  if (param === 'decision' && (choice === 'allow' || choice === 'deny')) return decisionLabel(choice);
  return choice;
}

/** One approval waiting for the person: what Home's Needs you list shows and answers. */
export interface WaitingItem {
  key: string;
  row: AgentRow & { fleet: string };
  action: ApprovalAction;
  approval: WaitingApproval;
}

/**
 * Every row's waiting approvals from its own extension's approval actions, each once (by extension, fleet and id, on
 * the first row that lists it), oldest first.
 */
export function waitingItems(lists: readonly { row: AgentRow & { fleet: string }; actions: readonly AgentActionSpec[] }[]): WaitingItem[] {
  const seen = new Set<string>();
  const items: WaitingItem[] = [];
  for (const { row, actions } of lists) {
    for (const action of actions) {
      if (!isApprovalAction(action) || (row.extension && action.extension !== row.extension)) continue;
      for (const approval of action.waiting) {
        const key = `${action.extension}\u0000${row.fleet}\u0000${approval.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ key, row, action, approval });
      }
    }
  }
  return items.sort((a, b) => a.approval.since - b.approval.since);
}

/**
 * Whether an answer failed because the approval no longer waits for the person: answered, expired or denied by a
 * pause since the list was read. Core says not found (or 400 when its list no longer offers the approval action at
 * all, or an older hub's bad value), and the extension not found or conflict.
 */
export function approvalGone(err: unknown): boolean {
  if (!(err instanceof HubError)) return false;
  if (err.status === 404 || err.status === 409) return true;
  return err.status === 400 && (err.code === 'bad_param' || err.code === 'unknown_action');
}
