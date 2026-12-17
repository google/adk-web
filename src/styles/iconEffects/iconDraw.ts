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
 * The geometry of a story's glyph layer: pure functions, no DOM. The glyph layer carries one
 * animated `clip-path: polygon(nonzero, …)`: the held ink, plus the part of each redraw stroke drawn so far (the format
 * is `iconStrokes.ts`). The extras' paths are `extraPath`.
 *
 * One polygon per instant, with the SAME vertex count at every instant so the browser interpolates between keyframes:
 * - A redraw stroke's drawn part keeps every vertex of its line: a vertex the tip has not reached sits on the tip.
 *   Corners stay sharp, and a stroke not started yet is a zero-area segment across its start.
 * - Each drawn part is widened into a band (mitred at every vertex), outlined as: the start centre point, out along one
 *   side, back along the other, the start centre point.
 * - The shapes join through one anchor with zero-area bridges (anchor → a shape's first point → round it → that first
 *   point → anchor), so no bridge ever reveals a sliver of ink.
 * - Bands, held strokes, held areas, the box and the bloom disc wind one way (negative signed area); erase areas and
 *   punches wind the other way. Under the nonzero rule the box plus an erase area (or an open punch) is 0 (erased), and
 *   any band or held part over it brings it back. Overlapping same-way shapes add up and never cancel. Erase areas must
 *   not overlap one another, nor punches.
 * - A punch is its area scaled about its centroid: open, its full area; closed, every vertex on the centroid (zero area).
 */
import { ICON_STROKE_BAND, type IconExtra, type IconPt, type IconStory, type IconStroke, type IconTelling } from './iconStrokes.ts';

type P = [number, number];

/**
 * The sequenced redraw strokes' default window, ms at pace 1: starts at 25ms behind the
 * 75ms erase-in (creating a clean travelling gap without blanking frameless glyphs, while clearing early beats so the
 * full drawing reads) and finishes at 530ms on the 680ms default clock, leaving room for the bloom to 612ms.
 */
export const STORY_DRAW_WINDOW: readonly [number, number] = [25, 530];
/** How much wider (% of the box) every redraw band grows over the bloom. */
export const DRAW_BLOOM_WIDEN = 24;
/**
 * The ERASE-IN (ms at pace 1): the redrawn part is not cut away in one frame (a blink: the icon dropped to 70–79% of its
 * ink in the first frame). Each redraw stroke's own ink is taken away along its path, from its start toward its end,
 * accelerating (ease-in) over this window, just ahead of its redraw, which follows from the same start: in the first
 * frame (33ms) about 80% of it still shows; the drawing tip then chases the removal round, a short travelling gap. A
 * telling sets its own (`IconTelling.eraseIn`), 0 to cut at once (the rocket's flame, gone from its first frame).
 */
export const ICON_FX_ERASE_IN_MS = 75;
/** The bloom disc's radius at the landing (% of the box): past the box's corners (70.7) at 24 sides. */
export const DRAW_BLOOM_DISC = 78;
/** The bloom disc starts growing at this share of the bloom, after the bands have begun to widen. */
const DISC_DELAY = 0.35;
const DISC_SIDES = 24;
/** The anchor every shape is bridged from: the box centre (where the bloom disc sits, collapsed, until it grows). */
const ANCHOR: P = [50, 50];
/** Mitre joins never reach further than this many half-widths from the line. */
const MITRE_LIMIT = 2;
/** The box an erase area is cut from: past the 1em box, so glyph ink that overflows it a hair still holds. */
const BOX: P[] = [[-10, 110], [110, 110], [110, -10], [-10, -10]];

/** Ease-out (quadratic): fast at first, landing softly; nothing eases in. */
export const drawEase = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 2);

const dist = (a: IconPt, b: IconPt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

interface PreparedStroke {
  pts: readonly IconPt[];
  /** Arc length at each vertex. */
  cum: number[];
  len: number;
  band: number;
  /** Where on the sequenced path (in % of the box) this stroke starts. */
  start: number;
  closed: boolean;
  keys?: readonly (readonly [number, number])[];
  /** The same line from its end to its start: its band over [r, 1] is the stroke's ink not yet taken away (erase-in). */
  rev?: PreparedStroke;
}

interface PreparedPunch {
  /** The area at full size, wound against the bands. */
  pts: P[];
  /** Its centroid (the mean of its vertices): where it opens from and closes into. */
  c: P;
  open: readonly [number, number];
  close?: readonly [number, number];
}

export interface PreparedStory {
  strokes: PreparedStroke[];
  /** The summed sequenced path: when the last sequenced stroke ends. */
  total: number;
  /** The held parts as closed outlines: held strokes' full bands and held areas. Constant. */
  held: P[][];
  /** Erase areas, wound against the bands; with them, the box is drawn too. */
  erase: P[][];
  /** Punches (`IconPunch`); with them, the box is drawn too. */
  punches: PreparedPunch[];
  window: readonly [number, number];
  /** When the redraw is complete (ms at pace 1): the bloom starts. */
  complete: number;
  /** How much wider the bands grow over the bloom (`IconTelling.bloomWiden`). */
  widen: number;
  /** The erase-in window (ms at pace 1; 0: cut at once). */
  eraseIn: number;
}

/** Signed area (shoelace, y down). Bands as built here are negative. */
export const signedArea = (poly: readonly IconPt[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
};
/** A polygon wound like the bands (negative), or against them (`against`). */
const wound = (poly: readonly IconPt[], against = false): P[] => {
  const pts = poly.map(([x, y]) => [x, y] as P);
  return signedArea(pts) > 0 !== against ? pts.reverse() : pts;
};
const closedOf = (poly: P[]): P[] => [...poly, poly[0]];

const prepareStroke = (s: IconStroke, start: number): PreparedStroke => {
  const cum = [0];
  for (let j = 1; j < s.line.length; j++) cum.push(cum[j - 1] + dist(s.line[j - 1], s.line[j]));
  return { pts: s.line, cum, len: cum[cum.length - 1], band: s.band ?? ICON_STROKE_BAND, start, closed: s.line.length > 2 && dist(s.line[0], s.line[s.line.length - 1]) < 0.05, keys: s.keys };
};

/** Lengths, starts, windings and held outlines, once per telling. */
export const prepareStory = (story: IconTelling | IconStory): PreparedStory => {
  let lastStart = 0, ended = 0;
  const strokes = (story.redraw ?? []).map((s, i) => {
    if (s.keys) return prepareStroke(s, 0);
    const len = s.line.slice(1).reduce((a, p, j) => a + dist(s.line[j], p), 0);
    const start = (i > 0 && s.start === 'with' ? lastStart : ended) + (s.lag ?? 0);
    lastStart = start;
    ended = Math.max(ended, start + len);
    return prepareStroke(s, start);
  });
  const eraseIn = strokes.length ? story.eraseIn ?? ICON_FX_ERASE_IN_MS : 0;
  if (eraseIn > 0) for (const s of strokes) s.rev = prepareStroke({ line: [...s.pts].reverse(), band: s.band }, 0);
  const window = story.drawWindow ?? STORY_DRAW_WINDOW;
  const sequenced = strokes.some((s) => !s.keys);
  const lastKey = Math.max(0, ...strokes.flatMap((s) => (s.keys ? [s.keys[s.keys.length - 1][0]] : [])));
  const held = [
    ...(story.hold ?? []).map((h) => bandOutline(prepareStroke(h, 0), 1, h.band ?? ICON_STROKE_BAND)),
    ...(story.holdAreas ?? []).map((a) => closedOf(wound(a))),
  ];
  const punches = (story.punches ?? []).map((u): PreparedPunch => {
    const pts = wound(u.area, true);
    const c: P = [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
    return { pts, c, open: u.open, close: u.close };
  });
  // The bloom waits for every punch to close.
  const lastClose = Math.max(0, ...punches.map((u) => (u.close ?? u.open)[1]));
  return {
    strokes, total: ended, held,
    erase: (story.erase ?? []).map((a) => closedOf(wound(a, true))),
    punches,
    window, complete: Math.max(sequenced ? window[1] : 0, lastKey, lastClose),
    widen: story.bloomWiden ?? DRAW_BLOOM_WIDEN,
    eraseIn,
  };
};

/** How much of each redraw stroke's own ink is taken away at `ms` (0 none, 1 all): ease-in over the erase-in window. */
export const erasedAt = (story: Pick<PreparedStory, 'eraseIn'>, ms: number): number => {
  if (story.eraseIn <= 0 || ms === Infinity) return 1;
  const u = Math.min(1, Math.max(0, ms / story.eraseIn));
  return u * u;
};

/** The stroke's drawn part at progress q (0–1): every vertex kept, those past the tip moved onto it. */
export const drawnLine = (s: PreparedStroke, q: number): P[] => {
  const d = Math.min(1, Math.max(0, q)) * s.len;
  let tip: P | null = null;
  return s.pts.map((p, j) => {
    if (s.cum[j] <= d) return [p[0], p[1]];
    if (!tip) {
      const a = s.pts[j - 1], seg = s.cum[j] - s.cum[j - 1], f = seg ? (d - s.cum[j - 1]) / seg : 0;
      tip = [a[0] + (p[0] - a[0]) * f, a[1] + (p[1] - a[1]) * f];
    }
    return [tip[0], tip[1]];
  });
};

/** Unit direction of every segment; a zero-length one takes its neighbour's. */
const directions = (pts: P[], full: readonly IconPt[]): P[] => {
  const dirs: (P | null)[] = [];
  for (let j = 0; j < pts.length - 1; j++) {
    const dx = pts[j + 1][0] - pts[j][0], dy = pts[j + 1][1] - pts[j][1], m = Math.hypot(dx, dy);
    dirs.push(m > 1e-6 ? [dx / m, dy / m] : null);
  }
  // A stroke not started yet takes the authored line's own first direction.
  const first = dirs.find(Boolean) ?? (() => {
    const dx = full[1][0] - full[0][0], dy = full[1][1] - full[0][1], m = Math.hypot(dx, dy) || 1;
    return [dx / m, dy / m] as P;
  })();
  let prev: P = first;
  return dirs.map((d) => (prev = d ?? prev));
};

/** The band around a drawn line, as its outline: start centre, one side out, the other side back, start centre. */
export const bandOutline = (s: PreparedStroke, q: number, width: number): P[] => {
  const pts = drawnLine(s, q), dirs = directions(pts, s.pts), n = pts.length, h = width / 2;
  const complete = q >= 1;
  // A closed line, once complete, mitres its start and its end with the segment across the seam (the authored line's
  // last segment), so the loop has no notch. Until then its start is square, the same at every progress.
  const seam: P | null = s.closed && complete ? (() => {
    const a = s.pts[n - 2], b = s.pts[n - 1], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / m, (b[1] - a[1]) / m] as P;
  })() : null;
  const left: P[] = [], right: P[] = [];
  for (let j = 0; j < n; j++) {
    const dIn = j > 0 ? dirs[j - 1] : seam;
    const dOut = j < n - 1 ? dirs[j] : seam ? dirs[0] : null;
    const a = dIn ?? dOut!, b = dOut ?? dIn!;
    // Normals (-dy, dx); the mitre is their mean, lengthened by 1 / cos(half the turn), capped.
    let mx = -a[1] - b[1], my = a[0] + b[0];
    const m = Math.hypot(mx, my);
    if (m < 1e-6) { mx = -a[1]; my = a[0]; } else { mx /= m; my /= m; }
    const cos = mx * -a[1] + my * a[0];
    const k = h / Math.max(cos, 1 / MITRE_LIMIT);
    left.push([pts[j][0] + mx * k, pts[j][1] + my * k]);
    right.push([pts[j][0] - mx * k, pts[j][1] - my * k]);
  }
  const c0: P = [pts[0][0], pts[0][1]];
  return [c0, ...left, ...right.reverse(), c0];
};

/** The bloom disc at radius r about the anchor, wound like the bands. */
const bloomDisc = (r: number): P[] => wound(Array.from({ length: DISC_SIDES }, (_, i) => {
  const a = (2 * Math.PI * i) / DISC_SIDES;
  return [ANCHOR[0] + r * Math.cos(a), ANCHOR[1] + r * Math.sin(a)] as P;
}));

/** One state of a story's glyph layer: the time on the story clock (ms at pace 1) and how far into the bloom (0–1). */
export interface DrawState { ms: number; bloom: number }
/** The rest pose: every stroke drawn, fully bloomed (the whole box shows). */
export const REST_STATE: DrawState = { ms: Infinity, bloom: 1 };

/** A stroke's progress at `ms`: from its keys, or from the sequence eased out over the draw window. */
const strokeProgress = (story: PreparedStory, s: PreparedStroke, ms: number): number => {
  if (ms === Infinity) return 1;
  if (s.keys) {
    const k = s.keys;
    if (ms <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) {
      if (ms <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * drawEase((ms - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
    }
    return k[k.length - 1][1];
  }
  const [w0, w1] = story.window;
  const d = drawEase((ms - w0) / (w1 - w0)) * story.total;
  return s.len ? (d - s.start) / s.len : 1;
};

/** How open a punch is at `ms` (0 closed, 1 open): eased out over its open window, held, eased back over its close. */
export const punchOpenAt = (u: Pick<PreparedPunch, 'open' | 'close'>, ms: number): number => {
  if (ms === Infinity) return 0;
  const [o0, o1] = u.open;
  if (ms <= o0) return 0;
  if (ms < o1) return drawEase((ms - o0) / (o1 - o0));
  // A punch with no close (a telling that holds) stays open.
  if (!u.close) return 1;
  const [c0, c1] = u.close;
  if (ms <= c0) return 1;
  if (ms < c1) return 1 - drawEase((ms - c0) / (c1 - c0));
  return 0;
};

/** A punch at `ms`: its area scaled about its centroid by how open it is (every vertex kept). */
const punchAt = (u: PreparedPunch, ms: number): P[] => {
  const k = punchOpenAt(u, ms);
  return closedOf(u.pts.map(([x, y]) => [u.c[0] + (x - u.c[0]) * k, u.c[1] + (y - u.c[1]) * k] as P));
};

/** The shapes of one state: box, erase areas and punches (when it has any), held parts, redraw bands, the bloom disc. */
export const drawShapes = (story: PreparedStory, { ms, bloom }: DrawState): P[][] => {
  const cut = story.erase.length || story.punches.length ? [closedOf(wound(BOX)), ...story.erase, ...story.punches.map((u) => punchAt(u, ms))] : [];
  const bands = story.strokes.map((s) => bandOutline(s, strokeProgress(story, s, ms), s.band + (story.widen ?? DRAW_BLOOM_WIDEN) * bloom));
  // The erase-in: each stroke's ink not yet taken away, its band over [r, 1] (drawn on the reversed line to 1 - r).
  const r = erasedAt(story, ms);
  const tails = story.strokes.flatMap((s) => (s.rev ? [bandOutline(s.rev, 1 - r, s.band)] : []));
  const disc = bloomDisc(DRAW_BLOOM_DISC * Math.max(0, (bloom - DISC_DELAY) / (1 - DISC_DELAY)));
  return [...cut, ...story.held, ...bands, ...tails, closedOf(disc)];
};

/** The shapes joined through the anchor into one vertex list: anchor, shape, anchor, shape, …, anchor. */
export const drawVertices = (story: PreparedStory, state: DrawState): P[] => {
  const out: P[] = [ANCHOR];
  for (const shape of drawShapes(story, state)) out.push(...shape, ANCHOR);
  return out;
};

const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return `${Object.is(r, -0) ? 0 : r}%`;
};

/** The CSS clip-path of one state. */
export const drawClipPath = (story: PreparedStory, state: DrawState): string =>
  `polygon(nonzero, ${drawVertices(story, state).map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(', ')})`;

/** Winding number of a point about a closed vertex list (for tests and the probes: nonzero = revealed). */
export const windingAt = (poly: readonly IconPt[], [px, py]: IconPt): number => {
  let w = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
    if (y0 <= py) { if (y1 > py && side > 0) w++; } else if (y1 <= py && side < 0) w--;
  }
  return w;
};

/** The state at `ms` on the story clock: the bloom eases out from the redraw's end to the landing (`landMs`). */
export const drawStateAt = (story: PreparedStory, ms: number, landMs: number): DrawState => ({
  ms,
  bloom: ms <= story.complete ? 0 : drawEase((ms - story.complete) / (landMs - story.complete)),
});

/** An extra's SVG path data (`M x y L …`, closed with `Z` when filled). */
export const extraPath = (extra: IconExtra): string =>
  `M${extra.line.map(([x, y]) => `${x} ${y}`).join('L')}${extra.fill ? 'Z' : ''}`;
