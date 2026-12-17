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

// Review findings on the virtualizer and the leftovers: window scrolling and the
// find-in-page limit, through the real hooks.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useListbox } from '../../../react/useListbox.ts';
import { useVirtualizer, type UseVirtualizerOptions } from '../../../react/useVirtualizer.ts';
import { press } from '../../../testing/input.ts';
import { createVirtualizer } from '../virtualizer.ts';

const run = (step: () => Promise<void>) => act(step);

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanup();
  cleanups.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
});

/** Gives a scroller a fixed box and writable scroll offsets: jsdom has no layout. */
function fakeBox(el: HTMLElement, height: number) {
  let top = 0;
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 300 });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => {
      top = v;
    } });
  return {
    scroll(to: number) {
      top = to;
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

describe('review wave 1: the virtualizer after a sort (B4)', () => {
  type Row = { id: string; size: number };
  const starts = () =>
    [...document.querySelectorAll<HTMLElement>('[data-row]')].map((el) => [el.dataset.row, Number(el.dataset.start), Number(el.dataset.size)]);

  it('B4: rows are contiguous after a sort that keeps the count (variable heights follow their keys)', async () => {
    const before: Row[] = [
      { id: 'tall', size: 120 },
      { id: 'a', size: 30 },
      { id: 'b', size: 30 },
      { id: 'c', size: 30 },
    ];
    let virtualizer: ReturnType<typeof createVirtualizer> | null = null;
    function Probe({ rows }: { rows: Row[] }) {
      const v = useVirtualizer({ count: rows.length, estimate: () => 30, key: (index) => rows[index]!.id, initialViewport: 400 });
      virtualizer = v.virtualizer;
      return (
        <div>
          {v.items.map((item) => (
            <div key={item.key} data-row={rows[item.index]!.id} data-start={item.start} data-size={item.size} />
          ))}
        </div>
      );
    }
    const { rerender } = render(<Probe rows={before} />);
    await act(async () => virtualizer!.resize(0, 120));
    expect(starts()).toEqual([
      ['tall', 0, 120],
      ['a', 120, 30],
      ['b', 150, 30],
      ['c', 180, 30],
    ]);
    rerender(<Probe rows={[...before].reverse()} />);
    await act(async () => {});
    expect(starts()).toEqual([
      ['c', 0, 30],
      ['b', 30, 30],
      ['a', 60, 30],
      ['tall', 90, 120],
    ]);
  });

  it('B4: core finds a moved key order by itself through sync(), without a full refresh', () => {
    let order = ['tall', 'a', 'b'];
    const v = createVirtualizer({ count: () => order.length, estimate: () => 30, key: (i) => order[i] as string, initialViewport: 400 });
    v.resize(0, 120);
    expect(v.items().map((item) => item.start)).toEqual([0, 120, 150]);
    order = ['b', 'a', 'tall'];
    v.sync();
    expect(v.items().map((item) => [item.key, item.start])).toEqual([
      ['b', 0],
      ['a', 30],
      ['tall', 60],
    ]);
  });

  it('B4: sync() leaves an unchanged list alone (no notify), so a key function new every render never loops', () => {
    const v = createVirtualizer({ count: () => 3, estimate: () => 30, key: (i) => `k${i}`, initialViewport: 400 });
    const first = v.items();
    let notified = 0;
    v.subscribe(() => notified++);
    v.sync();
    expect(notified).toBe(0);
    expect(v.items()).toBe(first);
  });

  it('a row with no box (display: none, not laid out) keeps its estimate; a laid-out 0px row is recorded', () => {
    const queue: (() => void)[] = [];
    const v = createVirtualizer({ count: () => 10, estimate: () => 20, initialViewport: 100, scheduler: { frame: (cb) => queue.push(cb), cancel: () => {} } });
    const hidden = document.createElement('div');
    hidden.setAttribute('data-index', '0');
    document.body.append(hidden);
    v.measure(hidden, 0);
    queue.splice(0).forEach((cb) => cb());
    expect(v.items()[0]?.size).toBe(20);
    const empty = document.createElement('div');
    empty.setAttribute('data-index', '1');
    document.body.append(empty);
    empty.getClientRects = () => [{ width: 300, height: 0 }] as unknown as DOMRectList;
    v.measure(empty, 1);
    queue.splice(0).forEach((cb) => cb());
    expect(v.items()[1]?.size).toBe(0);
  });

  it('m2: measure refs are dropped with their rows, so a long scroll keeps only the rows shown', async () => {
    // Measured rows read 20px (jsdom lays nothing out, and a 0px reading in a late frame would reshape the list).
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function rect(this: HTMLElement) {
      return this.hasAttribute('data-index') ? ({ top: 0, left: 0, width: 300, height: 20, right: 300, bottom: 20, x: 0, y: 0, toJSON: () => ({}) } as DOMRect) : original.call(this);
    };
    cleanups.push(() => {
      HTMLElement.prototype.getBoundingClientRect = original;
    });
    let probe: ReturnType<typeof useVirtualizer> | null = null;
    function Measured() {
      const v = useVirtualizer({ count: 10_000, estimate: () => 20, initialViewport: 200, overscan: 2 });
      probe = v;
      return (
        <div ref={v.scroller} data-name="scroller">
          <div style={v.spacerStyle}>
            {v.items.map((item) => (
              <div key={item.key} ref={v.measure(item.index)} {...v.rowProps(item.index)} />
            ))}
          </div>
        </div>
      );
    }
    render(<Measured />);
    const scroller = document.querySelector('[data-name="scroller"]') as HTMLElement;
    const box = fakeBox(scroller, 200);
    // Rebind with the fake box.
    await act(async () => {
      probe!.scroller(null);
      probe!.scroller(scroller);
    });
    // While row 5 renders, its ref is the same function every render (React never re-binds it).
    const ref5 = probe!.measure(5);
    expect(probe!.measure(5)).toBe(ref5);
    for (let at = 0; at < 100_000; at += 5_000) await act(async () => box.scroll(at));
    expect(document.querySelector('[data-index="5"]')).toBeNull();
    // Row 5 left: its ref went with it (before the fix every index ever rendered kept a closure forever).
    expect(probe!.measure(5)).not.toBe(ref5);
    expect(document.querySelectorAll('[data-index]').length).toBeLessThan(30);
  });

  it('m3: a changed overscan applies without a remount', async () => {
    function Over({ overscan }: Pick<UseVirtualizerOptions, 'overscan'>) {
      const v = useVirtualizer({ count: 1000, estimate: () => 20, initialViewport: 100, overscan });
      return <div data-name="count">{v.items.length}</div>;
    }
    const { rerender } = render(<Over overscan={0} />);
    const at = () => Number(document.querySelector('[data-name="count"]')?.textContent);
    expect(at()).toBe(5);
    rerender(<Over overscan={5} />);
    await act(async () => {});
    expect(at()).toBe(10);
  });
});

describe('review wave 1: a virtual listbox keeps its focused row (M2, m11)', () => {
  beforeEach(() => {
    // Rows read their 32px estimate when measured, so a late frame never reshapes the list under the test.
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function rect(this: HTMLElement) {
      return this.hasAttribute('data-index') ? ({ top: 0, left: 0, width: 300, height: 32, right: 300, bottom: 32, x: 0, y: 0, toJSON: () => ({}) } as DOMRect) : original.call(this);
    };
    cleanups.push(() => {
      HTMLElement.prototype.getBoundingClientRect = original;
    });
  });

  function VirtualList() {
    const items = Array.from({ length: 1000 }, (_, i) => ({ value: `s${i}`, label: `Span ${i}` }));
    const virtualizer = useVirtualizer({ count: items.length, estimate: () => 32, initialViewport: 160, overscan: 1 });
    const lb = useListbox({ items, typeahead: false, loop: false, reveal: (key) => virtualizer.scrollToIndex(Number(key.slice(1))) });
    return (
      <div ref={virtualizer.scroller} data-name="scroller">
        <div {...lb.listProps({ 'aria-label': 'Spans', style: virtualizer.spacerStyle })}>
          {virtualizer.items.map((item) => {
            const key = `s${item.index}`;
            return (
              <div key={key} {...virtualizer.rowProps(item.index)} {...lb.optionProps(key, {}, { ref: virtualizer.measure(item.index), style: virtualizer.itemStyle(item) })}>
                {items[item.index]!.label}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  it('M2: a focused row scrolled far out stays rendered and focused; ArrowDown goes to its neighbor', async () => {
    render(<VirtualList />);
    const scroller = document.querySelector('[data-name="scroller"]') as HTMLElement;
    const box = fakeBox(scroller, 160);
    const span1 = document.querySelector('[data-index="1"]') as HTMLElement;
    await act(async () => span1.focus());
    await act(async () => box.scroll(6000));
    expect(document.querySelector('[data-index="1"]')).not.toBeNull();
    expect(document.activeElement?.getAttribute('data-index')).toBe('1');
    await press(document, 'ArrowDown', run);
    // Row 2 is not rendered: roving reveals it and focuses it once it binds (a frame or two later under load).
    for (let wait = 0; wait < 20 && document.activeElement?.getAttribute('data-index') !== '2'; wait++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    expect(document.activeElement?.getAttribute('data-index')).toBe('2');
  });

  // The same list with rows that pass no measure ref: the path M2 fixed (keepFocused used to depend on `measure`).
  function UnmeasuredList() {
    const items = Array.from({ length: 1000 }, (_, i) => ({ value: `s${i}`, label: `Span ${i}` }));
    const virtualizer = useVirtualizer({ count: items.length, estimate: () => 32, initialViewport: 160, overscan: 1 });
    const lb = useListbox({ items, typeahead: false, loop: false, reveal: (key) => virtualizer.scrollToIndex(Number(key.slice(1))) });
    return (
      <div ref={virtualizer.scroller} data-name="scroller">
        <div {...lb.listProps({ 'aria-label': 'Spans', style: virtualizer.spacerStyle })}>
          {virtualizer.items.map((item) => {
            const key = `s${item.index}`;
            return (
              <div key={key} {...virtualizer.rowProps(item.index)} {...lb.optionProps(key, {}, { style: virtualizer.itemStyle(item) })}>
                {items[item.index]!.label}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  it('M2 (wave3-base B-03): a focused row with no measure ref stays rendered and focused when scrolled far out', async () => {
    render(<UnmeasuredList />);
    const scroller = document.querySelector('[data-name="scroller"]') as HTMLElement;
    const box = fakeBox(scroller, 160);
    const span1 = document.querySelector('[data-index="1"]') as HTMLElement;
    await act(async () => span1.focus());
    await act(async () => box.scroll(6000));
    expect(document.querySelector('[data-index="1"]')).not.toBeNull();
    expect(document.activeElement?.getAttribute('data-index')).toBe('1');
  });

  it('M2, m11: optionProps composes the measure ref instead of replacing it', async () => {
    render(<VirtualList />);
    const row = document.querySelector('[data-index="0"]') as HTMLElement;
    // The measure ref attached: the virtualizer watches the row (its size lands in a frame).
    row.getBoundingClientRect = () => ({ height: 64, width: 300, top: 0, left: 0, right: 300, bottom: 64, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    const sized = document.querySelector('[data-index="1"]') as HTMLElement;
    expect(sized.style.top).toBe('64px');
  });
});

describe('window scrolling (wave 1 leftover)', () => {
  it('follows the page scroll for a list placed in the page, and scrollToIndex scrolls the window', async () => {
    let top = 0;
    const scrollTo = (init: ScrollToOptions) => {
      top = init.top ?? top;
      window.dispatchEvent(new Event('scroll'));
    };
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => top });
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 200 });
    const original = window.scrollTo;
    window.scrollTo = scrollTo as typeof window.scrollTo;
    try {
      let probe: ReturnType<typeof useVirtualizer> | null = null;
      function Paged() {
        const v = useVirtualizer({ count: 1000, estimate: () => 20, scrollTarget: 'window', overscan: 0 });
        probe = v;
        return (
          <div ref={v.scroller} data-name="list" style={v.spacerStyle}>
            {v.items.map((item) => (
              <div key={item.key} {...v.rowProps(item.index)} />
            ))}
          </div>
        );
      }
      render(<Paged />);
      const list = document.querySelector('[data-name="list"]') as HTMLElement;
      // The list starts 300px down the page.
      list.getBoundingClientRect = () => ({ top: 300 - top, left: 0, width: 300, height: 20_000, right: 300, bottom: 20_300 - top, x: 0, y: 300 - top, toJSON: () => ({}) }) as DOMRect;
      await act(async () => {
        probe!.scroller(null);
        probe!.scroller(list);
      });
      const indexes = () => [...document.querySelectorAll('[data-index]')].map((el) => Number(el.getAttribute('data-index')));
      expect(indexes()[0]).toBe(0);
      expect(indexes().length).toBe(10); // the window's 200px over 20px rows
      await act(async () => scrollTo({ top: 300 + 2000 }));
      expect(indexes()[0]).toBe(100);
      await act(async () => probe!.scrollToIndex(500, { align: 'start' }));
      expect(top).toBe(300 + 500 * 20);
      expect(indexes()).toContain(500);
    } finally {
      window.scrollTo = original;
    }
  });
});

describe('find in page over unrendered rows (wave 1 leftover, pinned limit)', () => {
  it('rows outside the window are not in the DOM, so the browser find cannot reach them: search with filterItems instead', () => {
    function Long() {
      const [rows] = useState(() => Array.from({ length: 500 }, (_, i) => `Invoice ${i}`));
      const v = useVirtualizer({ count: rows.length, estimate: () => 20, initialViewport: 100, overscan: 0 });
      return (
        <div>
          {v.items.map((item) => (
            <div key={item.key}>{rows[item.index]}</div>
          ))}
        </div>
      );
    }
    render(<Long />);
    expect(document.body.textContent).toContain('Invoice 0');
    expect(document.body.textContent).not.toContain('Invoice 499');
    expect(document.querySelector('[hidden="until-found"]')).toBeNull();
  });
});
