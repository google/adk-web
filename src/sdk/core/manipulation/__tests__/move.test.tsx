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

// createMove (dom project): a drag past the slop through a live draft, scale, groups, bounds and the grid, Escape,
// Alt with the arrows, announcements and cues.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createMove, type MoveDraft, type MoveOptions, type MovePoint } from '../move.ts';
import { fire, installFrames } from '../../drag/__tests__/dragHarness.ts';

type State = { positions: Record<string, MovePoint>; draft: MoveDraft | null };
let frames: ReturnType<typeof installFrames>;
let el: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  frames = installFrames();
  document.body.innerHTML = '<div id="card" tabindex="0"></div>';
  el = document.getElementById('card') as HTMLElement;
});
afterEach(() => {
  frames.restore();
  // Drain timers a drag left (its click swallow), so they cannot reach the next test.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function setup(options: Partial<MoveOptions<State>> = {}) {
  const store = createStore<State>({ positions: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, c: { x: 0, y: 100 } }, draft: null });
  const sets: string[][] = [];
  const move = createMove<State>(
    { store, onDestroy: () => {} },
    {
      key: 'positions',
      draft: 'draft',
      set: (value, details) => {
        sets.push(details.keys);
        store.set({ positions: value });
        return true;
      },
      label: (key) => key.toUpperCase(),
      ...options,
    },
  );
  const press = (key = 'a', at = { x: 10, y: 10 }) => {
    const down = fire(el, 'pointerdown', at);
    move.pointerdown(down, key, el);
  };
  const to = (x: number, y: number) => {
    fire(document, 'pointermove', { x, y });
    frames.frame();
  };
  return { store, move, sets, press, to, up: (x = 0, y = 0) => fire(document, 'pointerup', { x, y }) };
}

describe('createMove', () => {
  it('waits for the 6px slop, follows through a draft with a live translate, and commits one change on release', () => {
    const { store, move, sets, press, to, up } = setup();
    press();
    to(13, 10);
    expect(store.get().draft).toBe(null);
    to(40, 30);
    expect(store.get().draft).toEqual({ keys: ['a'], dx: 30, dy: 20 });
    expect(move.style(store.get(), 'a')).toEqual({ translate: '30px 20px', '--sdk-move-x': '30px', '--sdk-move-y': '20px' });
    expect(move.dragging(store.get(), 'a')).toBe(true);
    expect(move.pointOf(store.get(), 'a')).toEqual({ x: 30, y: 20 });
    expect(sets).toEqual([]);
    up(40, 30);
    expect(store.get().positions.a).toEqual({ x: 30, y: 20 });
    expect(store.get().draft).toBe(null);
    expect(sets).toEqual([['a']]);
  });

  it('divides by the scale (a zoomed canvas) and lands on the grid', () => {
    const { store, press, to, up } = setup({ scale: () => 2, step: () => 8 });
    press();
    to(10 + 50, 10 + 30);
    up();
    expect(store.get().positions.a).toEqual({ x: 24, y: 16 });
  });

  it('moves the group with the pressed item and keeps bounds; a disabled item stays', () => {
    const { store, press, to, up } = setup({
      group: () => ['a', 'b', 'c'],
      disabled: (key) => key === 'c',
      bounds: () => ({ minX: 0, minY: 0, maxX: 120, maxY: 120 }),
    });
    press();
    to(60, 10);
    up();
    expect(store.get().positions).toEqual({ a: { x: 50, y: 0 }, b: { x: 120, y: 0 }, c: { x: 0, y: 100 } });
  });

  it('puts the items back on Escape and cues trigger then cancel; a drop cues rest', () => {
    const cues: GestureCue[] = [];
    const { store, press, to, up } = setup({ feedback: { cue: (cue) => cues.push(cue) } });
    press();
    to(60, 10);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    up();
    expect(store.get().positions.a).toEqual({ x: 0, y: 0 });
    expect(store.get().draft).toBe(null);
    press();
    to(60, 10);
    up();
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'cancel', 'trigger', 'rest']);
  });

  it('nudges with Alt and the arrows (Shift for ten steps), silently, and announces where it went', () => {
    const cues: GestureCue[] = [];
    const { store, move } = setup({ step: () => 8, feedback: { cue: (cue) => cues.push(cue) } });
    const key = (init: KeyboardEventInit) => move.keydown(new KeyboardEvent('keydown', { cancelable: true, ...init }), 'a');
    expect(key({ key: 'ArrowRight' })).toBe(false);
    expect(key({ key: 'ArrowRight', altKey: true })).toBe(true);
    expect(key({ key: 'ArrowDown', altKey: true, shiftKey: true })).toBe(true);
    expect(store.get().positions.a).toEqual({ x: 8, y: 80 });
    expect(cues).toEqual([]);
    vi.advanceTimersByTime(10);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('A moved to 8, 80.');
  });

  it('moves and announces from code, and refuses a no-op', () => {
    const { store, move } = setup();
    expect(move.moveTo('b', { x: 100, y: 0 })).toBe(false);
    expect(move.moveTo('b', { x: 33, y: 7 })).toBe(true);
    expect(store.get().positions.b).toEqual({ x: 33, y: 7 });
  });
});
