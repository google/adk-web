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

// createTileGrid and useTileGroup against the DOM (dom project): measuring on observe and on resize, a controlled
// width, no observer left after destroy or unmount, and the hook's columns, style and corners.
import React, { StrictMode, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createTileGrid } from '../tileGrid.ts';
import { groupOuterCorners } from '../groupCorners.ts';
import { useTileGroup } from '../../../react/useTileGroup.ts';

type Observed = { callback: ResizeObserverCallback; targets: Set<Element>; disconnected: boolean };
let observers: Observed[] = [];
const original = globalThis.ResizeObserver;
let width = 0;

beforeEach(() => {
  observers = [];
  width = 0;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  globalThis.ResizeObserver = class {
    entry: Observed;
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, targets: new Set(), disconnected: false };
      observers.push(this.entry);
    }
    observe(el: Element) {
      this.entry.targets.add(el);
    }
    unobserve(el: Element) {
      this.entry.targets.delete(el);
    }
    disconnect() {
      this.entry.disconnected = true;
      this.entry.targets.clear();
    }
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = original;
  vi.restoreAllMocks();
});

const resize = (next: number) => {
  width = next;
  for (const o of observers) if (!o.disconnected) o.callback([], o as unknown as ResizeObserver);
};

describe('createTileGrid.observe', () => {
  it('measures at once and on every resize, and disconnects on cleanup and on destroy', () => {
    const store = createStore<{ width: number }>({ width: 0 });
    const destroyers: (() => void)[] = [];
    const grid = createTileGrid({ store, onDestroy: (fn) => destroyers.push(fn) }, { key: 'width', count: () => 5 });
    const el = document.createElement('div');
    width = 1152;
    const stop = grid.observe(el);
    expect(grid.columns()).toBe(5);
    resize(992);
    expect(grid.columns()).toBe(3);
    stop();
    expect(observers[0].disconnected).toBe(true);
    grid.observe(el);
    destroyers.forEach((fn) => fn());
    expect(observers.every((o) => o.disconnected)).toBe(true);
  });

  it('measures once without a ResizeObserver, and a controlled width skips measuring', () => {
    globalThis.ResizeObserver = undefined as unknown as typeof ResizeObserver;
    const store = createStore<{ width: number }>({ width: 0 });
    const grid = createTileGrid({ store }, { key: 'width', count: () => 5 });
    width = 342;
    grid.observe(document.createElement('div'));
    expect(grid.columns()).toBe(1);
    const fixed = createTileGrid({ store: createStore<{ width: number }>({ width: 0 }) }, { key: 'width', count: () => 5, width: () => 992 });
    width = 5000;
    fixed.observe(document.createElement('div'));
    expect(fixed.width()).toBe(992);
    expect(fixed.columns()).toBe(3);
  });
});

const Tiles: React.FC<{ count: number; controlled?: number; onColumns?: (c: number) => void }> = ({ count, controlled, onColumns }) => {
  const { attach, columns, style, corners } = useTileGroup({ count, width: controlled, onColumnsChange: onColumns });
  return (
    <div ref={attach} id="tiles" data-columns={columns} style={style}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} data-tile={i} data-corners={JSON.stringify(corners(i))} />
      ))}
    </div>
  );
};

const grid = () => document.getElementById('tiles')!;
const cornersOf = (i: number) => JSON.parse(document.querySelector(`[data-tile="${i}"]`)!.getAttribute('data-corners')!) as unknown;

describe('useTileGroup', () => {
  it('draws one row until measured, then follows the group’s width (five read 3 + 2)', () => {
    width = 992;
    render(<Tiles count={5} />);
    expect(grid().dataset.columns).toBe('3');
    expect(grid().style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    expect(cornersOf(4)).toEqual(groupOuterCorners(4, 5, 3));
    act(() => resize(1152));
    expect(grid().dataset.columns).toBe('5');
    act(() => resize(342));
    expect(grid().dataset.columns).toBe('1');
  });

  it('takes a controlled width in the same render and reports column changes from resizes', () => {
    const heard: number[] = [];
    width = 1152;
    const { rerender } = render(<Tiles count={5} onColumns={(c) => heard.push(c)} />);
    act(() => resize(992));
    expect(heard).toEqual([3]);
    rerender(<Tiles count={5} controlled={342} />);
    expect(grid().dataset.columns).toBe('1');
  });

  it('follows a count change in the same render', () => {
    width = 992;
    const Host: React.FC = () => {
      const [count, setCount] = useState(5);
      return (
        <>
          <button type="button" onClick={() => setCount(6)} />
          <Tiles count={count} />
        </>
      );
    };
    render(<Host />);
    act(() => document.querySelector('button')!.click());
    expect(grid().dataset.columns).toBe('3');
    expect(document.querySelectorAll('[data-tile]')).toHaveLength(6);
  });

  it('leaves no observer connected after unmount, StrictMode included', async () => {
    width = 992;
    const { unmount } = render(
      <StrictMode>
        <Tiles count={4} />
      </StrictMode>,
    );
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(observers.length).toBeGreaterThan(0);
    expect(observers.every((o) => o.disconnected)).toBe(true);
  });
});
