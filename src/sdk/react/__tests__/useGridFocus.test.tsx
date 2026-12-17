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

// useGridFocus in React: tab stop, keys, controlled and uncontrolled active cell, pointer, server markup, removal.
import React, { StrictMode, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { byCell, type GridCell } from '../../core/focus/gridFocus.ts';
import { useGridFocus, type UseGridFocusOptions } from '../useGridFocus.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = () => act(async () => {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
});

type GridProps = Partial<UseGridFocusOptions> & { rowKeys?: string[]; cols?: number; optOut?: GridCell };

/** A grid whose rows come from `rowKeys`; each cell is a div named by its row key and column. */
function Grid({ rowKeys = ['r0', 'r1', 'r2'], cols = 3, optOut, ...options }: GridProps) {
  const grid = useGridFocus({ rows: rowKeys.length, cols, ...options });
  return (
    <div role="grid" aria-label="cells">
      {rowKeys.map((key, row) => (
        <div role="row" key={key}>
          {Array.from({ length: cols }, (_, col) => {
            const cell = { row, col };
            const user = optOut && byCell.same(optOut, cell) ? { tabIndex: -1 } : undefined;
            return (
              <div key={col} role="gridcell" aria-label={`${key}-${col}`} {...grid.cellProps(cell, user)}>
                {`${key}-${col}`}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const cellNamed = (name: string) => screen.getByRole('gridcell', { name });
const stops = () => screen.getAllByRole('gridcell').filter((el) => el.tabIndex === 0);
const keyOn = (el: HTMLElement, key: string, init: object = {}) => act(() => void fireEvent.keyDown(el, { key, ...init }));

describe('useGridFocus', () => {
  it('renders one tab stop and moves it with the arrows, marking the active cell', async () => {
    render(<Grid />);
    expect(stops()).toEqual([cellNamed('r0-0')]);
    act(() => cellNamed('r0-0').focus());
    keyOn(cellNamed('r0-0'), 'ArrowRight');
    keyOn(cellNamed('r0-1'), 'ArrowDown');
    expect(document.activeElement).toBe(cellNamed('r1-1'));
    expect(stops()).toEqual([cellNamed('r1-1')]);
    expect(cellNamed('r1-1').hasAttribute('data-active')).toBe(true);
  });

  it('starts uncontrolled from defaultActive and reports moves', async () => {
    const onActiveChange = vi.fn();
    render(<Grid defaultActive={{ row: 2, col: 2 }} onActiveChange={onActiveChange} />);
    expect(stops()).toEqual([cellNamed('r2-2')]);
    act(() => cellNamed('r2-2').focus());
    keyOn(cellNamed('r2-2'), 'Home');
    expect(onActiveChange).toHaveBeenCalledWith({ row: 2, col: 0 }, expect.objectContaining({ reason: 'list-navigation', source: 'keyboard' }));
    expect(stops()).toEqual([cellNamed('r2-0')]);
  });

  it('follows a controlled active cell, and keeps it when the app refuses a move', async () => {
    function Controlled({ accept }: { accept: boolean }) {
      const [active, setActive] = useState<GridCell | null>({ row: 1, col: 0 });
      return <Grid active={active} onActiveChange={(cell) => (accept ? setActive(cell) : undefined)} />;
    }
    const { unmount } = render(<Controlled accept />);
    expect(stops()).toEqual([cellNamed('r1-0')]);
    act(() => cellNamed('r1-0').focus());
    keyOn(cellNamed('r1-0'), 'ArrowRight');
    expect(stops()).toEqual([cellNamed('r1-1')]);
    unmount();

    render(<Controlled accept={false} />);
    act(() => cellNamed('r1-0').focus());
    keyOn(cellNamed('r1-0'), 'ArrowRight');
    expect(stops()).toEqual([cellNamed('r1-0')]);
  });

  it('makes a pressed cell active, from a mouse or a touch', () => {
    render(<Grid />);
    act(() => void fireEvent.pointerDown(cellNamed('r2-1'), { pointerType: 'touch' }));
    expect(document.activeElement).toBe(cellNamed('r2-1'));
    expect(stops()).toEqual([cellNamed('r2-1')]);
  });

  it('leaves a consumer-written tabindex on a composite member that opts out', () => {
    render(<Grid optOut={{ row: 0, col: 0 }} />);
    expect(cellNamed('r0-0').tabIndex).toBe(-1);
  });

  it('has exactly one tab stop in server markup and after hydration', () => {
    const html = renderToString(<Grid disabled={(cell) => cell.row === 0 && cell.col === 0} />);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/tabindex="0"[^>]*aria-label="r0-1"|aria-label="r0-1"[^>]*tabindex="0"/);
    render(<Grid disabled={(cell) => cell.row === 0 && cell.col === 0} />);
    expect(stops()).toEqual([cellNamed('r0-1')]);
  });

  it('works under StrictMode', () => {
    render(
      <StrictMode>
        <Grid />
      </StrictMode>,
    );
    act(() => cellNamed('r0-0').focus());
    keyOn(cellNamed('r0-0'), 'End');
    expect(document.activeElement).toBe(cellNamed('r0-2'));
  });

  it('moves focus to the row that takes a deleted row place', async () => {
    function Deleting() {
      const [rows, setRows] = useState(['r0', 'r1', 'r2']);
      return (
        <>
          <button type="button" onClick={() => setRows((list) => list.filter((key) => key !== 'r1'))}>
            delete
          </button>
          <Grid rowKeys={rows} />
        </>
      );
    }
    render(<Deleting />);
    act(() => cellNamed('r1-2').focus());
    act(() => screen.getByRole('button', { name: 'delete' }).dispatchEvent(new MouseEvent('click', { bubbles: true })));
    // The click above came from code with focus still in the grid; the row left with focus inside it.
    await settle();
    expect(document.activeElement).toBe(cellNamed('r2-2'));
  });

  it('destroys its grid on unmount, leaving no timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { unmount } = render(<Grid />);
    const before = vi.getTimerCount();
    unmount();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(before);
    vi.useRealTimers();
  });
});
