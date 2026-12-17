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

// Pure gesture math: the rubber band past an edge, and the wedge a stroke points into.
import { describe, expect, it } from 'vitest';
import { RUBBER_BAND_COEFFICIENT, rubberBand, rubberBandInverse, rubberBandSlope, rubberClamp } from '../rubberBand.ts';
import { sectorOf } from '../sector.ts';

describe('rubberBand', () => {
  it('shows nothing before the edge, grows with the overshoot and never reaches the dimension', () => {
    expect(RUBBER_BAND_COEFFICIENT).toBe(0.55);
    expect(rubberBand(0, 100)).toBe(0);
    expect(rubberBand(-20, 100)).toBe(0);
    let last = 0;
    for (const overshoot of [1, 10, 100, 1000, 1e6]) {
      const shown = rubberBand(overshoot, 100);
      expect(shown).toBeGreaterThan(last);
      expect(shown).toBeLessThan(100);
      last = shown;
    }
    expect(rubberBand(50, 0)).toBe(0);
    expect(rubberBand(50, -10)).toBe(0);
  });

  it('starts at the coefficient times the finger speed, and its slope matches the curve', () => {
    expect(rubberBandSlope(0, 100)).toBe(1);
    expect(rubberBandSlope(1e-9, 100)).toBeCloseTo(RUBBER_BAND_COEFFICIENT, 6);
    for (const x of [5, 40, 300]) {
      const numeric = (rubberBand(x + 1e-4, 100) - rubberBand(x - 1e-4, 100)) / 2e-4;
      expect(rubberBandSlope(x, 100)).toBeCloseTo(numeric, 6);
    }
  });

  it('the inverse picks a drag up inside the band where it is drawn', () => {
    for (const x of [3, 60, 900]) expect(rubberBandInverse(rubberBand(x, 24, 1.9), 24, 1.9)).toBeCloseTo(x, 6);
    expect(rubberBandInverse(0, 24)).toBe(0);
    expect(Number.isFinite(rubberBandInverse(24, 24))).toBe(true);
  });

  it('rubberClamp resists past both ends and leaves the track alone', () => {
    expect(rubberClamp(50, 0, 100, 24)).toBe(50);
    expect(rubberClamp(130, 0, 100, 24)).toBeCloseTo(100 + rubberBand(30, 24), 9);
    expect(rubberClamp(-30, 0, 100, 24)).toBeCloseTo(-rubberBand(30, 24), 9);
  });
});

describe('sectorOf', () => {
  it('counts wedges clockwise from the top, each centered on its direction', () => {
    expect(sectorOf(0, -40, 4)).toBe(0);
    expect(sectorOf(30, -2, 4)).toBe(1);
    expect(sectorOf(0, 40, 4)).toBe(2);
    expect(sectorOf(-40, 0, 4)).toBe(3);
    expect(sectorOf(30, -30, 8)).toBe(1);
    expect(sectorOf(-1, -40, 8)).toBe(0);
  });

  it('points nowhere inside the dead zone (18px by default), for fewer than one wedge, or for NaN', () => {
    expect(sectorOf(3, 4, 8)).toBe(-1);
    expect(sectorOf(10, 0, 4, { deadZone: 5 })).toBe(1);
    expect(sectorOf(40, 0, 0)).toBe(-1);
    expect(sectorOf(Number.NaN, 40, 4)).toBe(-1);
    expect(sectorOf(40, 0, 4.9)).toBe(1);
  });

  it('turns its first wedge with start, and mirrors left and right in a right-to-left layout', () => {
    expect(sectorOf(40, 0, 4, { start: 0.25 })).toBe(0);
    expect(sectorOf(40, 0, 4, { rtl: true })).toBe(3);
    expect(sectorOf(-40, 0, 4, { rtl: true })).toBe(1);
    expect(sectorOf(0, -40, 4, { rtl: true })).toBe(0);
  });
});
