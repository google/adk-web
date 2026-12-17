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

// User-facing copy for the SDK groups family (`src/sdk/core/groups/`): the connected groups gallery demo. The group
// helpers announce nothing themselves. SDK code imports this file directly, never the src/copy.ts barrel. Keep every
// export name unique across copy/*.ts.

export const SDK_DEMO_GROUPS_TITLE = 'Connected groups';
export const SDK_DEMO_GROUPS_TILES = 'Connected tiles';
export const SDK_DEMO_GROUPS_FEWER = 'Fewer tiles';
export const SDK_DEMO_GROUPS_MORE = 'More tiles';
export const SDK_DEMO_GROUPS_WIDTH = 'Group width';
export const SDK_DEMO_GROUPS_LEAD = 'Lead card';
export const SDK_DEMO_GROUPS_TAIL = 'Tail card';
export const SDK_DEMO_GROUPS_LEAD_TEXT = 'A full-width lead joins the first row';
export const SDK_DEMO_GROUPS_TAIL_TEXT = 'A full-width section card joins the last row';
export const SDK_DEMO_GROUPS_ORDER = 'Saved column order';
export const SDK_DEMO_GROUPS_RESET = 'Reset order';
export const SDK_DEMO_GROUPS_EARLIER = 'Move earlier';
export const SDK_DEMO_GROUPS_LATER = 'Move later';

/** The demo's tile names, by id. */
export const SDK_DEMO_GROUPS_TILE_NAMES: readonly string[] = ['Runs', 'Pass rate', 'Median latency', 'Tokens', 'Cost', 'Errors', 'Tools', 'Sessions', 'Users'];

/** The demo's columns, by id. */
export const SDK_DEMO_GROUPS_COLUMNS = { baseline: 'Baseline run', candidate: 'Candidate run', notes: 'Notes' } as const;

/** The readout under the tiles. */
export const sdkDemoGroupsReadout = (count: number, columns: number, outer: number): string =>
  `${count} ${count === 1 ? 'tile' : 'tiles'} on ${columns} ${columns === 1 ? 'column' : 'columns'}, ${outer} outer corners`;

/** A hide or show toggle's name for one column. */
export const sdkDemoGroupsShow = (name: string): string => `Show ${name}`;

/** A move button's accessible name, such as "Move Notes earlier". */
export const sdkDemoGroupsMove = (name: string, later: boolean): string => `Move ${name} ${later ? 'later' : 'earlier'}`;
