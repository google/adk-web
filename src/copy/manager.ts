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

// Copy strings for the Manager views.
// Re-exported from src/copy.ts: import it from there like any other string.

// Shared Manager chrome, follow-ups, teams, and pagination
export const ACC_MGR_COL_AGENT = 'Agent';
export const ACC_MGR_COL_RUNTIME = 'Runtime';
/** The agents table's Region filter group (under Runtime): Home lists every region, the table narrows. */
export const ACC_FLEET_FILTER_REGION = 'Region';
export const ACC_MGR_COL_STATUS = 'Status';
export const ACC_MGR_COL_OWNER = 'Owner';
export const ACC_MGR_COL_TEAM = 'Team';
export const ACC_MGR_UNASSIGNED_TEAM = 'Unassigned';

export const accMgrCopyCommandAria = (agent: string, command: string) => `Copy command for ${agent}: ${command}`;
export const accMgrMessageOwnerAria = (owner: string, agent: string) => `Message ${owner} about ${agent}`;
export const accMgrMessageSubject = (topic: string, agent: string) => `[Agent Command Center] ${topic}: ${agent}`;
export const ACC_MGR_SHOW_MORE = 'Show more';

// Empty team scope
export const ACC_MGR_TEAM_EMPTY_TITLE = 'No agents in this team';
export const ACC_MGR_TEAM_EMPTY_BODY =
  'No projects in this team report agents yet. View all projects to see your fleet.';
export const ACC_MGR_TEAM_CLEAR = 'View all projects';

// Teams section

// Fleet health / ManagerHome
export const ACC_MGR_HOME_EMPTY_TITLE = 'Connect your fleet to view health';
export const ACC_MGR_HOME_EMPTY_BODY =
  'Start the local hub or register deployed agents to track health, spend, and eval coverage.';
export const ACC_MGR_HOME_STEP_HUB_CMD = 'agents-cli hub serve';

// Range options shared by Manager Operate & Quality pages

// Alerts
export const ACC_MGR_ALERTS_COL_DETAIL = 'Signal';
export const ACC_MGR_ALERTS_STATE_FIRING = 'Firing';
export const ACC_MGR_ALERTS_STATE_FAILED = 'Failed';
export const accMgrLogsCmd = (agent: string) => `agents-cli deployments logs --agent ${agent}`;

// Production health

// Cost and budgets
export const ACC_MGR_COST_KPI_SPEND = 'Spend to date';
export const ACC_MGR_COST_MODELS_TITLE = 'Spend by model';
export const ACC_MGR_COST_MODEL_UNKNOWN = 'Model not recorded';
export const ACC_MGR_COST_MODEL_OTHER = 'Other / not attributed';
export const ACC_MGR_SUB_ONE_PCT = '<1%';

// Eval trends
export const ACC_MGR_TRENDS_COL_DELTA = 'vs baseline';
export const ACC_MGR_TRENDS_STATUS_NO_RUNS = 'No runs';

// Eval coverage

// Agent Gateway

// Agent Identity

// Agent Registry & shadow agents

// Audit log

// Extension adoption
