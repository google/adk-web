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

// The spring helpers (`iconPhysics.ts`) and the widgets motion built on them
// (`widgetsMotion.ts`). The springs end at rest, their envelopes decay, nothing is NaN, an impulse moves in its first step,
// and the sampler's last keyframe is the identity; the motion keeps the pieces apart and the icon in place.
import { describe, expect, it } from 'vitest';
import {
  IDENTITY_TRANSFORM,
  PHYSICS_STEP_MS,
  impulsePeak,
  keyframesOf,
  kick,
  release,
  sampleTrack,
  springEnvelope,
  springResponse,
  springVelocity,
  springZeros,
  transformOf,
  trimToRest,
  type Spring,
} from '../iconPhysics.ts';
import {
  WIDGETS_PARTS,
  WIDGETS_PART_IDS,
  WIDGETS_PIECE,
  WIDGETS_VARIANTS,
  WIDGETS_VARIANT_SPECS,
  clearance,
  pieceCore,
  poseAt,
  widgetsMotion,
} from '../widgetsMotion.ts';

const SPRINGS: Spring[] = [
  { freq: 1.3, zeta: 0.62 },
  { freq: 3.4, zeta: 0.3 },
  { freq: 2, zeta: 1 },
  { freq: 2, zeta: 1.6 },
];

describe('springResponse', () => {
  it('ends at rest from a displacement and from a flick, under-, critically and over-damped', () => {
    for (const s of SPRINGS) {
      expect(Math.abs(springResponse(s, -90, 0, 5))).toBeLessThan(1e-3);
      expect(Math.abs(springResponse(s, 0, 500, 5))).toBeLessThan(1e-3);
      expect(springResponse(s, 7, 3, 0)).toBe(7);
    }
  });

  it('stays under its envelope, which decays', () => {
    for (const s of SPRINGS) {
      let prev = Infinity;
      for (let ms = 0; ms <= 3000; ms += 10) {
        const t = ms / 1000, env = springEnvelope(s, -90, 400, t);
        expect(Math.abs(springResponse(s, -90, 400, t))).toBeLessThanOrEqual(env + 1e-9);
        if (s.zeta < 1) expect(env).toBeLessThanOrEqual(prev + 1e-12);
        prev = env;
      }
      expect(springEnvelope(s, -90, 400, 3)).toBeLessThan(springEnvelope(s, -90, 400, 0) / 50);
    }
  });

  it('has no NaN anywhere, at t = 0 included', () => {
    for (const s of SPRINGS) for (const [x0, v0] of [[0, 0], [-90, 0], [0, 1], [5, -300]]) {
      for (const ms of [0, 1, 10, 100, 1000]) {
        expect(Number.isFinite(springResponse(s, x0, v0, ms / 1000))).toBe(true);
        expect(Number.isFinite(springVelocity(s, x0, v0, ms / 1000))).toBe(true);
      }
    }
  });

  it('has a velocity that matches its slope', () => {
    for (const s of SPRINGS) for (const t of [0.05, 0.2, 0.6]) {
      const h = 1e-6, slope = (springResponse(s, -90, 300, t + h) - springResponse(s, -90, 300, t - h)) / (2 * h);
      expect(springVelocity(s, -90, 300, t)).toBeCloseTo(slope, 2);
    }
  });

  it('crosses rest where springZeros says, under-damped only', () => {
    const s = SPRINGS[0];
    for (const t of springZeros(s, -90, 500, 4)) expect(Math.abs(springResponse(s, -90, 500, t))).toBeLessThan(1e-9);
    expect(springZeros({ freq: 2, zeta: 1 }, -90, 0)).toEqual([]);
  });
});

describe('kick (an impulse)', () => {
  it('is still before its time, moves in its first step after it, peaks at the asked value and returns to rest', () => {
    for (const s of SPRINGS) {
      const f = kick(s, 0.8, 100);
      expect(f(0)).toBe(0);
      expect(f(100)).toBe(0);
      expect(Math.abs(f(100 + PHYSICS_STEP_MS))).toBeGreaterThan(0.05);
      const peak = impulsePeak(s);
      expect(f(100 + peak.t * 1000)).toBeCloseTo(0.8, 6);
      expect(Math.max(...sampleTrack(f, 3000, 1))).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(Math.abs(f(4000))).toBeLessThan(1e-3);
    }
  });

  it('a flick released from a displacement moves in its first step (no ease-in)', () => {
    const s = SPRINGS[0], w = 2 * Math.PI * s.freq, flick = (w * 90) / (2 * s.zeta);
    const f = release(s, -90, flick);
    expect(f(PHYSICS_STEP_MS) - f(0)).toBeGreaterThan(3);
    // The flick is the fastest moment: the spring only slows it.
    const steps = sampleTrack(f, 300).map((v, i, a) => (i ? v - a[i - 1] : Infinity));
    expect(Math.max(...steps.slice(2))).toBeLessThanOrEqual(steps[1] + 1e-9);
  });
});

describe('sampling and trimming', () => {
  it('samples at 10ms, the duration included', () => {
    const t = sampleTrack((ms) => ms, 100);
    expect(t).toHaveLength(11);
    expect(t[10]).toBe(100);
  });

  it('trims every track at the common rest, pinned to exactly 0', () => {
    const s = SPRINGS[0];
    const a = sampleTrack(release(s, -90, 300), 3000), b = sampleTrack(kick(s, 1, 200), 3000);
    const [ta, tb] = trimToRest([a, b], [0.25, 0.01]);
    expect(ta.length).toBe(tb.length);
    expect(ta.length).toBeLessThan(a.length);
    expect(ta[ta.length - 1]).toBe(0);
    expect(tb[tb.length - 1]).toBe(0);
    // Everything after the cut was within its tolerance.
    const end = ta.length - 1;
    expect(a.slice(end).every((v) => Math.abs(v) <= 0.25)).toBe(true);
    expect(b.slice(end).every((v) => Math.abs(v) <= 0.01)).toBe(true);
    // A hold keeps exactly 0 for its samples after the cut.
    const [ha] = trimToRest([a, b], [0.25, 0.01], 2);
    expect(ha).toHaveLength(ta.length + 2);
    expect(ha.slice(-3)).toEqual([0, 0, 0]);
  });

  it('writes keyframes whose last is the identity', () => {
    const k = keyframesOf({ x: [0.5, 0.2, 0], y: [0, -0.1, 0], rotate: [-90, -10, 0] });
    expect(k).toHaveLength(3);
    expect(k[0].offset).toBe(0);
    expect(k[2].offset).toBe(1);
    expect(k[2].transform).toBe(IDENTITY_TRANSFORM);
    expect(transformOf(-0.0001, 0, 0)).toBe('translate(0px, 0px) rotate(0deg)');
    expect(keyframesOf({ x: [1, 0], y: [0, 0], rotate: [0, 0] }, '%', (v) => v * 5)[0].transform).toBe('translate(5%, 0%) rotate(0deg)');
  });
});

describe('widgetsMotion', () => {
  for (const v of WIDGETS_VARIANTS) {
    describe(v, () => {
      const m = widgetsMotion(v);
      const n = m.parts.diamond.tracks.rotate.length;

      it('runs about a second, every part on one clock, ending at the identity', () => {
        expect(m.clockMs).toBeGreaterThanOrEqual(900);
        expect(m.clockMs).toBeLessThanOrEqual(1200);
        for (const id of WIDGETS_PART_IDS) {
          const p = m.parts[id];
          expect(p.tracks.x).toHaveLength(n);
          expect(p.keyframes).toHaveLength(n);
          // The last painted frame (up to a 60Hz frame before the end) is already the identity.
          expect(p.keyframes.slice(-3).map((k) => k.transform)).toEqual(Array(3).fill(transformOf(0, 0, 0, '%')));
          expect(p.keyframes.every((k) => !String(k.transform).includes('NaN'))).toBe(true);
        }
      });

      it('turns the diamond its quarter or half turn from its first sample, a little past, never ambiguous at 60Hz', () => {
        const r = m.parts.diamond.tracks.rotate;
        expect(r[0]).toBe(-WIDGETS_VARIANT_SPECS[v].turnDeg);
        expect(r[1] - r[0]).toBeGreaterThan(3);
        expect(Math.max(...r)).toBeGreaterThan(3);
        expect(Math.max(...r)).toBeLessThan((15 * WIDGETS_VARIANT_SPECS[v].turnDeg) / 90);
        for (let i = 2; i < n; i++) expect(Math.abs(r[i] - r[i - 2])).toBeLessThan(22.5);
      });

      it('moves no square before the diamond reaches it, the diagonal later still; shoves stay under 1.5px', () => {
        const firstMove = (id: (typeof WIDGETS_PART_IDS)[number]) => {
          const t = m.parts[id].tracks;
          return t.x.findIndex((_, i) => Math.abs(t.x[i]) > 1e-4 || Math.abs(t.y[i]) > 1e-4 || Math.abs(t.rotate[i]) > 1e-4);
        };
        const tl = firstMove('topLeft'), br = firstMove('bottomRight'), bl = firstMove('bottomLeft');
        expect(tl).toBeGreaterThan(1);
        expect(br).toBeGreaterThan(1);
        expect(bl).toBeGreaterThan(Math.max(tl, br));
        for (const id of WIDGETS_PART_IDS) {
          const t = m.parts[id].tracks;
          expect(Math.max(...t.x.map((x, i) => Math.hypot(x, t.y[i])))).toBeLessThan(1.5);
        }
      });

      it('keeps at least 0.5px between any two pieces, the icon in place and the ink inside the box plus 15%', () => {
        for (let i = 0; i < n; i++) {
          let sx = 0, sy = 0;
          for (let a = 0; a < 4; a++) {
            const ida = WIDGETS_PART_IDS[a], pa = poseAt(m, ida, i);
            sx += pa.x / 4; sy += pa.y / 4;
            for (let b = a + 1; b < 4; b++) expect(clearance(ida, pa, WIDGETS_PART_IDS[b], poseAt(m, WIDGETS_PART_IDS[b], i))).toBeGreaterThanOrEqual(0.5);
            for (const [x, y] of pieceCore(ida, pa)) {
              expect(Math.min(x, y) - WIDGETS_PIECE.corner).toBeGreaterThanOrEqual(-3);
              expect(Math.max(x, y) + WIDGETS_PIECE.corner).toBeLessThanOrEqual(23);
            }
          }
          expect(Math.hypot(sx, sy)).toBeLessThan(0.5);
        }
      });
    });
  }

  it('clips each piece through the gaps: regions cover the box and each holds its own centre', () => {
    for (const id of WIDGETS_PART_IDS) {
      const [cx, cy] = WIDGETS_PARTS[id].centre;
      const pts = [...WIDGETS_PARTS[id].region.matchAll(/(-?[\d.]+)% (-?[\d.]+)%/g)].map((g) => [+g[1], +g[2]]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      expect(cx).toBeGreaterThan(Math.min(...xs));
      expect(cx).toBeLessThan(Math.max(...xs));
      expect(cy).toBeGreaterThan(Math.min(...ys));
      expect(cy).toBeLessThan(Math.max(...ys));
    }
    expect(WIDGETS_PARTS.diamond.origin).toBe('66.25% 33.75%');
  });
});
