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
 * The Panel with pins layout's own lists (gear → Navigation → Layout, `shared/accNav.ts`): the agents a person
 * pinned and the agents they opened last. Both are UI settings, kept in localStorage per browser like every other
 * prototype choice: the hub stores nothing for them. An entry is an agent's `app` name; a name the fleet no longer
 * lists stays stored and is simply not drawn, so it comes back if the agent does. Since ux-v2 the top bar's scope
 * picker reads the same pins and recent (`AccScopePicker.tsx`), and the working set below backs its tabs.
 */
import { createStoredState } from '../storage/index.ts';
import {
  ACC_VISIT_TIMES_KEY,
  clearAccRecentVisits,
  getAccVisitTimes,
  recordAccVisit,
  reloadAccVisitTimes,
  useVisitTimes,
} from './recent.ts';
import {
  ACC_VIEW_PINS_KEY,
  clearAccViewPins,
  getAccViewPins,
  reloadAccViewPins,
  toggleAccViewPin,
  useViewPinList,
  useViewPins,
} from './viewPins.ts';

export {
  ACC_VIEW_PINS_KEY,
  ACC_VISIT_TIMES_KEY,
  clearAccRecentVisits,
  clearAccViewPins,
  getAccViewPins,
  getAccVisitTimes,
  recordAccVisit,
  toggleAccViewPin,
  useViewPinList,
  useViewPins,
  useVisitTimes,
};

export const ACC_PINS_KEY = 'acc.navPins';
export const ACC_RECENT_KEY = 'acc.navRecent';
/** How many recently opened agents the panel keeps. */
const ACC_RECENT_LIMIT = 5;

const EMPTY: readonly string[] = [];

const parseStringList = (raw: string): readonly string[] => {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v !== '') : EMPTY;
};

const pins = createStoredState<readonly string[]>({
  key: ACC_PINS_KEY,
  defaultValue: EMPTY,
  parse: parseStringList,
});
const recent = createStoredState<readonly string[]>({
  key: ACC_RECENT_KEY,
  defaultValue: EMPTY,
  parse: parseStringList,
});

export const toggleAccPin = (app: string) => {
  if (!app) return;
  const list = pins.get();
  pins.set(list.includes(app) ? list.filter((a) => a !== app) : [...list, app]);
};

/** Recently opened agents, newest first, at most `ACC_RECENT_LIMIT`. */
export const useRecent = recent.useValue;
export const recordAccRecent = (app: string) => {
  if (!app) return;
  recordAccVisit(app);
  const list = recent.get();
  if (list[0] === app) return;
  recent.set([app, ...list.filter((a) => a !== app)].slice(0, ACC_RECENT_LIMIT));
};

/** Re-reads the lists from storage (tests). */
export const reloadAccNavLists = () => {
  pins.reload();
  recent.reload();
  reloadAccViewPins();
  reloadAccVisitTimes();
};
