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
 * How long each class of hub read stays fresh in the UI, ms: the one freshness table every `staleTime` names (a guard
 * test rejects a `staleTime` literal anywhere else). A read picks the class of the data it holds, not of the page that
 * shows it. The hub keeps its own route caches; these are at least as long, so a fresh answer here never asks for one
 * the hub would only serve from its cache.
 *
 * - `live`: re-read on every mount (a panel's body after an action, a page that must show the latest).
 * - `actions`: what a row's extension offers to do, which a click on another surface changes.
 * - `activity`: sessions and trace lists, which change as agents run.
 * - `status`: deployments and their state.
 * - `catalog`: what exists: the agents list, extensions, their settings and entries.
 * - `detail`: one agent's facts: evals, metrics, graph, capabilities.
 * - `history`: answers about the past that change only as new runs land.
 * - `static`: never changes once read (a finished session, the version).
 */
const READ_POLICY = {
  live: 0,
  actions: 5_000,
  activity: 10_000,
  status: 15_000,
  catalog: 30_000,
  detail: 60_000,
  history: 5 * 60_000,
  static: Infinity,
} as const satisfies Record<string, number>;

export type ReadClass = keyof typeof READ_POLICY;

/** The `staleTime` of a read of class `cls`. */
export const staleFor = (cls: ReadClass): number => READ_POLICY[cls];
