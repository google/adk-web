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
import { Menu } from '../ui/menu/Menu.tsx';
import { MenuDivider } from '../ui/menu/MenuDivider.tsx';
import { gearSections } from './gear/index.ts';

/**
 * The settings menu: renders the gear registry (`app/gear/index.ts`) by group: the demo rows, then a
 * hairline and the app's own settings. Anchored below `#acc-nav-settings`
 * (`anchorOrigin: bottom/right`, `transformOrigin: top/right`) in the global top bar.
 */
export const SettingsMenu: React.FC<{
  anchorEl: HTMLElement | null;
  onClose: () => void;
  placement?: 'below' | 'above' | 'beside';
}> = ({ anchorEl, onClose, placement = 'below' }) => (
  <Menu
    anchorEl={anchorEl}
    open={Boolean(anchorEl)}
    onClose={onClose}
    holdTopWhileOpen
    anchorOrigin={
      placement === 'below' || placement === 'beside'
        ? { vertical: 'bottom', horizontal: 'right' }
        : { vertical: 'top', horizontal: 'left' }
    }
    transformOrigin={
      placement === 'below'
        ? { vertical: 'top', horizontal: 'right' }
        : { vertical: 'bottom', horizontal: 'left' }
    }
    // The Menu panel supplies the corner (12px, every float's) and the themed elevation glow: no call-site radius or
    // shadow.
    className={`!p-2 select-none !overflow-visible !w-[280px]${placement === 'beside' ? ' !ml-6' : ''}`}
  >
    {gearSections().map((section) => (
      <React.Fragment key={section.id}>
        {section.hairline && <MenuDivider />}
        {section.rows.map(({ id, Row }) => (
          <Row key={id} onClose={onClose} />
        ))}
      </React.Fragment>
    ))}
  </Menu>
);
