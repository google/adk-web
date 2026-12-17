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

// createStickToBottom on a fake scroller (dom project): ACC's thread and terminal behavior, and the fixes over both.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_ANNOUNCER_ATTR } from '../../kernel/announce.ts';
import { STICK_TO_BOTTOM_TERMINAL, STICK_TO_BOTTOM_THREAD, createStickToBottom } from '../stickToBottom.ts';

type Box = { height: number; client: number; top: number };

let resizeCallbacks: (() => void)[] = [];
class FakeResizeObserver {
  constructor(private callback: () => void) {}
  observe() {
    if (!resizeCallbacks.includes(this.callback)) resizeCallbacks.push(this.callback);
  }
  unobserve() {}
  disconnect() {
    resizeCallbacks = resizeCallbacks.filter((cb) => cb !== this.callback);
  }
}
const grow = () => resizeCallbacks.forEach((cb) => cb());

/** A log scroller with rows whose boxes follow a fake layout. */
function log(rowHeights: number[], client = 100) {
  document.body.innerHTML = '<div id="s"><div id="rows"></div></div>';
  const el = document.getElementById('s') as HTMLElement;
  const rows = document.getElementById('rows') as HTMLElement;
  const box: Box = { height: 0, client, top: 0 };
  const heights = [...rowHeights];
  const layout = () => {
    box.height = heights.reduce((a, b) => a + b, 0);
    box.top = Math.min(box.top, Math.max(0, box.height - box.client));
  };
  const addRow = () => {
    const row = document.createElement('p');
    const index = rows.children.length;
    row.textContent = `row ${index}`;
    row.getBoundingClientRect = () => {
      const top = heights.slice(0, index).reduce((a, b) => a + b, 0) - box.top;
      return { top, bottom: top + (heights[index] ?? 0), height: heights[index] ?? 0, left: 0, right: 100, width: 100 } as DOMRect;
    };
    row.getClientRects = () => [row.getBoundingClientRect()] as unknown as DOMRectList;
    rows.append(row);
  };
  heights.forEach(() => addRow());
  layout();
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => box.height });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => box.client });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => box.top, set: (v: number) => {
      box.top = Math.max(0, Math.min(v, box.height - box.client));
    },
  });
  el.getBoundingClientRect = () => ({ top: 0, bottom: box.client, height: box.client, left: 0, right: 100, width: 100 }) as DOMRect;
  el.scrollTo = vi.fn((init: ScrollToOptions) => {
    if (init.top !== undefined) box.top = Math.max(0, Math.min(init.top, box.height - box.client));
  }) as typeof el.scrollTo;
  return {
    el,
    box,
    /** The reader scrolls to a position (a scroll event follows). */
    scroll(top: number) {
      box.top = top;
      el.dispatchEvent(new Event('scroll'));
    },
    wheel(deltaY: number) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY }));
    },
    append(h: number) {
      heights.push(h);
      addRow();
      layout();
    },
    resizeRow(index: number, h: number) {
      heights[index] = h;
      layout();
    },
    /** The browser's own scroll event after our write lands. */
    settleScroll() {
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

beforeEach(() => {
  resizeCallbacks = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('createStickToBottom', () => {
  it('uses ACC thread numbers by default: opens at the end and treats 80 px from the end as the end', () => {
    expect(STICK_TO_BOTTOM_THREAD.threshold).toBe(80);
    const l = log([60, 60, 60, 60]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    expect(l.box.top).toBe(140);
    expect(stick.get()).toEqual({ following: true, atEnd: true, unseen: false });
  });

  it('follows streaming content on every resize while following', () => {
    const l = log([60, 60]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    l.append(60);
    grow();
    l.settleScroll();
    expect(l.box.top).toBe(80);
    l.resizeRow(2, 200);
    grow();
    expect(l.box.top).toBe(220);
  });

  it('stops following on an upward wheel at once, before any frame lands, and never pulls the reader back', () => {
    const l = log([60, 60, 60]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    l.wheel(-10);
    expect(stick.get().following).toBe(false);
    l.scroll(50);
    l.append(60);
    grow();
    expect(l.box.top).toBe(50);
    expect(stick.get().unseen).toBe(true);
  });

  it('stops following when a finger drags the content down (a swipe up the log), not on a swipe toward the end', () => {
    const l = log([60, 60, 60]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    const touch = (type: string, y: number) => {
      const event = new Event(type);
      Object.defineProperty(event, 'touches', { value: [{ clientY: y }] });
      l.el.dispatchEvent(event);
    };
    touch('touchstart', 100);
    touch('touchmove', 80);
    expect(stick.get().following).toBe(true);
    touch('touchmove', 120);
    expect(stick.get().following).toBe(false);
  });

  it("never swallows a reader's scroll up while text streams (ACC Scrollbar ignored scrolls for 150 ms after each pin)", () => {
    const l = log([60, 60, 60]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    // A pin from a resize tick just happened...
    l.append(10);
    grow();
    // ...and the reader drags the scrollbar up by 120 px right away, with no wheel event.
    l.el.dispatchEvent(new Event('pointerdown'));
    l.scroll(l.box.top - 120);
    expect(stick.get().following).toBe(false);
    const top = l.box.top;
    l.append(40);
    grow();
    expect(l.box.top).toBe(top);
  });

  it('re-arms when the reader reaches the end within 1 CSS px under fractional heights', () => {
    const l = log([60.4, 60.3, 60.2], 100.5);
    const stick = createStickToBottom({ threshold: 0 });
    stick.bind(l.el);
    l.wheel(-5);
    l.scroll(30);
    expect(stick.get().following).toBe(false);
    // The browser rounds: the reader lands 0.4 px short of the exact end.
    l.scroll(l.box.height - l.box.client - 0.4);
    expect(stick.get().following).toBe(true);
  });

  it("keeps the reader's place when a message above grows (an image loads) while not following", () => {
    const l = log([100, 100, 100, 100, 100]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    l.wheel(-10);
    l.scroll(250);
    // Row 2 is the first in view; row 0 above it grows by 80 px.
    l.resizeRow(0, 180);
    grow();
    expect(l.box.top).toBe(330);
    expect(stick.get().following).toBe(false);
  });

  it('keeps the view steady when older content goes in above (keepPlace)', () => {
    const l = log([100, 100, 100]);
    const stick = createStickToBottom();
    stick.bind(l.el);
    l.wheel(-10);
    l.scroll(100);
    stick.keepPlace();
    l.resizeRow(0, 300);
    grow();
    expect(l.box.top).toBe(300);
  });

  it('a new user turn follows again (follow), and Jump to latest scrolls smooth, instant under reduced motion', () => {
    const l = log([100, 100, 100]);
    const stick = createStickToBottom({ feedback: { reducedMotion: () => false } });
    stick.bind(l.el);
    l.wheel(-10);
    l.scroll(0);
    stick.scrollToEnd();
    expect(l.el.scrollTo).toHaveBeenCalledWith({ top: 200, behavior: 'smooth' });
    expect(stick.get().following).toBe(true);
    l.wheel(-10);
    l.scroll(0);
    stick.follow();
    expect(l.box.top).toBe(200);
    const reduced = createStickToBottom({ feedback: { reducedMotion: () => true } });
    const l2 = log([100, 100, 100]);
    reduced.bind(l2.el);
    l2.scroll(0);
    (l2.el.scrollTo as ReturnType<typeof vi.fn>).mockClear();
    reduced.scrollToEnd();
    expect(l2.el.scrollTo).not.toHaveBeenCalled();
    expect(l2.box.top).toBe(200);
  });

  it('the terminal preset stops for good on any reader input and keeps pinning 800 ms while the block settles', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance'] });
    expect(STICK_TO_BOTTOM_TERMINAL).toMatchObject({ resume: false, settle: 800, release: 'any' });
    const l = log([100, 100]);
    const stick = createStickToBottom(STICK_TO_BOTTOM_TERMINAL);
    stick.bind(l.el);
    // Late layout: the block grows a few frames after binding without a resize event.
    l.append(100);
    vi.advanceTimersByTime(48);
    expect(l.box.top).toBe(200);
    l.el.dispatchEvent(new Event('pointerdown'));
    expect(stick.get().following).toBe(false);
    l.scroll(l.box.height - l.box.client);
    expect(stick.get().following).toBe(false);
  });

  it('reads out unseen content once when asked, from the copy file', async () => {
    const l = log([100, 100]);
    const stick = createStickToBottom({ announceUnseen: true });
    stick.bind(l.el);
    l.wheel(-10);
    l.scroll(0);
    l.append(200);
    grow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`)?.textContent).toBe('New messages below');
  });

  it('turns browser scroll anchoring off while bound and puts it back, with no listener left after cleanup', () => {
    const l = log([100, 100]);
    l.el.style.setProperty('overflow-anchor', 'auto');
    const stick = createStickToBottom();
    const onChange = vi.fn();
    stick.subscribe(onChange);
    const cleanup = stick.bind(l.el);
    expect(l.el.style.getPropertyValue('overflow-anchor')).toBe('none');
    cleanup();
    expect(l.el.style.getPropertyValue('overflow-anchor')).toBe('auto');
    onChange.mockClear();
    l.wheel(-10);
    l.scroll(0);
    expect(onChange).not.toHaveBeenCalled();
    expect(resizeCallbacks).toHaveLength(0);
  });
});
