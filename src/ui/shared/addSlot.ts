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
 * The add control and the mark of what is not added yet (the add control is a borderless
 * button with no dashed outline; a section being added shows a dashed outline of its card content, not opacity).
 *
 * - **The page's add control** (`ADD_SLOT_PAGE`, "Add new section") is a borderless button that is also a field, built
 *   from the kit's `on-surface` button roles (`Button variant="on-surface" size="ui-small"`: `bg-transparent` at rest,
 *   neutral `ui-state-layer` on hover/press and held while open, 36px height, `rounded-full` pill corners, `ps-4 pe-5`
 *   leading-icon padding so the pill hover highlight clears its 18px endcaps with balanced optical insets, Body M label,
 *   `add_2` and label in full ink, nothing at its end). It hugs its content and sits centred in the column
 *   (`ADD_SLOT_PAGE_WIDTH`, capped at 320px or the column's width below 480px); its option list opens centred above it at
 *   `ADD_SLOT_PAGE_LIST_WIDTH`.
 * - **The dialog's add control** (`ADD_SLOT`, "Add custom module") spans the list in a section's Edit dialog as the kit's
 *   tonal control (`bg-ui-on-surface-low`, 48px, `rounded-medium`, no edge, `pl-3 pr-4`, glyph and label at its start).
 * - **Dashed means "not added yet"**: the one owner of a dashed edge in the product is `PREVIEW_EDGES`, put on what
 *   previews a thing the person is about to add (the page's section preview, the Edit dialog composer's live card).
 *   Each outermost card inside it draws its edge dashed (1px, `on-surface-variant`, the card's own corner) in place of
 *   its solid edge; a body with no card gets one dashed outline on the 12px step. The CSS that draws it is the card
 *   owner's (`ui/index.css`), keyed on this class only. The add control never takes a dashed edge.
 */

/**
 * The dialog control's fill (`ADD_SLOT`): `on-surface-low`, the Label pill's wash of the ink (8% ink in light, 12% in
 * dark). It reads on a dialog's panel in both themes, and the hover layer on top deepens it on hover.
 */
const FILL = 'bg-ui-on-surface-low';

/** The keyboard ring of the control (the standard 2px ink ring, 2px off the edge): a button child's `:focus-visible`, or `data-keyboard-focus` on the control for a text field child (a field matches `:focus-visible` on a click too: `useKeyboardFocus`). */
const SLOT_RING =
  'has-[button:focus-visible]:outline has-[button:focus-visible]:outline-2 has-[button:focus-visible]:outline-offset-2 has-[button:focus-visible]:outline-ui-on-surface data-[keyboard-focus]:outline data-[keyboard-focus]:outline-2 data-[keyboard-focus]:outline-offset-2 data-[keyboard-focus]:outline-ui-on-surface';

/**
 * Shared layout, typography, ink, state layer and keyboard ring for both add controls: 8px between the glyph and the
 * label, Body M in full ink (`on-surface`), neutral hover/press state layer.
 */
const SLOT_BASE = `ui-state-layer relative flex min-w-0 cursor-pointer items-center gap-2 text-start body-medium text-ui-on-surface ${SLOT_RING}`;

/**
 * The add control in a dialog ("Add custom module"): a full-width 48px tonal row with the kit's leading-icon padding
 * (12px before the glyph, 16px after the label), 12px corners, and no edge. The host puts the glyph (`ADD_SLOT_GLYPH`)
 * and the label (`ADD_SLOT_LABEL`) inside; nothing goes at its end.
 */
export const ADD_SLOT = `${FILL} ${SLOT_BASE} h-12 w-full rounded-medium pl-3 pr-4`;

/**
 * The add control on the page ("Add new section"): the kit's borderless `on-surface` pill button
 * (`bg-transparent`, `h-9` 36px, `rounded-full`, `ps-4 pe-5` 16px/20px leading-icon padding so the pill hover highlight
 * clears its 18px endcaps with balanced optical insets, Body M in full ink). At rest only the glyph and label show;
 * hover and press paint the neutral `ui-state-layer`, and an open list holds the 8% state layer
 * (`data-[add-section-open]:after:opacity-100`) so the focused combobox reads as open. The host puts the glyph
 * (`ADD_SLOT_GLYPH`) and the field (`ADD_SLOT_PAGE_INPUT`) inside, and sizes it with `ADD_SLOT_PAGE_WIDTH`.
 */
export const ADD_SLOT_PAGE = `bg-transparent data-[add-section-open]:after:opacity-100 ${SLOT_BASE} h-9 justify-center rounded-full ps-4 pe-5`;

/**
 * On the page the borderless control hugs its content (`w-fit`) and sits centred in the column (`mx-auto`), growing as
 * the person types up to 320px (`max-w-80`), or up to the column's width when the column is narrower than 480px
 * (measured by a container query on the control's host, `ADD_SLOT_PAGE_HOST`).
 */
export const ADD_SLOT_PAGE_WIDTH = 'mx-auto w-fit max-w-80 [@container(max-width:479.98px)]:max-w-full';

/** The page control's dropdown list width: 320px on desktop, shrinking to keep 8px viewport collision margins on narrow screens. */
export const ADD_SLOT_PAGE_LIST_WIDTH = 'w-80 max-w-[calc(100vw-1rem)]';

/** The control's host on the page: the query container `ADD_SLOT_PAGE_WIDTH` measures (the column's inner width). */
export const ADD_SLOT_PAGE_HOST = '[container-type:inline-size]';

/**
 * The page's foot under the control, the page's last element: the view's column ends with it on every view (on Builder
 * on the ground of its Agents). The control is centred, and so is the toast an add or a delete shows ("<name> added",
 * Undo), so at the page's end the toast stood over the control for its whole life. Measured at 1440x900 and
 * 390x844: the toast is 60px tall and stands 24px over the window's foot, so the control needs 100px under it to keep 16px
 * clear of the toast; the smallest spacing step that gives that is 7rem (112px: 28px clear). A column with no control (a
 * state gate in its place) keeps its 32px foot (`pb-8`).
 */
export const ADD_SLOT_PAGE_FOOT = 'pb-28';

/** The control's `add_2` glyph: no tile, full ink. The host's `Icon` takes its size from the icon ramp. */
export const ADD_SLOT_GLYPH = 'shrink-0 text-current';

/** The control's label when it is text (a button's), in Body M, one line, full ink. */
export const ADD_SLOT_LABEL = 'min-w-0 flex-1 truncate body-medium text-current';

/**
 * The control's label when the control is a field (a combobox whose placeholder is the label): no box of its own, Body
 * M. At rest the placeholder is the label in full ink; with focus inside it turns muted (a field waiting for words), and
 * typed text reads in full ink. The control draws focus, so the field draws no outline.
 */
export const ADD_SLOT_INPUT =
  'min-w-0 flex-1 self-stretch cursor-pointer bg-transparent body-medium text-current caret-ui-on-surface outline-none placeholder:text-current focus:cursor-text focus:placeholder:text-ui-on-surface-variant';

/**
 * The page control's field: stacked over an invisible label sizer in a 1x1 grid so short queries never collapse the
 * borderless pill narrower than its rest label, while longer typed text grows it (`field-sizing: content`) smoothly up
 * to `ADD_SLOT_PAGE_WIDTH`'s cap and scrolls horizontally inside.
 */
export const ADD_SLOT_PAGE_INPUT =
  'min-w-0 w-full self-stretch cursor-pointer bg-transparent body-medium text-current caret-ui-on-surface outline-none placeholder:text-current focus:cursor-text focus:placeholder:text-ui-on-surface-variant supports-[field-sizing:content]:w-auto supports-[field-sizing:content]:min-w-full supports-[field-sizing:content]:max-w-full supports-[field-sizing:content]:[field-sizing:content]';

/**
 * Put on what previews a thing not added yet: its outermost cards draw their edge dashed, a body with no card one
 * dashed outline (in `ui/index.css`). With `data-preview-solid` on the same element the dashes turn
 * into the cards' solid edge over 150ms, and the word "Preview" in it fades out (the add's hand-over).
 */
export const PREVIEW_EDGES = 'acc-preview-edges';

/**
 * The one word "Preview" on what is not added yet, in one style wherever it shows: Body S, muted ink, one line (beside
 * the section title on the left through `SectionHeader` `mark`, or on the composer's preview card).
 */
export const ADD_SLOT_PREVIEW_WORD = 'shrink-0 whitespace-nowrap body-small text-ui-on-surface-variant';
