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

// createAutoScroll against plain DOM (dom project): time-based speed, the window on both axes, shadow roots, the
// ignored ghost, a fixed scroller, and stopping.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoScroll } from '../autoScroll.ts';
import { boxOf, installFrames } from './dragHarness.ts';

let frames: ReturnType<typeof installFrames>;
const originalElementsFromPoint = document.elementsFromPoint;

beforeEach(() => {
  frames = installFrames();
});

afterEach(() => {
  frames.restore();
  document.elementsFromPoint = originalElementsFromPoint;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** A 200px tall scroller with 5000px of content and a real scrollTop. */
function scroller(el: HTMLElement = document.createElement('div')) {
  el.style.overflowY = 'auto';
  let top = 0;
  Object.defineProperty(el, 'scrollHeight', { value: 5000, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 200, configurable: true });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (next: number) => {
      top = Math.max(0, Math.min(4800, next));
    },
  });
  boxOf(el, () => ({ left: 0, top: 0, width: 300, height: 200 }));
  return el;
}

describe('createAutoScroll', () => {
  it('auto scroll speed is the same at 60 Hz and 144 Hz (time-based)', () => {
    const travelled = (hz: number) => {
      const el = scroller();
      document.body.append(el);
      document.elementsFromPoint = () => [el];
      const scroll = createAutoScroll({ edge: 48, speed: 18, window: false });
      scroll.update(100, 199);
      const step = 1000 / hz;
      for (let t = 0; t < 1000; t += step) frames.frame(step);
      scroll.stop();
      el.remove();
      return el.scrollTop;
    };
    const at60 = travelled(60);
    const at144 = travelled(144);
    expect(at60).toBeGreaterThan(900);
    expect(Math.abs(at60 - at144)).toBeLessThanOrEqual(at60 * 0.03);
  });

  it('auto scrolls the window horizontally and scrollers inside open shadow roots', () => {
    // The window, sideways: nothing under the pointer scrolls, the page is wider than the view.
    document.elementsFromPoint = () => [document.body];
    Object.defineProperty(document.documentElement, 'scrollWidth', { value: 4000, configurable: true });
    let scrollX = 0;
    vi.spyOn(window, 'scrollX', 'get').mockImplementation(() => scrollX);
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(((x: number) => {
      scrollX += x;
    }) as typeof window.scrollBy);
    const sideways = createAutoScroll({ edge: 48, speed: 18 });
    sideways.update(window.innerWidth - 1, 300);
    frames.frame(16);
    frames.frame(16);
    sideways.stop();
    expect(scrollBy).toHaveBeenCalled();
    expect(scrollX).toBeGreaterThan(0);

    // A scroller inside an open shadow root: the walk enters the root, then climbs back out through its host.
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const inner = scroller();
    const row = document.createElement('p');
    inner.append(row);
    root.append(inner);
    document.elementsFromPoint = () => [host];
    (root as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }).elementsFromPoint = () => [row];
    const deep = createAutoScroll({ edge: 48, speed: 18, window: false });
    deep.update(100, 5);
    frames.frame(16);
    deep.stop();
    expect(inner.scrollTop).toBe(0);
    deep.update(100, 195);
    frames.frame(16);
    frames.frame(16);
    deep.stop();
    expect(inner.scrollTop).toBeGreaterThan(0);
  });

  it('looks past the dragged element, and calls onScroll after each frame that scrolled', () => {
    const el = scroller();
    const ghost = document.createElement('div');
    document.body.append(el, ghost);
    document.elementsFromPoint = () => [ghost, el];
    const onScroll = vi.fn();
    const scroll = createAutoScroll({ ignore: () => ghost, onScroll, window: false });
    scroll.update(100, 199);
    frames.frame(16);
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(onScroll).toHaveBeenCalledTimes(1);
    scroll.stop();
    expect(scroll.running()).toBe(false);
    expect(frames.pending()).toBe(0);
  });

  it('scrolls only the given scroller (ACC Home zoom scroller), and rests once the pointer leaves the band', () => {
    const el = scroller();
    document.body.append(el);
    document.elementsFromPoint = () => [document.body];
    const scroll = createAutoScroll({ edge: 48, speed: 16, scroller: () => el });
    scroll.update(100, 199);
    frames.frame(16);
    // 47px into the 48px band: 16 x 47/48 = 15.7px this frame; the fraction carries to the next.
    expect(el.scrollTop).toBe(15);
    scroll.update(100, 100);
    frames.frame(16);
    expect(scroll.running()).toBe(false);
  });
});
