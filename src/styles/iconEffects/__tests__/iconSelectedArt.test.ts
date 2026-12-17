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

// Nav icon motion: the designed selected forms are data that stays inside the glyph's box, names glyphs
// that exist in the font `<Icon>` routes them to, and was measured on the optical scale `<Icon>` still draws.
import { describe, expect, it } from 'vitest';
import { hasMaterialSymbol } from '../../materialSymbolsSubset.ts';
import {
  arcPath,
  circlePath,
  iconOpticalScale,
  linePath,
  polyPath,
  roundRectPath,
  SEARCH_LENS,
  SELECTED_ART,
  SELECTED_ART_TONE,
  SELECTED_ART_MAX_PX,
  selectedArtFor,
  type SelectedArtShape,
} from '../iconSelectedArt.ts';

// The designed forms: the original six, and Traces' `view_timeline` (a horizontal waterfall).
const SIX = ['forum', 'chat_bubble', 'search', 'monitoring', 'trending_up', 'attach_money', 'view_timeline'];

/** Points along a circular SVG arc from `p0` to `p1` (radius `r`, flags as in the path), its centre solved from both. */
const arcPoints = (p0: [number, number], p1: [number, number], r: number, large: number, sweep: number): [number, number][] => {
  const [mx, my] = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const h = Math.sqrt(Math.max(0, r * r - (d / 2) ** 2)), [nx, ny] = [-(p1[1] - p0[1]) / d, (p1[0] - p0[0]) / d];
  for (const sgn of [1, -1]) {
    const c = [mx + sgn * nx * h, my + sgn * ny * h];
    const a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0]), a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0]);
    // Sweep 1 runs toward increasing angles (clockwise on screen).
    let span = sweep ? a1 - a0 : a0 - a1;
    while (span < 0) span += 2 * Math.PI;
    if ((span > Math.PI + 1e-6) !== Boolean(large) && Math.abs(span - Math.PI) > 1e-6) continue;
    return Array.from({ length: 65 }, (_, k) => {
      const a = a0 + (sweep ? 1 : -1) * span * (k / 64);
      return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)] as [number, number];
    });
  }
  throw new Error('arc has no centre');
};

/**
 * The box a path's points reach, its control points included (a curve stays inside its control hull) and its circular
 * arcs sampled. Absolute commands only: a relative one throws.
 */
const pathBounds = (d: string) => {
  const toks = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let i = 0, cmd = '';
  const pts: [number, number][] = [];
  let cur: [number, number] = [0, 0];
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    if (!/[MLHVQCAZ]/.test(cmd)) throw new Error(`relative or unknown command ${cmd} in ${d.slice(0, 40)}`);
    if (cmd === 'Z') continue;
    if (cmd === 'H') cur = [num(), cur[1]];
    else if (cmd === 'V') cur = [cur[0], num()];
    else if (cmd === 'A') {
      const rx = num(), ry = num();
      if (rx !== ry) throw new Error('elliptical arc');
      i += 1;
      const large = num(), sweep = num();
      const end: [number, number] = [num(), num()];
      pts.push(...arcPoints(cur, end, rx, large, sweep));
      cur = end;
    } else {
      const n = cmd === 'Q' ? 2 : cmd === 'C' ? 3 : 1;
      for (let k = 0; k < n; k++) { cur = [num(), num()]; pts.push(cur); }
    }
    pts.push(cur);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** A shape's painted reach: its path box grown by half its line width or by its `grow`. */
const shapeBounds = (s: SelectedArtShape) => {
  const b = pathBounds(s.d), pad = s.line ? s.line / 2 : (s.grow ?? 0);
  return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
};

describe('SELECTED_ART', () => {
  it('designs the six glyphs whose font has no good filled form', () => {
    for (const g of SIX) expect(selectedArtFor(g), g).toBeDefined();
  });

  it('names glyphs that exist in the font <Icon> draws them in, measured on the scale <Icon> gives them', () => {
    for (const [glyph, art] of Object.entries(SELECTED_ART)) {
      expect(hasMaterialSymbol(glyph), `${glyph} exists`).toBe(true);
      // If the icon owner rebalances a glyph, its art (measured on the drawn glyph) must be measured again.
      expect(art.drawnAs.scale, `${glyph} optical scale`).toBe(iconOpticalScale(glyph, art.drawnAs.font));
      expect(art.shapes.length, glyph).toBeGreaterThan(0);
      expect(art.note.length, glyph).toBeGreaterThan(0);
    }
  });

  it('keeps every shape and cut inside the 0–100 box, in absolute commands', () => {
    for (const [glyph, art] of Object.entries(SELECTED_ART)) {
      for (const s of [...art.shapes, ...(art.cuts ?? [])]) {
        const b = shapeBounds(s);
        expect(b.x0, `${glyph} ${s.d.slice(0, 24)}`).toBeGreaterThanOrEqual(0);
        expect(b.y0, `${glyph} ${s.d.slice(0, 24)}`).toBeGreaterThanOrEqual(0);
        expect(b.x1, `${glyph} ${s.d.slice(0, 24)}`).toBeLessThanOrEqual(100);
        expect(b.y1, `${glyph} ${s.d.slice(0, 24)}`).toBeLessThanOrEqual(100);
        if (s.opacity !== undefined) expect(s.opacity).toBeGreaterThan(0);
      }
    }
  });

  it('holds the picks: search two-tone (the whole lens one disc in the lighter tone), spend the plain coin', () => {
    // search: the glyph at rest over one full disc in the second shade, nothing knocked out.
    expect(SELECTED_ART_TONE).toBe(0.4);
    const search = SELECTED_ART.search;
    expect(search.outline).toBe('rest');
    expect(search.cuts ?? []).toHaveLength(0);
    expect(search.shapes).toHaveLength(1);
    const [disc] = search.shapes;
    expect(disc.opacity).toBe(SELECTED_ART_TONE);
    expect(disc.line).toBeUndefined();
    expect(disc.d).toBe(circlePath(SEARCH_LENS.cx, SEARCH_LENS.cy, SEARCH_LENS.inner));
    // Its edge on the ring's stroke centre: the inner edge grown by half the ring's stroke.
    expect(SEARCH_LENS.inner + (disc.grow ?? 0)).toBeCloseTo((SEARCH_LENS.inner + SEARCH_LENS.outer) / 2, 1);
    // Traces is two-tone the same way: the frame's inside one tile in the lighter tone, the bars at rest.
    const traces = SELECTED_ART.view_timeline;
    expect(traces.outline).toBe('rest');
    expect(traces.shapes.map((sh) => sh.opacity)).toEqual([SELECTED_ART_TONE]);
    expect(traces.cuts ?? []).toHaveLength(0);
    // Every other entry is solid ink: search and Traces are the two-tone forms.
    for (const [glyph, art] of Object.entries(SELECTED_ART)) if (glyph !== 'search' && glyph !== 'view_timeline') expect(art.shapes.every((sh) => sh.opacity === undefined), glyph).toBe(true);
    // attach_money: one coin, one knocked-out sign, nothing left in ink outside the coin.
    expect(SELECTED_ART.attach_money.shapes).toHaveLength(1);
    expect(SELECTED_ART.attach_money.shapes[0].fillRule).toBeUndefined();
    expect(SELECTED_ART.attach_money.cuts).toHaveLength(1);
  });

  it('draws only up to the size it was measured on, then keeps the font form', () => {
    expect(SELECTED_ART_MAX_PX).toBe(20);
    expect(selectedArtFor('monitoring', 16)).toBeDefined();
    expect(selectedArtFor('monitoring', 20)).toBeDefined();
    expect(selectedArtFor('monitoring', 24)).toBeUndefined();
    expect(selectedArtFor('forum', 24)).toBeDefined();
    expect(selectedArtFor('forum', 28)).toBeUndefined();
  });

  it('returns undefined for a glyph with no art, inherited names included', () => {
    for (const g of ['home', 'settings', 'rocket_launch', 'not_a_glyph', 'toString', '__proto__', 'constructor']) expect(selectedArtFor(g), g).toBeUndefined();
  });
});

describe('path helpers', () => {
  it('draw closed circles, bounded arcs, polygons, lines and round rectangles in absolute commands', () => {
    const c = pathBounds(circlePath(50, 50, 20));
    for (const [k, v] of Object.entries({ x0: 30, y0: 30, x1: 70, y1: 70 })) expect(c[k as keyof typeof c]).toBeCloseTo(v, 5);
    expect(circlePath(50, 50, 20).endsWith('Z')).toBe(true);
    const arc = pathBounds(arcPath(50, 50, 10, 180, 270));
    expect([arc.x0, arc.y0, arc.x1, arc.y1].map((v) => Math.round(v * 1000) / 1000)).toEqual([40, 40, 50, 50]);
    expect(polyPath([[1, 2], [3, 4]])).toBe('M1 2L3 4Z');
    expect(linePath([[1, 2], [3, 4]])).toBe('M1 2L3 4');
    expect(pathBounds(roundRectPath(10, 20, 30, 40, 2))).toEqual({ x0: 10, y0: 20, x1: 30, y1: 40 });
  });
});
