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

import type { TreatmentContract } from '../../core/kernel/treatment.ts';

/**
 * The select's trigger: a combobox that pops a listbox (APG select-only combobox). Its look is the kit piece the
 * screen uses (the filled field, the quiet pill), so the contract holds its semantics only.
 */
export const selectTriggerTreatment = {
  pattern: 'select',
  parts: {
    root: [
      { kind: 'attr', name: 'aria-haspopup', expect: 'listbox', why: 'APG combobox: a value picker pops a listbox, never a menu' },
      { kind: 'attr', name: 'aria-expanded', expect: /^(true|false)$/, why: 'APG combobox: the trigger says whether the listbox is open' },
    ],
  },
} as const satisfies TreatmentContract;

/**
 * The select's popup: the kit menu's floating surface and rows (`ui/menu/Menu.tsx`, `MenuItem.tsx`), so a select
 * looks like the menus beside it. The surface pads 8px, takes the medium corner token (the contract pins the
 * token, not a number) and the float glow (level 1 on a float); a row is
 * 36px high in Body S with the small corner; the current value carries the 20px check.
 */
export const selectPopupTreatment = {
  pattern: 'select',
  variant: 'popup',
  parts: {
    root: [
      { kind: 'class', includes: 'rounded-medium', why: 'the kit menu surface: the medium corner token of every float (its size is N2, open)' },
      { kind: 'class', includes: 'py-2', why: 'the kit menu surface: 8px above and below the rows' },
      { kind: 'class', includes: 'px-2', why: 'the kit menu surface: 8px beside the rows' },
      { kind: 'class', includes: 'min-w-[112px]', why: 'the kit menu surface: at least 112px wide' },
      { kind: 'css', property: 'box-shadow', expect: /0px 0px 20px 0px/, why: 'D-06: a float takes the level 1 glow, 0 0 20px' },
    ],
    list: [{ kind: 'attr', name: 'role', expect: 'listbox', why: 'APG combobox: the popup is a listbox' }],
    option: [
      { kind: 'attr', name: 'role', expect: 'option', why: 'APG listbox: each row is an option' },
      { kind: 'attr', name: 'aria-selected', expect: /^(true|false)$/, why: 'APG listbox: each option says whether it is picked' },
      { kind: 'attr', name: 'tabindex', expect: '-1', why: 'one Tab stop: focus stays on the trigger' },
      { kind: 'class', includes: 'min-h-[36px]', why: 'the kit menu row: 36px high' },
      { kind: 'class', includes: 'rounded-small', why: 'the kit menu row: the small corner on its fill' },
      { kind: 'class', includes: 'body-small', why: 'the kit menu row: Body S' },
      { kind: 'css', property: 'min-height', expect: '36px', why: 'the kit menu row: 36px high' },
    ],
    check: [{ kind: 'attr', name: 'aria-hidden', expect: /^(true|)$/, why: 'the check is drawn; the option carries the state' }],
  },
  optional: ['check'],
} as const satisfies TreatmentContract;
