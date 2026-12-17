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
 * Where `?focus=` lands on the Manager's Home.
 * Supports the six group ids plus legacy group and stage route aliases (`alerts`, `production-health`,
 * `eval-trends`, `eval-coverage`, `fleet-operate`, `fleet-spend`, `fleet-evaluate`, `gateway`, `identity`,
 * `registry`, `audit`, `extension-adoption`).
 */
import { HOME_GROUP_KEYS, type HomeGroupKey } from '../../../platform/fleet/homeDetails.ts';

const HOME_TOP_GROUP_KEYS = ['fleet', 'kpis'] as const;
export type HomeFocusGroup = HomeGroupKey | (typeof HOME_TOP_GROUP_KEYS)[number];
const FOCUS_IDS: readonly string[] = [...HOME_TOP_GROUP_KEYS, ...HOME_GROUP_KEYS];

const HOME_FOCUS_ALIASES: Readonly<Record<string, HomeGroupKey>> = {
  agents: 'inventory',
  'eval-trends': 'inventory',
  'eval-coverage': 'inventory',
  'fleet-evaluate': 'inventory',
  alerts: 'issues',
  'production-health': 'issues',
  'fleet-operate': 'issues',
  'fleet-spend': 'cost',
  gateway: 'governance',
  identity: 'governance',
  registry: 'governance',
  audit: 'governance',
  'extension-adoption': 'governance',
};

export function homeFocusTarget(focus: string | null | undefined): HomeFocusGroup | null {
  if (!focus) return null;
  if (FOCUS_IDS.includes(focus)) return focus as HomeFocusGroup;
  return Object.hasOwn(HOME_FOCUS_ALIASES, focus) ? HOME_FOCUS_ALIASES[focus] : null;
}
