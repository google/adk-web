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

// position() against jsdom: what it writes, what wakes it, what it costs while idle, and what it leaves after stop.
// Layout is stubbed per element; frames run by hand so counts are exact.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hoverCardPlacement,
  menuPlacement,
  position,
  positionListenerCount,
  submenuAnchor,
  submenuPlacement,
  tooltipPlacement,
  type Box,
  type Positioner,
} from '../position.ts';
import { isInTopLayer, supportsTopLayer } from '../topLayer.ts';

type Layout = { x: number; y: number; width: number; height: number };

// Gives an element a box: getBoundingClientRect, getClientRects and the offset sizes read from one mutable object.
function lay(el: Element, box: Layout): Layout {
  const rectOf = () => ({ ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => box });
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, writable: true, value: rectOf });
  Object.defineProperty(el, 'getClientRects', { configurable: true, writable: true, value: () => [rectOf()] });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => box.height });
  return box;
}

let queue = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
const flush = () => {
  const due = [...queue.values()];
  queue = new Map();
  due.forEach((callback) => callback(0));
};

const stops: Positioner[] = [];
const track = (positioner: Positioner) => {
  stops.push(positioner);
  return positioner;
};

function setWindow(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

function scene(anchorBox: Layout = { x: 100, y: 100, width: 80, height: 32 }, popupBox: Layout = { x: 0, y: 0, width: 200, height: 100 }) {
  const anchor = document.createElement('button');
  const popup = document.createElement('div');
  document.body.append(anchor, popup);
  return { anchor, popup, anchorBox: lay(anchor, anchorBox), popupBox: lay(popup, popupBox) };
}

beforeEach(() => {
  setWindow(1000, 800);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    nextFrame += 1;
    queue.set(nextFrame, callback);
    return nextFrame;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    queue.delete(id);
  });
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  queue.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
});

describe('position: writing', () => {
  it('writes fixed left and top, data-side, data-align and the --sdk variables', () => {
    const { anchor, popup } = scene();
    track(position(anchor, popup));
    expect(popup.style.position).toBe('fixed');
    expect([popup.style.left, popup.style.top]).toEqual(['100px', '136px']);
    expect(popup.getAttribute('data-side')).toBe('bottom');
    expect(popup.getAttribute('data-align')).toBe('start');
    expect(popup.style.getPropertyValue('--sdk-available-height')).toBe(`${800 - 8 - 136}px`);
    expect(popup.style.getPropertyValue('--sdk-anchor-width')).toBe('80px');
    expect(popup.style.getPropertyValue('--sdk-transform-origin')).toBe('0px 0px');
  });

  it('write: false only reports through onPlace', () => {
    const { anchor, popup } = scene();
    const onPlace = vi.fn();
    track(position(anchor, popup, { write: false, onPlace }));
    expect(popup.style.left).toBe('');
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ x: 100, y: 136, side: 'bottom' }));
  });

  it('rounds to device pixels by default, whole pixels for the hover card, not at all for the kit Menu and tooltip', () => {
    const { anchor, popup } = scene({ x: 100.3, y: 100.4, width: 80, height: 32 });
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
    const stop = position(anchor, popup);
    expect(popup.style.left).toBe('100.5px');
    stop();
    const hover = position(anchor, popup, hoverCardPlacement());
    expect(popup.style.left).toBe('100px');
    hover();
    track(position(anchor, popup, tooltipPlacement({ align: 'start' })));
    expect(popup.style.left).toBe('100.3px');
  });

  it('the first placement never animates; later moves keep the transition; reduced motion lands every move still', () => {
    const { anchor, popup, anchorBox } = scene();
    popup.style.transition = 'left 150ms';
    const seen: string[] = [];
    const style = popup.style;
    const descriptor = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'left');
    Object.defineProperty(style, 'left', {
      configurable: true,
      get: () => descriptor?.get?.call(style),
      set: (value: string) => {
        seen.push(style.transition);
        descriptor?.set?.call(style, value);
      },
    });
    const stop = position(anchor, popup);
    anchorBox.x = 140;
    stop.update();
    expect(seen).toEqual(['none', 'left 150ms']);
    expect(popup.style.transition).toBe('left 150ms');
    stop();
    seen.length = 0;
    track(position(anchor, popup, { feedback: { reducedMotion: () => true } }));
    anchorBox.x = 180;
    stops[stops.length - 1].update();
    expect(seen).toEqual(['none', 'none']);
  });

  it('hideUntilPlaced keeps it hidden until it has a place', () => {
    const { anchor, popup } = scene();
    let target: Element | null = null;
    track(position(() => target, popup, { hideUntilPlaced: true }));
    expect(popup.style.visibility).toBe('hidden');
    target = anchor;
    stops[0].update();
    expect(popup.style.visibility).toBe('');
  });

  it('places an arrow along the edge facing the anchor', () => {
    const { anchor, popup } = scene({ x: 400, y: 100, width: 100, height: 32 });
    const arrow = document.createElement('span');
    popup.append(arrow);
    lay(arrow, { x: 0, y: 0, width: 12, height: 6 });
    track(position(anchor, popup, { align: 'center', arrow: () => arrow }));
    expect(arrow.style.position).toBe('absolute');
    expect(arrow.style.left).toBe('94px');
    expect(arrow.getAttribute('data-side')).toBe('bottom');
  });

  it('reads the anchor and the options again on every check', () => {
    const { anchor, popup } = scene();
    const other = document.createElement('button');
    document.body.append(other);
    lay(other, { x: 500, y: 300, width: 40, height: 20 });
    let current: Element = anchor;
    let side: 'bottom' | 'top' = 'bottom';
    const stop = track(position(() => current, popup, () => ({ side })));
    current = other;
    side = 'top';
    stop.update();
    expect([popup.style.left, popup.style.top, popup.getAttribute('data-side')]).toEqual(['500px', '196px', 'top']);
  });

  it('places against a point and a virtual rectangle', () => {
    const popup = document.createElement('div');
    document.body.append(popup);
    lay(popup, { x: 0, y: 0, width: 100, height: 50 });
    const stop = position({ x: 300, y: 200 }, popup, tooltipPlacement({ cursor: true }));
    expect([popup.style.left, popup.style.top]).toEqual(['250px', '138px']);
    stop();
    track(position({ getBoundingClientRect: () => ({ x: 10, y: 20, width: 30, height: 40 }) }, popup, { sideOffset: 0 }));
    expect([popup.style.left, popup.style.top]).toEqual(['10px', '60px']);
  });
});

describe('position: the count gate (no work while idle, one frame per move)', () => {
  it('does no work while the page is idle', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    const { anchor, popup } = scene();
    const getRect = vi.spyOn(anchor, 'getBoundingClientRect');
    const stop = track(position(anchor, popup));
    flush(); // the second pass the kit Menu also runs
    const reads = getRect.mock.calls.length;
    expect(stop.placements).toBe(1);
    vi.advanceTimersByTime(10_000);
    flush();
    expect(queue.size).toBe(0);
    expect(getRect.mock.calls.length).toBe(reads);
    expect(stop.placements).toBe(1);
  });

  it('coalesces three scrolls in one frame into one placement', () => {
    const { anchor, popup, anchorBox } = scene();
    const stop = track(position(anchor, popup));
    flush();
    anchorBox.y = 90;
    window.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scroll'));
    document.body.dispatchEvent(new Event('scroll'));
    expect(queue.size).toBe(1);
    flush();
    expect(stop.placements).toBe(2);
    expect(popup.style.top).toBe('126px');
    expect(queue.size).toBe(0);
  });

  it('a scroll inside the popup never wakes it', () => {
    const { anchor, popup } = scene();
    const inner = document.createElement('div');
    popup.append(inner);
    track(position(anchor, popup));
    flush();
    inner.dispatchEvent(new Event('scroll'));
    expect(queue.size).toBe(0);
  });

  it('follows a window resize (the kit Menu never did)', () => {
    const { anchor, popup } = scene({ x: 900, y: 100, width: 80, height: 32 });
    track(position(anchor, popup, menuPlacement()));
    flush();
    expect(popup.style.left).toBe(`${1000 - 200 - 8}px`);
    setWindow(800, 800);
    window.dispatchEvent(new Event('resize'));
    flush();
    expect(popup.style.left).toBe(`${800 - 200 - 8}px`);
  });

  it('follows every frame while an animation runs outside it, and stops when it ends', () => {
    const { anchor, popup, anchorBox } = scene();
    const sidebar = document.createElement('aside');
    document.body.append(sidebar);
    const stop = track(position(anchor, popup));
    flush();
    sidebar.dispatchEvent(new Event('transitionstart', { bubbles: true }));
    for (let step = 1; step <= 3; step += 1) {
      anchorBox.x = 100 + step * 10;
      flush();
    }
    expect(popup.style.left).toBe('130px');
    expect(stop.placements).toBe(4);
    sidebar.dispatchEvent(new Event('transitionend', { bubbles: true }));
    flush();
    expect(queue.size).toBe(0);
  });

  it('finds an anchor moved by layout with an IntersectionObserver fitted to it, with no polling', () => {
    const observers: { margin: string; threshold: number; fire(ratio: number): void; disconnected: boolean }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        record: (typeof observers)[number];
        constructor(callback: IntersectionObserverCallback, init: IntersectionObserverInit) {
          const self = this as unknown as IntersectionObserver;
          this.record = {
            margin: String(init.rootMargin),
            threshold: Number(init.threshold),
            disconnected: false,
            fire: (ratio: number) => callback([{ intersectionRatio: ratio } as IntersectionObserverEntry], self),
          };
          observers.push(this.record);
        }
        observe() {}
        disconnect() {
          this.record.disconnected = true;
        }
      },
    );
    const interval = vi.spyOn(window, 'setInterval');
    const { anchor, popup, anchorBox } = scene({ x: 100, y: 100, width: 80, height: 32 });
    const stop = track(position(anchor, popup));
    expect(interval).not.toHaveBeenCalled();
    const first = observers[0];
    expect(first.margin).toBe(`-100px -${1000 - 180}px -${800 - 132}px -100px`);
    first.fire(1); // the report every observer makes at start
    expect(queue.size).toBe(1);
    flush();
    anchorBox.y = 140;
    first.fire(0.6);
    flush();
    expect(stop.placements).toBe(2);
    expect(popup.style.top).toBe('176px');
    expect(first.disconnected).toBe(true);
    expect(observers[observers.length - 1].margin).toBe(`-140px -${1000 - 180}px -${800 - 172}px -100px`);
  });

  it('falls back to a 500ms poll where IntersectionObserver is missing', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.stubGlobal('IntersectionObserver', undefined);
    const { anchor, popup, anchorBox } = scene();
    track(position(anchor, popup));
    flush();
    anchorBox.x = 300;
    vi.advanceTimersByTime(499);
    expect(popup.style.left).toBe('100px');
    vi.advanceTimersByTime(1);
    expect(popup.style.left).toBe('300px');
  });

  it('wakes on a ResizeObserver report for the popup or the anchor', () => {
    const observed: Element[] = [];
    let report: () => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const { anchor, popup, popupBox } = scene({ x: 100, y: 700, width: 80, height: 32 });
    track(position(anchor, popup));
    flush();
    expect(observed).toEqual([popup, anchor]);
    popupBox.height = 40;
    report();
    flush();
    expect(popup.getAttribute('data-side')).toBe('bottom');
    popupBox.height = 300;
    report();
    flush();
    expect(popup.getAttribute('data-side')).toBe('top');
  });
});

describe('position: anchors that move away', () => {
  it('an anchor that left the page keeps the popup where it was, and says so', () => {
    const { anchor, popup } = scene();
    const onAnchorHidden = vi.fn();
    const stop = track(position(anchor, popup, { onAnchorHidden }));
    anchor.remove();
    stop.update();
    expect([popup.style.left, popup.style.top]).toEqual(['100px', '136px']);
    expect(onAnchorHidden).toHaveBeenLastCalledWith(true, 'detached');
    expect(popup.getAttribute('data-anchor-hidden')).toBe('detached');
  });

  it('closes on scroll: reports an anchor clipped away by its scroller, then back in sight (UI SDK #949)', () => {
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    document.body.append(scroller);
    const anchor = document.createElement('button');
    scroller.append(anchor);
    const popup = document.createElement('div');
    document.body.append(popup);
    lay(scroller, { x: 0, y: 0, width: 400, height: 300 });
    const anchorBox = lay(anchor, { x: 20, y: 100, width: 80, height: 32 });
    lay(popup, { x: 0, y: 0, width: 100, height: 50 });
    const onAnchorHidden = vi.fn();
    track(position(anchor, popup, { onAnchorHidden }));
    expect(onAnchorHidden).not.toHaveBeenCalled();
    anchorBox.y = -60;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
    expect(onAnchorHidden).toHaveBeenLastCalledWith(true, 'clipped');
    expect(popup.getAttribute('data-anchor-hidden')).toBe('clipped');
    anchorBox.y = 40;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
    expect(onAnchorHidden).toHaveBeenLastCalledWith(false, null);
    expect(popup.hasAttribute('data-anchor-hidden')).toBe(false);
  });

  it('a display: contents anchor places from the box around its content', () => {
    const anchor = document.createElement('span');
    anchor.style.display = 'contents';
    const popup = document.createElement('div');
    document.body.append(anchor, popup);
    lay(popup, { x: 0, y: 0, width: 100, height: 50 });
    Object.defineProperty(anchor, 'getClientRects', { configurable: true, value: () => [] });
    const range = { selectNodeContents: vi.fn(), getClientRects: () => [{}], getBoundingClientRect: () => ({ x: 300, y: 40, width: 60, height: 20 }) };
    vi.spyOn(document, 'createRange').mockReturnValue(range as unknown as Range);
    track(position(anchor, popup, { sideOffset: 0 }));
    expect(range.selectNodeContents).toHaveBeenCalledWith(anchor);
    expect([popup.style.left, popup.style.top]).toEqual(['300px', '60px']);
  });

  it('places inside a collision boundary element (UI SDK #1082)', () => {
    const { anchor, popup } = scene({ x: 100, y: 200, width: 80, height: 32 }, { x: 0, y: 0, width: 100, height: 120 });
    const panel = document.createElement('section');
    document.body.append(panel);
    lay(panel, { x: 0, y: 0, width: 600, height: 300 });
    track(position(anchor, popup, { boundary: panel }));
    expect(popup.getAttribute('data-side')).toBe('top');
  });

  it('uses the visual viewport by default, so an on-screen keyboard flips it above', () => {
    const viewport = Object.assign(new EventTarget(), { offsetLeft: 0, offsetTop: 0, width: 1000, height: 800 });
    vi.stubGlobal('visualViewport', viewport);
    const { anchor, popup } = scene({ x: 100, y: 300, width: 80, height: 32 }, { x: 0, y: 0, width: 100, height: 120 });
    track(position(anchor, popup));
    expect(popup.getAttribute('data-side')).toBe('bottom');
    viewport.height = 400;
    viewport.dispatchEvent(new Event('resize'));
    flush();
    expect(popup.getAttribute('data-side')).toBe('top');
  });

  it('places against an anchor inside an iframe, in the popup document (UI SDK leaves this out)', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    lay(frame, { x: 200, y: 50, width: 500, height: 400 });
    const inner = frame.contentDocument as Document;
    const anchor = inner.createElement('button');
    inner.body.append(anchor);
    lay(anchor, { x: 10, y: 20, width: 80, height: 32 });
    const popup = document.createElement('div');
    document.body.append(popup);
    lay(popup, { x: 0, y: 0, width: 100, height: 50 });
    track(position(anchor, popup, { sideOffset: 0 }));
    expect([popup.style.left, popup.style.top]).toEqual(['210px', '102px']);
  });

  it('places from a transformed containing block, but not from the top layer', () => {
    const { anchor, popup } = scene();
    const stage = document.createElement('div');
    document.body.append(stage);
    lay(stage, { x: 40, y: 30, width: 600, height: 600 });
    Object.defineProperty(popup, 'offsetParent', { configurable: true, get: () => stage });
    const stop = position(anchor, popup);
    expect([popup.style.left, popup.style.top]).toEqual(['60px', '106px']);
    stop();
    vi.spyOn(popup, 'matches').mockImplementation((selector: string) => selector === ':popover-open');
    track(position(anchor, popup));
    expect([popup.style.left, popup.style.top]).toEqual(['100px', '136px']);
  });

  it('mirrors logical sides in a right-to-left page', () => {
    document.documentElement.setAttribute('dir', 'rtl');
    const { anchor, popup } = scene({ x: 400, y: 100, width: 100, height: 32 }, { x: 0, y: 0, width: 120, height: 40 });
    track(position(anchor, popup, { align: 'start' }));
    expect(popup.style.left).toBe('380px');
    expect(popup.getAttribute('data-align')).toBe('start');
  });
});

describe('position: kit presets on elements', () => {
  it('menuPlacement reads rowInset against the padding, the scroller overflow and the item cap', () => {
    const { anchor, popup } = scene({ x: 100, y: 100, width: 240, height: 36 }, { x: 0, y: 0, width: 200, height: 300 });
    popup.style.paddingLeft = '8px';
    const scroller = document.createElement('div');
    popup.append(scroller);
    lay(scroller, { x: 0, y: 108, width: 200, height: 284 });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 484 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 284 });
    for (let index = 0; index < 12; index += 1) {
      const row = document.createElement('button');
      row.setAttribute('data-ge-menu-item', 'true');
      scroller.append(row);
      lay(row, { x: 0, y: 108 + index * 36, width: 200, height: 36 });
    }
    track(
      position(
        anchor,
        popup,
        menuPlacement({ rowInset: 12, matchAnchorWidth: true, maxVisibleItems: 2.5, scroller: () => scroller }),
      ),
    );
    // rowShift 12 - 8 = 4; width 240 - 8; cap = 2.5 rows (90) + chrome (300 - 284).
    expect([popup.style.left, popup.style.top, popup.style.width, popup.style.maxHeight]).toEqual(['104px', '142px', '232px', '106px']);
    expect(popup.getAttribute('data-side')).toBe('bottom');
  });

  it('menuPlacement holdTopWhileOpen keeps the top once the menu is used, and release forgets it', () => {
    const { anchor, popup, popupBox } = scene({ x: 100, y: 600, width: 80, height: 32 }, { x: 0, y: 0, width: 200, height: 300 });
    const stop = track(position(anchor, popup, menuPlacement({ holdTopWhileOpen: true })));
    expect(popup.style.top).toBe(`${594 - 300}px`);
    popup.dispatchEvent(new Event('pointerdown'));
    popupBox.height = 340; // a row added at the foot
    stop.update();
    expect(popup.style.top).toBe('294px');
    expect(popup.style.maxHeight).toBe(`${792 - 294}px`);
    stop.release();
    stop.update();
    expect(popup.style.top).toBe(`${594 - 340}px`);
  });

  it('submenuPlacement places a popout beside its parent menu from the row it opened on', () => {
    const menu = document.createElement('div');
    const row = document.createElement('button');
    menu.append(row);
    const popout = document.createElement('div');
    document.body.append(menu, popout);
    lay(menu, { x: 700, y: 100, width: 240, height: 400 });
    lay(row, { x: 708, y: 220, width: 224, height: 36 });
    lay(popout, { x: 0, y: 0, width: 280, height: 200 });
    track(position(submenuAnchor(row, menu), popout, submenuPlacement()));
    expect([popout.style.left, popout.style.top, popout.getAttribute('data-side')]).toEqual([`${700 - 4 - 280}px`, '211px', 'left']);
  });
});

describe('position: cleanup', () => {
  it('leaves no listener, frame, timer or observer after stop', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const disconnects: string[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {
          disconnects.push('resize');
        }
      },
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {
          disconnects.push('intersection');
        }
      },
    );
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const winAdded = vi.spyOn(window, 'addEventListener');
    const winRemoved = vi.spyOn(window, 'removeEventListener');
    const { anchor, popup } = scene();
    const first = position(anchor, popup);
    const second = position(anchor, popup, { hold: true });
    expect(positionListenerCount()).toBe(1);
    expect(queue.size).toBe(2);
    first();
    expect(positionListenerCount()).toBe(1);
    second();
    expect(positionListenerCount()).toBe(0);
    expect(queue.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(removed.mock.calls.length).toBe(added.mock.calls.length);
    expect(winRemoved.mock.calls.length).toBe(winAdded.mock.calls.length);
    expect(disconnects.filter((kind) => kind === 'resize')).toHaveLength(2);
    expect(disconnects).toContain('intersection');
    // Stopped: a scroll does nothing.
    document.dispatchEvent(new Event('scroll'));
    expect(queue.size).toBe(0);
  });

  it('stop is idempotent and update after stop is null', () => {
    const { anchor, popup } = scene();
    const stop = position(anchor, popup);
    stop();
    stop.stop();
    expect(stop.update()).toBeNull();
  });
});

describe('top layer (jsdom)', () => {
  it('supportsTopLayer follows showPopover on elements', () => {
    const proto = HTMLElement.prototype as { showPopover?: () => void };
    const had = proto.showPopover;
    proto.showPopover = () => {};
    expect(supportsTopLayer()).toBe(true);
    if (had) proto.showPopover = had;
    else delete proto.showPopover;
    expect(supportsTopLayer()).toBe(typeof had === 'function');
  });

  it('isInTopLayer is false when the engine does not know :popover-open', () => {
    const el = document.createElement('div');
    expect(isInTopLayer(el)).toBe(false);
  });
});

export type { Box };

describe('review wave 1: the animation tracker (M7)', () => {
  it('M7: an element removed while it animates stops the following and is not kept', () => {
    const { anchor, popup } = scene();
    const spinner = document.createElement('div');
    document.body.append(spinner);
    track(position(anchor, popup));
    flush();
    spinner.dispatchEvent(new Event('transitionstart', { bubbles: true }));
    flush();
    expect(queue.size).toBe(1); // following every frame
    spinner.remove(); // no transitionend will ever come
    flush();
    expect(queue.size).toBe(0);
    // A positioner made later does not start polling for the removed element.
    const other = scene({ x: 400, y: 400, width: 40, height: 20 });
    const later = track(position(other.anchor, other.popup));
    flush();
    const placements = later.placements;
    for (let i = 0; i < 5; i += 1) flush();
    expect(queue.size).toBe(0);
    expect(later.placements).toBe(placements);
  });

  it('M7: an endless animation (a spinner) never makes positioners follow every frame', () => {
    const { anchor, popup } = scene();
    const spinner = document.createElement('div');
    spinner.style.setProperty('animation-name', 'spin');
    spinner.style.setProperty('animation-iteration-count', 'infinite');
    document.body.append(spinner);
    track(position(anchor, popup));
    flush();
    const start = new Event('animationstart', { bubbles: true });
    Object.defineProperty(start, 'animationName', { value: 'spin' });
    spinner.dispatchEvent(start);
    flush();
    expect(queue.size).toBe(0);
    // A finite one still is followed.
    spinner.style.setProperty('animation-iteration-count', '1');
    spinner.dispatchEvent(start);
    flush();
    expect(queue.size).toBe(1);
  });
});
