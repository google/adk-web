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

// Guards the ADK mark's entrance story (a loading animation that draws the icon), against the asset itself (`images/logos/adk.svg`,
// parsed here): the story starts blank, ends with every pixel of the mark's ink shown, never hides ink it has drawn, and
// keeps each mark hidden until its own beat. Its keyframes animate `clip-path` alone, so the mark never moves, scales,
// fades or blurs, and its clocks stay inside the icon engine's ceiling and the skill's pace for reading.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawVertices, prepareStory, windingAt } from '../../../styles/iconEffects/iconDraw.ts';
import { ICON_FX_MAX_MS } from '../../../styles/iconEffects/iconEffects.ts';
import type { IconPt } from '../../../styles/iconEffects/iconStrokes.ts';
import { ADK_LOGO_SRC } from '../../core/glyphs.ts';
import {
  ACC_BRAND_MARK_BEATS,
  ACC_BRAND_MARK_BOX,
  ACC_BRAND_MARK_CLOCK_MS,
  ACC_BRAND_MARK_DRAW_MS,
  ACC_BRAND_MARK_STORY,
  brandMarkDrawKeyframes,
} from '../brandMarkStory.ts';

type Pt = [number, number];

/** A path's `d` as closed polygons in asset units; curves flattened. The asset uses absolute M, L, H, V, C and Z only. */
const polygonsOf = (d: string): Pt[][] => {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+/g) ?? [];
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0, y = 0, i = 0, cmd = '';
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
    else if (cmd === 'Z') throw new Error('a number after Z');
    if (cmd === 'M') {
      x = num(); y = num();
      cur = [[x, y]];
      out.push(cur);
      cmd = 'L';
    } else if (cmd === 'L') {
      x = num(); y = num();
      cur.push([x, y]);
    } else if (cmd === 'H') {
      x = num();
      cur.push([x, y]);
    } else if (cmd === 'V') {
      y = num();
      cur.push([x, y]);
    } else if (cmd === 'C') {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
      for (let k = 1; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        cur.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
      }
      x = x3; y = y3;
    } else if (cmd !== 'Z') throw new Error(`unsupported path command ${cmd}`);
  }
  return out;
};

const svg = fs.readFileSync(path.resolve(__dirname, '../../../../public', ADK_LOGO_SRC), 'utf8');
const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"[^>]*fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => ({ polygons: polygonsOf(m[1]), fill: m[2].toUpperCase() }));

/** The asset's seven paths, by the mark each belongs to (their order and colours in the file). */
type Mark = keyof typeof ACC_BRAND_MARK_BEATS;
const MARK_OF_PATH: Mark[] = ['angleLeft', 'angleRight', 'head', 'bracket', 'head', 'eyes', 'eyes'];

/** Sample points on a quarter-unit grid, at cell centres, with the mark whose ink holds them. */
const STEP = 0.25;
const N = ACC_BRAND_MARK_BOX / STEP;
const inkAt: (Mark | null)[] = [];
for (let r = 0; r < N; r++) {
  for (let c = 0; c < N; c++) {
    const p: IconPt = [(c + 0.5) * STEP, (r + 0.5) * STEP];
    const hit = paths.findIndex((pathOf) => pathOf.polygons.some((poly) => windingAt(poly, p) !== 0));
    inkAt.push(hit < 0 ? null : MARK_OF_PATH[hit]);
  }
}
interface Sample { pct: IconPt; mark: Mark; interior: boolean }
const samples: Sample[] = [];
inkAt.forEach((mark, i) => {
  if (!mark) return;
  const r = Math.floor(i / N), c = i % N;
  // Interior: all eight neighbours are ink too, so the point sits a quarter unit or more inside the ink's edge.
  let interior = r > 0 && c > 0 && r < N - 1 && c < N - 1;
  for (let dr = -1; interior && dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!inkAt[(r + dr) * N + c + dc]) interior = false;
  samples.push({ pct: [((c + 0.5) * STEP * 100) / ACC_BRAND_MARK_BOX, ((r + 0.5) * STEP * 100) / ACC_BRAND_MARK_BOX], mark, interior });
});

/** The clip polygon at every 10ms of the clock, as the keyframes sample it. */
const prepared = prepareStory(ACC_BRAND_MARK_STORY);
const TIMES = Array.from({ length: ACC_BRAND_MARK_DRAW_MS / 10 + 1 }, (_, i) => i * 10);
const clips = TIMES.map((ms) => drawVertices(prepared, { ms, bloom: 0 }));
const shown = (k: number, s: Sample) => windingAt(clips[k], s.pct) !== 0;
/** Room for the geometry cases when the machine is busy. */
const SLOW = 30_000;

describe('the ADK mark’s entrance story', () => {
  it('reads the asset it draws: seven paths in the four brand colours, in a 32-unit box', () => {
    expect(svg).toContain(`viewBox="0 0 ${ACC_BRAND_MARK_BOX} ${ACC_BRAND_MARK_BOX}"`);
    expect(paths.map((p) => p.fill)).toEqual(['#EA4335', '#EA4335', '#34A853', '#FBBC04', '#4285F4', '#4285F4', '#4285F4']);
    expect(paths.every((p) => p.polygons.length === 1)).toBe(true);
    // Enough samples of every mark for the checks below to mean something.
    for (const mark of Object.keys(ACC_BRAND_MARK_BEATS) as Mark[]) {
      expect(samples.filter((s) => s.mark === mark).length, mark).toBeGreaterThan(60);
      expect(samples.filter((s) => s.mark === mark && s.interior).length, mark).toBeGreaterThan(15);
    }
  });

  it('says what the mark is before how it is drawn', () => {
    expect(ACC_BRAND_MARK_STORY.means).toMatch(/^the ADK mark: a sign/);
    expect(ACC_BRAND_MARK_STORY.says).toMatch(/written top to bottom/);
  });

  it('starts blank and ends with all of the mark’s ink shown, so nothing changes when the clip lets go', () => {
    expect(samples.filter((s) => shown(0, s))).toEqual([]);
    const last = clips.length - 1;
    expect(samples.filter((s) => !shown(last, s))).toEqual([]);
  });

  it('never hides ink it has drawn', () => {
    // Every third sample, at every keyframe: about a thousand points spread over the whole mark.
    const hidden: string[] = [];
    samples.forEach((s, i) => {
      if (i % 3) return;
      let seen = false;
      for (let k = 0; k < clips.length; k++) {
        const now = shown(k, s);
        if (seen && !now) hidden.push(`${s.mark} ${s.pct.map((v) => v.toFixed(1)).join(',')} at ${TIMES[k]}ms`);
        seen ||= now;
      }
    });
    expect(hidden).toEqual([]);
  }, SLOW);

  it('keeps each mark hidden until its own beat, and has drawn it by the beat’s end', () => {
    for (const [mark, [from, to]] of Object.entries(ACC_BRAND_MARK_BEATS) as [Mark, readonly [number, number]][]) {
      const own = samples.filter((s) => s.mark === mark);
      // Hidden as its beat starts; drawn ink is never hidden again (the case above), so it was hidden until then.
      const start = TIMES.indexOf(from);
      expect(own.filter((s) => shown(start, s)).length, `${mark} at ${from}ms`).toBe(0);
      const end = TIMES.indexOf(to);
      expect(own.filter((s) => !shown(end, s)).length, `${mark} at ${to}ms`).toBe(0);
    }
  });

  it('is written top to bottom, each beat long enough to read, inside the icon engine’s clock', () => {
    const beats = Object.values(ACC_BRAND_MARK_BEATS);
    // In order, each starting before the one before it ends: one movement.
    beats.slice(1).forEach(([from], i) => {
      expect(from).toBeGreaterThan(beats[i][0]);
      expect(from).toBeLessThan(beats[i][1]);
    });
    // The skill's pace for reading: a beat a person must see lasts about 250ms or more.
    for (const [from, to] of beats) expect(to - from).toBeGreaterThanOrEqual(250);
    expect(ACC_BRAND_MARK_DRAW_MS).toBe(Math.max(...beats.map(([, to]) => to)));
    // The clock: the drawing, then the rest frame held 20ms, as the engine holds a story's end.
    expect(ACC_BRAND_MARK_CLOCK_MS).toBe(ACC_BRAND_MARK_DRAW_MS + 20);
    expect(ACC_BRAND_MARK_CLOCK_MS).toBeLessThanOrEqual(ICON_FX_MAX_MS);
    // The first ink shows in the first frame: nothing eases in.
    expect(samples.some((s) => shown(TIMES.indexOf(20), s))).toBe(true);
    // The head leads: half of it is there before anything else starts.
    const head = samples.filter((s) => s.mark === 'head');
    expect(head.filter((s) => shown(TIMES.indexOf(ACC_BRAND_MARK_BEATS.eyes[0]), s)).length / head.length).toBeGreaterThan(0.5);
  });

  it('animates the clip alone, one polygon of one vertex count, so the mark never moves, scales, fades or blurs', () => {
    const keyframes = brandMarkDrawKeyframes();
    expect(keyframes).toBe(brandMarkDrawKeyframes());
    keyframes.forEach((frame, i) => {
      expect(Object.keys(frame).sort()).toEqual(['clipPath', 'offset']);
      if (i) expect(frame.offset as number).toBeGreaterThan(keyframes[i - 1].offset as number);
    });
    expect(keyframes[0].offset).toBe(0);
    expect(keyframes[keyframes.length - 1].offset).toBe(1);
    // The drawing: one polygon every 10ms, the same the checks above read.
    const drawn = keyframes.slice(0, TIMES.length);
    expect(drawn.map((frame) => Math.round((frame.offset as number) * ACC_BRAND_MARK_CLOCK_MS))).toEqual(TIMES);
    const counts = new Set<number>();
    for (const frame of drawn) {
      const clip = frame.clipPath as string;
      expect(clip.startsWith('polygon(nonzero, ')).toBe(true);
      counts.add(clip.split(',').length);
    }
    // The browser interpolates between two polygons only when they have the same number of vertices.
    expect(counts.size).toBe(1);
  });

  it('carries no clip once the drawing completes, so the last frames painted are the rest frame', () => {
    const keyframes = brandMarkDrawKeyframes();
    const rest = keyframes.slice(TIMES.length);
    expect(rest.map((frame) => frame.clipPath)).toEqual(['none', 'none']);
    // The clip goes within half a millisecond of the last stroke's end, and stays off to the clock's end.
    const landed = (rest[0].offset as number) * ACC_BRAND_MARK_CLOCK_MS;
    expect(landed).toBeGreaterThan(ACC_BRAND_MARK_DRAW_MS);
    expect(landed).toBeLessThan(ACC_BRAND_MARK_DRAW_MS + 0.5);
    expect(rest[1].offset).toBe(1);
  });
});
