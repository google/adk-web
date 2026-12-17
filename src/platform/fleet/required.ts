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
 * The required-action trail: a required action is something the person must do (a failed deploy,
 * a firing alert, an eval gap). Needs attention lists it, and a press opens the page that holds it with its spot (`?spot=`).
 * No page strip stands.
 *
 * Adapted to a small pure model a host feeds (`RequiredItem`s): this file orders them, filters out what is done, and
 * shares "done" with Needs attention's todo store (`adk/genui/attentionDone.ts`).
 */
import { useMemo } from 'react';
import { markAttentionDone, undoAttentionDone, unmarkAttentionDone, useAttentionDone } from './attentionDone.ts';
import type { SpotId } from '../../ui/shared/spot.ts';

export type RequiredSeverity = 'error' | 'warning' | 'needs';

export interface RequiredItem {
  /** The done key: `${app}:${kind}`, as the Needs attention todo keys its row, so a tick in either clears both. */
  id: string;
  severity: RequiredSeverity;
  /** What to do or what happened, in words ("Error rate over the alert"). */
  reason: string;
  /** The page that holds it (a route or module id the host knows). */
  page: string;
  /** Where on the page it lives, when the page has a receiver for it. */
  spot?: SpotId;
  /** The agent it is about, when the host groups by agent. */
  agent?: string;
  /** The fact behind it, when the record has one ("Dev · 5 hours ago"). */
  fact?: string;
}

/** Severity order: error, warning, needs. */
export const SEVERITY_RANK: Record<RequiredSeverity, number> = { error: 0, warning: 1, needs: 2 };

/** Worst first; items of one severity keep the host's order. */
export function orderRequired<T extends RequiredItem>(items: readonly T[]): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((x, y) => SEVERITY_RANK[x.item.severity] - SEVERITY_RANK[y.item.severity] || x.i - y.i)
    .map((x) => x.item);
}

/** The worst severity among the items; unset when there are none. */
export function worstSeverityOf(items: readonly RequiredItem[]): RequiredSeverity | undefined {
  let worst: RequiredSeverity | undefined;
  for (const a of items) if (worst === undefined || SEVERITY_RANK[a.severity] < SEVERITY_RANK[worst]) worst = a.severity;
  return worst;
}

/** The items not yet done, worst first. */
export function openRequired<T extends RequiredItem>(items: readonly T[], done: ReadonlySet<string>): T[] {
  return orderRequired(done.size ? items.filter((a) => !done.has(a.id)) : items);
}

/** The worst open item whose spot is `spot`, or null. */
export function requiredAtSpot<T extends RequiredItem>(items: readonly T[], done: ReadonlySet<string>, spot: SpotId): T | null {
  return openRequired(items, done).find((a) => a.spot === spot) ?? null;
}

/** Marks an item done, in the todo's store, so every level clears at once. */
export const markRequiredDone = (id: string): void => markAttentionDone(id);

/** Brings an item back: the one named, else the last one ticked. */
export const undoRequiredDone = (id?: string): void => {
  if (id) unmarkAttentionDone(id);
  else undoAttentionDone();
};

export interface RequiredTrail<T extends RequiredItem> {
  /** Open items, worst first. */
  open: T[];
  /** The ids ticked this visit (the todo's store). */
  done: ReadonlySet<string>;
  /** The last id ticked, for an Undo. */
  lastDone: string | null;
  markDone: (id: string) => void;
  undo: (id?: string) => void;
}

/** The host's items with the done store applied, live across every reader. */
export function useRequired<T extends RequiredItem>(items: readonly T[]): RequiredTrail<T> {
  const { done, lastDone } = useAttentionDone();
  const open = useMemo(() => openRequired(items, done), [items, done]);
  return { open, done, lastDone, markDone: markRequiredDone, undo: undoRequiredDone };
}
