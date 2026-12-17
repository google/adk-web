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

// Opens a settings gear submenu in a test, as a pointer does: the gear nests its options, so a
// row under Design options exists only once its submenu is open.
import { act, fireEvent, screen } from '@testing-library/react';

/** Hover the gear row labeled `label` (a submenu row) and return the popout it opened. */
export function openGearSubmenu(label: string): HTMLElement {
  const row = screen
    .getAllByText(label)
    .map((el) => el.closest('button'))
    .find((b): b is HTMLButtonElement => !!b && b.getAttribute('aria-haspopup') === 'menu');
  if (!row) throw new Error(`No gear submenu row labeled "${label}"`);
  act(() => {
    fireEvent.mouseEnter(row);
  });
  const popout = document.getElementById(row.getAttribute('aria-controls') ?? '');
  if (!popout) throw new Error(`Gear submenu "${label}" did not open`);
  return popout;
}
