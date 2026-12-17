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

// User-facing copy for the SDK selection family (`src/sdk/core/selection/`): the announcements of createSelection,
// createLasso and createCellRange, and the selection demo on the SDK gallery (`#/tune/sdk`). SDK code imports this
// file directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

const COUNT = new Intl.NumberFormat('en-US');
/** A count as people read it: `100000` becomes `100,000`. */
const n = (count: number) => COUNT.format(count);
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

// ── createSelection ───────────────────────────────────────────────────────────────────────────────────
/** The selection's size after a person changed it ("3 selected"), the words ACC's selection bands show. */
export const sdkSelectionCount = (count: number) => `${n(count)} selected`;
/** Said when a person cleared the selection (Escape, the band's ✕). */
export const sdkSelectionCleared = () => 'Selection cleared';
/** Said when Select all took every row, including rows that aren't loaded. */
export const sdkSelectionAll = (count: number) => `All ${n(count)} selected`;

// ── createLasso ───────────────────────────────────────────────────────────────────────────────────────
/** Said when a drawn rectangle lifts and its selection went through. */
export const sdkLassoSelected = (count: number) => `${n(count)} ${plural(count, 'item', 'items')} selected`;

// ── createCellRange ───────────────────────────────────────────────────────────────────────────────────
/** Said after a range of cells changed from the keys: one cell, or its rows by its columns. */
export const sdkCellRangeSelected = ({ rows, cols }: { rows: number; cols: number }) =>
  rows * cols === 1
    ? '1 cell selected'
    : `${n(rows)} ${plural(rows, 'row', 'rows')} by ${n(cols)} ${plural(cols, 'column', 'columns')} selected`;

// ── Selection demo (`#/tune/sdk`) ─────────────────────────────────────────────────────────────────────
export const SDK_DEMO_SELECTION_TITLE = 'Selection, lasso and cell ranges';
export const SDK_DEMO_SELECTION_TABLE = 'Rows with a bulk band';
export const SDK_DEMO_SELECTION_TABLE_NAME = 'Sample agents';
export const SDK_DEMO_SELECTION_COL_NAME = 'Agent';
export const SDK_DEMO_SELECTION_COL_OWNER = 'Owner';
export const SDK_DEMO_SELECTION_SELECT_ALL = 'Select all shown agents';
export const sdkDemoSelectRow = (name: string) => `Select ${name}`;
export const SDK_DEMO_SELECTION_CLEAR = 'Clear selection';
export const SDK_DEMO_SELECTION_PAUSE = 'Pause';
export const SDK_DEMO_SELECTION_FILTER = 'Hide paused agents';
export const SDK_DEMO_SELECTION_LOCKED = 'Locked';
export const sdkDemoSelectionHidden = (count: number) => `${n(count)} hidden by filters`;
export const sdkDemoSelectionPaused = (count: number) => `Paused ${n(count)} ${plural(count, 'agent', 'agents')}`;
export const SDK_DEMO_SELECTION_AGENTS = {
  billing: { name: 'Billing agent', owner: 'Finance', paused: false },
  catalog: { name: 'Catalog agent', owner: 'Retail', paused: true },
  checkout: { name: 'Checkout agent', owner: 'Retail', paused: false },
  refunds: { name: 'Refunds agent', owner: 'Finance', paused: true },
  search: { name: 'Search agent', owner: 'Platform', paused: false },
  support: { name: 'Support agent', owner: 'Care', paused: false },
} as const;
export const SDK_DEMO_LASSO = 'Rectangle selection';
export const SDK_DEMO_LASSO_SURFACE = 'Canvas of sample shapes';
export const SDK_DEMO_LASSO_SHAPES = ['Intake', 'Router', 'Planner', 'Search', 'Writer', 'Reviewer', 'Notifier', 'Archive'] as const;
export const SDK_DEMO_LASSO_ROTATED = 'Router';
export const sdkDemoLassoPicked = (count: number) => `Lasso: ${n(count)} ${plural(count, 'shape', 'shapes')} selected`;
export const SDK_DEMO_CELLS = 'Cell ranges';
export const SDK_DEMO_CELLS_GRID = 'Sample spend by agent and week';
export const SDK_DEMO_CELLS_COLS = ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5'] as const;
export const sdkDemoCellsRange = (rows: number, cols: number) =>
  `Range: ${n(rows)} ${plural(rows, 'row', 'rows')} by ${n(cols)} ${plural(cols, 'column', 'columns')}`;
export const SDK_DEMO_CELLS_NONE = 'Range: none';
export const SDK_DEMO_CELLS_COPIED = 'Copied the range as tab-separated text';
export const SDK_DEMO_CELLS_PASTED = 'Pasted into the range';
