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

// The DOM side of the Fleet map's room for the face (other squares
// adjust their position to make some space): `useFleetMapPhysics` on a small grid whose cells have a layout
// (mocked `offsetLeft`, `offsetTop`, `offsetWidth`, `offsetHeight`; jsdom has none) and a hand-driven
// `requestAnimationFrame`. A face measures the homes once; the frames write `translate` on the `[data-fleet-shift]`
// paint wrappers and never on the buttons; at rest the loop stops on the exact lens and schedules nothing; the leave
// ends with no inline style; reduced motion writes nothing and schedules no frame; a new layout under a face places the
// lens at once; unmount cancels the frame. A hook that measures in the loop, moves the hit boxes, never rests or leaves
// a style behind fails here.
import React, { useMemo, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { ACC_EASE_ENTER, ACC_EASE_STANDARD } from '../../../../ui/shared/motion.ts';
import { lensOf, lensOffset, type FleetMapFaceTween } from '../fleetMapPhysics.ts';
import { useFleetMapPhysics } from '../useFleetMapPhysics.ts';
import { lensOffsetY } from '../fleetMapPhysics.ts';
import type { FleetMapPhysicsHandle } from '../useFleetMapPhysics.ts';

const TWEEN: FleetMapFaceTween = { inMs: 200, inEase: ACC_EASE_ENTER, outMs: 160, outEase: ACC_EASE_STANDARD };
const SIZE = 14;
const GAP = 4;
const HEAD = 24;
const PITCH = SIZE + GAP;
const ROWS = 3;
/** jsdom's `devicePixelRatio`. */
const LENS = lensOf({ size: SIZE, gap: GAP, head: HEAD, dpr: 1 });

const idOf = (r: number, c: number) => `a-${r}-${c}`;

const Grid: React.FC<{ cols: number; facedId: string | null; reduce?: boolean }> = ({ cols, facedId, reduce = false }) => {
  const gridRef = useRef<HTMLDivElement>(null);
  const cells = useMemo(() => Array.from({ length: ROWS * cols }, (_, i) => ({ r: Math.floor(i / cols), c: i % cols })), [cols]);
  const ids = useMemo(() => cells.map(({ r, c }) => idOf(r, c)), [cells]);
  useFleetMapPhysics({ gridRef, facedId, ids, size: SIZE, gap: GAP, head: HEAD, reduce, tween: TWEEN });
  return (
    <div ref={gridRef} data-grid="">
      {cells.map(({ r, c }) => (
        <button key={idOf(r, c)} type="button" data-agent-id={idOf(r, c)} data-row={r} data-col={c}>
          <span data-fleet-shift="" />
        </button>
      ))}
    </div>
  );
};

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let now = 0;
let reads = 0;

beforeEach(() => {
  frames = new Map();
  nextFrame = 1;
  now = 1000;
  reads = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  // A layout for the cells: each button sits at its column and row, one pitch a step.
  const axis = (key: 'col' | 'row') =>
    function (this: HTMLElement) {
      const v = Number(this.dataset[key]);
      return Number.isFinite(v) ? v * PITCH : 0;
    };
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    reads += 1;
    return axis('col').call(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(axis('row'));
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.col ? PITCH : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.row ? PITCH : 0;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const buttons = () => [...document.querySelectorAll<HTMLElement>('[data-grid] > [data-agent-id]')];
const shiftOf = (r: number, c: number) => document.querySelector<HTMLElement>(`[data-agent-id="${idOf(r, c)}"] > [data-fleet-shift]`)!;

/** Snapshot all `[data-fleet-shift]` elements once so grid assertions do one DOM walk instead of R*C queries. */
function expectGridShifts(rows: number, cols: number, want: (r: number, c: number) => string) {
  const byCell = new Map<string, string>();
  for (const el of document.querySelectorAll<HTMLElement>('[data-grid] > [data-agent-id]')) {
    const shift = el.querySelector<HTMLElement>('[data-fleet-shift]');
    if (shift) byCell.set(`${el.dataset.row},${el.dataset.col}`, shift.style.translate);
  }
  const mismatches: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const got = byCell.get(`${r},${c}`);
      const expected = want(r, c);
      if (got !== expected) mismatches.push(`(${r}, ${c}): ${JSON.stringify(got)} !== ${JSON.stringify(expected)}`);
    }
  }
  expect(mismatches).toEqual([]);
}
/** The lens around the face at (r0, c0), as the hook writes it. */
const lensAt = (r0: number, c0: number) => (r: number, c: number) => {
  const v = r === r0 && c === c0 ? 0 : lensOffset(LENS, c - c0, r - r0);
  return v === 0 ? '' : `${v}px 0`;
};

/** Runs the scheduled frames, 16ms apart, until none is scheduled; checks the buttons on every frame. */
function runToRest(limit = 200) {
  let n = 0;
  while (frames.size && n < limit) {
    now += 16;
    const due = [...frames.values()];
    frames.clear();
    act(() => due.forEach((cb) => cb(now)));
    n += 1;
    for (const b of buttons()) expect(b.style.translate || b.style.transform || b.style.willChange).toBe('');
  }
  return n;
}

describe('useFleetMapPhysics', () => {
  it('measures once, moves only the paint wrappers, stops on the exact lens, and leaves no style behind', () => {
    const cols = 15;
    const { rerender } = render(<Grid cols={cols} facedId={null} />);
    expect(frames.size).toBe(0);
    expect(reads).toBe(0);

    rerender(<Grid cols={cols} facedId={idOf(1, 7)} />);
    expect(reads).toBe(ROWS * cols);
    expect(frames.size).toBe(1);
    // Two frames in, the first neighbour is on its way, and only on its wrapper.
    now += 16;
    act(() => [...frames.values()].forEach((cb) => (frames.clear(), cb(now))));
    now += 16;
    act(() => [...frames.values()].forEach((cb) => (frames.clear(), cb(now))));
    const mid = parseFloat(shiftOf(1, 8).style.translate);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(LENS.u1);
    const n = runToRest();
    expect(n).toBeLessThan(40);
    expect(frames.size).toBe(0);
    const want = lensAt(1, 7);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < cols; c++) expect(shiftOf(r, c).style.translate, `(${r}, ${c})`).toBe(want(r, c));
    expect(shiftOf(1, 8).style.translate).toBe('5px 0');
    expect(shiftOf(0, 8).style.translate).toBe('2px 0');
    expect(shiftOf(0, 7).style.translate).toBe('');

    // The next face reads the same homes: no new measure.
    rerender(<Grid cols={cols} facedId={idOf(1, 8)} />);
    runToRest();
    expect(reads).toBe(ROWS * cols);
    const next = lensAt(1, 8);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < cols; c++) expect(shiftOf(r, c).style.translate, `(${r}, ${c})`).toBe(next(r, c));

    // The leave: home, then no inline style anywhere and nothing scheduled.
    rerender(<Grid cols={cols} facedId={null} />);
    expect(frames.size).toBe(1);
    runToRest();
    expect(frames.size).toBe(0);
    for (const s of document.querySelectorAll<HTMLElement>('[data-fleet-shift]')) expect(s.style.translate).toBe('');
  });

  it('writes nothing and schedules no frame under reduced motion', () => {
    const { rerender } = render(<Grid cols={15} facedId={null} reduce />);
    rerender(<Grid cols={15} facedId={idOf(1, 7)} reduce />);
    expect(frames.size).toBe(0);
    expect(reads).toBe(0);
    for (const s of document.querySelectorAll<HTMLElement>('[data-fleet-shift]')) expect(s.style.translate).toBe('');
  });

  it('places the lens at once on a new layout under a face (a resize or a new list replays nothing)', () => {
    const { rerender } = render(<Grid cols={15} facedId={null} />);
    rerender(<Grid cols={15} facedId={idOf(1, 7)} />);
    runToRest();
    rerender(<Grid cols={16} facedId={idOf(1, 7)} />);
    expect(frames.size).toBe(0);
    expect(reads).toBe(ROWS * 15 + ROWS * 16);
    const want = lensAt(1, 7);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < 16; c++) expect(shiftOf(r, c).style.translate, `(${r}, ${c})`).toBe(want(r, c));
  });

  it('cancels its frame on unmount', () => {
    const { rerender, unmount } = render(<Grid cols={15} facedId={null} />);
    rerender(<Grid cols={15} facedId={idOf(1, 7)} />);
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
  });
});

// A head of the gear's Map face size, with its height. A head 1px or more taller than the square
// lifts the squares above and below, written with the horizontal offset (`Xpx Ypx`; `Xpx 0` where nothing lifts, as
// before); today's head with its real height writes today's strings; `paintAt` says what a client point lies on at rest
// while a face shows (a paint, the half gap beside one, or nothing), through the faced
// cell's button, and `undefined` without a face, under reduced motion or in an inert layout.
const TALL = 40;
const TALL_H = (TALL * 17) / 28;
const TALL_LENS = lensOf({ size: SIZE, gap: GAP, head: TALL, headH: TALL_H, dpr: 1 });
/** Where the page sits in the window, px: the client rects are the layout's, moved by this. */
const PAGE = { x: 120, y: 64 };

const FaceGrid: React.FC<{
  rows: number;
  cols: number;
  facedId: string | null;
  head: number;
  headH?: number;
  clear?: number;
  tween?: FleetMapFaceTween;
  reduce?: boolean;
  dpr?: number;
  onHandle?: (h: FleetMapPhysicsHandle) => void;
}> = ({ rows, cols, facedId, head, headH, clear, tween = TWEEN, reduce = false, dpr, onHandle }) => {
  const gridRef = useRef<HTMLDivElement>(null);
  const cells = useMemo(() => Array.from({ length: rows * cols }, (_, i) => ({ r: Math.floor(i / cols), c: i % cols })), [rows, cols]);
  const ids = useMemo(() => cells.map(({ r, c }) => idOf(r, c)), [cells]);
  const handle = useFleetMapPhysics({ gridRef, facedId, ids, size: SIZE, gap: GAP, head, headH, clear, reduce, tween, dpr });
  onHandle?.(handle);
  return (
    <div ref={gridRef} data-grid="">
      {cells.map(({ r, c }) => (
        <button key={idOf(r, c)} type="button" data-agent-id={idOf(r, c)} data-row={r} data-col={c}>
          <span data-fleet-shift="" />
        </button>
      ))}
    </div>
  );
};

/** The client rect of a cell's button: its layout box, moved by the page and scaled by `zoom` (an ancestor's transform). */
const rectOf = (zoom: number) =>
  function (this: HTMLElement) {
    const c = Number(this.dataset.col);
    const r = Number(this.dataset.row);
    if (!Number.isFinite(c) || !Number.isFinite(r)) return new DOMRect(0, 0, 0, 0);
    return new DOMRect(PAGE.x + c * PITCH * zoom, PAGE.y + r * PITCH * zoom, PITCH * zoom, PITCH * zoom);
  };

describe('useFleetMapPhysics: the face size (`[map face size]`)', () => {
  it('lifts the squares above and below a tall head: `Xpx Ypx` where it lifts, `Xpx 0` where it only slides, the exact lens at rest, and no style after the leave', () => {
    const rows = 11;
    const cols = 31;
    const { rerender } = render(<FaceGrid rows={rows} cols={cols} facedId={null} head={TALL} headH={TALL_H} />);
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(5, 15)} head={TALL} headH={TALL_H} />);
    runToRest();
    expect(frames.size).toBe(0);
    let lifted = 0;
    expectGridShifts(rows, cols, (r, c) => {
      const x = r === 5 && c === 15 ? 0 : lensOffset(TALL_LENS, c - 15, r - 5);
      const y = r === 5 && c === 15 ? 0 : lensOffsetY(TALL_LENS, c - 15, r - 5);
      if (y !== 0) lifted += 1;
      return x === 0 && y === 0 ? '' : y === 0 ? `${x}px 0` : `${x}px ${y}px`;
    });
    expect(lifted).toBeGreaterThan(6);
    // The square straight above the face rises by half the head's height over the square's, rounded to the device pixel.
    expect(shiftOf(4, 15).style.translate).toBe(`0px ${-Math.round((TALL_H - SIZE) / 2)}px`);
    expect(shiftOf(5, 16).style.translate).toBe(`${(TALL - SIZE) / 2}px 0`);
    rerender(<FaceGrid rows={rows} cols={cols} facedId={null} head={TALL} headH={TALL_H} />);
    runToRest();
    for (const el of document.querySelectorAll<HTMLElement>('[data-fleet-shift]')) expect(el.style.translate).toBe('');
  });

  it('writes today’s strings for today’s head with its real height (0.57px taller than the square: no room above and below)', () => {
    const { rerender } = render(<FaceGrid rows={ROWS} cols={15} facedId={null} head={HEAD} headH={(HEAD * 17) / 28} />);
    rerender(<FaceGrid rows={ROWS} cols={15} facedId={idOf(1, 7)} head={HEAD} headH={(HEAD * 17) / 28} />);
    runToRest();
    expectGridShifts(ROWS, 15, lensAt(1, 7));
  });

  it('says what a client point lies on at rest while a face shows, through the faced button, with one function for the hook’s life', () => {
    for (const zoom of [1, 2]) {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(rectOf(zoom));
      const handles: FleetMapPhysicsHandle[] = [];
      const keep = (h: FleetMapPhysicsHandle) => handles.push(h);
      const { rerender, unmount } = render(<FaceGrid rows={11} cols={31} facedId={null} head={TALL} headH={TALL_H} onHandle={keep} />);
      const at = (x: number, y: number) => handles[0].paintAt(PAGE.x + x * zoom, PAGE.y + y * zoom);
      const cx = 15 * PITCH + PITCH / 2;
      const cy = 5 * PITCH + PITCH / 2;
      expect(at(cx, cy)).toBe(undefined);
      rerender(<FaceGrid rows={11} cols={31} facedId={idOf(5, 15)} head={TALL} headH={TALL_H} onHandle={keep} />);
      // The face's own cell is within half a gap of its own (hidden) paint; inside its head past that, nothing is painted
      // (the page's DOM gives that to the face: its room).
      expect(at(cx, cy)).toEqual({ id: idOf(5, 15), on: 'near' });
      expect(at(cx + 12, cy)).toBe(null);
      // The row neighbour's paint at rest, 13px out, sits over the next cell's button: it names the neighbour, not that cell.
      const u1 = lensOffset(TALL_LENS, 1, 0);
      const x = 16 * PITCH + PITCH / 2 + u1 + SIZE / 2 - 1;
      expect(Math.floor(x / PITCH)).toBe(17);
      expect(at(x, cy)).toEqual({ id: idOf(5, 16), on: 'paint' });
      // Just past its far edge (the pressed gap to the next square is 2px here): the nearer paint, the neighbour's.
      expect(at(16 * PITCH + PITCH / 2 + u1 + SIZE / 2 + 0.5, cy)).toEqual({ id: idOf(5, 16), on: 'near' });
      // The square lifted over the head's top names itself, from its painted place.
      expect(at(cx, 4 * PITCH + PITCH / 2 + lensOffsetY(TALL_LENS, 0, -1) - SIZE / 2 + 1)).toEqual({ id: idOf(4, 15), on: 'paint' });
      // Far off the map: nothing.
      expect(at(-3 * PITCH, -3 * PITCH)).toBe(null);
      rerender(<FaceGrid rows={11} cols={31} facedId={null} head={TALL} headH={TALL_H} onHandle={keep} />);
      expect(at(cx, cy)).toBe(undefined);
      expect(new Set(handles).size).toBe(1);
      expect(new Set(handles.map((h) => h.paintAt)).size).toBe(1);
      unmount();
      vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
    }
  });

  it('answers undefined (nothing active) under reduced motion or in an inert layout', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(rectOf(1));
    let handle: FleetMapPhysicsHandle | null = null;
    const keep = (h: FleetMapPhysicsHandle) => (handle = h);
    const { rerender, unmount } = render(<FaceGrid rows={11} cols={31} facedId={idOf(5, 15)} head={TALL} headH={TALL_H} reduce onHandle={keep} />);
    expect(handle!.paintAt(PAGE.x + 15 * PITCH + PITCH / 2, PAGE.y + 5 * PITCH + PITCH / 2)).toBe(undefined);
    rerender(<FaceGrid rows={11} cols={31} facedId={null} head={TALL} headH={TALL_H} reduce onHandle={keep} />);
    unmount();
    // jsdom's own layout: every offset 0.
    for (const key of ['offsetLeft', 'offsetTop', 'offsetWidth', 'offsetHeight'] as const) vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(0);
    const second = render(<FaceGrid rows={11} cols={31} facedId={null} head={TALL} headH={TALL_H} onHandle={keep} />);
    second.rerender(<FaceGrid rows={11} cols={31} facedId={idOf(5, 15)} head={TALL} headH={TALL_H} onHandle={keep} />);
    expect(frames.size).toBe(0);
    expect(handle!.paintAt(PAGE.x + 15 * PITCH + PITCH / 2, PAGE.y + 5 * PITCH + PITCH / 2)).toBe(undefined);
    for (const el of document.querySelectorAll<HTMLElement>('[data-fleet-shift]')) expect(el.style.translate).toBe('');
    second.unmount();
  });
});

// The clear space (the halo where wider than the gap) and the face's tween reach the springs per
// layout: a new face size lays the lens out again at once under the face, and the face that follows grows on its tween.
describe('useFleetMapPhysics: the clear space and the tween per layout (`[map face room]`)', () => {
  it('widens the first neighbour’s push by the clear space past the gap, and lays out again on a new tween', () => {
    const rows = 5;
    const cols = 31;
    const slow: FleetMapFaceTween = { ...TWEEN, inMs: 280, outMs: 220 };
    const { rerender } = render(<FaceGrid rows={rows} cols={cols} facedId={null} head={TALL} headH={TALL_H} />);
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(2, 15)} head={TALL} headH={TALL_H} />);
    runToRest();
    expect(shiftOf(2, 16).style.translate).toBe(`${(TALL - SIZE) / 2}px 0`);
    // A 6px clear space (2px past the gap): the row neighbour 2px further out, placed at once under the face.
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(2, 15)} head={TALL} headH={TALL_H} clear={GAP + 2} tween={slow} />);
    expect(frames.size).toBe(0);
    expect(shiftOf(2, 16).style.translate).toBe(`${(TALL - SIZE) / 2 + 2}px 0`);
    // The next face moves the fleet on the new layout and comes to rest on its lens.
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(2, 5)} head={TALL} headH={TALL_H} clear={GAP + 2} tween={slow} />);
    expect(frames.size).toBe(1);
    runToRest();
    expect(shiftOf(2, 6).style.translate).toBe(`${(TALL - SIZE) / 2 + 2}px 0`);
    expect(shiftOf(2, 16).style.translate).toBe('');
  });
});

// The page's pixel ratio reaches the springs, so a window moved to a screen
// with another ratio lays the lens out again on that ratio's device pixels, as the page's room spans do.
describe('useFleetMapPhysics: the pixel ratio (`[map face room]`)', () => {
  it('lays the lens out again on a new device pixel ratio, at once under the face', () => {
    const rows = 7;
    const cols = 31;
    const at = (dpr: number) => lensOf({ size: SIZE, gap: GAP, head: TALL, headH: TALL_H, dpr });
    const want = (dpr: number) => (r: number, c: number) => {
      const x = r === 3 && c === 15 ? 0 : lensOffset(at(dpr), c - 15, r - 3);
      const y = r === 3 && c === 15 ? 0 : lensOffsetY(at(dpr), c - 15, r - 3);
      return x === 0 && y === 0 ? '' : y === 0 ? `${x}px 0` : `${x}px ${y}px`;
    };
    const { rerender } = render(<FaceGrid rows={rows} cols={cols} facedId={null} head={TALL} headH={TALL_H} dpr={1} />);
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(3, 15)} head={TALL} headH={TALL_H} dpr={1} />);
    runToRest();
    let differs = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (want(1)(r, c) !== want(2)(r, c)) differs += 1;
    expect(differs).toBeGreaterThan(0);
    expectGridShifts(rows, cols, want(1));
    rerender(<FaceGrid rows={rows} cols={cols} facedId={idOf(3, 15)} head={TALL} headH={TALL_H} dpr={2} />);
    expect(frames.size).toBe(0);
    expectGridShifts(rows, cols, want(2));
  });
});
