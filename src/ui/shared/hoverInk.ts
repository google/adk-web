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
 * Hover highlights the thing that acts: highlight the container, never underline. Whatever navigates or acts (a list
 * row, a table row, a card, a link, a quiet text action, a picker) paints the UI kit on-surface state
 * layer over its whole container: 8% on hover, 12% on press. Nothing underlines, and the text and glyphs
 * inside an interactive row keep their ink: the container is the one cue. Keyboard focus draws the 2px
 * on-surface ring. A state never changes type (one weight in every state).
 */

/** The state layer on an element without a fill of its own: rows, list cells, text actions, pickers. */
export const ACC_HOVER_LAYER = 'transition-colors duration-short3 ease-standard hover:bg-ui-state-hover active:bg-ui-state-pressed';

/** Keyboard focus on a row or item: the 2px on-surface ring, drawn inside so a scroller never clips it. */
export const ACC_ROW_FOCUS = 'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface';

/**
 * Keyboard focus on a control or card: the UI kit ring, 2px of on-surface 2px outside its edge (the Playground
 * composer's banner controls, the New agent composer, the lifecycle face, extension, run pattern and attention cards).
 */
export const ACC_FOCUS_RING = 'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

/**
 * The shape of every row highlight: 12px corners at the prototype's
 * 60% corner smoothing, `.acc-row-shape` in index.css (a 14.4px radius with `corner-shape: superellipse(1.33)`; a plain
 * 12px radius where corner-shape is missing).
 */
export const ACC_ROW_SHAPE = 'acc-row-shape';

/**
 * A row in a list or a card that opens or picks something: the state layer across the whole row, in `ACC_ROW_SHAPE`.
 * Place it with `ACC_ROW_BLEED`.
 */
export const ACC_ROW_HOVER = `cursor-pointer ${ACC_ROW_SHAPE} ${ACC_HOVER_LAYER} ${ACC_ROW_FOCUS}`;

/**
 * Where a row's highlight sits: the row's text, and the dividers between rows, stay on the
 * content edges; the row's box, so its hover, pressed, selected or open fill, reaches 8px past them on each side and
 * no further (the menus' and the sidebar's reach). `ACC_ROW_BLEED_FULL` is the same for a row that sets its width.
 */
export const ACC_ROW_BLEED = '-mx-2 px-2';
export const ACC_ROW_BLEED_FULL = '-mx-2 w-[calc(100%+16px)] px-2';

/**
 * A table row's highlight (in index.css): the cells paint it on a `::after` each, since a
 * pseudo-element on a `<tr>` becomes a phantom column. `ACC_TABLE_ROW` is a row that shows a fill only
 * (`ACC_TABLE_ROW_SELECTED`, `ACC_TABLE_ROW_CURRENT`); `ACC_TABLE_ROW_HOVER` one that opens or picks something, with the
 * state layer across the whole row and the focus ring in the same shape. :3051 only: `shared/table` rows use them.
 */
export const ACC_TABLE_ROW = 'acc-tr';
export const ACC_TABLE_ROW_HOVER = 'acc-tr acc-tr-act focus:outline-none';
/** A selected row's fill (accent container) and an open row's (surface-dim), in the highlight's shape. */
export const ACC_TABLE_ROW_SELECTED = 'acc-tr-selected';
export const ACC_TABLE_ROW_CURRENT = 'acc-tr-current';
/** The row a link landed on: the accent container, held until the person moves away from it (`FleetTable landing`). */
export const ACC_TABLE_ROW_LANDED = 'acc-tr-landed';
/**
 * Rows that act as one target in their own `<tbody>` (a deployment and its failure line): hovering either paints the
 * state layer on both, one shape across them (`.acc-tr-group` in index.css), and hides the hairlines around them.
 */
export const ACC_TABLE_ROW_GROUP_HOVER = 'acc-tr-group cursor-pointer';
/**
 * A grid table's row (one built from `div`s: Logs, the Playground's Events tab) whose highlight covers the hairlines it
 * touches, so the hover highlight covers the divider. The row is
 * the first child of the block that draws its line (`DIVIDER_BELOW`); hover, press and keyboard focus light it, and
 * `ACC_GRID_ROW_LIT` while it holds a fill (open, selected).
 */
export const ACC_GRID_ROW = 'acc-grid-row';
export const ACC_GRID_ROW_LIT = 'acc-grid-row-lit';

/**
 * The quiet text action's own box, without its bleed: the 32px pill, Body M in ink, a 20px glyph 4px before the label, the
 * state layer and the keyboard ring. For a host that places the pill itself: a hover card's foot shifts its whole action
 * row, so two pills keep their own boxes (`AccHoverAction` in `calm/accHoverCard.tsx`).
 */
export const ACC_TEXT_ACTION_BOX = `inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2 body-medium text-ui-on-surface ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`;

/**
 * A quiet text action or link ("3 more", "Clear", "Open Logs"): the label in ink on a 32px pill that takes the
 * state layer. The label stays on the axis of the text around it; the pill reaches 8px past it, as a row's
 * highlight does (`ACC_ROW_BLEED`). `acc-text-action` marks it, so a pill that opens or ends a section card's body
 * (Show more, Show all) pulls its 6px of invisible padding into the card's room and its label sits 24px from the
 * card's edge (index.css).
 */
export const ACC_TEXT_ACTION = `acc-text-action -mx-2 ${ACC_TEXT_ACTION_BOX}`;

/**
 * The quiet text action one step down, in Body S: the link at a Key metrics card's foot ("All 11
 * shadow agents", `HomeDetailAnchor size="card"`), where the footer's rows are Body S. `ACC_TEXT_ACTION` scaled with its
 * type: a 28px pill (32px for Body M's 20px line, 28px for Body S's 17px) and a 6px bleed (the even step under 8px × 13/15),
 * so the label stays on the text axis; the same state layer and keyboard ring. Its vertical margins pull the pill back to
 * its 17px line (`0.5lh - 14px`, -5.5px each), so it adds no height to the line it sits on.
 */
export const ACC_TEXT_ACTION_SMALL = `-mx-1.5 my-[calc(0.5lh_-_14px)] inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-1.5 body-small text-ui-on-surface ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`;

/**
 * A target inside a table row that acts (hovering a row highlights the whole row, not just one element, while a hover
 * card shows on the individual element). The row is the one fill: it takes `.acc-tr-act` (index.css) and opens its
 * object. A value inside it that opens something deeper (a tab, a run, an owner) paints no fill of its own at rest or on
 * hover; it keeps its cursor, its tooltip or hover card on the element, its own click (stopping the row's) and the 2px
 * on-surface keyboard ring 2px out on 8px corners (the sortable header's ring). Never `ACC_TEXT_ACTION`,
 * `ACC_HOVER_LAYER` or `rounded-full` on such a target. UI kit controls drawn as controls (icon buttons, checkboxes,
 * the row pin) keep their own state layer.
 */
export const ACC_CELL_ACTION = `inline-flex items-center gap-1 rounded-small cursor-pointer ${ACC_FOCUS_RING}`;

/**
 * A selected row keeps the selected fill (Color rule 1); its hover and pressed layer paints on `::after`, over the fill
 * (Hover rule 1). Corners follow the row's own radius. :3051 only: the Traces list (`TracesListParts.tsx`).
 */
export const ACC_ROW_SELECTED =
  "relative bg-ui-surface-dim after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] after:transition-colors hover:after:bg-ui-state-hover active:after:bg-ui-state-pressed";
