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
import { MenuListItem } from '../../ui/menu/MenuListItem.tsx';
import { useTheme } from '../../contexts/ThemeContext.tsx';
import { useCloudStatus } from '../../platform/core/state.ts';
import { signOutOfTeamInstance } from '../../platform/cloud/signOut.ts';
import {
  ACC_MODULE_RAIL_THEME,
  ACC_MODULE_RAIL_THEME_DARK,
  ACC_MODULE_RAIL_THEME_LIGHT,
  ACC_MODULE_RAIL_THEME_SYSTEM,
  BUTTON_SIGN_OUT,
} from '../../copy.ts';
import { GearChoice, GearPopoutRow } from '../../ui/shared/gear/GearParts.tsx';
import type { GearRowProps } from '../../ui/shared/gear/types.ts';

const THEMES = [
  { value: 'system', label: ACC_MODULE_RAIL_THEME_SYSTEM },
  { value: 'light', label: ACC_MODULE_RAIL_THEME_LIGHT },
  { value: 'dark', label: ACC_MODULE_RAIL_THEME_DARK },
] as const;

/** Gear -> Theme: System, Light, Dark, saved per browser. A pick closes the menu. */
export const GearThemeRow: React.FC<GearRowProps> = ({ onClose }) => {
  const { themePreference, setThemePreference } = useTheme();
  return (
    <GearPopoutRow
      id="acc-gear-theme"
      label={ACC_MODULE_RAIL_THEME}
      symbol="routine"
      value={THEMES.find((t) => t.value === themePreference)?.label}
    >
      {THEMES.map((t) => (
        <GearChoice
          key={t.value}
          id={`acc-gear-mode-${t.value}`}
          label={t.label}
          checked={themePreference === t.value}
          onPick={() => {
            setThemePreference(t.value);
            onClose();
          }}
        />
      ))}
    </GearPopoutRow>
  );
};

/** Sign out, only on a remote host (the team instance). */
export const GearSignOutRow: React.FC<GearRowProps> = ({ onClose }) => {
  const status = useCloudStatus();
  if (status.data?.host !== 'remote') return null;
  return (
    <MenuListItem
      headline={BUTTON_SIGN_OUT}
      leadingSymbol="logout"
      onClick={() => {
        onClose();
        signOutOfTeamInstance();
      }}
    />
  );
};
