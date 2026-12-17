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
 * The welcome shader's clocks, radial wipe geometry, and pointer smoothing,
 * as pure functions of time so unit tests can verify them without a GPU.
 *
 * - `meshEntranceAt`: the backdrop (veil and fields together) fades in once on opacity over `ONB_CLOCK.backdrop.dur`.
 * - `meshLandingAt` + `meshWipeGeometry`: after a pick or Skip, the shader mesh and `.acc-load-reveal` sweep upward
 *   together on one shared radial wave from the bottom edge of the window (`wipe = 0`: outer 14.25% stop touches `y = h`,
 *   leaving 100% of the resting mesh intact) to 2px past all four corners (`wipe = 1`: inner 4.59% clear stop clears the
 *   viewport).
 * - `stepCritical` / `easeToward` / `meshPointerSettled`: critically damped pointer pool and spark wake, stopping the RAF
 *   loop once settled so the shader draws on demand.
 */
import { ONB_CLOCK, ONB_GLIDE_FN, ONB_WIPE } from '../onboardMotion.ts';

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Radial stop fractions of `100vmax` shared by `.acc-load-reveal` (`index.css`) and `meshShader.ts`. */
export const MESH_WIPE_STOPS = {
  /** Clear center stop (`4.59%`) inside which the revealed page is 100% untinted. */
  center: 0.0459,
  /** Inner feather edge (`6.2%`) where the shader mesh finishes dissolving into the ink-tinting ring. */
  inner: 0.062,
  /** Outer edge (`14.25%`) of `.acc-load-reveal`'s UI kit glow-blue ring. */
  outer: 0.1425,
} as const;

/** The backdrop's opacity at `t` seconds after the modal's mount, 0 → 1 on `ONB_GLIDE_FN` (`ONB_CLOCK.backdrop`). */
export function meshEntranceAt(t: number, prelude: number): number {
  return ONB_GLIDE_FN(clamp01((t - prelude - ONB_CLOCK.backdrop.at) / ONB_CLOCK.backdrop.dur));
}

/** Whether the entrance has finished at `t` (after it the backdrop is still and the loop may stop). */
export const meshEntranceDone = (t: number, prelude: number): boolean => t >= prelude + ONB_CLOCK.backdrop.at + ONB_CLOCK.backdrop.dur;

export type MeshLanding = {
  /** Normalized radial wipe progress in [0, 1], from bottom edge kiss (`0`) to all corners cleared (`1`). */
  wipe: number;
  /** Opacity of the underlying `.acc-load-reveal` ink-tint layer (`0 → 1` over `ONB_CLOCK.land.fade`). */
  tint: number;
  /** True once the wipe clock has ended: the modal tree may unmount. */
  done: boolean;
};

/** The unified mesh + gradient wipe at `e` seconds after commit (`ONB_CLOCK.land`). */
export function meshLandingAt(e: number): MeshLanding {
  const L = ONB_CLOCK.land;
  const tint = ONB_GLIDE_FN(clamp01(e / L.fade));
  const wipe = ONB_WIPE(clamp01(e / L.total));
  return { wipe, tint, done: e >= L.total };
}

export type MeshWipeGeometry = {
  /** Interpolation progress `p` in `[p0, 1]` along the radial sweep. */
  p: number;
  /** CSS `translateY` (px) applied to `.acc-load-reveal`. */
  ty: number;
  /** CSS `scale` applied to `.acc-load-reveal`. */
  scale: number;
  /** Wave center x in CSS px (`cssW / 2`). */
  cx: number;
  /** Wave center y in CSS px (`cssH / 2 + ty`). */
  cy: number;
  /** `100vmax * scale` in CSS px (100% of the radial gradient radius). */
  r100: number;
};

/**
 * Shared radial wave geometry at `wipe` in `[0, 1]` for a `cssW × cssH` viewport.
 * At `wipe = 0`, `cy - outer * r100 === cssH`, so the wave starts right at the bottom edge with zero jump on the mesh.
 * At `wipe = 1`, `center * r100 === hypot(cssW, cssH) / 2 + 2`, so the clear center clears every corner by 2px.
 */
export function meshWipeGeometry(wipe: number, cssW: number, cssH: number): MeshWipeGeometry {
  const w = Math.max(1, cssW);
  const h = Math.max(1, cssH);
  const vmax1 = Math.max(w, h) / 100;
  const ty0 = h / 2 + 20 * vmax1;
  const s1 = (Math.hypot(w, h) / 2 + 2) / (MESH_WIPE_STOPS.center * 100 * vmax1);
  const outer0 = MESH_WIPE_STOPS.outer * 100 * vmax1;
  const denom = ty0 + outer0 * (s1 - 1);
  const p0 = denom > 0 ? clamp01((20 * vmax1 - outer0) / denom) : 0;
  const p = p0 + (1 - p0) * clamp01(wipe);
  const ty = (1 - p) * ty0;
  const scale = 1 + p * (s1 - 1);
  return {
    p,
    ty,
    scale,
    cx: w / 2,
    cy: h / 2 + ty,
    r100: 100 * vmax1 * scale,
  };
}

/** Wall-clock ceiling for the wipe even after a route-mount stall. */
export const MESH_LAND_DEADLINE = ONB_CLOCK.land.total + 0.1;
/** Maximum step per frame on the wipe clock so a heavy route mount holds the wave instead of skipping frames. */
export const MESH_LAND_MAX_STEP = 0.05;

export function advanceLandClock(e: number, wall: number, dt: number): number {
  const total = ONB_CLOCK.land.total;
  const rate = Math.max(1, (total - e) / Math.max(0.15, MESH_LAND_DEADLINE - wall));
  return Math.min(total, e + Math.min(Math.max(0, dt), MESH_LAND_MAX_STEP) * rate);
}

export const meshLandingEnded = (e: number, wall: number): boolean => e >= ONB_CLOCK.land.total || wall >= MESH_LAND_DEADLINE;

/**
 * One step of a critically damped spring toward `target` (angular frequency `omega`, rad/s), exact for any `dt`:
 * `x(t) = target + (y0 + (v0 + w*y0)*t)*e^(-w*t)`. From rest it never passes the target, whatever the frame rate.
 */
export function stepCritical(x: number, v: number, target: number, omega: number, dt: number): [number, number] {
  const y = x - target;
  const c2 = v + omega * y;
  const e = Math.exp(-omega * dt);
  return [target + (y + c2 * dt) * e, (v - omega * c2 * dt) * e];
}

/** A first-order ease toward `target` at `rate` (1/s), the same for any frame length. */
export const easeToward = (value: number, target: number, rate: number, dt: number): number =>
  target + (value - target) * Math.exp(-rate * dt);

/** The pointer's state the shader reads: the pool's damped centre, its strength and the sparks' wake. */
export type MeshPointer = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The pool's strength, 0 -> 1: 1 while the pointer moves, `poolRest` once it rests. */
  pool: number;
  /** The sparks around the pointer, 0 -> 1: awake while it moves, eased out about 1.4s after it stops. */
  wake: number;
  /** The target the pool follows, in CSS px; `null` until the pointer has moved over the window. */
  tx: number | null;
  ty: number | null;
  /** When the pointer last moved, in seconds. */
  movedAt: number;
};

export const MESH_POINTER = {
  /** The pool's spring: about 0.5s to follow, with no overshoot. */
  omega: 7,
  /** The sparks hold for this long after the last move (MotionSurface `holdTime`), then ease out. */
  hold: 1.4,
  wakeIn: 9,
  wakeOut: 4.5,
  /** The pool relaxes to this share once the pointer rests, and stays where it rests. */
  poolRest: 0.9,
  poolIn: 5,
  poolOut: 3,
} as const;

/** Below these the response is invisible (well under one 8-bit level), so the loop can stop. */
const SETTLE = { wake: 0.004, pool: 0.002, px: 0.1, v: 0.5 } as const;

export const newMeshPointer = (): MeshPointer => ({ x: 0, y: 0, vx: 0, vy: 0, pool: 0, wake: 0, tx: null, ty: null, movedAt: -Infinity });

/** Advances the pointer's pool and wake by `dt` seconds at time `now` (seconds). Mutates and returns `p`. */
export function stepMeshPointer(p: MeshPointer, now: number, dt: number): MeshPointer {
  if (p.tx === null || p.ty === null) {
    p.pool = easeToward(p.pool, 0, MESH_POINTER.poolOut, dt);
    p.wake = easeToward(p.wake, 0, MESH_POINTER.wakeOut, dt);
    return p;
  }
  [p.x, p.vx] = stepCritical(p.x, p.vx, p.tx, MESH_POINTER.omega, dt);
  [p.y, p.vy] = stepCritical(p.y, p.vy, p.ty, MESH_POINTER.omega, dt);
  const moving = now - p.movedAt < MESH_POINTER.hold;
  p.wake = easeToward(p.wake, moving ? 1 : 0, moving ? MESH_POINTER.wakeIn : MESH_POINTER.wakeOut, dt);
  const target = poolTarget(p);
  p.pool = easeToward(p.pool, target, target > p.pool ? MESH_POINTER.poolIn : MESH_POINTER.poolOut, dt);
  return p;
}

/** A pointer move at (x, y) CSS px and time `now` (s). The first move snaps the pool there, so it never flies in. */
export function moveMeshPointer(p: MeshPointer, x: number, y: number, now: number): MeshPointer {
  if (p.tx === null) {
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
  }
  p.tx = x;
  p.ty = y;
  p.movedAt = now;
  return p;
}

/** The pool's resting target: the share it relaxes to while the pointer rests, 0 once it has left the window. */
const poolTarget = (p: MeshPointer) => (p.tx === null ? 0 : MESH_POINTER.poolRest + (1 - MESH_POINTER.poolRest) * p.wake);

/**
 * Whether the pointer's response is at rest at `now` (s): the sparks are out (and not holding), the pool sits at its
 * target, and the spring has reached the pointer.
 */
export function meshPointerSettled(p: MeshPointer, now: number): boolean {
  if (p.tx !== null && now - p.movedAt < MESH_POINTER.hold) return false;
  if (p.wake > SETTLE.wake || Math.abs(p.pool - poolTarget(p)) > SETTLE.pool) return false;
  if (p.tx === null || p.ty === null) return true;
  return Math.abs(p.x - p.tx) < SETTLE.px && Math.abs(p.y - p.ty) < SETTLE.px && Math.abs(p.vx) < SETTLE.v && Math.abs(p.vy) < SETTLE.v;
}

/** Snaps a settled response onto its targets, so the last frame drawn is the exact resting picture. Mutates `p`. */
export function settleMeshPointer(p: MeshPointer): MeshPointer {
  p.wake = 0;
  p.pool = poolTarget(p);
  if (p.tx !== null && p.ty !== null) {
    p.x = p.tx;
    p.y = p.ty;
  }
  p.vx = 0;
  p.vy = 0;
  return p;
}

/** The pointer left the window: the pool and the sparks ease out where they are. */
export function leaveMeshPointer(p: MeshPointer): MeshPointer {
  p.tx = null;
  p.ty = null;
  return p;
}
