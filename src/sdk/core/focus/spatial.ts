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

import { hasModifier, isComposing } from '../kernel/events.ts';
import type { RovingMoveContext } from './rovingFocus.ts';

/** A box on screen in one coordinate space, larger `top` farther down (what `getBoundingClientRect()` returns). */
export interface SpatialRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A direction by name, or as `[x, y]`: `[1, 0]` is right, `[0, -1]` is up. */
export type SpatialDirection = 'up' | 'down' | 'left' | 'right' | readonly [number, number];

export interface SpatialCandidate {
  key: string;
  rect: SpatialRect;
}

const VECTORS: Record<'up' | 'down' | 'left' | 'right', readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/** Arrow keys as physical directions: Left is left on screen in either reading direction. */
export const ARROW_DIRECTIONS: Readonly<Record<string, 'up' | 'down' | 'left' | 'right'>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

const EPSILON = 0.5;

/** How far apart two spans are (0 when they overlap) and how much they overlap (0 when apart). */
function spans(a0: number, a1: number, b0: number, b1: number) {
  return { gap: Math.max(0, b0 - a1, a0 - b1), overlap: Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) };
}

/**
 * The key of the box nearest `from` in a direction, or undefined when none lies that way. Ranking, best first: boxes
 * whose side span overlaps `from` (straight ahead, the same row or column band), then boxes inside a 45 degree cone,
 * then the rest. Inside a rank the smallest edge gap plus twice the side distance wins, then the candidate listed
 * first. Edges, not centers, measure the gap, so a wide card next to a narrow one still reads as the neighbor. Pure.
 */
export function nearestInDirection(
  from: SpatialRect,
  candidates: readonly SpatialCandidate[],
  direction: SpatialDirection,
): string | undefined {
  const [rawX, rawY] = typeof direction === 'string' ? VECTORS[direction] : direction;
  const length = Math.hypot(rawX, rawY);
  if (!length) return undefined;
  const dx = rawX / length;
  const dy = rawY / length;
  const axis = dx === 0 || dy === 0;
  const cx = (from.left + from.right) / 2;
  const cy = (from.top + from.bottom) / 2;

  let best: { key: string; tier: number; score: number } | undefined;
  for (const { key, rect } of candidates) {
    const x = (rect.left + rect.right) / 2 - cx;
    const y = (rect.top + rect.bottom) / 2 - cy;
    const ahead = x * dx + y * dy;
    if (ahead <= EPSILON) continue;
    let tier: number;
    let score: number;
    if (axis) {
      const horizontal = dy === 0;
      const along = horizontal ? spans(from.left, from.right, rect.left, rect.right) : spans(from.top, from.bottom, rect.top, rect.bottom);
      const side = horizontal ? spans(from.top, from.bottom, rect.top, rect.bottom) : spans(from.left, from.right, rect.left, rect.right);
      const offset = Math.abs(horizontal ? y : x);
      tier = side.overlap > 0 ? 0 : side.gap <= ahead ? 1 : 2;
      // The center offset breaks ties between boxes at the same gap, so the most aligned one wins.
      score = along.gap + side.gap * 2 + offset * 0.001;
    } else {
      const aside = Math.abs(x * dy - y * dx);
      tier = aside <= ahead ? 1 : 2;
      score = ahead + aside * 2;
    }
    if (!best || tier < best.tier || (tier === best.tier && score < best.score - 1e-9)) best = { key, tier, score };
  }
  return best?.key;
}

export interface SpatialMoveOptions {
  /** Where an item is. Defaults to its element's `getBoundingClientRect()`; an element the browser doesn't render is skipped. */
  rect?: (el: HTMLElement | undefined, key: string) => SpatialRect | null | undefined;
  /** What Home and End do: the first and last item in order (default), or nothing. */
  homeEnd?: 'order' | 'none';
}

function measured(el: HTMLElement | undefined): SpatialRect | null {
  if (!el || !el.isConnected) return null;
  // `display: none` gives no client rects and a zero box at the origin, which would look like a real neighbor.
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return null;
  return el.getBoundingClientRect();
}

/**
 * A `move` for `createRovingFocus` that sends each arrow to the nearest item on screen in its direction, for boards,
 * dashboards, rings and grids whose rows wrap at different widths. Directions are physical, so Left is left in
 * right-to-left text too. Home and End use the order. Arrows with Alt, Ctrl or Meta and keys during IME composition
 * are left alone, for a component's own shortcuts.
 */
export function spatialMove<P = unknown>(options: SpatialMoveOptions = {}) {
  const rectOf = (el: HTMLElement | undefined, key: string) => (options.rect ? options.rect(el, key) : measured(el)) ?? null;
  return (event: KeyboardEvent, context: RovingMoveContext<P>): string | undefined => {
    if (hasModifier(event) || isComposing(event)) return undefined;
    const { from, items } = context;
    if (event.key === 'Home' || event.key === 'End') {
      if (options.homeEnd === 'none') return undefined;
      return (event.key === 'Home' ? items[0] : items[items.length - 1])?.key;
    }
    const direction = ARROW_DIRECTIONS[event.key];
    if (!direction) return undefined;
    const origin = rectOf(from.el, from.key);
    if (!origin) return undefined;
    const candidates: SpatialCandidate[] = [];
    for (const item of items) {
      if (item.key === from.key) continue;
      const rect = rectOf(item.el, item.key);
      if (rect) candidates.push({ key: item.key, rect });
    }
    return nearestInDirection(origin, candidates, direction);
  };
}
