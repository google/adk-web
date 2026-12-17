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

// The lifecycle ring's geometry: with the Nov 10 numbers
// (`RING_TUNE_BASELINE`) every number and shape of the Nov 10 figure holds: neighbours keep an even gap and never overlap, a
// fill grows with its share, a glyph stays clear of a fill's end for every share k/n (n ≤ 6), ticks and stripes stay in
// their quarter, and the turn puts the stage in focus at 3 o'clock the short way round. The tuned geometry: straight ends
// by default, exact fillets with no kink at any corner, true shares at every corner, gap, arrow and band, the medium ring
// in proportion, the glyph's step and the faces' rooms.
import { describe, expect, it, vi } from 'vitest';

// The fillet and glyph sweeps run thousands of paths: about 1.5s alone, past the 5s default under the full suite's load.
vi.setConfig({ testTimeout: 30_000 });
import { LIFECYCLE_RING_SIZE, lifecycleRingBox } from '../LifecycleRing.tsx';
import {
  RING_BASELINE,
  arrowCorners,
  arrowPath,
  hubRadius,
  ringGeomOf,
  ringGlyphOf,
  boxToPolyline,
  glyphAngle,
  glyphBoxAt,
  glyphRestAngle,
  hubLinkOf,
  polar,
  ringPointAt,
  segmentPath,
  selectMove,
  type RingGeom,
} from '../ringGeometry.ts';
import { RING_TUNE_DEFAULTS, RING_TUNE_BASELINE, type RingTune } from '../../../../../platform/shared/ringTune.ts';

/**
 * The captain defaults (before the saved picks): the numbers these geometry cases were written against. ACC's code
 * defaults are the saved values (352px, 4px corners, 20px glyphs, no lift), so the cases pin these instead.
 */
const CAPTAIN: RingTune = Object.freeze({ ...RING_TUNE_DEFAULTS, size: 320, band: 48, gap: 4, arrow: 0, corner: 8, icon: 20, lift: 5 });

const SIZES = ['full', 'medium'] as const;
/** The Nov 10 figure, as `RING_TUNE_BASELINE` returns it (the regression guard). */
const RING_GEOMETRY = { full: ringGeomOf('full', RING_TUNE_BASELINE), medium: ringGeomOf('medium', RING_TUNE_BASELINE) };

const dist = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The joint's gap between stage `i`'s head and the next stage's tail, at the outer, mid and inner radius. */
function jointGap(g: RingGeom, i: number) {
  const a = arrowCorners(g, 90 * i, 90 * (i + 1));
  const b = arrowCorners(g, 90 * (i + 1), 90 * (i + 2));
  return { outer: dist(b.tailOuter, a.headOuter), mid: dist(b.notch, a.tip), inner: dist(b.tailInner, a.headInner) };
}

/** The same gap measured square to the joint's edges: the next tail's outer corner to this head's outer edge. */
function jointGapSquare(g: RingGeom, i: number) {
  const a = arrowCorners(g, 90 * i, 90 * (i + 1));
  const b = arrowCorners(g, 90 * (i + 1), 90 * (i + 2));
  const ab: [number, number] = [a.tip[0] - a.headOuter[0], a.tip[1] - a.headOuter[1]];
  const t = ((b.tailOuter[0] - a.headOuter[0]) * ab[0] + (b.tailOuter[1] - a.headOuter[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2);
  const c = Math.max(0, Math.min(1, t));
  return dist(b.tailOuter, [a.headOuter[0] + ab[0] * c, a.headOuter[1] + ab[1] * c]);
}

/** Rasterise a path's interior on a coarse grid with the even-odd test on its polygonised outline. */
function pointsInside(g: RingGeom, d: string): Set<string> {
  const poly = polygonOf(d);
  const inside = new Set<string>();
  for (let y = 0; y <= g.box; y += 1) {
    for (let x = 0; x <= g.box; x += 1) if (contains(poly, [x + 0.5, y + 0.5])) inside.add(`${x},${y}`);
  }
  return inside;
}

/** A coarse polygon of an SVG path made of M, L, A (circular) and Z commands. */
function polygonOf(d: string, perRadian?: number): [number, number][] {
  const out: [number, number][] = [];
  const tokens = d.match(/[MLAZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let k = 0;
  let cur: [number, number] = [0, 0];
  const num = () => Number(tokens[k++]);
  while (k < tokens.length) {
    const c = tokens[k++];
    if (c === 'M' || c === 'L') {
      cur = [num(), num()];
      out.push(cur);
    } else if (c === 'A') {
      const r = num();
      num();
      num();
      const large = num();
      const sweep = num();
      const end: [number, number] = [num(), num()];
      // An arc whose ends coincide is omitted (SVG 1.1 F.6.2).
      if (end[0] === cur[0] && end[1] === cur[1]) continue;
      // Centre of the circle through cur and end with radius r (SVG arc to centre conversion, rx = ry, no rotation).
      const [x1, y1] = cur;
      const [x2, y2] = end;
      const dx = (x1 - x2) / 2;
      const dy = (y1 - y2) / 2;
      const rr = Math.max(r, Math.hypot(dx, dy));
      const sq = Math.max(0, (rr * rr - dx * dx - dy * dy) / (dx * dx + dy * dy || 1));
      const sign = large === sweep ? -1 : 1;
      const cxp = sign * Math.sqrt(sq) * dy;
      const cyp = sign * Math.sqrt(sq) * -dx;
      const cx = cxp + (x1 + x2) / 2;
      const cy = cyp + (y1 + y2) / 2;
      const t1 = Math.atan2(y1 - cy, x1 - cx);
      let t2 = Math.atan2(y2 - cy, x2 - cx);
      if (sweep === 1 && t2 < t1) t2 += 2 * Math.PI;
      if (sweep === 0 && t2 > t1) t2 -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(t2 - t1) * (perRadian ?? rr)));
      for (let s = 1; s <= n; s++) {
        const t = t1 + ((t2 - t1) * s) / n;
        out.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]);
      }
      cur = end;
    }
  }
  return out;
}

const contains = (poly: [number, number][], [x, y]: [number, number]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

describe('the Nov 10 regression (RING_TUNE_BASELINE)', () => {
  const DEPTH_DEG = (depth: number, rm: number) => (depth / rm) * (180 / Math.PI);
  /** The Nov 10 `RING_GEOMETRY` table, field for field. */
  const RING_BASELINE_EXPECTED = {
    full: { size: 'full', box: 320, cx: 160, cy: 160, R: 160, r: 112, rm: 136, band: 48, gap: 5, depth: 16, depthDeg: DEPTH_DEG(16, 136), shift: -DEPTH_DEG(16, 136) / 2, corner: 3, hollowStroke: 1.5, glyph: 16, glyphClear: 4, glyphAt: 0.48, selectOffset: 5 },
    medium: { size: 'medium', box: 112, cx: 56, cy: 56, R: 56, r: 37, rm: 46.5, band: 19, gap: 3, depth: 6.5, depthDeg: DEPTH_DEG(6.5, 46.5), shift: -DEPTH_DEG(6.5, 46.5) / 2, corner: 1.5, hollowStroke: 1, glyph: 16, glyphClear: 4, glyphAt: 0.48, selectOffset: 5 },
  };

  it.each(SIZES)('returns the Nov 10 %s row field for field', (size) => {
    expect(RING_GEOMETRY[size]).toMatchObject(RING_BASELINE_EXPECTED[size]);
    expect(RING_GEOMETRY[size].box).toBe(LIFECYCLE_RING_SIZE[size]);
    expect(RING_BASELINE[size].box).toBe(LIFECYCLE_RING_SIZE[size]);
  });

  it('is memoized: the same object for the same numbers', () => {
    expect(ringGeomOf('full', { ...RING_TUNE_BASELINE })).toBe(RING_GEOMETRY.full);
    expect(ringGeomOf('full')).toBe(ringGeomOf('full', RING_TUNE_DEFAULTS));
  });

  it('keeps the chevron: six rounded corners per segment (eight arcs: two band edges, six fillets)', () => {
    expect(segmentPath(RING_GEOMETRY.full, 1).match(/A/g)).toHaveLength(8);
  });
});

describe('the defaults: straight ends', () => {
  const g = ringGeomOf('full', CAPTAIN);

  it('draws the tuned numbers: 320 box, 48 band, 4 gap, no chevron, 8px corners, 20px glyphs, 5px lift', () => {
    expect([g.box, g.band, g.gap, g.depth, g.depthDeg, g.shift, g.corner, g.glyph, g.selectOffset]).toEqual([320, 48, 4, 0, 0, -0, 8, 20, 5]);
    // Every segment's four corners at the full 8px (straight ends: two band edges, four fillets).
    expect(segmentPath(g, 1).match(/A8 8/g)).toHaveLength(4);
    // ACC's code default is the saved size.
    expect(lifecycleRingBox('full')).toBe(352);
    expect(lifecycleRingBox('full', CAPTAIN)).toBe(320);
    expect(lifecycleRingBox('medium', { ...CAPTAIN, size: 400 })).toBe(112);
    expect(lifecycleRingBox('full', { ...CAPTAIN, size: 999 })).toBe(400);
  });

  it('cuts each end straight: the tip and the notch sit on the line from the outer to the inner corner', () => {
    const c = arrowCorners(g, 90, 180);
    for (const [o, m, i] of [
      [c.headOuter, c.tip, c.headInner],
      [c.tailOuter, c.notch, c.tailInner],
    ]) {
      const cross = (m[0] - o[0]) * (i[1] - o[1]) - (m[1] - o[1]) * (i[0] - o[0]);
      expect(Math.abs(cross)).toBeLessThan(1e-6);
    }
    // Four rounded corners: two band edges and four fillets.
    expect(segmentPath(g, 1).match(/A/g)).toHaveLength(6);
  });

  it('turns half the band into a full round cap: the two fillets of an end meet', () => {
    const round = ringGeomOf('full', { ...CAPTAIN, corner: 24 });
    const d = segmentPath(round, 1);
    expect(d.match(/A24 24/g)).toHaveLength(4);
    // Each end's two fillets meet on its line: the straight run between them has no length.
    const runs = [...d.matchAll(/A24 24 0 0 1 (-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Math.hypot(+m[1] - +m[3], +m[2] - +m[4]));
    expect(runs).toHaveLength(2);
    for (const r of runs) expect(r).toBeLessThan(0.02);
  });

  it('never lets two neighbours overlap, at 3px and at round caps', () => {
    for (const corner of [3, 24]) {
      const gg = ringGeomOf('full', { ...CAPTAIN, corner });
      const cells = [0, 1, 2, 3].map((i) => pointsInside(gg, segmentPath(gg, i)));
      for (let i = 0; i < 4; i++) expect([...cells[i]].filter((p) => cells[(i + 1) % 4].has(p))).toEqual([]);
    }
  });
});

describe.each(SIZES)('segments at %s size', (size) => {
  const g = RING_GEOMETRY[size];

  it('keeps the gap even along every joint: the same at the outer, mid and inner radius', () => {
    for (let i = 0; i < 4; i++) {
      const gap = jointGap(g, i);
      // A chord across a gap of 5px along the arc: within a hundredth of a pixel.
      expect(gap.outer).toBeCloseTo(g.gap, 1);
      expect(gap.mid).toBeCloseTo(g.gap, 1);
      expect(gap.inner).toBeCloseTo(g.gap, 1);
      expect(jointGapSquare(g, i)).toBeGreaterThan(g.gap * 0.75);
    }
  });

  it('centres each joint on its axis (the ring turned back by half the chevron depth)', () => {
    const a = arrowCorners(g, 0, 90);
    const b = arrowCorners(g, 90, 180);
    // The joint's outer midpoint and its mid-radius midpoint straddle the 3 o'clock axis evenly.
    const outerMid = (a.a.headOuter + b.a.tailOuter) / 2;
    expect(outerMid).toBeCloseTo(90 - g.depthDeg / 2, 4);
    const angle = (p: readonly [number, number]) => ((Math.atan2(p[0] - g.cx, g.cy - p[1]) * 180) / Math.PI + 360) % 360;
    // At the mid radius the tip and the next notch straddle 90° + half the depth.
    expect((angle(a.tip) + angle(b.notch)) / 2).toBeCloseTo(90 + g.depthDeg / 2, 4);
  });

  it('never lets two neighbours overlap', () => {
    const cells = [0, 1, 2, 3].map((i) => pointsInside(g, segmentPath(g, i)));
    for (let i = 0; i < 4; i++) {
      const next = cells[(i + 1) % 4];
      const shared = [...cells[i]].filter((p) => next.has(p));
      expect(shared).toEqual([]);
    }
  });
});

describe('glyphs', () => {
  const g = RING_GEOMETRY.full;

  it('sit 48% along the segment at rest, turned back with the ring', () => {
    expect(glyphRestAngle(g, 0)).toBeCloseTo(0.48 * 90 - g.depthDeg / 2, 6);
  });

  it('puts each glyph at rest 48% along its segment, clear of the segment ends', () => {
    expect(glyphAngle(g, 1)).toBeCloseTo(glyphRestAngle(g, 1), 6);
    const pt = ringPointAt(g, 1);
    expect(boxToPolyline(glyphBoxAt(g, glyphAngle(g, 1)), [pt, [pt[0] + 4, pt[1]]])).toBeGreaterThanOrEqual(0);
  });
});

describe('the move', () => {
  const g = RING_GEOMETRY.full;

  it('moves a selected segment 5px out along its mid-angle', () => {
    const [x, y] = selectMove(g, 1);
    expect(Math.hypot(x, y)).toBeCloseTo(5, 6);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
  });

  it('puts the band’s point at a progress on the mid radius', () => {
    const p = ringPointAt(g, 1);
    expect(p[0]).toBeCloseTo(g.cx + g.rm, 6);
    expect(p[1]).toBeCloseTo(g.cy, 6);
  });
});

// ── The tuned geometry ──────────────────────────────────────────────────────────────────────────────────────────

type Seg = { kind: 'L' | 'A'; from: [number, number]; to: [number, number]; r?: number; t0?: [number, number]; t1?: [number, number] };

/** A path's commands with their start and end tangents (unit vectors), for the kink check. */
function commandsOf(d: string): Seg[] {
  const tokens = d.match(/[MLAZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const out: Seg[] = [];
  let k = 0;
  let cur: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  const num = () => Number(tokens[k++]);
  const unit = (v: [number, number]): [number, number] => {
    const l = Math.hypot(v[0], v[1]) || 1;
    return [v[0] / l, v[1] / l];
  };
  while (k < tokens.length) {
    const c = tokens[k++];
    if (c === 'M') cur = start = [num(), num()];
    else if (c === 'L' || c === 'Z') {
      const to: [number, number] = c === 'L' ? [num(), num()] : start;
      const dir = unit([to[0] - cur[0], to[1] - cur[1]]);
      out.push({ kind: 'L', from: cur, to, t0: dir, t1: dir });
      cur = to;
    } else if (c === 'A') {
      const r = num();
      num();
      num();
      const large = num();
      const sweep = num();
      const to: [number, number] = [num(), num()];
      const [x1, y1] = cur;
      const [x2, y2] = to;
      const dx = (x1 - x2) / 2;
      const dy = (y1 - y2) / 2;
      const rr = Math.max(r, Math.hypot(dx, dy));
      const sq = Math.max(0, (rr * rr - dx * dx - dy * dy) / (dx * dx + dy * dy || 1));
      const sign = large === sweep ? -1 : 1;
      const cx = sign * Math.sqrt(sq) * dy + (x1 + x2) / 2;
      const cy = sign * Math.sqrt(sq) * -dx + (y1 + y2) / 2;
      // Sweep 1 runs clockwise on screen (y down): the tangent is the radius turned a quarter clockwise.
      const tan = (p: [number, number]): [number, number] => unit(sweep ? [-(p[1] - cy), p[0] - cx] : [p[1] - cy, -(p[0] - cx)]);
      out.push({ kind: 'A', from: cur, to, r, t0: tan(cur), t1: tan(to) });
      cur = to;
    }
  }
  return out;
}

const hasNaN = (d: string) => /NaN|Infinity/.test(d);
const signedArea = (poly: [number, number][]) => poly.reduce((a, p, i) => a + (p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1]), 0) / 2;
/** Whether a polygon crosses itself (neighbouring edges and edges of no length excepted). */
function selfCrosses(poly: [number, number][]): boolean {
  const pts = poly.filter((p, i) => i === 0 || Math.hypot(p[0] - poly[i - 1][0], p[1] - poly[i - 1][1]) > 0.02);
  const n = pts.length;
  const orient = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n]];
      const o1 = orient(a, b, c);
      const o2 = orient(a, b, d);
      const o3 = orient(c, d, a);
      const o4 = orient(c, d, b);
      if (!(o1 * o2 < 0 && o3 * o4 < 0)) continue;
      // Where they cross: a crossing within 0.05px of an end is the paths' two-decimal rounding, not a fold.
      const t = o1 / (o1 - o2);
      const x: [number, number] = [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
      if ([a, b, c, d].every((p) => Math.hypot(p[0] - x[0], p[1] - x[1]) > 0.05)) return true;
    }
  return false;
}
/** The largest turn between one command's end and the next one's start, degrees, where both are long enough to judge. */
function worstKink(d: string): number {
  const cmds = commandsOf(d).filter((c) => Math.hypot(c.to[0] - c.from[0], c.to[1] - c.from[1]) > 0.3 && (c.kind === 'L' || (c.r ?? 0) >= 2));
  let worst = 0;
  for (let k = 0; k < cmds.length; k++) {
    const a = cmds[k];
    const b = cmds[(k + 1) % cmds.length];
    // Only where the two meet (a command dropped between them leaves a gap).
    if (Math.hypot(a.to[0] - b.from[0], a.to[1] - b.from[1]) > 0.05) continue;
    const dot = a.t1![0] * b.t0![0] + a.t1![1] * b.t0![1];
    worst = Math.max(worst, (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
  }
  return worst;
}

const tuneOf = (t: Partial<RingTune>): RingTune => ({ ...CAPTAIN, ...t });
/** The grid: every corner, gap and arrow step that changes the shape's kind, at four bands (320 box), and the smallest box. */
const GRID: RingTune[] = [];
for (const corner of [0, 3, 8, 12, 24])
  for (const gap of [0, 5, 16])
    for (const arrow of [0, 6, 16, 24]) {
      for (const band of [16, 32, 48, 72]) GRID.push(tuneOf({ corner, gap, arrow, band }));
      for (const band of [16, 48]) GRID.push(tuneOf({ size: 240, corner, gap, arrow, band }));
    }
const label = (t: RingTune) => `size ${t.size} band ${t.band} gap ${t.gap} arrow ${t.arrow} corner ${t.corner}`;

describe('every allowed corner, gap, arrow and band', () => {
  it('draws four closed segments with no NaN, an even gap along the arc at the outer, mid and inner radius, and no kink', () => {
    for (const t of GRID) {
      const g = ringGeomOf('full', t);
      for (let i = 0; i < 4; i++) {
        const d = segmentPath(g, i);
        expect(hasNaN(d), label(t)).toBe(false);
        expect(d.startsWith('M') && d.endsWith('Z'), label(t)).toBe(true);
        expect(signedArea(polygonOf(d, 12)), label(t)).toBeGreaterThan(0);
        if (t.corner > 0) expect(worstKink(d), `${label(t)} seg ${i}`).toBeLessThan(1.5);
        const gap = jointGap(g, i);
        for (const v of [gap.outer, gap.mid, gap.inner]) expect(Math.abs(v - g.gap), label(t)).toBeLessThan(0.05);
      }
    }
  });

  it('keeps every segment clean at every corner, gap, arrow and band', () => {
    for (const t of GRID) {
      const g = ringGeomOf('full', t);
      for (let i = 0; i < 4; i++) {
        const d = segmentPath(g, i);
        expect(hasNaN(d), label(t)).toBe(false);
        expect(selfCrosses(polygonOf(d, 12)), label(t)).toBe(false);
      }
    }
  });

  it('keeps the medium ring drawable at every setting', () => {
    for (const t of GRID) {
      const g = ringGeomOf('medium', t);
      expect(g.band).toBeGreaterThanOrEqual(6);
      expect(g.gap).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < 4; i++) expect(hasNaN(segmentPath(g, i)), label(t)).toBe(false);
    }
  });

  it('shrinks a corner before it distorts a shape: one radius per shape, never more than asked', () => {
    const g = ringGeomOf('full', tuneOf({ corner: 24 }));
    const radii = (d: string) => [...d.matchAll(/A([\d.]+) /g)].map((m) => +m[1]).filter((r) => r !== g.R && r !== g.r);
    expect(new Set(radii(segmentPath(g, 0)))).toEqual(new Set([24]));
    const short = radii(arrowPath(g, 0, 15));
    expect(new Set(short).size).toBe(1);
    expect(short[0]).toBeLessThan(24);
    expect(short[0]).toBeGreaterThan(8);
  });
});

describe('the medium ring follows the tune in proportion', () => {
  it('moves each field by its ratio to the Nov 10 full value (the band also by 320 / size)', () => {
    const g = ringGeomOf('medium', tuneOf({ size: 400, band: 60, gap: 10, arrow: 8, corner: 6 }));
    expect(g.box).toBe(112);
    expect(g.band).toBeCloseTo(19 * (60 / 48) * (320 / 400), 6);
    expect(g.gap).toBeCloseTo(6, 6);
    expect(g.depth).toBeCloseTo(3.25, 6);
    expect(g.corner).toBeCloseTo(3, 6);
  });

  it('draws the defaults in proportion: band 19, gap 2.4, straight ends, 4px corners', () => {
    const g = ringGeomOf('medium', CAPTAIN);
    expect([g.box, g.band, g.gap, g.depth, g.corner]).toEqual([112, 19, 2.4, 0, 4]);
    expect(segmentPath(g, 1).match(/A4 4/g)).toHaveLength(4);
  });

  it('keeps its floors: band 6 or more, gap 1 or more; straight ends with the defaults', () => {
    expect(ringGeomOf('medium', tuneOf({ size: 400, band: 16 })).band).toBe(6);
    expect(ringGeomOf('medium', tuneOf({ gap: 0 })).gap).toBe(1);
    expect(ringGeomOf('medium', CAPTAIN).depth).toBe(0);
  });
});

describe('the glyph’s step and the hub room', () => {
  it('takes the largest ramp step at or under the icon that leaves 4px to each band edge, else none', () => {
    expect(ringGlyphOf(24, 48)).toBe(24);
    expect(ringGlyphOf(20, 48)).toBe(20);
    expect(ringGlyphOf(24, 30)).toBe(20);
    expect(ringGlyphOf(24, 24)).toBe(16);
    expect(ringGlyphOf(16, 22)).toBe(0);
    expect(ringGeomOf('full', tuneOf({ icon: 24, band: 32 })).glyph).toBe(24);
    expect(ringGeomOf('full', tuneOf({ icon: 24, band: 16 })).glyph).toBe(0);
  });

  it('clamps the band so the hub keeps a 32px radius', () => {
    const g = ringGeomOf('full', tuneOf({ size: 240, band: 72 }));
    expect(g.band).toBe(72);
    expect(g.r).toBeGreaterThanOrEqual(32);
    for (const t of GRID) expect(ringGeomOf('full', t).r).toBeGreaterThanOrEqual(32);
    expect(hubRadius(g)).toBe(g.r);
  });

  it('lifts by the tune’s lift', () => {
    const [x, y] = selectMove(ringGeomOf('full', tuneOf({ lift: 8 })), 2);
    expect(Math.hypot(x, y)).toBeCloseTo(8, 6);
    expect(Math.hypot(...selectMove(ringGeomOf('full', tuneOf({ lift: 0 })), 2))).toBe(0);
  });
});

// ACC draws its five ADLC stages: `ringGeomOf(size, tune, 5)` gives each segment a fifth of the loop, with the same rules.
describe('five segments (ACC’s ADLC stages)', () => {
  const g5 = ringGeomOf('full', RING_TUNE_DEFAULTS, 5);
  const g4 = ringGeomOf('full', RING_TUNE_DEFAULTS);

  it('takes a count, a fifth each, and stays memoized per count', () => {
    expect(g4).toMatchObject({ count: 4, seg: 90 });
    expect(g5).toMatchObject({ count: 5, seg: 72 });
    const again = ringGeomOf('full', RING_TUNE_DEFAULTS, 5);
    expect(ringGeomOf('full', RING_TUNE_DEFAULTS, 5)).toBe(again);
    expect(again).toEqual(g5);
    expect(g5).not.toBe(g4);
    expect(g5.box).toBe(g4.box);
  });

  it('draws five closed segments with no NaN', () => {
    for (let i = 0; i < 5; i++) {
      const d = segmentPath(g5, i);
      expect(d).not.toMatch(/NaN/);
      expect(d.endsWith('Z')).toBe(true);
    }
  });

  it('rests glyphs and lifts by the fifth', () => {
    expect(glyphRestAngle(g5, 1)).toBeCloseTo(72 + 72 * g5.glyphAt + g5.shift, 6);
    const [x, y] = selectMove({ ...g5, selectOffset: 5 } as RingGeom, 0);
    expect(Math.hypot(x, y)).toBeCloseTo(5, 6);
    // Stage 0's mid-angle is 36°, not 45°.
    expect(Math.atan2(x, -y) * (180 / Math.PI)).toBeCloseTo(36, 6);
    expect(ringPointAt(g5, 5)).toEqual(ringPointAt(g5, 0).map((v) => expect.closeTo(v, 6)));
  });
});

describe('the hub link ([ring hub link])', () => {
  const g = ringGeomOf('full', RING_TUNE_DEFAULTS);
  const centre: [number, number] = [g.cx, g.cy];
  /** "Operate" in Headline M as the hub sizes it: about 94 × 28px, nudged 2px up. */
  const label = { w: 94, h: 28, dy: -2 };
  const gap = 6;

  it('runs each stage from its segment’s inner edge, on the line from the centre through its glyph, to the label', () => {
    for (let i = 0; i < g.count; i++) {
      const link = hubLinkOf(g, i, label, gap)!;
      expect(link.angle).toBeCloseTo(glyphAngle(g, i), 6);
      expect(dist(link.to, centre)).toBeCloseTo(g.r, 6);
      const glyph = polar(g, g.rm, glyphAngle(g, i));
      // Radial: the centre, both ends and the glyph's centre are on one line.
      for (const p of [link.from, link.to]) {
        const cross = (p[0] - g.cx) * (glyph[1] - g.cy) - (p[1] - g.cy) * (glyph[0] - g.cx);
        expect(Math.abs(cross)).toBeLessThan(1e-6);
      }
      expect(dist(link.from, centre)).toBeLessThan(dist(link.to, centre));
    }
  });

  it('starts `gap` px past the label’s box: through its top edge above the hub, its bottom edge below it', () => {
    for (let i = 0; i < g.count; i++) {
      const link = hubLinkOf(g, i, label, gap)!;
      const back = polar(g, dist(link.from, centre) - gap, link.angle);
      // A step `gap` back toward the centre lands on the box's top or bottom edge, inside its width.
      expect(Math.abs(back[1] - (g.cy + label.dy))).toBeCloseTo(label.h / 2, 6);
      expect(Math.abs(back[0] - g.cx)).toBeLessThanOrEqual(label.w / 2);
    }
  });

  it('leaves a tall label through its side, and draws nothing when the spoke would be under 12px', () => {
    const tall = { w: 40, h: 200 };
    const side = hubLinkOf(g, 0, tall, gap)!;
    const back = polar(g, dist(side.from, centre) - gap, side.angle);
    expect(Math.abs(back[0] - g.cx)).toBeCloseTo(tall.w / 2, 6);
    expect(Math.abs(back[1] - g.cy)).toBeLessThanOrEqual(tall.h / 2);
    expect(hubLinkOf(g, 0, { w: 2 * g.r, h: 2 * g.r }, gap)).toBeNull();
  });
});
