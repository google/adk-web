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

import type { CSSProperties } from 'react';

/**
 * Every rounded corner in the prototype draws at Figma's 60% corner smoothing. It is the one
 * level: the gear's Corners → Smoothing option, which offered 100%, is gone.
 *
 * Figma keeps the radius number and smooths how it draws: at smoothing ξ the curve runs (1 + ξ) × the radius along each
 * edge and meets the radius's circle only near the diagonal. CSS draws the closest superellipse, fitted to Figma's path:
 * a radius of `extent` × the Figma radius with `corner-shape: <shape>`. At 60% that is 1.2 × r, superellipse(1.33), the
 * largest gap to Figma's curve 0.15px at r = 28px. Matching the curve's own extent, 1.6 × r superellipse(1.78), is
 * 0.46px off, worse than a plain circle (0.35px): Figma's 60% stays close to the circle. (The retired 100% was 2 × r,
 * superellipse(2.13), 0.08px off.)
 * index.css sets the pair on the root as `--acc-corner-extent` / `--acc-corner-shape`; a browser without corner-shape
 * gets extent 1, the plain radius. A full radius stays round.
 *
 * Tailwind's `rounded-*` classes take this through the plugin in `index.html` (`accSmoothRadius`); CSS files write
 * `calc(<r> * var(--acc-corner-extent))` with `corner-shape: var(--acc-corner-shape)`. Inline styles use the helpers
 * below. Guard: `__tests__/cornerSmoothing.test.ts`.
 */
export const CORNER_SMOOTHING = { extent: 1.2, shape: 'superellipse(1.33)' } as const;

/** The root's level variables, with the plain radius as the fallback. */
const CORNER_EXTENT = 'var(--acc-corner-extent, 1)';
export const CORNER_SHAPE = 'var(--acc-corner-shape, round)';

/** Radii at or above this are a pill or a circle: no smoothing, the corner stays round. */
const FULL_RADIUS_PX = 999;

type Radius = number | string;

function isFull(value: Radius): boolean {
  if (typeof value === 'number') return value >= FULL_RADIUS_PX;
  const v = value.trim();
  if (v.endsWith('%')) return true;
  const px = /^(-?[\d.]+)px$/.exec(v);
  return px !== null && Number(px[1]) >= FULL_RADIUS_PX;
}

function isZero(value: Radius): boolean {
  return typeof value === 'number' ? value === 0 : /^0(px|rem|em)?$/.test(value.trim());
}

const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert']);

/** The CSS radius that draws `value` (a Figma radius; a number is px) at the prototype's corner smoothing. */
export function smoothRadius(value: Radius, offsetPx = 0): string {
  const plus = offsetPx ? ` + ${offsetPx}px` : '';
  if (typeof value === 'number') {
    if (isFull(value) || isZero(value)) return `${value + (isZero(value) ? 0 : offsetPx)}px`;
    return `calc(${value}px * ${CORNER_EXTENT}${plus})`;
  }
  const v = value.trim();
  if (isFull(v) || KEYWORDS.has(v)) return v;
  if (isZero(v)) return offsetPx ? `${offsetPx}px` : v;
  if (/^[\d.]+(px|rem|em)$/.test(v)) return `calc(${v} * ${CORNER_EXTENT}${plus})`;
  // A shorthand with several radii ('20px 0 0 20px') smooths each one.
  if (/^[\d.]+(px|rem|em)?(\s+[\d.]+(px|rem|em)?)+$/.test(v)) {
    return v.split(/\s+/).map((part) => smoothRadius(part, offsetPx)).join(' ');
  }
  return `calc((${v}) * ${CORNER_EXTENT}${plus})`;
}

/** The corner shape for `value`: the prototype's smoothing, or round for a pill or a circle. */
function smoothShape(value: Radius): string | undefined {
  if (typeof value === 'string' && value.trim() === 'inherit') return 'inherit';
  if (isZero(value)) return undefined;
  return isFull(value) ? 'round' : CORNER_SHAPE;
}

/**
 * `borderRadius` plus `cornerShape` for an inline style, from a Figma radius. `offsetPx` draws a ring that stays
 * concentric with that shape `offsetPx` outside it (negative: inside), so the ring keeps one width along the curve.
 */
export function smoothCorners(value: Radius, offsetPx = 0): CSSProperties {
  const shape = smoothShape(value);
  return {
    borderRadius: smoothRadius(value, offsetPx),
    ...(shape ? ({ cornerShape: shape } as CSSProperties) : {}),
  };
}

/**
 * For an element whose short side is known: a radius of half that side or more is a capsule end, which Figma draws as
 * a plain circle at any smoothing, while the browser would clamp the smoothed radius and keep its curve. Below that the
 * browser's clamp and Figma's (which lowers the smoothing to fit) differ by under 1px.
 */
export function smoothCornersFor(value: number, shortSide: number): CSSProperties {
  if (value >= shortSide / 2) return { borderRadius: value, cornerShape: 'round' } as CSSProperties;
  return smoothCorners(value);
}

type Corner = 'TopLeft' | 'TopRight' | 'BottomRight' | 'BottomLeft';
const CORNER_SHAPE_PROP: Record<Corner, string> = {
  TopLeft: 'cornerTopLeftShape',
  TopRight: 'cornerTopRightShape',
  BottomRight: 'cornerBottomRightShape',
  BottomLeft: 'cornerBottomLeftShape',
};

/** Per-corner radii (Figma values) as inline longhands with their corner shapes. */
export function smoothCornerRadii(radii: Partial<Record<Corner, Radius>>): CSSProperties {
  const style: Record<string, string> = {};
  for (const corner of Object.keys(radii) as Corner[]) {
    const value = radii[corner];
    if (value === undefined) continue;
    style[`border${corner}Radius`] = smoothRadius(value);
    const shape = smoothShape(value);
    if (shape) style[CORNER_SHAPE_PROP[corner]] = shape;
  }
  return style as CSSProperties;
}
