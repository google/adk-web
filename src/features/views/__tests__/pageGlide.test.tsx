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

// The page's glide around the add control (`pageGlide.ts`): one eased movement in one direction, a
// clock that a busy frame slows instead of cutting short, the room's clock when it follows the stack, and a glide the
// person stops with a wheel or a press.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACC_PAGE_GLIDE, pageGlideMs } from '../../../ui/shared/canvasMotion.ts';
import { glideScroll } from '../pageGlide.ts';

/** Frames driven by hand: `frame(dt)` runs the queued callbacks `dt` ms after the last frame. */
let queue: FrameRequestCallback[] = [];
let now = 0;
const frame = (dt = 16) => {
  now += dt;
  const run = queue;
  queue = [];
  for (const cb of run) cb(now);
};

const scroller = () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  let top = 0;
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (v: number) => {
      top = v;
    },
    configurable: true,
  });
  return el;
};

beforeEach(() => {
  queue = [];
  now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.push(cb);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('glideScroll', () => {
  it('moves from rest to rest in one direction on the role’s length, and lands exactly', () => {
    const el = scroller();
    const ends: boolean[] = [];
    glideScroll(el, { to: 263, onEnd: (done) => ends.push(done) });
    const tops: number[] = [];
    for (let i = 0; i < 40 && ends.length === 0; i++) {
      frame(16);
      tops.push(el.scrollTop);
    }
    expect(ends).toEqual([true]);
    expect(el.scrollTop).toBe(263);
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThanOrEqual(tops[i - 1]);
    // About `pageGlideMs(263)` at 16ms a frame, and no frame covers much of the way.
    expect(tops.length * 16).toBeGreaterThanOrEqual(pageGlideMs(263) - 16);
    const steps = tops.map((t, i) => t - (tops[i - 1] ?? 0));
    expect(Math.max(...steps)).toBeLessThan(0.45 * 263);
  });

  it('a busy frame slows the glide instead of cutting it short: its clock steps at most maxStepMs', () => {
    const el = scroller();
    glideScroll(el, { to: 300 });
    frame(16);
    const before = el.scrollTop;
    // The main thread was busy for 400ms: the glide takes one short step, not a jump to near its end.
    frame(400);
    expect(el.scrollTop - before).toBeLessThan(0.45 * 300);
    expect(el.scrollTop).toBeLessThan(300);
    expect(ACC_PAGE_GLIDE.maxStepMs).toBeLessThanOrEqual(50);
  });

  it('follows the stack’s room movement on its clock while it runs', () => {
    const el = scroller();
    const room = {
      playState: 'running',
      effect: { getComputedTiming: () => ({ duration: 400, localTime: 200 }) },
    } as unknown as Animation;
    glideScroll(el, { to: 100, follow: room });
    frame(16);
    // Halfway through the room's clock, on the symmetric curve: halfway.
    expect(el.scrollTop).toBeCloseTo(50, 0);
    (room as { playState: string }).playState = 'finished';
    frame(16);
    expect(el.scrollTop).toBe(100);
  });

  it('stops where it is on a wheel or a press, and says it did not finish', () => {
    const el = scroller();
    const ends: boolean[] = [];
    glideScroll(el, { to: 300, onEnd: (done) => ends.push(done) });
    frame(16);
    frame(16);
    frame(16);
    const shown = el.scrollTop;
    el.dispatchEvent(new Event('wheel'));
    frame(16);
    expect(ends).toEqual([false]);
    expect(el.scrollTop).toBe(shown);
  });

  it('holds what moves with it in the same frame, and ends at once with nothing to move', () => {
    const el = scroller();
    const seen: Array<[number, number]> = [];
    glideScroll(el, { to: 88, onFrame: (p) => seen.push([p, el.scrollTop]) });
    frame(16);
    frame(16);
    for (const [p, top] of seen) expect(top).toBeCloseTo(88 * p, 5);
    const ends: boolean[] = [];
    glideScroll(scroller(), { to: 0, ms: 0, onEnd: (done) => ends.push(done) });
    expect(ends).toEqual([true]);
  });
});
