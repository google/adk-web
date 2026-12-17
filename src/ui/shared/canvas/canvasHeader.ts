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

import { ACC_TOP_BAR_CLASS } from '../panelGeometry.ts';

/** The expanded canvas' header row: the 52px top-bar band, 12px sides, 6px between controls. */
export const CANVAS_HEADER_ROW_CLASS = `flex shrink-0 items-center gap-1.5 px-3 ${ACC_TOP_BAR_CLASS}`;

/**
 * Added to the row while the canvas is a card (not full screen): 4px under the row, inside the 52px band, centers the
 * row 24px under the card's top (`ACC_FLOAT_HEADER_CENTER`), on the first-row line with the page header and the agent
 * panel's first row, since the card floats 16px down. Below `sm` (no
 * agent panel) the row centers in the band. The padding moves with the card's corners when full screen toggles.
 */
export const CANVAS_CARD_HEADER_CLASS =
  'pb-1 max-sm:pb-0 transition-[padding] duration-medium1 ease-standard motion-reduce:transition-none';
