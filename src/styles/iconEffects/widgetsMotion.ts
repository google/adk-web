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
 * The `widgets` glyph's hover motion, as data. The top right square rotates and
 * bounces a little, and the other squares answer it as a physical interaction.
 *
 * The glyph (Material Symbols Rounded `widgets`, `<Icon className="text-[20px]">`, `'wght' 320`, CSS `scale` 1.06) is
 * four rounded squares of one size: three upright in an L (top left, bottom left, bottom right) and the fourth turned 45°
 * into a diamond, top right, a little apart: the piece that does not fit yet. The motion plays with that imbalance.
 *
 * The physical model:
 * 1. The flick. The diamond gets a flick about its own centre: it starts at its full speed (an angular velocity, no
 *    ease-in) and a quarter-turn detent, a damped torsion spring with its rest a quarter turn on, catches it. The flick
 *    is just strong enough that the spring never speeds it up (v0 = ω·90°/2ζ), so it only slows from the first frame; it
 *    runs a little past the quarter turn, swings back and settles (the "bounce a little bit"). A quarter turn lands on
 *    the same picture, so the turn is tracked as the angle left to go (−90° → 0) and ends at the identity.
 * 2. The knocks. Each time a corner of the turning diamond comes round to face a neighbour (the angle crosses rest),
 *    it knocks the two squares beside it (top left, bottom right) straight away from it, with an impulse proportional
 *    to the corner's speed at that instant: one firm knock when it arrives, a faint one as it swings back. The diamond
 *    recoils from the same knock (equal and opposite, up and to the right), on a stiff spring of its own.
 * 3. The pass-on. The knock carries on through the base the pieces sit on and reaches the diagonal square (bottom left)
 *    `passMs` later, at `pass` of the strength, pushing it straight away from the diamond.
 * Every square sits on its own damped spring anchored at its rest place, so every amplitude decays and the icon stays
 * where it is. The `geared` variant adds the friction of the contact: the corner sliding past a face drags it, so the two
 * neighbours shift along their face and counter-turn a few degrees, like meshed gears, and the diagonal square turns the
 * other way, as the third gear in the ring.
 *
 * Geometry: measured at 20px (`opsz` 20), outlined and `FILL 1` alike, in % of the 1em box with the optical `scale`
 * included. Each piece is a 5.63px rounded square (corner ≈ 0.86px); the diamond's ink spans 7.25px. Clear space at rest: top left to diamond 0.75px, bottom right to diamond 0.88px, bottom left to
 * bottom right 2.25px, bottom left to top left 2.38px. The font redraws the glyph per optical size, so these regions
 * hold for a 20px glyph (any glyph drawn at `opsz` 20, scaled with it); a 24px glyph needs its own.
 *
 * To mount: stack one copy of the glyph per part in one grid cell; on each copy's wrapper set `clip-path: region` and
 * `transform-origin: origin` (static styles), and play `keyframes` with `{ duration: clockMs, easing: 'linear',
 * fill: 'none' }`. A region's edges run through the empty gaps on whole pixels at 20px, so at rest the copies compose
 * to exactly the plain glyph. The clip is in the wrapper's own space, so it turns and shifts with its part.
 */
import {
  PHYSICS_STEP_MS,
  keyframesOf,
  kick,
  release,
  sampleTrack,
  springVelocity,
  springZeros,
  sumTracks,
  trimToRest,
  type PartTracks,
  type Spring,
  type Track,
} from './iconPhysics.ts';

/** The four parts, named by place. */
export type WidgetsPartId = 'diamond' | 'topLeft' | 'bottomLeft' | 'bottomRight';
export const WIDGETS_PART_IDS: readonly WidgetsPartId[] = ['diamond', 'topLeft', 'bottomLeft', 'bottomRight'];

/** The box the geometry is measured in (CSS px): the 20px glyph. Shifts are authored in px at this size. */
const WIDGETS_BOX_PX = 20;

interface WidgetsPart {
  readonly id: WidgetsPartId;
  /** The copy's clip, in % of the 1em box: through the gaps, on whole pixels at 20px. */
  readonly region: string;
  /** The ink centre, in % of the 1em box: the `transform-origin`. */
  readonly centre: readonly [number, number];
  /** `transform-origin` as CSS. */
  readonly origin: string;
  /** The piece's turn at rest (deg): 45 for the diamond. */
  readonly restTurn: number;
}

/** A rectangle from (x0, y0) to (x1, y1) in % as a CSS polygon. */
const rect = (x0: number, y0: number, x1: number, y1: number) => `polygon(${x0}% ${y0}%, ${x1}% ${y0}%, ${x1}% ${y1}%, ${x0}% ${y1}%)`;

/** Far enough past the box that no part's ink reaches it in any pose. */
const FAR = 25;

const part = (id: WidgetsPartId, region: string, centre: readonly [number, number], restTurn = 0): WidgetsPart => ({
  id, region, centre, origin: `${centre[0]}% ${centre[1]}%`, restTurn,
});

/**
 * The parts. Region edges (20px, wght 300, scale 1.06): x 46% between top left (ink to 43.85%) and the diamond
 * (from 48.52%); y 50% between top left (to 43.85%) and bottom left (from 56.15%); x 50% between bottom left (to
 * 43.85%) and bottom right (from 56.15%); y 54% between the diamond (to 51.56%) and bottom right (from 56.15%).
 */
export const WIDGETS_PARTS: Readonly<Record<WidgetsPartId, WidgetsPart>> = {
  diamond: part('diamond', rect(46, -FAR, 100 + FAR, 54), [66.25, 33.75], 45),
  topLeft: part('topLeft', rect(-FAR, -FAR, 46, 50), [30.31, 30.31]),
  bottomLeft: part('bottomLeft', rect(-FAR, 50, 50, 100 + FAR), [30.31, 70]),
  bottomRight: part('bottomRight', rect(50, 54, 100 + FAR, 100 + FAR), [69.69, 70]),
};

/** Each piece's outline for the clearance model: a rounded square, side and corner radius in px at 20px. */
export const WIDGETS_PIECE = { side: 5.63, corner: 0.86 } as const;

export type WidgetsVariant = 'calm' | 'lively' | 'geared';
export const WIDGETS_VARIANTS: readonly WidgetsVariant[] = ['calm', 'lively', 'geared'];

/** One variant's physical parameters. Shifts in px at 20px, turns in degrees. */
interface WidgetsVariantSpec {
  readonly label: string;
  /** The diamond's detent: its spring (the flick is v0 = ω·turn/2ζ, so it only slows from the start). */
  readonly detent: Spring;
  /** How far the diamond is flicked (deg): a quarter turn, or a half turn (both land on its own picture). */
  readonly turnDeg: number;
  /** The squares' anchor spring (shift and turn). */
  readonly square: Spring;
  /** The diamond's recoil spring and its peak (px, up and to the right) at the first knock. */
  readonly recoil: Spring;
  readonly recoilPx: number;
  /** A neighbour's first swing straight away from the diamond (px) at the first knock. */
  readonly knockPx: number;
  /** Geared: a neighbour's drag along its face (px) and counter-turn (deg) at the first knock. */
  readonly dragPx: number;
  readonly counterTurn: number;
  /** The diagonal square: its delay after each knock (ms) and its share of the knock (0..1). */
  readonly passMs: number;
  readonly pass: number;
  /** Geared: the diagonal square's turn (deg) at the first knock, the third gear's way. */
  readonly passTurn: number;
}

export const WIDGETS_VARIANT_SPECS: Readonly<Record<WidgetsVariant, WidgetsVariantSpec>> = {
  calm: {
    label: 'Calm',
    turnDeg: 90,
    detent: { freq: 1.55, zeta: 0.68 },
    square: { freq: 3.5, zeta: 0.62 },
    recoil: { freq: 4, zeta: 0.7 },
    recoilPx: 0.25,
    knockPx: 0.75,
    dragPx: 0,
    counterTurn: 0,
    passMs: 60,
    pass: 0.6,
    passTurn: 0,
  },
  lively: {
    label: 'Lively',
    turnDeg: 90,
    detent: { freq: 1.55, zeta: 0.6 },
    square: { freq: 3.5, zeta: 0.58 },
    recoil: { freq: 4, zeta: 0.7 },
    recoilPx: 0.4,
    knockPx: 1.1,
    dragPx: 0,
    counterTurn: 0,
    passMs: 60,
    pass: 0.6,
    passTurn: 0,
  },
  // The Extensions glyph moved far less than the gear's spin;
  // balance both their optical movement and their clock (~950ms). The diamond takes a half turn (two knocks) while all
  // three neighbour squares push away (~1.36px) and counter-turn (~14° / 10°), balanced by diamond recoil so the icon's
  // centre stays in place.
  geared: {
    label: 'Geared',
    turnDeg: 180,
    detent: { freq: 1.49, zeta: 0.76 },
    square: { freq: 3.6, zeta: 0.62 },
    recoil: { freq: 4, zeta: 0.7 },
    recoilPx: 0.72,
    knockPx: 1.36,
    dragPx: 0.46,
    counterTurn: 14,
    passMs: 55,
    pass: 0.66,
    passTurn: 10,
  },
};

/** Where a part sits and turns at one time: shift (px at 20px) and turn (deg, clockwise positive). */
interface WidgetsPose {
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
}

/** The tolerances that end a motion: within them for good, the motion pins to exactly 0 (invisible at 20px). */
const WIDGETS_REST_TOLERANCE = { px: 0.01, deg: 0.25 } as const;

/** Samples held at exactly the identity before the end (20ms, more than a 60Hz frame): the last painted frame is rest. */
const WIDGETS_REST_HOLD = 2;

/** One knock: when (ms), how strong (share of the first, 0..1) and which way the corner moves (+1 clockwise). */
interface WidgetsKnock {
  readonly ms: number;
  readonly share: number;
  readonly sense: 1 | -1;
}

export interface WidgetsMotion {
  readonly variant: WidgetsVariant;
  readonly spec: WidgetsVariantSpec;
  /** The clock: the last sample's time (ms). */
  readonly clockMs: number;
  readonly stepMs: number;
  /** The diamond's flick (deg/s) and its knocks, in order. */
  readonly flick: number;
  readonly knocks: readonly WidgetsKnock[];
  /** Each part's sampled tracks (shift in px at 20px, turn in deg) and its WAAPI keyframes (shift in % of the box). */
  readonly parts: Readonly<Record<WidgetsPartId, { readonly part: WidgetsPart; readonly tracks: PartTracks; readonly keyframes: Keyframe[] }>>;
}

/** Unit vector from the diamond's centre to the bottom-left square's: the pass-on's direction. */
const DIAGONAL = (() => {
  const d = WIDGETS_PARTS.diamond.centre, b = WIDGETS_PARTS.bottomLeft.centre, dx = b[0] - d[0], dy = b[1] - d[1], l = Math.hypot(dx, dy);
  return [dx / l, dy / l] as const;
})();

/** Knocks below this share of the first are dropped (they would move nothing a screen can show). */
const MIN_SHARE = 0.02;

/** The continuous tracks of every part (before sampling), with the flick and its knocks. */
const widgetsTracks = (variant: WidgetsVariant): { flick: number; knocks: WidgetsKnock[]; tracks: Record<WidgetsPartId, Record<keyof WidgetsPose, Track>> } => {
  const s = WIDGETS_VARIANT_SPECS[variant];
  const w = 2 * Math.PI * s.detent.freq;
  const flick = (w * s.turnDeg) / (2 * s.detent.zeta);
  const turn = release(s.detent, -s.turnDeg, flick);
  const zeros = springZeros(s.detent, -s.turnDeg, flick, 6);
  const first = Math.abs(springVelocity(s.detent, -s.turnDeg, flick, zeros[0]));
  const knocks: WidgetsKnock[] = zeros
    .map((t) => {
      const v = springVelocity(s.detent, -s.turnDeg, flick, t);
      return { ms: t * 1000, share: Math.abs(v) / first, sense: (v >= 0 ? 1 : -1) as 1 | -1 };
    })
    .filter((k) => k.share >= MIN_SHARE);
  const each = (fn: (k: WidgetsKnock) => Track): Track => sumTracks(...knocks.map(fn));
  const zero: Track = () => 0;
  const away = (spring: Spring, px: number, delay = 0) => each((k) => kick(spring, px * k.share, k.ms + delay));
  const sensed = (spring: Spring, v: number, delay = 0) => each((k) => kick(spring, v * k.share * k.sense, k.ms + delay));
  const recoil = away(s.recoil, s.recoilPx / Math.SQRT2);
  const pass = away(s.square, s.knockPx * s.pass, s.passMs);
  return {
    flick,
    knocks,
    tracks: {
      diamond: { x: recoil, y: (ms) => -recoil(ms), rotate: turn },
      // Knocked left (off its right face), dragged up along it and turned anticlockwise while the corner turns clockwise.
      topLeft: { x: away(s.square, -s.knockPx), y: s.dragPx ? sensed(s.square, -s.dragPx) : zero, rotate: s.counterTurn ? sensed(s.square, -s.counterTurn) : zero },
      // Knocked down (off its top face), dragged left along it and turned anticlockwise.
      bottomRight: { x: s.dragPx ? sensed(s.square, -s.dragPx) : zero, y: away(s.square, s.knockPx), rotate: s.counterTurn ? sensed(s.square, -s.counterTurn) : zero },
      // The pass-on: pushed straight away from the diamond, later and weaker; the third gear turns clockwise.
      bottomLeft: { x: (ms) => DIAGONAL[0] * pass(ms), y: (ms) => DIAGONAL[1] * pass(ms), rotate: s.passTurn ? sensed(s.square, s.passTurn, s.passMs) : zero },
    },
  };
};

/** How far the sampler looks for rest before it trims (ms): longer than any variant's settle. */
const HORIZON_MS = 2000;

/** px at 20px → % of the box (the keyframes' unit, so the motion scales with the glyph). */
const toPercent = (px: number) => (px / WIDGETS_BOX_PX) * 100;

const cache = new Map<WidgetsVariant, WidgetsMotion>();

/** A variant's motion: every part sampled every 10ms on one clock, trimmed to exact rest (held 20ms), with its keyframes. */
export const widgetsMotion = (variant: WidgetsVariant): WidgetsMotion => {
  const hit = cache.get(variant);
  if (hit) return hit;
  const { flick, knocks, tracks } = widgetsTracks(variant);
  const channels: number[][] = [], tolerances: number[] = [];
  for (const id of WIDGETS_PART_IDS) {
    const t = tracks[id];
    channels.push(sampleTrack(t.x, HORIZON_MS), sampleTrack(t.y, HORIZON_MS), sampleTrack(t.rotate, HORIZON_MS));
    tolerances.push(WIDGETS_REST_TOLERANCE.px, WIDGETS_REST_TOLERANCE.px, WIDGETS_REST_TOLERANCE.deg);
  }
  const trimmed = trimToRest(channels, tolerances, WIDGETS_REST_HOLD);
  const parts = Object.fromEntries(WIDGETS_PART_IDS.map((id, i) => {
    const t: PartTracks = { x: trimmed[i * 3], y: trimmed[i * 3 + 1], rotate: trimmed[i * 3 + 2] };
    return [id, { part: WIDGETS_PARTS[id], tracks: t, keyframes: keyframesOf(t, '%', toPercent) }];
  })) as WidgetsMotion['parts'];
  const motion: WidgetsMotion = {
    variant,
    spec: WIDGETS_VARIANT_SPECS[variant],
    clockMs: (trimmed[0].length - 1) * PHYSICS_STEP_MS,
    stepMs: PHYSICS_STEP_MS,
    flick,
    knocks,
    parts,
  };
  cache.set(variant, motion);
  return motion;
};

// ---------------------------------------------------------------------------------------------------------------------
// The clearance model: what the tests and the probe check the motion against.
// ---------------------------------------------------------------------------------------------------------------------

type P = readonly [number, number];

/** A piece's inner square (the rounded square shrunk by its corner radius), in px at 20px, in a pose. */
export const pieceCore = (id: WidgetsPartId, pose: WidgetsPose): P[] => {
  const p = WIDGETS_PARTS[id], h = WIDGETS_PIECE.side / 2 - WIDGETS_PIECE.corner;
  const cx = (p.centre[0] / 100) * WIDGETS_BOX_PX + pose.x, cy = (p.centre[1] / 100) * WIDGETS_BOX_PX + pose.y;
  const a = ((p.restTurn + pose.rotate) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-h, -h], [h, -h], [h, h], [-h, h]] as const).map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c] as const);
};

const segDist = (p: P, a: P, b: P) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

/** Clear space (px at 20px) between two pieces' ink in their poses: the cores' distance less both corner radii. */
export const clearance = (a: WidgetsPartId, pa: WidgetsPose, b: WidgetsPartId, pb: WidgetsPose): number => {
  const A = pieceCore(a, pa), B = pieceCore(b, pb);
  let m = Infinity;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    m = Math.min(m, segDist(A[i], B[j], B[(j + 1) % 4]), segDist(B[j], A[i], A[(i + 1) % 4]));
  }
  return m - 2 * WIDGETS_PIECE.corner;
};

/** A part's pose at sample `i` of a motion. */
export const poseAt = (m: WidgetsMotion, id: WidgetsPartId, i: number): WidgetsPose => {
  const t = m.parts[id].tracks;
  return { x: t.x[i] ?? 0, y: t.y[i] ?? 0, rotate: t.rotate[i] ?? 0 };
};
