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
 * The full-page onboarding motion language:
 *   - Full-screen UI kit glow-blue mesh backdrop: fades 0 -> 1 over 0.4s on `ONB_GLIDE`, over a solid `surface` ground
 *     so nothing from the underlying page bleeds through or duplicates content.
 *   - Top-anchored ADK mascot mark (`AccBrandMarkDrawn`, `0px` vertical shift between steps): draws the ADK mascot in
 *     place over 0.8s, then glides smoothly into Home's `[data-adk-page-hero]` coordinates on completion.
 *   - Cold-mount step slots below the mark (`studioMotion.ts` `studioItemAt`): start at 0.12s, step 45ms apart top-to-bottom;
 *     each fades 0 -> 1 and clears a 4px blur over 0.34s while rising 8px over 0.44s on `ONB_GLIDE`.
 *   - Step-to-step transition (Step 1 <-> Step 2): the steps sit one canvas apart, as
 *     the edge arrows and the stepper say. Forward, the leaving step's slots slide off the left edge one after another
 *     while the new step's slots slide in from the right edge on the same tracks. Back mirrors it.
 *   - Continuous handoff on completion: the step content exits in 0.22s on `ONB_GLIDE`, the mark lockup glides smoothly
 *     (`heroGlide`: 0.72s on `ONB_GLIDE`) into Home's exact `[data-adk-page-hero]` coordinates, and the mesh sweeps
 *     upward together with `.acc-load-reveal` over 1.15s (`ONB_CLOCK.land`) to reveal the header and Home.
 */

type Ease = (p: number) => number;

/** A CSS `cubic-bezier(x1, y1, x2, y2)` as a function of p: Newton steps with a bisection fallback. */
export function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const X = (u: number) => ((ax * u + bx) * u + cx) * u;
  const Y = (u: number) => ((ay * u + by) * u + cy) * u;
  const dX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let u = p;
    for (let i = 0; i < 8; i++) {
      const e = X(u) - p;
      const d = dX(u);
      if (Math.abs(e) < 1e-7) return Math.min(1, Math.max(0, Y(u)));
      if (Math.abs(d) < 1e-6) break;
      u -= e / d;
    }
    let lo = 0;
    let hi = 1;
    u = p;
    for (let i = 0; i < 40; i++) {
      const x = X(u);
      if (Math.abs(x - p) < 1e-7) break;
      if (x < p) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
    return Math.min(1, Math.max(0, Y(u)));
  };
}

/** The soft attack: `f` times a smoothstep over the first `a` of progress. */
export const soft =
  (f: Ease, a = 0.1): Ease =>
  (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const u = Math.min(1, p / a);
    return f(p) * u * u * (3 - 2 * u);
  };

/** The entrance glide curve (`STUDIO_EASE_GLIDE`): `cubic-bezier(0.23, 1, 0.32, 1)`. */
export const ONB_GLIDE = [0.23, 1, 0.32, 1] as const;
export const ONB_GLIDE_CSS = 'cubic-bezier(0.23, 1, 0.32, 1)';
export const ONB_GLIDE_FN: Ease = bezier(0.23, 1, 0.32, 1);

/** Smooth-start linear sweep for the unified radial wipe (`LoadReveal`'s steady expansion with a gentle 12% launch). */
export const ONB_WIPE: Ease = soft((p) => p, 0.12);

/**
 * The step slide's track (`stepSlide`): Material's fast-out-slow-in, `cubic-bezier(0.4, 0, 0.2, 1)`. Content that
 * crosses the whole canvas needs a gentle start and a soft landing; at this distance the standard curve's long tail
 * peaks near 10px/ms, this one under 7.
 */
export const ONB_SLIDE = [0.4, 0, 0.2, 1] as const;
export const ONB_SLIDE_CSS = 'cubic-bezier(0.4, 0, 0.2, 1)';
/**
 * The step slide's fades (`stepSlide.fade`), Material's exit and enter pair: a leaving slot fades on the accelerate
 * curve (it holds, then drops) and an arriving one on the decelerate curve (it rises, then settles), so where the two
 * steps cross, the canvas never reads empty.
 */
export const ONB_FADE_OUT = [0.4, 0, 1, 1] as const;
export const ONB_FADE_IN = [0, 0, 0.2, 1] as const;

export const ONB_CLOCK = {
  /** Backdrop (solid surface veil + UI kit glow-blue mesh): fades 0 -> 1 over 0.4s on `ONB_GLIDE`. */
  backdrop: { at: 0, dur: 0.4 },
  /**
   * Cold-mount content slots below the mark (`studioMotion.ts` `studioItemAt`):
   * top-to-bottom progressive disclosure (`8px` rise over `0.44s`, `4px` soft blur clearing in `0.34s` on `ONB_GLIDE`).
   */
  content: {
    start: 0.12,
    step: 0.045,
    fade: 0.34,
    rise: 0.44,
    y: 8,
    blur: 4,
  },
  /**
   * Step-to-step slide (Step 1 <-> Step 2): a horizontal stagger, fluid and seamless, that carries the cards off the
   * canvas, with the parts moving at distinct speeds.
   * Every slot moves in its own lane on `ONB_SLIDE`: it starts `at` seconds after the press and travels `depth` canvas
   * widths in `move` seconds, like layers under a camera pan. The flat text sits on the canvas and travels one width;
   * the raised parts sit nearer and sweep farther in the same time: the card at the front in the direction of travel
   * (`lead`, which Step 2's body shares) 1.35 widths, the card behind it (`trail`) 1.25, the CTA 1.2, so the cards
   * move about 1.35x the title's speed and spread apart as they go; the mesh behind stays still. All lanes start
   * within 80ms and take the same time, so they land together, the title first (its path is shortest). A leaving slot
   * and the arriving slot in the same lane share it, at least one canvas apart, so nothing overlaps and no frame is
   * empty. Forward leaves to the left, Back mirrors it. `indicator` is the stepper bar's glide.
   * `fade`: a leaving slot fades out over `out` from its lane's start, on `ONB_FADE_OUT`, so it is faint as it
   * crosses the edge; an arriving slot fades in over `in`, `inAt` after its lane's start, on `ONB_FADE_IN`, so the fade
   * runs where it shows: from about when it reaches the canvas edge until it decelerates into place.
   */
  stepSlide: {
    lanes: {
      title: { at: 0, move: 0.72, depth: 1 },
      line: { at: 0.02, move: 0.72, depth: 1.1 },
      lead: { at: 0.04, move: 0.72, depth: 1.35 },
      trail: { at: 0.08, move: 0.72, depth: 1.25 },
      cta: { at: 0.06, move: 0.72, depth: 1.2 },
    },
    fade: { out: 0.36, inAt: 0.18, in: 0.36 },
    indicator: 0.72,
  },
  /** Each option card's line-art preview starts drawing 0.12s after its card's slot begins. */
  picture: 0.12,
  /**
   * Shared hero glide: on completion, `[data-onb-lockup]` translates smoothly from
   * the centered onboarding stage into Home's `[data-adk-page-hero]` slot over 0.68s on `ONB_GLIDE` (0.4s in CSS
   * fallback), starting once the step card has faded away (`exit.wipeDelay`) and arriving settled before the wipe ends.
   */
  heroGlide: { shader: 0.68, css: 0.4 },
  /**
   * Exit on `Get started` / `Escape`:
   * - `content` (`0.08s` = `80ms`): `[data-onb-step-wrap]`, carousel arrows, and bottom stepper fade rapidly to
   *   `opacity: 0` on the compositor before the wipe begins, so no card lingers over the radial sweep.
   * - `wipeDelay` (`0.08s` = `80ms`): holds `AccWelcomeShader` + `.acc-load-reveal` (and CSS fallback veil/mesh) at rest
   *   until the card fade completes.
   */
  exit: { content: 0.08, wipeDelay: 0.08, veil: 0.4, mesh: 0.4 },
  /**
   * Unified mesh + gradient wipe on completion: `.acc-load-reveal` blends in over
   * `fade` (0.16s) under the mesh while both sweep upward from the bottom edge to clear all corners in `total` (1.15s).
   */
  land: { fade: 0.16, total: 1.15 },
} as const;

/** Seconds from onboarding mount to content slot `slot`. */
export const onbSlotDelay = (slot: number): number => ONB_CLOCK.content.start + slot * ONB_CLOCK.content.step;
