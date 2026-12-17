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

interface MenuNavigationContextType {
  pushMenu: (menu: React.ReactNode, options?: { hideSearch?: boolean }) => void;
  popMenu: () => void;
}

export const MenuNavigationContext = React.createContext<MenuNavigationContextType | null>(null);

interface MenuLayoutContextType {
  isAnyItemTruncated: boolean;
  reportTruncation: (id: string, isTruncated: boolean) => void;
  syncTruncation: boolean;
  resetCounter: number;
}

export const MenuLayoutContext = React.createContext<MenuLayoutContextType | null>(null);

/**
 * Whether rows render inside a floating menu (`role="menu"`). A `MenuItem` there carries a menu item role:
 * `menuitemradio` for a single pick, `menuitemcheckbox` for a multi pick or a switch row, else `menuitem`, with
 * `aria-checked`. Outside one (an inline list, the embedded variant) a row stays a plain button, since a menu item
 * role outside a menu is an ARIA error.
 */
export const MenuItemRoleContext = React.createContext(false);

export const useMenuLayout = () => {
    const context = React.useContext(MenuLayoutContext);
    return context;
};
