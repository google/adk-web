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

// Copy seam for metrics from extensions (`GET /api/v1/metrics`, metrics-v1): Key metrics cards, the agent
// tables' Spend and Tokens columns and an agent's Overview. Re-exported from src/copy.ts.

/** A sum or avg metric's title: its label and the window, "Spend, 7 days". */
export const ACC_METRIC_TITLE_WINDOW = '{label}, {window}';
export const ACC_METRIC_WINDOW_24H = '24 hours';
export const ACC_METRIC_WINDOW_7D = '7 days';
/** One source's share under a merged total, "Substrate $12.80", joined by `ACC_METRIC_BREAKDOWN_JOIN`. */
export const ACC_METRIC_BREAKDOWN_PART = '{label} {value}';
export const ACC_METRIC_BREAKDOWN_JOIN = ', ';
export const ACC_METRIC_SECONDS = '{n} s';
/** The agent tables' optional columns. */
export const ACC_METRIC_COL_SPEND = 'Spend';
export const ACC_METRIC_COL_TOKENS = 'Tokens';
/** A running total's period, for a row with no value over the window: the agents table's Spend hover card, the fleet matrix's cell. */
export const ACC_METRIC_TO_DATE = 'to date';
/** An agent Overview card's line under a metric's figure. */
export const ACC_METRIC_OVERVIEW_SUB_WINDOW = 'Over the last {window}, from {label}';
export const ACC_METRIC_OVERVIEW_SUB_LATEST = 'Now, from {label}';
export const ACC_METRIC_WINDOW_LONG_24H = '24 hours';
export const ACC_METRIC_WINDOW_LONG_7D = '7 days';
