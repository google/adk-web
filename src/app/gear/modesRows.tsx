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
import { ROUTES } from '../../routes.ts';
import { MenuListItem } from '../../ui/menu/MenuListItem.tsx';
import { ACC_VIEW_GEAR_CREATE_VIEW } from '../../copy.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import type { GearRowProps } from '../../ui/shared/gear/types.ts';

const ACC_GEAR_CREATE_VIEW_ID = 'acc-gear-create-view';

/** Opens the full-page custom view builder and YAML importer. */
export const GearCreateViewRow: React.FC<GearRowProps> = ({ onClose }) => {
  const navigate = useAppNavigate();
  return (
    <MenuListItem
      id={ACC_GEAR_CREATE_VIEW_ID}
      role="menuitem"
      headline={ACC_VIEW_GEAR_CREATE_VIEW}
      leadingSymbol="add_2"
      onClick={() => {
        onClose();
        navigate(ROUTES.DEV_TOOLS_ADK_NEW_VIEW, { app: '', scope: '', view: '', tab: '', from: '' });
      }}
    />
  );
};
