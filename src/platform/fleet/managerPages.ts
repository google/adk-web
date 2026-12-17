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
 * The Manager's pages: one entry per Manager route, in its nav group. `adkModules.ts` turns each into
 * the nav row the Manager nav draws, and `AdkRoutes.tsx` routes each through `ManagerRoutePage`,
 * apart from `fleet` which mounts `AdkFleetPage`. Data only: no component imports, so the nav model can read it.
 *
 * Each entry names the field gap blocking server-side data and the agents-cli
 * command that gets someone started, so no page is ever blank.
 */
import { ROUTES } from '../../routes.ts';
import {
  ACC_RAIL_DESC_FLEET,
  ADK_NAV_HOME,
} from '../../copy.ts';

/** The Manager nav's groups, in order: Home (no label), then Operate, Quality, Extensions. */
type ManagerGroup = 'home' | 'operate' | 'quality' | 'extensions';

export interface ManagerPageSpec {
  id: string;
  group: ManagerGroup;
  label: string;
  description: string;
  /** A Material Symbols Rounded ligature in the app's subset. */
  icon: string;
  route: string;
  /** The path, at the root (`AdkRoutes`). */
  path: string;
  /** The GAP ids that block the page's data (section 5), shown by the stub. */
  gap: string;
  /** The agents-cli command the stub's empty state offers. */
  command: string;
}

const pathOf = (route: string) => route.slice(ROUTES.DEV_TOOLS_ADK.length + 1);
const page = (spec: Omit<ManagerPageSpec, 'path'>): ManagerPageSpec => ({ ...spec, path: pathOf(spec.route) });

export const MANAGER_PAGES: readonly ManagerPageSpec[] = [
  page({ id: 'fleet', group: 'home', label: ADK_NAV_HOME, description: ACC_RAIL_DESC_FLEET, icon: 'home', route: ROUTES.DEV_TOOLS_ADK_FLEET, gap: 'G1, G2, G6, G7', command: 'agents-cli hub serve' }),
];

