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
 * The `connected-cards` treatment contract (`checkTreatment` reads it): the measurable facts of connected columns
 * (seams, corners, grip). Class and attribute facts run anywhere; CSS facts run in a real browser (`#/tune/sdk`).
 * Patterns never import `testing`, so the contract matches `TreatmentContract` structurally (`as const`).
 */
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_ELEVATION } from '../../../ui/shared/elevation.ts';
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
import { GROUP_GAP_PX, GROUP_INNER_PX, GROUP_OUTER_PX } from '../../core/groups/groupCorners.ts';
import { REORDER_HANDLE_ATTR } from '../../core/drag/reorder.ts';

const WHY_SEAM = '[connected columns] A2.01, D-154: cards of one subject sit 4px apart (ACC_GROUP_GAP), never 12 or 16px';
const WHY_LIST = '[connected columns] the group is a list of its columns, named by its label';
const WHY_FRAME = '[card frames] A2.05: each column keeps the in-page card frame, surface-bright with its edge, 16px in';
const WHY_CORNER = '[connected columns] A2.02 and A2.03: the card corner on the outline, UI kit small where two cards meet';
const WHY_GRIP = '[connected columns] A2.11 and A2.12: the grip is a named button with a hint; mouse or pen drags, touch keeps the order';
const WHY_BOARD =
  '[monitoring board] rule 1c, A6: every card of the subject in one wrapping row, each at its width (full, half, third), the rows filled so the outline is one rectangle';
const WHY_BOARD_GRIP = '[monitoring board] rule 1c: every card on the board has a grip, the full-width ones included';
const WHY_LIFT =
  '[card lift] rule 2, A7: a card a screen tall at most lifts whole, a copy at its size on glow 1 with the card corner, above the nav, hidden from assistive tech';
/**
 * The kit's corner classes are rem-based and scaled by the corner extent (`--acc-corner-extent`, 1.2 for the squircle
 * corner shape: 24px draws 28.8 and 8px draws 9.6), so the fact reads the page's scale before it compares.
 */
const cornerScale = () => {
  if (typeof document === 'undefined') return 1;
  const root = getComputedStyle(document.documentElement);
  return ((parseFloat(root.fontSize) || 16) / 16) * (parseFloat(root.getPropertyValue('--acc-corner-extent')) || 1);
};
const radius = (value: string) => [GROUP_OUTER_PX, GROUP_INNER_PX].some((px) => Math.abs(parseFloat(value) - px * cornerScale()) < 0.1);
const seam = `${GROUP_GAP_PX}px`;

export const connectedCardsTreatment = {
  pattern: 'connected-cards',
  parts: {
    root: [
      { kind: 'class', includes: 'grid', why: WHY_SEAM },
      { kind: 'class', includes: ACC_GROUP_GAP, why: WHY_SEAM },
      { kind: 'attr', name: 'role', expect: 'list', why: WHY_LIST },
      { kind: 'attr', name: 'aria-label', expect: /.+/, why: WHY_LIST },
      { kind: 'css', property: 'column-gap', expect: seam, why: WHY_SEAM },
    ],
    card: [
      { kind: 'attr', name: 'role', expect: 'listitem', why: WHY_LIST },
      { kind: 'class', includes: 'min-w-0', why: WHY_FRAME },
    ],
    frame: [
      { kind: 'class', includes: ACC_CARD_SURFACE.split(/\s+/)[0], why: WHY_FRAME },
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'css', property: 'border-start-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-start-end-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-start-radius', expect: radius, why: WHY_CORNER },
      { kind: 'css', property: 'border-end-end-radius', expect: radius, why: WHY_CORNER },
    ],
    grip: [
      { kind: 'class', includes: 'cursor-grab', why: WHY_GRIP },
      { kind: 'class', includes: 'touch-none', why: WHY_GRIP },
      { kind: 'attr', name: 'aria-describedby', expect: /.+/, why: WHY_GRIP },
      { kind: 'attr', name: REORDER_HANDLE_ATTR, expect: /.+/, why: WHY_GRIP },
    ],
  },
} as const;

/**
 * Columns whose host draws each card's frame (`frame="host"`, `data-sdk-variant="host"`: a status card beside its links,
 * a chart card): the group, its list and its grips as `connectedCardsTreatment` states them, without the owner's frame
 * part, which the host's card replaces (it takes `ctx.corners`). A group of one card has no order to change and draws no
 * grip. `connectedCardsTreatment` checks the owner's frame (`frame="section"`, no variant).
 */
export const connectedCardsHostTreatment = {
  pattern: 'connected-cards',
  variant: 'host',
  parts: {
    root: connectedCardsTreatment.parts.root,
    card: connectedCardsTreatment.parts.card,
    grip: connectedCardsTreatment.parts.grip,
  },
  optional: ['grip'],
} as const;

/**
 * The board form (`form="board"`, `data-sdk-variant="board"`): the group's grid as a wrapping row with the 4px seams on
 * both axes, each card at its width, a grip on every card. The rectangle's corners are `boardCornerClasses` (`board.ts`),
 * on the host's frame.
 */
export const connectedCardsBoardTreatment = {
  pattern: 'connected-cards',
  variant: 'board',
  parts: {
    root: [
      { kind: 'class', includes: 'flex-wrap', why: WHY_BOARD },
      { kind: 'class', includes: ACC_GROUP_GAP, why: WHY_SEAM },
      { kind: 'attr', name: 'role', expect: 'list', why: WHY_LIST },
      { kind: 'attr', name: 'aria-label', expect: /.+/, why: WHY_LIST },
      { kind: 'css', property: 'display', expect: 'flex', why: WHY_BOARD },
      { kind: 'css', property: 'flex-wrap', expect: 'wrap', why: WHY_BOARD },
      { kind: 'css', property: 'column-gap', expect: seam, why: WHY_SEAM },
      { kind: 'css', property: 'row-gap', expect: seam, why: WHY_SEAM },
    ],
    card: [
      { kind: 'attr', name: 'role', expect: 'listitem', why: WHY_LIST },
      { kind: 'attr', name: 'data-board-width', expect: /^(full|half|third)$/, why: WHY_BOARD },
      { kind: 'class', includes: 'grow', why: WHY_BOARD },
      { kind: 'class', includes: 'min-w-0', why: WHY_FRAME },
    ],
    grip: [
      { kind: 'class', includes: 'cursor-grab', why: WHY_BOARD_GRIP },
      { kind: 'class', includes: 'touch-none', why: WHY_GRIP },
      { kind: 'attr', name: 'aria-describedby', expect: /.+/, why: WHY_GRIP },
      { kind: 'attr', name: REORDER_HANDLE_ATTR, expect: /.+/, why: WHY_BOARD_GRIP },
    ],
  },
} as const;

/**
 * The card lift (`ghost="card"`, `data-sdk-variant="lift"`, the float while a card is held): the whole card, glow 1 on the
 * card corner, fixed over the page above the nav, inert and hidden from assistive tech. It is free of the group (no
 * bounds) and lands by itself (`landCard`, the drop spring); those are behavior, proven in `__tests__/cardLift.test.tsx`.
 */
export const connectedCardsLiftTreatment = {
  pattern: 'connected-cards',
  variant: 'lift',
  parts: {
    root: [
      { kind: 'attr', name: 'data-acc-columns-lift', expect: 'card', why: WHY_LIFT },
      { kind: 'attr', name: 'aria-hidden', expect: 'true', why: WHY_LIFT },
      { kind: 'attr', name: 'inert', expect: /^(|true|inert)$/, why: WHY_LIFT },
      { kind: 'class', includes: 'rounded-card', why: WHY_LIFT },
      { kind: 'class', includes: ACC_ELEVATION.float, why: WHY_LIFT },
      { kind: 'class', includes: '!fixed', why: WHY_LIFT },
      { kind: 'class', includes: 'z-[30100]', why: WHY_LIFT },
      { kind: 'class', includes: 'pointer-events-none', why: WHY_LIFT },
    ],
  },
} as const;
