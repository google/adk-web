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

// Copy for composable views, analytical boards, YAML editor, and decoupled read-only toggle.

export const ACC_VIEW_GEAR_CREATE_VIEW = 'Create custom view';
export const ACC_VIEW_GEAR_READ_ONLY = 'Read-only mode';
export const ACC_VIEW_GEAR_READ_ONLY_ON = 'On';
export const ACC_VIEW_GEAR_READ_ONLY_OFF = 'Off';

export const ACC_VIEW_BUILTIN_BUILDER_NAME = 'All agents';
export const ACC_VIEW_BUILTIN_BUILDER_DESC = 'Build, evaluate, and ship agents';
export const ACC_VIEW_BUILTIN_MANAGER_NAME = 'Fleet overview';
export const ACC_VIEW_BUILTIN_MANAGER_DESC = 'Every agent across your projects';
export const ACC_VIEW_BUILTIN_COST_NAME = 'Cost & Spend';
export const ACC_VIEW_BUILTIN_COST_DESC = 'Token spend, volume, and model cost distribution';
export const ACC_VIEW_BUILTIN_ERRORS_NAME = 'Errors';
export const ACC_VIEW_BUILTIN_ERRORS_DESC = 'Error rates, failing turn trends, and latency overview';
export const ACC_VIEW_BUILTIN_EVALS_NAME = 'Evaluations';
export const ACC_VIEW_BUILTIN_EVALS_DESC =
  'Eval coverage, pass rates, and lowest-scoring agents across your workspace';

export const ACC_VIEW_BOARD_CUSTOM_TITLE = 'Analytical board';
export const ACC_VIEW_BOARD_KPIS_TITLE = 'Key metrics';
export const ACC_VIEW_BOARD_COST_DRIVERS_TITLE = 'Spend & token drivers';
export const ACC_VIEW_BOARD_ERRORS_TRENDS_TITLE = 'Error trends & taxonomy';
export const ACC_VIEW_BOARD_EVALS_COVERAGE_TITLE = 'Coverage & pass rates';
export const ACC_VIEW_CARD_TOP_SPEND_AGENTS = 'Top agents by spend';
export const ACC_VIEW_CARD_TOP_FAILING_AGENTS = 'Top failing agents';
export const ACC_VIEW_CARD_LOWEST_PASS_AGENTS = 'Lowest eval pass rate';

export const ACC_VIEW_SCOPE_ALL_AGENTS = 'All agents';
export const ACC_VIEW_SCOPE_AGENTS_LABEL = 'Agents';
export const accViewScopeAgentsSelected = (count: number) => (count === 1 ? '1 agent' : `${count} agents`);
export const accViewAllAgentsLink = (count: number) => `View all ${count} agents`;
export const ACC_VIEW_SCOPE_AGENTS_SEARCH = 'Filter agents';

export const ACC_VIEW_ACTION_DUPLICATE = 'Duplicate & customize';
export const ACC_VIEW_ACTION_EDIT = 'Edit view';
export const ACC_VIEW_ACTION_EDIT_YAML = 'Edit YAML';
export const ACC_VIEW_ACTION_EXPORT_YAML = 'Export YAML';
export const ACC_VIEW_ACTION_RENAME = 'Rename view';
export const ACC_VIEW_ICON_PICKER_TITLE = 'Choose an icon';
export const ACC_VIEW_RENAME_SECTION = 'Rename section';
export const ACC_VIEW_RENAME_WIDGET = 'Rename widget';
export const ACC_VIEW_ACTION_DELETE = 'Delete view';
export const ACC_VIEW_ACTION_ADD_WIDGET = 'Add widget';
export const ACC_VIEW_ACTION_REMOVE_WIDGET = 'Remove widget';
export const ACC_VIEW_ACTION_BACK_TO_VIEW = 'Back to view';

export const ACC_VIEW_METRIC_SPEND = 'Estimated spend';
export const ACC_VIEW_METRIC_SPEND_DESC = 'Model spend for the active window and agent filter';
export const ACC_VIEW_METRIC_TOKENS = 'Token volume';
export const ACC_VIEW_METRIC_TOKENS_DESC = 'Total input and output tokens across filtered agents';
export const ACC_VIEW_METRIC_REQUESTS = 'Turns & requests';
export const ACC_VIEW_METRIC_REQUESTS_DESC = 'Completed agent turns in the selected window';
export const ACC_VIEW_METRIC_ERROR_RATE = 'Error rate';
export const ACC_VIEW_METRIC_ERROR_RATE_DESC = 'Share of turns ending with an error';
export const ACC_VIEW_METRIC_FAILED_REQUESTS = 'Failed requests';
export const ACC_VIEW_METRIC_FAILED_REQUESTS_DESC = 'Total turns ending with an error in the active window';
export const ACC_VIEW_METRIC_LATENCY_P95 = 'Latency p95';
export const ACC_VIEW_METRIC_LATENCY_P95_DESC = '95th-percentile turn duration';
export const ACC_VIEW_METRIC_ACTIVE_AGENTS = 'Active deployments';
export const ACC_VIEW_METRIC_ACTIVE_AGENTS_DESC = 'Healthy deployed agents currently serving';
export const ACC_VIEW_METRIC_PASS_RATE = 'Eval pass rate';
export const ACC_VIEW_METRIC_PASS_RATE_DESC = 'Latest evaluation pass rate across scoped agents';
export const ACC_VIEW_METRIC_EVAL_COVERAGE = 'Eval coverage';
export const ACC_VIEW_METRIC_EVAL_COVERAGE_DESC = 'Share of scoped agents with a recent evaluation run';

export const ACC_VIEW_SECTION_KEY_METRICS = 'Key metrics';
export const ACC_VIEW_SECTION_KEY_METRICS_DESC = 'High-level fleet cards with edit picker and sparklines';
export const ACC_VIEW_SECTION_AGENTS_TABLE = 'Agents';
export const ACC_VIEW_SECTION_AGENTS_TABLE_DESC = 'Searchable catalog of deployed and local agents';
export const ACC_VIEW_SECTION_FLEET_MAP = 'Fleet map';
export const ACC_VIEW_SECTION_FLEET_MAP_DESC = 'Live landscape of agents grouped by lifecycle or runtime';
export const ACC_VIEW_SECTION_INVENTORY = 'Inventory & quality';
export const ACC_VIEW_SECTION_INVENTORY_DESC = 'Deployment footprint, eval coverage, and project breakdown';
export const ACC_VIEW_SECTION_COST = 'Cost & usage';
export const ACC_VIEW_SECTION_COST_DESC = 'Fleet spend cards, limit breaches, and model breakdown';
export const ACC_VIEW_SECTION_ISSUES = 'Active issues';
export const ACC_VIEW_SECTION_ISSUES_DESC = 'Open incidents, failing evals, and agents that need a fix';
export const ACC_VIEW_SECTION_GOVERNANCE = 'Governance';
export const ACC_VIEW_SECTION_GOVERNANCE_DESC = 'Access policies, compliance checks, and runtime posture';
export const ACC_VIEW_SECTION_EXTENSION = 'Extension module';
export const ACC_VIEW_SECTION_BLANK_DEFAULT_TITLE = 'Untitled section';
export const ACC_VIEW_SECTION_EMPTY_BODY = 'Drag or click a widget to add it to this section.';
export const ACC_VIEW_SECTION_EMPTY_READONLY = 'No widgets in this section yet.';

export const ACC_VIEW_CARD_KIND_KPI = 'KPI';
export const ACC_VIEW_CARD_KIND_BAR = 'Bar';
export const ACC_VIEW_CARD_KIND_DONUT = 'Donut';
export const ACC_VIEW_CARD_KIND_SERIES = 'Line';
export const ACC_VIEW_CARD_KIND_TABLE = 'Table';
export const ACC_VIEW_CARD_KIND_METER = 'Meter';
export const ACC_VIEW_CARD_KIND_KEY_VALUE = 'Key-value';
export const ACC_VIEW_CARD_KIND_TIMELINE = 'Timeline';
export const ACC_VIEW_CARD_KIND_NOTICE = 'Notice';
export const ACC_VIEW_CARD_KIND_CONNECTIONS = 'Connections';

export const ACC_VIEW_GROUP_BY_NONE = 'None (overall)';
export const ACC_VIEW_GROUP_BY_AGENT = 'Agent';
export const ACC_VIEW_GROUP_BY_MODEL = 'Model';
export const ACC_VIEW_GROUP_BY_TOOL = 'Tool';
export const ACC_VIEW_GROUP_BY_ERROR_TYPE = 'Error type';
export const ACC_VIEW_GROUP_BY_ENV = 'Environment';
export const ACC_VIEW_GROUP_BY_CATEGORY = 'Category';
export const ACC_VIEW_GROUP_BY_STAGE = 'Stage';
export const ACC_VIEW_GROUP_BY_EXTENSION = 'Extension';

export const ACC_VIEW_PAGE_NEW_TITLE = 'Create custom view';
export const ACC_VIEW_NEW_TAB_TEMPLATE = 'Templates';
export const ACC_VIEW_NEW_TAB_YAML = 'YAML';
export const ACC_VIEW_NEW_CREATE_FROM_YAML = 'Create from YAML';
export const ACC_VIEW_NEW_PREVIEW_TITLE = 'Live preview';
export const ACC_VIEW_NEW_PREVIEW_EMPTY = 'Fix YAML errors to preview this view.';
export const ACC_VIEW_NEW_STARTER_FLEET_DESC = 'Fleet map, inventory, cost, active issues, and governance';
export const ACC_VIEW_NEW_BLANK_DESC = 'Start with an empty canvas and add sections, metrics, or charts';
export const ACC_VIEW_NEW_YAML_CARD_TITLE = 'From YAML';
export const ACC_VIEW_NEW_YAML_CARD_DESC = 'Paste, upload, or generate a view YAML with a coding agent';
export const ACC_VIEW_NEW_UNTITLED = 'Untitled view';
export const ACC_VIEW_NEW_TEMPLATES_HEADING = 'Choose a blueprint';

export const ACC_VIEW_MODE_YAML = 'YAML';
export const ACC_VIEW_MODE_A2UI = 'A2UI v1.0 JSON';
export const ACC_VIEW_YAML_UPLOAD = 'Upload .yaml';
export const ACC_VIEW_YAML_READONLY_BANNER = 'Built-in views stay untouched. Duplicate this view to edit widgets or YAML.';
export const ACC_VIEW_DIALOG_A2UI_DESC =
  'A2UI v1.0 surface payload (a2ui.org/specification/v1.0-a2ui). Inspect or apply JSON directly.';
export const ACC_VIEW_DIALOG_A2UI_APPLY = 'Apply A2UI';
export const ACC_VIEW_DIALOG_A2UI_COPY = 'Copy JSON';
export const ACC_VIEW_DONUT_OTHER = 'Other';
export const ACC_VIEW_TABLE_COL_ITEM = 'Item';
export const ACC_VIEW_TABLE_COL_VALUE = 'Value';
export const ACC_VIEW_TABLE_COL_SHARE = 'Share';
export const ACC_VIEW_WIDGET_EDIT = 'Configure block';

export const ACC_VIEW_SOURCE_FLEET_LABEL = 'Fleet telemetry';
export const ACC_VIEW_SOURCE_FLEET_DESC = 'Fleet spend, tokens, traffic, errors, and latency metrics';
export const ACC_VIEW_SOURCE_EVALS_LABEL = 'Evaluations';
export const ACC_VIEW_SOURCE_EVALS_DESC = 'Latest evaluation pass rates and agent coverage';
export const ACC_VIEW_SOURCE_SIGNALS_LABEL = 'Signals & alerts';
export const ACC_VIEW_SOURCE_SIGNALS_DESC = 'Active issues, firing alerts, and security signals';
export const ACC_VIEW_SOURCE_AGENTS_LABEL = 'Agent inventory';
export const ACC_VIEW_SOURCE_AGENTS_DESC = 'Listed agent inventory and deployment coverage';
export const ACC_VIEW_SOURCE_EXTENSION_DESC = 'Metrics reported by this extension';
export const ACC_VIEW_SOURCE_EXTERNAL_DESC = 'Metrics from this external data source';
export const ACC_VIEW_BUILDER_NO_DATA_BASIS = 'No data returned in selected window';
export const ACC_VIEW_WIDGET_LOADING = 'Loading metric data...';
export const ACC_VIEW_SERIES_EMPTY = 'No time-series points in selected window';
export const ACC_VIEW_BLOCK_EMPTY = 'No items in scope';
export const ACC_VIEW_BLOCK_HUB_LABEL = 'Agents Hub';
export const ACC_VIEW_BLOCK_CLIENTS_LABEL = 'Scoped fleet';

export const ACC_VIEW_NOT_FOUND_TITLE = 'View not found';
export const ACC_VIEW_NOT_FOUND_BODY = 'The requested view does not exist or was deleted from this browser.';

export const ACC_VIEW_DIALOG_NEW_BLANK = 'Blank view';
export const ACC_VIEW_DIALOG_NEW_CREATE = 'Create view';
export const ACC_VIEW_DRAFT_MIN_SECTIONS = 'Add at least one section to create this view';
export const ACC_VIEW_DIALOG_CANCEL = 'Cancel';

export const ACC_VIEW_DIALOG_YAML_TITLE = 'View YAML';
export const ACC_VIEW_DIALOG_YAML_DESC =
  'Declarative YAML definition for this view. Edit directly or paste a view spec to import.';
export const ACC_VIEW_DIALOG_YAML_FIELD_LABEL = 'View YAML source';
export const ACC_VIEW_DIALOG_YAML_COPY = 'Copy YAML';
export const ACC_VIEW_DIALOG_YAML_COPIED = 'Copied';
export const ACC_VIEW_DIALOG_YAML_APPLY = 'Apply YAML';

export const ACC_VIEW_TOTAL_LABEL = 'Total';
export const ACC_VIEW_TOAST_YAML_APPLIED = 'Applied view YAML';
