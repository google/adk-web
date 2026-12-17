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

/** Copy for the attention-sorted All-agents Pick tables (Deployments, Traces, Monitoring, Playground, Inspect). */

export const ACC_AGENT_STAT_NONE = '–';

export const accPickOpen = (agent: string, section: string): string => `Open ${agent} in ${section}`;
export const ACC_PICK_NO_MATCH = 'No agents match';

export const ACC_PICK_STATUS = 'Status';
export const ACC_PICK_ENVS = 'Environments';
export const ACC_PICK_LAST_DEPLOY = 'Last deployment';
export const ACC_PICK_REQUESTS = 'Requests';
export const ACC_PICK_ERROR_RATE = 'Error rate';
export const ACC_PICK_P95 = 'p95 latency';

export const ACC_AGENT_DEPLOY_LIVE = 'Live';
export const ACC_AGENT_DEPLOY_UPDATING = 'Updating';
export const ACC_AGENT_DEPLOY_FAILED = 'Failed';
export const ACC_AGENT_DEPLOY_STOPPED = 'Stopped';

export const ACC_TRACES_PICK_TRACES = 'Traces';
export const ACC_TRACES_PICK_LAST = 'Last trace';
export const ACC_TRACES_PICK_FAILURE = 'Failure %';
export const accTracesPickWindow = (traces: number): string => `Over each agent's newest ${traces} traces`;
export const ACC_TRACES_PICK_RETRY = 'Retry';
export const ACC_TRACES_PICK_RATE_LIMITED = 'Rate limited';
export const ACC_TRACES_PICK_READ_ERROR = 'Could not read traces';
export const accTracesPickRateLimitedRetry = (seconds: number): string => `Rate limited, retry in ${seconds}s`;
export const accTracesPickRetryAgent = (agent: string): string => `Retry reading traces for ${agent}`;
export const accTracesPickOfAgentsUnread = (total: number, failed: number): string =>
  `of ${total} ${total === 1 ? 'agent' : 'agents'}, ${failed} could not be read`;
export const accPickRowsFailed = (count: number): string =>
  `Could not read ${count} ${count === 1 ? 'agent' : 'agents'}.`;

export const ACC_INSPECTOR_PICK_MODEL = 'Model';
export const ACC_INSPECTOR_PICK_TOOLS = 'Tools';
export const ACC_INSPECTOR_PICK_SUB_AGENTS = 'Sub-agents';

// A pick-table filter lists words its column shows, never a card name or a dash.
export const ACC_PICK_FILTER_ZERO_PCT = '0%';
export const ACC_PICK_FILTER_ABOVE_ZERO_PCT = 'Above 0%';
export const ACC_PICK_FILTER_ZERO = '0';
export const ACC_PICK_FILTER_ABOVE_ZERO = 'Above 0';
