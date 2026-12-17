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

// Custom modules: the inline custom-module composer in a
// section's Edit dialog and directly on each customizing section.

/** The inline custom-module composer's accessible group name. */
export const ACC_CUSTOM_MODULE_ADD = 'Add custom module';
/** The composer's commit button label. */
export const ACC_CUSTOM_MODULE_ADD_ACTION = 'Add';
/** The inline clear button's tooltip and accessible name when a draft is active. */
export const ACC_CUSTOM_MODULE_CLEAR = 'Clear draft';
/** The close button's tooltip and accessible name when the composer is open inline in a section. */
export const ACC_CUSTOM_MODULE_CLOSE = 'Close add module';
/** The compact metric picker trigger at the end of the idle inline row. */
export const ACC_CUSTOM_MODULE_PICK = 'Pick metric';
/** The describe line's name (its placeholder combines the action and an example). */
export const ACC_CUSTOM_MODULE_DESCRIBE = 'Add custom module';
/** The describe line's placeholder, in the inline row: combines the action and one realistic example. */
export const ACC_CUSTOM_MODULE_DESCRIBE_PLACEHOLDER = 'Add module, such as tokens by model';

/** Toast shown when a custom module is added inline on the page. */
export const accCustomModuleAddedToast = (title: string) => `${title} added`;
/** Concise non-redundant lead for a section Edit dialog that supports custom modules. */
export const ACC_SECTION_MODULES_LEAD = 'Show, reorder, or add modules.';

/** The composer's picks (accessible labels for the compact inline selects). */
export const ACC_CUSTOM_MODULE_DATA_POINT = 'Data point';
export const ACC_CUSTOM_MODULE_BREAKDOWN = 'Break down by';
export const ACC_CUSTOM_MODULE_CHART = 'Chart type';
/** The name of the title field on the preview card (its placeholder is the default title). */
export const ACC_CUSTOM_MODULE_TITLE_FIELD = 'Module title';

/** The ungrouped breakdown option in plain words ("Overall" instead of "None"). */
export const ACC_CM_BY_OVERALL = 'Overall';
/** Compact trigger label when broken down ("by Model", "by Agent"). */
export const accCustomModuleByTrigger = (by: string) => `by ${by}`;

/** The data points (the fit table's rows: only pairs a hub doc reports), as the composer names them. */
export const ACC_CM_MEASURE_SPEND = 'Spend';
export const ACC_CM_MEASURE_TOKENS = 'Tokens';
export const ACC_CM_MEASURE_REQUESTS = 'Requests';
export const ACC_CM_MEASURE_ERROR_RATE = 'Error rate';
export const ACC_CM_MEASURE_LATENCY_P95 = 'p95 latency';
export const ACC_CM_MEASURE_ACTIVE_AGENTS = 'Active agents';
export const ACC_CM_MEASURE_OPEN_SIGNALS = 'Open signals';

/** The data point groups in the Data point menu. */
export const ACC_CM_GROUP_COST = 'Cost and usage';
export const ACC_CM_GROUP_RELIABILITY = 'Reliability';
export const ACC_CM_GROUP_FLEET = 'Fleet';
export const ACC_CM_GROUP_EXTENSIONS = 'Extensions';

/** The breakdowns, as the Break down by menu names them. */
export const ACC_CM_BY_NONE = 'None';
export const ACC_CM_BY_MODEL = 'Model';
export const ACC_CM_BY_AGENT = 'Agent';
export const ACC_CM_BY_ENV = 'Environment';
export const ACC_CM_BY_TOOL = 'Tool';
export const ACC_CM_BY_ERROR_TYPE = 'Error type';
export const ACC_CM_BY_CATEGORY = 'Category';
export const ACC_CM_BY_EXTENSION = 'Extension';

/** The chart types. */
export const ACC_CM_KIND_KPI = 'Figure';
export const ACC_CM_KIND_LINE = 'Line';
export const ACC_CM_KIND_BAR = 'Bar';
export const ACC_CM_KIND_DONUT = 'Donut';
export const ACC_CM_KIND_TABLE = 'Table';

/** A module's default title: the data point, then its breakdown ("Spend by model"). */
export const accCustomModuleDefaultTitle = (measure: string, by: string | null) =>
  by ? `${measure} by ${by.toLowerCase()}` : measure;

/** A module's title made unique in its section's list ("Spend 2"). */
export const accCustomModuleNumberedTitle = (title: string, n: number) => `${title} ${n}`;

/**
 * Data points people name that no hub doc reports, as the composer's note names them (`readCustomModuleText`). Lower case:
 * they sit inside a sentence.
 */
export const ACC_CM_UNREPORTED = {
  tool_latency: 'tool latency',
  tool_calls: 'tool calls',
  failed_requests: 'failed requests',
  cache: 'cache figures',
  evals: 'eval results',
} as const;

/** The composer's note under its describe line: what the sentence match could not use. */
export const ACC_CM_NOTE_UNKNOWN = 'No data point matched. Try spend, tokens, requests, error rate, or latency.';
export const accCustomModuleNoteUnreported = (what: string) => `The fleet doesn't report ${what} yet. Pick a data point it reports.`;
export const accCustomModuleNoteBreakdown = (measure: string, by: string) => `${measure} has no breakdown by ${by}.`;
export const accCustomModuleNoteChart = (asked: string, module: string, used: string) =>
  `${asked} doesn't fit ${module}. Showing ${used}.`;

/** A donut legend row's amount and share ("$3,776 (33%)"), or its share alone where the row has no amount. */
export const accViewDonutShare = (amount: string, pct: number) => `${amount} (${pct}%)`;
export const accViewDonutShareOnly = (pct: number) => `${pct}%`;

/** A custom module row's Remove control in the section's Edit dialog: its tooltip and name. */
export const accCustomModuleRemove = (title: string) => `Remove ${title}`;

/** Section YAML: a card's data point is not one the fit table holds (only pairs the fleet reports). */
export const accCustomModuleYamlUnreported = (metric: string, sectionId: string, known: readonly string[]) =>
  `"${metric}" in "${sectionId}" is not a data point the fleet reports. Use ${known.join(', ')}.`;
/** Signal categories, as a breakdown's rows name them. */
export const ACC_CM_SIGNAL_CATEGORY: Readonly<Record<string, string>> = {
  reliability: 'Reliability',
  quality: 'Quality',
  cost: 'Cost',
  security: 'Security',
  governance: 'Governance',
  deploy: 'Deploy',
};
/** A board's Edit: its tooltip and name, the dialog's lead, list name and broken-rule line. */
export const accEditBoardCards = (board: string) => `Edit ${board}`;
