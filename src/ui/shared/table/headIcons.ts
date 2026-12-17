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

/**
 * A header cell's icons rest together: when one icon is pinned, the others stay shown too.
 *
 * Two icons pin: the sorted column's arrow (`AccSortButton`) and a filter's funnel while it is applied or its menu is
 * open (`AccHeaderFilter`, `FleetHeaderFilter`). A pinned icon carries `data-head-pin` and rests shown in full ink.
 * Every other icon in the cell (the arrow a press would apply, an idle funnel) is hidden at rest and shows with the
 * cell's hover or keyboard focus, all together; while an icon in its cell pins, it
 * rests shown too, in muted ink, and the cell's hover or focus turns it full ink. Muted ink
 * keeps "sorted" and "filtered" apart from "can sort" and "can filter". The resize edge is not an icon: it stays a
 * hover cue.
 */

/** Spread on an icon that pins its cell's icons (`on`: the column is sorted, or its filter is applied or open). */
export const headPin = (on: boolean): { 'data-head-pin'?: '' } => (on ? { 'data-head-pin': '' } : {});

/** Opacity of a header icon that does not pin: hidden at rest; shown by the cell's hover, its focus, or a pin in it. */
export const ACC_HEAD_ICON_REVEAL =
  'opacity-0 group-hover/th:opacity-100 group-has-[:focus-visible]/th:opacity-100 group-has-[[data-head-pin]]/th:opacity-100';

/**
 * Ink of a header icon that does not pin: muted at rest, full ink with the cell's hover or keyboard focus. The one
 * group ink change the hover guards allow for a table header (`__tests__/accHover.test.ts`, "Hover" rule 7: a sortable
 * header has no state layer, so ink is its cue).
 */
export const ACC_HEAD_ICON_INK = 'text-ui-on-surface-variant group-hover/th:text-ui-on-surface group-has-[:focus-visible]/th:text-ui-on-surface';

/**
 * On a `<table>` while its columns measure (`accTableLayout`): an idle funnel then holds its count pill's slot, so the
 * column's floor has room for the pill and a filter never widens or moves a column.
 */
export const ACC_TABLE_MEASURING = 'acc-table-measuring';
