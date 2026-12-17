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

// The Fleet map's squares make room for the face, on damped springs: other
// squares adjust their position to make some space, and one that expands ripples through the others.
// The pure core on a fake clock, at the three square sizes the ladder had (16px / gap 4, 14px / gap 4, 12px / gap 3;
// `fitMapSquares` now picks any size from 8 to 20px, held to the same rules at the end of this file):
// the rest lens (room for the head, a fall-off whose gaps only widen away from the face at DPR 1, 1.5, 2 and 3, the rows
// beside the face, crisp offsets), the ripple's order, one soft settle, a leave that ends at exactly 0, a move to the next
// square, a fast sweep, no target past the first offset, the frame rate, a long frame, several faces at once, and a layout
// with no geometry (jsdom). A field that crowds two squares, re-tightens a gap far out, a bouncy spring or a loop that
// never rests fails here.
import { describe, expect, it } from 'vitest';
import { ACC_EASE_ENTER, ACC_EASE_STANDARD } from '../../../../ui/shared/motion.ts';
import { createFleetMapPhysics, cubicBezier, gridOf, lensOf, lensOffset, type FleetMapCell, type FleetMapFaceTween } from '../fleetMapPhysics.ts';
import { faceAreaOf, faceTweenMsOf, lensOffsetY, OMEGA, paintAtRest, TAU_MS, ZETA } from '../fleetMapPhysics.ts';
import { MAP_SQUARE_MAX, MAP_SQUARE_MIN, fitMapSquares, mapFaceHeadFor, mapFaceHeadOf, squareGapOf } from '../../../../platform/fleet/fleetMapModel.ts';

const TWEEN: FleetMapFaceTween = { inMs: 200, inEase: ACC_EASE_ENTER, outMs: 160, outEase: ACC_EASE_STANDARD };
const SIZES = [
  { name: '16px', size: 16, gap: 4, head: 24 },
  { name: '14px', size: 14, gap: 4, head: 24 },
  { name: '12px', size: 12, gap: 3, head: 20 },
] as const;
type Size = (typeof SIZES)[number];
const DPR = 2;

/** A map of `rows` rows of `cols` squares (the last row `last` long), in reading order, with each cell's row and column. */
function mapOf(sz: Size, rows = 5, cols = 41, last = cols) {
  const pitch = sz.size + sz.gap;
  const cells: (FleetMapCell & { r: number; c: number })[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < (r === rows - 1 ? last : cols); c++) cells.push({ x: 7 + c * pitch + pitch / 2, y: 3 + r * pitch + pitch / 2, r, c });
  const at = (r: number, c: number) => cells.findIndex((x) => x.r === r && x.c === c);
  return { cells, at, pitch };
}

/** Runs a script of faced cells on a clock stepping `hz` times a second; returns every frame's offsets. */
function run(
  sz: Size,
  script: { t: number; cell: number | null }[],
  { hz = 60, until = 1500, rows = 5, cols = 41, last = cols }: { hz?: number; until?: number; rows?: number; cols?: number; last?: number } = {},
) {
  const m = mapOf(sz, rows, cols, last);
  const p = createFleetMapPhysics(TWEEN);
  p.setLayout(m.cells, { size: sz.size, gap: sz.gap, head: sz.head, dpr: DPR });
  const frames: { t: number; x: Float64Array; moving: boolean }[] = [];
  const times = new Set<number>();
  for (let k = 0; k * (1000 / hz) <= until; k++) times.add(Math.round(k * (1000 / hz) * 1000) / 1000);
  for (const s of script) times.add(s.t);
  let si = 0;
  for (const t of [...times].sort((a, b) => a - b)) {
    while (si < script.length && script[si].t <= t) p.face(script[si].cell, script[si++].t);
    p.tick(t);
    frames.push({ t, x: Float64Array.from(p.offsets()), moving: p.moving() });
  }
  return { ...m, p, frames, frameAt: (t: number) => frames.reduce((b, f) => (Math.abs(f.t - t) < Math.abs(b.t - t) ? f : b)) };
}

/** The face's own growth, as `MapFace` draws it (framer: always from where it is). */
function faceGrowth(script: { t: number; cell: number | null }[], tween: FleetMapFaceTween = TWEEN) {
  const enter = cubicBezier(tween.inEase);
  const exit = cubicBezier(tween.outEase);
  const legs = new Map<number, { t0: number; from: number; to: number }[]>();
  const at = (i: number, t: number) => {
    const ls = legs.get(i) ?? [];
    for (let k = ls.length - 1; k >= 0; k--) {
      const l = ls[k];
      if (t < l.t0) continue;
      const p = Math.min(1, (t - l.t0) / (l.to ? tween.inMs : tween.outMs));
      return l.from + (l.to - l.from) * (l.to ? enter(p) : exit(p));
    }
    return 0;
  };
  let faced: number | null = null;
  for (const s of script) {
    if (faced !== null) legs.get(faced)!.push({ t0: s.t, from: at(faced, s.t), to: 0 });
    faced = s.cell;
    if (faced !== null) {
      if (!legs.has(faced)) legs.set(faced, []);
      legs.get(faced)!.push({ t0: s.t, from: at(faced, s.t), to: 1 });
    }
  }
  return at;
}

describe('the rest lens', () => {
  for (const sz of SIZES) {
    const lens = lensOf({ ...sz, dpr: DPR });
    const row = Array.from({ length: 16 }, (_, k) => lensOffset(lens, k + 1, 0));

    it(`${sz.name}: the row neighbours give way by half the head over the square, so the head clears them by the grid gap`, () => {
      expect(lens.u1).toBe((sz.head - sz.size) / 2);
      const pitch = sz.size + sz.gap;
      expect(pitch + lensOffset(lens, 1, 0) - sz.head / 2 - sz.size / 2).toBe(sz.gap);
      expect(pitch + -lensOffset(lens, -1, 0) - sz.head / 2 - sz.size / 2).toBe(sz.gap);
    });

    it(`${sz.name}: falls monotonically along the row, keeps 65% of every gap, reaches 6 or 7 squares at DPR 2, and mirrors left`, () => {
      for (let k = 1; k < row.length; k++) {
        expect(row[k]).toBeLessThanOrEqual(row[k - 1]);
        expect(sz.gap - (row[k - 1] - row[k])).toBeGreaterThanOrEqual(0.65 * sz.gap);
      }
      expect(row.findIndex((a) => a === 0)).toBe(sz.size === 16 ? 6 : 7);
      for (let k = 1; k <= 12; k++) expect(lensOffset(lens, -k, 0) + lensOffset(lens, k, 0)).toBe(0);
    });

    it(`${sz.name}: the rows beside the face start at about half the row's offset and carry 35 to 55% at 2 and 3 columns; two rows away a fifth; the face's column none`, () => {
      for (const dr of [-1, 1]) {
        const first = lensOffset(lens, 1, dr) / lensOffset(lens, 1, 0);
        expect(first).toBeGreaterThanOrEqual(0.4);
        expect(first).toBeLessThanOrEqual(0.55);
        for (const dc of [2, 3]) {
          const share = lensOffset(lens, dc, dr) / lensOffset(lens, dc, 0);
          expect(share, `dc ${dc}`).toBeGreaterThanOrEqual(0.35);
          expect(share, `dc ${dc}`).toBeLessThanOrEqual(0.55);
        }
      }
      const two = lensOffset(lens, 1, 2) / lensOffset(lens, 1, 0);
      expect(two).toBeGreaterThanOrEqual(0.15);
      expect(two).toBeLessThanOrEqual(0.3);
      // A row further out never reaches farther than the row nearer the face, nor moves a square more.
      for (let dr = 1; dr <= 4; dr++) for (let dc = 1; dc <= 12; dc++) expect(lensOffset(lens, dc, dr)).toBeLessThanOrEqual(lensOffset(lens, dc, dr - 1));
      for (let dr = -4; dr <= 4; dr++) expect(lensOffset(lens, 0, dr)).toBe(0);
    });
  }

  // Each offset rounded on its own let a gap tighten again far out (Enterprise at DPR 1
  // `2 2 3 2 3 3 3 3 2 3`), so the steps are ordered largest first, so away from the face the gaps only widen.
  it('widens the gaps away from the face, never tightening again, in rows 0 to 3, at DPR 1, 1.5, 2 and 3, at every size', () => {
    for (const sz of SIZES) {
      for (const dpr of [1, 1.5, 2, 3]) {
        const lens = lensOf({ ...sz, dpr });
        for (let dr = 0; dr <= 3; dr++) {
          const gaps = Array.from({ length: 20 }, (_, k) => sz.gap - (lensOffset(lens, k + 1, dr) - lensOffset(lens, k + 2, dr)));
          for (let k = 1; k < gaps.length; k++) expect(gaps[k], `${sz.name} DPR ${dpr} row ${dr}: gap ${k + 1} after ${gaps.slice(0, k + 1).join(' ')}`).toBeGreaterThanOrEqual(gaps[k - 1] - 1e-9);
          expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.65 * sz.gap);
          for (let dc = -14; dc <= 14; dc++) {
            const device = lensOffset(lens, dc, dr) * dpr;
            expect(Math.abs(device - Math.round(device)), `${sz.name} DPR ${dpr} (${dc}, ${dr})`).toBeLessThan(1e-9);
          }
        }
        // The head clears its row neighbours by the grid gap, within half a device pixel.
        expect(Math.abs(lensOffset(lens, 1, 0) - lens.u1)).toBeLessThanOrEqual(0.5 / dpr + 1e-9);
      }
    }
  });

  it('builds the face row the brief names: 14px 5 4 3 2 1.5 1 0.5 (DPR 2), 5 4 3 2 1 (DPR 1); 12px 4 3 2.5 2 1.5 1 0.5; 16px 4 3 2 1.5 1 0.5', () => {
    const rowOf = (sz: Size, dpr: number) => {
      const lens = lensOf({ ...sz, dpr });
      const out: number[] = [];
      for (let dc = 1; lensOffset(lens, dc, 0) !== 0; dc++) out.push(lensOffset(lens, dc, 0));
      return out;
    };
    expect(rowOf(SIZES[1], 2)).toEqual([5, 4, 3, 2, 1.5, 1, 0.5]);
    expect(rowOf(SIZES[1], 1)).toEqual([5, 4, 3, 2, 1]);
    expect(rowOf(SIZES[2], 2)).toEqual([4, 3, 2.5, 2, 1.5, 1, 0.5]);
    expect(rowOf(SIZES[0], 2)).toEqual([4, 3, 2, 1.5, 1, 0.5]);
  });

  it('finds rows and columns from measured homes, never the DOM order: a row’s last square is not next to the next row’s first', () => {
    const sz = SIZES[1];
    const m = mapOf(sz, 3, 20, 7);
    const g = gridOf(m.cells, m.pitch);
    expect(g.inert).toBe(false);
    m.cells.forEach((c, i) => {
      expect(g.row[i]).toBe(c.r);
      expect(g.col[i]).toBe(c.c);
    });
    const r = run(sz, [{ t: 0, cell: m.at(0, 19) }], { rows: 3, cols: 20, last: 7, until: 900 });
    const rest = r.frames[r.frames.length - 1].x;
    // The first square of row 1 is 19 columns away from the face at the end of row 0.
    expect(rest[r.at(1, 0)]).toBe(0);
    // The square under the face's left neighbour gives way to the left.
    expect(rest[r.at(1, 18)]).toBeLessThan(0);
    // Squares at a row's end are free: the face's left neighbours give way; nothing on the right exists.
    expect(rest[r.at(0, 18)]).toBe(-lensOffset(lensOf({ ...sz, dpr: DPR }), 1, 0));
  });
});

describe('the springs and the ripple', () => {
  for (const sz of SIZES) {
    const lens = lensOf({ ...sz, dpr: DPR });

    it(`${sz.name}: a hover settles on the lens exactly, then stops; the ripple leaves the face at 20 to 45ms a column, out to the lens's last column`, () => {
      const m = mapOf(sz);
      const face = m.at(2, 20);
      const r = run(sz, [{ t: 100, cell: face }], { hz: 60, until: 1200 });
      const end = r.frames[r.frames.length - 1];
      expect(end.moving).toBe(false);
      r.cells.forEach((c, j) => expect(end.x[j]).toBe(j === face ? 0 : lensOffset(lens, c.c - 20, c.r - 2)));
      // When each column of the face's row reaches half its rest offset (linear between frames).
      const half = (dc: number) => {
        const j = r.at(2, 20 + dc);
        const rest = lensOffset(lens, dc, 0);
        let prev = r.frames[0];
        for (const f of r.frames) {
          if (f.x[j] >= rest / 2) return prev.t + ((rest / 2 - prev.x[j]) / (f.x[j] - prev.x[j])) * (f.t - prev.t) - 100;
          prev = f;
        }
        return Infinity;
      };
      const reach = Array.from({ length: 12 }, (_, k) => k + 1).filter((dc) => lensOffset(lens, dc, 0) !== 0);
      expect(reach.length).toBeGreaterThanOrEqual(6);
      const times = reach.map(half);
      expect(times[0]).toBeLessThan(90);
      for (let k = 1; k < times.length; k++) expect(times[k]).toBeGreaterThan(times[k - 1]);
      for (let k = 2; k < times.length; k++) {
        expect(times[k] - times[k - 1], `column ${k + 1}`).toBeGreaterThanOrEqual(20);
        expect(times[k] - times[k - 1], `column ${k + 1}`).toBeLessThanOrEqual(45);
      }
    });

    it(`${sz.name}: every square is within 0.25px of rest 450ms after the face appears, over by at most 8% and 0.4px, once`, () => {
      const m = mapOf(sz);
      const face = m.at(2, 20);
      const r = run(sz, [{ t: 100, cell: face }], { hz: 120, until: 1200 });
      const rest = r.frames[r.frames.length - 1].x;
      for (const f of r.frames) if (f.t >= 550) for (let j = 0; j < rest.length; j++) expect(Math.abs(f.x[j] - rest[j])).toBeLessThanOrEqual(0.25);
      for (let j = 0; j < rest.length; j++) {
        if (rest[j] === 0) continue;
        const s = Math.sign(rest[j]);
        const path = r.frames.map((f) => f.x[j] * s);
        const peak = Math.max(...path);
        expect(peak - Math.abs(rest[j])).toBeLessThanOrEqual(Math.min(0.4, 0.08 * Math.abs(rest[j])) + 1e-9);
        // Once over: after the peak, the square only comes back to rest, it never swings out again past 0.02px.
        const k = path.indexOf(peak);
        for (let i = k + 1; i < path.length; i++) expect(path[i]).toBeLessThanOrEqual(path[i - 1] + 0.02);
      }
    });

    it(`${sz.name}: the leave brings every square home within 450ms, ends at exactly 0 and reports rest`, () => {
      const m = mapOf(sz);
      const r = run(sz, [{ t: 100, cell: m.at(2, 20) }, { t: 900, cell: null }], { hz: 60, until: 1800 });
      for (const f of r.frames) if (f.t >= 1350) for (const v of f.x) expect(Math.abs(v)).toBeLessThanOrEqual(0.25);
      const end = r.frames[r.frames.length - 1];
      expect(end.moving).toBe(false);
      expect([...end.x].every((v) => v === 0)).toBe(true);
      // And the loop had stopped well before the end.
      expect(r.frames.find((f) => f.t > 900 && !f.moving)!.t).toBeLessThan(1500);
    });

    it(`${sz.name}: a move to the next square moves nothing more than 2px a frame, keeps the head 0.5px clear, and centres the new face`, () => {
      const m = mapOf(sz);
      const a = m.at(2, 20);
      const b = m.at(2, 21);
      const script = [{ t: 100, cell: a }, { t: 900, cell: b }];
      const r = run(sz, script, { hz: 60, until: 1800 });
      const grow = faceGrowth(script);
      for (let k = 1; k < r.frames.length; k++) for (let j = 0; j < r.cells.length; j++) expect(Math.abs(r.frames[k].x[j] - r.frames[k - 1].x[j])).toBeLessThanOrEqual(2);
      const end = r.frames[r.frames.length - 1];
      expect(end.x[b]).toBe(0);
      expect(end.x[a]).toBe(-lens.u1);
      expect(end.x[m.at(2, 22)]).toBe(lens.u1);
      // The head (the square's width plus u1 a side as it grows) against its plain row neighbours, on every frame.
      for (const f of r.frames) {
        for (const i of [a, b]) {
          const R = grow(i, f.t);
          if (R <= 0.02) continue;
          for (const s of [-1, 1]) {
            const nb = m.at(2, m.cells[i].c + s);
            if (grow(nb, f.t) > 0.02) continue;
            expect(m.pitch + s * (f.x[nb] - f.x[i]) - sz.size - lens.u1 * R, `${f.t}ms`).toBeGreaterThanOrEqual(0.5);
          }
        }
      }
    });

    it(`${sz.name}: a sweep of 16 squares in 320ms keeps every offset under 1.4 × u1, two plain squares 1px apart, a face off a plain square`, () => {
      const m = mapOf(sz);
      const script = [...Array.from({ length: 17 }, (_, k) => ({ t: 100 + 20 * k, cell: m.at(2, 12 + k) })), { t: 1000, cell: null }];
      const r = run(sz, script, { hz: 60, until: 2000 });
      const grow = faceGrowth(script);
      let overlapFrames = 0;
      for (const f of r.frames) {
        for (const v of f.x) expect(Math.abs(v)).toBeLessThan(1.4 * lens.u1);
        let overlap = false;
        for (let c = 0; c < 40; c++) {
          const i = m.at(2, c);
          const j = m.at(2, c + 1);
          const gi = grow(i, f.t);
          const gj = grow(j, f.t);
          const gap = m.pitch + f.x[j] - f.x[i] - sz.size - lens.u1 * (gi + gj);
          if (gi <= 0.02 && gj <= 0.02) expect(gap, `${f.t}ms, columns ${c}–${c + 1}`).toBeGreaterThanOrEqual(1);
          // A face against a plain square (two faces side by side overlap by design: the newer one is lifted over the older).
          else if (gi <= 0.02 !== gj <= 0.02 && gap < 0) {
            expect(gap).toBeGreaterThanOrEqual(-2.5);
            overlap = true;
          }
        }
        if (overlap) overlapFrames += 1;
      }
      expect(overlapFrames).toBeLessThanOrEqual(4);
      const end = r.frames[r.frames.length - 1];
      expect(end.moving).toBe(false);
      expect([...end.x].every((v) => v === 0)).toBe(true);
    });
  }

  it('moves the same at 30, 60 and 120Hz', () => {
    const sz = SIZES[1];
    const m = mapOf(sz);
    const script = [{ t: 100, cell: m.at(2, 20) }, { t: 500, cell: m.at(2, 21) }, { t: 800, cell: null }];
    const runs = [30, 60, 120].map((hz) => run(sz, script, { hz, until: 1400 }));
    for (const t of [200, 300, 400, 600, 700, 900, 1000]) {
      const [a, b, c] = runs.map((r) => r.frames.find((f) => f.t === t) ?? r.frameAt(t));
      // Every run steps at these times (they are in each clock's frames or near them): compare where all three have a frame.
      if (a.t !== t || b.t !== t || c.t !== t) continue;
      for (let j = 0; j < a.x.length; j++) {
        expect(Math.abs(a.x[j] - c.x[j])).toBeLessThan(0.02);
        expect(Math.abs(b.x[j] - c.x[j])).toBeLessThan(0.02);
      }
    }
  });

  it('takes two or more faces at once: no NaN, every offset bounded, and it settles on the last face’s lens', () => {
    const sz = SIZES[2];
    const lens = lensOf({ ...sz, dpr: DPR });
    const m = mapOf(sz);
    // Far apart, then back near the first, faster than either face can finish.
    const script = [
      { t: 100, cell: m.at(1, 5) },
      { t: 130, cell: m.at(3, 30) },
      { t: 150, cell: m.at(1, 7) },
      { t: 170, cell: m.at(2, 8) },
    ];
    const r = run(sz, script, { hz: 60, until: 1500 });
    for (const f of r.frames) for (const v of f.x) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(1.4 * lens.u1);
    }
    const end = r.frames[r.frames.length - 1];
    expect(end.moving).toBe(false);
    r.cells.forEach((c, j) => expect(end.x[j]).toBe(j === m.at(2, 8) ? 0 : lensOffset(lens, c.c - 8, c.r - 2)));
  });

  it('arrives at rest at once on a new layout under a face', () => {
    const sz = SIZES[1];
    const lens = lensOf({ ...sz, dpr: DPR });
    const m = mapOf(sz);
    const p = createFleetMapPhysics(TWEEN);
    p.setLayout(m.cells, { ...sz, dpr: DPR });
    p.face(m.at(2, 20), 0, true);
    expect(p.moving()).toBe(false);
    expect(p.offsets()[m.at(2, 21)]).toBe(lens.u1);
    expect(p.offsets()[m.at(1, 19)]).toBe(lensOffset(lens, -1, -1));
  });

  it('takes a long frame (a background tab) up from where the springs were: 100ms of motion, not 5s, so the squares are still on their way', () => {
    const sz = SIZES[1];
    const lens = lensOf({ ...sz, dpr: DPR });
    const m = mapOf(sz);
    const p = createFleetMapPhysics(TWEEN);
    p.setLayout(m.cells, { ...sz, dpr: DPR });
    p.face(m.at(2, 20), 0);
    p.tick(16);
    const before = Float64Array.from(p.offsets());
    p.tick(5016);
    const after = Float64Array.from(p.offsets());
    expect(p.moving()).toBe(true);
    const nb = m.at(2, 21);
    // The first neighbour moved on, but 100ms of a spring leaves it short of rest (5s would have settled it exactly).
    expect(after[nb]).toBeGreaterThan(before[nb]);
    expect(Math.abs(after[nb] - lens.u1)).toBeGreaterThan(0.05);
    for (const v of after) expect(Number.isFinite(v)).toBe(true);
    // It then settles in the frames that follow, as any hover does.
    for (let t = 5032; t < 6000; t += 16) p.tick(t);
    expect(p.moving()).toBe(false);
    expect(p.offsets()[nb]).toBe(lens.u1);
  });

  it('never moves a square much past the first offset: the newest face takes over, so no level-off guard is needed (any script)', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (const sz of SIZES) {
      for (const dpr of [1, 1.5, 2]) {
        const lens = lensOf({ ...sz, dpr });
        const top = lensOffset(lens, 1, 0);
        const m = mapOf(sz);
        let most = 0;
        for (let trial = 0; trial < 20; trial++) {
          const p = createFleetMapPhysics(TWEEN);
          p.setLayout(m.cells, { ...sz, dpr });
          let t = 0;
          let cur = Math.floor(rnd() * m.cells.length);
          for (let k = 0; k < 24; k++) {
            const step = rnd();
            cur = Math.max(0, Math.min(m.cells.length - 1, step < 0.6 ? cur + (rnd() < 0.5 ? -1 : 1) : step < 0.85 ? cur + (rnd() < 0.5 ? -41 : 41) : Math.floor(rnd() * m.cells.length)));
            p.face(rnd() < 0.08 ? null : cur, t);
            const dt = 4 + rnd() * 100;
            for (let u = 8; u <= dt; u += 8) {
              p.tick(t + u);
              for (const v of p.offsets()) most = Math.max(most, Math.abs(v));
            }
            t += dt;
          }
        }
        // A target never passes `top`; a spring with ζ 0.7 tracking it stays within 10% of it.
        expect(most, `${sz.name} DPR ${dpr}`).toBeLessThanOrEqual(1.1 * top);
      }
    }
  });

  it('is inert on a layout with no geometry (jsdom: every home in one place, or no pitch): no motion, no NaN', () => {
    const sz = SIZES[1];
    for (const [cells, geometry] of [
      [Array.from({ length: 30 }, () => ({ x: 0, y: 0 })), { ...sz, dpr: 1 }],
      [Array.from({ length: 30 }, (_, i) => ({ x: i * 18, y: 0 })), { size: 0, gap: 0, head: 24, dpr: 1 }],
      [[], { ...sz, dpr: 2 }],
    ] as const) {
      const p = createFleetMapPhysics(TWEEN);
      p.setLayout(cells, geometry);
      expect(p.inert()).toBe(true);
      p.face(cells.length ? 3 : null, 0);
      expect(p.moving()).toBe(false);
      for (let t = 0; t < 500; t += 16) p.tick(t);
      expect([...p.offsets()].every((v) => v === 0)).toBe(true);
    }
  });
});

// ── Map face size: heads of 20 to 56px on the three square sizes, at DPR 1, 1.5, 2 and 3. A head 1px or more taller than the
// square makes room above and below too; a large push stays local and calm; the page asks which square is painted under
// a point. The original lens is frozen below, so today's heads are checked against it bit for bit.

const FACE_SIZES = [
  { name: '16/4', size: 16, gap: 4, auto: 24 },
  { name: '14/4', size: 14, gap: 4, auto: 24 },
  { name: '12/3', size: 12, gap: 3, auto: 20 },
] as const;
interface FaceSize {
  name: string;
  size: number;
  gap: number;
  auto: number;
}
const HEADS = [20, 24, 28, 32, 40, 48, 56] as const;
const RATIOS = [1, 1.5, 2, 3] as const;
/** The head's height, `AGENT_HEAD` 28 × 17. */
const headHOf = (head: number) => (head * 17) / 28;
/** The clear space the page asks for: the gap, or the face's halo (`head / 14`) where wider. */
const clearOf = (fs: FaceSize, head: number) => Math.max(fs.gap, head / 14);
const geometryOf = (fs: FaceSize, head: number, dpr: number, tall = true) => ({ size: fs.size, gap: fs.gap, head, ...(tall ? { headH: headHOf(head), clear: clearOf(fs, head) } : {}), dpr });
/** The face's tween by head, on today's curves (`faceTweenMsOf`). */
const tweenOf = (head: number): FleetMapFaceTween => ({ ...TWEEN, ...faceTweenMsOf(head) });

/** The original lens, frozen: the offset `dc` columns and `dr` rows from the face. */
function todayOffsetOf(size: number, gap: number, head: number, dpr: number) {
  const u1 = Math.max(0, (head - size) / 2);
  const rho = u1 > 0 ? Math.max(0.7, 1 - (0.3 * gap) / u1) : 0;
  const rowOf = (first: number) => {
    const a1 = Math.round(first * dpr);
    if (!(a1 > 0)) return [];
    const raw = [a1];
    for (let k = 1; k < 64 && raw[k - 1] > 0; k++) raw.push(Math.round(first * Math.pow(rho, k) * dpr));
    if (raw[raw.length - 1] !== 0) raw.push(0);
    const steps = raw
      .slice(1)
      .map((a, k) => raw[k] - a)
      .filter((d) => d > 0)
      .sort((x, y) => y - x);
    const row = [0, a1];
    for (const d of steps) row.push(row[row.length - 1] - d);
    return row;
  };
  const rows: number[][] = [];
  for (let dr = 0; dr < 64 && u1 > 0; dr++) {
    const row = rowOf(u1 * Math.pow(0.47, dr));
    if (!row.length) break;
    rows.push(row);
  }
  return (dc: number, dr: number) => {
    const a = dc === 0 ? 0 : (rows[Math.abs(dr)]?.[Math.abs(dc)] ?? 0);
    return a === 0 ? 0 : (Math.sign(dc) * a) / dpr;
  };
}

/** The rest field around a face at (0, 0), as far as `C` columns and `R` rows: each square's offsets and paint centre. */
function restFieldOf(fs: FaceSize, head: number, dpr: number, tall = true) {
  const lens = lensOf(geometryOf(fs, head, dpr, tall));
  const pitch = fs.size + fs.gap;
  const ox = (dc: number, dr: number) => (dc === 0 && dr === 0 ? 0 : lensOffset(lens, dc, dr));
  const oy = (dc: number, dr: number) => (dc === 0 && dr === 0 ? 0 : lensOffsetY(lens, dc, dr));
  return { lens, pitch, ox, oy, x: (dc: number, dr: number) => dc * pitch + ox(dc, dr), y: (dc: number, dr: number) => dr * pitch + oy(dc, dr) };
}
const C = 24;
const R = 12;
/** The clear space between two squares of side `s` centred at (ax, ay) and (bx, by): negative when they overlap. */
const squareGap = (s: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = Math.abs(ax - bx) - s;
  const dy = Math.abs(ay - by) - s;
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
};
/** The clear space between the head's pill (`W × H`, `rx = H / 2`, centred at 0) and a square of side `s` at (x, y). */
const pillGap = (W: number, H: number, s: number, x: number, y: number) =>
  Math.hypot(Math.max(0, Math.abs(x) - s / 2 - Math.max(0, W / 2 - H / 2)), Math.max(0, Math.abs(y) - s / 2)) - H / 2;
const isAuto = (fs: FaceSize, head: number) => head === fs.auto;

describe('the face size: the rest field (`[map face size]`)', () => {
  it('R0: today’s heads, with no height or with their real one, keep round 2’s lens bit for bit at every ratio, and nothing moves up or down', () => {
    for (const fs of FACE_SIZES) {
      for (const dpr of RATIOS) {
        const today = todayOffsetOf(fs.size, fs.gap, fs.auto, dpr);
        for (const tall of [false, true]) {
          const f = restFieldOf(fs, fs.auto, dpr, tall);
          expect(f.lens.u1y, `${fs.name} DPR ${dpr}`).toBe(0);
          const odd: string[] = [];
          for (let dr = -R; dr <= R; dr++) for (let dc = -C; dc <= C; dc++) if (f.ox(dc, dr) !== today(dc, dr) || f.oy(dc, dr) !== 0) odd.push(`(${dc}, ${dr})`);
          expect(odd, `${fs.name} DPR ${dpr} ${tall ? 'with' : 'without'} a height`).toEqual([]);
        }
      }
    }
    // 24px over 14px squares is 0.57px taller than the square: under half a px a side counts as none.
    expect(lensOf({ size: 14, gap: 4, head: 24, headH: headHOf(24), dpr: 2 }).cols).toEqual([]);
    expect(lensOf({ size: 12, gap: 3, head: 20, headH: headHOf(20), dpr: 2 }).cols).toEqual([]);
  });

  it('R1: the head’s pill clears every painted square by the gap, less half a px at most; its row neighbours by the gap exactly, and the squares straight above and below by the gap within half a device px', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const H = headHOf(head);
          const s = fs.size;
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          let least = Infinity;
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc <= C; dc++) if (dc !== 0 || dr !== 0) least = Math.min(least, pillGap(head, H, s, f.x(dc, dr), f.y(dc, dr)));
          const clear = clearOf(fs, head);
          expect(least, at).toBeGreaterThanOrEqual(clear - 0.5 - 1e-9);
          // Exactly the gap where `u1` is a whole device pixel (today's rule: within half of one).
          // The clear space exactly where it is a whole device pixel past the gap's (today's rule: within half of one); a
          // halo wider than the gap rounds up, never shaving: within one device pixel over.
          for (const sgn of [-1, 1]) {
            const room = sgn * f.x(sgn, 0) - s / 2 - head / 2;
            if (clear > fs.gap) expect(room - clear, at).toBeGreaterThanOrEqual(-1e-9);
            expect(Math.abs(room - clear), at).toBeLessThanOrEqual(clear > fs.gap ? 1 / dpr : Number.isInteger(((head - s) / 2) * dpr) ? 0 : 0.5 / dpr + 1e-9);
          }
          if (H - s >= 1 - 1e-9)
            for (const sgn of [-1, 1]) expect(Math.abs(sgn * f.y(0, sgn) - s / 2 - H / 2 - clear), at).toBeLessThanOrEqual(0.5 / dpr + 1e-9);
        }
      }
    }
  });

  it('R2: every rest offset is a whole device pixel on both axes, and the gaps only widen away from the face, along every row and every column', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const odd: string[] = [];
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc <= C; dc++)
              for (const o of [f.ox(dc, dr), f.oy(dc, dr)]) if (Math.abs(o * dpr - Math.round(o * dpr)) >= 1e-9) odd.push(`off the device grid (${dc}, ${dr})`);
          for (let dr = 0; dr <= R; dr++) {
            // From the row's peak (a row beside a larger head climbs to its share first, its gaps
            // there the gap + 2.5px at most); at today's heads every row peaks at column 1.
            let peak = 1;
            for (let dc = 2; dc < C; dc++) if (f.ox(dc, dr) > f.ox(peak, dr)) peak = dc;
            let prev = -Infinity;
            for (let dc = peak; dc < C; dc++) {
              const gap = f.x(dc + 1, dr) - f.x(dc, dr) - fs.size;
              if (gap < prev - 1e-9) odd.push(`row ${dr}: ${prev} then ${gap} at column ${dc + 1}`);
              prev = gap;
            }
          }
          for (let dc = 0; dc <= C; dc++) {
            let prev = -Infinity;
            for (let dr = 1; dr < R; dr++) {
              const gap = f.y(dc, dr + 1) - f.y(dc, dr) - fs.size;
              if (gap < prev - 1e-9) odd.push(`column ${dc}: ${prev} then ${gap} at row ${dr + 1}`);
              prev = gap;
            }
          }
          expect(odd, at).toEqual([]);
        }
      }
    }
  });

  it('R3: no two squares crowd: neighbours (and any two squares within two cells) keep a third of the gap and at least 1px; today’s heads two thirds', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const floor = isAuto(fs, head) ? (2 / 3) * fs.gap : Math.max(fs.gap / 3, 1);
          let least = Infinity;
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc <= C; dc++) {
              if (dc === 0 && dr === 0) continue;
              for (let er = 0; er <= 2; er++)
                for (let ec = -2; ec <= 2; ec++) {
                  const [c2, r2] = [dc + ec, dr + er];
                  if ((er === 0 && ec <= 0) || (c2 === 0 && r2 === 0) || Math.abs(c2) > C || r2 > R) continue;
                  least = Math.min(least, squareGap(fs.size, f.x(dc, dr), f.y(dc, dr), f.x(c2, r2), f.y(c2, r2)));
                }
            }
          expect(least, `${fs.name} ${head}px DPR ${dpr}`).toBeGreaterThanOrEqual(floor - 1e-9);
        }
      }
    }
  });

  it('R4: the lens stays local: at most 16 columns and 8 rows each way at every head and ratio', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          let cols = 0;
          let rows = 0;
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc <= C; dc++)
              if (f.ox(dc, dr) !== 0 || f.oy(dc, dr) !== 0) {
                cols = Math.max(cols, Math.abs(dc));
                rows = Math.max(rows, Math.abs(dr));
              }
          expect(cols, `${fs.name} ${head}px DPR ${dpr}`).toBeLessThanOrEqual(16);
          expect(rows, `${fs.name} ${head}px DPR ${dpr}`).toBeLessThanOrEqual(8);
        }
      }
    }
  });

  it('R5: no holes: away from the face’s room, no gap between neighbours is wider than today’s widest (the gap + 2.5px, on the device grid); the squares over and under a tall head stay together', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const widest = fs.gap + Math.ceil(2.5 * dpr - 1e-9) / dpr;
          const lift = f.lens.u1y;
          const odd: string[] = [];
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc < C; dc++) {
              if (dr === 0 && (dc === 0 || dc === -1)) continue;
              const gap = f.x(dc + 1, dr) - f.x(dc, dr) - fs.size;
              if (gap > widest + 1e-9) odd.push(`row ${dr}, columns ${dc}–${dc + 1}: ${gap}`);
              // The squares over and under a tall head stay together: no gap among the lifted ones under the grid's floor.
              if (dr !== 0 && lift > 0 && (f.oy(dc, dr) !== 0 || f.oy(dc + 1, dr) !== 0) && gap < Math.max(fs.gap / 3, 1) - 1e-9) odd.push(`lifted row ${dr}, columns ${dc}–${dc + 1}: ${gap}`);
            }
          for (let dc = -C; dc <= C; dc++)
            for (let dr = -R; dr < R; dr++) {
              const gap = f.y(dc, dr + 1) - f.y(dc, dr) - fs.size;
              if (dr !== 0 && dr !== -1 && gap > widest + 1e-9) odd.push(`column ${dc}, rows ${dr}–${dr + 1}: ${gap}`);
            }
          expect(odd, at).toEqual([]);
        }
      }
    }
  });

  it('R6: a lifted row bends smoothly: the full lift over the pill’s straight top, down to 0 within a few columns, never half a square between row neighbours; nor sideways between the rows a tall head reaches', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const s = fs.size;
          let bend = 0;
          let shear = 0;
          for (let dr = -R; dr <= R; dr++) for (let dc = -C; dc < C; dc++) bend = Math.max(bend, Math.abs(f.y(dc + 1, dr) - f.y(dc, dr)));
          for (let dc = -C; dc <= C; dc++) for (let dr = 1; dr < R; dr++) for (const sgn of [-1, 1]) shear = Math.max(shear, Math.abs(f.x(dc, sgn * (dr + 1)) - f.x(dc, sgn * dr)));
          expect(bend, `${at}: vertically between row neighbours`).toBeLessThanOrEqual(s / 2 + 1e-9);
          expect(shear, `${at}: sideways between the rows beside`).toBeLessThanOrEqual(s / 2 + 1e-9);
          const lift = f.lens.u1y;
          if (lift === 0) continue;
          const flat = head / 2 - headHOf(head) / 2;
          let full = 0;
          let last = 0;
          for (let dc = 0; dc <= C; dc++) {
            if (dc * f.pitch + f.ox(dc, -1) - s / 2 <= flat) {
              expect(f.oy(dc, -1), `${at} column ${dc}`).toBe(-lift);
              full = dc;
            }
            if (f.oy(dc, -1) !== 0) last = dc;
          }
          // A few columns: 6 at most (a 56px head over 12px squares at DPR 3, whose lifted squares also slide out).
          expect(last - full, at).toBeLessThanOrEqual(6);
        }
      }
    }
  });

  it('R7: left and right mirror, up and down mirror; the face’s column never moves sideways, its row never up or down', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of RATIOS) {
          const f = restFieldOf(fs, head, dpr);
          const odd: string[] = [];
          for (let dr = -R; dr <= R; dr++)
            for (let dc = -C; dc <= C; dc++)
              if (f.ox(-dc, dr) !== -f.ox(dc, dr) || f.ox(dc, -dr) !== f.ox(dc, dr) || f.oy(dc, -dr) !== -f.oy(dc, dr) || f.oy(-dc, dr) !== f.oy(dc, dr)) odd.push(`(${dc}, ${dr})`);
          for (let k = -R; k <= R; k++) if (f.ox(0, k) !== 0 || f.oy(k, 0) !== 0) odd.push(`axis ${k}`);
          expect(odd, `${fs.name} ${head}px DPR ${dpr}`).toEqual([]);
        }
      }
    }
  });
});

/** A map of `rows` × `cols` squares, the face in the middle, on a clock stepping `hz` times a second, with every frame's offsets. */
function runFace(fs: FaceSize, head: number, script: { t: number; cell: [number, number] | null }[], { dpr = 2, hz = 60, until = 1200, rows = 17, cols = 41, tall = true } = {}) {
  const pitch = fs.size + fs.gap;
  const cells: FleetMapCell[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ x: 4 + c * pitch + pitch / 2, y: 6 + r * pitch + pitch / 2 });
  const at = (r: number, c: number) => (r >= 0 && c >= 0 && r < rows && c < cols ? r * cols + c : -1);
  const tween = tall ? tweenOf(head) : TWEEN;
  const p = createFleetMapPhysics(tween);
  p.setLayout(cells, geometryOf(fs, head, dpr, tall));
  const growth = faceGrowth(
    script.map((s) => ({ t: s.t, cell: s.cell === null ? null : at(...s.cell) })),
    tween,
  );
  const frames: { t: number; x: Float64Array; y: Float64Array; moving: boolean }[] = [];
  let si = 0;
  for (let k = 0; k * (1000 / hz) <= until; k++) {
    const t = Math.round(k * (1000 / hz) * 1000) / 1000;
    while (si < script.length && script[si].t <= t) {
      const s = script[si++];
      p.face(s.cell === null ? null : at(...s.cell), s.t);
    }
    p.tick(t);
    frames.push({ t, x: Float64Array.from(p.offsets()), y: Float64Array.from(p.offsetsY()), moving: p.moving() });
  }
  return { p, cells, at, pitch, frames, growth, rows, cols };
}

describe('the face size: the springs (`[map face size]`)', () => {
  for (const fs of FACE_SIZES) {
    it(`${fs.name}: today’s head with its real height moves exactly as with none, on today’s springs (ω 50, ζ 0.7, 25ms a cell)`, () => {
      const script = [{ t: 100, cell: [8, 20] as [number, number] }, { t: 600, cell: [8, 21] as [number, number] }, { t: 1100, cell: null }];
      const a = runFace(fs, fs.auto, script, { tall: false, until: 1800 });
      const b = runFace(fs, fs.auto, script, { tall: true, until: 1800 });
      expect(b.p.springs()).toEqual({ omega: OMEGA, zeta: ZETA, tauMs: TAU_MS });
      a.frames.forEach((f, k) => {
        expect([...b.frames[k].x]).toEqual([...f.x]);
        expect(b.frames[k].y.every((v) => v === 0)).toBe(true);
      });
    });

    for (const head of HEADS) {
      it(`${fs.name} ${head}px: a hover settles on the rest exactly and stops; over by under 0.25px, once; the front reaches the last square within 200ms, all within 0.25px by 450ms; the head clears its neighbours on every 60 and 120Hz frame`, () => {
        const lens = lensOf(geometryOf(fs, head, 2));
        const H = headHOf(head);
        const s = fs.size;
        for (const hz of [60, 120]) {
          const r = runFace(fs, head, [{ t: 100, cell: [8, 20] }], { hz });
          const face = r.at(8, 20);
          const end = r.frames[r.frames.length - 1];
          expect(end.moving).toBe(false);
          const off: number[] = [];
          r.cells.forEach((_, j) => {
            const dc = (j % r.cols) - 20;
            const dr = Math.floor(j / r.cols) - 8;
            if (end.x[j] !== (j === face ? 0 : lensOffset(lens, dc, dr)) || end.y[j] !== (j === face ? 0 : lensOffsetY(lens, dc, dr))) off.push(j);
          });
          expect(off, `${hz}Hz: squares off their rest`).toEqual([]);
          let late = 0;
          let clear = Infinity;
          let clearAt = '';
          for (const f of r.frames) {
            if (f.t >= 550) for (let j = 0; j < r.cells.length; j++) late = Math.max(late, Math.hypot(f.x[j] - end.x[j], f.y[j] - end.y[j]));
            // The head as it grows (the face scales from the square: `MapFace`) against its row and column neighbours.
            const g = r.growth(face, f.t);
            if (g <= 0) continue;
            const hw = (head / 2) * (s / head + (1 - s / head) * g);
            const hh = (H / 2) * (s / head + (1 - s / head) * g);
            for (const sgn of [-1, 1]) {
              const row = r.pitch + sgn * (f.x[r.at(8, 20 + sgn)] - f.x[face]) - s / 2 - hw;
              const col = r.pitch + sgn * (f.y[r.at(8 + sgn, 20)] - f.y[face]) - s / 2 - hh;
              if (Math.min(row, col) < clear) [clear, clearAt] = [Math.min(row, col), `${hz}Hz ${Math.round(f.t - 100)}ms`];
            }
          }
          expect(late, `${hz}Hz: farthest from rest 450ms after the hover`).toBeLessThanOrEqual(0.25);
          expect(clear, `the head against its neighbours, ${clearAt}`).toBeGreaterThanOrEqual(0);
          let over = 0;
          let swing = 0;
          for (const axis of ['x', 'y'] as const) {
            for (let j = 0; j < r.cells.length; j++) {
              const rest = end[axis][j];
              if (Math.abs(rest) < 0.05) continue;
              const path = r.frames.map((f) => f[axis][j] * Math.sign(rest));
              const peak = Math.max(...path);
              over = Math.max(over, peak - Math.abs(rest));
              for (let i = path.indexOf(peak) + 1; i < path.length; i++) swing = Math.max(swing, path[i] - path[i - 1]);
            }
          }
          expect(over, `${hz}Hz overshoot`).toBeLessThan(0.25);
          expect(swing, `${hz}Hz: out again after the peak`).toBeLessThanOrEqual(0.02);
          // The front: the face's row's last moved square reaches half its rest offset within 200ms of the hover.
          let last = 0;
          for (let dc = 1; dc <= 20; dc++) if (lensOffset(lens, dc, 0) !== 0) last = dc;
          const j = r.at(8, 20 + last);
          const half = r.frames.find((f) => f.x[j] >= end.x[j] / 2);
          expect(half!.t - 100, `${hz}Hz front`).toBeLessThanOrEqual(200);
          // Today's heads keep today's springs; a larger push is damped more (and stiffer only if the face outgrows it).
          const springs = r.p.springs();
          if (isAuto(fs, head)) expect(springs).toEqual({ omega: OMEGA, zeta: ZETA, tauMs: TAU_MS });
          else expect(springs.zeta).toBeGreaterThanOrEqual(lens.top > 5 ? 0.72 : ZETA);
        }
      });

      it(`${fs.name} ${head}px: on a move to the next square and a 16-square sweep, two plain squares never overlap, and everything comes home exactly`, () => {
        for (const script of [
          [{ t: 100, cell: [8, 20] as [number, number] }, { t: 800, cell: [8, 21] as [number, number] }, { t: 1500, cell: null }],
          [...Array.from({ length: 17 }, (_, k) => ({ t: 100 + 20 * k, cell: [8, 12 + k] as [number, number] })), { t: 1000, cell: null }],
        ]) {
          const r = runFace(fs, head, script, { until: 2000 });
          const faces = script.flatMap((e) => (e.cell === null ? [] : [r.at(...e.cell)]));
          let least = Infinity;
          let where = '';
          for (const f of r.frames) {
            // The faces showing on this frame: a face over a plain square is drawn above it by design.
            const shown = new Set(faces.filter((i) => r.growth(i, f.t) > 0.02));
            for (let row = 0; row < r.rows; row++)
              for (let c = 0; c < r.cols; c++) {
                const a = r.at(row, c);
                for (const b of [r.at(row, c + 1), r.at(row + 1, c)]) {
                  if (b < 0 || shown.has(a) || shown.has(b)) continue;
                  const gap = squareGap(fs.size, r.cells[a].x + f.x[a], r.cells[a].y + f.y[a], r.cells[b].x + f.x[b], r.cells[b].y + f.y[b]);
                  if (gap < least) [least, where] = [gap, `${f.t}ms (${row}, ${c})`];
                }
              }
          }
          expect(least, where).toBeGreaterThanOrEqual(0);
          const end = r.frames[r.frames.length - 1];
          expect(end.moving).toBe(false);
          expect([...end.x, ...end.y].every((v) => v === 0)).toBe(true);
        }
      });
    }
  }

  it('moves the same at 30, 60 and 120Hz with a 56px head over 12px squares', () => {
    const fs = FACE_SIZES[2];
    const script: { t: number; cell: [number, number] | null }[] = [{ t: 100, cell: [8, 20] }, { t: 500, cell: [8, 21] }, { t: 800, cell: null }];
    const runs = [30, 60, 120].map((hz) => runFace(fs, 56, script, { hz, until: 1400 }));
    for (const t of [200, 300, 400, 600, 700, 900, 1000]) {
      const [a, b, c] = runs.map((r) => r.frames.find((f) => f.t === t));
      if (!a || !b || !c) continue;
      for (let j = 0; j < a.x.length; j++) {
        expect(Math.abs(a.x[j] - c.x[j]) + Math.abs(a.y[j] - c.y[j])).toBeLessThan(0.04);
        expect(Math.abs(b.x[j] - c.x[j]) + Math.abs(b.y[j] - c.y[j])).toBeLessThan(0.04);
      }
    }
  });

  it('never moves a square past its largest rest offset on either axis by more than 10%, under any script, at every head', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (const fs of FACE_SIZES) {
      for (const head of [32, 48, 56]) {
        const lens = lensOf(geometryOf(fs, head, 2));
        const pitch = fs.size + fs.gap;
        const cells: FleetMapCell[] = [];
        for (let r = 0; r < 9; r++) for (let c = 0; c < 41; c++) cells.push({ x: c * pitch, y: r * pitch });
        let mostX = 0;
        let mostY = 0;
        for (let trial = 0; trial < 6; trial++) {
          const p = createFleetMapPhysics(TWEEN);
          p.setLayout(cells, geometryOf(fs, head, 2));
          let t = 0;
          let cur = Math.floor(rnd() * cells.length);
          for (let k = 0; k < 24; k++) {
            const step = rnd();
            cur = Math.max(0, Math.min(cells.length - 1, step < 0.6 ? cur + (rnd() < 0.5 ? -1 : 1) : step < 0.85 ? cur + (rnd() < 0.5 ? -41 : 41) : Math.floor(rnd() * cells.length)));
            p.face(rnd() < 0.08 ? null : cur, t);
            const dt = 4 + rnd() * 100;
            for (let u = 8; u <= dt; u += 8) {
              p.tick(t + u);
              for (const v of p.offsets()) mostX = Math.max(mostX, Math.abs(v));
              for (const v of p.offsetsY()) mostY = Math.max(mostY, Math.abs(v));
            }
            t += dt;
          }
        }
        expect(mostX, `${fs.name} ${head}px`).toBeLessThanOrEqual(1.1 * lensOffset(lens, 1, 0));
        expect(mostY, `${fs.name} ${head}px`).toBeLessThanOrEqual(1.1 * Math.max(lens.u1y, 0) + 1e-9);
      }
    }
  });

  it('is inert with a tall head too on a layout with no geometry: no motion, no NaN, no pick', () => {
    const p = createFleetMapPhysics(TWEEN);
    p.setLayout(Array.from({ length: 30 }, () => ({ x: 0, y: 0 })), { size: 12, gap: 3, head: 56, headH: 34, dpr: 2 });
    expect(p.inert()).toBe(true);
    p.face(3, 0);
    for (let t = 0; t < 500; t += 16) p.tick(t);
    expect([...p.offsets(), ...p.offsetsY()].every((v) => v === 0)).toBe(true);
    expect(p.paintAt(0, 0)).toBe(undefined);
  });
});

// ── Fleet map fit (only the size of the squares evolves): the map
// now picks any square from 8 to 20px (`fitMapSquares`), each with its gap (`squareGapOf`, 2px under 10px squares) and
// its Auto face (`mapFaceHeadOf`: 20 or 21px over the small squares, the square plus two gaps past 16px), and a picked
// face scales with the square under 12px (`mapFaceHeadFor`: the shipped 48px face is 32px over 8px squares). The rules above hold at the three
// sizes the ladder had; these hold them at every size the fit can pick. A size whose face shaves a neighbour, whose
// squares touch, whose lens runs across the map, or whose springs never rest fails here.

const WHOLE_SIZES: FaceSize[] = Array.from({ length: MAP_SQUARE_MAX - MAP_SQUARE_MIN + 1 }, (_, k) => {
  const size = MAP_SQUARE_MIN + k;
  return { name: `${size}/${squareGapOf(size)}`, size, gap: squareGapOf(size), auto: mapFaceHeadOf(size) };
});
// The rows span the content, so the square is a fraction of a px over a whole one, on that one's gap.
// The squares the fit draws at 1144px: both ends (46 agents, 19.98px; 1,824 agents, 8.05px), the samples (120 agents,
// 15.13px; 360, 12.93px; 2,400, 9.46px), and the three stretches where a square takes the wider gap of the next whole
// px (100 agents, 17.98px on 5; 64 agents, 13.94px on 4; 800 agents, 9.89px on 3).
const GROWN_SIZES: FaceSize[] = [46, 60, 64, 80, 100, 146, 250, 360, 500, 800, 1200, 1824].map((count) => {
  const { size, gap } = fitMapSquares(count, 1144);
  return { name: `${Math.round(size * 100) / 100}/${gap}`, size, gap, auto: mapFaceHeadOf(size) };
});
const FIT_SIZES: FaceSize[] = [...WHOLE_SIZES, ...GROWN_SIZES];
/** The fit's square nearest a size, to a hundredth of a px (`9.46`: 2,400 agents at 1144px). */
const fitSize = (size: number) => FIT_SIZES.find((f) => Math.abs(f.size - size) < 0.005)!;

describe('every square the fit can pick (`[fleet map fit]`)', () => {
  it('keeps the ladder\'s three sizes as they were: 16 / 4 and 14 / 4 under a 24px face, 12 / 3 under 20px', () => {
    for (const fs of FACE_SIZES) expect(FIT_SIZES.find((f) => f.size === fs.size)).toEqual({ ...fs });
  });

  it('rest: the Auto face clears every square by the gap less half a px, its row neighbours by the gap or up to a device pixel more, and every offset is a whole device pixel, mirrored', () => {
    for (const fs of FIT_SIZES) {
      for (const dpr of RATIOS) {
        const head = fs.auto;
        const f = restFieldOf(fs, head, dpr);
        const H = headHOf(head);
        const at = `${fs.name} under ${head}px, DPR ${dpr}`;
        const clear = clearOf(fs, head);
        let least = Infinity;
        const odd: string[] = [];
        for (let dr = -R; dr <= R; dr++)
          for (let dc = -C; dc <= C; dc++) {
            if (dc === 0 && dr === 0) continue;
            least = Math.min(least, pillGap(head, H, fs.size, f.x(dc, dr), f.y(dc, dr)));
            for (const o of [f.ox(dc, dr), f.oy(dc, dr)]) if (Math.abs(o * dpr - Math.round(o * dpr)) >= 1e-9) odd.push(`off the device grid (${dc}, ${dr})`);
            if (f.ox(-dc, dr) !== -f.ox(dc, dr) || f.ox(dc, -dr) !== f.ox(dc, dr) || f.oy(dc, -dr) !== -f.oy(dc, dr) || f.oy(-dc, dr) !== f.oy(dc, dr)) odd.push(`not mirrored (${dc}, ${dr})`);
          }
        expect(odd, at).toEqual([]);
        expect(least, at).toBeGreaterThanOrEqual(clear - 0.5 - 1e-9);
        for (const sgn of [-1, 1]) {
          const room = sgn * f.x(sgn, 0) - fs.size / 2 - head / 2;
          expect(room, at).toBeGreaterThanOrEqual(clear - 1e-9);
          expect(room - clear, at).toBeLessThanOrEqual(1 / dpr + 1e-9);
        }
      }
    }
  });

  it('rest: no two squares crowd (half the gap and 1px at least between any two), no hole is wider than the gap + 2.5px, and the lens stays within 16 columns and 8 rows', () => {
    for (const fs of FIT_SIZES) {
      for (const dpr of RATIOS) {
        const f = restFieldOf(fs, fs.auto, dpr);
        const at = `${fs.name} under ${fs.auto}px, DPR ${dpr}`;
        const widest = fs.gap + Math.ceil(2.5 * dpr - 1e-9) / dpr;
        let least = Infinity;
        let cols = 0;
        let rows = 0;
        const holes: string[] = [];
        for (let dr = -R; dr <= R; dr++)
          for (let dc = -C; dc <= C; dc++) {
            if (f.ox(dc, dr) !== 0 || f.oy(dc, dr) !== 0) {
              cols = Math.max(cols, Math.abs(dc));
              rows = Math.max(rows, Math.abs(dr));
            }
            if (dc < C && !(dr === 0 && (dc === 0 || dc === -1))) {
              const gap = f.x(dc + 1, dr) - f.x(dc, dr) - fs.size;
              if (gap > widest + 1e-9) holes.push(`row ${dr}, columns ${dc} to ${dc + 1}: ${gap}`);
            }
            if (dc === 0 && dr === 0) continue;
            for (let er = 0; er <= 2; er++)
              for (let ec = -2; ec <= 2; ec++) {
                const [c2, r2] = [dc + ec, dr + er];
                if ((er === 0 && ec <= 0) || (c2 === 0 && r2 === 0) || Math.abs(c2) > C || r2 > R) continue;
                least = Math.min(least, squareGap(fs.size, f.x(dc, dr), f.y(dc, dr), f.x(c2, r2), f.y(c2, r2)));
              }
          }
        expect(least, at).toBeGreaterThanOrEqual(Math.max(fs.gap / 2, 1) - 1e-9);
        expect(holes, at).toEqual([]);
        expect(cols, at).toBeLessThanOrEqual(16);
        expect(rows, at).toBeLessThanOrEqual(8);
      }
    }
  });

  it('rest, under every face a person can pick: whole device pixels, the face clear of every square by the gap less half a px, no two squares closer than 1px (one device pixel at DPR 1.5), and a lens no further than 320 by 190px each way (the ladder\'s reached 260 by 120px)', () => {
    const SPAN = 44;
    for (const fs of FIT_SIZES) {
      for (const pick of HEADS) {
        const head = mapFaceHeadFor(fs.size, pick);
        if (head === fs.auto) continue;
        for (const dpr of RATIOS) {
          const lens = lensOf(geometryOf(fs, head, dpr));
          const pitch = fs.size + fs.gap;
          const H = headHOf(head);
          const at = `${fs.name} under ${head}px, DPR ${dpr}`;
          const x = (dc: number, dr: number) => dc * pitch + (dc === 0 && dr === 0 ? 0 : lensOffset(lens, dc, dr));
          const y = (dc: number, dr: number) => dr * pitch + (dc === 0 && dr === 0 ? 0 : lensOffsetY(lens, dc, dr));
          let pill = Infinity;
          let least = Infinity;
          let wide = 0;
          let tall = 0;
          let offGrid = 0;
          // The right-hand lower quarter stands for all four (the field mirrors, checked at the Auto faces above).
          for (let dr = 0; dr <= SPAN; dr++)
            for (let dc = 0; dc <= SPAN; dc++) {
              if (dc === 0 && dr === 0) continue;
              const [ox, oy] = [lensOffset(lens, dc, dr), lensOffsetY(lens, dc, dr)];
              if (Math.abs(ox * dpr - Math.round(ox * dpr)) >= 1e-9 || Math.abs(oy * dpr - Math.round(oy * dpr)) >= 1e-9) offGrid += 1;
              if (ox !== 0 || oy !== 0) {
                wide = Math.max(wide, dc * pitch);
                tall = Math.max(tall, dr * pitch);
              }
              pill = Math.min(pill, pillGap(head, H, fs.size, x(dc, dr), y(dc, dr)));
              for (const [ec, er] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
                const [c2, r2] = [dc + ec, dr + er];
                if (c2 < 0 || (c2 === 0 && r2 === 0)) continue;
                least = Math.min(least, squareGap(fs.size, x(dc, dr), y(dc, dr), x(c2, r2), y(c2, r2)));
              }
            }
          expect(offGrid, at).toBe(0);
          expect(pill, at).toBeGreaterThanOrEqual(clearOf(fs, head) - 0.5 - 1e-9);
          expect(least, at).toBeGreaterThanOrEqual((dpr === 1.5 ? 1 / dpr : 1) - 1e-9);
          if (dpr !== 1.5) {
            expect(wide, at).toBeLessThanOrEqual(320);
            expect(tall, at).toBeLessThanOrEqual(190);
          }
        }
      }
    }
  });

  // The sizes the ladder never had, at both ends and across each gap step (2, 3, 4 and 5px) and each lens (a push of 5px
  // or less is the original lens; a larger one is pressed), each under its Auto face; then the shipped 48px face, scaled over the
  // squares under 12px and whole at the top, and the largest pick at both ends. Then the squares of a fraction of a px
  // that the sample fleets draw at 1144px (2,400 agents, 9.46px; 360, 12.93px; 120, 15.13px), 46 agents' 19.98px, and
  // the 9.89px square on the 3px gap, under Auto and the shipped face.
  const SPRUNG: { size: number; pick: number | null }[] = [
    ...[8, 9, 10, 11, 13, 17, 18, 19, 20].map((size) => ({ size, pick: null })),
    ...[8, 9, 10, 11, 20].map((size) => ({ size, pick: 48 })),
    ...[8, 20].map((size) => ({ size, pick: 56 })),
    ...[9.46, 9.89, 12.93, 15.13, 19.98].map((size) => ({ size, pick: null })),
    ...[9.46, 9.89, 12.93, 15.13].map((size) => ({ size, pick: 48 })),
    { size: 9.46, pick: 56 },
  ];
  for (const { size: about, pick } of SPRUNG) {
    const fs = fitSize(about);
    const size = fs.size;
    const picked = mapFaceHeadFor(size, pick);
    it(`${fs.name} under ${pick === null ? `its ${picked}px face` : `the picked ${picked}px face`}: a hover settles on the rest exactly and stops, over by under 0.25px, the front out within 200ms, the head clear of its neighbours on every 60 and 120Hz frame; a move and a sweep overlap no two plain squares and everything comes home`, () => {
      const head = picked;
      const lens = lensOf(geometryOf(fs, head, 2));
      const H = headHOf(head);
      const s = fs.size;
      for (const hz of [60, 120]) {
        const r = runFace(fs, head, [{ t: 100, cell: [8, 20] }], { hz });
        const face = r.at(8, 20);
        const end = r.frames[r.frames.length - 1];
        expect(end.moving).toBe(false);
        const off: number[] = [];
        r.cells.forEach((_, j) => {
          const dc = (j % r.cols) - 20;
          const dr = Math.floor(j / r.cols) - 8;
          if (end.x[j] !== (j === face ? 0 : lensOffset(lens, dc, dr)) || end.y[j] !== (j === face ? 0 : lensOffsetY(lens, dc, dr))) off.push(j);
        });
        expect(off, `${hz}Hz: squares off their rest`).toEqual([]);
        let clear = Infinity;
        let over = 0;
        for (const f of r.frames) {
          const g = r.growth(face, f.t);
          if (g <= 0) continue;
          const hw = (head / 2) * (s / head + (1 - s / head) * g);
          const hh = (H / 2) * (s / head + (1 - s / head) * g);
          for (const sgn of [-1, 1]) {
            clear = Math.min(clear, r.pitch + sgn * (f.x[r.at(8, 20 + sgn)] - f.x[face]) - s / 2 - hw, r.pitch + sgn * (f.y[r.at(8 + sgn, 20)] - f.y[face]) - s / 2 - hh);
          }
        }
        for (const axis of ['x', 'y'] as const)
          for (let j = 0; j < r.cells.length; j++) {
            const rest = end[axis][j];
            if (Math.abs(rest) >= 0.05) over = Math.max(over, Math.max(...r.frames.map((f) => f[axis][j] * Math.sign(rest))) - Math.abs(rest));
          }
        expect(clear, `${hz}Hz: the head against its neighbours`).toBeGreaterThanOrEqual(0);
        expect(over, `${hz}Hz overshoot`).toBeLessThan(0.25);
        let last = 0;
        for (let dc = 1; dc <= 20; dc++) if (lensOffset(lens, dc, 0) !== 0) last = dc;
        const j = r.at(8, 20 + last);
        expect(r.frames.find((f) => f.x[j] >= end.x[j] / 2)!.t - 100, `${hz}Hz front`).toBeLessThanOrEqual(200);
      }
      for (const script of [
        [{ t: 100, cell: [8, 20] as [number, number] }, { t: 800, cell: [8, 21] as [number, number] }, { t: 1500, cell: null }],
        [...Array.from({ length: 17 }, (_, k) => ({ t: 100 + 20 * k, cell: [8, 12 + k] as [number, number] })), { t: 1000, cell: null }],
      ]) {
        const r = runFace(fs, head, script, { until: 2000 });
        const faces = script.flatMap((e) => (e.cell === null ? [] : [r.at(...e.cell)]));
        let least = Infinity;
        let where = '';
        for (const f of r.frames) {
          const shown = new Set(faces.filter((i) => r.growth(i, f.t) > 0.02));
          for (let row = 0; row < r.rows; row++)
            for (let c = 0; c < r.cols; c++) {
              const a = r.at(row, c);
              for (const b of [r.at(row, c + 1), r.at(row + 1, c)]) {
                if (b < 0 || shown.has(a) || shown.has(b)) continue;
                const gap = squareGap(s, r.cells[a].x + f.x[a], r.cells[a].y + f.y[a], r.cells[b].x + f.x[b], r.cells[b].y + f.y[b]);
                if (gap < least) [least, where] = [gap, `${f.t}ms (${row}, ${c})`];
              }
            }
        }
        expect(least, where).toBeGreaterThanOrEqual(0);
        const end = r.frames[r.frames.length - 1];
        expect(end.moving).toBe(false);
        expect([...end.x, ...end.y].every((v) => v === 0)).toBe(true);
      }
    });
  }
});

// Who gets the pointer: the page asks `paintAtRest` between
// the DOM's answers. Modelled here on a grid with a partial last row, the DOM as the page draws it: the faced button (its
// cell and its room, `faceAreaOf`) over the other cells, its bridge (the face's box wide, from the face's box to 8px past
// it, the card below) over the room, the grid's box and its reach band, then the window.
describe('who gets the pointer: paint, the half gap, the DOM (`[map face room]` rule 6)', () => {
  const ROWS = 9;
  const COLS = 41;
  const LAST = 23;
  /** A grid of 9 rows of 41 squares, the last row 23 long, its homes as the page measures them (layout px). */
  const mapOf = (fs: FaceSize, head: number, dpr: number) => {
    const pitch = fs.size + fs.gap;
    const x0 = 11;
    const y0 = 7;
    const cells: FleetMapCell[] = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < (r === ROWS - 1 ? LAST : COLS); c++) cells.push({ x: x0 + c * pitch + pitch / 2, y: y0 + r * pitch + pitch / 2 });
    const geometry = geometryOf(fs, head, dpr);
    const lens = lensOf(geometry);
    const grid = gridOf(cells, pitch);
    const at = (r: number, c: number) => cells.findIndex((h) => h.x === x0 + c * pitch + pitch / 2 && h.y === y0 + r * pitch + pitch / 2);
    const halo = head / 14;
    const faceW = head + 2 * halo;
    const faceH = headHOf(head) + 2 * halo;
    const { hw, hh } = faceAreaOf(lens, geometry);
    const box = { l: x0 - lensOffset(lens, 1, 0), r: x0 + COLS * pitch + lensOffset(lens, 1, 0), t: y0 - lensOffsetY(lens, 0, 1), b: y0 + ROWS * pitch + lensOffsetY(lens, 0, 1) };
    /** What the DOM hit-tests at a point while `face` shows: its bridge, its button (cell or room), another cell, the grid (its box or reach), or the window. */
    const domAt = (face: number, x: number, y: number): 'bridge' | 'faced' | 'grid' | 'window' | number => {
      const f = cells[face];
      if (Math.abs(x - f.x) <= faceW / 2 && y >= f.y + faceH / 2 && y <= f.y + faceH / 2 + 8) return 'bridge';
      if (Math.abs(x - f.x) <= hw && Math.abs(y - f.y) <= hh) return 'faced';
      const c = Math.floor((x - x0) / pitch);
      const r = Math.floor((y - y0) / pitch);
      const j = r >= 0 && c >= 0 ? at(r, c) : -1;
      if (j >= 0) return j;
      return x >= box.l && x <= box.r && y >= box.t && y <= box.b ? 'grid' : 'window';
    };
    /** The page's order: bridge, a rest paint, the faced button, the half gap, a cell, nothing (`null`). */
    const decide = (face: number, x: number, y: number) => {
      const hit = paintAtRest(cells, grid, lens, geometry, face, x, y);
      const t = domAt(face, x, y);
      if (t === 'bridge') return face;
      if (hit?.on === 'paint') return hit.index;
      if (t === 'faced') return face;
      if (hit?.on === 'near') return hit.index;
      return typeof t === 'number' ? t : null;
    };
    const paintBox = (j: number, face: number) => {
      const dc = Math.round((cells[j].x - cells[face].x) / pitch);
      const dr = Math.round((cells[j].y - cells[face].y) / pitch);
      const x = cells[j].x + (j === face ? 0 : lensOffset(lens, dc, dr));
      const y = cells[j].y + (j === face ? 0 : lensOffsetY(lens, dc, dr));
      return { x, y, l: x - fs.size / 2, r: x + fs.size / 2, t: y - fs.size / 2, b: y + fs.size / 2 };
    };
    return { cells, pitch, geometry, lens, grid, at, hw, hh, faceW, faceH, domAt, decide, paintBox, box };
  };
  const SOME = [1, 2] as const;

  it('answers the paint under a point, the half gap beside one, or nothing; undefined with no face or no geometry', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of SOME) {
          const m = mapOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const A = m.at(4, 20);
          const q = (x: number, y: number, face = A) => paintAtRest(m.cells, m.grid, m.lens, m.geometry, face, x, y);
          expect(paintAtRest(m.cells, m.grid, m.lens, m.geometry, null, m.cells[A].x, m.cells[A].y), at).toBe(undefined);
          expect(paintAtRest(m.cells, gridOf(m.cells.map(() => ({ x: 0, y: 0 })), m.pitch), m.lens, m.geometry, A, 0, 0), at).toBe(undefined);
          // On a paint: the row neighbour's, pushed past the next cell's button; never the faced square's own.
          const nb = m.paintBox(m.at(4, 21), A);
          expect(q(nb.r - 0.5, nb.y), at).toEqual({ index: m.at(4, 21), on: 'paint' });
          expect(q(m.cells[A].x, m.cells[A].y), at).toEqual({ index: A, on: 'near' });
          // Beside a paint far from the lens: within half the gap, that square; past it, nothing (the next paint is a gap away).
          const far = m.paintBox(m.at(1, 2), A);
          expect(q(far.r + fs.gap / 2 - 0.01, far.y), at).toEqual({ index: m.at(1, 2), on: 'near' });
          expect(q(far.r + fs.gap / 4, far.y), at).toEqual({ index: m.at(1, 2), on: 'near' });
          expect(q(far.r + (3 * fs.gap) / 4, far.y), at).toEqual({ index: m.at(1, 3), on: 'near' });
          // Past a full row's end (its last square outside the lens) by 1, 2, 8 and 12px: the half gap, then nothing.
          const end = m.paintBox(m.at(1, COLS - 1), A);
          for (const d of [1, 2, 8, 12]) expect(q(end.r + d, end.y), `${at} ${d}px past the row's end`).toEqual(d <= fs.gap / 2 ? { index: m.at(1, COLS - 1), on: 'near' } : null);
          // In the empty tail of the last row, under the row above: nothing.
          for (const c of [LAST + 2, LAST + 5, LAST + 10]) expect(q(m.cells[m.at(ROWS - 2, c)].x, m.cells[m.at(ROWS - 2, c)].y + m.pitch), `${at} tail column ${c}`).toBe(null);
          // Outside the grid: nothing.
          expect(q(-40, -40), at).toBe(null);
        }
      }
    }
  });

  it('gives the face only what the DOM draws for it: past a faced row end the face holds to its room’s edge, then nothing; in the tail and outside nothing', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of SOME) {
          const m = mapOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          // The face on the last square of a full row: 1px steps outward from its paint.
          const A = m.at(4, COLS - 1);
          const f = m.cells[A];
          for (let d = 1; d <= 34; d++) {
            const x = f.x + fs.size / 2 + d;
            expect(m.decide(A, x, f.y), `${at} ${d}px past the faced row end`).toBe(x - f.x <= m.hw ? A : null);
            // A ±1px tremor across the row: the same answer, so nothing swaps.
            for (const dy of [-1, 1]) expect(m.decide(A, x, f.y + dy), `${at} ${d}px, tremor ${dy}`).toBe(x - f.x <= m.hw ? A : null);
          }
          // The face on the last square of the last row: right into the empty tail, past its room nothing.
          const T = m.at(ROWS - 1, LAST - 1);
          const t = m.cells[T];
          for (let d = 1; d <= 4 * m.pitch; d++) {
            const x = t.x + fs.size / 2 + d;
            expect(m.decide(T, x, t.y), `${at} ${d}px into the tail`).toBe(x - t.x <= m.hw ? T : null);
          }
          // Outside the map, far: nothing.
          expect(m.decide(A, -50, -50), at).toBe(null);
        }
      }
    }
  });

  it('lets a diagonal neighbour’s rest paint under the room’s corner open that square, on the card’s side too (40px over 12px squares at DPR 2: 11.5 × 0.5px, 4 of 4)', () => {
    let seen = 0;
    let at40 = 0;
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of SOME) {
          const m = mapOf(fs, head, dpr);
          const A = m.at(4, 20);
          const f = m.cells[A];
          for (const [dc, dr] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 2], [-1, -2], [2, 1], [-2, -1]]) {
            const j = m.at(4 + dr, 20 + dc);
            const b = m.paintBox(j, A);
            const l = Math.max(b.l, f.x - m.hw);
            const r = Math.min(b.r, f.x + m.hw);
            const t = Math.max(b.t, f.y - m.hh);
            const bot = Math.min(b.b, f.y + m.hh);
            if (!(r > l && bot > t)) continue;
            const x = (l + r) / 2;
            const y = (t + bot) / 2;
            if (m.domAt(A, x, y) === 'bridge') continue;
            expect(m.domAt(A, x, y), `${fs.name} ${head}px DPR ${dpr} (${dc}, ${dr})`).toBe('faced');
            expect(m.decide(A, x, y), `${fs.name} ${head}px DPR ${dpr} (${dc}, ${dr})`).toBe(j);
            if (fs.size === 12 && head === 40 && dpr === 2 && Math.abs(dc) === 1 && Math.abs(dr) === 1) {
              expect([+(r - l).toFixed(2), +(bot - t).toFixed(2)]).toEqual([11.5, 0.5]);
              at40 += 1;
            }
            seen += 1;
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    // The bridge starts at the face's box, so it covers none of the four.
    expect(at40).toBe(4);
  });

  it('opens every displaced square on its rest paint, outside the bridge, and the cell in an empty wedge inside the lens', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of SOME) {
          const m = mapOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const A = m.at(4, 20);
          for (let j = 0; j < m.cells.length; j++) {
            if (j === A) continue;
            const b = m.paintBox(j, A);
            if (m.domAt(A, b.x, b.y) === 'bridge') continue;
            expect(m.decide(A, b.x, b.y), `${at} square ${j}`).toBe(j);
          }
          // Wherever the lens leaves a point on no paint and no half gap inside the grid, its cell decides (or the face).
          const f = m.cells[A];
          let wedges = 0;
          for (let x = f.x - 4 * m.pitch; x <= f.x + 4 * m.pitch; x += 0.5)
            for (let y = f.y - 3 * m.pitch; y <= f.y + 3 * m.pitch; y += 0.5) {
              if (paintAtRest(m.cells, m.grid, m.lens, m.geometry, A, x, y) !== null) continue;
              const t = m.domAt(A, x, y);
              expect(m.decide(A, x, y), `${at} (${x}, ${y})`).toBe(t === 'bridge' || t === 'faced' ? A : typeof t === 'number' ? t : null);
              if (typeof t === 'number') wedges += 1;
            }
          // A larger head opens empty wedges between the squares it moves; each answers to its own cell.
          if (head >= 40) expect(wedges, at).toBeGreaterThan(0);
        }
      }
    }
  }, 60000);

  it('never flips a face back: a point that gives square B the face keeps B once B shows it, at every head, ratio 1 and 2, at the map’s middle, a row’s end, the last row and the top row', () => {
    for (const fs of FACE_SIZES) {
      for (const head of HEADS) {
        for (const dpr of SOME) {
          const m = mapOf(fs, head, dpr);
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          const flips: string[] = [];
          let handovers = 0;
          for (const A of [m.at(4, 20), m.at(4, COLS - 1), m.at(ROWS - 1, LAST - 1), m.at(0, 10), m.at(ROWS - 2, LAST + 1)]) {
            const f = m.cells[A];
            for (let x = f.x - 3.5 * m.pitch; x <= f.x + 3.5 * m.pitch; x += 0.75)
              for (let y = f.y - 2.5 * m.pitch; y <= f.y + 2.5 * m.pitch; y += 0.75) {
                const B = m.decide(A, x, y);
                if (B === null || B === A) continue;
                handovers += 1;
                const back = m.decide(B, x, y);
                if (back !== B && flips.length < 5) flips.push(`face ${A} at (${x.toFixed(2)}, ${y.toFixed(2)}): ${B}, then ${back}`);
              }
          }
          expect(flips, at).toEqual([]);
          expect(handovers, at).toBeGreaterThan(1000);
        }
      }
    }
  }, 60000);
});

// The lens grows with the face (the rows beside keep their share at every size, held back only
// near the face's column); the room clears the halo where it is wider than the gap; the face's tween lengthens with the
// head and the springs follow it per layout.
describe('the face room (`[map face room]`)', () => {
  it('grows with the face: every larger head moves more squares; each row beside climbs from the face’s column 2.5px a square at most and never passes its share of the face row', () => {
    for (const fs of FACE_SIZES) {
      for (const dpr of RATIOS) {
        let before = 0;
        for (const head of HEADS) {
          const f = restFieldOf(fs, head, dpr);
          let moved = 0;
          for (let dr = -R; dr <= R; dr++) for (let dc = -C; dc <= C; dc++) if (f.ox(dc, dr) !== 0 || f.oy(dc, dr) !== 0) moved += 1;
          const at = `${fs.name} ${head}px DPR ${dpr}`;
          expect(moved, at).toBeGreaterThan(before);
          before = moved;
          if (f.lens.u1 <= 5) continue;
          const ramp = Math.floor(2.5 * dpr + 1e-9) / dpr;
          for (let dr = 1; dr <= 3; dr++) {
            expect(f.ox(1, dr), `${at} row ${dr} moves`).toBeGreaterThan(0);
            for (let dc = 1; dc < C; dc++) {
              expect(f.ox(dc, dr) - f.ox(dc - 1, dr), `${at} row ${dr} column ${dc}`).toBeLessThanOrEqual(ramp + 1e-9);
              expect(f.ox(dc, dr), `${at} row ${dr} column ${dc}`).toBeLessThanOrEqual(Math.round(Math.pow(0.47, dr) * f.ox(dc, 0) * dpr) / dpr + 1e-9);
            }
          }
        }
      }
    }
  });

  it('keeps the clear space off the halo: at 48 and 56px over 12px squares the row neighbours sit the halo out, not the 3px gap; the gap rules elsewhere', () => {
    for (const dpr of RATIOS) {
      for (const head of [48, 56]) {
        const lens = lensOf(geometryOf(FACE_SIZES[2], head, dpr));
        expect(12 / 2 + 3 + lensOffset(lens, 1, 0) - head / 2, `${head}px DPR ${dpr}`).toBeGreaterThanOrEqual(head / 14 - 1e-9);
      }
      // Without a clear space, or with one no wider than the gap, the lens is the gap's.
      expect(lensOf({ size: 12, gap: 3, head: 40, headH: headHOf(40), clear: 3, dpr })).toEqual(lensOf({ size: 12, gap: 3, head: 40, headH: headHOf(40), dpr }));
    }
  });

  it('lengthens the face’s tween with the head: 200ms in and 160 out up to 24px, 280 and 220 at 56px, linear between', () => {
    expect(faceTweenMsOf(20)).toEqual({ inMs: 200, outMs: 160 });
    expect(faceTweenMsOf(24)).toEqual({ inMs: 200, outMs: 160 });
    expect(faceTweenMsOf(40)).toEqual({ inMs: 240, outMs: 190 });
    expect(faceTweenMsOf(56)).toEqual({ inMs: 280, outMs: 220 });
  });

  it('takes the tween per layout: a slower face lets the springs ease back toward ω 50; today’s heads keep ω 50 on either', () => {
    const fs = FACE_SIZES[2];
    const cells: FleetMapCell[] = Array.from({ length: 60 }, (_, i) => ({ x: (i % 20) * 15, y: Math.floor(i / 20) * 15 }));
    const p = createFleetMapPhysics(TWEEN);
    p.setLayout(cells, geometryOf(fs, 56, 2));
    const fast = p.springs().omega;
    p.setLayout(cells, geometryOf(fs, 56, 2), tweenOf(56));
    const slow = p.springs().omega;
    expect(slow).toBeLessThan(fast);
    expect(slow).toBeGreaterThanOrEqual(OMEGA);
    p.setLayout(cells, geometryOf(fs, 20, 2), tweenOf(20));
    expect(p.springs()).toEqual({ omega: OMEGA, zeta: ZETA, tauMs: TAU_MS });
    // The face that follows grows on the layout's tween: a 56px face is still growing at 200ms.
    p.setLayout(cells, geometryOf(fs, 56, 2), tweenOf(56));
    p.face(30, 0);
    p.tick(200);
    expect(p.moving()).toBe(true);
  });
});
