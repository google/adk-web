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
 * What ACC reads ahead of a click, when, and how many at once: the one place to tune prefetching (`prefetch.ts` runs it).
 *
 * Each read is the page's own query (its key, function and staleTime), so a prefetched answer is what the page shows
 * without asking again, and a second prefetch inside that time asks nothing. Those staleTimes are at least the hub's
 * cache for the route (eval runs 30 s vs the hub's 10 s, tabs and the panels list 60 s vs 30 s, a panel and revisions
 * 30 s vs 30 s), so a prefetch never asks the hub for an answer it would serve from its cache anyway.
 *
 * Never read ahead: traces, actions (listing them wakes nothing but is slow on Substrate), and anything that runs an
 * action or starts or wakes an agent (its runtime, sessions or agent tree). `PrefetchRead` has no such kind.
 */

/** A read a prefetch may make. */
export type PrefetchRead =
  /** The agents list (route 1), which the Overview waits on. */
  | 'agent-rows'
  /** The agent's eval runs list (route 11): the Overview waits on it, Eval runs and a fleet's tabs read it. */
  | 'eval-runs'
  /** The serving revision, for an agent core deploys. */
  | 'revisions'
  /** An extension agent's tabs (route 13). */
  | 'tabs'
  /** An extension row's panels list (route 19), and for an agent the panel bodies its Overview reads first (route 20). */
  | 'panels';

export const PREFETCH_POLICY = {
  /**
   * Prefetch reads running at once, across every list; Home's reads take at most one fewer, so a row the person rests on
   * starts at once. A page's own reads never wait on them.
   */
  concurrency: 3,
  /** How long the pointer or keyboard focus rests on a row before its reads start, so a pass across a list reads nothing. */
  dwellMs: 150,
  /** After a navigation, queued reads are dropped at once; one still running that the new page didn't pick up is cancelled this much later. */
  orphanGraceMs: 1000,
  /** On Home, each agent row on screen: from the fleet's eval summary when that has the agent, else one read per row. */
  homeRow: ['eval-runs'],
  /** An agent row or nav entry the person rests on: what its Overview reads, then its tabs and Eval runs. */
  agent: ['agent-rows', 'eval-runs', 'revisions', 'tabs', 'panels'],
  /** A fleet the person rests on: its page's Eval runs tab. */
  fleet: ['eval-runs'],
} as const satisfies {
  concurrency: number;
  dwellMs: number;
  orphanGraceMs: number;
  homeRow: readonly PrefetchRead[];
  agent: readonly PrefetchRead[];
  fleet: readonly PrefetchRead[];
};
