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

// Focus hardening: roving removal recovery on createFocusRecovery with recover(fromIndex), Alt chords in move,
// and grid focus that follows the focused row.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createGridFocus, type GridCell, type GridMoveDetails } from '../gridFocus.ts';
import { createRovingFocus, type RovingFocusOptions } from '../rovingFocus.ts';

type Stop = { stop: string | null };
const task = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
});

function roving(labels: string[], options: Partial<RovingFocusOptions<Stop>> = {}) {
  document.body.innerHTML = `<div id="group">${labels.map((label) => `<button tabindex="-1" data-key="${label}">${label}</button>`).join('')}</div>`;
  const store = createStore<Stop>({ stop: null });
  const destroyers: (() => void)[] = [];
  const group = createRovingFocus<Stop>({ store, onDestroy: (cleanup) => destroyers.push(cleanup) }, { key: 'stop', ...options });
  const el = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`) as HTMLElement;
  const unbind = new Map<string, () => void>();
  for (const label of labels) unbind.set(label, group.bind(el(label), { key: label, props: undefined }));
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
    return group.keydown(event, document.activeElement as HTMLElement);
  };
  return { store, group, el, unbind, press, destroy: () => destroyers.forEach((cleanup) => cleanup()) };
}

describe('roving removal recovery on createFocusRecovery', () => {
  it('a focused item removed before its unbind (focus already on the page) hands focus to the item now at its place', async () => {
    const { el, unbind, store } = roving(['a', 'b', 'c']);
    await task();
    el('b').focus();
    el('b').remove();
    expect(document.activeElement).toBe(document.body);
    unbind.get('b')!();
    await task();
    expect(document.activeElement).toBe(el('c'));
    expect(store.get().stop).toBe('c');
  });

  it('the last item removed hands focus to the one before it', async () => {
    const { el, unbind } = roving(['a', 'b', 'c']);
    await task();
    el('c').focus();
    el('c').remove();
    unbind.get('c')!();
    await task();
    expect(document.activeElement).toBe(el('b'));
  });

  it('never takes focus from an element that took it meanwhile', async () => {
    const { el, unbind } = roving(['a', 'b']);
    document.body.insertAdjacentHTML('beforeend', '<button id="elsewhere">elsewhere</button>');
    await task();
    el('a').focus();
    el('a').remove();
    unbind.get('a')!();
    (document.getElementById('elsewhere') as HTMLElement).focus();
    await task();
    expect(document.activeElement?.id).toBe('elsewhere');
  });

  it('recovery.container is the last resort when no item is left', async () => {
    const container = () => document.getElementById('group');
    const { el, unbind } = roving(['a'], { recovery: { container } });
    await task();
    el('a').focus();
    el('a').remove();
    unbind.get('a')!();
    await task();
    expect(document.activeElement?.id).toBe('group');
  });
});

describe('recover(fromIndex)', () => {
  it('focuses the item now at the index, clamped to the last, when focus fell to the page', async () => {
    const { el, group, store } = roving(['a', 'b', 'c']);
    await task();
    expect(group.recover(1)).toBe(true);
    expect(document.activeElement).toBe(el('b'));
    expect(store.get().stop).toBe('b');
    (document.activeElement as HTMLElement).blur();
    expect(group.recover(9)).toBe(true);
    expect(document.activeElement).toBe(el('c'));
  });

  it('never takes focus from an element that holds it', async () => {
    const { el, group } = roving(['a', 'b']);
    await task();
    el('a').focus();
    expect(group.recover(1)).toBe(false);
    expect(document.activeElement).toBe(el('a'));
  });
});

describe('Alt chords in move', () => {
  it('leaves Alt chords alone by default, and hands them to move when altChords is on', async () => {
    const move = vi.fn((event: KeyboardEvent) => (event.altKey && event.key === 'ArrowDown' ? 'c' : undefined));
    const off = roving(['a', 'b', 'c'], { move });
    await task();
    off.el('a').focus();
    expect(off.press('ArrowDown', { altKey: true })).toBeUndefined();
    expect(move).not.toHaveBeenCalled();
    off.destroy();

    const on = roving(['a', 'b', 'c'], { move, altChords: () => true });
    await task();
    on.el('a').focus();
    expect(on.press('ArrowDown', { altKey: true })?.key).toBe('c');
    expect(document.activeElement).toBe(on.el('c'));
  });

  it('the built-in arrows and typeahead still ignore Alt chords when altChords is on', async () => {
    const { el, press } = roving(['apple', 'banana'], { altChords: () => true, typeahead: true });
    await task();
    el('apple').focus();
    expect(press('ArrowDown', { altKey: true })).toBeUndefined();
    expect(press('b', { altKey: true })).toBeUndefined();
    expect(document.activeElement).toBe(el('apple'));
  });
});

describe('grid focus follows the focused row (K5, K9)', () => {
  type Active = { active: GridCell | null };
  function keyedGrid(ids: string[], extra = 0) {
    let rows = [...ids];
    document.body.innerHTML = '<div role="grid" id="grid"></div>';
    const root = document.getElementById('grid') as HTMLElement;
    const store = createStore<Active>({ active: null });
    const onMove = vi.fn<(cell: GridCell, details: GridMoveDetails) => void>();
    // `extra` rows exist in the count but never render (a virtual window that refused to show them).
    const grid = createGridFocus<Active>({ store, onDestroy: () => {} }, { key: 'active', rows: () => rows.length + extra, cols: () => 1, onMove });
    const cells = new Map<string, { el: HTMLElement; unbind: () => void }>();
    const render = () => {
      // React's order: the ref cleanup runs, then the element leaves. Kept rows never move (moving drops focus).
      for (const [id, entry] of cells) {
        if (rows.includes(id)) continue;
        entry.unbind();
        entry.el.remove();
        cells.delete(id);
      }
      rows.forEach((id, index) => {
        if (cells.has(id)) return;
        const el = document.createElement('div');
        el.setAttribute('role', 'gridcell');
        el.dataset.key = id;
        el.tabIndex = -1;
        el.innerHTML = `${id} <button data-control="${id}">act</button>`;
        const next = rows.slice(index + 1).map((other) => cells.get(other)?.el).find(Boolean) ?? null;
        root.insertBefore(el, next);
        const key = id;
        cells.set(id, { el, unbind: grid.bind(el, () => ({ row: rows.indexOf(key), col: 0 })) });
      });
    };
    render();
    return {
      store,
      grid,
      onMove,
      cell: (id: string) => cells.get(id)?.el as HTMLElement,
      setRows(next: string[]) {
        rows = next;
        render();
        grid.check();
      },
    };
  }

  it('a row added above the focused row keeps the active cell on the focused row', () => {
    const g = keyedGrid(['a', 'b', 'c']);
    g.cell('b').focus();
    expect(g.store.get().active).toEqual({ row: 1, col: 0 });
    g.setRows(['new', 'a', 'b', 'c']);
    expect(g.store.get().active).toEqual({ row: 2, col: 0 });
    expect(g.grid.tabIndex(g.store.get(), { row: 2, col: 0 })).toBe(0);
    expect(g.onMove.mock.calls.at(-1)?.[1].reason).toBe('recovery');
  });

  it('focus on a control inside another row moves the tab stop to that row', () => {
    const g = keyedGrid(['a', 'b', 'c']);
    g.cell('a').focus();
    (g.cell('c').querySelector('button') as HTMLElement).focus();
    expect(g.store.get().active).toEqual({ row: 2, col: 0 });
  });

  it('a move to a cell that never renders stops blocking removal recovery after a while', async () => {
    vi.useFakeTimers();
    try {
      const g = keyedGrid(['a', 'b', 'c'], 1);
      g.cell('b').focus();
      g.grid.focus({ row: 3, col: 0 }); // never binds
      vi.advanceTimersByTime(1100);
      g.cell('b').focus();
      g.setRows(['a', 'c']);
      vi.advanceTimersByTime(10);
      expect((document.activeElement as HTMLElement).dataset.key).toBe('c');
    } finally {
      vi.useRealTimers();
    }
  });
});
