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
 * Column widths for every table: a sort never changes a column's width, content fits its width, each column resizes, and
 * by default every width fits its content. Pure: `useAccTableColumns` measures, stores and renders; this file decides.
 *
 * The default fit: every column takes its content's width (its widest value over every row the table can show, its header
 * included), so a sort, a filter or Show more never moves a column. Room left over is shared in proportion to those widths,
 * or goes to the column that fills (a message, a summary). Nothing is cut and nothing steps aside:
 * short of room the gaps tighten to 24px, then the table takes its columns' width and scrolls sideways in `AdkScrollX`,
 * a filling column keeping a readable line (`ACC_FILL_OVERFLOW`). A table whose columns the person picks (`squeeze`)
 * first narrows its names and words, the widest first, each down to its floor, and scrolls only past that.
 *
 * Resizing moves one boundary: the columns on the side it moves into give up room, nearest first, down to their least; the
 * column on the other side takes it, so the table keeps its width. A column of names or words (`shrink`) may get narrower
 * than its content and ends its text in an ellipsis; amounts, times and marks never do.
 */

export interface ColumnSpec {
  key: string;
  /** Text that may end in an ellipsis once the person narrows the column (names, words). Unset: never below its content. */
  shrink?: boolean;
  /** Takes the room the other columns leave (a message, a summary); its text ends in an ellipsis. */
  fill?: boolean;
  /** May take a second line; fitting counts its two-line width. */
  wrap?: boolean;
  /** Never resized and skipped by a resize: a number is its width, `true` its content's (a checkbox, a row's actions). */
  fixed?: boolean | number;
  /** The least content width a shrinking or filling column keeps, px (default `ACC_COLUMN_FLOOR`). */
  floor?: number;
  /**
   * The most content width the column takes when fitting, px: a longer value is cut in the cell (`shrink` text, the
   * truncation tooltip) instead of widening the table. Double-click and Enter still fit to the whole content.
   */
  cap?: number;
}

export interface ColumnMeasure {
  /** Each column's content width on one line, its header included, px, without the cell padding. */
  content: Readonly<Record<string, number>>;
  /** A wrapping column's two-line content width. */
  least?: Readonly<Record<string, number>>;
  /** Each header's own width (its label and sort slot), px. */
  head?: Readonly<Record<string, number>>;
}

interface ColumnPad {
  /** The padding on each padded side of a cell, px, when the columns have room (UI kit table: 16). */
  max: number;
  /** The least it tightens to before the table takes its columns' width and scrolls sideways (12: a 24px gap). */
  min: number;
}

export interface ColumnFitOptions {
  /** The table's end cells pad on their inner side only (`AdkScrollX`, `TABLE_FLUSH_ENDS`). Default true. */
  flush?: boolean;
  /** Cell padding; a grid with a fixed gap passes `{ max: 0, min: 0 }` and leaves the gaps out of its room. */
  pad?: ColumnPad;
  /**
   * Short of room at the tightest gaps, the names and words (`shrink`) give up width before the table scrolls sideways:
   * one cap for all of them, so the widest ends in an ellipsis first and the short ones stay whole, none under its floor.
   * For a table whose columns the person picks: a picked column lands in view. Default false (content's width).
   */
  squeeze?: boolean;
}

interface AccColumnFit {
  /** The keys that show, in order: every spec's key, always (nothing steps aside). */
  shown: string[];
  /** Each column's width, px, padding included; they add up to the room, or past it when the table scrolls sideways. */
  widths: Record<string, number>;
  /** The padding on each padded side, px. */
  pad: number;
  /** The least each shown column may take when resized. */
  mins: Record<string, number>;
  /** What each shown column takes to show its content whole on one line: double-click and Enter fit to it. */
  natural: Record<string, number>;
}

const ACC_CELL_PAD: ColumnPad = { max: 16, min: 12 };
const ACC_COLUMN_FLOOR = 72;
/**
 * A filling column's width while the table scrolls sideways anyway, px: one readable line, the width of the hover cards
 * and the map's agent card. Squeezing a message to its 72px floor then loses content for nothing.
 */
export const ACC_FILL_OVERFLOW = 320;

const isFixed = (s: ColumnSpec) => s.fixed !== undefined && s.fixed !== false;

/** How many padded sides a column has at position `i` of `n`. */
const sidesAt = (i: number, n: number, flush: boolean) => (flush ? (i > 0 ? 1 : 0) + (i < n - 1 ? 1 : 0) : 2);

const floorOf = (s: ColumnSpec, m: ColumnMeasure) => Math.max(s.floor ?? ACC_COLUMN_FLOOR, m.head?.[s.key] ?? 0);

/**
 * The content a column needs to show whole when fitting: a filling column its floor (a readable line, `ACC_FILL_OVERFLOW`,
 * once the table scrolls sideways), a wrapping one its two lines.
 */
function needOf(s: ColumnSpec, m: ColumnMeasure, overflow = false): number {
  const content = Math.min(m.content[s.key] ?? 0, s.cap ?? Infinity);
  if (s.fill) return Math.min(content, overflow ? Math.max(floorOf(s, m), ACC_FILL_OVERFLOW) : floorOf(s, m));
  if (s.wrap && m.least?.[s.key]) return Math.min(m.least[s.key], content);
  return content;
}

/**
 * The base widths with the `shrink` columns capped so the content takes `budget` px: one cap for all of them, found by
 * bisection, none under its floor (or its content, when that is less). At their floors and still too wide, the table
 * scrolls the rest.
 */
function squeezeText(specs: readonly ColumnSpec[], m: ColumnMeasure, base: readonly number[], budget: number): number[] {
  const text = specs.map((s, i) => (s.shrink && !isFixed(s) ? i : -1)).filter((i) => i >= 0);
  if (!text.length) return [...base];
  const least = (i: number) => Math.min(base[i], floorOf(specs[i], m));
  const at = (i: number, cap: number) => Math.max(least(i), Math.min(base[i], cap));
  const want = budget - base.reduce((t, b, i) => (text.includes(i) ? t : t + b), 0);
  let lo = 0;
  let hi = Math.max(...text.map((i) => base[i]));
  for (let step = 0; step < 48; step++) {
    const mid = (lo + hi) / 2;
    if (text.reduce((t, i) => t + at(i, mid), 0) > want) hi = mid;
    else lo = mid;
  }
  return base.map((b, i) => (text.includes(i) ? at(i, lo) : b));
}

/** Shares `extra` px over `keys` in proportion to `weight` (equally when every weight is 0). */
function share(w: Record<string, number>, keys: readonly string[], weight: (k: string) => number, extra: number) {
  if (!keys.length || extra <= 0) return;
  const total = keys.reduce((t, k) => t + Math.max(0, weight(k)), 0);
  for (const k of keys) w[k] += total > 0 ? (extra * Math.max(0, weight(k))) / total : extra / keys.length;
}

/**
 * The default widths for `room` px, every column shown. Three regimes: everything fits at the full padding (the room left
 * is shared); it fits only with the gaps tightened (never under `pad.min`); or it doesn't fit even then (overflow): every
 * column at its least padding and its base width, a filling column at a readable line, nothing shared, so the widths add
 * up past the room and the table scrolls sideways. With `squeeze`, the names and words narrow to the room first, and an
 * overflow keeps them at their floors (a filling column at its floor too).
 */
export function fitAccColumns(specs: readonly ColumnSpec[], m: ColumnMeasure, room: number, opts: ColumnFitOptions = {}): AccColumnFit {
  const flush = opts.flush ?? true;
  const pad = opts.pad ?? ACC_CELL_PAD;
  const n = specs.length;
  // A fixed width in px holds its padding; a column fixed at its content pads like the others.
  const sides = specs.map((s, i) => (typeof s.fixed === 'number' ? 0 : sidesAt(i, n, flush)));
  const fixedW = (s: ColumnSpec) => (typeof s.fixed === 'number' ? s.fixed : (m.content[s.key] ?? 0));
  const baseOf = (overflow: boolean) => specs.map((s) => (isFixed(s) ? fixedW(s) : needOf(s, m, overflow)));
  const padSides = sides.reduce((a, b) => a + b, 0);
  const total = (b: readonly number[], p: number) => b.reduce((a, x) => a + x, 0) + padSides * p;
  let base = baseOf(false);
  let overflow = total(base, pad.min) > room + 0.5;
  if (overflow && opts.squeeze) {
    base = squeezeText(specs, m, base, room - padSides * pad.min);
    overflow = total(base, pad.min) > room + 0.5;
  } else if (overflow) base = baseOf(true);
  // Protect filling columns up to their readable line (`ACC_FILL_OVERFLOW`) before leaving full padding or unshrunk
  // `shrink` columns: tighten gaps first, then narrow `shrink` columns down to their floors.
  const fillIdeal = !overflow && specs.some((s) => s.fill && !isFixed(s))
    ? specs.map((s, i) => (s.fill && !isFixed(s) ? needOf(s, m, true) : base[i]))
    : null;
  if (fillIdeal && total(fillIdeal, pad.min) > room + 0.5) {
    const squeezed = squeezeText(specs, m, fillIdeal, room - padSides * pad.min);
    base = base.map((b, i) => (specs[i].fill ? b : squeezed[i]));
  }
  const padBasis = fillIdeal ?? base;
  // Room for every column at the full padding, or the gaps tighten (never under `pad.min`); in overflow, the least.
  const p = overflow
    ? pad.min
    : total(padBasis, pad.max) <= room || padSides === 0
      ? pad.max
      : Math.max(pad.min, pad.max - (total(padBasis, pad.max) - room) / padSides);
  const widths: Record<string, number> = {};
  const mins: Record<string, number> = {};
  const natural: Record<string, number> = {};
  specs.forEach((s, i) => {
    const padW = sides[i] * p;
    widths[s.key] = base[i] + padW;
    natural[s.key] = (isFixed(s) ? fixedW(s) : (m.content[s.key] ?? 0)) + padW;
    mins[s.key] = (isFixed(s) ? fixedW(s) : s.shrink || s.fill ? Math.min(base[i], floorOf(s, m)) : base[i]) + padW;
  });
  let spare = room - specs.reduce((t, s) => t + widths[s.key], 0);
  if (!overflow && spare > 0.5) {
    // A wrapping column unwraps first, then a filling column takes the rest; else every column grows a little.
    for (const s of specs.filter((x) => x.wrap && !isFixed(x))) {
      const grow = Math.min(spare, natural[s.key] - widths[s.key]);
      if (grow > 0) {
        widths[s.key] += grow;
        spare -= grow;
      }
    }
    const fills = specs.filter((s) => s.fill).map((s) => s.key);
    const flex = fills.length ? fills : specs.filter((s) => !isFixed(s)).map((s) => s.key);
    share(widths, flex, (k) => (fills.length ? natural[k] - widths[k] : widths[k]), spare);
  }
  return { shown: specs.map((s) => s.key), widths, pad: p, mins, natural };
}

/** The columns a resize may change: every shown one but the fixed. */
const adjustable = (specs: readonly ColumnSpec[], key: string) => {
  const s = specs.find((x) => x.key === key);
  return !!s && !isFixed(s);
};

/** The most column `key` can take: its width plus what every adjustable column after it can give. */
export function columnMax(fit: Pick<AccColumnFit, 'shown' | 'widths' | 'mins'>, specs: readonly ColumnSpec[], key: string): number {
  const i = fit.shown.indexOf(key);
  return fit.shown.slice(i + 1).reduce((t, k) => t + (adjustable(specs, k) ? Math.max(0, fit.widths[k] - fit.mins[k]) : 0), fit.widths[key] ?? 0);
}

/** Whether column `key` has a resize handle on its end edge: it adjusts and an adjustable column follows it. */
export function columnResizable(fit: Pick<AccColumnFit, 'shown'>, specs: readonly ColumnSpec[], key: string): boolean {
  const i = fit.shown.indexOf(key);
  return i >= 0 && adjustable(specs, key) && fit.shown.slice(i + 1).some((k) => adjustable(specs, k));
}

/**
 * Moves the end edge of column `key` by `delta` px. Moving out (delta > 0), the adjustable columns after it give up room,
 * nearest first, down to their least, and the column takes it; moving in, the column and then the ones before it give up
 * room, and the first adjustable column after the edge takes it. Fixed columns never change; the total stays the same.
 */
export function resizeAccColumns(
  fit: Pick<AccColumnFit, 'shown' | 'widths' | 'mins'>,
  specs: readonly ColumnSpec[],
  key: string,
  delta: number,
): Record<string, number> {
  const w = { ...fit.widths };
  const order = fit.shown;
  const i = order.indexOf(key);
  if (i < 0 || !delta || !columnResizable(fit, specs, key)) return w;
  const give = (keys: readonly string[], want: number) => {
    let left = want;
    for (const k of keys) {
      if (left <= 0) break;
      if (!adjustable(specs, k)) continue;
      const take = Math.min(left, Math.max(0, w[k] - fit.mins[k]));
      w[k] -= take;
      left -= take;
    }
    return want - left;
  };
  if (delta > 0) {
    w[key] += give(order.slice(i + 1), delta);
  } else {
    const taker = order.slice(i + 1).find((k) => adjustable(specs, k))!;
    w[taker] += give(order.slice(0, i + 1).reverse(), -delta);
  }
  return w;
}

/** Widths the person set, kept through a reload or a change of room, or null when they no longer apply. */
export interface StoredWidths {
  room: number;
  widths: Record<string, number>;
}

/**
 * The person's widths applied to the current fit: scaled to the room, each kept at its least, then the difference shared
 * (extra to the filling column, else over every adjustable one; a shortfall from the columns with room to give). Falls back
 * to the default fit when the columns changed or the person's widths can't fit.
 */
export function settleAccColumns(fit: AccColumnFit, specs: readonly ColumnSpec[], stored: StoredWidths | null | undefined, room: number): Record<string, number> {
  if (!stored || !stored.room) return fit.widths;
  const keys = Object.keys(stored.widths);
  if (keys.length !== fit.shown.length || fit.shown.some((k) => !(k in stored.widths))) return fit.widths;
  // The total the widths settle to: the room, or the fit's own total when the table scrolls sideways, so a person's widths never squeeze a column past what the default fit shows whole.
  const target = Math.max(room, fit.shown.reduce((t, k) => t + fit.widths[k], 0));
  const storedTotal = Object.values(stored.widths).reduce((t, x) => t + x, 0);
  const scale = target / Math.max(stored.room, storedTotal);
  const flex = fit.shown.filter((k) => adjustable(specs, k));
  const w: Record<string, number> = {};
  for (const k of fit.shown) w[k] = adjustable(specs, k) ? Math.max(fit.mins[k], stored.widths[k] * scale) : fit.widths[k];
  const sum = fit.shown.reduce((t, k) => t + w[k], 0);
  if (sum < target) {
    const fills = flex.filter((k) => specs.find((s) => s.key === k)?.fill);
    share(w, fills.length ? fills : flex, (k) => w[k], target - sum);
  } else if (sum > target) {
    const slack = (k: string) => w[k] - fit.mins[k];
    const room2 = flex.reduce((t, k) => t + slack(k), 0);
    if (room2 < sum - target) return fit.widths;
    const cut = sum - target;
    const before = Object.fromEntries(flex.map((k) => [k, slack(k)]));
    for (const k of flex) w[k] -= (cut * before[k]) / room2;
  }
  return w;
}
