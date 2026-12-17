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

// Which way a stroke points, as one of a few equal wedges around its start: a radial or marking menu's choice, a
// flick that picks a reaction, a swipe that means one action one way and another the other way.

export interface SectorOptions {
  /** Strokes shorter than this, in px, point nowhere (-1). Defaults to 18. */
  deadZone?: number;
  /** Where wedge 0 is centered, in turns clockwise from straight up. Defaults to 0 (up). */
  start?: number;
  /**
   * Mirrors left and right, so wedges count counterclockwise in a right-to-left layout: with four, 1 is the side the
   * text starts from on both. Pass `isRTL(el)` at event time. Defaults to false.
   */
  rtl?: boolean;
}

/**
 * The wedge a stroke of `(dx, dy)` px points into, from 0 to `count - 1`, clockwise from the top, each wedge centered
 * on its direction (with four: 0 up, 1 right, 2 down, 3 left). -1 inside the dead zone, for fewer than one wedge, or
 * for a stroke that is not a number. Pure.
 */
export function sectorOf(dx: number, dy: number, count: number, options: SectorOptions = {}): number {
  const wedges = Math.floor(count);
  if (!(wedges >= 1) || !Number.isFinite(dx) || !Number.isFinite(dy)) return -1;
  if (Math.hypot(dx, dy) < (options.deadZone ?? 18)) return -1;
  const x = options.rtl ? -dx : dx;
  // atan2(x, -y) is the clockwise angle from straight up, in screen coordinates (y grows down).
  const turns = Math.atan2(x, -dy) / (2 * Math.PI) - (options.start ?? 0);
  const wrapped = ((turns % 1) + 1) % 1;
  return Math.round(wrapped * wedges) % wedges;
}
