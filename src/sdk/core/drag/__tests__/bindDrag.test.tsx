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

// bindDrag and createDragSession against plain DOM (dom project): threshold, frames, release, cancels, the touch
// hold, the click after a drag, and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindDrag, createDragSession, isDragging, isDragPress, TOUCH_HOLD_MS, type BindDragOptions, type DragEnd } from '../bindDrag.ts';
import { fire, installFrames, listenerLedger, pointer } from './dragHarness.ts';

let frames: ReturnType<typeof installFrames>;
let el: HTMLElement;

beforeEach(() => {
  frames = installFrames();
  document.body.innerHTML = '<button id="grip">grip</button><a id="link" href="#x">link</a>';
  el = document.getElementById('grip') as HTMLElement;
});

afterEach(() => {
  frames.restore();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function follow(down: PointerEvent, options: Partial<BindDragOptions> = {}) {
  const moves: { x: number; y: number; dx: number }[] = [];
  const ends: DragEnd[] = [];
  const onStart = vi.fn(() => true);
  const stop = bindDrag(el, down, {
    onStart,
    onMove: (sample) => moves.push({ x: sample.x, y: sample.y, dx: sample.dx }),
    onEnd: (_event, end) => ends.push(end),
    ...options,
  });
  return { moves, ends, onStart, stop };
}

describe('bindDrag', () => {
  it('waits for the threshold, then reports moves at most once per frame, newest position', () => {
    const down = fire(el, 'pointerdown', { x: 10, y: 10 });
    const { moves, onStart } = follow(down, { threshold: 6 });
    fire(document, 'pointermove', { x: 14, y: 12 });
    expect(onStart).not.toHaveBeenCalled();
    fire(document, 'pointermove', { x: 17, y: 10 });
    fire(document, 'pointermove', { x: 30, y: 10 });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(moves).toEqual([]);
    frames.frame();
    expect(moves).toEqual([{ x: 30, y: 10, dx: 20 }]);
    expect(isDragPress(down)).toBe(true);
    // A layer stack reads this to leave Escape to the drag.
    expect(isDragging()).toBe(true);
    fire(document, 'pointerup', { x: 30, y: 10 });
    expect(isDragging()).toBe(false);
  });

  it('flushes a pending move before a release ends it, and ignores another pointer', () => {
    const down = fire(el, 'pointerdown', { x: 0, y: 0 });
    const { moves, ends } = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 50, y: 0 });
    fire(document, 'pointermove', { x: 90, y: 0, id: 2 });
    fire(document, 'pointerup', { x: 60, y: 0, id: 2 });
    expect(ends).toEqual([]);
    fire(document, 'pointerup', { x: 50, y: 0 });
    expect(moves.at(-1)?.x).toBe(50);
    expect(ends).toEqual([{ canceled: false, reason: 'release', dragged: true, started: true, source: 'mouse' }]);
  });

  it('swallows the click a drag sends, but not the click of a press that never moved', () => {
    const clicked = vi.fn();
    el.addEventListener('click', clicked);
    let down = fire(el, 'pointerdown', { x: 0, y: 0 });
    follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 20, y: 0 });
    fire(document, 'pointerup', { x: 20, y: 0 });
    el.click();
    expect(clicked).not.toHaveBeenCalled();
    down = fire(el, 'pointerdown', { x: 0, y: 0 });
    follow(down, { threshold: 3 });
    fire(document, 'pointerup', { x: 0, y: 0 });
    el.click();
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('ends as a release when a mouse comes back with no button held (released outside the frame)', () => {
    const down = fire(el, 'pointerdown', { x: 0, y: 0 });
    const { ends } = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 20, y: 0 });
    fire(document, 'pointermove', { x: 30, y: 0, buttons: 0 });
    expect(ends[0]).toMatchObject({ canceled: false, reason: 'release' });
  });

  it('keeps a scripted drag whose moves carry no buttons at all (a test, an agent), as the live copies did', () => {
    const down = fire(el, 'pointerdown', { x: 0, y: 0, buttons: 0 });
    const { ends } = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 20, y: 0, buttons: 0 });
    fire(document, 'pointermove', { x: 30, y: 0, buttons: 0 });
    expect(ends).toHaveLength(0);
  });

  it('cancels on pointercancel, and on Escape once started without the Escape reaching anything else', () => {
    let down = fire(el, 'pointerdown');
    let result = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 9 });
    fire(document, 'pointercancel');
    expect(result.ends[0]).toMatchObject({ canceled: true, reason: 'pointercancel' });

    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    down = fire(el, 'pointerdown');
    result = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 9 });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    el.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(result.ends[0]).toMatchObject({ canceled: true, reason: 'escape-key' });
    window.removeEventListener('keydown', outer);
  });

  it('cancels a drag when the window loses focus or the tab is hidden', () => {
    let down = fire(el, 'pointerdown');
    let result = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 9 });
    window.dispatchEvent(new Event('blur'));
    expect(result.ends[0]).toMatchObject({ canceled: true, reason: 'window-blur' });

    down = fire(el, 'pointerdown');
    result = follow(down, { threshold: 3 });
    fire(document, 'pointermove', { x: 9 });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    expect(result.ends[0]).toMatchObject({ canceled: true, reason: 'hidden' });
  });

  it('lets onStart refuse a drag', () => {
    const down = fire(el, 'pointerdown');
    const { ends, moves } = follow(down, { threshold: 3, onStart: () => false });
    fire(document, 'pointermove', { x: 9 });
    frames.frame();
    expect(moves).toEqual([]);
    expect(ends[0]).toMatchObject({ canceled: true, reason: 'refused' });
  });

  it('starts a touch drag after a 300 ms still press without blocking page scroll before it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // A finger that moves before the hold is a scroll: the drag never starts and the page keeps its touchmove.
    let down = fire(el, 'pointerdown', { type: 'touch' });
    let result = follow(down, { threshold: 6 });
    const early = new Event('touchmove', { cancelable: true, bubbles: true });
    document.dispatchEvent(early);
    expect(early.defaultPrevented).toBe(false);
    fire(document, 'pointermove', { type: 'touch', y: 20 });
    expect(result.ends[0]).toMatchObject({ canceled: true, reason: 'scroll', started: false });
    expect(result.onStart).not.toHaveBeenCalled();

    // A still finger lifts at 300ms; from then on the page does not scroll under it.
    down = fire(el, 'pointerdown', { type: 'touch' });
    result = follow(down, { threshold: 6 });
    vi.advanceTimersByTime(TOUCH_HOLD_MS - 1);
    expect(result.onStart).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(result.onStart).toHaveBeenCalledTimes(1);
    const late = new Event('touchmove', { cancelable: true, bubbles: true });
    document.dispatchEvent(late);
    expect(late.defaultPrevented).toBe(true);
    const menu = new Event('contextmenu', { cancelable: true, bubbles: true });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    fire(document, 'pointermove', { type: 'touch', y: 40 });
    frames.frame();
    expect(result.moves.at(-1)?.dx).toBe(0);
    fire(document, 'pointerup', { type: 'touch', y: 40 });
    expect(result.ends[0]).toMatchObject({ canceled: false, source: 'touch' });
  });

  it('skips the hold on an element that never pans (touch-action: none)', () => {
    el.style.touchAction = 'none';
    const down = fire(el, 'pointerdown', { type: 'touch' });
    const { onStart } = follow(down, { threshold: 6 });
    fire(document, 'pointermove', { type: 'touch', x: 10 });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('leaves no listener or timer behind after a release or the cleanup', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ledger = listenerLedger();
    try {
      let down = fire(el, 'pointerdown', { type: 'touch' });
      const result = follow(down, { threshold: 3 });
      result.stop();
      expect(vi.getTimerCount()).toBe(0);
      down = fire(el, 'pointerdown');
      follow(down, { threshold: 3 });
      fire(document, 'pointermove', { x: 20 });
      fire(document, 'pointerup', { x: 20 });
      vi.runAllTimers();
      expect(frames.pending()).toBe(0);
      expect(ledger.leftover()).toEqual([]);
    } finally {
      ledger.restore();
    }
  });
});

describe('createDragSession', () => {
  it('starts one drag at a time from the main button and the first finger', () => {
    const session = createDragSession();
    expect(session.accepts(pointer('pointerdown', { button: 2 }))).toBe(false);
    expect(session.accepts(pointer('pointerdown', { type: 'touch', primary: false }))).toBe(false);
    const down = pointer('pointerdown');
    expect(session.accepts(down)).toBe(true);
    const ends: DragEnd[] = [];
    session.start(el, down, { threshold: 3, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
    expect(session.active()).toBe(true);
    expect(session.accepts(pointer('pointerdown', { type: 'pen' }))).toBe(false);
    // A new mouse press means the running one missed its release.
    expect(session.accepts(pointer('pointerdown'))).toBe(true);
    expect(ends[0]).toMatchObject({ canceled: true, reason: 'refused' });
  });

  it('cancels the running drag when its owner is destroyed', () => {
    const cleanups: (() => void)[] = [];
    const session = createDragSession((cleanup) => cleanups.push(cleanup));
    const onEnd = vi.fn();
    session.start(el, pointer('pointerdown'), { threshold: 3, onMove: () => {}, onEnd });
    cleanups.forEach((cleanup) => cleanup());
    expect(onEnd).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ canceled: true }));
    expect(session.active()).toBe(false);
  });
});
