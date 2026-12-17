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
 * The shape kit the scenes draw with (`shared/illustration/`): a small set of named shapes after
 * Material 3's shape library (m3.material.io/styles/shape), drawn as pure functions. Only the scenes use it: grounds and
 * props in the pictures of empty, first-run and blocked states. It came from the Material redesign branch (its contract's
 * section 10, deleted with the branch), trimmed to the twelve shapes the scenes draw; the loading indicator's morph and
 * the shapes no scene used stayed behind.
 *
 * Material: "Shape is versatile, not semantic." So every name says what the shape looks like, never what it is for, and
 * no product code gives a shape a fixed meaning (a stage, an agent, a status). Status keeps `AccStatusShape`; data never
 * takes a kit shape.
 *
 * How it works: each shape is a dense outline in a unit box (-1 to 1 on both axes, centred, as large as its proportions
 * allow). `accShapePoints` resamples it to `n` points spaced evenly along its length, from the top centre, clockwise.
 * The path is a closed Catmull-Rom curve through the points, written as cubic Béziers, so straight edges stay straight
 * and corners stay round.
 */

export type ShapeName =
  | 'circle'
  | 'oval'
  | 'square'
  | 'arch'
  | 'pentagon'
  | 'gem'
  | 'cookie-4'
  | 'cookie-6'
  | 'cookie-9'
  | 'cookie-12'
  | 'clover-4'
  | 'sunny';

/** Every shape in the kit: plain, then rounded polygons, then scalloped. */
export const ACC_SHAPE_NAMES: readonly ShapeName[] = [
  'circle',
  'oval',
  'square',
  'arch',
  'pentagon',
  'gem',
  'cookie-4',
  'cookie-6',
  'cookie-9',
  'cookie-12',
  'clover-4',
  'sunny',
];

type ShapePt = readonly [number, number];
export interface Box {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

/** Points in a dense outline before resampling. */
const DENSE = 1440;
/** The default sample count of a still shape. */
const ACC_SHAPE_POINTS = 120;

const TAU = Math.PI * 2;

// ── Outlines ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A closed curve from a radius function of the angle (screen angles: 0 is right, a quarter turn is down). */
function polar(r: (a: number) => number): ShapePt[] {
  return Array.from({ length: DENSE }, (_, i) => {
    const a = -Math.PI / 2 + (TAU * i) / DENSE;
    const rr = r(a);
    return [rr * Math.cos(a), rr * Math.sin(a)] as const;
  });
}

/**
 * Lobes around a circle: `n` of them, one centred at the top. `depth` is how far the valleys sink (share of the radius),
 * `p` the lobe's fullness (under 1 fat lobes and narrow valleys, over 1 narrow points and wide valleys), `soft` rounds
 * the valley so it never comes to a cusp. `phase` turns the lobes (radians) off the top.
 */
function lobed(n: number, depth: number, p: number, soft = 0.18, phase = 0): ShapePt[] {
  const norm = Math.sqrt(1 + soft * soft);
  return polar((a) => {
    const c = Math.cos((n * (a + Math.PI / 2 - phase)) / 2);
    const u = Math.sqrt(c * c + soft * soft) / norm;
    return 1 - depth * (1 - u ** p);
  });
}

/** A rounded polygon: vertices clockwise on screen, one corner radius per vertex (or one for all). */
function roundedPolygon(verts: readonly ShapePt[], radius: number | readonly number[]): ShapePt[] {
  const out: ShapePt[] = [];
  const k = verts.length;
  for (let i = 0; i < k; i++) {
    const v = verts[i];
    const prev = verts[(i + k - 1) % k];
    const next = verts[(i + 1) % k];
    const r = typeof radius === 'number' ? radius : radius[i];
    const u1 = unit([prev[0] - v[0], prev[1] - v[1]]);
    const u2 = unit([next[0] - v[0], next[1] - v[1]]);
    const half = Math.acos(clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1)) / 2;
    // The corner can take no more radius than half of either edge allows.
    const lenPrev = Math.hypot(prev[0] - v[0], prev[1] - v[1]);
    const lenNext = Math.hypot(next[0] - v[0], next[1] - v[1]);
    const maxD = Math.min(lenPrev, lenNext) / 2;
    const d = Math.min(r / Math.tan(half), maxD);
    const rr = d * Math.tan(half);
    const t1: ShapePt = [v[0] + u1[0] * d, v[1] + u1[1] * d];
    const t2: ShapePt = [v[0] + u2[0] * d, v[1] + u2[1] * d];
    const bis = unit([u1[0] + u2[0], u1[1] + u2[1]]);
    const c: ShapePt = [v[0] + bis[0] * (rr / Math.sin(half)), v[1] + bis[1] * (rr / Math.sin(half))];
    const a1 = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
    let sweep = Math.atan2(t2[1] - c[1], t2[0] - c[0]) - a1;
    while (sweep > Math.PI) sweep -= TAU;
    while (sweep < -Math.PI) sweep += TAU;
    const steps = Math.max(2, Math.ceil((Math.abs(sweep) * 64) / Math.PI));
    for (let s = 0; s <= steps; s++) {
      const a = a1 + (sweep * s) / steps;
      out.push([c[0] + rr * Math.cos(a), c[1] + rr * Math.sin(a)]);
    }
  }
  return densify(out);
}

/** An ellipse, turned by `deg`. */
function ellipse(rx: number, ry: number, deg = 0): ShapePt[] {
  const t = (deg * Math.PI) / 180;
  return Array.from({ length: DENSE }, (_, i) => {
    const a = -Math.PI / 2 + (TAU * i) / DENSE;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)] as const;
  });
}

const regular = (n: number, start = -Math.PI / 2): ShapePt[] =>
  Array.from({ length: n }, (_, i) => [Math.cos(start + (TAU * i) / n), Math.sin(start + (TAU * i) / n)] as const);

const OUTLINES: Record<ShapeName, () => ShapePt[]> = {
  circle: () => polar(() => 1),
  oval: () => ellipse(1, 0.64, -32),
  square: () => roundedPolygon([[-1, -1], [1, -1], [1, 1], [-1, 1]], 0.48),
  arch: () => roundedPolygon([[-1, -1], [1, -1], [1, 1], [-1, 1]], [1, 1, 0.26, 0.26]),
  pentagon: () => roundedPolygon(regular(5), 0.3),
  gem: () => roundedPolygon([[-0.56, -0.86], [0.56, -0.86], [1, -0.22], [0, 1], [-1, -0.22]], [0.22, 0.22, 0.26, 0.3, 0.26]),
  'cookie-4': () => lobed(4, 0.2, 0.75, 0.3, Math.PI / 4),
  'cookie-6': () => lobed(6, 0.16, 0.7, 0.26),
  'cookie-9': () => lobed(9, 0.12, 0.7, 0.24),
  'cookie-12': () => lobed(12, 0.09, 0.7, 0.24),
  'clover-4': () => lobed(4, 0.42, 0.5, 0.2, Math.PI / 4),
  sunny: () => lobed(8, 0.15, 2.2, 0.3),
};

// ── Geometry helpers ────────────────────────────────────────────────────────────────────────────────────────────────

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unit = ([x, y]: ShapePt): ShapePt => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

/** Adds points along straight runs, so arc-length resampling sees a dense polyline everywhere. */
function densify(pts: readonly ShapePt[]): ShapePt[] {
  const out: ShapePt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.01));
    for (let s = 0; s < steps; s++) out.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
  }
  return out;
}

/** Twice the signed area; positive is clockwise on screen (y grows down). */
const signedArea = (pts: readonly ShapePt[]) =>
  pts.reduce((sum, [x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length];
    return sum + x * ny - nx * y;
  }, 0);

/** Centred on its box, as large as its proportions allow inside -1 to 1, clockwise. */
function normalize(pts: readonly ShapePt[]): ShapePt[] {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = 2 / Math.max(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const out = pts.map(([x, y]) => [(x - cx) * s, (y - cy) * s] as const);
  return signedArea(out) < 0 ? out.reverse() : out;
}

/** Resamples a closed polyline to `n` points evenly spaced along its length, from the point closest to straight up. */
function resample(pts: readonly ShapePt[], n: number): ShapePt[] {
  // Start where the outline crosses the vertical axis above the centre.
  let start = 0;
  let best = Infinity;
  pts.forEach(([x, y], i) => {
    if (y >= 0) return;
    const d = Math.abs(Math.atan2(x, -y));
    if (d < best) {
      best = d;
      start = i;
    }
  });
  const ring = [...pts.slice(start), ...pts.slice(0, start)];
  const cum = [0];
  for (let i = 1; i <= ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i % ring.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const out: ShapePt[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / n;
    while (cum[j + 1] < target) j++;
    const a = ring[j];
    const b = ring[(j + 1) % ring.length];
    const t = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

// ── Public API ──────────────────────────────────────────────────────────────────────────────────────────────────────

const pointCache = new Map<string, ShapePt[]>();

/** The shape as `n` points in the unit box (-1 to 1), evenly spaced, from the top centre, clockwise. */
export function shapePoints(name: ShapeName, n: number = ACC_SHAPE_POINTS): ShapePt[] {
  const key = `${name}:${n}`;
  let pts = pointCache.get(key);
  if (!pts) {
    pts = resample(normalize(OUTLINES[name]()), n);
    pointCache.set(key, pts);
  }
  return pts;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A closed smooth path through unit-box points, mapped into `box` (a Catmull-Rom curve as cubic Béziers). */
function pointsToPath(pts: readonly ShapePt[], box: Box): string {
  const { x = 0, y = 0, width, height } = box;
  const P = pts.map(([u, v]) => [x + ((u + 1) / 2) * width, y + ((v + 1) / 2) * height] as const);
  const n = P.length;
  let d = `M${r2(P[0][0])} ${r2(P[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i + n - 1) % n];
    const p1 = P[i];
    const p2 = P[(i + 1) % n];
    const p3 = P[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(p2[0])} ${r2(p2[1])}`;
  }
  return `${d}Z`;
}

/** The shape's SVG path inside `box` (default the unit square 0 to 1). Pure: the same input gives the same string. */
export function shapePath(name: ShapeName, box: Box = { width: 1, height: 1 }, n: number = ACC_SHAPE_POINTS): string {
  return pointsToPath(shapePoints(name, n), box);
}
