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
 * Pure physics and gaze model for Home's interactive ADK hero mascot.
 *
 * Home's hero mark (`AccHomeHero > HeroMark > AccBrandMarkDrawn`): the face follows the hover as the eyes do, and a
 * click pets the little agent so its hands respond; delightful, without overdoing it.
 *
 * Every coordinate is in `public/images/logos/adk.svg`'s 32-unit viewBox, so the motion scales identically across every
 * Gear → Home logo size stop (Auto 54px, a 112px default, 24 to 128px).
 *
 * Two interactions, zero idle motion at rest:
 * 1. Hover (layered 2.5D gaze): the eyes lead on a crisp critically-damped spring (6.2 Hz, ζ = 1) inside the stadium
 *    window, and the face (the stadium head) follows ~35ms behind on a heavier critically-damped spring (3.8 Hz, ζ = 1)
 *    with a subtle upward perk (-0.38u), shift (≤1.10u) and friendly head tilt (≤4°), plus a calm greeting blink and a
 *    whisper of grounded counter-balance on the code-bracket hands below.
 * 2. Click / press ("pet the little agent"): pressing pats the crown of the head (immediate gentle squish from its
 *    centre so the chin stays clear of the hands, eyes crinkling into the brand's happy `^ ^` arcs); releasing sends a
 *    warm damped head nuzzle (-0.82u buoyant lift, ±4.8° two-beat tilt) while the `[`, `<` and `>` code-bracket hands
 *    perk up and flutter/clap twice in joyful staggered follow-through, settling to exact rest by 680ms.
 */
import { kick, springResponse, springVelocity, type Spring } from '../../styles/iconEffects/iconPhysics.ts';

/** The ADK mark's SVG coordinate box (`viewBox="0 0 32 32"`). */
export const MASCOT_BOX = 32;

/** Part pivots in `adk.svg`'s 32-unit coordinate space, measured from its seven vector paths. */
export const MASCOT_HEAD_PIVOT = { x: 15.6875, y: 10.625 } as const;
export const MASCOT_EYES_PIVOT = { x: 15.75, y: 10.625 } as const;
export const MASCOT_HAND_PIVOTS = {
  bracket: { x: 7.3125, y: 23.25 },
  left: { x: 13.8, y: 23.2187 },
  right: { x: 23.575, y: 23.2187 },
} as const;

/** Duration of one click/pet reaction wave (ms), after which pet offsets are identically 0. */
export const MASCOT_PET_MS = 720;
/** How long after a pet starts the happy `^ ^` squinting eyes hold before returning to open dot eyes (ms). */
const MASCOT_HAPPY_EYES_MS = 520;
/** Duration of one natural eye blink on hover (ms). */
const MASCOT_BLINK_MS = 130;
/** Delay from pointer entry to the soft greeting blink (ms), and minimum cooldown before another entry blink. */
const ENTRY_BLINK_DELAY_MS = 65;
const ENTRY_BLINK_COOLDOWN_MS = 900;
/** Calm periodic blink while the pointer stays resting on the mascot (ms). */
const HOVER_BLINK_PERIOD_MS = 3800;

const EYE_SPRING: Spring = { freq: 6.2, zeta: 1 };
const HEAD_SPRING: Spring = { freq: 3.8, zeta: 1 };
const PRESS_SPRING: Spring = { freq: 8.5, zeta: 0.92 };
const HAND_HOVER_SPRING: Spring = { freq: 3.4, zeta: 1 };
const RESIDUAL_SPRING: Spring = { freq: 5.0, zeta: 1 };
const HEAD_NUZZLE_Y_SPRING: Spring = { freq: 3.4, zeta: 0.62 };
const HEAD_NUZZLE_ROT_SPRING: Spring = { freq: 3.5, zeta: 0.46 };
const HEAD_PERK_SPRING: Spring = { freq: 4.5, zeta: 0.65 };
const HAND_CLAP_SPRING: Spring = { freq: 5.2, zeta: 0.72 };
const BRACKET_WAG_SPRING: Spring = { freq: 4.6, zeta: 0.68 };

export interface SpringChannel {
  x: number;
  v: number;
}

export interface PartTransform {
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export interface MascotPose {
  readonly head: PartTransform;
  readonly eyes: PartTransform;
  readonly blinkScaleY: number;
  readonly happyEyes: boolean;
  readonly hands: {
    readonly bracket: PartTransform;
    readonly left: PartTransform;
    readonly right: PartTransform;
  };
  readonly settled: boolean;
}

interface ResidualPose {
  headY: SpringChannel;
  headRot: SpringChannel;
  headScaleX: SpringChannel;
  headScaleY: SpringChannel;
  bracketX: SpringChannel;
  bracketY: SpringChannel;
  bracketRot: SpringChannel;
  leftX: SpringChannel;
  leftY: SpringChannel;
  leftRot: SpringChannel;
  rightX: SpringChannel;
  rightY: SpringChannel;
  rightRot: SpringChannel;
}

export interface MascotPhysicsState {
  hovered: boolean;
  pressed: boolean;
  /** Smoothly saturated pointer direction in `[-1, 1]` relative to the face's centre. */
  gazeX: number;
  gazeY: number;
  /** Direction of the current press and of the active pet wave (`-1` left, `+1` right). */
  patDir: 1 | -1;
  petWaveDir: 1 | -1;
  nextCenterDir: 1 | -1;
  clockMs: number;
  lastEntryBlinkAtMs: number;
  scheduledBlinkAtMs: number | null;
  blinkElapsedMs: number | null;
  petElapsedMs: number | null;
  eyeX: SpringChannel;
  eyeY: SpringChannel;
  eyeScale: SpringChannel;
  headX: SpringChannel;
  headY: SpringChannel;
  headRot: SpringChannel;
  headScaleX: SpringChannel;
  headScaleY: SpringChannel;
  handHoverX: SpringChannel;
  handHoverY: SpringChannel;
  handHoverOpen: SpringChannel;
  handPressTuck: SpringChannel;
  residual: ResidualPose;
}

const ch = (x = 0): SpringChannel => ({ x, v: 0 });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const stepChannel = (c: SpringChannel, target: number, spring: Spring, dtS: number): void => {
  if (dtS <= 0) return;
  const u0 = c.x - target;
  if (Math.abs(u0) < 1e-7 && Math.abs(c.v) < 1e-7) {
    c.x = target;
    c.v = 0;
    return;
  }
  c.x = target + springResponse(spring, u0, c.v, dtS);
  c.v = springVelocity(spring, u0, c.v, dtS);
};

const channelSettled = (c: SpringChannel, target = 0, posTol = 0.0015, velTol = 0.008): boolean =>
  Math.abs(c.x - target) <= posTol && Math.abs(c.v) <= velTol;

export const createMascotState = (): MascotPhysicsState => ({
  hovered: false,
  pressed: false,
  gazeX: 0,
  gazeY: 0,
  patDir: 1,
  petWaveDir: 1,
  nextCenterDir: 1,
  clockMs: 0,
  lastEntryBlinkAtMs: -ENTRY_BLINK_COOLDOWN_MS,
  scheduledBlinkAtMs: null,
  blinkElapsedMs: null,
  petElapsedMs: null,
  eyeX: ch(0),
  eyeY: ch(0),
  eyeScale: ch(1),
  headX: ch(0),
  headY: ch(0),
  headRot: ch(0),
  headScaleX: ch(1),
  headScaleY: ch(1),
  handHoverX: ch(0),
  handHoverY: ch(0),
  handHoverOpen: ch(0),
  handPressTuck: ch(0),
  residual: {
    headY: ch(0),
    headRot: ch(0),
    headScaleX: ch(0),
    headScaleY: ch(0),
    bracketX: ch(0),
    bracketY: ch(0),
    bracketRot: ch(0),
    leftX: ch(0),
    leftY: ch(0),
    leftRot: ch(0),
    rightX: ch(0),
    rightY: ch(0),
    rightRot: ch(0),
  },
});

/**
 * Maps a pointer position in the mark's 32-unit viewBox to a smooth radial gaze vector `(nx, ny)` inside the unit disc,
 * centred on the stadium face. Radial `tanh` saturation avoids square-clamp corners as the pointer circles the logo.
 */
export const gazeFromMarkPoint = (localX: number, localY: number): { nx: number; ny: number } => {
  const dx = (localX - MASCOT_HEAD_PIVOT.x) / 11.5;
  const dy = (localY - MASCOT_HEAD_PIVOT.y) / 11.5;
  const r = Math.hypot(dx, dy);
  if (r <= 1e-6) return { nx: 0, ny: 0 };
  const gain = Math.tanh(r * 1.1) / r;
  return { nx: dx * gain, ny: dy * gain };
};

interface PetWave {
  headY: number;
  headRot: number;
  headScaleX: number;
  headScaleY: number;
  bracketX: number;
  bracketY: number;
  bracketRot: number;
  leftX: number;
  leftY: number;
  leftRot: number;
  rightX: number;
  rightY: number;
  rightRot: number;
}

const ZERO_WAVE: PetWave = {
  headY: 0,
  headRot: 0,
  headScaleX: 0,
  headScaleY: 0,
  bracketX: 0,
  bracketY: 0,
  bracketRot: 0,
  leftX: 0,
  leftY: 0,
  leftRot: 0,
  rightX: 0,
  rightY: 0,
  rightRot: 0,
};

/** Smooth tail window that brings every impulse cleanly to exact 0 by `MASCOT_PET_MS`. */
const petTaper = (ms: number): number => {
  const fadeStart = MASCOT_PET_MS - 90;
  if (ms <= fadeStart) return 1;
  if (ms >= MASCOT_PET_MS) return 0;
  const u = (MASCOT_PET_MS - ms) / 90;
  return u * u * (3 - 2 * u);
};

/** Evaluates the one-shot pet reaction wave at `ms` in `[0, MASCOT_PET_MS]`; identically 0 at both endpoints. */
const petWaveAt = (ms: number | null, patDir: 1 | -1): PetWave => {
  if (ms === null || ms <= 0 || ms >= MASCOT_PET_MS) return ZERO_WAVE;
  const taper = petTaper(ms);
  const headY = kick(HEAD_NUZZLE_Y_SPRING, -0.95, 0)(ms) * taper;
  const headRot = kick(HEAD_NUZZLE_ROT_SPRING, patDir * 5.2, 0)(ms) * taper;
  const perk = kick(HEAD_PERK_SPRING, 0.034, 0)(ms) * taper;

  const clapL = (kick(HAND_CLAP_SPRING, 1, 10)(ms) + kick(HAND_CLAP_SPRING, 0.8, 180)(ms)) * taper;
  const clapR = (kick(HAND_CLAP_SPRING, 1, 28)(ms) + kick(HAND_CLAP_SPRING, 0.8, 198)(ms)) * taper;
  const wagB = (kick(BRACKET_WAG_SPRING, 1, 36)(ms) + kick(BRACKET_WAG_SPRING, 0.74, 212)(ms)) * taper;

  return {
    headY,
    headRot,
    headScaleX: -perk * 0.6,
    headScaleY: perk,
    bracketX: 0.42 * wagB,
    bracketY: -0.62 * wagB,
    bracketRot: 8.2 * wagB,
    leftX: 1.42 * clapL,
    leftY: -0.82 * clapL,
    leftRot: 13.5 * clapL,
    rightX: -1.42 * clapR,
    rightY: -0.82 * clapR,
    rightRot: -13.5 * clapR,
  };
};

export const hoverEnterMascot = (s: MascotPhysicsState, localX: number, localY: number): void => {
  const wasHovered = s.hovered;
  s.hovered = true;
  const { nx, ny } = gazeFromMarkPoint(localX, localY);
  s.gazeX = nx;
  s.gazeY = ny;
  if (!wasHovered) {
    if (s.clockMs - s.lastEntryBlinkAtMs >= ENTRY_BLINK_COOLDOWN_MS && s.petElapsedMs === null) {
      s.scheduledBlinkAtMs = s.clockMs + ENTRY_BLINK_DELAY_MS;
      s.lastEntryBlinkAtMs = s.clockMs;
    } else if (s.scheduledBlinkAtMs === null) {
      s.scheduledBlinkAtMs = s.clockMs + HOVER_BLINK_PERIOD_MS;
    }
  }
};

export const hoverMoveMascot = (s: MascotPhysicsState, localX: number, localY: number): void => {
  if (!s.hovered) {
    hoverEnterMascot(s, localX, localY);
    return;
  }
  const { nx, ny } = gazeFromMarkPoint(localX, localY);
  s.gazeX = nx;
  s.gazeY = ny;
};

export const hoverLeaveMascot = (s: MascotPhysicsState): void => {
  s.hovered = false;
  s.pressed = false;
  s.gazeX = 0;
  s.gazeY = 0;
  s.scheduledBlinkAtMs = null;
};

const pickPatDir = (s: MascotPhysicsState, nx: number): 1 | -1 => {
  if (Math.abs(nx) >= 0.14) return nx >= 0 ? 1 : -1;
  const d = s.nextCenterDir;
  s.nextCenterDir = d === 1 ? -1 : 1;
  return d;
};

export const pressMascot = (s: MascotPhysicsState, localX?: number, localY?: number): void => {
  if (localX !== undefined && localY !== undefined) {
    const { nx, ny } = gazeFromMarkPoint(localX, localY);
    if (s.hovered) {
      s.gazeX = nx;
      s.gazeY = ny;
    }
    s.patDir = pickPatDir(s, nx);
  } else {
    s.patDir = pickPatDir(s, s.gazeX);
  }
  s.pressed = true;
  s.blinkElapsedMs = null;
};

/**
 * Starts (or smoothly retargets) the pet reaction wave. Because `petWaveAt(0)` is identically 0, folding any in-flight
 * wave displacement into the damped `residual` springs keeps every part's position continuous to the bit across rapid
 * clicks while bounding maximum travel.
 */
export const petMascot = (s: MascotPhysicsState, localX?: number, localY?: number): void => {
  if (s.petElapsedMs !== null && s.petElapsedMs > 0 && s.petElapsedMs < MASCOT_PET_MS) {
    const w = petWaveAt(s.petElapsedMs, s.petWaveDir);
    const r = s.residual;
    r.headY.x = clamp(r.headY.x + w.headY, -1.3, 0.85);
    r.headRot.x = clamp(r.headRot.x + w.headRot, -7, 7);
    r.headScaleX.x = clamp(r.headScaleX.x + w.headScaleX, -0.05, 0.05);
    r.headScaleY.x = clamp(r.headScaleY.x + w.headScaleY, -0.05, 0.05);
    r.bracketX.x = clamp(r.bracketX.x + w.bracketX, -0.5, 0.65);
    r.bracketY.x = clamp(r.bracketY.x + w.bracketY, -0.95, 0.4);
    r.bracketRot.x = clamp(r.bracketRot.x + w.bracketRot, -11, 11);
    r.leftX.x = clamp(r.leftX.x + w.leftX, -0.5, 1.05);
    r.leftY.x = clamp(r.leftY.x + w.leftY, -0.85, 0.35);
    r.leftRot.x = clamp(r.leftRot.x + w.leftRot, -7, 12);
    r.rightX.x = clamp(r.rightX.x + w.rightX, -1.05, 0.5);
    r.rightY.x = clamp(r.rightY.x + w.rightY, -0.85, 0.35);
    r.rightRot.x = clamp(r.rightRot.x + w.rightRot, -12, 7);
  }
  if (!s.pressed && localX !== undefined && localY !== undefined) {
    const { nx } = gazeFromMarkPoint(localX, localY);
    s.patDir = pickPatDir(s, nx);
  }
  s.petWaveDir = s.patDir;
  s.pressed = false;
  s.blinkElapsedMs = null;
  s.petElapsedMs = 0;
  if (s.hovered) s.scheduledBlinkAtMs = s.clockMs + MASCOT_PET_MS + 1800;
};

const blinkScaleAt = (elapsedMs: number | null): number => {
  if (elapsedMs === null || elapsedMs <= 0 || elapsedMs >= MASCOT_BLINK_MS) return 1;
  const s = Math.sin((Math.PI * elapsedMs) / MASCOT_BLINK_MS);
  return 1 - 0.88 * s * s;
};

/** Evaluates the current pose without advancing the clock. */
export const poseOfMascot = (s: MascotPhysicsState): MascotPose => {
  const w = petWaveAt(s.petElapsedMs, s.petWaveDir);
  const r = s.residual;
  const tuck = s.handPressTuck.x;
  const hx = s.handHoverX.x;
  const hy = s.handHoverY.x;
  const hopen = s.handHoverOpen.x;

  const happyEyes = s.pressed || (s.petElapsedMs !== null && s.petElapsedMs < MASCOT_HAPPY_EYES_MS);
  const blinkScaleY = happyEyes ? 1 : blinkScaleAt(s.blinkElapsedMs);

  const residualSettled = Object.values(r).every((c) => channelSettled(c as SpringChannel, 0));
  const settled =
    !s.hovered &&
    !s.pressed &&
    s.petElapsedMs === null &&
    s.blinkElapsedMs === null &&
    residualSettled &&
    channelSettled(s.eyeX, 0) &&
    channelSettled(s.eyeY, 0) &&
    channelSettled(s.eyeScale, 1, 0.001) &&
    channelSettled(s.headX, 0) &&
    channelSettled(s.headY, 0) &&
    channelSettled(s.headRot, 0, 0.008, 0.03) &&
    channelSettled(s.headScaleX, 1, 0.001) &&
    channelSettled(s.headScaleY, 1, 0.001) &&
    channelSettled(s.handHoverX, 0) &&
    channelSettled(s.handHoverY, 0) &&
    channelSettled(s.handHoverOpen, 0) &&
    channelSettled(s.handPressTuck, 0);

  if (settled) {
    const rest: PartTransform = { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 };
    return {
      head: rest,
      eyes: rest,
      blinkScaleY: 1,
      happyEyes: false,
      hands: { bracket: rest, left: rest, right: rest },
      settled: true,
    };
  }

  return {
    head: {
      x: s.headX.x,
      y: s.headY.x + r.headY.x + w.headY,
      rotate: s.headRot.x + r.headRot.x + w.headRot,
      scaleX: clamp(s.headScaleX.x + r.headScaleX.x + w.headScaleX, 0.9, 1.07),
      scaleY: clamp(s.headScaleY.x + r.headScaleY.x + w.headScaleY, 0.9, 1.07),
    },
    eyes: {
      x: s.eyeX.x,
      y: s.eyeY.x,
      rotate: 0,
      scaleX: s.eyeScale.x,
      scaleY: s.eyeScale.x,
    },
    blinkScaleY,
    happyEyes,
    hands: {
      bracket: {
        x: hx * 0.75 + 0.25 * tuck + r.bracketX.x + w.bracketX,
        y: hy - 0.22 * tuck + r.bracketY.x + w.bracketY,
        rotate: hx * 3.5 + 3.5 * tuck + r.bracketRot.x + w.bracketRot,
        scaleX: 1,
        scaleY: 1,
      },
      left: {
        x: hx - 0.1 * hopen + 0.55 * tuck + r.leftX.x + w.leftX,
        y: hy - 0.3 * tuck + r.leftY.x + w.leftY,
        rotate: -2.0 * hopen + hx * 4.5 + 5.0 * tuck + r.leftRot.x + w.leftRot,
        scaleX: 1,
        scaleY: 1,
      },
      right: {
        x: hx + 0.1 * hopen - 0.55 * tuck + r.rightX.x + w.rightX,
        y: hy - 0.3 * tuck + r.rightY.x + w.rightY,
        rotate: 2.0 * hopen + hx * 4.5 - 5.0 * tuck + r.rightRot.x + w.rightRot,
        scaleX: 1,
        scaleY: 1,
      },
    },
    settled: false,
  };
};

/** Advances the mascot simulation by `dtMs` (clamped against tab-background spikes) and returns the new pose. */
export const stepMascotPhysics = (s: MascotPhysicsState, dtMs: number): MascotPose => {
  const clampedMs = clamp(dtMs, 0, 50);
  const dtS = clampedMs / 1000;
  s.clockMs += clampedMs;

  if (s.petElapsedMs !== null) {
    s.petElapsedMs += clampedMs;
    if (s.petElapsedMs >= MASCOT_PET_MS) s.petElapsedMs = null;
  }

  if (s.blinkElapsedMs !== null) {
    s.blinkElapsedMs += clampedMs;
    if (s.blinkElapsedMs >= MASCOT_BLINK_MS) s.blinkElapsedMs = null;
  } else if (s.hovered && !s.pressed && s.petElapsedMs === null && s.scheduledBlinkAtMs !== null && s.clockMs >= s.scheduledBlinkAtMs) {
    s.blinkElapsedMs = 0;
    s.scheduledBlinkAtMs = s.clockMs + HOVER_BLINK_PERIOD_MS;
  }

  const nx = s.hovered ? s.gazeX : 0;
  const ny = s.hovered ? s.gazeY : 0;

  stepChannel(s.eyeX, nx * 1.4, EYE_SPRING, dtS);
  stepChannel(s.eyeY, ny * 1.0, EYE_SPRING, dtS);
  stepChannel(s.eyeScale, s.hovered && !s.pressed ? 1.06 : 1, EYE_SPRING, dtS);

  const headSpring = s.pressed ? PRESS_SPRING : HEAD_SPRING;
  stepChannel(s.headX, s.hovered ? nx * 1.12 : 0, HEAD_SPRING, dtS);
  stepChannel(s.headY, (s.hovered ? -0.42 + ny * 0.62 : 0) + (s.pressed ? 0.52 : 0), headSpring, dtS);
  stepChannel(s.headRot, (s.hovered ? nx * 4.2 : 0) + (s.pressed ? s.patDir * 2.6 : 0), headSpring, dtS);
  stepChannel(s.headScaleX, s.pressed ? 1.052 : 1, PRESS_SPRING, dtS);
  stepChannel(s.headScaleY, s.pressed ? 0.93 : 1, PRESS_SPRING, dtS);

  stepChannel(s.handHoverX, s.hovered ? nx * 0.26 : 0, HAND_HOVER_SPRING, dtS);
  stepChannel(s.handHoverY, s.hovered ? 0.06 + Math.max(0, ny) * 0.22 : 0, HAND_HOVER_SPRING, dtS);
  stepChannel(s.handHoverOpen, s.hovered ? 1 : 0, HAND_HOVER_SPRING, dtS);
  stepChannel(s.handPressTuck, s.pressed ? 1 : 0, PRESS_SPRING, dtS);

  for (const c of Object.values(s.residual)) stepChannel(c as SpringChannel, 0, RESIDUAL_SPRING, dtS);

  const pose = poseOfMascot(s);
  if (pose.settled) {
    s.eyeX.x = 0; s.eyeX.v = 0;
    s.eyeY.x = 0; s.eyeY.v = 0;
    s.eyeScale.x = 1; s.eyeScale.v = 0;
    s.headX.x = 0; s.headX.v = 0;
    s.headY.x = 0; s.headY.v = 0;
    s.headRot.x = 0; s.headRot.v = 0;
    s.headScaleX.x = 1; s.headScaleX.v = 0;
    s.headScaleY.x = 1; s.headScaleY.v = 0;
    s.handHoverX.x = 0; s.handHoverX.v = 0;
    s.handHoverY.x = 0; s.handHoverY.v = 0;
    s.handHoverOpen.x = 0; s.handHoverOpen.v = 0;
    s.handPressTuck.x = 0; s.handPressTuck.v = 0;
    for (const c of Object.values(s.residual)) {
      (c as SpringChannel).x = 0;
      (c as SpringChannel).v = 0;
    }
  }
  return pose;
};

const cssNum = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return String(r === 0 ? 0 : r);
};

/** Formats a part's pose as a local SVG CSS transform around `(0, 0)`, or `''` at exact identity. */
export const formatPartTransform = (p: PartTransform): string => {
  if (p.x === 0 && p.y === 0 && p.rotate === 0 && p.scaleX === 1 && p.scaleY === 1) return '';
  const base = `translate(${cssNum(p.x)}px, ${cssNum(p.y)}px) rotate(${cssNum(p.rotate)}deg)`;
  if (p.scaleX === 1 && p.scaleY === 1) return base;
  return `${base} scale(${cssNum(p.scaleX)}, ${cssNum(p.scaleY)})`;
};
