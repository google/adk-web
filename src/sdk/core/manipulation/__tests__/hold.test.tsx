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

// bindHold and bindRepeat (dom project): a short press clicks, a held one does not; repeats; tolerance, Escape and
// focus cancel; keys; touch steps on release; a click with no press steps once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindHold, type HoldEndDetails } from '../hold.ts';
import { bindRepeat } from '../repeat.ts';
import { fire, listenerLedger } from '../../drag/__tests__/dragHarness.ts';

let el: HTMLButtonElement;
let clicks: number;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<button id="b">Delete</button>';
  el = document.getElementById('b') as HTMLButtonElement;
  clicks = 0;
  el.addEventListener('click', () => clicks++);
});
afterEach(() => {
  // Drain timers a drag left (its click swallow), so they cannot reach the next test.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const key = (type: 'keydown' | 'keyup', k: string) => el.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));

describe('bindHold', () => {
  it('runs onHold after the delay, marks the element, and swallows the click a held press sends', () => {
    const held = vi.fn();
    const ends: HoldEndDetails[] = [];
    bindHold(el, { delay: 500, onHold: held, onEnd: (end) => ends.push(end) });
    expect(el.style.getPropertyValue('--sdk-hold-delay')).toBe('500ms');
    fire(el, 'pointerdown', { x: 5, y: 5 });
    expect(el.hasAttribute('data-holding')).toBe(true);
    vi.advanceTimersByTime(499);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('data-held')).toBe(true);
    fire(document, 'pointerup', { x: 5, y: 5 });
    el.click();
    expect(clicks).toBe(0);
    expect(ends).toMatchObject([{ held: true, canceled: false, input: 'mouse' }]);
    expect(el.hasAttribute('data-holding')).toBe(false);
  });

  it('lets a short press click as usual', () => {
    const held = vi.fn();
    bindHold(el, { onHold: held });
    fire(el, 'pointerdown', { x: 5, y: 5 });
    vi.advanceTimersByTime(200);
    fire(document, 'pointerup', { x: 5, y: 5 });
    el.click();
    expect(held).not.toHaveBeenCalled();
    expect(clicks).toBe(1);
  });

  it('repeats onHold while held until it returns false', () => {
    let count = 0;
    bindHold(el, { delay: 100, repeat: 50, onHold: () => ++count < 3 });
    fire(el, 'pointerdown', { x: 5, y: 5 });
    vi.advanceTimersByTime(1000);
    expect(count).toBe(3);
  });

  it('cancels when the pointer moves past the tolerance before the hold, and on Escape, without a click', () => {
    const ends: HoldEndDetails[] = [];
    const held = vi.fn();
    bindHold(el, { tolerance: 10, onHold: held, onEnd: (end) => ends.push(end) });
    fire(el, 'pointerdown', { x: 5, y: 5 });
    fire(document, 'pointermove', { x: 30, y: 5 });
    vi.advanceTimersByTime(1000);
    expect(held).not.toHaveBeenCalled();
    fire(document, 'pointerup', { x: 30, y: 5 });
    el.click();
    expect(clicks).toBe(0);
    fire(el, 'pointerdown', { x: 5, y: 5, id: 2 });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(ends.map((end) => end.canceled)).toEqual([true, true]);
  });

  it('holds from the keyboard: a short key press clicks once, a held one runs onHold and does not click', () => {
    const held = vi.fn();
    bindHold(el, { delay: 300, onHold: held });
    el.focus();
    key('keydown', 'Enter');
    key('keyup', 'Enter');
    expect(clicks).toBe(1);
    key('keydown', ' ');
    vi.advanceTimersByTime(300);
    key('keydown', ' ');
    key('keyup', ' ');
    expect(held).toHaveBeenCalledTimes(1);
    expect(clicks).toBe(1);
  });

  it('leaves no listener behind after a press and the cleanup', () => {
    const ledger = listenerLedger();
    const stop = bindHold(el, { onHold: () => {} });
    fire(el, 'pointerdown', { x: 5, y: 5 });
    vi.advanceTimersByTime(600);
    fire(document, 'pointerup', { x: 5, y: 5 });
    vi.runAllTimers();
    stop();
    expect(ledger.leftover(['click', 'pointerdown', 'pointerup', 'pointercancel'])).toEqual([]);
    expect(el.style.getPropertyValue('--sdk-hold-delay')).toBe('');
    ledger.restore();
  });
});

describe('bindRepeat', () => {
  it('steps once as a mouse goes down, then repeats while held, and the click after it does not step again', () => {
    const steps: string[] = [];
    bindRepeat(el, { delay: 400, repeat: 60, onStep: ({ input, count }) => void steps.push(`${input}${count}`) });
    fire(el, 'pointerdown', { x: 5, y: 5 });
    expect(steps).toEqual(['mouse1']);
    vi.advanceTimersByTime(400 + 60 * 2);
    expect(steps).toEqual(['mouse1', 'mouse2', 'mouse3', 'mouse4']);
    fire(document, 'pointerup', { x: 5, y: 5 });
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(steps).toHaveLength(4);
  });

  it('steps a touch on release, so a scroll that starts on the button never steps, and stops at a bound', () => {
    const steps: number[] = [];
    bindRepeat(el, { onStep: ({ count }) => (steps.push(count), count < 2) });
    fire(el, 'pointerdown', { x: 5, y: 5, type: 'touch' });
    expect(steps).toEqual([]);
    fire(document, 'pointerup', { x: 5, y: 5, type: 'touch' });
    expect(steps).toEqual([1]);
    fire(el, 'pointerdown', { x: 5, y: 5, type: 'touch', id: 3 });
    vi.advanceTimersByTime(2000);
    expect(steps).toEqual([1, 1, 2]);
  });

  it('steps on a key press once (not again on the click that follows) and on a click with no press', async () => {
    const steps: string[] = [];
    bindRepeat(el, { onStep: ({ input }) => void steps.push(input) });
    el.focus();
    key('keydown', 'Enter');
    key('keyup', 'Enter');
    await Promise.resolve();
    el.click();
    expect(steps).toEqual(['keyboard', 'click']);
  });
});
