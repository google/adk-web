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

// User-facing copy for the SDK history and agent family (`src/sdk/core/{observe,history,agent}/`): the words of a
// history entry, what undo and redo announce, the words that mark a destructive control for the agent bridge, what an
// approval announces, and the history and agent demos on the SDK gallery (`#/tune/sdk`). SDK code imports this file
// directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

// ── createHistory, describeEntry ──────────────────────────────────────────────────────────────────────
/** Who made a change, as a history entry names them. */
export const SDK_HISTORY_WHO = { agent: 'Agent', person: 'You' } as const;
/** An empty value (no selection), as a history entry shows it. */
export const SDK_HISTORY_NONE = 'none';
/** One history entry in words: "You set Region to Frankfurt", "Agent set Plan to Pro". */
export const sdkHistoryEntry = ({ who, label, value }: { who: string; label: string; value: string }) => `${who} set ${label} to ${value}`;
/** Said after Undo put a change back. */
export const sdkHistoryUndone = (entry: string) => `Undone: ${entry}`;
/** Said after Redo made a change again. */
export const sdkHistoryRedone = (entry: string) => `Redone: ${entry}`;

// ── createAgent ───────────────────────────────────────────────────────────────────────────────────────
/**
 * Words that mark a control as destructive when its name holds one as a whole word, so the agent bridge asks a person
 * before it presses it. Lower case. A `data-agent-confirm` mark and the kit's error-ink buttons count too.
 */
export const SDK_AGENT_DESTRUCTIVE_WORDS = [
  'delete',
  'remove',
  'discard',
  'revoke',
  'uninstall',
  'disconnect',
  'reset',
  'erase',
  'destroy',
  'purge',
  'archive',
  'unpublish',
  'terminate',
  'wipe',
] as const;
/** What an approval says a destructive step does when the page gave no `data-agent-confirm` text. */
export const sdkAgentConfirmFallback = (action: 'press' | 'setValue', label: string) => (action === 'setValue' ? `Change ${label}` : label);
/** Said when an agent's step waits for a person's approval. */
export const sdkAgentApprovalWaiting = (what: string) => `The agent asks for approval: ${what}`;
/** Said when a person approved or denied a waiting step. */
export const sdkAgentApproved = (what: string) => `Approved: ${what}`;
export const sdkAgentDenied = (what: string) => `Denied: ${what}`;

// ── History demo (`#/tune/sdk`) ───────────────────────────────────────────────────────────────────────
export const SDK_DEMO_HISTORY_TITLE = 'History with undo and redo';
export const SDK_DEMO_HISTORY_ORDER = 'Pipeline steps';
export const SDK_DEMO_HISTORY_REGION = 'Region';
export const SDK_DEMO_HISTORY_ITEMS = { intake: 'Intake', plan: 'Plan', search: 'Search', review: 'Review' } as const;
export const SDK_DEMO_HISTORY_REGIONS = { iowa: 'Iowa', frankfurt: 'Frankfurt', tokyo: 'Tokyo', sydney: 'Sydney' } as const;
export const SDK_DEMO_HISTORY_LOG = 'Changes';
export const SDK_DEMO_HISTORY_EMPTY = 'No changes yet. Move a step or pick a region.';
export const SDK_DEMO_HISTORY_UNDO = 'Undo';
export const SDK_DEMO_HISTORY_REDO = 'Redo';
export const sdkDemoHistoryHandle = (label: string) => `Move ${label}`;
/** The undone tail of the list, which Redo makes again. */
export const SDK_DEMO_HISTORY_UNDONE = 'Undone';

// ── Agent demo (`#/tune/sdk`) ─────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_AGENT_TITLE = 'Agent bridge with an approval step';
export const SDK_DEMO_AGENT_PAGE = 'Sample page';
export const SDK_DEMO_AGENT_PLAN = 'Plan';
export const SDK_DEMO_AGENT_PLANS = { starter: 'Starter', team: 'Team', scale: 'Scale' } as const;
export const SDK_DEMO_AGENT_NAME = 'Display name';
export const SDK_DEMO_AGENT_NAME_VALUE = 'Support agent';
export const SDK_DEMO_AGENT_SAVE = 'Save';
export const SDK_DEMO_AGENT_DELETE = 'Delete agent';
export const SDK_DEMO_AGENT_DELETE_CONFIRM = 'Deletes Support agent and its sessions';
export const SDK_DEMO_AGENT_DELETED = 'Support agent was deleted';
export const SDK_DEMO_AGENT_RESTORE = 'Restore';
export const SDK_DEMO_AGENT_TOOLS = 'Tools the page offers';
export const SDK_DEMO_AGENT_ASK = 'Ask the agent';
export const SDK_DEMO_AGENT_STAGE = 'Stage a plan change';
export const SDK_DEMO_AGENT_ASK_DELETE = 'Ask it to delete the agent';
export const SDK_DEMO_AGENT_STAGED = 'Staged by the agent';
export const SDK_DEMO_AGENT_KEEP = 'Keep';
export const SDK_DEMO_AGENT_REVERT = 'Revert';
export const SDK_DEMO_AGENT_APPROVE = 'Approve';
export const SDK_DEMO_AGENT_DENY = 'Deny';
export const SDK_DEMO_AGENT_WAITING = 'Waiting for your approval';
export const SDK_DEMO_AGENT_LOG = 'Agent log';
export const sdkDemoAgentResult = (ok: boolean, text: string) => (ok ? `Done: ${text}` : `Stopped: ${text}`);
export const sdkDemoAgentTool = (label: string, actions: string) => `${label}: ${actions}`;
export const SDK_DEMO_AGENT_UNNAMED = 'Unnamed control';
