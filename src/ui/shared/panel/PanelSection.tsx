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

import React from 'react';
import { Divider } from '../../foundation/Divider.tsx';
import { PanelGroup, type PanelGroupProps } from '../SettingsFields.tsx';

/**
 * The card panel's geometry, from the panel body's column:
 * - The content edge, 12px in on both sides, on the panel title's line: section
 *   titles, field labels' boxes, row glyphs and text, and the dividers
 *   (`PanelDivider`) start and end on it; so does a field's whole box.
 * - A row's or section header's hover and selected fill reaches 8px past the
 *   content edge and no further, as every row highlight does (`ACC_ROW_BLEED`).
 * A host wraps its stack in `PANEL_STACK` (4px in, where highlights start); rows
 * pad 8px back to the content (`PANEL_ROW_INSET`), boxes inset 8px
 * (`PANEL_STACK_BOX`). Row text sits 28px past the glyph's start (the 20px slot
 * and an 8px gap).
 */
export const PANEL_STACK = 'px-1';
export const PANEL_ROW_INSET = 'px-2';
export const PANEL_STACK_BOX = 'mx-2';
/**
 * Every row's vertical padding, and the only space between rows: rows are one line (36px) and stack
 * flush, so any two rows are 16px apart, text to text, and the first sits 12px under its section
 * title (the 28px header leaves 4px under the title's line). Measured on the App builder reference
 * (:3111) at 1512×910.
 */
export const PANEL_ROW_PAD = 'py-2';

/**
 * The card panel's vertical rhythm (measured on :3111 at 1512×910, UI kit spacing):
 * - section title → first row text 12px, → first box 12px (`PanelSection` `stack`);
 * - row → row 16px text to text; box → box 12px;
 * - section → section: 12px, the divider's 4px band with the hairline in it, 12px
 *   (14px from the last row to the hairline and from the hairline to the next title row).
 * Lay sections out in one column with this class and a `PanelDivider` between each two.
 */
export const PANEL_STACK_CLASS = 'flex flex-col gap-3';

/** The hairline between two sections: a 4px band, the line from content edge to content edge (8px into `PANEL_STACK`). */
export const PanelDivider: React.FC = () => (
  <div aria-hidden data-panel-divider="" className="flex h-1 shrink-0 items-center px-2">
    <Divider />
  </div>
);

/**
 * A card panel section: `AccPanelGroup variant="section"` in a `PANEL_STACK`, its header row's highlight 8px past the
 * content edge and its title on it (8px in). A section's adding goes through the header `+` (`add`); an empty section
 * is just its header row, with no sentence.
 */
export const PanelSection: React.FC<Omit<PanelGroupProps, 'variant' | 'titleInset'>> = (props) => (
  <PanelGroup {...props} variant="section" titleInset={8} />
);
