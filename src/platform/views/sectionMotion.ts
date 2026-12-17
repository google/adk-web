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
 * Which sections of a view's stack move when they leave or join it, so the vertical movement stays smooth and fluid. The stack (`HomeGroupStack`) plays the
 * movement; this module only says, per section, whether the next time it leaves or joins the stack it moves or stands at
 * rest. Nothing here touches the page.
 *
 * - **Leaves with the exit movement:** a section deleted from its header (`requestSectionExit`, by the delete owner) and
 *   a section the store drops without a delete (the toast's Undo of an add), found by `noteSectionStore`.
 * - **Joins with the enter movement:** a section the toast's Undo brings back (`requestSectionEnter`) and a section the
 *   store gains (an add), found by `noteSectionStore`, unless the adder asked for a mount at rest
 *   (`enterSectionAtRest`, called in the same tick as the add).
 * - **Everything else stands at rest:** first paint, the progressive mount, a reload, a tab or view change, the view's
 *   Edit dialog's Save (`leaveSectionAtRest`), Needs attention showing or hiding with its items, a pinned extension's
 *   sections arriving with its catalog, and the canvas swapping a mounted stack for its replacement.
 *
 * A request is spent when the stack reads it (`takeSectionJoin`, `takeSectionLeave`), and goes stale after
 * `SECTION_MOTION_TTL_MS`, so a request for a section that never left or joined never fires later.
 */

/** How long a request waits for its section to leave or join the stack (ms): a busy page mounts the section late. */
export const SECTION_MOTION_TTL_MS = 5000;

type Side = 'join' | 'leave';
interface Request {
  move: boolean;
  /** Set by a caller that knows (a delete, an Undo, the adder); a store diff never overrides it. */
  explicit: boolean;
  at: number;
  /** The view's stack mounted when it was made (`mountSectionStack`), -1 when none was: only that stack plays it. */
  gen: number;
}

const requests = new Map<string, Request>();
const keyOf = (side: Side, viewId: string, sectionId: string) => `${side}\u0000${viewId}\u0000${sectionId}`;
const viewOf = (key: string) => key.split('\u0000')[1];
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Per view, the stacks on the page and the generation of the latest one (code review M2). A request belongs to the
 * stack that was mounted when it was made: the toast's Undo pressed on another tab, or a store change while the view was
 * away, never plays when the view comes back and its progressive mount adds the section.
 */
const stacks = new Map<string, { live: number; gen: number }>();
let nextGen = 0;
const genNow = (viewId: string) => {
  const s = stacks.get(viewId);
  return s && s.live > 0 ? s.gen : -1;
};

function put(side: Side, viewId: string, sectionId: string, move: boolean, explicit: boolean): void {
  const key = keyOf(side, viewId, sectionId);
  const had = requests.get(key);
  if (!explicit && had?.explicit && now() - had.at <= SECTION_MOTION_TTL_MS) return;
  requests.set(key, { move, explicit, at: now(), gen: genNow(viewId) });
}

function take(side: Side, viewId: string, sectionId: string, spend: boolean, gen: number): boolean {
  const key = keyOf(side, viewId, sectionId);
  const had = requests.get(key);
  if (!had) return false;
  if (spend || now() - had.at > SECTION_MOTION_TTL_MS) requests.delete(key);
  return now() - had.at <= SECTION_MOTION_TTL_MS && had.move && had.gen === gen && gen >= 0;
}

/** A view's stack mounted: returns its generation, which it passes when it reads a request. */
export function mountSectionStack(viewId: string): number {
  const gen = ++nextGen;
  stacks.set(viewId, { live: (stacks.get(viewId)?.live ?? 0) + 1, gen });
  return gen;
}

/**
 * A view's stack unmounted. With no other stack of the view on the page (`forget`, once no successor took its page), the
 * view's requests and its remembered store go: a return counts as first seen, and nothing moves on it.
 */
export function unmountSectionStack(viewId: string): void {
  const s = stacks.get(viewId);
  if (s) s.live = Math.max(0, s.live - 1);
}

/** Forgets a view whose stacks have all left the page: its requests and its remembered set (see `unmountSectionStack`). */
export function forgetSectionView(viewId: string): void {
  if ((stacks.get(viewId)?.live ?? 0) > 0) return;
  for (const key of [...requests.keys()]) if (viewOf(key) === viewId) requests.delete(key);
  known.delete(viewId);
}

/** The section deleted from its header leaves with the exit movement (the delete owner calls it before the delete). */
export function requestSectionExit(viewId: string, sectionId: string): void {
  put('leave', viewId, sectionId, true, true);
}

/** The section leaves at rest (the view's Edit dialog's Save): no movement, the page takes its new layout at once. */
export function leaveSectionAtRest(viewId: string, sectionId: string): void {
  put('leave', viewId, sectionId, false, true);
}

/** The section the toast's Undo brings back joins with the enter movement (called before the restore). */
export function requestSectionEnter(viewId: string, sectionId: string): void {
  put('join', viewId, sectionId, true, true);
}

/**
 * The adder lands the section itself: it mounts at rest, with no enter movement (step `flow`: a section that takes the
 * place its preview stood in). Call it in the same tick as the add, with the stored section's id.
 */
export function enterSectionAtRest(viewId: string, sectionId: string): void {
  put('join', viewId, sectionId, false, true);
}

/** Whether the section's join moves for the stack of generation `gen`; spends the request. */
export const takeSectionJoin = (viewId: string, sectionId: string, gen: number): boolean => take('join', viewId, sectionId, true, gen);
/** Whether the section's leave moves for the stack of generation `gen`; spends the request. */
export const takeSectionLeave = (viewId: string, sectionId: string, gen: number): boolean => take('leave', viewId, sectionId, true, gen);
/** Whether the section's leave moves, without spending it (a stack that unmounts in the same commit). */
export const peekSectionLeave = (viewId: string, sectionId: string, gen: number): boolean => take('leave', viewId, sectionId, false, gen);

/** Whether any section of the view has a live request to move (a stack that unmounts reads the page for its successor). */
export function hasSectionMotion(viewId: string): boolean {
  const t = now();
  for (const [key, r] of requests) if (r.move && t - r.at <= SECTION_MOTION_TTL_MS && viewOf(key) === viewId) return true;
  return false;
}

/** The section ids each view's store held at its last commit (`rememberSectionStore`), for the diff below. */
const known = new Map<string, ReadonlySet<string>>();

/**
 * Called while the view canvas renders its sections: a section the store gained since its last commit joins with the
 * enter movement (an add, or the Undo of an added section's delete), one the store dropped leaves with the exit
 * movement (the Undo of an add), unless a caller asked otherwise. `spec` holds the ids of the view's own spec (a default
 * view's code, a pinned extension's catalog): those arrive and go with their data, at rest. A view seen for the first
 * time since the page loaded has no previous set, so nothing moves.
 */
export function noteSectionStore(viewId: string, ids: readonly string[], spec: ReadonlySet<string>): void {
  const before = known.get(viewId);
  if (!before) return;
  const next = new Set(ids);
  for (const id of ids) if (!before.has(id) && !spec.has(id)) put('join', viewId, id, true, false);
  for (const id of before) if (!next.has(id) && !spec.has(id)) put('leave', viewId, id, true, false);
}

/** Called after the view canvas committed its sections: the set the next `noteSectionStore` compares with. */
export function rememberSectionStore(viewId: string, ids: readonly string[]): void {
  known.set(viewId, new Set(ids));
}

/** Test seam: forgets every request and every remembered set. */
export function resetSectionMotion(): void {
  requests.clear();
  known.clear();
  stacks.clear();
}
