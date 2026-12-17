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
 * The shell around every ADK page: the sidebar beside the page's content canvas,
 * which meets the window's top, right and bottom.
 *
 * One surface, one line:
 * 1. The panel and the content canvas share the canvas surface: `surface` in a `ui-canvas` scope (index.css), light
 *    #FDFCFC; in dark the scope re-points `surface` to dim's #171717 and the tonal `surface-dim` to bright's #1F1F1F,
 *    so a selected row (the panel's current pill included) and the prompt bubble stay lighter than the surface.
 * 2. A 1px on-surface-low divider on the panel's right edge parts the panel from the canvas, full height, open and
 *    collapsed (`ACC_SIDEBAR_NAV_CLASS` draws it as an inset shadow, `.acc-panel-divider` in index.css, so it takes no
 *    room). The resize edge draws nothing over it.
 * 3. One step lighter: cards, the right panel and the chat box, `surface-bright` (#FFF / #1F1F1F). A bright layer
 *    restores the normal ladder inside.
 */

/** The content canvas's scope (index.css `.ui-canvas`): in dark it lifts the surface one step, to #171717. */
export const ACC_CANVAS_SCOPE_CLASS = 'ui-canvas';

/** The frame behind the panel and the canvas: the canvas surface, so the panel and the canvas read as one surface. */
export const ACC_SHELL_SURFACE_CLASS = `${ACC_CANVAS_SCOPE_CLASS} bg-ui-surface`;

/** The divider between the panel and the canvas: 1px on-surface-low on the panel's right edge, taking no room. */
export const ACC_PANEL_DIVIDER_CLASS = 'acc-panel-divider';

/**
 * The sidebar (`NavRail`): transparent over the frame, so expanded and collapsed show the same surface, with the
 * divider on its right edge. No scope of its own: on the canvas surface the current row takes the canvas's tonal fill.
 */
export const ACC_SIDEBAR_NAV_CLASS = ACC_PANEL_DIVIDER_CLASS;
export const ACC_SIDEBAR_NAV_STYLE = { paddingTop: '8px', background: 'transparent' } as const;

/**
 * Where every column's first row starts under the canvas top: 24px, UI kit spacing xxl. The agent
 * panel's first row, the page header's title row and `AdkPage`'s title (its `py-6`) all start here.
 */
export const ACC_FIRST_ROW_TOP = 24;
/** The agent panel's rows: 32px pills (`NavRailListItem`), open and collapsed. */
export const ACC_PANEL_ROW_HEIGHT = 32;
/**
 * The first-row line, 40px under the canvas top: where a 32px first row starting 24px down centers. The page header's
 * controls, the floating settings panel's title and ✕ and the canvas card's tabs center on it.
 */
export const ACC_FIRST_ROW_LINE = ACC_FIRST_ROW_TOP + ACC_PANEL_ROW_HEIGHT / 2;
/** The first group's gap above its first row (`accModeNavGap(true, expanded)`): 8px open, 10px collapsed. */
export const ACC_PANEL_FIRST_GAP = { open: 8, collapsed: 10 } as const;

/**
 * The agent panel's top inset: the first row starts `ACC_FIRST_ROW_TOP` down, open and collapsed, so the row stays put
 * when the panel toggles. 16px open, 14px collapsed (the first group's gap sits above the row).
 */
export const panelTopInset = (expanded: boolean): number =>
  ACC_FIRST_ROW_TOP - ACC_PANEL_FIRST_GAP[expanded ? 'open' : 'collapsed'];

/** The content canvas beside the sidebar: the shared surface, square corners, the divider on its left (the panel's). */
export const ACC_SIDEBAR_PAGE_CLASS = `${ACC_CANVAS_SCOPE_CLASS} overflow-hidden bg-ui-surface`;
