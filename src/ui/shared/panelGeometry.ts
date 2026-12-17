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
 * Geometry of the top bar and their right-hand surfaces: the floating
 * settings panel (`AccSettingsPanel`) and the canvas card. Both float 16px
 * under the top bar's line and 12px from the right and bottom of the page.
 *
 * The settings panel is NOT an overlay: the page reserves room for it
 * (`accPanelReserve`) on the right of its header, conversation and chat
 * box, so opening the panel moves them left. The panel box and every
 * reservation read the same numbers so they can't drift apart.
 */

import { ACC_FIRST_ROW_LINE, ACC_FIRST_ROW_TOP, ACC_PANEL_ROW_HEIGHT } from './shellGeometry.ts';

/**
 * Top bar: one centre line for every control in the top row of the page — the
 * nav rail's close toggle, the page header's icons and the expanded canvas
 * header. From the UI kit desktop toolbar (`h-13 px-4 py-2`, 36px icon
 * buttons): a 52px band, controls 8px (spacing s) from the top of the window,
 * so their centres sit 26px down. Rule: command-center/AGENTS.md "Top bar".
 */
export const ACC_TOP_BAR_HEIGHT = 52;
/** Space above a top-bar control (UI kit spacing s, `py-2`). */
export const ACC_TOP_BAR_INSET = 8;
/** Top-bar icon button: `IconButton size="ui-small"`, 36×36. */
export const ACC_TOP_BAR_CONTROL = 36;
/** The band's height as a class, for header rows (Tailwind v3 has no `h-13`). */
export const ACC_TOP_BAR_CLASS = 'h-[52px]';

/**
 * The page header (`AccPageHeader`, the Inspector's header): a toolbar row in place of a page title (Playground,
 * Inspect). Its title row starts 24px under the canvas top with the agent panel's first row and `AdkPage`'s title:
 * a 56px row, 24px above a 32px row the size of the panel's rows, so a 32px title picker fills it and the 36px icon buttons center on the first-row line, 40px
 * down. Below `sm` the panel is a sheet with nothing to line up with, so the row keeps 12px. 28px (spacing xxxl) in
 * from the left.
 */
export const ACC_PAGE_HEADER_INSET = ACC_FIRST_ROW_TOP;
export const ACC_PAGE_HEADER_HEIGHT = ACC_FIRST_ROW_TOP + ACC_PANEL_ROW_HEIGHT;
export const ACC_PAGE_HEADER_CENTER = ACC_FIRST_ROW_LINE;
export const ACC_PAGE_HEADER_CLASS = 'h-14 pt-6 max-sm:pt-3';
/**
 * The page header's end inset (`pr-5`): with a 36px button's 8px padding, its last glyph sits 28px from the visible
 * right edge, as the title sits 28px from the left ("Top bar" rule 1a).
 */
export const ACC_PAGE_HEADER_END_INSET = 20;
/**
 * A header that holds a page title (`ACC_PAGE_TITLE`, Headline L; the Inspector's) takes `AdkPage`'s title row instead:
 * the title starts 24px down with every first row and its actions center on the title's 36px line, 42px down.
 * It grows when its actions wrap.
 */
export const ACC_PAGE_TITLE_LINE = 36;
export const ACC_TITLE_HEADER_CLASS = 'min-h-[60px] pt-6';

/**
 * The floating settings panel (`AccSettingsPanel`): 340px wide (400px is too
 * wide for its content), 16px from the top and 12px from the right like the canvas card. Resizable from its left edge
 * (`AccPanelResize`) between 320 and 560px, never so far that the
 * conversation beside it gets narrower than `ACC_PANEL_MIN_CONTENT`.
 */
export const ACC_SETTINGS_PANEL_WIDTH = 340;
export const ACC_SETTINGS_PANEL_MIN_WIDTH = 320;
export const ACC_PANEL_MAX_WIDTH = 560;
export const ACC_PANEL_MIN_CONTENT = 360;
/** Page leading inset on title-row surfaces (`pl-7`, spacing xxxl, 28px), matching `ACC_PAGE_HEADER_CLASS`. */
export const ACC_PAGE_LEADING_INSET = 28;
/** Max width of a right-edge overlay sheet when a host is too narrow to hold panel and content side by side (`min(75%, 384px)`). */
export const ACC_PANEL_SHEET_MAX_WIDTH = 384;
/** Inset from the page's right edge (`right-3`). */
export const ACC_PANEL_FLOAT_X = 12;
/**
 * Inset from the top of the page (the top bar's 1px line) for every right-hand float beside the page header: the
 * settings panel, the canvas card and the tuner docks. 16px, UI kit spacing l, to the top menu bar's
 * bottom border. The right and bottom keep 12px, the Gemini Enterprise expanded side panel's `my-3 mr-3` gutter.
 */
export const ACC_PANEL_FLOAT_Y = 16;
/**
 * Where a floating surface's header row centers, from the surface's own top: 24px, so the settings panel's title and
 * the canvas card's tabs sit on the first-row line with the page header and the agent panel's first row.
 * `ACC_SETTINGS_PANEL_HEADER_CLASS` and `CANVAS_CARD_HEADER_CLASS` put it there.
 */
export const ACC_FLOAT_HEADER_CENTER = ACC_FIRST_ROW_LINE - ACC_PANEL_FLOAT_Y;
/**
 * The settings panel's header: 52px, its row centered `ACC_FLOAT_HEADER_CENTER` under the panel's top over 4px of
 * bottom padding (`ACC_SETTINGS_PANEL_HEADER_CLASS`), so the body starts 68px under the canvas top, where the 12px
 * float and the 56px header put it.
 */
export const ACC_SETTINGS_PANEL_HEADER_HEIGHT = 52;
/** Slot padding around the canvas card: 16px top (`ACC_PANEL_FLOAT_Y`), 12px right and bottom. */
export const ACC_CANVAS_CARD_SLOT_CLASS = 'pb-3 pr-3 pt-4';
/**
 * Air between the panel's left edge and the conversation: 24px, the canvas's minimum side
 * padding (the landings' `px-6`), so content keeps 24px to both edges.
 */
export const ACC_PANEL_AIR = 24;

/**
 * What the page reserves on the right for a settings panel of `width`: the
 * conversation, the chat box AND the page header, since the panel runs the
 * full height beside them. `floatX`: the panel's right inset (`useAccPanelFloat()`,
 * 8px in the rail layout).
 */
export const panelReserve = (width: number = ACC_SETTINGS_PANEL_WIDTH, floatX: number = ACC_PANEL_FLOAT_X) =>
  width + floatX + ACC_PANEL_AIR;

/**
 * The page header's share of a `accPanelReserve`: up to the panel's edge, without the air. The
 * header keeps its own side inset (`AccPageHeader`: the last glyph 28px from its right edge, as
 * the title is 28px from its left), so adding the air too pushed its actions 24px further from the
 * panel than its title is from the left edge.
 */
export const headerReserve = (reserve: number | undefined) =>
  reserve ? Math.max(0, reserve - ACC_PANEL_AIR) : 0;

/**
 * The right padding of a header that carries its own end inset, beside a right-hand panel: the reserve up to the
 * panel's edge plus `ACC_PAGE_HEADER_END_INSET`, so its last control keeps the inset it has with the panel closed.
 * An inline `paddingRight` replaces a `pr-*` class, so the
 * bare `accHeaderReserve` goes only on a wrapper around such a header, never on the header itself. 0 with no panel.
 */
export const shellHeaderPadEnd = (reserve: number | undefined) => {
  const edge = headerReserve(reserve);
  return edge ? edge + ACC_PAGE_HEADER_END_INSET : 0;
};

/**
 * Reservation transition: a 250ms tween on padding (`duration-medium1`) on the
 * strong ease-out, so the thread glides aside as the panel opens instead of
 * jumping, and settles with the panel's sheet (stiffened to settle near 270ms).
 * Not the Material standard curve, whose start is slow.
 */
export const ACC_PANEL_RESERVE_TRANSITION =
  'transition-[padding] duration-medium1 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none';
