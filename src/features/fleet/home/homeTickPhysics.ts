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
 * Pure magnetic field and critically-damped spring dynamics for Home's right-edge tick rail,
 * including dynamic count morphing, vertical re-centering, and ghost dissolution across view
 * switches with zero flicker.
 */
export const TICK_REST_WIDTH = 16;
const TICK_EXPANDED_WIDTH = 28;
const TICK_MORPH_WIDTH = 10;
const TICK_REST_HEIGHT = 2;
const TICK_EXPANDED_HEIGHT = 3;
export const TICK_PITCH = 12;
export const TICK_PAD_Y = 8;
const TICK_REST_OPACITY = 0.2;

const TICK_SPRING_OMEGA = 38;
/** Calm critically-damped spring for view-switch re-centering and subtle tick add/remove morphs (~220ms settle, zero bounce). */
const TICK_MORPH_OMEGA = 24;
const TICK_EXIT_OPACITY_OMEGA = 28;
const TICK_FIELD_SIGMA = 9.5;
const TICK_MAGNET_LOCK = 0.65;
const TICK_MAGNET_PULL = 0.3;
const TICK_PART_PX = 2.5;
const TICK_PART_DECAY = 0.45;

const MAX_DT_S = 0.032;
const REST_POS = 0.015;
const REST_VEL = 0.6;
const OPACITY_REST_POS = 0.004;
const OPACITY_REST_VEL = 0.08;

interface TickTarget {
  width: number;
  height: number;
  y: number;
  opacity: number;
}

interface TickFrame extends TickTarget {
  widthV: number;
  heightV: number;
  yV: number;
  opacityV: number;
}

export interface TickGhostFrame extends TickFrame {
  index: number;
}

export function stripHalfHeight(count: number): number {
  return TICK_PAD_Y + (count * TICK_PITCH) / 2;
}

export function tickHomeY(index: number): number {
  return TICK_PAD_Y + (index + 0.5) * TICK_PITCH;
}

export function nearestTickAt(pointerY: number, count: number): number {
  if (count <= 0) return -1;
  const raw = Math.floor((pointerY - TICK_PAD_Y) / TICK_PITCH);
  return Math.max(0, Math.min(count - 1, raw));
}

export function tickTargetsAt(
  count: number,
  current: number,
  activeIndex: number,
  pointerY: number | null,
  reducedMotion = false,
): TickTarget[] {
  const out: TickTarget[] = [];
  const hasActive = activeIndex >= 0 && activeIndex < count;
  if (!hasActive) {
    for (let i = 0; i < count; i++) {
      out.push({
        width: TICK_REST_WIDTH,
        height: TICK_REST_HEIGHT,
        y: 0,
        opacity: i === current ? 1 : TICK_REST_OPACITY,
      });
    }
    return out;
  }

  if (reducedMotion) {
    for (let i = 0; i < count; i++) {
      const isHovered = i === activeIndex;
      out.push({
        width: isHovered ? TICK_EXPANDED_WIDTH : TICK_REST_WIDTH,
        height: isHovered ? TICK_EXPANDED_HEIGHT : TICK_REST_HEIGHT,
        y: 0,
        opacity: isHovered || i === current ? 1 : TICK_REST_OPACITY,
      });
    }
    return out;
  }

  const anchorY = tickHomeY(activeIndex);
  const py = pointerY ?? anchorY;
  const slotHalf = TICK_PITCH / 2;
  const delta = Math.max(-slotHalf, Math.min(slotHalf, py - anchorY));
  const focusY = anchorY + delta * (1 - TICK_MAGNET_LOCK);

  for (let i = 0; i < count; i++) {
    const isHovered = i === activeIndex;
    const dist = Math.abs(focusY - tickHomeY(i));
    const bell = dist > TICK_FIELD_SIGMA * 3.2 ? 0 : Math.exp(-(dist * dist) / (2 * TICK_FIELD_SIGMA * TICK_FIELD_SIGMA));
    const weight = isHovered ? 1 : bell;
    const steps = i - activeIndex;
    const y = isHovered
      ? delta * TICK_MAGNET_PULL
      : Math.sign(steps) * TICK_PART_PX * Math.pow(TICK_PART_DECAY, Math.abs(steps) - 1);
    const baseOpacity = i === current ? 1 : TICK_REST_OPACITY;
    const hoverOpacity = TICK_REST_OPACITY + (1 - TICK_REST_OPACITY) * (isHovered ? 1 : weight * 0.55);

    out.push({
      width: TICK_REST_WIDTH + (TICK_EXPANDED_WIDTH - TICK_REST_WIDTH) * weight,
      height: TICK_REST_HEIGHT + (TICK_EXPANDED_HEIGHT - TICK_REST_HEIGHT) * (isHovered ? 1 : weight * weight),
      y,
      opacity: Math.max(baseOpacity, hoverOpacity),
    });
  }
  return out;
}

function stepChannel(
  pos: number,
  vel: number,
  target: number,
  omega: number,
  dt: number,
  restPos = REST_POS,
  restVel = REST_VEL,
): [number, number, boolean] {
  const d0 = pos - target;
  if (Math.abs(d0) <= restPos && Math.abs(vel) <= restVel) return [target, 0, false];
  if (dt <= 0) return [pos, vel, true];
  const e = Math.exp(-omega * dt);
  const k = vel + omega * d0;
  const d1 = (d0 + k * dt) * e;
  const v1 = (vel - omega * k * dt) * e;
  if (Math.abs(d1) <= restPos && Math.abs(v1) <= restVel) return [target, 0, false];
  return [target + d1, v1, true];
}

export interface TickPhysicsController {
  sync: (count: number, current: number, animateMorph?: boolean) => void;
  step: (
    dtMs: number,
    count: number,
    current: number,
    activeIndex: number,
    pointerY: number | null,
    reducedMotion?: boolean,
  ) => {
    ticks: readonly TickFrame[];
    ghosts: readonly TickGhostFrame[];
    shiftY: number;
    labelY: number;
    moving: boolean;
  };
  frames: () => readonly TickFrame[];
  ghosts: () => readonly TickGhostFrame[];
  shiftY: () => number;
  labelY: () => number;
  moving: () => boolean;
}

export function createTickPhysics(omega = TICK_SPRING_OMEGA): TickPhysicsController {
  const ticks: TickFrame[] = [];
  const ghosts: TickGhostFrame[] = [];
  let initialized = false;
  let shiftPos = 0;
  let shiftVel = 0;
  let labelPos = tickHomeY(0);
  let labelVel = 0;
  let labelPlaced = false;
  let isMoving = false;

  const sync = (count: number, current: number, animateMorph = false) => {
    if (!initialized || !animateMorph) {
      ghosts.length = 0;
      shiftPos = 0;
      shiftVel = 0;
      while (ticks.length > count) ticks.pop();
      while (ticks.length < count) {
        const i = ticks.length;
        ticks.push({
          width: TICK_REST_WIDTH,
          widthV: 0,
          height: TICK_REST_HEIGHT,
          heightV: 0,
          y: 0,
          yV: 0,
          opacity: i === current ? 1 : TICK_REST_OPACITY,
          opacityV: 0,
        });
      }
      if (count > 0) initialized = true;
      return;
    }

    const prevCount = ticks.length;
    if (count === prevCount) return;

    // Compensate vertical strip center so retained top ticks stay at the exact same viewport Y on frame 0, then glide.
    shiftPos += (count - prevCount) * (TICK_PITCH / 2);

    if (count < prevCount) {
      for (let i = count; i < prevCount; i++) {
        const departing = ticks[i]!;
        const existingIdx = ghosts.findIndex((g) => g.index === i);
        const ghost: TickGhostFrame = { ...departing, index: i };
        if (existingIdx >= 0) ghosts[existingIdx] = ghost;
        else ghosts.push(ghost);
      }
      ticks.length = count;
    } else {
      for (let i = prevCount; i < count; i++) {
        const reclaimIdx = ghosts.findIndex((g) => g.index === i);
        if (reclaimIdx >= 0) {
          const reclaimed = ghosts.splice(reclaimIdx, 1)[0]!;
          ticks.push({
            width: reclaimed.width,
            widthV: reclaimed.widthV,
            height: reclaimed.height,
            heightV: reclaimed.heightV,
            y: reclaimed.y,
            yV: reclaimed.yV,
            opacity: reclaimed.opacity,
            opacityV: reclaimed.opacityV,
          });
        } else {
          ticks.push({
            width: TICK_MORPH_WIDTH,
            widthV: 0,
            height: TICK_REST_HEIGHT,
            heightV: 0,
            y: 0,
            yV: 0,
            opacity: 0,
            opacityV: 0,
          });
        }
      }
    }
  };

  const step: TickPhysicsController['step'] = (dtMs, count, current, activeIndex, pointerY, reducedMotion = false) => {
    sync(count, current, initialized && !reducedMotion);
    const targets = tickTargetsAt(count, current, activeIndex, pointerY, reducedMotion);
    const dt = Math.min(MAX_DT_S, Math.max(0, dtMs / 1000));
    const hasActive = activeIndex >= 0 && activeIndex < count;
    const tickOmega = hasActive ? omega : TICK_MORPH_OMEGA;
    let anyMoving = false;

    if (reducedMotion) {
      shiftPos = 0;
      shiftVel = 0;
      ghosts.length = 0;
    } else {
      const [sy, syV, syM] = stepChannel(shiftPos, shiftVel, 0, TICK_MORPH_OMEGA, dt);
      shiftPos = sy;
      shiftVel = syV;
      if (syM) anyMoving = true;
    }

    for (let i = 0; i < count; i++) {
      const f = ticks[i];
      const t = targets[i];
      if (reducedMotion) {
        f.width = t.width;
        f.widthV = 0;
        f.height = t.height;
        f.heightV = 0;
        f.y = t.y;
        f.yV = 0;
        f.opacity = t.opacity;
        f.opacityV = 0;
        continue;
      }
      const [w, wV, wM] = stepChannel(f.width, f.widthV, t.width, tickOmega, dt);
      const [h, hV, hM] = stepChannel(f.height, f.heightV, t.height, tickOmega, dt);
      const [y, yV, yM] = stepChannel(f.y, f.yV, t.y, omega, dt);
      const [o, oV, oM] = stepChannel(f.opacity, f.opacityV, t.opacity, tickOmega, dt, OPACITY_REST_POS, OPACITY_REST_VEL);
      f.width = w;
      f.widthV = wV;
      f.height = h;
      f.heightV = hV;
      f.y = y;
      f.yV = yV;
      f.opacity = o;
      f.opacityV = oV;
      if (wM || hM || yM || oM) anyMoving = true;
    }

    if (!reducedMotion && ghosts.length > 0) {
      for (let gi = ghosts.length - 1; gi >= 0; gi--) {
        const g = ghosts[gi]!;
        const [w, wV, wM] = stepChannel(g.width, g.widthV, TICK_MORPH_WIDTH, TICK_MORPH_OMEGA, dt);
        const [h, hV, hM] = stepChannel(g.height, g.heightV, TICK_REST_HEIGHT, TICK_MORPH_OMEGA, dt);
        const [y, yV, yM] = stepChannel(g.y, g.yV, 0, TICK_MORPH_OMEGA, dt);
        const [o, oV, oM] = stepChannel(g.opacity, g.opacityV, 0, TICK_EXIT_OPACITY_OMEGA, dt, OPACITY_REST_POS, OPACITY_REST_VEL);
        g.width = w;
        g.widthV = wV;
        g.height = h;
        g.heightV = hV;
        g.y = y;
        g.yV = yV;
        g.opacity = o;
        g.opacityV = oV;
        if (g.opacity <= OPACITY_REST_POS) {
          ghosts.splice(gi, 1);
        } else if (wM || hM || yM || oM) {
          anyMoving = true;
        }
      }
    }

    if (!hasActive) {
      labelPlaced = false;
      labelVel = 0;
    } else {
      const targetLabelY = tickHomeY(activeIndex) + ticks[activeIndex].y;
      if (!labelPlaced || reducedMotion) {
        labelPos = targetLabelY;
        labelVel = 0;
        labelPlaced = true;
      } else {
        const [ly, lyV, lM] = stepChannel(labelPos, labelVel, targetLabelY, omega, dt);
        labelPos = ly;
        labelVel = lyV;
        if (lM) anyMoving = true;
      }
    }

    isMoving = anyMoving;
    return { ticks, ghosts, shiftY: shiftPos, labelY: labelPos, moving: anyMoving };
  };

  return {
    sync,
    step,
    frames: () => ticks,
    ghosts: () => ghosts,
    shiftY: () => shiftPos,
    labelY: () => labelPos,
    moving: () => isMoving,
  };
}
