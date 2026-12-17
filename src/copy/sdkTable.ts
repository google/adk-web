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

// User-facing copy for the `table` pattern (`src/sdk/patterns/table/`), its gallery demo, and the fleet tables
// moved onto it. SDK code imports this file directly, never the src/copy.ts barrel. Keep every export name unique
// across copy/*.ts.

// ── table pattern ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The header over a table's row actions (glyph buttons under an "Actions" header). */
export const SDK_TABLE_ACTIONS = 'Actions';
/** The one line a table shows when a filter or search matches nothing (the head stays, so its filters stay in reach). */
export const SDK_TABLE_NO_MATCH = 'Nothing matches these filters.';
/** The text action beside the no-match line. */
export const SDK_TABLE_CLEAR = 'Clear';
/** The screen-reader name of the row checkboxes' column (its header shows nothing: no select-all box, tables.27). */
export const SDK_TABLE_SELECT_COLUMN = 'Select';
/** Dev warning when a table header's explicit count disagrees with its rendered row count. */
export const SDK_TABLE_COUNT_MISMATCH =
  'Table: the header count must equal the number of rows in the table (`rows.length`, [table row count]). Omit `count` to follow `rows.length` automatically.';
/** Dev warning when a configurable table renders or exposes non-fixed columns omitted from its configure modal catalog. */
export const sdkTableUnconfiguredColumns = (missing: readonly string[]): string =>
  `Table: every available non-fixed column must appear in the configure columns modal catalog ([table configure all columns]). Missing from catalog: ${missing.join(', ')}.`;

// ── table demo (invented agents) ──────────────────────────────────────────────────────────────────────────────────

export const SDK_DEMO_TABLE_TITLE = 'Table';
export const SDK_DEMO_TABLE_SECTION = 'Agents';
export const sdkDemoTableCount = (count: number): string => `${count} ${count === 1 ? 'agent' : 'agents'}`;
export const SDK_DEMO_TABLE_COL_AGENT = 'Agent';
export const SDK_DEMO_TABLE_COL_STATUS = 'Status';
export const SDK_DEMO_TABLE_COL_MODEL = 'Model';
export const SDK_DEMO_TABLE_COL_RUNS = 'Runs (7d)';
export const SDK_DEMO_TABLE_STATUS_HEALTHY = 'Healthy';
export const SDK_DEMO_TABLE_STATUS_LATENCY = 'High latency';
export const SDK_DEMO_TABLE_STATUS_FAILED = 'Deploy failed';
export const SDK_DEMO_TABLE_FILTER_STATUS = 'Status';
export const SDK_DEMO_TABLE_CHAT = 'Open chat';
export const SDK_DEMO_TABLE_COPY = 'Copy link';
export const sdkDemoTableOpened = (agent: string): string => `Opened ${agent}`;
export const sdkDemoTableRow = (agent: string, status: string): string => `${agent}, ${status}`;
export const SDK_DEMO_TABLE_KEYS = 'Tab reaches every control. From a control in a row, ArrowDown, ArrowUp, Home, End, Page Down and Page Up reach the same control in another row.';
export const SDK_DEMO_TABLE_PAUSE = 'Pause';
export const sdkDemoTableMore = (agent: string): string => `More for ${agent}`;
export const sdkDemoTablePaused = (agent: string): string => `Paused ${agent}`;
export const sdkDemoTableCopied = (agent: string): string => `Copied the link to ${agent}`;
export const SDK_DEMO_TABLE_SELECTION_SECTION = 'Agents to pause';
export const sdkDemoTablePausedMany = (count: number): string => `Paused ${count} ${count === 1 ? 'agent' : 'agents'}`;

// ── fleet tables ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The Fleet matrix's header (a table that shares its page sits under its own header). */
export const ACC_FLEET_MATRIX_TITLE = 'Agents';
export const accFleetMatrixCount = (count: number): string => `${count} ${count === 1 ? 'agent' : 'agents'}`;
/** The Extension rows table's total, read by a screen reader: fleets and their agents. */
export const accFleetExtCount = (count: number): string => `${count} ${count === 1 ? 'row' : 'rows'}`;
/** The Unregistered table's total, read by a screen reader. */
export const accFleetUnlistedCount = (count: number): string => `${count} unregistered ${count === 1 ? 'agent' : 'agents'}`;
