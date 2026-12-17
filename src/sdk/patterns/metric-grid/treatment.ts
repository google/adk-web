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
 * The `metric-grid` treatment contract (`checkTreatment` reads it): the measurable facts of the Key metrics grid,
 * its group fill (no row with an empty slot, the corners of one rectangle) and
 * its tail moves (the closing card is a piece of the order). Class and attribute facts run anywhere; CSS facts run in a real browser (the gallery page, `#/tune/sdk`).
 * Which corner takes which token is `groupCornerIssues` (`tile-group/groupCornerAudit.ts`): the corners sit
 * on each cell's card, by breakpoint, which a fact can't tie to its place.
 * Patterns never import `testing`, so the contract matches `TreatmentContract` structurally (`as const`); the pattern's
 * test passes it to `checkTreatment`, which type-checks the shape.
 */
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
import { GROUP_GAP_PX } from '../../core/groups/groupCorners.ts';
import { groupFillIsFull, parseGroupFill } from '../../core/groups/groupFill.ts';
import { REORDER_HANDLE_ATTR } from '../../core/drag/reorder.ts';
import {
  elementHasPositiveStatusDot,
  elementHasRedundantSubtext,
  elementKeyMetricTypographyFault,
  elementRepeatsFigure,
  elementRepeatsHeaderUnit,
} from '../../core/text/restText.ts';

const WHY_SEAM = '[kpi group] A2.01: the cells of one subject sit 4px apart (ACC_GROUP_GAP), never 12 or 16px';
const WHY_CLIP = '[kpi group] A2.04: the group never clips (no overflow-hidden), so a lifted card and the corners show whole';
const WHY_CELL = '[kpi cards] A3.01: a grid item stretches its card to the row height, so the cards of a row end on one line';
const WHY_GRIP = '[kpi cards] A2.11 and A2.12: the grip is a button with a hint; a mouse or pen press drags it, touch never pans it';
const WHY_KEYS = '[kpi cards] A2.20: the grip moves its card with arrows, Home and End (the reorder handle)';
const WHY_FILL = '[group fill] A4, rules/group-fill.md 1 to 3: no row with an empty slot; a short row widens, a tail fills the blank';
const WHY_CORNERS =
  '[group fill] rule 1: the card corner on the outline of the one rectangle, UI kit small at every seam (data-sdk-corners: o outer, i inner, ss se es ee, from 900px)';
const WHY_TAIL = '[tail moves] A8, rules/group-fill.md 2a: the closing card is one more piece of the order, in the grid';
const WHY_NO_REPEAT =
  '[figure subtext no repeat] Phil 2026-11-30 ("there is a 2 in the larger text, remove the 2 in the small text. this is a redundancy issue"): a metric card subtext never repeats the hero figure beside or above it';
const WHY_NO_HEADER_UNIT =
  '[figure unit no header repeat] Phil 2026-11-30 ("Remove the \'people\' text here, that\'s no longer needed. We have it in the header"): a metric card figure never repeats a counted noun already named in its title';
const WHY_NO_REDUNDANT_SUBTEXT =
  '[figure subtext no redundant] Phil 2026-11-30: omit redundant subtext (ok/failed splits, tautological scope filler, zero-count restatements) at rest and do not move it into a hover tooltip';
const WHY_NO_POSITIVE_DOT =
  '[no redundant status dot] Phil 2026-11-30: metric cards and scorecards never show a positive/green status dot; reserve status marks for warnings and errors';
const WHY_METRIC_TYPOGRAPHY =
  '[key metric typography] Phil 2026-11-30 ("The text styling seems to be not consistent with our key metrics card"): every Key metrics and scorecard cell uses Display M tabular-nums for the figure (ACC_STATUS_FIGURE_XL) and Body S for its title and inline subtext, never Headline S (ACC_CARD_FIGURE) or Body M (ACC_CARD_MUTED)';
const WHY_HOVER_TARGET =
  '[kpi hover target] Design spec ("Bigger hover cards should only show up when the user hovers on the title of the card and also the big keyword, but not the top three footer item"): a metric cell’s hover card triggers strictly on its title and hero figure, never on the whole card, footer rows, drag grip, or sparkline';
const seam = `${GROUP_GAP_PX}px`;
/** The root's rows (`data-sdk-fill`, `groupFillWord`) each span the grid's tracks. */
const filled = (word: string) => {
  const fill = parseGroupFill(word);
  return !!fill && groupFillIsFull(fill);
};
const CORNER_WORD = /^[oi]{4}$/;
const escapeAttr = (value: string) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/"/g, '\\"'));
/**
 * Every rendered cell carrying this item id keeps Key metrics typography, carries no
 * positive/green status dot, and stays free of repeated header units and redundant copy.
 */
const cleanMetricCell = (itemId: string): boolean => {
  if (!itemId) return false;
  if (typeof document === 'undefined') return true;
  const cells = [...document.querySelectorAll(`[data-sdk-part="metric-grid-cell"][data-acc-status-item="${escapeAttr(itemId)}"]`)];
  return cells.every(
    (cell) =>
      cell.querySelector('[data-sdk-figure-repeat="true"]') === null &&
      cell.querySelector('[data-sdk-header-unit-repeat="true"]') === null &&
      cell.querySelector('[data-sdk-redundant-subtext]') === null &&
      cell.querySelector('[data-sdk-redundant-hover="true"]') === null &&
      cell.querySelector('[data-sdk-positive-mark="true"]') === null &&
      !elementHasPositiveStatusDot(cell) &&
      elementKeyMetricTypographyFault(cell) === null &&
      elementRepeatsFigure(cell) === null &&
      elementRepeatsHeaderUnit(cell) === null &&
      elementHasRedundantSubtext(cell) === null,
  );
};

/**
 * Verifies the hover target: no card frame, footer, drag grip, or sparkline triggers the provenance hover card;
 * any `data-acc-status-hover-trigger` in the cell is strictly `'title'` or `'figure'` inside `[data-acc-status-content]`.
 */
const hoverTriggersScoped = (itemId: string): boolean => {
  if (!itemId) return false;
  if (typeof document === 'undefined') return true;
  const cells = [...document.querySelectorAll(`[data-sdk-part="metric-grid-cell"][data-acc-status-item="${escapeAttr(itemId)}"]`)];
  return cells.every((cell) => {
    if (cell.querySelector('[data-acc-status-frame][data-acc-status-hover-trigger]')) return false;
    if (
      cell.querySelector(
        '[data-acc-status-footer] [data-acc-status-hover-trigger], [data-acc-status-handle] [data-acc-status-hover-trigger], [data-acc-status-spark] [data-acc-status-hover-trigger]',
      )
    ) {
      return false;
    }
    const triggers = [...cell.querySelectorAll('[data-acc-status-hover-trigger]')];
    return triggers.every((el) => {
      const kind = el.getAttribute('data-acc-status-hover-trigger');
      return (
        (kind === 'title' || kind === 'figure') &&
        el.closest('[data-acc-status-content]') !== null &&
        el.closest('[data-acc-status-footer], [data-acc-status-handle], [data-acc-status-spark]') === null
      );
    });
  });
};

export const metricGridTreatment = {
  pattern: 'metric-grid',
  // A grid without a closing card has no tail.
  optional: ['tail'],
  parts: {
    root: [
      { kind: 'class', includes: 'grid', why: WHY_SEAM },
      { kind: 'class', includes: ACC_GROUP_GAP, why: WHY_SEAM },
      { kind: 'css', property: 'row-gap', expect: seam, why: WHY_SEAM },
      { kind: 'css', property: 'column-gap', expect: seam, why: WHY_SEAM },
      { kind: 'css', property: 'overflow', expect: 'visible', why: WHY_CLIP },
      { kind: 'attr', name: 'data-sdk-fill', expect: filled, why: WHY_FILL },
    ],
    cell: [
      { kind: 'class', includes: 'flex', why: WHY_CELL },
      { kind: 'class', includes: 'min-w-0', why: WHY_CELL },
      {
        kind: 'attr',
        name: 'data-acc-status-item',
        expect: (itemId: string) => cleanMetricCell(itemId) && hoverTriggersScoped(itemId),
        why: `${WHY_CELL}; ${WHY_METRIC_TYPOGRAPHY}; ${WHY_NO_POSITIVE_DOT}; ${WHY_NO_REPEAT}; ${WHY_NO_HEADER_UNIT}; ${WHY_NO_REDUNDANT_SUBTEXT}; ${WHY_HOVER_TARGET}`,
      },
      { kind: 'attr', name: 'data-sdk-corners', expect: CORNER_WORD, why: WHY_CORNERS },
    ],
    tail: [
      { kind: 'class', includes: 'flex', why: WHY_CELL },
      { kind: 'attr', name: 'data-acc-status-tail', expect: '', why: WHY_TAIL },
      { kind: 'attr', name: 'data-sdk-reorder-item', expect: /.+/, why: WHY_TAIL },
      { kind: 'attr', name: 'data-sdk-corners', expect: CORNER_WORD, why: WHY_CORNERS },
    ],
    grip: [
      { kind: 'class', includes: 'cursor-grab', why: WHY_GRIP },
      { kind: 'class', includes: 'touch-none', why: WHY_GRIP },
      { kind: 'attr', name: 'aria-describedby', expect: /.+/, why: WHY_GRIP },
      { kind: 'attr', name: REORDER_HANDLE_ATTR, expect: /.+/, why: WHY_KEYS },
    ],
  },
} as const;
