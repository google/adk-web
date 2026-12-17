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

// User-facing copy for Data sources readiness and setup.

export const ACC_SOURCES_PAGE_TITLE = 'Data sources';
export const ACC_SOURCES_PAGE_LEAD = 'Check which Google Cloud APIs, permissions, and services back your fleet metrics and signals.';
export const ACC_SOURCES_CHECK_AGAIN = 'Check again';
export const ACC_SOURCES_SET_UP = 'Set up';
export const ACC_SOURCES_HOW_TO_SET_UP = 'How to set up';
export const ACC_SOURCES_RUN_SETUP = 'Confirm and run setup';
export const ACC_SOURCES_CANCEL = 'Cancel';
export const ACC_SOURCES_DONE = 'Done';
export const ACC_SOURCES_STOP = 'Stop';
export const ACC_SOURCES_CANCELLING = 'Stopping';
export const ACC_SOURCES_OPEN_CONSOLE = 'Open in Cloud Console';
export const ACC_SOURCES_READ_DOCS = 'Read docs';
export const ACC_SOURCES_CLI_LABEL = 'Shell command';

export const ACC_SOURCES_FILTER_ALL = 'All';
export const ACC_SOURCES_FILTER_READY = 'Ready';
export const ACC_SOURCES_FILTER_NEEDS_SETUP = 'Needs setup';
export const ACC_SOURCES_FILTER_NO_ACCESS = 'No access';
export const ACC_SOURCES_FILTER_UNAVAILABLE = 'Unavailable';
export const ACC_SOURCES_FILTER_OFF = 'Off';

export const ACC_SOURCES_STATUS_LABELS = {
  ready: 'Ready',
  needs_setup: 'Needs setup',
  no_access: 'No access',
  unavailable: 'Unavailable',
  off: 'Off',
} as const;

export const ACC_SOURCES_CATEGORY_LABELS = {
  reliability: 'Reliability',
  quality: 'Quality',
  cost: 'Cost',
  security: 'Security',
  governance: 'Governance',
  deploy: 'Deploy',
  state: 'State',
} as const;

export const ACC_SOURCES_KIND_LABELS = {
  api: 'Google Cloud API',
  iam_role: 'IAM role',
  tier: 'Product tier',
  billing: 'Billing',
  allowlist: 'Allowlist',
  config: 'Configuration',
} as const;

export const ACC_SOURCES_WHO_LABELS = {
  self: 'Self-serve',
  project_admin: 'Ask your project admin',
  org_admin: 'Ask your org admin',
  billing_admin: 'Ask your billing admin',
} as const;

export const ACC_SOURCES_SELF_SERVE_BADGE = 'Free, reversible setup';
export const ACC_SOURCES_FEEDS_LABEL = 'Feeds';
export const ACC_SOURCES_PROJECT_LABEL = 'Project';
/** A ready source's card CTA: the same setup dialog, which then lists every requirement as satisfied. */
export const ACC_SOURCES_VIEW_SETUP = 'View setup';
export const ACC_SOURCES_NOTES_SECTION = 'Notes';
export const ACC_SOURCES_EMPTY = 'No data sources match this filter.';
export const ACC_SOURCES_LOADING = 'Checking data sources';
export const ACC_SOURCES_SATISFIED = 'Satisfied';
export const ACC_SOURCES_MISSING = 'Missing';
export const ACC_SOURCES_FREE_REVERSIBLE_LEAD =
  'Only free, reversible API enablement steps run automatically. Paid tiers, allowlists, and IAM role grants stay manual.';
export const ACC_SOURCES_MANUAL_ONLY_LEAD =
  'This source requires manual changes by an administrator or in Cloud Console. After completing them, check readiness again.';
export const ACC_SOURCES_READ_ONLY_NOTE =
  'Changes are disabled in this view. Run this command in a local terminal, or contact your project administrator.';
export const ACC_SOURCES_READY_LEAD = 'All requirements for this source are satisfied';
export const ACC_SOURCES_JOB_STARTING = 'Starting setup job';
export const ACC_SOURCES_JOB_RUNNING = 'Running free setup steps';
export const ACC_SOURCES_JOB_SUCCEEDED = 'Setup finished';
export const ACC_SOURCES_JOB_FAILED = 'Setup failed';
export const ACC_SOURCES_JOB_CANCELLED = 'Setup canceled';
export const ACC_SOURCES_JOB_OUTPUT = 'Setup output';
export const ACC_SOURCES_JOB_LOG_WAIT = 'Waiting for setup output';
export const ACC_SOURCES_CHECK_FAILED = 'Couldn’t refresh source status';
export const ACC_SOURCES_NOT_SET_UP = 'Not set up';
export const ACC_SOURCES_CONNECTION_TITLE = 'Google Cloud';
export const ACC_SOURCES_ACCOUNT_MENU_ALL_READY = 'All ready';
export const ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED = 'Not connected';
export const ACC_ACCOUNT_MENU_ARIA = 'Account menu';
export const ACC_MANAGE_PROJECTS = 'Manage projects';
export const ACC_PROJECTS_DIALOG_TITLE = 'Manage projects';
export const ACC_PROJECTS_SEARCH_LABEL = 'Search projects';
export const ACC_PROJECTS_SEARCH_PLACEHOLDER = 'Filter by name or project ID';
export const ACC_PROJECTS_SECTION_PINNED = 'Pinned';
export const ACC_PROJECTS_SECTION_SUGGESTED = 'Suggested from your workspace';
export const ACC_PROJECTS_SECTION_RECENT = 'Recent';
export const ACC_PROJECTS_SECTION_ALL = 'All projects';
export const ACC_PROJECTS_EMPTY = 'No matching projects found. Type a project ID to select it.';
export const ACC_PROJECTS_TRUNCATED = 'Showing the first matches. Keep typing to narrow results.';
export const ACC_PROJECTS_NONE_SELECTED = 'No project selected';
export const accProjectsPinAria = (project: string) => `Pin ${project}`;
export const accProjectsUnpinAria = (project: string) => `Unpin ${project}`;
export const accProjectSwitched = (project: string) => `Switched to ${project}`;

export const accSourcesAccountMenuNeedsSetup = (count: number) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'needs' : 'need'} setup`;

export const accSourcesNeedSetup = (count: number) =>
  `Data sources: ${count.toLocaleString('en-US')} ${count === 1 ? 'needs' : 'need'} setup`;
export const accSourcesSetupActionAria = (label: string) => `${ACC_SOURCES_SET_UP} ${label}`;

export const accSourcesDialogTitle = (label: string) => `Set up ${label}`;
export const accSourcesCostNote = (note: string) => `Cost: ${note}`;
/** A source card's summary line, in its title's hover card: what the source feeds. */
export const accSourcesFeeds = (feeds: readonly string[]) => `Feeds ${feeds.join(', ')}`;
/** A requirement's meta line, in its hover card: its kind and id ("Google Cloud API: cloudtrace.googleapis.com"). */
export const accSourcesRequirementMeta = (kind: string, id: string) => `${kind}: ${id}`;
export const accSourcesCommandHint = (sourceId: string, project?: string | null) =>
  project
    ? `agents-cli sources setup ${sourceId} --project ${project} --yes`
    : `agents-cli sources setup ${sourceId} --yes`;
