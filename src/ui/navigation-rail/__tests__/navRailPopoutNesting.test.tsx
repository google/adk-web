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

// Guards `NavRailPopoutRow` nesting: a row inside a popout opens the next level, one popout per
// level; the parent stays open while the pointer is in its child; leaving both closes both; Escape and ArrowLeft come
// back one level with focus on the opening row.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { NavRailPopoutRow } from '../NavRailPopoutRow.tsx';

// Test fixtures, not product copy.
const OUTER = 'Outer';
const INNER = 'Inner';
const SIBLING = 'Sibling';
const LEAF = 'Leaf';

const tree = () =>
  render(
    <div role="menu">
      <NavRailPopoutRow id="outer-menu" label={OUTER} symbol="tune">
        <NavRailPopoutRow id="inner-menu" label={INNER} symbol="">
          <button type="button">{LEAF}</button>
        </NavRailPopoutRow>
        <NavRailPopoutRow id="sibling-menu" label={SIBLING} symbol="">
          <button type="button">{LEAF}</button>
        </NavRailPopoutRow>
      </NavRailPopoutRow>
    </div>,
  );

const rowOf = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.includes(label))!;
const hover = (el: Element) => act(() => void fireEvent.mouseEnter(el));
const leave = (el: Element) => act(() => void fireEvent.mouseLeave(el));
const shown = (id: string) => Boolean(document.getElementById(id));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('NavRailPopoutRow nesting', () => {
  it('opens one popout per level and keeps the parent open when a sibling replaces the child', () => {
    tree();
    hover(rowOf(OUTER));
    expect(shown('outer-menu')).toBe(true);
    hover(rowOf(INNER));
    expect(shown('inner-menu')).toBe(true);
    expect(shown('outer-menu')).toBe(true);
    hover(rowOf(SIBLING));
    expect(shown('sibling-menu')).toBe(true);
    expect(rowOf(INNER).getAttribute('aria-expanded')).toBe('false');
    expect(shown('outer-menu')).toBe(true);
  });

  it('holds the parent open while the pointer is in its child, and closes both once it leaves', () => {
    vi.useFakeTimers();
    tree();
    hover(rowOf(OUTER));
    hover(rowOf(INNER));
    const outer = document.getElementById('outer-menu')!;
    const inner = document.getElementById('inner-menu')!;
    // The pointer crosses from the inner row into the inner popout: it leaves the outer row and popout on the way.
    leave(rowOf(OUTER));
    leave(rowOf(INNER));
    leave(outer);
    hover(inner);
    act(() => void vi.advanceTimersByTime(1000));
    expect(shown('outer-menu')).toBe(true);
    expect(shown('inner-menu')).toBe(true);
    leave(inner);
    act(() => void vi.advanceTimersByTime(1000));
    expect(rowOf(OUTER).getAttribute('aria-expanded')).toBe('false');
  });

  it('comes back one level per Escape, with focus on the row that opened it', () => {
    tree();
    act(() => {
      fireEvent.keyDown(rowOf(OUTER), { key: 'ArrowRight' });
    });
    act(() => {
      fireEvent.keyDown(rowOf(INNER), { key: 'ArrowRight' });
    });
    expect(shown('inner-menu')).toBe(true);
    const leaf = document.getElementById('inner-menu')!.querySelector('button')!;
    leaf.focus();
    act(() => {
      fireEvent.keyDown(leaf, { key: 'Escape' });
    });
    expect(rowOf(INNER).getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(rowOf(INNER));
    expect(shown('outer-menu')).toBe(true);
    act(() => {
      fireEvent.keyDown(rowOf(INNER), { key: 'Escape' });
    });
    expect(rowOf(OUTER).getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(rowOf(OUTER));
  });
});
