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

/** User-facing copy for an extension's job dialog (route 18j: Publish an agent) and its Agents tab's bound sections. */

export const ACC_EXT_JOB_AGENT_LABEL = 'Agent';
export const ACC_EXT_JOB_AGENT_PLACEHOLDER = 'Pick an agent';
export const ACC_EXT_JOB_CHOICE_PLACEHOLDER = 'Select an option';
export const ACC_EXT_JOB_PICK_LABEL = 'Option';
export const ACC_EXT_JOB_NO_ACTIONS = 'This agent offers nothing to run here yet.';
export const ACC_EXT_JOB_LOADING_ACTIONS = 'Reading what this agent offers';
export const ACC_EXT_JOB_START = 'Start';
export const ACC_EXT_JOB_CONTINUE = 'Continue';
export const ACC_EXT_JOB_COPY = 'Copy';
export const ACC_EXT_JOB_TRY_AGAIN = 'Try again';
export const ACC_EXT_JOB_CANCEL = 'Cancel';
export const ACC_EXT_JOB_STOP = 'Stop';
export const ACC_EXT_JOB_DONE = 'Done';
export const ACC_EXT_JOB_OPEN_LINK = 'Open';
export const ACC_EXT_JOB_STARTING = 'Starting';
export const ACC_EXT_JOB_WAITING = 'Waiting for you';
export const ACC_EXT_JOB_STEP_PENDING = 'Pending';
export const ACC_EXT_JOB_STEP_DONE = 'Done';
export const ACC_EXT_JOB_STEP_FAILED = 'Failed';
export const ACC_EXT_JOB_SUCCEEDED = 'Finished.';
export const ACC_EXT_JOB_FAILED = "It didn't finish.";
export const ACC_EXT_JOB_STOPPED = 'Stopped. Start again to pick up where it left off.';
export const ACC_EXT_JOB_LOG_LABEL = 'What happened';
export const ACC_EXT_JOB_REMOTE_LEAD =
  'This runs on your own machine, where your local credentials live. Open Agent Command Center locally and start it there, or run it in a terminal:';
export const ACC_EXT_JOB_CLI_FALLBACK_LEAD =
  'This agent cannot be connected from Agent Command Center right now. Run it in a terminal instead:';
export const ACC_EXT_JOB_NO_AGENTS_CLI_LEAD =
  'No deployed agent is ready to connect yet. Deploy one first, or run this in a terminal:';
export const ACC_EXT_JOB_REMOTE_COMMAND = 'agents-cli hub serve';
export const accExtJobLead = (agent: string, choice?: string): string => (choice ? `${agent}: ${choice}` : agent);
export const accExtJobStepCount = (current: number, total: number, label?: string): string =>
  label ? `Step ${current} of ${total}: ${label}` : `Step ${current} of ${total}`;
export const accExtJobStepState = (title: string, state: string): string => `${title}: ${state}`;

export const accExtBoundEmptyTitle = (name: string): string => `No agent is connected through ${name} yet`;
export const accExtBoundEmptyBody = (ready: number): string =>
  ready === 0
    ? 'Deploy an agent first, then connect it here.'
    : ready === 1
      ? '1 agent is ready to connect.'
      : `${ready} agents are ready to connect.`;
export const ACC_EXT_BOUND_COL_AGENT = 'Agent';
export const ACC_EXT_BOUND_COL_DEFAULT = 'Status';
export const ACC_EXT_BOUND_NOT_CONFIGURED = 'Not configured';
export const ACC_EXT_BOUND_CONNECTED = 'Connected';
export const ACC_EXT_BOUND_NOT_READY = 'Not ready';
export const ACC_EXT_BOUND_ENABLE_CTA = 'Enable extension';
export const ACC_EXT_BOUND_NO_MATCH = 'No agents match the current filter.';
export const accExtBoundNotConfiguredBody = (name: string): string =>
  `Not connected to ${name} yet. Enable this agent to receive traffic and see metrics here.`;
export const accExtBoundRowCount = (count: number): string =>
  count === 1 ? '1 agent' : `${count.toLocaleString('en-US')} agents`;
export const accExtBoundCellLabel = (agent: string, state: string): string => `${agent}, ${state}`;
export const accExtBoundRowLabel = (agent: string, detail: string): string => `${agent}, ${detail}`;
