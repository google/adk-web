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

// The geometry of a box resized by one of its eight handles (a crop, a widget on a board): pure, so a caller can run
// it from a pointer drag (`bindDrag`) or a key. `createResize` covers ACC's one-dimensional edges; this covers two.

import { clamp } from './common.ts';

export interface ResizeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The edge or corner a handle drags, by compass point, or `move` for the whole box. */
export type ResizeHandle = 'n' | 'e' | 's' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move';

export interface ResizeLimits {
  /** The area the box stays inside. */
  bounds?: { left: number; top: number; right: number; bottom: number };
  /** Defaults to 1 by 1. */
  min?: { width: number; height: number };
  max?: { width: number; height: number };
  /** Width over height, kept while it resizes. */
  aspect?: number;
}

/** The cursor that shows what each handle does. */
export const resizeCursors: Readonly<Record<ResizeHandle, string>> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  move: 'move',
};

/** The box a handle makes when it moves by `dx`, `dy` from `from`, within the limits. The opposite edges stay put. */
export function resizeBox(from: ResizeBox, handle: ResizeHandle, dx: number, dy: number, limits: ResizeLimits = {}): ResizeBox {
  const area = limits.bounds ?? { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
  if (handle === 'move') {
    return {
      ...from,
      x: clamp(from.x + dx, area.left, area.right - from.width),
      y: clamp(from.y + dy, area.top, area.bottom - from.height),
    };
  }
  const min = limits.min ?? { width: 1, height: 1 };
  const max = limits.max ?? { width: Infinity, height: Infinity };
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  // The fixed edges, and the room the moving ones have before the bounds or the max.
  const fixedX = west ? from.x + from.width : from.x;
  const fixedY = north ? from.y + from.height : from.y;
  const roomX = Math.min(max.width, west ? fixedX - area.left : area.right - fixedX);
  const roomY = Math.min(max.height, north ? fixedY - area.top : area.bottom - fixedY);
  let width = from.width + (east ? dx : west ? -dx : 0);
  let height = from.height + (south ? dy : north ? -dy : 0);
  const ratio = limits.aspect;
  if (ratio) {
    const horizontal = west || east;
    const vertical = north || south;
    // A corner follows the side that changed more; an edge drives the other side.
    const widthLeads = horizontal && (!vertical || Math.abs(width / from.width - 1) >= Math.abs(height / from.height - 1));
    if (!widthLeads) width = height * ratio;
    // A side the handle does not touch grows about the box's middle, so it needs room on both sides.
    const midX = from.x + from.width / 2;
    const midY = from.y + from.height / 2;
    const fitX = horizontal ? roomX : 2 * Math.min(midX - area.left, area.right - midX, max.width / 2);
    const fitY = vertical ? roomY : 2 * Math.min(midY - area.top, area.bottom - midY, max.height / 2);
    width = clamp(width, Math.max(min.width, min.height * ratio), Math.min(fitX, fitY * ratio));
    height = width / ratio;
  } else {
    width = clamp(width, min.width, roomX);
    height = clamp(height, min.height, roomY);
  }
  const x = west ? fixedX - width : east ? fixedX : from.x + (from.width - width) / 2;
  const y = north ? fixedY - height : south ? fixedY : from.y + (from.height - height) / 2;
  return { x, y, width, height };
}
