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

// The shape kit the scenes draw with (`shared/shape/accShapeKit.ts`): named shapes as pure path
// generators. Every shape is a closed path inside its box, sampled evenly from the top, clockwise, and the names say what
// a shape looks like, never what it is for ("Shape is versatile, not semantic").
import { describe, expect, it } from 'vitest';
import { ACC_SHAPE_NAMES, shapePath, shapePoints } from '../shapeKit.ts';

/** Every number pair in a path, as points. */
const coords = (d: string) => {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
};

describe('the shape kit', () => {
  it('has the dozen shapes the scenes draw, each named for how it looks', () => {
    expect(ACC_SHAPE_NAMES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(ACC_SHAPE_NAMES).size).toBe(ACC_SHAPE_NAMES.length);
    // Descriptive, never functional: no shape is named for a stage, a status or an agent.
    for (const name of ACC_SHAPE_NAMES) {
      expect(name).not.toMatch(/\b(build|eval|ship|operate|deploy|error|warn|ok|status|agent|stage|success|fail|loading|empty)\b/i);
    }
  });

  it.each(ACC_SHAPE_NAMES)('draws %s as one closed path inside its box', (name) => {
    const d = shapePath(name, { x: 10, y: 20, width: 100, height: 60 });
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d.match(/M/g)).toHaveLength(1);
    // Every on-curve and control point stays inside the box (1% grace for the curve's control points).
    for (const [x, y] of coords(d)) {
      expect(x).toBeGreaterThanOrEqual(10 - 1);
      expect(x).toBeLessThanOrEqual(110 + 1);
      expect(y).toBeGreaterThanOrEqual(20 - 0.6);
      expect(y).toBeLessThanOrEqual(80 + 0.6);
    }
  });

  it.each(ACC_SHAPE_NAMES)('fills its unit box: %s touches at least two opposite edges and is centred', (name) => {
    const pts = shapePoints(name, 240);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(Math.max(w, h)).toBeGreaterThan(1.97);
    expect(Math.max(w, h)).toBeLessThanOrEqual(2.0001);
    expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(0.02);
    expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(0.02);
  });

  it('samples every shape to the same number of points, from the top, clockwise', () => {
    for (const name of ACC_SHAPE_NAMES) {
      const pts = shapePoints(name, 96);
      expect(pts).toHaveLength(96);
      // The first point sits on the vertical axis above the centre.
      expect(Math.abs(pts[0][0])).toBeLessThan(0.05);
      expect(pts[0][1]).toBeLessThan(0);
      // Clockwise on screen (y grows down): the shoelace sum is positive.
      const area = pts.reduce((s, [x, y], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0);
      expect(area, name).toBeGreaterThan(0);
    }
  });

  it('spaces the points evenly along the outline', () => {
    const pts = shapePoints('square', 80);
    const gaps = pts.map(([x, y], i) => Math.hypot(pts[(i + 1) % pts.length][0] - x, pts[(i + 1) % pts.length][1] - y));
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    // Chords on the round corners run a little shorter than the arc they cut; everywhere within 3% of the mean.
    for (const g of gaps) expect(Math.abs(g - mean) / mean).toBeLessThan(0.03);
  });

  it('is pure: the same input gives the same path', () => {
    expect(shapePath('cookie-9', { width: 48, height: 48 })).toBe(shapePath('cookie-9', { width: 48, height: 48 }));
  });
});
