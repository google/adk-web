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

// User-facing copy for the follow controls and Inspector's Activity tab.

export const ACTIVITY_TAB_LABEL = 'Activity';
export const ACTIVITY_NOW = 'Now';
export const ACTIVITY_EARLIER = 'Earlier';
export const ACTIVITY_NO_AGENT = 'No agent';
export const ACTIVITY_NO_AGENT_HINT = 'Ran outside an agent folder';
export const ACTIVITY_BUILT_IN = 'built-in';

export const ACTIVITY_EMPTY_TITLE = 'No commands yet.';
export const ACTIVITY_EMPTY_BEFORE = 'Run any agents-cli command; ';
export const ACTIVITY_EMPTY_CODE = 'AGENTS_CLI_ACC=0';
export const ACTIVITY_EMPTY_AFTER = ' turns this off.';

export const ACTIVITY_RUNNING = 'Running';
export const ACTIVITY_PASSED = 'Passed';
export const ACTIVITY_CANCELLED = 'Canceled';
export const ACTIVITY_FAILED = 'Failed';
export const ACTIVITY_ENDED = 'Ended, no result';
export const activityExit = (code: number) => `exit ${code}`;

export const ACTIVITY_CALLER_PERSON = 'You';
export const ACTIVITY_CALLER_ACC = 'Agent Command Center';

export const ACTIVITY_NOTICE_OPEN = 'Open';
export const activityNoticeEvalOpen = 'Open eval runs';
export const activityNoticeDeployOpen = 'Open deployments';

export const ACTIVITY_OFF_BEFORE = 'Auto-start is off in hub.yaml (';
export const ACTIVITY_OFF_CODE = 'acc_auto_start: false';
export const ACTIVITY_OFF_AFTER = ').';

export const ACTIVITY_UNSUPPORTED_BEFORE = 'This hub has no activity feed. Update agents-cli and run ';
export const ACTIVITY_UNSUPPORTED_CODE = 'agents-cli hub restart';
export const ACTIVITY_UNSUPPORTED_AFTER = '.';

export const activityPinTo = (app: string) => `Pin to ${app}`;
export const activityPinned = (app: string) => `Pinned to ${app}`;
export const ACTIVITY_FOLLOW_AGAIN = 'Follow again';
export const activityBackTo = (app: string) => `Back to ${app}`;
export const activityElsewhere = (n: number) => `${n} elsewhere`;
export const ACTIVITY_GO_TO = 'Go to';
export const activityGoToAria = (agents: string) => `Go to ${agents}`;
export const activitySwitched = (from: string, to: string) => (from ? `${from} \u203A ${to}` : to);
