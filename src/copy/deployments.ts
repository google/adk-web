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

// Copy seam for the Deployments table, the deployment page (Overview, Logs),
// and the retired Logs view strings moved into Deployments' Logs tab.
// Re-exported from src/copy.ts: import it from there like any other string.

export const ACC_AGENT_FACT_LAST_DEPLOY = 'Last deployment';
export const ACC_CLOUD_UNREACHABLE = 'Couldn’t check the Google Cloud connection';

export const ADK_DEPLOY_FACT_LIVE = 'Live state';
export const ADK_DEPLOY_COL_STARTED = 'Started';
export const ADK_DEPLOY_COL_TOOK = 'Took';
export const ADK_DEPLOY_COL_COMMIT = 'Commit';

export const ACC_O28S_RANGE_1H = 'Last hour';
export const ACC_O28S_RANGE_6H = 'Last 6 hours';
export const ACC_O28S_RANGE_1D = 'Last 24 hours';
export const ACC_O28S_RANGE_7D = 'Last 7 days';
export const ACC_O28S_RANGE_30D = 'Last 30 days';

const newRowsCount = (n: number) => (n > 99 ? '99+' : String(n));
export const accNewLogEntries = (n: number) => `${newRowsCount(n)} new ${n === 1 ? 'entry' : 'entries'}`;
export const accNewRowsShow = (label: string) => `Show ${label}`;

export const ACC_DEP_TABS_LABEL = 'Deployment details';
export const ACC_DEP_TAB_LOGS = 'Logs';
export const ACC_DEP_COL_ENDPOINT = 'Endpoint';
export const ACC_DEP_LOGS_SEARCH = 'Search';
export const accDepLogsWindow = (from: string, to: string) => `${from} to ${to}`;
export const ACC_DEP_LOGS_COPY_LINK = 'Copy Cloud Logging link';
export const ACC_DEP_LOGS_COPIED = 'Link copied';
export const ACC_DEP_LOGS_NO_MATCH = 'No entries match these filters.';
export const ACC_DEP_LOGS_RETRY = 'Try again';
export const ADK_LOGS_TELEMETRY_OFF_TITLE = 'Cloud Logging is turned off';
export const ADK_LOGS_TELEMETRY_OFF_BODY =
  'Cloud Logging API is disabled in {project}. Enable it to collect deployment logs.';
export const ADK_LOGS_ENABLED_EMPTY_BODY =
  'Cloud Logging is enabled, with no entries in this range. Widen the time range or read the stream from a terminal.';

export const ACC_DEP_TAB_OVERVIEW = 'Overview';
export const accDepOpenTitle = (title: string) => `Open ${title}`;
export const ACC_DEP_COPY_ENDPOINT = 'Copy endpoint';
export const ACC_DEP_ENDPOINT_COPIED = 'Endpoint copied';
export const ACC_DEP_COPY_IMAGE = 'Copy container image';
export const ACC_DEP_IMAGE_COPIED = 'Container image copied';
export const ACC_DEP_COPY_SA = 'Copy service account';
export const ACC_DEP_SA_COPIED = 'Service account copied';
export const ACC_DEP_OPEN_MONITORING = 'Open in Monitoring';
export const ADK_DEP_OPEN_IN_CONSOLE = 'Open in Console';
export const ACC_DEP_REVISION_NOT_READY = 'Not ready';

// The page's one table, the deployment page's sections and its Logs table.
export const ACC_DEP_TABLE_ARIA = 'This agent’s deployments';
export const ACC_DEP_COL_DEPLOYMENT = 'Deployment';
export const ACC_DEP_COL_RUNTIME = 'Runtime';
export const ACC_DEP_COL_ACTIONS = 'Actions';
export const ACC_DEP_DEPLOYS_TITLE = 'Deployments';
export const accDepRevisionsCount = (n: number) => `${n} ${n === 1 ? 'revision' : 'revisions'}`;
export const accDepDeploysCount = (n: number) => `${n} ${n === 1 ? 'deployment' : 'deployments'}`;
export const ACC_DEP_EVIDENCE = 'Evidence';
export const ACC_DEP_CHANNEL = 'Channel';
export const ACC_DEP_LOGS_TABLE_ARIA = 'Log entries';

export const ADK_DEPLOY_DIALOG_ENV = 'Environment';
export const ADK_DEPLOY_DIALOG_ENV_CUSTOM = 'Custom environment';
export const ADK_DEPLOY_DIALOG_ENV_CUSTOM_NAME = 'Environment name';
export const ADK_DEPLOY_DIALOG_ENV_CUSTOM_HELP = 'Declare create_params.environments.<name>.tier (dev, staging, or prod) in agents-cli-manifest.yaml.';
export const ACC_ENV_TIER_LABEL = 'Environment tier';
export const ACC_ENV_TIER_UNSET = 'Tier not set';
export const ADK_DEPLOY_DIALOG_AGENT_IDENTITY = 'Enable agent identity';
export const ADK_DEPLOY_DIALOG_INGRESS = 'Ingress';
export const ADK_DEPLOY_DIALOG_INGRESS_ALL = 'All (public internet)';
export const ADK_DEPLOY_DIALOG_INGRESS_INTERNAL_GCLB = 'Internal and Cloud Load Balancing';
export const ADK_DEPLOY_DIALOG_INGRESS_INTERNAL = 'Internal only';
export const ADK_DEPLOY_DIALOG_IAP = 'Protect with Identity-Aware Proxy';
export const ADK_DEPLOY_DIALOG_STARTING = 'Starting deployment…';
export const ADK_DEPLOY_DIALOG_CANCEL = 'Cancel deployment';
export const ADK_DEPLOY_DIALOG_CANCELLING = 'Canceling…';
export const ADK_DEPLOY_DIALOG_CANCELLED = 'Deployment canceled';
export const ADK_DEPLOY_DIALOG_INTERRUPTED = 'Deployment interrupted: the stream closed before the deployment finished. Check Deployments for its final state.';
export const ADK_DEPLOY_DIALOG_LOG_WAIT = 'Waiting for output…';
export const ADK_DEPLOY_DIALOG_VIEW_LOG = 'View log';
/** The deploy log's last line when a deploy (deploy/v1 `result`) reports where the agent runs. */
export const ADK_DEPLOY_DIALOG_RESULT_URL = 'Deployed: {url}';
/** The deploy log's last line when a deploy fails (deploy/v1 `error`) during a named step, such as `deploy`. */
export const ADK_DEPLOY_DIALOG_ERROR_AT_STEP = 'Failed at {step}: {message}';
/** Status mark when GCP deploy succeeded but the ACC catalog record was not written. */
export const ADK_DEPLOY_DIALOG_SUCCEEDED_WITH_WARNING = 'Deployed, not listed in Agent Command Center';
/** Fallback warning when `deploy/v1` result reports `status: "deployed"` with `record: null` and no detailed warning log. */
export const ADK_DEPLOY_DIALOG_RECORD_MISSING = 'Deployed to Google Cloud, but no Agent Command Center catalog record was written. Check the deployment output.';
/** Inline validation error when creating a new Agent Runtime instance with a name already used in the same region. */
export const ADK_DEPLOY_DIALOG_DISPLAY_NAME_EXISTS =
  'An instance named "{name}" already exists in {region}. Choose a different name, or select the existing instance to update it.';
/** Helper text under the locked Display name field when updating an existing Agent Runtime instance. */
export const ADK_DEPLOY_DIALOG_DISPLAY_NAME_LOCKED_HELP = 'Updating an existing instance keeps its current display name.';

// Revisions master-detail split view and metadata labels
export const ACC_DEP_TAB_REVISIONS = 'Revisions';
export const ACC_DEP_REVISIONS_FILTER_PLACEHOLDER = 'Filter revisions';
export const ACC_DEP_REVISIONS_SPLIT_LABEL = 'Resize revisions list and detail panes';
export const ACC_DEP_REVISIONS_BACK = 'All revisions';
export const ACC_DEP_REVISIONS_VIEW_LOGS = 'View logs';
export const ACC_DEP_REVISIONS_LOADING = 'Loading revisions';
export const ACC_DEP_REVISIONS_NO_MATCH = 'No revisions match your filter.';
export const ACC_DEP_REV_COL_REVISION = 'Revision';
export const ACC_DEP_REV_COL_TRAFFIC = 'Traffic';
export const ACC_DEP_REV_COL_DEPLOYED = 'Deployed';
export const ACC_DEP_REV_SORT_DEPLOYED = 'Sort revisions by deploy time';
export const ACC_DEP_REV_DEPLOYED_BY = 'Deployed by';
export const ACC_DEP_REV_RETIRED = 'Retired';
export const ACC_DEP_REV_PENDING = 'Pending';
export const ACC_DEP_REV_SECTION_GENERAL = 'General';
export const ACC_DEP_REV_SECTION_COMPUTE = 'Compute & Scaling';
export const ACC_DEP_REV_SECTION_SECURITY = 'Security & Networking';
export const ACC_DEP_REV_SECTION_ENV = 'Environment & Secrets';
export const ACC_DEP_REV_TRAFFIC = 'Traffic';
export const ACC_DEP_REV_IMAGE = 'Container image';
export const ACC_DEP_REV_FRAMEWORK = 'Framework';
export const ACC_DEP_REV_CPU = 'CPU';
export const ACC_DEP_REV_MEMORY = 'Memory';
export const ACC_DEP_REV_MIN_INSTANCES = 'Min instances';
export const ACC_DEP_REV_MAX_INSTANCES = 'Max instances';
export const ACC_DEP_REV_CONCURRENCY = 'Concurrency';
export const ACC_DEP_REV_TIMEOUT = 'Request timeout';
export const ACC_DEP_REV_PORT = 'Port';
export const ACC_DEP_REV_SERVICE_ACCOUNT = 'Service account';
export const ACC_DEP_REV_IDENTITY_TYPE = 'Identity type';
export const ACC_DEP_REV_IDENTITY_AGENT = 'Agent identity';
export const ACC_DEP_REV_IDENTITY_SA = 'Service account';
export const ACC_DEP_REV_INGRESS = 'Ingress';
export const ACC_DEP_REV_INGRESS_PSC = 'Private Service Connect';
export const ACC_DEP_REV_ENV_KEYS = 'Environment variable keys';
export const ACC_DEP_REV_SECRET_KEYS = 'Secret keys';

export const ADK_DEPLOY_STATE_DEPLOYING = 'Deploying';
export const ADK_DEPLOY_DIALOG_SERVICE_UPDATES_EXISTING =
  'Updates existing Cloud Run service "{service}" with a new revision.';
export const ADK_DEPLOY_DIALOG_SERVICE_CREATES_NEW = 'Creates a new Cloud Run service named "{service}".';

export const ACC_DEP_ROLLOUT_TITLE_RUNNING = 'Deploying to {target}';
export const ACC_DEP_ROLLOUT_TITLE_SUCCEEDED = 'Deploy succeeded';
export const ACC_DEP_ROLLOUT_TITLE_FAILED = 'Deploy failed';
export const ACC_DEP_ROLLOUT_TITLE_CANCELLED = 'Deploy cancelled';
export const ACC_DEP_ROLLOUT_TITLE_INTERRUPTED = 'Deploy interrupted';
export const ACC_DEP_ROLLOUT_RUNNING_REMOTE = 'A deployment is in progress. Live status updates automatically.';
export const ACC_DEP_ROLLOUT_STEP_VALIDATE = 'Validate configuration';
export const ACC_DEP_ROLLOUT_STEP_REGISTER = 'Register deployment';
export const ACC_DEP_ROLLOUT_STEP_DEPLOY = 'Build and deploy';
export const ACC_DEP_ROLLOUT_STEP_RECORD = 'Update catalog record';
export const ACC_DEP_ROLLOUT_SHOW_LOG = 'Show log';
export const ACC_DEP_ROLLOUT_HIDE_LOG = 'Hide log';
export const ACC_DEP_ROLLOUT_DISMISS = 'Dismiss';
export const ACC_DEP_ROLLOUT_ENDPOINT_PENDING = 'Pending';
export const accDepRegionProjectTip = (project: string) => `Project: ${project}`;
