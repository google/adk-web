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

// createVirtualizer bound to a scroller (dom project): measuring, scroll correction, RTL, keyboard focus on unrendered cells.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createRovingFocus } from '../../focus/rovingFocus.ts';
import { createVirtualizer, virtualGridMove, type VirtualScheduler } from '../virtualizer.ts';

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A scroller with a fake box: jsdom has no layout. */
function fakeScroller(el: HTMLElement, box: { width?: number; height?: number }) {
  let top = 0;
  let left = 0;
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => box.height ?? 0 });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => box.width ?? 0 });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => {
      top = v;
    },
  });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => {
      left = v;
    },
  });
  el.scrollTo = ((init: ScrollToOptions) => {
    if (init.top !== undefined) top = init.top;
    if (init.left !== undefined) left = init.left;
  }) as typeof el.scrollTo;
  return {
    scroll(to: { top?: number; left?: number }) {
      if (to.top !== undefined) top = to.top;
      if (to.left !== undefined) left = to.left;
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

function manualScheduler() {
  const queue: (() => void)[] = [];
  const scheduler: VirtualScheduler = { frame: (cb) => queue.push(cb), cancel: () => {} };
  return { scheduler, run: () => queue.splice(0).forEach((cb) => cb()), pending: () => queue.length };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('createVirtualizer (bound)', () => {
  it('records row sizes in the next animation frame, never inside the ResizeObserver callback (no loop error in WebKit)', () => {
    let deliver: (entries: { target: Element }[]) => void = () => {};
    class FakeObserver {
      constructor(callback: (entries: { target: Element }[]) => void) {
        deliver = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const { scheduler, run, pending } = manualScheduler();
    const v = createVirtualizer({ count: () => 10, estimate: () => 20, scheduler, initialViewport: 100 });
    const row = document.createElement('div');
    row.setAttribute('data-index', '0');
    document.body.append(row);
    row.getBoundingClientRect = () => ({ height: 55, width: 100 }) as DOMRect;
    v.measure(row, 0);
    run();
    const listener = vi.fn();
    v.subscribe(listener);
    row.getBoundingClientRect = () => ({ height: 80, width: 100 }) as DOMRect;
    deliver([{ target: row }]);
    // The observer callback only queued a read: no size written, nobody notified, during delivery.
    expect(listener).not.toHaveBeenCalled();
    expect(pending()).toBe(1);
    run();
    expect(listener).toHaveBeenCalled();
    expect(v.items()[0]?.size).toBe(80);
  });

  it('keeps the rows in view still when a row above the viewport changes size', () => {
    document.body.innerHTML = '<div id="s"></div>';
    const el = document.getElementById('s') as HTMLElement;
    const box = fakeScroller(el, { height: 100 });
    const v = createVirtualizer({ count: () => 100, estimate: () => 20, initialViewport: 100 });
    v.bind(el);
    box.scroll({ top: 400 });
    v.resize(2, 50);
    expect(el.scrollTop).toBe(430);
    // A row in view that grows pushes nothing back.
    v.resize(25, 40);
    expect(el.scrollTop).toBe(430);
  });

  it('runs a horizontal virtual list in RTL with negative scrollLeft, and arrow keys reveal unrendered cells', async () => {
    document.body.innerHTML = '<div id="s" dir="rtl"><div id="spacer"></div></div>';
    const el = document.getElementById('s') as HTMLElement;
    const spacer = document.getElementById('spacer') as HTMLElement;
    const box = fakeScroller(el, { width: 200 });
    const v = createVirtualizer({ count: () => 100, estimate: () => 50, horizontal: true, overscan: 0, initialViewport: 200 });
    v.bind(el);
    box.scroll({ left: -500 });
    expect(v.items().map((item) => item.index)).toEqual([10, 11, 12, 13]);
    v.scrollToIndex(40, { align: 'start' });
    expect(el.scrollLeft).toBe(-2000);
    expect(v.itemStyle(v.items()[0] as never)).toMatchObject({ 'inset-inline-start': '2000px' });

    // Roving focus over the full order; reveal scrolls the unrendered cell in, and focus lands when it binds.
    const store = createStore<{ stop: string | null }>({ stop: null });
    const roving = createRovingFocus(
      { store, onDestroy: () => {} },
      {
        key: 'stop',
        orientation: () => 'horizontal',
        order: () => Array.from({ length: 100 }, (_, i) => `c${i}`),
        reveal: (key) => v.scrollToIndex(Number(key.slice(1))),
      },
    );
    const bound = new Map<number, { el: HTMLElement; leave: () => void }>();
    const render = () => {
      const want = new Set(v.items().map((item) => item.index));
      for (const [index, entry] of bound) {
        if (!want.has(index)) {
          entry.leave();
          entry.el.remove();
          bound.delete(index);
        }
      }
      for (const index of want) {
        if (bound.has(index)) continue;
        const cell = document.createElement('button');
        cell.tabIndex = -1;
        cell.textContent = `c${index}`;
        spacer.append(cell);
        bound.set(index, { el: cell, leave: roving.bind(cell, { key: `c${index}`, props: undefined }) });
      }
    };
    v.subscribe(render);
    render();
    await flush();
    bound.get(43)?.el.focus();
    // RTL: ArrowLeft moves forward.
    for (let i = 0; i < 3; i++) {
      roving.keydown(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }), document.activeElement as HTMLElement);
      await flush();
    }
    expect(document.activeElement?.textContent).toBe('c46');
    expect(el.scrollLeft).toBeLessThan(-2000);
  });

  it('keeps keyboard focus on an unrendered cell of a virtual grid with column lanes', async () => {
    document.body.innerHTML = '<div id="s"><div id="spacer"></div></div>';
    const el = document.getElementById('s') as HTMLElement;
    const spacer = document.getElementById('spacer') as HTMLElement;
    fakeScroller(el, { height: 100 });
    const lanes = 4;
    const v = createVirtualizer({ count: () => 1000, estimate: () => 25, lanes: () => lanes, overscan: 0, initialViewport: 100 });
    v.bind(el);
    const store = createStore<{ stop: string | null }>({ stop: null });
    const keys = Array.from({ length: 1000 }, (_, i) => `g${i}`);
    const roving = createRovingFocus(
      { store, onDestroy: () => {} },
      { key: 'stop', order: () => keys, reveal: (key) => v.scrollToIndex(Number(key.slice(1))), move: virtualGridMove({ lanes: () => lanes, rowsPerPage: () => 4 }) },
    );
    const bound = new Map<number, { el: HTMLElement; leave: () => void }>();
    const render = () => {
      const want = new Set(v.items().map((item) => item.index));
      for (const [index, entry] of bound) {
        if (!want.has(index)) {
          entry.leave();
          entry.el.remove();
          bound.delete(index);
        }
      }
      for (const index of want) {
        if (bound.has(index)) continue;
        const cell = document.createElement('div');
        cell.setAttribute('role', 'gridcell');
        cell.tabIndex = -1;
        cell.textContent = `g${index}`;
        spacer.append(cell);
        bound.set(index, { el: cell, leave: roving.bind(cell, { key: `g${index}`, props: undefined }) });
      }
    };
    v.subscribe(render);
    render();
    await flush();
    expect(bound.has(999)).toBe(false);
    bound.get(1)?.el.focus();
    roving.keydown(new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, cancelable: true }), document.activeElement as HTMLElement);
    expect(store.get().stop).toBe('g999');
    await flush();
    expect(document.activeElement?.textContent).toBe('g999');
    roving.keydown(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }), document.activeElement as HTMLElement);
    await flush();
    expect(document.activeElement?.textContent).toBe('g995');
  });

  it('removes its scroll listener on cleanup', () => {
    document.body.innerHTML = '<div id="s"></div>';
    const el = document.getElementById('s') as HTMLElement;
    const box = fakeScroller(el, { height: 100 });
    const v = createVirtualizer({ count: () => 100, estimate: () => 20, initialViewport: 100 });
    const cleanup = v.bind(el);
    const listener = vi.fn();
    v.subscribe(listener);
    cleanup();
    box.scroll({ top: 500 });
    expect(listener).not.toHaveBeenCalled();
  });
});
