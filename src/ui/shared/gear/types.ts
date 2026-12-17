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

/** Props every gear row gets: `onClose` closes the settings menu (call it after a pick that should dismiss it). */
export interface GearRowProps {
  onClose: () => void;
}

/**
 * The menu's groups, in the order `ACC_GEAR_GROUPS` lists them: what a demo
 * shows, then the app's own settings after a hairline.
 */
export type GearGroup = 'demo' | 'app';

/**
 * One row in the gear's settings menu. A feature lane adds rows only to its
 * own `gear/<lane>.ts`; the menu draws each group's rows in place, sorted by `order` (ties keep lane order).
 *
 * - `Row` is a component, so it can read hooks and return `null` to hide itself (Sign out off a remote host).
 * - `group` names where the row sits; `order` places it inside that group. Leave gaps (100, 110, ...) so a later lane
 *   can slot between rows.
 */
export interface GearEntry {
  id: string;
  group: GearGroup;
  order: number;
  Row: React.FC<GearRowProps>;
}
