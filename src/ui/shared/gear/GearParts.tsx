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
 * The gear menu's parts: every caller draws its rows from these, so the menu
 * reads as one list.
 */
import React from 'react';
import { MenuListItem } from '../../menu/MenuListItem.tsx';
import { NavRailPopoutRow } from '../../navigation-rail/NavRailPopoutRow.tsx';

/**
 * A row that opens its rows beside the menu: the design layer's `NavRailPopoutRow`, so the popout sits 4px off the
 * menu's edge, flips to its other side when the window has no room, and never covers the menu. Inside a popout it opens
 * the next level, on the same side. The current pick is a muted readout before the chevron. `id` lands on the row; the
 * popout is `${id}-menu`. Leave `symbol` out among choice rows, which lead with no glyph.
 */
export const GearPopoutRow: React.FC<{
  id: string;
  label: string;
  symbol?: string;
  value?: string;
  children: React.ReactNode;
}> = ({ id, label, symbol, value, children }) => (
  <NavRailPopoutRow id={`${id}-menu`} label={label} symbol={symbol ?? ''} trailingText={value} rowProps={{ id }}>
    {children}
  </NavRailPopoutRow>
);

/**
 * One pick in a choice list: a `menuitemradio` row with the selected fill and a check. `onPick` gets the press (pointer
 * or keyboard, `detail`), so a host can tell how it was made. A `disabled` row stays in the list, takes no pick and draws
 * the kit's disabled state. Data attributes (a host's hook) land on the row.
 */
export const GearChoice: React.FC<
  {
    id?: string;
    label: string;
    detail?: string;
    checked: boolean;
    disabled?: boolean;
    onPick: (event: React.MouseEvent<HTMLElement>) => void;
  } & { [data: `data-${string}`]: string | undefined }
> = ({ id, label, detail, checked, disabled = false, onPick, ...data }) => (
  <MenuListItem
    {...data}
    id={id}
    role="menuitemradio"
    aria-checked={checked}
    aria-disabled={disabled || undefined}
    headline={label}
    supportingText={detail}
    selected={checked}
    selectionType="single"
    disabled={disabled}
    onClick={(event) => {
      if (!disabled) onPick(event);
    }}
  />
);
