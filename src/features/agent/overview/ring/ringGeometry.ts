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
 * The lifecycle ring's geometry (with a segment count): pure functions, no React, so every number the figure draws is tested
 * (`__tests__/ringGeometry.test.ts`). Spotlight alone remains: segments, hollow outline, stage glyphs, and lift.
 *
 * `ringGeomOf(size, tune)` turns the tuned parameters (`ringTune.ts`) into one `RingGeom` (memoized: the same object for
 * the same numbers). With `RING_TUNE_BASELINE` it returns the baseline table (`RING_BASELINE`) field for field.
 *
 * Angles are degrees clockwise from 12 o'clock; a point is `polar(g, radius, angle)` in the ring's box (y down). Stage
 * `i` owns the sweep from `seg·i` to `seg·(i + 1)` ("nominal" angles), `seg = 360 / count`: a quarter for four
 * stages (the default), a fifth for ACC's five ADLC stages (`ringGeomOf(size, tune, 5)`). Each segment's ends follow `depth`: above 0 an arrow
 * (its tail a V notch and its head a V point `depth` px deep at the band's mid radius), at 0 a straight radial cut whose
 * head and tail are each one edge. The gap between neighbours is `gap` px along the arc at every radius. The whole ring
 * turns back by half the chevron depth (`shift`), so each joint is centred on its axis. Corners are exact fillets in the
 * path itself (a circle tangent to both edges: arc–line or line–line), never a stroke; one radius per shape, shrunk until
 * every fillet fits its edges, so a corner gives way before the shape distorts.
 */
import { RING_TUNE_DEFAULTS, RING_TUNE_SPECS, type RingTune } from '../../../../platform/shared/ringTune.ts';

export type RingGeomSize = 'full' | 'medium';

export interface RingGeom {
  size: RingGeomSize;
  /** The square box, px. */
  box: number;
  cx: number;
  cy: number;
  /** Outer and inner radius of the band, and its mid radius (where the chevron's tip and notch sit). */
  R: number;
  r: number;
  rm: number;
  band: number;
  /** The gap between two segments, px along the arc. */
  gap: number;
  /** The chevron's depth at the mid radius, px (0: straight ends), and in degrees there. */
  depth: number;
  depthDeg: number;
  /** The turn that centres the joints on the axes: minus half the depth, degrees. */
  shift: number;
  /** The corner rounding, px. */
  corner: number;
  /** Spotlight's hollow outline, px (drawn inside the shape). */
  hollowStroke: number;
  /** A stage glyph's box and `<Icon size>`, px (0: no glyph fits the band), and how close a segment's ends may come to it. */
  glyph: number;
  glyphClear: number;
  /** Where along its quarter a glyph sits at rest (0–1). */
  glyphAt: number;
  /** The selected segment moves this far out along its mid-angle, px. */
  selectOffset: number;
  /** How many segments the ring has (four by default; ACC's Overview draws its five ADLC stages), and each one's sweep, degrees. */
  count: number;
  seg: number;
}

const DEG = Math.PI / 180;
const toDeg = (rad: number) => rad / DEG;

function geom(size: RingGeomSize, box: number, band: number, gap: number, depth: number, corner: number, more: Partial<RingGeom>): RingGeom {
  const R = box / 2;
  const r = R - band;
  const rm = (R + r) / 2;
  const depthDeg = toDeg(depth / rm);
  return {
    size,
    box,
    cx: R,
    cy: R,
    R,
    r,
    rm,
    band,
    gap,
    depth,
    depthDeg,
    shift: -depthDeg / 2,
    corner,
    hollowStroke: 0,
    glyph: 16,
    glyphClear: 4,
    glyphAt: 0.48,
    selectOffset: 5,
    count: 4,
    seg: 90,
    ...more,
  };
}

/** The baseline figure at each size: what `RING_TUNE_BASELINE` must return. */
export const RING_BASELINE = {
  full: { box: 320, band: 48, gap: 5, depth: 16, corner: 3, hollowStroke: 1.5 },
  medium: { box: 112, band: 19, gap: 3, depth: 6.5, corner: 1.5, hollowStroke: 1 },
} as const;

/** The UI kit icon ramp a stage glyph may take. */
const RING_GLYPH_STEPS = [16, 20, 24] as const;

/** The stage glyph's size for a band: the largest ramp step at or under `icon` that leaves 4px to each band edge; 0 when none fits. */
export const ringGlyphOf = (icon: number, band: number, clear = 4): number =>
  [...RING_GLYPH_STEPS].reverse().find((s) => s <= icon && s + 2 * clear <= band) ?? 0;

/** The hub's free radius inside the band. */
export const hubRadius = (g: RingGeom) => g.r;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const rangeOf = (field: 'size' | 'band' | 'gap' | 'arrow' | 'corner' | 'lift') => {
  const spec = RING_TUNE_SPECS[field];
  return spec.kind === 'range' ? [spec.min, spec.max] : [-Infinity, Infinity];
};
const num = (v: number, field: 'size' | 'band' | 'gap' | 'arrow' | 'corner' | 'lift') => {
  const [lo, hi] = rangeOf(field);
  return clamp(Number.isFinite(v) ? v : RING_TUNE_DEFAULTS[field], lo, hi);
};

/** The smallest hub radius at the full size, px (SPEC §2.1); the medium ring keeps the same share of its box. */
const MIN_HUB = 32;

function build(size: RingGeomSize, t: RingTune): RingGeom {
  const box = size === 'full' ? num(t.size, 'size') : RING_BASELINE.medium.box;
  const R = box / 2;
  const n = RING_BASELINE[size];
  const lift = num(t.lift, 'lift');
  if (size === 'full') {
    const band = Math.min(num(t.band, 'band'), R - MIN_HUB);
    return geom('full', box, band, num(t.gap, 'gap'), num(t.arrow, 'arrow'), num(t.corner, 'corner'), {
      hollowStroke: n.hollowStroke,
      glyph: ringGlyphOf(t.icon, band),
      selectOffset: lift,
    });
  }
  // The medium ring follows the full ring in proportion (SPEC §2.1): the Nov 10 medium value times the field's ratio to
  // its Nov 10 full value; the band also by 320 / size, since the medium box stays 112 while the full box changes.
  const full = RING_BASELINE.full;
  const scale = (value: number, nov10: number, medium: number) => (nov10 === 0 ? medium : (medium * value) / nov10);
  const minHub = (MIN_HUB * box) / full.box;
  const band = clamp(scale(num(t.band, 'band'), full.band, n.band) * (full.box / num(t.size, 'size')), 6, R - minHub);
  return geom('medium', box, band, Math.max(1, scale(num(t.gap, 'gap'), full.gap, n.gap)), scale(num(t.arrow, 'arrow'), full.depth, n.depth), scale(num(t.corner, 'corner'), full.corner, n.corner), {
    hollowStroke: n.hollowStroke,
    // No glyph at the medium size; the field keeps the Nov 10 value.
    glyph: 16,
    selectOffset: lift,
  });
}

const cache = new Map<string, RingGeom>();
/**
 * The ring's geometry for a size and the tuned parameters: pure, and the same object for the same numbers (safe as a
 * hook dependency). Full: box `size`, band `band` (the hub keeps a radius of 32px or more), gap, `arrow` as the chevron
 * depth, corner, glyph from `icon` (`ringGlyphOf`), `lift` as the select move; Dial's ticks, the stripes, the hollow
 * outline at their Nov 10 values, placed from the band's inner radius; faces in proportion to their room. Medium (112px):
 * in proportion to the tune (SPEC §2.1), floors band ≥ 6 and gap ≥ 1.
 */
export function ringGeomOf(size: RingGeomSize, tune: RingTune = RING_TUNE_DEFAULTS, count = 4): RingGeom {
  const n = Math.max(1, Math.round(count));
  const key = [size, tune.size, tune.band, tune.gap, tune.arrow, tune.corner, tune.icon, tune.lift, n].join('|');
  let g = cache.get(key);
  if (!g) {
    g = Object.freeze({ ...build(size, tune), count: n, seg: 360 / n });
    if (cache.size > 256) cache.clear();
    cache.set(key, g);
  }
  return g;
}

// ── Points ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type Pt = readonly [number, number];

/** The point at `radius` and `angle` (degrees clockwise from 12 o'clock). */
export const polar = (g: RingGeom, radius: number, angle: number): Pt => [g.cx + radius * Math.sin(angle * DEG), g.cy - radius * Math.cos(angle * DEG)];

/** The angle of a point, degrees clockwise from 12 o'clock, in [0, 360). */
const angleOf = (g: RingGeom, p: Pt) => (toDeg(Math.atan2(p[0] - g.cx, g.cy - p[1])) + 360) % 360;

/** Half the gap at a radius, in degrees: the gap is the same along the arc at every radius. */
const halfGapDeg = (gap: number, radius: number) => toDeg(gap / 2 / radius);

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const unit = (a: Pt): Pt => mul(a, 1 / (len(a) || 1));
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];

const f = (n: number) => (Math.abs(n) < 1e-9 ? '0' : n.toFixed(2).replace(/\.?0+$/, ''));
const P = (p: Pt) => `${f(p[0])} ${f(p[1])}`;

// ── The arrow ───────────────────────────────────────────────────────────────────────────────────────────────────

/** An arrow's six corners: tail outer, notch, tail inner; head outer, tip, head inner (tip and notch sit on a straight end at depth 0). */
interface ArrowCorners {
  tailOuter: Pt;
  notch: Pt;
  tailInner: Pt;
  headOuter: Pt;
  tip: Pt;
  headInner: Pt;
  /** Their angles, for the arcs. */
  a: { tailOuter: number; tailInner: number; headOuter: number; headInner: number };
}

interface ArrowOptions {
  /** Half the gap at the tail / the head (default both). */
  tailGap?: boolean;
  headGap?: boolean;
  /** Push the outer and inner edges this far past the band, along the joint's lines (for shapes that are clipped). */
  extend?: number;
}

/** The corners of the arrow from nominal angle `a0` (its tail) to `a1` (its head). */
export function arrowCorners(g: RingGeom, a0: number, a1: number, o: ArrowOptions = {}): ArrowCorners {
  const { R, r, rm, shift, depthDeg, gap } = g;
  const tg = o.tailGap === false ? 0 : 1;
  const hg = o.headGap === false ? 0 : 1;
  const tOut = a0 + shift + tg * halfGapDeg(gap, R);
  const tIn = a0 + shift + tg * halfGapDeg(gap, r);
  const hOut = a1 + shift - hg * halfGapDeg(gap, R);
  const hIn = a1 + shift - hg * halfGapDeg(gap, r);
  let tailOuter = polar(g, R, tOut);
  let tailInner = polar(g, r, tIn);
  let headOuter = polar(g, R, hOut);
  let headInner = polar(g, r, hIn);
  // At depth 0 the tip and the notch are the mid points of the straight ends (the gap's half is set at each radius, so a
  // straight end is the chord from its outer to its inner corner).
  const notch = g.depth > 0 ? polar(g, rm, a0 + shift + depthDeg + tg * halfGapDeg(gap, rm)) : mul(add(tailOuter, tailInner), 0.5);
  const tip = g.depth > 0 ? polar(g, rm, a1 + shift + depthDeg - hg * halfGapDeg(gap, rm)) : mul(add(headOuter, headInner), 0.5);
  if (o.extend) {
    const k = 1 + o.extend / (R - rm);
    tailOuter = add(notch, mul(sub(tailOuter, notch), k));
    tailInner = add(notch, mul(sub(tailInner, notch), k));
    headOuter = add(tip, mul(sub(headOuter, tip), k));
    headInner = add(tip, mul(sub(headInner, tip), k));
  }
  return {
    tailOuter,
    notch,
    tailInner,
    headOuter,
    tip,
    headInner,
    a: { tailOuter: angleOf(g, tailOuter), tailInner: angleOf(g, tailInner), headOuter: angleOf(g, headOuter), headInner: angleOf(g, headInner) },
  };
}

/** The clockwise sweep from angle `a` to angle `b`, degrees in [0, 360). */
const cw = (a: number, b: number) => (((b - a) % 360) + 360) % 360;
/** The signed difference `b - a`, degrees in (-180, 180]. */
const signedDeg = (a: number, b: number) => {
  const d = cw(a, b);
  return d > 180 ? d - 360 : d;
};

/** A straight edge, as the path walks it (clockwise round the shape, so the inside is on its right in y-down space). */
interface Line {
  from: Pt;
  to: Pt;
  dir: Pt;
  /** The normal into the shape. */
  inward: Pt;
  length: number;
}
const lineOf = (from: Pt, to: Pt): Line => {
  const d = sub(to, from);
  const length = len(d);
  const dir = unit(d);
  return { from, to, dir, inward: [-dir[1], dir[0]], length };
};

/**
 * The fillet where the band's outer (`outer`) or inner circle meets a straight edge: the circle of radius `rr` tangent to
 * both, its centre `rr` inside the line and `radius - rr` (outer) or `radius + rr` (inner) from the ring's centre. Returns
 * the tangent point on the line (`at`, px from the line's start) and on the circle (its angle), or null when none exists.
 * `vertexAt` is the corner's place on the line (0: its start, `length`: its end), which picks the solution near it.
 */
function arcLineFillet(g: RingGeom, radius: number, outer: boolean, line: Line, rr: number, vertexAt: number): { at: number; onLine: Pt; onArc: Pt; angle: number } | null {
  const D = outer ? radius - rr : radius + rr;
  if (D <= 0) return null;
  const q = add(line.from, mul(line.inward, rr));
  const w = sub(q, [g.cx, g.cy]);
  const b = dot(line.dir, w);
  const disc = b * b - (dot(w, w) - D * D);
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const s1 = -b - root;
  const s2 = -b + root;
  const at = Math.abs(s1 - vertexAt) <= Math.abs(s2 - vertexAt) ? s1 : s2;
  const centre = add(q, mul(line.dir, at));
  const onArc = add([g.cx, g.cy], mul(sub(centre, [g.cx, g.cy]), radius / D));
  return { at, onLine: add(line.from, mul(line.dir, at)), onArc, angle: angleOf(g, onArc) };
}

/** The tangent length of a fillet of radius `rr` between two lines meeting at a vertex, and its sweep flag. */
function lineLineFillet(a: Line, b: Line, rr: number): { t: number; sweep: 0 | 1 } {
  const turn = Math.acos(Math.max(-1, Math.min(1, dot(a.dir, b.dir))));
  return { t: turn < 1e-6 ? 0 : rr * Math.tan(turn / 2), sweep: cross(a.dir, b.dir) > 0 ? 1 : 0 };
}

/** Every fillet of one shape at one radius, or null when one of them does not fit its edges. */
interface ShapeFillets {
  rr: number;
  headOuter: { onLine: Pt; onArc: Pt; angle: number };
  headInner: { onLine: Pt; onArc: Pt; angle: number };
  tailInner: { onLine: Pt; onArc: Pt; angle: number };
  tailOuter: { onLine: Pt; onArc: Pt; angle: number };
  /** The chevron's tip and notch (depth > 0): where each fillet leaves and joins its two lines. */
  tip: { from: Pt; to: Pt; sweep: 0 | 1 } | null;
  notch: { from: Pt; to: Pt; sweep: 0 | 1 } | null;
}

const EPS = 1e-7;

function filletsAt(g: RingGeom, c: ArrowCorners, rr: number): ShapeFillets | null {
  const chevron = g.depth > 0;
  // The head: one edge when straight, two (outer to tip, tip to inner) for a chevron; the tail the same way, inner to outer.
  const headA = lineOf(c.headOuter, chevron ? c.tip : c.headInner);
  const headB = chevron ? lineOf(c.tip, c.headInner) : headA;
  const tailA = lineOf(c.tailInner, chevron ? c.notch : c.tailOuter);
  const tailB = chevron ? lineOf(c.notch, c.tailOuter) : tailA;
  const ho = arcLineFillet(g, g.R, true, headA, rr, 0);
  const hi = arcLineFillet(g, g.r, false, headB, rr, headB.length);
  const ti = arcLineFillet(g, g.r, false, tailA, rr, 0);
  const to = arcLineFillet(g, g.R, true, tailB, rr, tailB.length);
  if (!ho || !hi || !ti || !to) return null;
  // Along the outer arc (tail to head, clockwise) and the inner arc: the two cuts in order, inside the arc.
  const outerSpan = cw(c.a.tailOuter, c.a.headOuter);
  const innerSpan = cw(c.a.tailInner, c.a.headInner);
  const sTo = signedDeg(c.a.tailOuter, to.angle);
  const sHo = signedDeg(c.a.tailOuter, ho.angle);
  const sTi = signedDeg(c.a.tailInner, ti.angle);
  const sHi = signedDeg(c.a.tailInner, hi.angle);
  if (!(sTo >= -EPS && sTo <= sHo + EPS && sHo <= outerSpan + EPS)) return null;
  if (!(sTi >= -EPS && sTi <= sHi + EPS && sHi <= innerSpan + EPS)) return null;
  let tip: ShapeFillets['tip'] = null;
  let notch: ShapeFillets['notch'] = null;
  if (chevron) {
    const tf = lineLineFillet(headA, headB, rr);
    const nf = lineLineFillet(tailA, tailB, rr);
    if (!(ho.at >= -EPS && ho.at <= headA.length - tf.t + EPS && tf.t <= hi.at + EPS && hi.at <= headB.length + EPS)) return null;
    if (!(ti.at >= -EPS && ti.at <= tailA.length - nf.t + EPS && nf.t <= to.at + EPS && to.at <= tailB.length + EPS)) return null;
    tip = { from: sub(c.tip, mul(headA.dir, tf.t)), to: add(c.tip, mul(headB.dir, tf.t)), sweep: tf.sweep };
    notch = { from: sub(c.notch, mul(tailA.dir, nf.t)), to: add(c.notch, mul(tailB.dir, nf.t)), sweep: nf.sweep };
  } else {
    if (!(ho.at >= -EPS && ho.at <= hi.at + EPS && hi.at <= headA.length + EPS)) return null;
    if (!(ti.at >= -EPS && ti.at <= to.at + EPS && to.at <= tailA.length + EPS)) return null;
  }
  return { rr, headOuter: ho, headInner: hi, tailInner: ti, tailOuter: to, tip, notch };
}

/**
 * The shape's fillets at `corner` px, or at the largest radius under it that fits every edge (found by bisection), so a
 * short fill keeps its true share and shape and only its corners shrink. Null when even sharp corners do not fit (the
 * shape would be inside out).
 */
function shapeFillets(g: RingGeom, c: ArrowCorners, corner: number): ShapeFillets | null {
  const full = filletsAt(g, c, corner);
  if (full || corner <= 0) return full;
  let lo = filletsAt(g, c, 0);
  if (!lo) return null;
  let [a, b] = [0, corner];
  for (let k = 0; k < 24; k++) {
    const mid = (a + b) / 2;
    const at = filletsAt(g, c, mid);
    if (at) {
      lo = at;
      a = mid;
    } else b = mid;
  }
  return lo;
}

/** The SVG path of the arrow from nominal `a0` to `a1`, its corners rounded by `corner` px (exact fillets). */
export function arrowPath(g: RingGeom, a0: number, a1: number, o: ArrowOptions & { corner?: number } = {}): string {
  const c = arrowCorners(g, a0, a1, o);
  const corner = o.extend ? 0 : (o.corner ?? g.corner);
  const large = (s: number) => (s > 180 ? 1 : 0);
  const chevron = g.depth > 0;
  if (o.extend) {
    // A clipped stripe: its outer and inner edges pushed past the band, sharp corners.
    const centre: Pt = [g.cx, g.cy];
    const ro = (len(sub(c.tailOuter, centre)) + len(sub(c.headOuter, centre))) / 2;
    const ri = (len(sub(c.tailInner, centre)) + len(sub(c.headInner, centre))) / 2;
    return [
      `M${P(c.tailOuter)}`,
      `A${f(ro)} ${f(ro)} 0 ${large(cw(c.a.tailOuter, c.a.headOuter))} 1 ${P(c.headOuter)}`,
      chevron ? `L${P(c.tip)}` : '',
      `L${P(c.headInner)}`,
      `A${f(ri)} ${f(ri)} 0 ${large(cw(c.a.tailInner, c.a.headInner))} 0 ${P(c.tailInner)}`,
      chevron ? `L${P(c.notch)}` : '',
      'Z',
    ]
      .filter(Boolean)
      .join('');
  }
  const fl = shapeFillets(g, c, corner) ?? filletsAt(g, c, 0);
  if (!fl) {
    // Inside out even with sharp corners: never drawn by the figure (`minFillShare`), kept closed and finite.
    return `M${P(c.tailOuter)}L${P(c.headOuter)}L${P(c.headInner)}L${P(c.tailInner)}Z`;
  }
  const rr = fl.rr;
  const round = rr > 1e-6;
  const arc = (to: Pt, sweep: 0 | 1) => (round ? `A${f(rr)} ${f(rr)} 0 0 ${sweep} ${P(to)}` : '');
  return [
    `M${P(fl.tailOuter.onArc)}`,
    // A band edge spans under a quarter; a cut that met its neighbour (a span of a hair below 0) is no arc, never a loop.
    `A${f(g.R)} ${f(g.R)} 0 ${large(Math.max(0, signedDeg(fl.tailOuter.angle, fl.headOuter.angle)))} 1 ${P(fl.headOuter.onArc)}`,
    arc(fl.headOuter.onLine, 1),
    fl.tip ? `L${P(fl.tip.from)}` : '',
    fl.tip ? arc(fl.tip.to, fl.tip.sweep) : '',
    `L${P(fl.headInner.onLine)}`,
    arc(fl.headInner.onArc, 1),
    `A${f(g.r)} ${f(g.r)} 0 ${large(Math.max(0, signedDeg(fl.tailInner.angle, fl.headInner.angle)))} 0 ${P(fl.tailInner.onArc)}`,
    arc(fl.tailInner.onLine, 1),
    fl.notch ? `L${P(fl.notch.from)}` : '',
    fl.notch ? arc(fl.notch.to, fl.notch.sweep) : '',
    `L${P(fl.tailOuter.onLine)}`,
    arc(fl.tailOuter.onArc, 1),
    'Z',
  ]
    .filter(Boolean)
    .join('');
}

// ── Segments ────────────────────────────────────────────────────────────────────────────────────────────────────

/** The whole segment of stage `i`. */
export const segmentPath = (g: RingGeom, i: number) => arrowPath(g, g.seg * i, g.seg * (i + 1));

// ── Glyphs ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The four corners of an upright square box of side `s` centred on `c`. */
const boxAt = (c: Pt, s: number): Pt[] => [
  [c[0] - s / 2, c[1] - s / 2],
  [c[0] + s / 2, c[1] - s / 2],
  [c[0] + s / 2, c[1] + s / 2],
  [c[0] - s / 2, c[1] + s / 2],
];

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return len(sub(p, add(a, mul(ab, t))));
};

const segmentsCross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
};

const insideBox = (p: Pt, box: Pt[]) => p[0] >= box[0][0] && p[0] <= box[2][0] && p[1] >= box[0][1] && p[1] <= box[2][1];

/** The shortest distance between a box and a polyline, px; 0 when they touch or cross. */
export function boxToPolyline(box: Pt[], line: readonly Pt[]): number {
  let best = Infinity;
  for (let k = 0; k < line.length - 1; k++) {
    const [a, b] = [line[k], line[k + 1]];
    if (insideBox(a, box) || insideBox(b, box)) return 0;
    for (let e = 0; e < 4; e++) {
      const [c, d] = [box[e], box[(e + 1) % 4]];
      if (segmentsCross(a, b, c, d)) return 0;
      best = Math.min(best, segDist(c, a, b), segDist(d, a, b), segDist(a, c, d), segDist(b, c, d));
    }
  }
  return best;
}

/** The segment's own ends, as polylines: its tail (notch side) and its head. */
const segmentEnds = (g: RingGeom, i: number): Pt[][] => {
  const c = arrowCorners(g, g.seg * i, g.seg * (i + 1));
  return [
    [c.tailOuter, c.notch, c.tailInner],
    [c.headOuter, c.tip, c.headInner],
  ];
};

/** The glyph's box centred at a nominal angle on the mid radius. */
export const glyphBoxAt = (g: RingGeom, angle: number) => boxAt(polar(g, g.rm, angle), g.glyph);

/** The glyph's place at rest: `glyphAt` along its segment, turned back with the ring. */
export const glyphRestAngle = (g: RingGeom, i: number) => g.seg * i + g.seg * g.glyphAt + g.shift;

/**
 * Where stage `i`'s glyph sits (SPEC §3.3): at rest 48% along its segment on the mid radius; when the segment's own ends
 * come within `glyphClear` px of its box, moved just clear of them along the mid radius, on the side that needs the
 * smaller move.
 */
export function glyphAngle(g: RingGeom, i: number): number {
  const rest = glyphRestAngle(g, i);
  const ends = segmentEnds(g, i);
  const ok = (angle: number) => ends.every((l) => boxToPolyline(glyphBoxAt(g, angle), l) >= g.glyphClear);
  if (ok(rest)) return rest;
  const step = 0.1;
  for (let d = step; d < g.seg / 2; d += step) {
    const fwd = ok(rest + d);
    const back = ok(rest - d);
    if (fwd || back) return fwd && !back ? rest + d : back && !fwd ? rest - d : rest + d;
  }
  return rest;
}

// ── The hub's link ──────────────────────────────────────────────────────────────────────────────────────────────

/** The shortest hub link worth drawing, px. */
const HUB_LINK_MIN = 12;

/**
 * The hub's link to the stage it names: a spoke at the stage glyph's angle (`glyphAngle`), from
 * the band's inner edge (`to`, on the segment) in to `gap` px past the hub's label (`from`). The label is a `w` × `h` box
 * centred on the hub and moved `dy` px down (its ink nudge). Null when the spoke would be shorter than 12px.
 */
export function hubLinkOf(g: RingGeom, i: number, label: { w: number; h: number; dy?: number }, gap: number): { from: Pt; to: Pt; angle: number } | null {
  const angle = glyphAngle(g, i);
  const ux = Math.sin(angle * DEG);
  const uy = -Math.cos(angle * DEG);
  const dy = label.dy ?? 0;
  // Where the ray from the hub's centre leaves the label's box: through a side, or through its top or bottom edge.
  const tx = Math.abs(ux) < EPS ? Infinity : label.w / 2 / Math.abs(ux);
  const edge = Math.max(0, uy < 0 ? label.h / 2 - dy : label.h / 2 + dy);
  const ty = Math.abs(uy) < EPS ? Infinity : edge / Math.abs(uy);
  const start = Math.min(tx, ty) + gap;
  if (g.r - start < HUB_LINK_MIN) return null;
  return { from: polar(g, start, angle), to: polar(g, g.r, angle), angle };
}

// ── The band's point, the move ──────────────────────────────────────────────────────────────────────────────────

/** The point on the band's mid radius at a progress around the loop (0 = 12 o'clock, 1 = one stage). */
export const ringPointAt = (g: RingGeom, progress: number): Pt => polar(g, g.rm, g.seg * progress);

/** Stage `i`'s mid-angle, nominal degrees: the segment's visual middle once the ring is turned back. */
const midAngle = (g: RingGeom, i: number) => g.seg * i + g.seg / 2;

/** The selected segment's move: `selectOffset` px out along its mid-angle. */
export const selectMove = (g: RingGeom, i: number): Pt => {
  const a = midAngle(g, i) * DEG;
  return [g.selectOffset * Math.sin(a), -g.selectOffset * Math.cos(a)];
};
