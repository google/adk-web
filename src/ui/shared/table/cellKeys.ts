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

import type React from 'react';

/**
 * A control inside a row that opens something: its own press stays off the row, and every other key
 * still reaches the table. Enter and Space press the control, not the row; a click does not open the row. The arrows,
 * Home, End, Page Up and Page Down bubble on to the table's scroller, which moves between rows (`tableGrid.ts`).
 * Never stop every keydown on a cell: the row keys die there, and
 * a design guard test fails.
 */
export const stopRowPress = (event: React.KeyboardEvent): void => {
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
};

/** A click on a control inside a row that opens something: it presses the control, never the row. */
const stopRowClick = (event: React.MouseEvent): void => event.stopPropagation();

/** Both, to spread on a cell control's wrapper: `<span {...ROW_PRESS_GUARD}>`. */
export const ROW_PRESS_GUARD = { onClick: stopRowClick, onKeyDown: stopRowPress } as const;
