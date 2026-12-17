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
 * Physical motion for icon parts, authored as sampled keyframes. Dependency-free and
 * pure: no DOM, no clock. A motion is built from closed-form damped springs, sampled at a fixed step
 * (`PHYSICS_STEP_MS`, 10ms), trimmed to exact rest, and written as WAAPI keyframes whose `transform` composes a shift
 * and a turn about the part's own `transform-origin`.
 *
 * The model, one degree of freedom at a time (an angle in degrees, or a shift in px):
 * - A spring has a natural frequency `freq` (Hz, undamped) and a damping ratio `zeta`: under 1 it rings (runs past rest
 *   and comes back), 1 is critically damped (the fastest return with no overshoot), over 1 creeps back.
 * - `springResponse(s, x0, v0, t)` is the free response from displacement `x0` and velocity `v0` (units per second),
 *   `t` seconds later, rest being 0. A release from `x0` alone eases in (velocity 0 at t = 0); a flick (`v0 ≠ 0`) moves at
 *   once. `springVelocity` is its derivative; `springZeros` finds when it crosses rest, in closed form.
 * - `kick(s, peak, atMs)` is an impulse response: the part is still until `atMs`, then moves at once with the velocity
 *   that makes its first swing reach `peak`, and rings down on its spring. Its first sample after `atMs` already moves.
 * - `sampleTrack` samples a track every `step` ms; `trimToRest` cuts the tracks of one part (or of several parts that
 *   must share a clock) where every channel stays within its tolerance for good, pins that sample to exactly 0 and can
 *   hold 0 a few samples more, so the last painted frame is already the identity and the hand-off to the plain glyph
 *   shows no step (a glyph under even a 0.01° turn rasterizes differently).
 * - `transformOf` writes one sample as `translate(x, y) rotate(a)`; `keyframesOf` writes a part's tracks as keyframes
 *   with linear offsets (play them with `easing: 'linear'`, `fill: 'none'`: the samples carry the physics).
 *
 * Shifts may be written in px or in % of the part's box (`unit`); a % shift scales with the icon's size.
 */

/** The sampling step every icon motion uses (ms): 100 samples a second, finer than a 120Hz frame. */
export const PHYSICS_STEP_MS = 10;

/** A damped spring: natural (undamped) frequency in Hz and damping ratio. */
export interface Spring {
  readonly freq: number;
  readonly zeta: number;
}

/** A track: a value (deg or px) for a time in ms. */
export type Track = (ms: number) => number;

/** Angular natural frequency (rad/s). */
const omegaOf = (s: Spring): number => 2 * Math.PI * s.freq;

/** Damped angular frequency (rad/s); 0 when critically or over-damped. */
const dampedOmegaOf = (s: Spring): number => (s.zeta < 1 ? omegaOf(s) * Math.sqrt(1 - s.zeta * s.zeta) : 0);

/**
 * Free response of a damped spring released from displacement `x0` with velocity `v0` (units/s), `t` seconds later.
 * Under-damped: e^(−ζωt)·(x0·cos ω_d t + (v0 + ζω x0)/ω_d · sin ω_d t). Critically damped: e^(−ωt)·(x0 + (v0 + ω x0)·t).
 * Over-damped: the sum of the two decaying exponentials. Before `t = 0` it holds at `x0`.
 */
export const springResponse = (s: Spring, x0: number, v0: number, t: number): number => {
  if (t <= 0) return x0;
  const w = omegaOf(s), z = s.zeta;
  if (z < 1) {
    const wd = dampedOmegaOf(s);
    return Math.exp(-z * w * t) * (x0 * Math.cos(wd * t) + ((v0 + z * w * x0) / wd) * Math.sin(wd * t));
  }
  if (z === 1) return Math.exp(-w * t) * (x0 + (v0 + w * x0) * t);
  const r = w * Math.sqrt(z * z - 1), r1 = -z * w + r, r2 = -z * w - r;
  const c2 = (v0 - r1 * x0) / (r2 - r1), c1 = x0 - c2;
  return c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
};

/** Velocity (units/s) of `springResponse`, `t` seconds after release (`v0` at and before 0). */
export const springVelocity = (s: Spring, x0: number, v0: number, t: number): number => {
  if (t <= 0) return v0;
  const w = omegaOf(s), z = s.zeta;
  if (z < 1) {
    const wd = dampedOmegaOf(s), b = (v0 + z * w * x0) / wd, e = Math.exp(-z * w * t), c = Math.cos(wd * t), sn = Math.sin(wd * t);
    return e * (-z * w * (x0 * c + b * sn) + wd * (-x0 * sn + b * c));
  }
  if (z === 1) {
    const b = v0 + w * x0;
    return Math.exp(-w * t) * (b - w * (x0 + b * t));
  }
  const r = w * Math.sqrt(z * z - 1), r1 = -z * w + r, r2 = -z * w - r;
  const c2 = (v0 - r1 * x0) / (r2 - r1), c1 = x0 - c2;
  return c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t);
};

/**
 * Amplitude envelope of a response (an upper bound on |x(t)|). Under-damped: e^(−ζωt)·√(x0² + ((v0 + ζωx0)/ω_d)²).
 * Critically damped: e^(−ωt)·(|x0| + |v0 + ωx0|·t). Over-damped: (|c1| + |c2|)·e^(r1·t), r1 the slower root.
 */
export const springEnvelope = (s: Spring, x0: number, v0: number, t: number): number => {
  const w = omegaOf(s), z = s.zeta, tt = Math.max(0, t);
  if (z < 1) return Math.exp(-z * w * tt) * Math.hypot(x0, (v0 + z * w * x0) / dampedOmegaOf(s));
  if (z === 1) return Math.exp(-w * tt) * (Math.abs(x0) + Math.abs(v0 + w * x0) * tt);
  const r = w * Math.sqrt(z * z - 1), r1 = -z * w + r, r2 = -z * w - r, c2 = (v0 - r1 * x0) / (r2 - r1);
  return (Math.abs(x0 - c2) + Math.abs(c2)) * Math.exp(r1 * tt);
};

/** Times (s, > 0, ascending, at most `count`) when an under-damped response crosses rest. Closed form; [] if it never rings. */
export const springZeros = (s: Spring, x0: number, v0: number, count = 8): number[] => {
  if (s.zeta >= 1) return [];
  const w = omegaOf(s), wd = dampedOmegaOf(s), b = (v0 + s.zeta * w * x0) / wd;
  // x0·cos θ + b·sin θ = 0 ⇔ θ = atan2(−x0, b) + kπ, θ = ω_d t.
  let th = Math.atan2(-x0, b);
  while (th <= 1e-9) th += Math.PI;
  return Array.from({ length: count }, (_, k) => (th + k * Math.PI) / wd);
};

/** Time (s) and value of the first peak of the unit impulse response (x0 0, v0 1). */
export const impulsePeak = (s: Spring): { t: number; value: number } => {
  const w = omegaOf(s), z = s.zeta;
  let t: number;
  if (z < 1) t = Math.atan2(Math.sqrt(1 - z * z), z) / dampedOmegaOf(s);
  else if (z === 1) t = 1 / w;
  else { const r = w * Math.sqrt(z * z - 1); t = Math.log((-z * w - r) / (-z * w + r)) / (2 * r); }
  return { t, value: springResponse(s, 0, 1, t) };
};

/**
 * An impulse at `atMs` that sends a part on its spring to a first swing of `peak` (signed). Still before `atMs`; it moves
 * at once after (no ease-in: the velocity is largest at the impulse).
 */
export const kick = (s: Spring, peak: number, atMs: number): Track => {
  const v0 = peak / impulsePeak(s).value;
  return (ms) => (ms <= atMs ? 0 : springResponse(s, 0, v0, (ms - atMs) / 1000));
};

/** A spring released at time 0 from `x0` with velocity `v0` (units/s), as a track. */
export const release = (s: Spring, x0: number, v0: number): Track => (ms) => springResponse(s, x0, v0, ms / 1000);

/** The sum of tracks (superposition: the springs are linear). */
export const sumTracks = (...tracks: readonly Track[]): Track => (ms) => tracks.reduce((acc, f) => acc + f(ms), 0);

/** Samples a track at 0, step, 2·step, … up to and including `durationMs`. */
export const sampleTrack = (f: Track, durationMs: number, step = PHYSICS_STEP_MS): number[] =>
  Array.from({ length: Math.floor(durationMs / step) + 1 }, (_, i) => f(i * step));

/**
 * The first sample index after which every channel of every track stays within its tolerance (`tolerances[k]` for
 * `tracks[k]`), or the last index when one never settles.
 */
const restIndex = (tracks: readonly (readonly number[])[], tolerances: readonly number[]): number => {
  const n = Math.max(0, ...tracks.map((t) => t.length));
  let last = 0;
  tracks.forEach((t, k) => {
    for (let i = t.length - 1; i >= 0; i--) if (Math.abs(t[i]) > tolerances[k]) { last = Math.max(last, i + 1); break; }
  });
  return Math.min(last, n - 1);
};

/**
 * Cuts tracks that share one clock at their common rest index (`restIndex`), pins that sample to exactly 0 and holds 0
 * for `holdSamples` more, so the last keyframes are the identity. Returns new arrays, every one
 * `index + 1 + holdSamples` samples long.
 *
 * Why hold: a glyph under any transform but the identity rasterizes differently (a turn of 0.01° moves anti-aliased
 * edge pixels by up to 20/255 at 2x), so the last painted frame, which can fall up to a frame before the end, must
 * already be at the identity. Hold at least one display frame (2 samples at 10ms cover 60Hz).
 */
export const trimToRest = (tracks: readonly (readonly number[])[], tolerances: readonly number[], holdSamples = 0): number[][] => {
  const end = restIndex(tracks, tolerances);
  return tracks.map((t) => Array.from({ length: end + 1 + holdSamples }, (_, i) => (i < end ? (t[i] ?? 0) : 0)));
};

/** One part's sampled channels: a shift (x, y) and a turn (deg, clockwise positive, as CSS `rotate`). */
export interface PartTracks {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly rotate: readonly number[];
}

/** A number for CSS: 3 decimals, never `-0`. */
const css = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return String(r === 0 ? 0 : r);
};

/**
 * One sample as a CSS transform: `translate(x, y) rotate(a)` (the shift moves the turned part; the turn is about the
 * element's `transform-origin`). `unit` is the shift's: `'px'`, or `'%'` of the element's own box.
 */
export const transformOf = (x: number, y: number, deg: number, unit: 'px' | '%' = 'px'): string =>
  `translate(${css(x)}${unit}, ${css(y)}${unit}) rotate(${css(deg)}deg)`;

/** The identity in the same function list `transformOf` writes (so keyframes interpolate function by function). */
export const IDENTITY_TRANSFORM = transformOf(0, 0, 0);

/**
 * A part's tracks as WAAPI keyframes, one per sample, evenly spaced (offset i / (n − 1)). `toUnit` converts a shift in
 * px to the keyframe's unit (e.g. px → % of a 20px box: `(v) => v * 5`). A track shorter than the longest holds 0.
 */
export const keyframesOf = (t: PartTracks, unit: 'px' | '%' = 'px', toUnit: (px: number) => number = (v) => v): Keyframe[] => {
  const n = Math.max(t.x.length, t.y.length, t.rotate.length);
  return Array.from({ length: n }, (_, i) => ({
    offset: n > 1 ? i / (n - 1) : 1,
    transform: transformOf(toUnit(t.x[i] ?? 0), toUnit(t.y[i] ?? 0), t.rotate[i] ?? 0, unit),
  }));
};
