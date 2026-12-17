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

// animateIn and animateOut: the starting and ending styles, the wait for finite animations only, the computed
// fallback, an owner's inert, reduced motion, a reopen that cancels an exit, and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animateIn, animateOut, finiteAnimations, longestTransitionMs } from '../animate.ts';

type FakeAnimation = Animation & { resolve(): void };

/** A stand-in for a running Web Animation (jsdom has none). */
function fakeAnimation(init: { endTime?: number; localTime?: number; scroll?: boolean; target?: Element; transition?: string } = {}): FakeAnimation {
  let resolve = () => {};
  const finished = new Promise<Animation>((done) => {
    resolve = () => done(animation);
  });
  const animation = {
    finished,
    timeline: init.scroll ? { source: document.body } : null,
    effect: { target: init.target ?? null, getComputedTiming: () => ({ endTime: init.endTime ?? 200, localTime: init.localTime ?? 0 }) },
    finish: vi.fn(),
    resolve: () => resolve(),
    ...(init.transition ? { transitionProperty: init.transition } : {}),
  } as unknown as FakeAnimation;
  return animation;
}

function withAnimations(el: HTMLElement, list: () => Animation[]) {
  (el as HTMLElement & { getAnimations: () => Animation[] }).getAnimations = list;
}

let el: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  el = document.createElement('div');
  document.body.append(el);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const frame = () => vi.advanceTimersByTimeAsync(16);

describe('animateOut', () => {
  it('the ending style is present for at least one frame on every close path, even with nothing to animate', async () => {
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    expect(el.hasAttribute('data-ending-style')).toBe(true);
    expect(el.hasAttribute('inert')).toBe(true);
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(done).not.toHaveBeenCalled();
    await frame();
    expect(done).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    expect(el.hasAttribute('inert')).toBe(false);
    expect(el.hasAttribute('aria-hidden')).toBe(false);
  });

  it('waits for running animations, then keeps the ending style two frames after done so the owner unmounts first', async () => {
    const animation = fakeAnimation();
    withAnimations(el, () => [animation]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    expect(done).not.toHaveBeenCalled();
    animation.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('data-ending-style')).toBe(true);
    await frame();
    await frame();
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    expect(el.hasAttribute('inert')).toBe(false);
  });

  it("keeps an owner's inert written during the exit", async () => {
    const done = vi.fn(() => el.setAttribute('inert', ''));
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    expect(done).toHaveBeenCalled();
    expect(el.hasAttribute('inert')).toBe(true);
  });

  it('restores the inert and aria-hidden the element had before the exit', async () => {
    el.setAttribute('aria-hidden', 'false');
    animateOut(el, () => {}, { feedback: { reducedMotion: () => false } });
    await frame();
    expect(el.getAttribute('aria-hidden')).toBe('false');
  });

  it('a popup with an infinite or scroll-driven animation inside unmounts without waiting for them', async () => {
    withAnimations(el, () => [fakeAnimation({ endTime: Infinity }), fakeAnimation({ scroll: true })]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('a stuck animation is bounded by the computed fallback: longest transition plus 50ms', async () => {
    el.style.transitionDuration = '0.2s, 80ms';
    el.style.transitionDelay = '';
    withAnimations(el, () => [fakeAnimation({ endTime: 120 })]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    await vi.advanceTimersByTimeAsync(249);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('an empty duration reads as none, never NaN: a stuck script animation waits its own remaining time plus 50ms', async () => {
    withAnimations(el, () => [fakeAnimation({ endTime: 300, localTime: 100 })]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    await vi.advanceTimersByTimeAsync(249);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('reduced motion closes at once: done before animateOut returns, attributes reset', () => {
    const animation = fakeAnimation();
    withAnimations(el, () => [animation]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => true } });
    expect(done).toHaveBeenCalledTimes(1);
    expect(animation.finish).toHaveBeenCalled();
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    expect(el.hasAttribute('inert')).toBe(false);
  });

  it('an exit animation that is canceled mid-way (element re-opened) never unmounts', async () => {
    const animation = fakeAnimation();
    withAnimations(el, () => [animation]);
    const done = vi.fn();
    animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    animateIn(el, undefined, { feedback: { reducedMotion: () => false } });
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    expect(el.hasAttribute('inert')).toBe(false);
    animation.resolve();
    await vi.advanceTimersByTimeAsync(2000);
    expect(done).not.toHaveBeenCalled();
  });

  it('its stop cancels the exit and leaves no timer or frame behind', async () => {
    withAnimations(el, () => [fakeAnimation()]);
    const done = vi.fn();
    const stop = animateOut(el, done, { feedback: { reducedMotion: () => false } });
    await frame();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('animateIn', () => {
  it('writes data-starting-style for the first frame, then waits for the entrance before done', async () => {
    const animation = fakeAnimation();
    withAnimations(el, () => [animation]);
    const done = vi.fn();
    animateIn(el, done, { feedback: { reducedMotion: () => false } });
    expect(el.hasAttribute('data-starting-style')).toBe(true);
    await frame();
    await frame();
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    await frame();
    expect(done).not.toHaveBeenCalled();
    animation.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('an element at rest jumps what moves inside it to the starting style, instead of animating there and back', () => {
    const child = document.createElement('span');
    el.append(child);
    const fresh = fakeAnimation({ target: child, transition: 'opacity' });
    let calls = 0;
    withAnimations(el, () => (calls++ === 0 ? [] : [fresh]));
    animateIn(el, undefined, { feedback: { reducedMotion: () => false } });
    expect(fresh.finish).toHaveBeenCalled();
  });

  it('an exit turned around eases back: transitions already moving on the element are left running', () => {
    const moving = fakeAnimation({ target: el, transition: 'opacity' });
    withAnimations(el, () => [moving]);
    animateIn(el, undefined, { feedback: { reducedMotion: () => false } });
    expect(moving.finish).not.toHaveBeenCalled();
  });

  it('reduced motion: no starting style, running animations finish, done on the next microtask', async () => {
    const animation = fakeAnimation();
    withAnimations(el, () => [animation]);
    const done = vi.fn();
    animateIn(el, done, { feedback: { reducedMotion: () => true } });
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    expect(animation.finish).toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('its stop removes the starting style, skips done and leaves no timer or frame behind', async () => {
    const done = vi.fn();
    const stop = animateIn(el, done, { feedback: { reducedMotion: () => false } });
    stop();
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).not.toHaveBeenCalled();
  });
});

describe('animation reading', () => {
  it('finiteAnimations leaves out infinite and scroll-driven animations', () => {
    const finite = fakeAnimation();
    withAnimations(el, () => [finite, fakeAnimation({ endTime: Infinity }), fakeAnimation({ scroll: true })]);
    expect(finiteAnimations(el)).toEqual([finite]);
    expect(finiteAnimations(document.createElement('div'))).toEqual([]);
  });

  it('longestTransitionMs counts delays, iterations (one pass of an infinite one) and reads empty values as 0', () => {
    el.style.transitionDuration = '150ms, 0.1s';
    el.style.transitionDelay = '50ms, 0s';
    expect(longestTransitionMs(el)).toBe(200);
    el.style.transitionDuration = '';
    el.style.transitionDelay = '';
    el.style.animationDuration = '100ms';
    el.style.animationIterationCount = '3';
    expect(longestTransitionMs(el)).toBe(300);
    el.style.animationDuration = '400ms';
    el.style.animationIterationCount = 'infinite';
    expect(longestTransitionMs(el)).toBe(400);
    el.style.animationDuration = '';
    el.style.animationIterationCount = '';
    expect(longestTransitionMs(el)).toBe(0);
  });
});
