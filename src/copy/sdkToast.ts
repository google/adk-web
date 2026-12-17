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

// User-facing copy for the SDK toast pattern (`src/sdk/patterns/toast/`): what a screen reader hears and the gallery
// demo. SDK code imports this file directly, never the src/copy.ts barrel. Keep every export name unique across
// copy/*.ts.

/** The toast's landmark name: a screen reader lists the toast as this region while it shows. */
export const SDK_TOAST_REGION_LABEL = 'Notifications';
/**
 * Read after the message when the toast has an action, so a screen reader user knows the action exists and how to
 * reach it before the toast leaves. `{action}` is the action's label, `{shortcut}` the key that moves focus to it.
 */
export const SDK_TOAST_ACTION_HINT = '{action}: press {shortcut}';

// Gallery demo
export const SDK_DEMO_TOAST_TITLE = 'Toasts';
export const SDK_DEMO_TOAST_HINT =
  'Remove an agent: the toast says so and offers Undo, which puts the agent back in its place. Point at the toast or move focus into it and it waits. Press F6 to reach Undo, Escape to dismiss.';
export const SDK_DEMO_TOAST_AGENTS = ['Invoice triage', 'Billing assistant', 'Support router', 'Travel planner'] as const;
export const SDK_DEMO_TOAST_REMOVE = 'Remove';
export const SDK_DEMO_TOAST_REMOVED = 'Removed {name}';
export const SDK_DEMO_TOAST_UNDO = 'Undo';
export const SDK_DEMO_TOAST_RUN = 'Show the eval look';
export const SDK_DEMO_TOAST_RUN_DONE = 'Eval run finished: 11 of 12 cases passed';
export const SDK_DEMO_TOAST_RUN_OPEN = 'Open run';
export const SDK_DEMO_TOAST_EMPTY = 'Every agent is removed. Undo the last removal to bring one back.';
/** The empty list's action in the toast demo: puts the sample rows back, and takes focus after the last removal. */
export const SDK_DEMO_TOAST_RESET = 'Restore all';
/** The accessible name of a demo row's Remove button: `{name}` is the agent. */
export const SDK_DEMO_TOAST_REMOVE_NAMED = 'Remove {name}';
