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
 * The Fleet map's squares make room for the face: the DOM side of
 * `fleetMapPhysics.ts`. It measures each cell's home in layout px once per layout (the first face after a mount, a new
 * list, a resize, a new face size with its height, clear space and tween; never in the frame loop), feeds the faced cell
 * to the core, runs one frame loop while anything moves, and writes each square's offset to its paint wrapper
 * (`[data-fleet-shift]`, inside the cell's button) as an inline `translate`, never through React state: `4px 0` while
 * the offset is horizontal, as before, `4px -2px` once a tall head lifts it. The buttons, the hit boxes, never move. At
 * rest the loop stops on the exact rest values, and an offset of 0 leaves no inline style behind. Reduced motion: no
 * offsets and no loop. A layout with no geometry (jsdom: every offset 0) is inert. `paintAt` says what a client point
 * lies on at rest while a face shows (a square's paint, the half gap beside one, or nothing), so the page opens the
 * square a pointer is on even when its paint sits far from its button, and opens none on empty space; `undefined` when
 * nothing is active (no face, reduced motion, no geometry), so the page falls back to the cell under the pointer.
 */
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { createFleetMapPhysics, type FleetMapCell, type FleetMapFaceTween } from './fleetMapPhysics.ts';

/** What a client point lies on at rest while a face shows: a square's id, on its paint or within half the gap of it. */
export interface FleetMapPaint {
  id: string;
  on: 'paint' | 'near';
}

/** Offsets are written to a ten-thousandth of a px (a rest offset of 1/3px at DPR 3 lands within 0.0002 device px); a smaller change writes nothing. */
const WRITE_STEP = 10000;

interface FleetMapLayout {
  grid: HTMLElement | null;
  size: number;
  gap: number;
  /** The face's head width, px. */
  head: number;
  /** The face's head height, px; absent, no room above and below. */
  headH?: number;
  /** The clear space the head keeps, px: the gap, or the face's halo where wider. */
  clear?: number;
  reduce: boolean;
  /** The face's tween for this head (it lengthens with the head). */
  tween: FleetMapFaceTween;
  /** The device pixel ratio the lens rounds to; absent, the window's at measure time. */
  dpr?: number;
}

/** The driver: the core, the cells' wrappers, and the one frame loop. Framework-free, so the hook only calls it. */
function createFleetMapDriver(tween: FleetMapFaceTween) {
  const physics = createFleetMapPhysics(tween);
  let layout: FleetMapLayout = { grid: null, size: 0, gap: 0, head: 0, reduce: false, tween };
  let els: (HTMLElement | null)[] = [];
  let buttons: HTMLElement[] = [];
  let homes: FleetMapCell[] = [];
  let ids: string[] = [];
  let index = new Map<string, number>();
  let written = new Float64Array(0);
  let writtenY = new Float64Array(0);
  let measured = false;
  let raf: number | null = null;
  let faced: string | null = null;

  const write = () => {
    const off = physics.offsets();
    const offY = physics.offsetsY();
    for (let j = 0; j < els.length; j++) {
      const v = Math.round((off[j] ?? 0) * WRITE_STEP) / WRITE_STEP;
      const w = Math.round((offY[j] ?? 0) * WRITE_STEP) / WRITE_STEP;
      if (v === written[j] && w === writtenY[j]) continue;
      written[j] = v;
      writtenY[j] = w;
      const el = els[j];
      if (el) el.style.translate = v === 0 && w === 0 ? '' : w === 0 ? `${v}px 0` : `${v}px ${w}px`;
    }
  };

  const stop = () => {
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
  };

  const frame = (now: number) => {
    raf = null;
    physics.tick(now);
    write();
    if (physics.moving()) raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (raf === null && physics.moving() && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame);
  };

  /** Every square home with no inline style left; the next face measures again. */
  const clear = () => {
    stop();
    for (const el of els) if (el) el.style.translate = '';
    els = [];
    buttons = [];
    homes = [];
    ids = [];
    index = new Map();
    written = new Float64Array(0);
    writtenY = new Float64Array(0);
    physics.setLayout([], { size: 0, gap: 0, head: 0, dpr: 1 });
    measured = false;
  };

  /**
   * Each cell's home, its centre in layout px (`offsetLeft` and the like: the cells share one offset parent, and an
   * ancestor's transform cannot scale or skew them out of their rows and columns): read once per layout, since the
   * buttons never move.
   */
  const measure = () => {
    measured = true;
    const { grid, size, gap, head, headH, clear: room } = layout;
    if (!grid) return;
    grid.querySelectorAll<HTMLElement>(':scope > [data-agent-id]').forEach((b) => {
      const id = b.dataset.agentId ?? '';
      index.set(id, homes.length);
      ids.push(id);
      buttons.push(b);
      homes.push({ x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + b.offsetHeight / 2 });
      els.push(b.querySelector<HTMLElement>(':scope > [data-fleet-shift]'));
    });
    written = new Float64Array(els.length);
    writtenY = new Float64Array(els.length);
    physics.setLayout(
      homes,
      {
        size,
        gap,
        head,
        ...(headH === undefined ? {} : { headH }),
        ...(room === undefined ? {} : { clear: room }),
        dpr: layout.dpr ?? (window.devicePixelRatio || 1),
      },
      layout.tween,
    );
  };

  return {
    /** A new layout (a mount, a new list, a size, reduced motion): home at once, then the current face's rest at once. */
    layout(next: FleetMapLayout) {
      layout = next;
      clear();
      if (next.reduce || faced === null) return;
      measure();
      if (physics.inert()) return;
      physics.face(index.get(faced) ?? null, performance.now(), true);
      write();
    },
    /** The grid changed size: the homes moved. */
    resized() {
      this.layout(layout);
    },
    /** The faced square, or none: the springs follow the state, so pointer, keyboard focus and a tap move the fleet alike. */
    face(id: string | null) {
      faced = id;
      if (layout.reduce) return;
      if (!measured) {
        if (id === null) return;
        measure();
      }
      if (physics.inert()) return;
      physics.face(id === null ? null : (index.get(id) ?? null), performance.now());
      start();
    },
    /**
     * What a client point lies on at rest while a face shows (`paintAtRest`): a square's
     * paint, the half gap beside one, or nothing (`null`); `undefined` when nothing is active (no face, reduced motion, a
     * layout with no geometry). The faced cell's button never moves, so its client rect's centre is its home: the point
     * maps into the homes' frame through it (scaled, should an ancestor scale the map).
     */
    paintAt(clientX: number, clientY: number): FleetMapPaint | null | undefined {
      if (layout.reduce || faced === null || !measured || physics.inert()) return undefined;
      const i = index.get(faced);
      const b = i === undefined ? undefined : buttons[i];
      if (i === undefined || !b) return undefined;
      const r = b.getBoundingClientRect();
      const kx = r.width > 0 && b.offsetWidth > 0 ? b.offsetWidth / r.width : 1;
      const ky = r.height > 0 && b.offsetHeight > 0 ? b.offsetHeight / r.height : 1;
      const hit = physics.paintAt(homes[i].x + (clientX - (r.left + r.width / 2)) * kx, homes[i].y + (clientY - (r.top + r.height / 2)) * ky);
      if (hit === undefined) return undefined;
      if (hit === null) return null;
      const id = ids[hit.index];
      return id === undefined ? null : { id, on: hit.on };
    },
    stop,
  };
}

interface FleetMapPhysicsInput {
  /** The grid whose children are the cells' buttons (`[data-agent-id]`), each holding its `[data-fleet-shift]` wrapper. */
  gridRef: RefObject<HTMLElement | null>;
  /** The faced square's id (the hover card's), or none. */
  facedId: string | null;
  /** The cells' ids in order: a new list measures again. */
  ids: readonly string[];
  size: number;
  gap: number;
  /** The face's head width, px. */
  head: number;
  /** The face's head height, px (`head * 17 / 28`): 1px or more taller than the square, the squares above and below make room too. */
  headH?: number;
  /** The clear space the head keeps from every square, px: the grid gap (absent), or the face's halo where that is wider. */
  clear?: number;
  reduce: boolean;
  /** The face's own tween for this head, which the springs' sources mirror; a new one (a new face size) lays out again. */
  tween: FleetMapFaceTween;
  /** The device pixel ratio, as the page rounds its room to it; a new one (a window on another screen) lays out again. */
  dpr?: number;
}

/** What the map reads back: what a client point lies on at rest while a face shows (one function for the hook's life). */
export interface FleetMapPhysicsHandle {
  paintAt: (clientX: number, clientY: number) => FleetMapPaint | null | undefined;
}

export function useFleetMapPhysics({
  gridRef,
  facedId,
  ids,
  size,
  gap,
  head,
  headH,
  clear,
  reduce,
  tween,
  dpr,
}: FleetMapPhysicsInput): FleetMapPhysicsHandle {
  const [driver] = useState(() => createFleetMapDriver(tween));
  const [handle] = useState<FleetMapPhysicsHandle>(() => ({ paintAt: (clientX, clientY) => driver.paintAt(clientX, clientY) }));
  const hasGrid = ids.length > 0;

  // A new list, square size, face size (its height, clear space and tween with it), motion setting or pixel ratio: measure
  // again.
  const { inMs, outMs, inEase, outEase } = tween;
  useLayoutEffect(() => {
    driver.layout({ grid: gridRef.current, size, gap, head, headH, clear, reduce, tween: { inMs, outMs, inEase, outEase }, dpr });
  }, [driver, gridRef, ids, size, gap, head, headH, clear, reduce, inMs, outMs, inEase, outEase, dpr]);

  // A resize moves the homes. The observer's first report is the layout the effect above has handled.
  useEffect(() => {
    const grid = gridRef.current;
    if (!hasGrid || !grid || typeof ResizeObserver !== 'function') return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) first = false;
      else driver.resized();
    });
    ro.observe(grid);
    return () => ro.disconnect();
  }, [driver, gridRef, hasGrid]);

  useLayoutEffect(() => {
    driver.face(facedId);
  }, [driver, facedId]);

  useEffect(() => () => driver.stop(), [driver]);

  return handle;
}
