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


// The page's one hover slot: a scroll that takes a surface down under a resting pointer keeps its arrival so the next
// real move inside the anchor brings it back (S3-04), and `holdsHoverTarget` matches only nodes mounted inside the
// portaled hover surface itself — never its trigger/anchor on the page.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimHover, holdsHoverTarget, installHover, isHoverQuiet, releaseHover, resetHoverForTests, whenPointerMoves } from '../hover.ts';

const move = (target: Element, x: number, y: number) =>
  target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
const scroll = () => window.dispatchEvent(new Event('scroll'));

afterEach(() => {
  resetHoverForTests();
  document.body.innerHTML = '';
});

const setup = () => {
  document.body.innerHTML = '<div id="cell"><span id="inner">$3.38</span></div><div id="other">x</div><div id="card">card</div>';
  const at = (id: string) => document.getElementById(id)!;
  return { cell: at('cell'), inner: at('inner'), other: at('other'), card: at('card') };
};

describe('S3-04: a scroll under a resting pointer keeps the arrival', () => {
  it('a surface that a late scroll took down comes back on the next real move inside its anchor', () => {
    installHover();
    const { cell, inner } = setup();
    const dismiss = vi.fn();
    const reopen = vi.fn();
    // The pointer arrived on the cell and its card opened (the page was not quiet yet)...
    move(inner, 100, 50);
    claimHover(Symbol('card'), { dismiss, el: () => null, anchor: () => cell, reopen });
    // ...then the scroll that `scrollIntoView` started lands: the card goes at once.
    scroll();
    expect(dismiss).toHaveBeenCalledWith('scroll');
    expect(isHoverQuiet()).toBe(true);
    // The move Chrome sends once the scroll settles keeps the position: nothing yet.
    move(inner, 100, 50);
    expect(reopen).not.toHaveBeenCalled();
    // A later scroll event of the same gesture does not drop it either.
    scroll();
    move(inner, 101, 50);
    expect(reopen).toHaveBeenCalledTimes(1);
  });

  it('a real move that lands outside the anchor drops the kept arrival', () => {
    installHover();
    const { cell, inner, other } = setup();
    const reopen = vi.fn();
    move(inner, 100, 50);
    claimHover(Symbol('card'), { dismiss: () => undefined, el: () => null, anchor: () => cell, reopen });
    scroll();
    move(other, 300, 50);
    move(inner, 102, 50);
    expect(reopen).not.toHaveBeenCalled();
  });

  it('an arrival after a scroll with no pointer history runs on the first move inside its trigger', () => {
    installHover();
    const { cell, inner } = setup();
    scroll();
    const run = vi.fn();
    whenPointerMoves(cell, run);
    move(inner, 10, 10);
    move(inner, 12, 10);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('[one hover surface]: holdsHoverTarget & fading handoff', () => {
  it('holds only nodes inside the open portaled surface itself, never triggers inside its page anchor', () => {
    const { cell, inner, other, card } = setup();
    expect(holdsHoverTarget(inner)).toBe(false);
    claimHover(Symbol('card'), { dismiss: () => undefined, el: () => card, anchor: () => cell });
    expect(holdsHoverTarget(card.firstChild)).toBe(true);
    expect(holdsHoverTarget(inner)).toBe(false);
    expect(holdsHoverTarget(other)).toBe(false);
    expect(holdsHoverTarget(null)).toBe(false);
  });

  it('immediately runs a released surface’s fade teardown when another surface claims the slot', () => {
    const { card } = setup();
    const first = Symbol('first');
    const second = Symbol('second');
    const hideFading = vi.fn();
    claimHover(first, { dismiss: () => undefined, el: () => card });
    releaseHover(first, hideFading);
    expect(hideFading).not.toHaveBeenCalled();
    claimHover(second, { dismiss: () => undefined, el: () => null });
    expect(hideFading).toHaveBeenCalledTimes(1);
  });
});
