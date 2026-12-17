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
 * Icon stories: the shared format and helpers. One file per glyph in `stories/` exports
 * that glyph's story; `stories/index.ts` maps every left-panel glyph (and the account mark) to its file.
 *
 * The SVG animation draws the icon on its own (the rocket has fire coming out of it), telling the story of what the
 * icon means. The icon never bounces or moves around.
 *
 * A STORY shows what the object DOES (`means`, written first, so the animation conveys the
 * icon's meaning intuitively). It animates the glyph's meaningful part, in place; the rest
 * of the glyph holds at full ink the whole time. No ghost, no dimming, no wipe; nothing travels, bounces or changes size.
 * The motions allowed are an object TURNING in place when
 * turning is what it does (`turn`: a gear runs round) and a glyph's pieces moving as physical objects (`parts`: a block
 * turns and knocks its neighbours, each shift under 1.5px, the whole icon's centre within 0.5px of rest). Nothing ever
 * changes size. Two kinds of ink take part:
 * - REDRAW: parts of the font glyph, erased at the first frame and drawn back along their strokes (`redraw`). The glyph
 *   layer is clipped to: the held ink (`hold` strokes and `holdAreas`, plus everything outside the `erase` areas when
 *   they are given) and the part of each redraw stroke drawn so far, widened into a band.
 * - EXTRAS: small strokes that are not in the glyph and exist only during the story (flame streaks, rays, typing dots),
 *   drawn as SVG paths over the glyph in its own ink (`currentColor`), pen width and round caps (`extras`).
 *
 * THE FORMAT (`IconStory`; every field optional except `says`):
 * - Coordinates are % of the glyph's 1em box (0–100, y down), measured on the glyph as `<Icon>` draws it at 20px
 *   (optical `scale` included). Times are milliseconds at pace 1 on the story's clock: 680ms (`ICON_FX_STORY_MS`), or
 *   its own `duration` up to 1500ms (`ICON_FX_MAX_MS`) when its beats need their own window. It lands at 90% of it.
 * - `redraw`: strokes, each a centre line (`line`, built with the helpers below) drawn first point to last and widened
 *   into a band `band` wide (`ICON_STROKE_BAND` when omitted; wider than the font's stroke, 12–17 at 20px). By default
 *   the redraw strokes draw one after another at one speed along their summed length, easing out over `drawWindow`
 *   (default `[25, 530]`); `start: 'with'` starts a stroke with the one before it, `lag` delays it by that much path.
 *   `keys` gives a stroke its own progress over time instead, `[[ms, 0..1], …]`, eased out between keys, ending at 1:
 *   a flame that grows, pulls back a little and grows again.
 * - Which ink holds: with no `erase`, the whole glyph is erased except `hold` (strokes always fully drawn) and
 *   `holdAreas` (polygons always shown). With `erase` (closed polygons that must not overlap one another, drawn through
 *   empty space round the redrawn part), only those areas are erased; everything outside holds. Held ink never changes
 *   by a pixel during the story.
 * - `extras`: `{ line, width?, fill?, draw: [ms, ms], leave: [ms, ms], how?: 'fade' | 'retract' }`. A stroke is drawn
 *   along its line in the `draw` window (`stroke-dashoffset` on a `pathLength="1"` path) and leaves in the `leave` window
 *   by fading, or by retracting along its path toward its end while it fades. `fill: true` makes a closed shape (a dot,
 *   `disc()`) that fades in over `draw` instead. `width` defaults to the story's `pen`: the glyph's measured stroke at
 *   20px. An extra may paint up to `ICON_FX_REACH` (15% of the box, 3px at 20px) past the 1em box, its round caps
 *   included, and no further; it must be gone before the landing. The panel's leading slot does not clip a live glyph,
 *   but the row's 32px pill does: past the box's corners it leaves about 2px (open panel) and 1.9px (collapsed rail),
 *   so an extra that leaves the box near a corner spreads along the box's sides, where the pill leaves more room.
 * - After the redraw is complete every band widens and a disc grows from the box centre until the whole box shows (the
 *   landing, 90% of the clock): from there to the end the icon is exactly its rest frame.
 * - `selected`: the telling on the selected form, which is drawn elsewhere (the font's `FILL 1` or heavier stroke, or
 *   the glyph at rest over its designed art, `iconSelectedArt.ts`: the glyph layer's clip clips both). `true` plays the
 *   same telling there, when its bands and erase areas also cover the solid form's ink; an object is the selected
 *   form's own telling (same fields), told so the same idea reads on a solid shape. Two parts exist for solid forms:
 *   COVERS (`how: 'cover'` extras: a knocked-out detail covered from the first frame, then un-drawn along its path) and
 *   PUNCHES (`punches`: an area knocked out of the clip for a while, where the solid form needs a mark it lacks).
 *   Without `selected` a selected icon holds still.
 * - A glyph with no story yet exports `null`: it holds still.
 *
 * HOW TO AUTHOR A GLYPH (the specimen page `#/tune/icon-effects?paths=1` overlays the story parts on each glyph):
 * 1. Measure the glyph's ink at 20px (`opsz` 20) from the Material Symbols Rounded subset font, in % of the 1em box.
 *    Decide what the icon means, which part tells it, what holds and what extras it needs.
 * 2. Write `stories/<glyph>.ts` with the helpers (round to 0.5); register it in `stories/index.ts`.
 * 3. Inspect redraw bands, held parts, erase areas and extras over the glyph on `#/tune/icon-effects?paths=1`.
 * 4. Verify with `iconEffects.test.ts` (held ink against rest, redraw completion, extras inside reach, and clock band).
 */

/** A point in % of the glyph's 1em box: [x, y], y down. */
export type IconPt = readonly [x: number, y: number];

/** One stroke of a glyph: a centre line drawn from its first point to its last, widened into a band. */
export interface IconStroke {
  /** The centre line, in % of the 1em box, in drawing order: two points or more (`line`, `arc`, `path`, ...). */
  readonly line: readonly IconPt[];
  /** The band's width in % of the box; `ICON_STROKE_BAND` when omitted. */
  readonly band?: number;
  /** `'after'` (default): starts when every stroke before it has ended. `'with'`: starts with the stroke before it. */
  readonly start?: 'after' | 'with';
  /** Delays the start by this much path, in % of the box (the sequenced strokes draw at one speed). */
  readonly lag?: number;
  /** Its own progress over time instead of the sequence: `[ms, 0..1]` pairs, eased out between them, ending at 1. */
  readonly keys?: readonly (readonly [ms: number, progress: number])[];
}

/** What every extra has: its path, its pen and its caps. */
interface IconExtraBase {
  /** The path, in % of the box, drawn from its first point to its last. */
  readonly line: readonly IconPt[];
  /** Stroke width in % of the box; the story's `pen` when omitted. */
  readonly width?: number;
  /** A closed, filled shape (a dot) instead of a stroke. */
  readonly fill?: boolean;
  /** The stroke's caps (default `'round'`). `'butt'` ends a stroke flat on its end point: a cover that must stop on an edge. */
  readonly cap?: 'round' | 'butt';
}

/** A stroke that is not in the glyph and exists only during the story, drawn over it in the glyph's ink. */
export interface IconDrawnExtra extends IconExtraBase {
  /** When it is drawn (ms at pace 1); a filled one fades in over it instead. */
  readonly draw: readonly [number, number];
  /** When it leaves (ms at pace 1), before the landing. Required, but in a telling that holds (`holds`): there it has none. */
  readonly leave?: readonly [number, number];
  /**
   * How it leaves: fades (default); retracts along its path toward its end while fading; or un-draws from its first point
   * toward its last without fading (`'undraw'`: a door leaf narrowing toward its hinge).
   */
  readonly how?: 'fade' | 'retract' | 'undraw';
  /** How it comes in: drawn along its path (default), or whole, fading in over `draw` (`'fade'`). */
  readonly enter?: 'draw' | 'fade';
}

/**
 * A COVER: ink laid over a detail the glyph knocks out of a solid shape (a door, a line of text, a dot), so the shape
 * reads solid from the first frame; then it un-draws from its first point toward its last over `leave`, never fading, so
 * the detail appears along its own path as if written. A filled cover (`fill`) simply goes at `leave[0]`. It must hide
 * its detail whole (wider than the hole by about 1.5% of the box on each side, its caps inside the solid shape) and be
 * gone by the time the telling's drawing completes.
 */
export interface IconCover extends IconExtraBase {
  readonly how: 'cover';
  /** When it un-draws (ms at pace 1): fully there before, gone after. */
  readonly leave: readonly [number, number];
}

/** An extra: drawn and then gone, or a cover that is there and then un-draws. */
export type IconExtra = IconDrawnExtra | IconCover;

/** Whether an extra is a cover. */
export const isCover = (x: IconExtra): x is IconCover => x.how === 'cover';

/**
 * A PUNCH: an area knocked out of the glyph layer's clip, for a mark the story needs where a solid form has nothing
 * knocked out (typing dots in a solid bubble). It opens from its own centre (the area scaled up from its centroid, eased
 * out) over `open` and closes back into its centre over `close`; closed it has zero area. It cuts glyph and selected art
 * together (the art sits in the glyph layer). It only cuts where nothing else of the telling shows (no held part or band
 * over it while it is open), and the telling's bloom waits until every punch has closed.
 */
export interface IconPunch {
  /** The area at its full size: a closed polygon in % of the box (`disc()`, `roundRect()`, ...). */
  readonly area: readonly IconPt[];
  readonly open: readonly [number, number];
  /** When it closes; required, but in a telling that holds (`holds`), where it stays open while the pointer stays. */
  readonly close?: readonly [number, number];
}

/**
 * A TURN, for an object whose own action is turning (a gear): the glyph layer (its selected art included) turns about a
 * fixed point, clockwise, by an amount that lands on its own picture (whole turns, or a multiple of its symmetry), from
 * `-by` turns to 0, so its last frames are the rest raster. Only `rotate()`: never a translation, a scale, a skew or a matrix. It starts at speed (nothing eases in), runs
 * at one speed for the `cruise` share of its window, then slows smoothly to a stop. A telling that turns redraws
 * nothing and punches nothing (its glyph layer has one owner).
 */
export interface IconTurn {
  /**
   * Turns, clockwise, by an amount that lands on the glyph's own picture: whole turns, or a multiple of its symmetry (a
   * gear of eight teeth: any multiple of 1/8; `settings` turns 0.5).
   */
  readonly by: number;
  /** The point it turns about, % of the box: the glyph's measured ink centre (default the box centre). */
  readonly about?: IconPt;
  /** When it turns (ms at pace 1; default the whole clock up to the landing). */
  readonly window?: readonly [number, number];
  /** The share of the window at one speed before it slows (default 0.6). */
  readonly cruise?: number;
}

/**
 * A PART, for a glyph whose pieces move as physical objects (on Extensions, the top right square
 * rotates and bounces a little, and the other squares answer it as a physics interaction): one copy of
 * the glyph, clipped to the piece's `region` (through the empty gaps, so at rest the copies compose to the plain glyph),
 * that turns about `origin` and shifts a little, by `keyframes` sampled from a physical model (`iconPhysics.ts`). Only
 * `translate(x%, y%) rotate(deg)`: never a scale, a skew or a matrix; its first keyframe unshifted, on 0° or a quarter
 * turn (which rasters the same square), and its last the identity (the last 20ms held), so it ends on the rest raster. A telling with parts redraws, erases and punches nothing.
 */
interface IconPart {
  /** The piece's name (probes, the specimen). */
  readonly id: string;
  /** The copy's clip-path (CSS, % of the 1em box); it moves with its piece. */
  readonly region: string;
  /** Its `transform-origin` (CSS, % of the box): the piece's ink centre. */
  readonly origin: string;
  /** Its transform over the telling's clock, evenly or freely spaced. */
  readonly keyframes: readonly Keyframe[];
}

/** One telling of a story: what animates, and when. A story's own fields are its telling on the outlined form. */
export interface IconTelling {
  readonly redraw?: readonly IconStroke[];
  /** Erased areas (closed polygons, not overlapping); without them the whole glyph is erased but its held parts. */
  readonly erase?: readonly (readonly IconPt[])[];
  /** Glyph strokes that stay fully drawn the whole time. */
  readonly hold?: readonly IconStroke[];
  /** Glyph areas (closed polygons) that stay shown the whole time: the avatar's face. */
  readonly holdAreas?: readonly (readonly IconPt[])[];
  readonly extras?: readonly IconExtra[];
  /** Areas knocked out of the clip for a while (`IconPunch`); with punches, everything outside them holds. */
  readonly punches?: readonly IconPunch[];
  /** The glyph layer turns in place (`IconTurn`): only for an object whose action is turning (one rigid piece). */
  readonly turn?: IconTurn;
  /** The glyph's pieces move as physical objects (`IconPart`): one clipped copy each, all on the telling's clock. */
  readonly parts?: readonly IconPart[];
  /**
   * HOLD: hover is a state, not a one-shot: marks that arrive stay while the
   * pointer stays. For a telling that ADDS marks
   * (extras drawn in, punches opened): it has an arrival only (no `leave` windows, no `close`), whose end is its held
   * state, kept while the pointer stays on the hover host; when the pointer leaves, the arrival runs backward from where
   * it is (`ICON_FX_LEAVE_RATE` times as fast) back to rest. Its clock is its arrival (the last draw or open window's
   * end). A holding telling redraws nothing, erases nothing and holds no parts (only extras and punches), so its held
   * state shows every glyph pixel as at rest.
   */
  readonly holds?: boolean;
  /** The extras' default stroke width: the glyph's stroke at 20px, % of the box. */
  readonly pen?: number;
  /** The window the sequenced redraw strokes draw in, ms at pace 1 (default `[0, 330]`). */
  readonly drawWindow?: readonly [number, number];
  /**
   * How much wider (% of the box) the redraw bands grow over the bloom (default `DRAW_BLOOM_WIDEN`, 24). 0 for a telling
   * whose bands already reveal all its ink when the redraw completes and would fold over themselves if widened (a band
   * swept round a centre, its inner edge on the centre: the selected `search`'s lens).
   */
  readonly bloomWiden?: number;
  /**
   * The telling's bands reveal all of its ink when its redraw completes: from then on its glyph layer carries no clip
   * (no bloom). For a telling over a solid area (the selected art), where the clip polygon's internal seams shade the
   * solid ink by a few levels while it lasts.
   */
  readonly landAtComplete?: boolean;
  /**
   * The erase-in window (ms at pace 1; default `ICON_FX_ERASE_IN_MS`, 75): the redrawn part is taken away along its
   * strokes over it, just ahead of its redraw, so the icon never blinks blank in one frame. 0: cut at once.
   */
  readonly eraseIn?: number;
  /**
   * The telling's clock in ms at pace 1: the default (`ICON_FX_STORY_MS`, 450) unless its beats need more time to be
   * read, up to the ceiling (`ICON_FX_MAX_MS`, 1500). A selected telling of its own sets its own clock.
   */
  readonly duration?: number;
}

/** What a glyph's animation says, and how: its telling on the outlined form, and on the selected form. */
export interface IconStory extends IconTelling {
  /**
   * The object and what it DOES, in a few words, written before the animation is designed ("a gear: it turns", "a
   * rocket: fire leaves its engine", "a bell: it rings"), so the animation conveys the
   * icon's meaning intuitively. Required; shown on the specimen page.
   */
  readonly means: string;
  /** In a few words, how the animation shows it ("fire comes out"). Shown on the specimen page. */
  readonly says: string;
  /**
   * The telling on the SELECTED form (the font's fill or heavier stroke, or the glyph at rest over its art). `true`: the
   * same telling reads there too. A telling: the selected form's own (its `pen` defaults to the story's), the outlined
   * telling untouched. Absent: a selected icon holds still.
   */
  readonly selected?: true | IconTelling;
}

/** A glyph's entry in `stories/index.ts`: its story, or `null` (no story yet: it holds still). */
export type IconStoryEntry = IconStory | null;

/** The default band: 16% of the box, 3.2px at 20px, about twice the font's stroke there. */
export const ICON_STROKE_BAND = 16;

/**
 * The reach: how far (% of the box) a story's extras may paint past the glyph's 1em box, round caps included. 15% is
 * 3px at 20px: room for fire out of a rocket, rays round a bulb, sound round a bell. Guarded by `iconEffects.test.ts`.
 */
export const ICON_FX_REACH = 15;

// ---------------------------------------------------------------------------------------------------------------------
// Helpers. Angles are degrees, 0 at 3 o'clock, growing clockwise (the screen's y points down): -90 is 12 o'clock.
// ---------------------------------------------------------------------------------------------------------------------

const r2 = (v: number) => Math.round(v * 100) / 100;
const pt = (x: number, y: number): IconPt => [r2(x), r2(y)];

/** A polyline through the given points. */
export const line = (...pts: IconPt[]): IconPt[] => pts.map(([x, y]) => pt(x, y));

/** A circular arc about [cx, cy] of radius r, from angle `from` to `to` (clockwise when `to` > `from`). */
export const arc = (cx: number, cy: number, r: number, from: number, to: number): IconPt[] => {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / 6));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return pt(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
};

/** Parts joined end to end into one line (a point shared by two parts is kept once). */
export const path = (...parts: IconPt[][]): IconPt[] => {
  const out: IconPt[] = [];
  for (const part of parts) {
    for (const p of part) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 0.05) out.push(p);
    }
  }
  return out;
};

/**
 * A closed rounded rectangle from (x0, y0) to (x1, y1) with corner radius r, drawn clockwise from the middle of the side
 * `from` (default the top) back to that point.
 */
export const roundRect = (x0: number, y0: number, x1: number, y1: number, r: number, from: 'top' | 'right' | 'bottom' | 'left' = 'top'): IconPt[] => {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  // Clockwise from the top middle: top-right corner, right side, bottom-right, bottom, bottom-left, left, top-left.
  const loop = path(
    line([mx, y0], [x1 - r, y0]), arc(x1 - r, y0 + r, r, -90, 0),
    line([x1, y0 + r], [x1, my], [x1, y1 - r]), arc(x1 - r, y1 - r, r, 0, 90),
    line([x1 - r, y1], [mx, y1], [x0 + r, y1]), arc(x0 + r, y1 - r, r, 90, 180),
    line([x0, y1 - r], [x0, my], [x0, y0 + r]), arc(x0 + r, y0 + r, r, 180, 270),
    line([x0 + r, y0], [mx, y0]),
  );
  const startAt: IconPt = from === 'top' ? [mx, y0] : from === 'right' ? [x1, my] : from === 'bottom' ? [mx, y1] : [x0, my];
  const i = loop.findIndex((p) => Math.abs(p[0] - startAt[0]) < 0.05 && Math.abs(p[1] - startAt[1]) < 0.05);
  const open = loop.slice(0, -1);
  return [...open.slice(i), ...open.slice(0, i), open[i]];
};

/** A disc (for `holdAreas`, or a filled extra): a polygon of 48 sides about [cx, cy] of radius r. */
export const disc = (cx: number, cy: number, r: number): IconPt[] => arc(cx, cy, r, -90, 270).slice(0, -1);

/** A polyline mirrored about the box's vertical centre line (x = 50). */
export const mirror = (pts: readonly IconPt[]): IconPt[] => pts.map(([x, y]) => pt(100 - x, y));
