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
 * The selected form of a nav glyph whose font has no good filled form: the glyph's
 * own OUTLINED form, drawn by `<Icon>` exactly as at rest, plus a few authored shapes painted in the same ink. So the
 * artwork stays in the Material Symbols Rounded icon system and the silhouette stays the font's, keeping a designed
 * filled state rather than only bolding the stroke.
 *
 * ## The format
 *
 * One entry per glyph (`SELECTED_ART`); adding a designed glyph is one entry. An entry is drawn as one `aria-hidden`
 * inline `<svg viewBox="0 0 100 100">` stacked exactly on the glyph's 1em box (`SelectedArt.tsx`), under the glyph.
 *
 * - Coordinates are % of the glyph's 1em box, measured on the glyph as `<Icon>` draws it at 20px, its optical scale
 *   included (`drawnAs.scale`: `search` 1.1, `monitoring` 1.2). Contours below are extracted directly from the
 *   self-hosted Apache-2.0 Material Symbols Rounded subset font (`ui/public/fonts/material-symbols/MaterialSymbolsRounded-Subset.woff2`,
 *   v2.987, `opsz` 20) and checked against the rendered glyph at 16, 20 and 24px. Absolute commands only
 *   (M L H V Q C A Z), arcs no larger than a half circle, so a test can bound every path inside the box.
 * - `shapes` are painted in `currentColor`. A filled shape takes `fillRule` (`evenodd` makes holes); `grow` pushes a
 *   filled region out by that many units on every side (a round-joined stroke of twice the width in the same ink). A
 *   solid region under an outline traces the outline's INNER edge and grows by half its stroke, so its edge sits on the
 *   stroke's centre line: no seam shows, and nothing reaches past the font's silhouette. `line` draws the path as a
 *   round-capped line that wide instead of filling it. `opacity` makes a see-through region (the ink at that alpha).
 * - `cuts` knock detail out of the shapes (an SVG mask in the same svg): same fields, painted as holes. A cut never
 *   reaches the glyph itself, which `<Icon>` draws over the art.
 * - `maxPx`: the art is drawn up to 20px (the optical size it was measured on), or up to `maxPx` where it was measured
 *   to fit the larger drawing too; a larger glyph keeps the font's form.
 * - `outline`: `'rest'` draws the outlined glyph at its rest weight over the art; `'none'` hides it (it still holds the
 *   box), for an entry whose shapes redraw the glyph whole, as a knock-out of a solid shape must.
 *
 * Nothing here animates: a selected state is a swap. A glyph with no entry keeps the font's form (`<Icon filled>`).
 */
import { GOOGLE_OPTICAL_BALANCE, UI_OPTICAL_BALANCE } from '../Icons.tsx';
import { SEARCH_ICON_GEOMETRY } from '../customIcons.tsx';

export interface SelectedArtShape {
  /** SVG path data in the glyph's 0–100 box. */
  readonly d: string;
  /** Fill rule of a filled shape; `evenodd` makes its inner subpaths holes. Default `nonzero`. */
  readonly fillRule?: 'nonzero' | 'evenodd';
  /** Grows a filled shape outward by this many box units (a round-joined stroke of twice the width). */
  readonly grow?: number;
  /** Draws the path as a round-capped, round-joined line this many box units wide instead of filling it. */
  readonly line?: number;
  /** The ink's opacity, 0–1 (default 1): a see-through region, such as a lens's glass. */
  readonly opacity?: number;
}

export interface SelectedIconArt {
  /** Regions painted in the glyph's ink, under the glyph. */
  readonly shapes: readonly SelectedArtShape[];
  /** Regions knocked out of `shapes` (a mask); the glyph drawn over the art is never cut. */
  readonly cuts?: readonly SelectedArtShape[];
  /** `'rest'`: the outlined glyph at its rest weight draws over the art. `'none'`: the art alone draws the selected form. */
  readonly outline: 'rest' | 'none';
  /** The font and optical scale the coordinates were measured on (a test keeps them in step with `<Icon>`). */
  readonly drawnAs: { readonly font: 'primary' | 'google'; readonly scale: number };
  /**
   * The largest glyph size (px) the art is drawn at; default `SELECTED_ART_MAX_PX`. Up to 20px `<Icon>` draws every glyph
   * at optical size 20, the drawing the coordinates come from; above it the font redraws the glyph for its size (`opsz`
   * follows the size), so a larger glyph keeps the font's form unless the art was measured to fit it.
   */
  readonly maxPx?: number;
  /** One line: what the selected form shows. */
  readonly note: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Path helpers (pure; numbers rounded to 0.01).
// ---------------------------------------------------------------------------------------------------------------------
const n = (v: number) => String(Math.round(v * 100) / 100);

/** A closed circle as two half arcs. */
export const circlePath = (cx: number, cy: number, r: number): string =>
  `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 0 1 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 0 1 ${n(cx - r)} ${n(cy)}Z`;

/** An open arc of radius `r` from angle `a0` to `a1` (degrees, clockwise from +x, y down), at most a half circle. */
export const arcPath = (cx: number, cy: number, r: number, a0: number, a1: number): string => {
  const p = (a: number) => `${n(cx + r * Math.cos((a * Math.PI) / 180))} ${n(cy + r * Math.sin((a * Math.PI) / 180))}`;
  return `M${p(a0)}A${n(r)} ${n(r)} 0 0 ${a1 > a0 ? 1 : 0} ${p(a1)}`;
};

/** A closed polygon through `pts`. */
export const polyPath = (pts: readonly (readonly [number, number])[]): string =>
  `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;

/** Scales every coordinate pair of an absolute M/L/Q/C path by `k` about (`cx`, `cy`), then moves it by `dx`. */
const scalePath = (d: string, k: number, cx: number, cy: number, dx = 0): string => {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (m) => {
    const x = i++ % 2 === 0, c = x ? cx : cy;
    return n(c + (parseFloat(m) - c) * k + (x ? dx : 0));
  });
};

/** An open polyline through `pts` (for `line` shapes). */
export const linePath = (pts: readonly (readonly [number, number])[]): string =>
  `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;

// ---------------------------------------------------------------------------------------------------------------------
// Glyphs' own outlines, extracted from the Apache-2.0 Material Symbols Rounded subset font
// (`ui/public/fonts/material-symbols/MaterialSymbolsRounded-Subset.woff2`, v2.987, `opsz` 20, `GRAD` 0, `FILL` 0).
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Material Symbols Rounded `forum` (`uniE0BF`, Apache-2.0), opsz 20 / wght 352, optical scale 0.9:
 * the front (upper left) bubble's inner edge, its tail included, scaled about (50, 50) to match `<Icon>`.
 */
const FORUM_SCALE = 0.9;
const FORUM_FRONT_INNER_RAW =
  'M18.14 53.45L23.32 48.27L62.88 48.27Q63.33 48.27 63.62 47.98Q63.91 47.69 63.91 47.24L63.91 18.53Q63.91 18.08 63.62 17.79Q63.33 17.5 62.88 17.5L19.17 17.5Q18.72 17.5 18.43 17.79Q18.14 18.08 18.14 18.53Z';
export const FORUM_FRONT_INNER = scalePath(FORUM_FRONT_INNER_RAW, FORUM_SCALE, 50, 50);
/**
 * Material Symbols Rounded `chat_bubble` (`uniE0CA`, Apache-2.0), opsz 20 / wght 352, optical scale 0.9:
 * the bubble's inner edge, its tail included, scaled about (50, 50) to match `<Icon>`.
 */
const CHAT_BUBBLE_SCALE = 0.9;
const CHAT_BUBBLE_INNER_RAW =
  'M22.71 67.5L81.47 67.5Q81.86 67.5 82.18 67.18Q82.5 66.86 82.5 66.47L82.5 18.53Q82.5 18.14 82.18 17.82Q81.86 17.5 81.47 17.5L18.53 17.5Q18.14 17.5 17.82 17.82Q17.5 18.14 17.5 18.53L17.5 72.74Z';
export const CHAT_BUBBLE_INNER = scalePath(CHAT_BUBBLE_INNER_RAW, CHAT_BUBBLE_SCALE, 50, 50);
/**
 * Material Symbols Rounded `attach_money` (`uniE227`, Apache-2.0), opsz 20 / wght 320: the dollar sign whole
 * (one contour). Extracted directly from `MaterialSymbolsRounded-Subset.woff2` (v2.987). Stroke 5.83 units.
 */
export const ATTACH_MONEY_GLYPH =
  'M52.75 84.17Q51.54 84.17 50.63 83.26Q49.73 82.36 49.73 80.94L49.73 76.03Q45.26 75.04 41.8 72.47Q38.35 69.9 36.61 66.24Q36.04 65.07 36.54 63.81Q37.04 62.56 38.32 62.09Q39.59 61.7 40.87 62.02Q42.14 62.35 42.78 63.49Q44.58 66.66 47.25 68.43Q49.91 70.21 53.08 70.21Q57.23 70.21 60.32 67.84Q63.41 65.48 63.41 61.88Q63.41 58.43 60.93 56.23Q58.45 54.02 52.78 52Q44.28 48.97 40.75 45.78Q37.23 42.58 37.23 37.08Q37.23 32.36 40.75 28.57Q44.27 24.78 49.73 23.93L49.73 19.06Q49.73 17.64 50.58 16.74Q51.43 15.83 52.64 15.83Q53.85 15.83 54.71 16.74Q55.56 17.64 55.56 19.06L55.56 23.93Q58.9 24.36 61.7 25.92Q64.5 27.48 66.33 30.18Q67.08 31.39 66.75 32.6Q66.43 33.81 65.25 34.3Q64.08 34.73 62.77 34.35Q61.46 33.97 60.39 32.8Q59.15 31.26 57.24 30.42Q55.33 29.58 52.96 29.58Q49.21 29.58 46.45 31.67Q43.69 33.75 43.69 36.88Q43.69 39.74 46.39 41.99Q49.09 44.23 56.16 46.68Q63.51 49.21 66.69 52.65Q69.87 56.1 69.87 61.94Q69.87 67.12 65.79 71.27Q61.71 75.42 55.56 76.27L55.56 80.94Q55.56 82.36 54.71 83.26Q53.85 84.17 52.75 84.17Z';

/**
 * Clean-room SVG `search` (`src/styles/customIcons.tsx`) at scale 1, 20px stroke 6.4 units:
 * lens center (45, 45), inner edge r 21.8, outer 28.2, centre line r 25.
 */
export const SEARCH_LENS = {
  cx: SEARCH_ICON_GEOMETRY.cx,
  cy: SEARCH_ICON_GEOMETRY.cy,
  inner: Math.round((SEARCH_ICON_GEOMETRY.r - SEARCH_ICON_GEOMETRY.halfStroke20) * 100) / 100,
  outer: Math.round((SEARCH_ICON_GEOMETRY.r + SEARCH_ICON_GEOMETRY.halfStroke20) * 100) / 100,
} as const;
/**
 * The second, lighter shade of a two-tone selected form: the ink (`currentColor`) at this opacity. The design tokens
 * have no ink role at this strength (on-surface-variant is 55%, which reads nearly solid on the lens in light, while
 * 20% reads as not selected). `search` and `view_timeline` are the two-tone selected forms; every other entry is solid
 * ink. Lighter or darker is this one number.
 */
export const SELECTED_ART_TONE = 0.4;

/**
 * `search`'s window of glass (rejected, kept for the tune page): the circle cut out of the solid lens,
 * its centre `d` units from the lens centre toward `angle` (degrees clockwise from +x, y down: 225 is 10:30, 210 is
 * 10 o'clock), radius `r`. What stays is a crescent hugging the lower right, `inner - (r - d)` units thick there and
 * gone at the upper left, where the cut passes the ring.
 */
export const SEARCH_WINDOW = { r: 14.4, d: 10.2, angle: 225 } as const;
/** The cut circle of a lens window (`SEARCH_WINDOW`'s fields). */
export const searchWindowPath = ({ r, d, angle }: { r: number; d: number; angle: number }): string =>
  circlePath(SEARCH_LENS.cx + d * Math.cos((angle * Math.PI) / 180), SEARCH_LENS.cy + d * Math.sin((angle * Math.PI) / 180), r);
/** `chat_bubble`'s three lines of text, `[x0, x1, y]` of each centre line scaled by `CHAT_BUBBLE_SCALE` (0.9) about (50, 50). */
const scChat = (v: number) => Math.round((50 + (v - 50) * CHAT_BUBBLE_SCALE) * 100) / 100;
export const CHAT_BUBBLE_LINES: readonly (readonly [number, number, number])[] = [
  [scChat(32.5), scChat(67.5), scChat(32.5)],
  [scChat(32.5), scChat(67.5), scChat(42.5)],
  [scChat(32.5), scChat(55), scChat(52.5)],
];
/** Half the stroke of the 20px Material Symbols Rounded glyphs (5.83 units), and of clean-room `search` (6.4). */
export const HALF_STROKE = 2.92;
const SEARCH_HALF_STROKE = SEARCH_ICON_GEOMETRY.halfStroke20;
/** Half of `view_timeline`'s frame stroke (1.18px at 20px = 5.9 units): its tone's edge sits on the stroke's centre. */
const TRACES_HALF_STROKE = 2.95;

/** A rectangle with round corners of radius `r` (quarter arcs). */
export const roundRectPath = (x0: number, y0: number, x1: number, y1: number, r: number): string =>
  `M${n(x0 + r)} ${n(y0)}L${n(x1 - r)} ${n(y0)}A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(y0 + r)}L${n(x1)} ${n(y1 - r)}` +
  `A${n(r)} ${n(r)} 0 0 1 ${n(x1 - r)} ${n(y1)}L${n(x0 + r)} ${n(y1)}A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y1 - r)}` +
  `L${n(x0)} ${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}Z`;

/**
 * Material Symbols Rounded `monitoring` at scale 1.2, opsz 20: five round-capped bars on one baseline, 6.5 units wide
 * (cap radius 3.25), their tops at `MONITORING_BAR_TOPS`, under a round-jointed trend line whose lower edge is
 * `monitoringLineFoot` (three 45° runs; the joints round off 0.7 units at the peak, 3.3 at the valley).
 */
const MONITORING_BASE = 84.75;
export const MONITORING_BAR_TOPS = [72.78, 54.78, 66.78, 57.78, 45.78] as const;
export const monitoringLineFoot = (x: number): number => (x <= 38 ? 74.97 - x : x <= 56 ? x - 1.03 : 110.97 - x);
/**
 * The columns: each bar widened to 2px at 20px with 1px between (edges on the pixel grid), the outer edges on the
 * glyph's own; each holds its bar, so the bars' heights, caps and the gap under the line stay the font's.
 */
export const MONITORING_COLUMNS: readonly (readonly [number, number])[] = [[15.25, 25], [30, 40], [45, 55], [60, 70], [75, 84.75]];
/** A column `[x0, x1]` from `top` to the baseline, its corners the bars' cap radius. */
export const monitoringColumn = (x0: number, x1: number, top: number, r = 3.25): string => roundRectPath(x0, top, x1, MONITORING_BASE, r);
/**
 * A column `[x0, x1]` whose top follows the trend line `gap` units (vertical) under its lower edge, its corners rounded
 * by `r`: the shape is the column inset by `r` and grown back by `r` (`grow`), so the round joins make the corners.
 */
const monitoringSlopedColumn = (x0: number, x1: number, gap: number, r = 3.25): SelectedArtShape => {
  const a = x0 + r, b = x1 - r;
  const kinks = [38, 56].filter((k) => k > a && k < b);
  const top = [a, ...kinks, b].map((x) => [x, monitoringLineFoot(x) + gap + r] as const);
  return { d: polyPath([[a, MONITORING_BASE - r], ...top, [b, MONITORING_BASE - r]]), grow: r };
};
/** The area under the trend line, `gap` units (vertical) below its lower edge, from `x0` to `x1`, down to the baseline. */
export const monitoringArea = (x0: number, x1: number, gap: number): string => {
  const kinks = [38, 56].filter((k) => k > x0 && k < x1);
  const top = [x0, ...kinks, x1].map((x) => [x, monitoringLineFoot(x) + gap] as const);
  return polyPath([[x0, MONITORING_BASE], ...top, [x1, MONITORING_BASE]]);
};

/**
 * Material Symbols Rounded `trending_up` at scale 1, opsz 20: the line's lower edge, y at x (45° runs meeting at
 * x 39.07 and 54.9, the joints rounded), up to the arrow head, whose upright arm starts at x 82.5 and ends at y 56.
 */
const trendingLineFoot = (x: number): number => (x <= 39.07 ? 93.19 - x : x <= 54.9 ? x + 15 : 124.86 - x);
/** The area under the line: `gap` units (vertical) under its lower edge, from `x0` to `x1`, down to `base`. */
export const trendingArea = (x0: number, x1: number, gap: number, base: number): string => {
  const kinks = [39.07, 54.9].filter((k) => k > x0 && k < x1);
  const top = [x0, ...kinks, x1].map((x) => [x, Math.min(base, trendingLineFoot(x) + gap)] as const);
  return polyPath([[x0, base], ...top, [x1, base]]);
};
/** One pixel at 20px, at 45°: the vertical gap that leaves a 1px band between a 45° line and the area under it. */
export const DIAGONAL_PX_GAP = 5 * Math.SQRT2;

// ---------------------------------------------------------------------------------------------------------------------
// The designs.
// ---------------------------------------------------------------------------------------------------------------------

/** Every designed glyph's selected form. The tune page (`src/tune/IconSelectedPage.tsx`) shows the candidates beside. */
export const SELECTED_ART: Readonly<Record<string, SelectedIconArt>> = {
  // Playground: the front (upper left) bubble filled solid to join the back bubble; the gap between them stays.
  forum: {
    shapes: [{ d: FORUM_FRONT_INNER, grow: Math.round(HALF_STROKE * FORUM_SCALE * 100) / 100 }],
    outline: 'rest',
    drawnAs: { font: 'primary', scale: FORUM_SCALE },
    maxPx: 24,
    note: 'front bubble solid over the outlined glyph, keeping the gap to the back bubble',
  },
  // Traces: a solid bubble with three knocked-out lines of text, the last one shorter: lighter than the font's solid
  // bubble, in the language of `fact_check`'s own filled form. Lines ~0.9px, scaled with the balanced glyph.
  chat_bubble: {
    shapes: [{ d: CHAT_BUBBLE_INNER, grow: Math.round(HALF_STROKE * CHAT_BUBBLE_SCALE * 100) / 100 }],
    cuts: CHAT_BUBBLE_LINES.map(([x0, x1, y]) => ({ d: linePath([[x0, y], [x1, y]]), line: Math.round(5 * CHAT_BUBBLE_SCALE * 100) / 100 })),
    outline: 'rest',
    drawnAs: { font: 'primary', scale: CHAT_BUBBLE_SCALE },
    maxPx: 24,
    note: 'solid bubble, three lines of text knocked out',
  },
  // Search: two-tone. The ring and handle exactly as at rest, in full ink; the whole lens one plain disc in a second,
  // lighter shade of the same ink (`SELECTED_ART_TONE`), its edge on the ring's stroke centre, hidden under the ring.
  search: {
    shapes: [{ d: circlePath(SEARCH_LENS.cx, SEARCH_LENS.cy, SEARCH_LENS.inner), grow: SEARCH_HALF_STROKE, opacity: SELECTED_ART_TONE }],
    outline: 'rest',
    drawnAs: { font: 'primary', scale: 1 },
    maxPx: 24,
    note: 'the lens filled in a lighter shade of the ink, ring and handle at rest',
  },
  // Monitoring: the five bars widen into solid columns, 1px apart, their tops following the trend line 1px under it.
  monitoring: {
    shapes: MONITORING_COLUMNS.map(([x0, x1]) => monitoringSlopedColumn(x0, x1, DIAGONAL_PX_GAP)),
    outline: 'rest',
    drawnAs: { font: 'google', scale: 1.2 },
    note: 'bars widened into solid columns that follow the trend line',
  },
  // Improve: an area chart, the region under the line solid down to a flat baseline, a gap under the line.
  trending_up: {
    shapes: [{ d: trendingArea(25, 75, DIAGONAL_PX_GAP, 85) }],
    outline: 'rest',
    drawnAs: { font: 'google', scale: 1 },
    note: 'area under the line solid, the arrow head clear',
  },
  // Traces: two-tone, in the language of Search's lens (a second tone for the part one sees through). The frame and its
  // three span bars exactly as at rest, in full ink; the frame's inside one plain tile in the lighter shade of the ink
  // (`SELECTED_ART_TONE`), its edge on the frame's stroke centre (hidden under the frame), so the bars read on it. The
  // font's fill (a solid tile with the bars cut as 1px slits, 2.6x the rest ink) read as a card. Material Symbols Rounded
  // `view_timeline` at 20px: frame ink 16.7 to 83.3%, stroke ~1.18px, inner edge 22.5 to 77.5%, inner corners near square.
  view_timeline: {
    shapes: [{ d: polyPath([[22.5, 22.5], [77.5, 22.5], [77.5, 77.5], [22.5, 77.5]]), grow: TRACES_HALF_STROKE, opacity: SELECTED_ART_TONE }],
    outline: 'rest',
    drawnAs: { font: 'google', scale: 1 },
    note: 'the frame filled in a lighter shade of the ink, the span bars and frame at rest',
  },
  // Spend: a solid coin with the font's own dollar sign, scaled to 0.62 and centred, knocked out of it (its strokes grown
  // by 1 unit so the cut lines stay about 1px wide). The art draws the whole form, so the glyph only holds the box.
  attach_money: {
    shapes: [{ d: circlePath(50, 50, 35) }],
    cuts: [{ d: scalePath(ATTACH_MONEY_GLYPH, 0.62, 52.96, 50, -2.96), grow: 1 }],
    outline: 'none',
    drawnAs: { font: 'primary', scale: 1 },
    note: 'a solid coin with a smaller dollar sign knocked out',
  },
};

/** The size up to which an entry's art is drawn when it names no `maxPx`: the optical size its coordinates come from. */
export const SELECTED_ART_MAX_PX = 20;

/**
 * The designed selected form of `glyph` drawn at `px` (default 20), or `undefined` when the font's own form stays
 * (`<Icon filled>`): the glyph has no entry, or `px` is over the entry's `maxPx`.
 */
export const selectedArtFor = (glyph: string, px = 20): SelectedIconArt | undefined => {
  const art = Object.prototype.hasOwnProperty.call(SELECTED_ART, glyph) ? SELECTED_ART[glyph] : undefined;
  return art && px <= (art.maxPx ?? SELECTED_ART_MAX_PX) ? art : undefined;
};

/** The optical scale `<Icon>` gives `glyph` in `font` today (1 when none), for the `drawnAs` guard. */
export const iconOpticalScale = (glyph: string, font: 'primary' | 'google'): number =>
  (font === 'primary' ? UI_OPTICAL_BALANCE[glyph]?.scale : GOOGLE_OPTICAL_BALANCE[glyph]?.scale) ?? 1;
