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

// nearestInDirection and spatialMove as pure logic (unit project, no DOM): boxes are plain numbers and key events are
// plain objects shaped like KeyboardEvent.
import { describe, expect, it } from 'vitest';
import type { RovingMoveContext } from '../rovingFocus.ts';
import { nearestInDirection, spatialMove, type SpatialRect } from '../spatial.ts';

const box = (left: number, top: number, width = 10, height = 10): SpatialRect => ({ left, top, right: left + width, bottom: top + height });

type Key = Partial<Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'keyCode'>>;
const key = (init: Key) => ({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, ...init }) as unknown as KeyboardEvent;

// A board of notes placed anywhere, addressed by key; `rect` supplies positions so no element is measured.
const BOARD: Record<string, SpatialRect> = {
  a: box(0, 0),
  b: box(40, 0),
  c: box(80, 4),
  d: box(0, 40),
  e: box(44, 44),
};
const context = (from: string, keys = Object.keys(BOARD), rtl = false): RovingMoveContext =>
  ({
    from: { key: from, props: undefined, el: undefined as unknown as HTMLElement },
    items: keys.map((k) => ({ key: k, props: undefined })),
    rtl,
  }) as RovingMoveContext;
const board = spatialMove({ rect: (_el, k) => BOARD[k] });

describe('nearestInDirection', () => {
  it('finds the nearest box to the right and returns undefined when nothing lies that way', () => {
    const candidates = [
      { key: 'near', rect: box(20, 0) },
      { key: 'far', rect: box(60, 0) },
    ];
    expect(nearestInDirection(box(0, 0), candidates, [1, 0])).toBe('near');
    expect(nearestInDirection(box(0, 0), candidates, 'left')).toBeUndefined();
  });

  it('ignores boxes behind or level with the origin', () => {
    expect(nearestInDirection(box(0, 0), [{ key: 'same', rect: box(0, 0) }, { key: 'behind', rect: box(0, -20) }], 'down')).toBeUndefined();
  });

  it('prefers a box straight ahead over a closer one off to the side', () => {
    const candidates = [
      { key: 'aside', rect: box(18, 30) },
      { key: 'ahead', rect: box(40, 0) },
    ];
    expect(nearestInDirection(box(0, 0), candidates, 'right')).toBe('ahead');
  });

  it('prefers a box inside the 45 degree cone over one outside it', () => {
    const candidates = [
      { key: 'outside', rect: box(30, 60) },
      { key: 'cone', rect: box(60, 30) },
    ];
    expect(nearestInDirection(box(0, 0), candidates, 'right')).toBe('cone');
  });

  it('measures edges, so a wide card beside a narrow one is its neighbor rather than a narrow card farther on', () => {
    // From a narrow card, a wide card starts 4px away but its center is far; a narrow card sits 30px on, in the same band.
    const candidates = [
      { key: 'narrow-far', rect: box(44, 0, 10, 10) },
      { key: 'wide-near', rect: box(14, 0, 200, 10) },
    ];
    expect(nearestInDirection(box(0, 0), candidates, 'right')).toBe('wide-near');
  });

  it('breaks a tie of equal gaps by alignment, then by the candidate listed first', () => {
    const aligned = nearestInDirection(box(0, 0), [{ key: 'low', rect: box(20, 4) }, { key: 'level', rect: box(20, 0) }], 'right');
    expect(aligned).toBe('level');
    const tie = nearestInDirection(box(0, 0), [{ key: 'first', rect: box(20, 0) }, { key: 'second', rect: box(20, 0) }], 'right');
    expect(tie).toBe('first');
  });

  it('accepts a diagonal vector and points without size (a ring of actions)', () => {
    const point = (x: number, y: number): SpatialRect => ({ left: x, right: x, top: y, bottom: y });
    const ring = [
      { key: 'ne', rect: point(10, -10) },
      { key: 'sw', rect: point(-10, 10) },
    ];
    expect(nearestInDirection(point(0, 0), ring, [1, -1])).toBe('ne');
    expect(nearestInDirection(point(0, 0), ring, [0, 0])).toBeUndefined();
  });
});

describe('spatialMove', () => {
  it('moves each arrow to the nearest note on the board', () => {
    expect(board(key({ key: 'ArrowRight' }), context('a'))).toBe('b');
    expect(board(key({ key: 'ArrowRight' }), context('b'))).toBe('c');
    expect(board(key({ key: 'ArrowDown' }), context('a'))).toBe('d');
    expect(board(key({ key: 'ArrowDown' }), context('b'))).toBe('e');
    expect(board(key({ key: 'ArrowUp' }), context('e'))).toBe('b');
    expect(board(key({ key: 'ArrowLeft' }), context('e'))).toBe('d');
    expect(board(key({ key: 'ArrowUp' }), context('a'))).toBeUndefined();
  });

  it('keeps physical directions in right-to-left text: Left is left on screen', () => {
    expect(board(key({ key: 'ArrowLeft' }), context('b', undefined, true))).toBe('a');
    expect(board(key({ key: 'ArrowRight' }), context('b', undefined, true))).toBe('c');
  });

  it('sends Home and End to the first and last item in order, or leaves them with homeEnd none', () => {
    expect(board(key({ key: 'Home' }), context('e'))).toBe('a');
    expect(board(key({ key: 'End' }), context('a'))).toBe('e');
    const none = spatialMove({ rect: (_el, k) => BOARD[k], homeEnd: 'none' });
    expect(none(key({ key: 'Home' }), context('e'))).toBeUndefined();
  });

  it('leaves Alt, Ctrl and Meta chords and other keys alone, for a component shortcut like nudging', () => {
    expect(board(key({ key: 'ArrowRight', altKey: true }), context('a'))).toBeUndefined();
    expect(board(key({ key: 'ArrowRight', ctrlKey: true }), context('a'))).toBeUndefined();
    expect(board(key({ key: 'ArrowRight', metaKey: true }), context('a'))).toBeUndefined();
    expect(board(key({ key: 'Enter' }), context('a'))).toBeUndefined();
  });

  it('ignores arrows during IME composition, including Safari key code 229', () => {
    expect(board(key({ key: 'ArrowRight', isComposing: true }), context('a'))).toBeUndefined();
    expect(board(key({ key: 'ArrowRight', keyCode: 229 }), context('a'))).toBeUndefined();
  });

  it('skips an item whose rect is unknown (not rendered in a virtual board)', () => {
    const partial = spatialMove({ rect: (_el, k) => (k === 'b' ? null : BOARD[k]) });
    expect(partial(key({ key: 'ArrowRight' }), context('a'))).toBe('c');
  });
});
