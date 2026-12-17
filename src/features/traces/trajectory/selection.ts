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
 * Selection and expansion of the trajectory tree as pure functions (spec N4): every way of selecting expands the
 * row's parents and focuses it, and collapsing a parent that holds the selection moves the selected fill onto it.
 * The selection always has a visible row.
 */
import { ancestorIds, isLeafKind, rowHaystack, type Row, type Trajectory } from './model.ts';

/** The Run overview in the detail card. */
export const OVERVIEW = 'ov';

export interface TreeState {
  /** A row id, `OVERVIEW`, or null (nothing open: the detail card starts closed in drill layout). */
  sel: string | null;
  collapsed: ReadonlySet<string>;
  /** The row that holds the roving tab stop. */
  focus: string | null;
  /** The person has chosen something, so a narrower window shows it instead of the default. */
  touched: boolean;
}

export const initialTree = (sel: string | null, collapsed: Iterable<string> = []): TreeState => ({ sel, collapsed: new Set(collapsed), focus: sel && sel !== OVERVIEW ? sel : null, touched: sel !== null && sel !== OVERVIEW });

/** Select a row from anywhere (click, key, chart, link, error jump): its parents open and it takes focus. */
export function selectRow(t: Trajectory, s: TreeState, id: string): TreeState {
  if (!t.byId.has(id)) return s;
  const collapsed = new Set(s.collapsed);
  for (const a of ancestorIds(t, id)) collapsed.delete(a);
  return { sel: id, collapsed, focus: id, touched: true };
}

/** Select the leaf with number `n` (clamped). */
export function selectLeaf(t: Trajectory, s: TreeState, n: number): TreeState {
  const leaf = t.leaves[Math.max(0, Math.min(t.leaves.length - 1, n - 1))];
  return leaf ? selectRow(t, s, leaf.id) : s;
}

export function expandRow(s: TreeState, id: string): TreeState {
  const collapsed = new Set(s.collapsed);
  collapsed.delete(id);
  return { ...s, collapsed, focus: id };
}

/** Collapse a group; a selection inside it moves onto the group. */
export function collapseRow(t: Trajectory, s: TreeState, id: string): TreeState {
  const collapsed = new Set(s.collapsed).add(id);
  const inside = s.sel && s.sel !== OVERVIEW && ancestorIds(t, s.sel).includes(id);
  return { ...s, collapsed, focus: id, sel: inside ? id : s.sel, touched: s.touched || !!inside };
}

export function toggleRow(t: Trajectory, s: TreeState, id: string): TreeState {
  return s.collapsed.has(id) ? expandRow(s, id) : collapseRow(t, s, id);
}

/** The step-kind filters of the run band: User, Agent (model calls and replies), Thinking & tools (tool calls). */
export interface KindFilters {
  user: boolean;
  agent: boolean;
  tools: boolean;
}
export const ALL_KINDS: KindFilters = { user: true, agent: true, tools: true };
export const kindFilterOf = (r: Pick<Row, 'kind'>): keyof KindFilters => (r.kind === 'user' ? 'user' : r.kind === 'tool' ? 'tools' : 'agent');
const allKinds = (k: KindFilters): boolean => k.user && k.agent && k.tools;
/** A leaf the filters hide. */
export const hiddenByKind = (r: Row, k: KindFilters): boolean => isLeafKind(r.kind) && !k[kindFilterOf(r)];

/**
 * The rows to draw: the collapsed groups hide their rows. A search keeps the matching leaves, their parents (open)
 * and the selected row; `matches` counts leaves, null without a query. `onlyRoots` (the Name header's Turn filter)
 * keeps those top-level rows and everything under them.
 */
export function visibleRows(t: Trajectory, collapsed: ReadonlySet<string>, sel: string | null, query: string, onlyRoots: ReadonlySet<string> | null = null, kinds: KindFilters = ALL_KINDS): { rows: Row[]; matches: number | null; ids: string[] } {
  const q = query.trim().toLowerCase();
  let scoped = onlyRoots?.size ? t.rows.filter((r) => onlyRoots.has(r.id) || ancestorIds(t, r.id).some((a) => onlyRoots.has(a))) : t.rows;
  // A kind filter hides those steps, and any group left with none of its own; the selected row stays.
  if (!allKinds(kinds)) {
    const keep = new Set<string>();
    for (const r of scoped) {
      if (!isLeafKind(r.kind) || hiddenByKind(r, kinds)) continue;
      keep.add(r.id);
      for (const a of ancestorIds(t, r.id)) keep.add(a);
    }
    if (sel && sel !== OVERVIEW && t.byId.has(sel)) {
      keep.add(sel);
      for (const a of ancestorIds(t, sel)) keep.add(a);
    }
    scoped = scoped.filter((r) => keep.has(r.id));
  }
  if (!q) {
    // Rows are depth first: a collapsed row hides everything deeper until the next row at its own depth or above.
    const rows: Row[] = [];
    let hiddenBelow = Infinity;
    for (const r of scoped) {
      if (r.depth > hiddenBelow) continue;
      hiddenBelow = Infinity;
      rows.push(r);
      if (collapsed.has(r.id)) hiddenBelow = r.depth;
    }
    return { rows, matches: null, ids: [] };
  }
  const keep = new Set<string>();
  let matches = 0;
  const ids: string[] = [];
  for (const r of scoped) {
    if (!isLeafKind(r.kind) || !rowHaystack(r).includes(q)) continue;
    matches++;
    ids.push(r.id);
    keep.add(r.id);
    for (const a of ancestorIds(t, r.id)) keep.add(a);
  }
  if (sel && sel !== OVERVIEW && t.byId.has(sel)) {
    keep.add(sel);
    for (const a of ancestorIds(t, sel)) keep.add(a);
  }
  return { rows: scoped.filter((r) => keep.has(r.id)), matches, ids };
}

/** The error jump: the next failing leaf after the selected one, wrapping to the first. */
export function nextError(t: Trajectory, s: TreeState): Row | null {
  const cur = s.sel ? t.byId.get(s.sel) : null;
  const from = cur && isLeafKind(cur.kind) ? cur.n : 0;
  return t.errors.find((e) => e.n > from) ?? t.errors[0] ?? null;
}

/**
 * The next or previous problem (an error or a warning) from the selected leaf, wrapping round: E and Shift+E, and the
 * buttons beside the problem count. Nothing selected starts from the first (or the last, going back).
 */
export function stepProblem(t: Trajectory, s: TreeState, dir: 1 | -1): Row | null {
  const list = t.problems;
  if (!list.length) return null;
  const cur = s.sel ? t.byId.get(s.sel) : null;
  const from = cur && isLeafKind(cur.kind) ? cur.n : dir > 0 ? 0 : Infinity;
  if (dir > 0) return list.find((r) => r.n > from) ?? list[0];
  return [...list].reverse().find((r) => r.n < from) ?? list[list.length - 1];
}

/** What the detail shows in each layout: split shows the overview when nothing is picked; drill shows nothing until the person picks. */
export const detailSelection = (s: TreeState, layout: 'split' | 'drill'): string | null => (!s.touched && layout !== 'split' ? null : s.sel);
