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

// Home remembers its scroll position while the person is away: saved on unmount with the
// Home's pathname, restored once on the same Home's next mount when content height is tall enough, then cleared;
// `?focus=` wins and another Home starts at the top.
import React, { StrictMode, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { HOME_SCROLL_RESTORE_MS, homeScrollSlot, setHomeScrollSlot, useHomeScrollMemory } from '../../../platform/fleet/homeScrollMemory.ts';

const Probe: React.FC<{ path: string; entryKey?: string; ready?: boolean; focus?: boolean }> = ({
  path,
  entryKey,
  ready = true,
  focus = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useHomeScrollMemory(ref, { path, key: entryKey, ready, focus });
  return <div ref={ref} />;
};

function scrollerOf(container: HTMLElement, { height = 3000, client = 800 } = {}) {
  const s = container.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
  let top = 0;
  let tall = height;
  Object.defineProperty(s, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (v: number) => {
      top = Math.max(0, Math.min(v, tall - client));
    },
  });
  Object.defineProperty(s, 'scrollHeight', { configurable: true, get: () => tall });
  Object.defineProperty(s, 'clientHeight', { configurable: true, get: () => client });
  return {
    el: s,
    scrollTo(v: number) {
      s.scrollTop = v;
      s.dispatchEvent(new Event('scroll'));
    },
    grow(h: number) {
      tall = h;
    },
  };
}

const mount = (path: string, opts: { entryKey?: string; ready?: boolean; focus?: boolean; height?: number } = {}) => {
  const view = render(<div data-acc-zoom-scroller="" />);
  const scroller = scrollerOf(view.container, { height: opts.height });
  view.rerender(
    <div data-acc-zoom-scroller="">
      <Probe path={path} entryKey={opts.entryKey} ready={opts.ready} focus={opts.focus} />
    </div>,
  );
  return { view, scroller };
};

let frames: FrameRequestCallback[] = [];
const runFrames = (n = 1) => {
  for (let i = 0; i < n; i++) {
    const now = frames;
    frames = [];
    act(() => now.forEach((f) => f(performance.now())));
  }
};

beforeEach(() => {
  setHomeScrollSlot(null);
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => {
    frames.push(f);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Home scroll memory', () => {
  it('saves the last scroll position with the pathname when the Home unmounts', () => {
    const { view, scroller } = mount('/fleet');
    scroller.scrollTo(1234);
    expect(homeScrollSlot()).toBeNull();
    view.unmount();
    expect(homeScrollSlot()).toEqual({ path: '/fleet', top: 1234 });
  });

  it('restores it once on the same Home when content is tall enough, then clears the slot', () => {
    setHomeScrollSlot({ path: '/fleet', top: 2500 });
    const { scroller } = mount('/fleet', { height: 1000 });
    expect(scroller.el.scrollTop).toBe(0);
    runFrames(3);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toEqual({ path: '/fleet', top: 2500 });
    scroller.grow(4000);
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(2500);
    expect(homeScrollSlot()).toBeNull();
    scroller.scrollTo(100);
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(100);
  });

  it('gives up a second after ready, landing as near as content height allows', () => {
    setHomeScrollSlot({ path: '/', top: 5000 });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { scroller } = mount('/', { height: 1500 });
    runFrames(1);
    expect(homeScrollSlot()).not.toBeNull();
    now = HOME_SCROLL_RESTORE_MS + 1;
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(700);
    expect(homeScrollSlot()).toBeNull();
  });

  it('waits for ready before the restore timeout starts counting', () => {
    setHomeScrollSlot({ path: '/fleet', top: 2500 });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { scroller } = mount('/fleet', { height: 1000, ready: false });
    now = 5000;
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toEqual({ path: '/fleet', top: 2500 });
  });

  it('lets ?focus= win and clears the pending slot', () => {
    setHomeScrollSlot({ path: '/fleet', top: 2500 });
    const { scroller } = mount('/fleet', { focus: true });
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();
  });

  it('starts another Home at the top and drops the previous slot', () => {
    setHomeScrollSlot({ path: '/fleet', top: 2500 });
    const { view, scroller } = mount('/');
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();
    view.unmount();
    expect(homeScrollSlot()).toEqual({ path: '/', top: 0 });
  });

  it('starts at the top and clears the saved slot when navigating to a new Home history entry key', () => {
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 1200 });
    const { scroller } = mount('/', { entryKey: 'entry-2' });
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();
  });

  it('restores the saved slot only when returning to the matching history entry key', () => {
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 1200 });
    const { scroller } = mount('/', { entryKey: 'entry-1' });
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(1200);
    expect(homeScrollSlot()).toBeNull();
  });

  it('does not re-snap scrollTop or write a slot on in-place tab switches, key updates, or focus after restore', () => {
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 1200 });
    const { view, scroller } = mount('/', { entryKey: 'entry-1', ready: false });
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(1200);
    expect(homeScrollSlot()).toBeNull();

    scroller.scrollTo(0);
    view.rerender(
      <div data-acc-zoom-scroller="">
        <Probe path="/?view=fleet" entryKey="entry-2" ready focus={false} />
      </div>,
    );
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();

    view.rerender(
      <div data-acc-zoom-scroller="">
        <Probe path="/?view=fleet" entryKey="entry-3" ready focus />
      </div>,
    );
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();

    scroller.scrollTo(420);
    view.unmount();
    expect(homeScrollSlot()).toEqual({ path: '/?view=fleet', key: 'entry-3', top: 420 });
  });

  it('cancels an in-flight restore and clears the slot if the tab or focus changes before height grows', () => {
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 2500 });
    const { view, scroller } = mount('/', { entryKey: 'entry-1', height: 1000, ready: false });
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(0);

    view.rerender(
      <div data-acc-zoom-scroller="">
        <Probe path="/?view=fleet" entryKey="entry-2" ready />
      </div>,
    );
    scroller.grow(4000);
    runFrames(2);
    expect(scroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();

    view.unmount();
    expect(homeScrollSlot()).toEqual({ path: '/?view=fleet', key: 'entry-2', top: 0 });
  });

  it('preserves restored scrollTop on immediate unmount without an intervening scroll event (Back-Forward-Back)', () => {
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 1200 });
    const { view, scroller } = mount('/', { entryKey: 'entry-1' });
    runFrames(1);
    expect(scroller.el.scrollTop).toBe(1200);
    expect(homeScrollSlot()).toBeNull();

    view.unmount();
    expect(homeScrollSlot()).toEqual({ path: '/', key: 'entry-1', top: 1200 });
  });

  it('handles React StrictMode double-mount for immediate restore, deferred restore, and new-key reset', () => {
    // Immediate restore in StrictMode
    setHomeScrollSlot({ path: '/', key: 'entry-1', top: 1200 });
    const immediate = render(
      <StrictMode>
        <div data-acc-zoom-scroller="" />
      </StrictMode>,
    );
    const immediateScroller = scrollerOf(immediate.container, { height: 3000 });
    immediate.rerender(
      <StrictMode>
        <div data-acc-zoom-scroller="">
          <Probe path="/" entryKey="entry-1" />
        </div>
      </StrictMode>,
    );
    runFrames(1);
    expect(immediateScroller.el.scrollTop).toBe(1200);
    expect(homeScrollSlot()).toBeNull();
    immediate.unmount();

    // Deferred restore in StrictMode (height grows after mount)
    setHomeScrollSlot({ path: '/', key: 'entry-2', top: 2000 });
    const deferred = render(
      <StrictMode>
        <div data-acc-zoom-scroller="" />
      </StrictMode>,
    );
    const deferredScroller = scrollerOf(deferred.container, { height: 1000 });
    deferred.rerender(
      <StrictMode>
        <div data-acc-zoom-scroller="">
          <Probe path="/" entryKey="entry-2" />
        </div>
      </StrictMode>,
    );
    runFrames(1);
    expect(deferredScroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toEqual({ path: '/', key: 'entry-2', top: 2000 });
    deferredScroller.grow(3500);
    runFrames(1);
    expect(deferredScroller.el.scrollTop).toBe(2000);
    expect(homeScrollSlot()).toBeNull();
    deferred.unmount();

    // New history key in StrictMode starts at top and clears slot
    setHomeScrollSlot({ path: '/', key: 'entry-2', top: 2000 });
    const fresh = render(
      <StrictMode>
        <div data-acc-zoom-scroller="" />
      </StrictMode>,
    );
    const freshScroller = scrollerOf(fresh.container, { height: 3000 });
    fresh.rerender(
      <StrictMode>
        <div data-acc-zoom-scroller="">
          <Probe path="/" entryKey="entry-3" />
        </div>
      </StrictMode>,
    );
    runFrames(2);
    expect(freshScroller.el.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();
    fresh.unmount();
  });
});
