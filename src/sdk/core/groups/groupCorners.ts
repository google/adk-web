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
 * Connected group corners: the pure geometry
 * of cards that sit 4px apart and read as one shape. A corner is on the group's outline (it takes the card corner)
 * when no member touches either of the two edges that meet there; every other corner is small (8px). A short last
 * row's step is a second outer corner. A full-width tail card under the grid, or one or more lead cards over it,
 * join the same outline.
 *
 * Corners are logical (`ss` top start, `se` top end, `es` bottom start, `ee` bottom end), so a right-to-left page
 * mirrors them with the grid. Class names stay in the kit (`src/ui/shared/calm/statusGroup.ts`); this module answers
 * only which corner is outer, per breakpoint, and the morph timing a host uses when a corner changes.
 */
import { css, type CssDeclarations } from '../kernel/attrs.ts';
import { sdkWarn } from '../kernel/dev.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';

/** A member's four corners: start-start (top start), start-end (top end), end-start (bottom start), end-end (bottom end). */
export type GroupCorner = 'ss' | 'se' | 'es' | 'ee';

/** Per corner, true when it is on the group's outline (the card corner), false when it meets a neighbor (small). */
export type GroupCorners = Record<GroupCorner, boolean>;

/** The four corners in writing order. */
export const GROUP_CORNERS: readonly GroupCorner[] = ['ss', 'se', 'es', 'ee'];

/** The seam between members of one group, in px (UI kit spacing xs). Separate cards keep the 16px card gap. */
export const GROUP_GAP_PX = 4;
/** The small corner where two members meet, in px (UI kit small). */
export const GROUP_INNER_PX = 8;
/** The card corner's default, in px: the outline of a group, and every corner of a held or lone card. */
export const GROUP_OUTER_PX = 24;

/** The card corner as the kit's token (`--acc-card-corner`), with its default as the fallback. */
export const GROUP_OUTER_RADIUS = `var(--acc-card-corner, ${GROUP_OUTER_PX}px)`;
/** UI kit small as its token (`--sys-shape-corner-small`), with its default as the fallback. */
export const GROUP_INNER_RADIUS = `var(--sys-shape-corner-small, ${GROUP_INNER_PX}px)`;

/**
 * The corner morph: a corner that changes (a card held, the seams forming again) eases over 150ms on the standard
 * curve. Under reduced motion the change is instant (`cornerMorphOf`).
 */
export const GROUP_CORNER_MORPH = { duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' } as const;

/**
 * How long every member keeps the card corner all round after a reorder that is not a drag (keys, a host swap), in
 * ms: the 320ms spring glide less the 150ms morph, so the seams finish forming as the glide lands.
 */
export const GROUP_GLIDE_HOLD_MS = 320 - GROUP_CORNER_MORPH.duration;

/** Every corner on the outline: a lone card, every member while one is held, the ghost. */
export const ALL_OUTER: Readonly<GroupCorners> = Object.freeze({ ss: true, se: true, es: true, ee: true });
/** No corner on the outline: a member fully surrounded. */
export const ALL_INNER: Readonly<GroupCorners> = Object.freeze({ ss: false, se: false, es: false, ee: false });

/** A count of members or columns: whole, at least one. A non-finite value (NaN, Infinity) falls back to one. */
const whole = (value: number, fallback = 1): number => (Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback);

/** The grid's columns for `count` members: whole, at least one, never more than the members. */
const columnsFor = (count: number, columns: number): number => Math.max(1, Math.min(whole(columns, count), count));

/**
 * Which corners of the member at `index` of `count`, on `columns` columns, are on the group's outline.
 * `below`: a full-width tail card sits 4px under the grid across every column of the row after the last, so members
 * directly over it round their bottom corners inward, while a member over an empty short-row slot keeps its exposed
 * bottom-end corner outer. `above`: a full-width lead card sits 4px over the first row, so it rounds its top corners
 * inward.
 */
export function groupOuterCorners(index: number, count: number, columns: number, below = false, above = false): GroupCorners {
  const n = whole(count);
  const cols = columnsFor(n, columns);
  const i = Number.isFinite(index) ? Math.floor(index) : 0;
  if (i < 0 || i >= n) sdkWarn(`groupOuterCorners: index ${index} is outside a group of ${n}.`);
  const tailRow = Math.floor((n - 1) / cols) + 1;
  const has = (row: number, col: number): boolean => {
    if (col < 0 || col >= cols) return false;
    if (row >= 0 && row * cols + col < n) return true;
    return (below && row === tailRow) || (above && row === -1);
  };
  const row = Math.floor(i / cols);
  const col = i - row * cols;
  return {
    ss: !has(row - 1, col) && !has(row, col - 1),
    se: !has(row - 1, col) && !has(row, col + 1),
    es: !has(row + 1, col) && !has(row, col - 1),
    ee: !has(row + 1, col) && !has(row, col + 1),
  };
}

/**
 * Which corners of a full-width tail card 4px under a grid of `count` members on `columns` columns are on the
 * outline: its bottom corners always, its top start never (column 0 always holds a member in the row above), and its
 * top end only when a short last row leaves the slot above it empty.
 */
export function groupTailOuterCorners(count: number, columns: number): GroupCorners {
  const n = whole(count);
  const cols = columnsFor(n, columns);
  return { ss: false, se: n % cols !== 0, es: true, ee: true };
}

/**
 * Which corners of a full-width lead card 4px over a grid of `count` members on `columns` columns are on the outline:
 * its top corners always, its bottom start never, and its bottom end only when the first row is short of the
 * columns. With no members under it the lead stands alone: every corner outer.
 */
export function groupLeadOuterCorners(count: number, columns: number): GroupCorners {
  const n = Number.isFinite(count) ? Math.floor(count) : 0;
  if (n < 1) return { ...ALL_OUTER };
  return { ss: true, se: true, es: false, ee: n < whole(columns) };
}

/**
 * Which corners of the lead at `index` of `leads` full-width leads, stacked 4px apart over a grid of `count` members
 * on `columns` columns, are on the outline: the first lead's top corners, the last lead's bottom corners as one
 * lead's (`groupLeadOuterCorners`), and small where two leads meet.
 */
export function groupLeadStackOuterCorners(index: number, leads: number, count: number, columns: number): GroupCorners {
  const under = index >= leads - 1 ? groupLeadOuterCorners(count, columns) : { es: false, ee: false };
  return { ss: index === 0, se: index === 0, es: under.es, ee: under.ee };
}

/** How a group sits: its members, its columns, and the full-width cards joined over (`leads`) and under it (`tail`). */
export interface GroupShapeOptions {
  count: number;
  columns: number;
  /** Full-width lead cards stacked over the grid. Default 0. */
  leads?: number;
  /** A full-width tail card under the grid. Default false. */
  tail?: boolean;
}

/** The corners of every piece of one group, and how many corners sit on its outline. */
export interface GroupShape {
  leads: GroupCorners[];
  cells: GroupCorners[];
  tail: GroupCorners | null;
  /** Outer corners across every piece: 4 for a rectangle, 5 when a short last row (or first row) leaves a step. */
  outer: number;
}

/**
 * The whole group at once: every lead, member and tail with its corners, plus the outline's outer-corner count, so a
 * check or a treatment contract can assert the outline (four corners, five with a step) without walking the grid.
 */
export function groupShape(options: GroupShapeOptions): GroupShape {
  const leadCount = Number.isFinite(options.leads) ? Math.max(0, Math.floor(options.leads ?? 0)) : 0;
  const n = Number.isFinite(options.count) ? Math.max(0, Math.floor(options.count)) : 0;
  const tail = options.tail ?? false;
  const leads = Array.from({ length: leadCount }, (_, i) => groupLeadStackOuterCorners(i, leadCount, n, options.columns));
  const cells = Array.from({ length: n }, (_, i) => groupOuterCorners(i, n, options.columns, tail, leadCount > 0));
  const tailCorners = tail ? (n > 0 ? groupTailOuterCorners(n, options.columns) : { ...ALL_OUTER }) : null;
  const pieces = [...leads, ...cells, ...(tailCorners ? [tailCorners] : [])];
  const outer = pieces.reduce((sum, corners) => sum + GROUP_CORNERS.filter((k) => corners[k]).length, 0);
  return { leads, cells, tail: tailCorners, outer };
}

/** A group's columns at the base width, and at one breakpoint (an opaque variant name) when they change there. */
export interface GroupLayout {
  columns: number;
  at?: { variant: string; columns: number };
  /** False for a group that sets its own columns at every width: no one-column stack on a phone. Default true. */
  phone?: boolean;
}

/** The variant name a phone stack's corners take (one column under the small breakpoint). */
export const GROUP_PHONE_VARIANT = 'max-sm';

/** One corner across breakpoints: outer or not at the base width, then each variant where it differs. */
export interface CornerPlan {
  corner: GroupCorner;
  outer: boolean;
  variants: { variant: string; outer: boolean }[];
}

/**
 * Plans one piece's corners across a layout: the base columns, the breakpoint's columns where a corner differs there,
 * then the phone stack (one column) where it differs from the base. `cornersAt(columns)` is the piece's corner rule,
 * such as `(c) => groupOuterCorners(i, count, c)`. Variants equal to the base are left out, so a renderer writes the
 * fewest classes and every variant is known from the first render.
 */
export function groupCornerPlan(layout: GroupLayout, cornersAt: (columns: number) => GroupCorners): CornerPlan[] {
  const base = cornersAt(layout.columns);
  const wide = layout.at ? cornersAt(layout.at.columns) : base;
  const phone = layout.phone === false ? base : cornersAt(1);
  return GROUP_CORNERS.map((corner) => {
    const variants: CornerPlan['variants'] = [];
    if (layout.at && wide[corner] !== base[corner]) variants.push({ variant: layout.at.variant, outer: wide[corner] });
    if (phone[corner] !== base[corner]) variants.push({ variant: GROUP_PHONE_VARIANT, outer: phone[corner] });
    return { corner, outer: base[corner], variants };
  });
}

/** The corners that differ between two states, so a host morphs only those. */
export const changedCorners = (from: GroupCorners, to: GroupCorners): GroupCorner[] => GROUP_CORNERS.filter((k) => from[k] !== to[k]);

const LOGICAL_RADIUS: Record<GroupCorner, string> = {
  ss: 'border-start-start-radius',
  se: 'border-start-end-radius',
  es: 'border-end-start-radius',
  ee: 'border-end-end-radius',
};

/**
 * Corner radii as logical CSS declarations (`border-start-start-radius` and the rest), for a host that writes
 * inline styles (a ghost, a canvas piece). Logical properties mirror on a right-to-left page by themselves.
 */
export function groupCornerStyle(
  corners: GroupCorners,
  radii: { outer?: string; inner?: string } = {},
): CssDeclarations {
  const outer = radii.outer ?? GROUP_OUTER_RADIUS;
  const inner = radii.inner ?? GROUP_INNER_RADIUS;
  return css(Object.fromEntries(GROUP_CORNERS.map((k) => [LOGICAL_RADIUS[k], corners[k] ? outer : inner])));
}

/**
 * The physical radius property a logical corner lands on, for reading `getComputedStyle` or animating physical
 * keyframes: `ss` is top left in a left-to-right page and top right in a right-to-left one. Read `isRTL(el)` at the
 * time of the read.
 */
export function physicalCorner(corner: GroupCorner, rtl = false): string {
  const vertical = corner[0] === 's' ? 'top' : 'bottom';
  const atStart = corner[1] === 's';
  const horizontal = atStart !== rtl ? 'left' : 'right';
  return `border-${vertical}-${horizontal}-radius`;
}

/** The corner morph for now: 150ms on the standard curve, or 0ms when motion is reduced (`feedback.reducedMotion`). */
export function cornerMorphOf(feedback?: Feedback): { duration: number; easing: string } {
  return { duration: reducedMotionOf(feedback) ? 0 : GROUP_CORNER_MORPH.duration, easing: GROUP_CORNER_MORPH.easing };
}
