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

// The page's one hover slot (hover menus open at once, vanish on a scroll, and move fluidly between
// neighbours; `accHover.ts`, after the Design Layer tooltip).
import { describe, expect, it, vi } from 'vitest';
import {
  hoverExitOf,
  hoverOffset,
  claimAccHover,
  dropAccHover,
  placeAccHover,
  releaseAccHover,
  takeAccHoverTravel,
  whenAccHoverGone,
} from '../hover.ts';

const rect = (left: number, top: number, width = 200, height = 100) => ({ left, top, width, height });

/** A placed surface whose box reads as `r` (jsdom lays nothing out). */
function surface(r: ReturnType<typeof rect>) {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r });
  document.body.append(el);
  return el;
}

describe('accHoverOffset: the glide between neighbours', () => {
  it('lines up the edges the surface keeps on its anchor', () => {
    // A card hung under the next cell by its left edge starts where the last card's left edge was.
    expect(hoverOffset(rect(100, 300), rect(260, 300, 120), { x: 'start', y: 'top' })).toEqual({ dx: -160, dy: 0 });
    // One ending on a figure's right edge glides by its right edge.
    expect(hoverOffset(rect(100, 300), rect(260, 300, 120), { x: 'end', y: 'top' })).toEqual({ dx: -80, dy: 0 });
    // Flipped above its anchor, by its bottom edge.
    expect(hoverOffset(rect(100, 300, 200, 100), rect(100, 160, 200, 120), { x: 'start', y: 'bottom' })).toEqual({ dx: 0, dy: 120 });
  });

  it('opens in place when the two are not neighbours, or already coincide', () => {
    // More than twice the smaller height apart, edge to edge.
    expect(hoverOffset(rect(0, 0), rect(0, 500), { x: 'start', y: 'top' })).toBeNull();
    expect(hoverOffset(rect(0, 0), rect(0, 0), { x: 'start', y: 'top' })).toBeNull();
    expect(hoverOffset(null, rect(0, 0), { x: 'start', y: 'top' })).toBeNull();
  });
});

describe('the one slot', () => {
  it('hands off: the next host takes the slot, the shown surface waits for its successor, then goes', () => {
    const a = Symbol('a');
    const b = Symbol('b');
    const dismissA = vi.fn();
    claimAccHover(a, dismissA);
    const shown = surface(rect(100, 300));
    placeAccHover(shown);
    claimAccHover(b, vi.fn());
    expect(dismissA).toHaveBeenCalledOnce();
    expect(hoverExitOf(shown)).toBe('handoff');
    // The glide starts where the last surface was displayed.
    expect(takeAccHoverTravel()).toEqual(rect(100, 300));
    expect(takeAccHoverTravel()).toBeNull();
    const gone = vi.fn();
    whenAccHoverGone(shown, gone);
    placeAccHover(surface(rect(300, 300)));
    expect(gone).toHaveBeenCalledOnce();
    expect(shown.style.visibility).toBe('hidden');
    expect(hoverExitOf(shown)).toBe('gone');
  });

  it('fades when the pointer left, and stays warm: the next surface glides from it', () => {
    const a = Symbol('a');
    claimAccHover(a, vi.fn());
    const shown = surface(rect(100, 300));
    placeAccHover(shown);
    releaseAccHover(a);
    expect(hoverExitOf(shown)).toBe('fade');
    claimAccHover(Symbol('b'), vi.fn());
    expect(takeAccHoverTravel()).toEqual(rect(100, 300));
  });

  it('is gone at once on an answer (Escape, a press, a pick)', () => {
    const a = Symbol('a');
    claimAccHover(a, vi.fn());
    const shown = surface(rect(100, 300));
    placeAccHover(shown);
    dropAccHover(a);
    expect(shown.style.visibility).toBe('hidden');
    expect(hoverExitOf(shown)).toBe('gone');
  });

  it('is gone at once on a scroll, lets its host go, and the next surface opens in place', () => {
    const dismiss = vi.fn();
    claimAccHover(Symbol('a'), dismiss);
    const shown = surface(rect(100, 300));
    placeAccHover(shown);
    window.dispatchEvent(new Event('scroll'));
    expect(shown.style.visibility).toBe('hidden');
    expect(dismiss).toHaveBeenCalledOnce();
    claimAccHover(Symbol('b'), vi.fn());
    expect(takeAccHoverTravel()).toBeNull();
  });

  it('keeps a surface its own list scrolls inside (a long menu)', () => {
    const dismiss = vi.fn();
    claimAccHover(Symbol('a'), dismiss);
    const shown = surface(rect(100, 300));
    const list = document.createElement('div');
    shown.append(list);
    placeAccHover(shown);
    list.dispatchEvent(new Event('scroll'));
    expect(dismiss).not.toHaveBeenCalled();
    expect(shown.style.visibility).toBe('');
  });
});
