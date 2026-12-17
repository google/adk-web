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
 * Calm density, the class names every page shares (AGENTS.md "Calm density"). Patterns from Linear and Apple, values
 * from UI kit ("References give patterns; UI kit gives every value").
 */
import { ACC_CARD_STATE_LAYER } from '../card.ts';
import { ACC_FOCUS_RING } from '../hoverInk.ts';
import { ACC_CARD_GAP_DEFAULT, ACC_CARD_GAP_VAR } from './cardGap.ts';
import { ACC_SECTION_GAP_DEFAULT, ACC_SECTION_GAP_VAR } from './sectionGap.ts';
import {
  ACC_HERO_TITLE_TYPE_DEFAULT,
  ACC_PAGE_TITLE_TYPE_DEFAULT,
  ACC_SECTION_TITLE_TYPE_DEFAULT,
} from './titleType.ts';

export { ACC_CARD_GAP_DEFAULT, ACC_CARD_GAP_VAR, ACC_SECTION_GAP_DEFAULT, ACC_SECTION_GAP_VAR };

/** Row actions show on hover and keyboard focus at the row's end, and always on touch (rule 6). 150ms on the glide. */
export const ACC_ROW_ACTIONS =
  'flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none';

/**
 * The gap from a page section's title line to its body: baked at 16px (UI kit spacing l)
 * via `--acc-section-gap` fallback.
 */
export const ACC_SECTION_GAP = 'var(--acc-section-gap,16px)';

/**
 * A section: its Headline S title, the section gap to the body; sections sit 40px apart (rule 2). Every page section takes it.
 */
export const ACC_SECTION = 'flex flex-col gap-[var(--acc-section-gap,16px)]';
/** The body under a title row that is not a flex sibling of it (`AdkSection`'s fold): the same gap as padding. */
export const ACC_SECTION_BODY = 'pt-[var(--acc-section-gap,16px)]';
/**
 * A page's scroll viewport (`PageScroller`, `PageFrame`, Builder Home). Hides the native classic scrollbar
 * (`custom-scrollbar-content`: `scrollbar-width: none` + `::-webkit-scrollbar { display: none }`) so full-bleed
 * sections such as `<WaveBand>` extend edge-to-edge with zero right-hand gap, and overflow changes from folds or
 * filters move the centered column only vertically (`[scrollbar-gutter:stable]` reserves 0px while the native bar is
 * hidden). `PageScroller` pairs this viewport with a fading overlay scrollbar thumb.
 */
export const ACC_PAGE_SCROLLER = 'min-h-0 flex-1 overflow-y-auto custom-scrollbar-content [scrollbar-gutter:stable]';

/**
 * The gap between the cards of one group: UI kit spacing l, 16px, via `--acc-card-gap` fallback.
 * A grid or column of sibling cards takes `ACC_CARD_GAP`, never a gap of its own; `ACC_CARD_GAP_X` is the column gap alone.
 */
export const ACC_CARD_GAP = 'gap-[var(--acc-card-gap,16px)]';
export const ACC_CARD_GAP_X = 'gap-x-[var(--acc-card-gap,16px)]';
/**
 * A 36px control on a section title's 24px line, its words on the title's baseline (a search field, a quiet menu
 * button): aligned on the baseline it reaches 5px over the line and 7px under it (measured), so it pulls both and takes
 * no room. The title row stays 24px and the body stays one section gap under the title's line, whatever sits at the
 * line's end.
 */
export const ACC_TITLE_LINE_CONTROL = '-mt-[5px] -mb-[7px]';
/**
 * The run of 36px icon-only controls at the end of a section title's 24px line (Edit, add, search icon): centered on the
 * line and pulled 6px over and under it, so the line stays 24px and the title keeps its place (the
 * Key metrics row grew to 28px and dropped its title 4px when its Edit sat on the baseline).
 */
export const ACC_TITLE_LINE_ICON = 'self-center -my-1.5';
/**
 * The end slot of a section title's 24px line, the box that holds the line's controls: 24px
 * tall whatever it holds, its controls centered on the line and overflowing it evenly. A 36px or a 40px control (a
 * `size="small"` button, a search field) adds no height, so the line stays 24px and the body one section gap under it.
 * The owner of every title line's end slot: the section-header pattern's run, and any host that draws a title line.
 */
export const ACC_TITLE_LINE_SLOT = 'flex h-6 items-center self-center';
/**
 * The page's text axis: everything outside a card starts 4px in from the content edge and ends 4px in from it, inside
 * the cards' rounded edges (so all the text labels align with the rounded cards;
 * 4px, as the UI kit ramps use even numbers).
 * UI kit spacing xs. The cards' 16px corners (19.2px drawn) pull their visible edge in near the top and bottom, so text
 * or a control on the card's box edge reads as overhanging it. Padding only: a block's words, marks and controls move,
 * its line, its gaps and the cards keep their place. Owners: `ACC_SECTION_TITLE` and
 * `ACC_SECTION_TITLE_ROW`, `AdkPage`'s header (the page title, the back link and the header's controls); a free-standing
 * block (a note line, a plot, a label column) adds one of these to its own classes.
 */
/** A block that spans the content column: its start and its end sit on the axis. */
export const ACC_TEXT_INSET = 'px-1';
/** A title, or a column that only meets the start edge (Compare's label column, which keeps its own end padding). */
export const ACC_TEXT_INSET_START = 'ps-1';
/** The end of a section title's line, where its control or legend ends. */
export const ACC_TEXT_INSET_END = 'pe-1';
/** A page section's title, on the text axis: every page section's (`AdkSection`, `FleetSection`, `HomeGroups`). */
export const ACC_SECTION_TITLE = `${ACC_SECTION_TITLE_TYPE_DEFAULT} acc-section-title text-ui-on-surface ${ACC_TEXT_INSET_START}`;
/** A section title inside a block that carries `ACC_TEXT_INSET` itself, so the title and its content move together. */
export const ACC_SECTION_TITLE_FLUSH = `${ACC_SECTION_TITLE_TYPE_DEFAULT} acc-section-title text-ui-on-surface`;
/** A page's title (`AdkPage` h1), baked at Headline L (`28px/36px`, weight 350). */
export const ACC_PAGE_TITLE = `${ACC_PAGE_TITLE_TYPE_DEFAULT} acc-page-title text-ui-on-surface`;
/** Centered landing hero title (Home hero, Onboarding), kept at Display M (`36px/44px`, weight 320). */
export const ACC_HERO_TITLE = `${ACC_HERO_TITLE_TYPE_DEFAULT} acc-page-title text-ui-on-surface`;
export const ACC_SECTIONS = 'flex flex-col gap-10';
/**
 * A section title's line when it holds more than the title (no subtext under
 * section headers): the section's control or legend at the line's end, on the title's baseline, where a subtext would
 * have said the scope. It wraps under the title when the line runs short. Nothing sits under a section title. The line's
 * end sits on the text axis, 4px in, as its title's start does. The line is 24px (`min-h-6`, the title's
 * line height): a control on it takes `ACC_TITLE_LINE_ICON` or `ACC_TITLE_LINE_CONTROL` and adds no height.
 */
export const ACC_SECTION_TITLE_ROW = `flex min-h-6 min-w-0 flex-wrap items-baseline justify-between gap-x-6 gap-y-1 ${ACC_TEXT_INSET_END}`;
/**
 * A quiet menu button, the control at the end of a section title's line (the Agent Overview's time range) and in the
 * fleet tables' toolbar: 36px, the label in ink, a muted 20px `arrow_drop_down` after it, no fill at rest, the card state
 * layer on hover and press.
 */
export const ACC_QUIET_BUTTON = [
  'inline-flex h-9 max-w-[240px] items-center gap-0.5 rounded-full pl-3 pr-2 body-medium text-ui-on-surface',
  ACC_CARD_STATE_LAYER,
  ACC_FOCUS_RING,
].join(' ');

/** A one-line meta under a page title or a name, never under a section title: Body S muted, items joined with " · " by the caller (rule 1). */
export const ACC_META = 'body-small text-ui-on-surface-variant';
