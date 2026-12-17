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

import type { GearEntry, GearGroup } from '../../ui/shared/gear/types.ts';
import { OPTIONAL_INTERNAL_GEAR } from '../../platform/optionalModules.ts';
import { foundationsGear } from './foundations.ts';
import { modesGear } from './modes.ts';
import { evalGear } from './eval.ts';
import { managerGear } from './manager.ts';

export type { GearEntry, GearGroup } from '../../ui/shared/gear/types.ts';

/** Every lane's rows in lane order; `accGearRows` sorts them for the menu. */
export const ACC_GEAR_LANES: readonly (readonly GearEntry[])[] = [
  foundationsGear,
  modesGear,
  OPTIONAL_INTERNAL_GEAR,
  evalGear,
  managerGear,
];

/**
 * The menu's groups in order: the demo rows, then the app's own settings (Theme, Sign out) after a
 * hairline. No group draws a section label.
 */
export const ACC_GEAR_GROUPS: readonly { id: GearGroup; hairline?: boolean }[] = [
  { id: 'demo' },
  { id: 'app', hairline: true },
];

const groupIndex = (group: GearGroup) => ACC_GEAR_GROUPS.findIndex((g) => g.id === group);

/** The gear menu's rows: by group, then by `order`; a stable sort keeps lane order on ties. */
export const gearRows = (lanes: readonly (readonly GearEntry[])[] = ACC_GEAR_LANES): GearEntry[] =>
  lanes
    .flat()
    .slice()
    .sort((a, b) => groupIndex(a.group) - groupIndex(b.group) || a.order - b.order);

/** The menu as drawn: each group that has rows, with its rows in order. */
export const gearSections = (lanes: readonly (readonly GearEntry[])[] = ACC_GEAR_LANES) => {
  const rows = gearRows(lanes);
  return ACC_GEAR_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id) })).filter((g) => g.rows.length > 0);
};
