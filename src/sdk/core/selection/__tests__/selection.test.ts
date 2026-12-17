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

// createSelection as pure logic over a store (unit project, node).
import { describe, expect, it, vi } from 'vitest';
import type { ChangeDetails } from '../../kernel/change.ts';
import { createStore } from '../../kernel/store.ts';
import {
  ACC_TABLE_SELECTION,
  createSelection,
  isAllSelected,
  isSameSelection,
  keysBetween,
  selectionCount,
  selectionIncludes,
  type SelectionOptions,
  type SelectionValue,
} from '../selection.ts';

type State = { value: SelectionValue };
type Callbacks = { value?: SelectionValue; onValueChange?: (value: SelectionValue, details: ChangeDetails) => void };

const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];

function setup(options: Partial<SelectionOptions<State>> = {}, callbacks: Callbacks = {}, initial: SelectionValue = []) {
  const store = createStore<State>({ value: initial });
  const destroyers: (() => void)[] = [];
  let order = [...KEYS];
  const cb = { ...callbacks };
  const selection = createSelection<State>(
    { store, onDestroy: (fn) => destroyers.push(fn), options: () => cb, isControlled: () => cb.value !== undefined },
    { key: 'value', order: () => order, multiple: () => true, ...options },
  );
  return {
    store,
    selection,
    cb,
    setOrder: (next: string[]) => {
      order = next;
    },
    keys: () => store.get().value as readonly string[],
    destroy: () => destroyers.splice(0).forEach((fn) => fn()),
  };
}

const press = { reason: 'item-press' } as const;
const key = (init: Partial<KeyboardEvent> & { key: string }) => {
  let prevented = false;
  return {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault() {
      prevented = true;
    },
    ...init,
  } as unknown as KeyboardEvent;
};

describe('createSelection: choosing and toggling', () => {
  it('chooses one item, toggles in multiple mode, and keeps pick order', () => {
    const { selection, keys } = setup();
    selection.choose('c', press);
    expect(keys()).toEqual(['c']);
    selection.toggle('a', press);
    selection.toggle('e', press);
    expect(keys()).toEqual(['c', 'a', 'e']);
    selection.toggle('a', press);
    expect(keys()).toEqual(['c', 'e']);
    expect(selection.isSelected('e')).toBe(true);
    expect(selection.count()).toBe(2);
  });

  it('in single mode toggle selects or clears, and extend and toggleAll choose', () => {
    const { selection, keys } = setup({ multiple: () => false });
    selection.toggle('b', press);
    expect(keys()).toEqual(['b']);
    selection.toggle('d', press);
    expect(keys()).toEqual(['d']);
    selection.toggle('d', press);
    expect(keys()).toEqual([]);
    selection.extend('e', press);
    expect(keys()).toEqual(['e']);
    expect(selection.toggleAll(press)).toBe(false);
    expect(keys()).toEqual(['e']);
  });

  it('skips items that are not selectable (disabled rows) in choose, toggle, ranges and select all', () => {
    const { selection, keys } = setup({ selectable: (k) => k !== 'c' });
    expect(selection.choose('c', press)).toBe(false);
    selection.choose('a', press);
    selection.extend('e', { ...press });
    expect(keys()).toEqual(['a', 'b', 'd', 'e']);
    selection.clear(press);
    selection.toggleAll(press);
    expect(keys()).toEqual(['a', 'b', 'd', 'e', 'f']);
    expect(selection.allState()).toBe(true);
  });

  it('refuses every change while disabled (a bulk run in progress), Escape included', () => {
    let busy = false;
    const { selection, keys } = setup({ disabled: () => busy });
    selection.toggle('a', press);
    busy = true;
    expect(selection.toggle('b', press)).toBe(false);
    expect(selection.clear(press)).toBe(false);
    expect(selection.keydown(key({ key: 'Escape' }))).toBeUndefined();
    expect(keys()).toEqual(['a']);
  });
});

describe('createSelection: ranges', () => {
  it('Shift range replaces the last range, not its base (file-manager rules)', () => {
    const { selection, keys } = setup();
    selection.toggle('a', press);
    selection.toggle('c', press); // anchor c, base [a, c]
    selection.extend('e', press);
    expect(keys()).toEqual(['a', 'c', 'd', 'e']);
    selection.extend('b', press);
    expect(keys()).toEqual(['a', 'c', 'b']);
    expect(selection.anchor()).toBe('c');
  });

  it('starts a range at `from` without an anchor, and additive: false drops the base', () => {
    const { selection, keys } = setup();
    selection.extend('d', { ...press, from: 'b' });
    expect(keys()).toEqual(['b', 'c', 'd']);
    selection.toggle('f', press);
    selection.extend('d', { ...press, additive: false });
    expect(keys()).toEqual(['d', 'e', 'f']);
  });

  it('setAnchor moves the range start without selecting (arrows in a checkbox table)', () => {
    const { selection, keys } = setup();
    selection.toggle('a', press);
    selection.setAnchor('d');
    expect(keys()).toEqual(['a']);
    selection.extend('f', press);
    expect(keys()).toEqual(['a', 'd', 'e', 'f']);
    selection.setAnchor(null);
    expect(selection.anchor()).toBeNull();
  });

  it('extends a range with Shift+click across a group boundary in a grouped listbox', () => {
    // Two groups (Retail: a, b, c; Finance: d, e, f); group headers are not in order, so the range runs straight through.
    const { selection, keys } = setup();
    selection.choose('b', press);
    selection.extend('e', press);
    expect(keys()).toEqual(['b', 'c', 'd', 'e']);
  });

  it('keeps the Shift anchor when the list is filtered and the anchor row is hidden, then restores it', () => {
    const { selection, keys, setOrder } = setup();
    selection.choose('b', press);
    setOrder(['a', 'c', 'd', 'e', 'f'].filter((k) => k !== 'c')); // a filter hides b and c
    selection.extend('e', { ...press, from: 'd' }); // ranges from the focused row while b is hidden
    expect(keys()).toEqual(['b', 'd', 'e']);
    expect(selection.anchor()).toBe('b');
    setOrder([...KEYS]); // filter cleared: b shows again
    selection.extend('d', press);
    expect(keys()).toEqual(['b', 'c', 'd']);
  });

  it('a value set from outside starts ranges over; its own value coming back reordered keeps the anchor', () => {
    const { selection, store } = setup();
    selection.choose('b', press);
    selection.toggle('d', press);
    store.set({ value: ['d', 'b'] }); // the same keys, reordered by an owner
    expect(selection.anchor()).toBe('d');
    store.set({ value: ['f'] }); // a different selection from outside
    expect(selection.anchor()).toBeNull();
  });

  it('a refused change moves no anchor', () => {
    const { selection, cb } = setup();
    cb.onValueChange = (_value, details) => details.cancel();
    selection.choose('c', press);
    expect(selection.anchor()).toBeNull();
  });
});

describe('createSelection: select all, header checkbox, prune', () => {
  it('toggleAll selects every selectable key, then clears them (Ctrl+A twice), leaving unselectable picks alone', () => {
    const { selection, keys } = setup({ selectable: (k) => k !== 'a' }, {}, ['a']);
    selection.toggleAll(press);
    expect(keys()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    selection.toggleAll(press);
    expect(keys()).toEqual(['a']);
  });

  it('header checkbox over the rows shown: allState is mixed, and setAll keeps picks the filter hides', () => {
    const { selection, keys } = setup();
    selection.toggle('a', press);
    selection.toggle('f', press);
    const shown = ['a', 'b', 'c'];
    expect(selection.allState(shown)).toBe('mixed');
    selection.setAll(shown, true, press);
    expect(selection.allState(shown)).toBe(true);
    expect(keys()).toEqual(['a', 'f', 'b', 'c']);
    selection.setAll(shown, false, press);
    expect(keys()).toEqual(['f']);
    expect(selection.allState(shown)).toBe(false);
    expect(selection.hiddenCount(shown)).toBe(1);
  });

  it('select-all on a 100k-row virtualized list reports "all except these N" without materializing keys', () => {
    const rendered = Array.from({ length: 40 }, (_, i) => `row-${i}`);
    const store = createStore<State>({ value: [] });
    const s = createSelection<State>(
      { store, onDestroy: () => {} },
      { key: 'value', order: () => rendered, multiple: () => true, selectAll: 'virtual', total: () => 100_000 },
    );
    s.selectAll({ reason: 'select-all' });
    const value = store.get().value;
    expect(isAllSelected(value)).toBe(true);
    expect(Array.isArray(value)).toBe(false);
    expect(s.count()).toBe(100_000);
    s.toggle('row-3', press);
    s.toggle('row-7', press);
    expect(store.get().value).toEqual({ all: true, except: ['row-3', 'row-7'] });
    expect(s.count()).toBe(99_998);
    expect(s.isSelected('row-50000')).toBe(true);
    expect(s.isSelected('row-3')).toBe(false);
    expect(s.allState()).toBe('mixed');
    s.toggle('row-3', press);
    expect(store.get().value).toEqual({ all: true, except: ['row-7'] });
  });

  it('prune drops picks whose rows left the data, never reads out, and keeps the anchor', () => {
    const { selection, keys } = setup({ announce: true });
    selection.toggle('a', press);
    selection.toggle('c', press);
    expect(selection.prune(['b', 'c'])).toBe(true);
    expect(keys()).toEqual(['c']);
    expect(selection.anchor()).toBe('c');
    expect(selection.prune(['b', 'c'])).toBe(false);
  });

  it('firstSelected follows list order, for focus after a keyboard clear', () => {
    const { selection } = setup();
    selection.toggle('e', press);
    selection.toggle('b', press);
    expect(selection.firstSelected()).toBe('b');
    selection.clear(press);
    expect(selection.firstSelected()).toBeNull();
  });
});

describe('createSelection: controlled and uncontrolled', () => {
  it('uncontrolled: writes and reports each change through on<Key>Change with reason and source', () => {
    const onValueChange = vi.fn();
    const { selection, keys } = setup({}, { onValueChange });
    selection.toggle('b', press);
    expect(keys()).toEqual(['b']);
    expect(onValueChange).toHaveBeenCalledWith(['b'], expect.objectContaining({ reason: 'item-press', source: 'programmatic' }));
  });

  it('controlled: reports the request and leaves state to the owner', () => {
    const onValueChange = vi.fn();
    const { selection, keys } = setup({}, { value: [], onValueChange });
    selection.toggle('b', press);
    expect(onValueChange).toHaveBeenCalledWith(['b'], expect.anything());
    expect(keys()).toEqual([]);
  });

  it('picking the already-selected item reports a change event with reason `same`', () => {
    const onValueChange = vi.fn();
    const { selection, store } = setup({ multiple: () => false }, { onValueChange });
    selection.choose('c', press);
    const before = store.get().value;
    onValueChange.mockClear();
    expect(selection.press('c', undefined)).toBe('same');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe(before);
    expect(onValueChange.mock.calls[0]?.[1]).toMatchObject({ reason: 'same' });
    expect(store.get().value).toBe(before);
  });

  it('reportSame: false keeps a same pick silent', () => {
    const onValueChange = vi.fn();
    const { selection } = setup({ reportSame: false }, { onValueChange });
    selection.choose('c', press);
    onValueChange.mockClear();
    expect(selection.choose('c', press)).toBe(false);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a custom set receives every request, so a primitive passes its own change', () => {
    const set = vi.fn(() => true);
    const { selection } = setup({ set });
    selection.toggle('a', press);
    expect(set).toHaveBeenCalledWith(['a'], press);
  });
});

describe('createSelection: press and keys', () => {
  it('press in replace mode: plain chooses, Ctrl or Command toggles, Shift extends', () => {
    const { selection, keys } = setup();
    expect(selection.press('b', { shiftKey: false } as unknown as Event)).toBe('choose');
    expect(selection.press('d', { metaKey: true } as unknown as Event)).toBe('toggle');
    expect(selection.press('f', { shiftKey: true } as unknown as Event)).toBe('extend');
    expect(keys()).toEqual(['b', 'd', 'e', 'f']);
  });

  it('press in toggle mode (ACC table checkbox column): plain toggles, Shift ranges from the last box', () => {
    const { selection, keys } = setup({ ...ACC_TABLE_SELECTION });
    selection.press('a', {} as Event);
    selection.press('c', {} as Event);
    selection.press('e', { shiftKey: true } as unknown as Event);
    expect(keys()).toEqual(['a', 'c', 'd', 'e']);
    selection.press('c', {} as Event);
    expect(keys()).toEqual(['a', 'd', 'e']);
  });

  it('Escape clears; Ctrl+A and Command+A select all, then clear; handled keys are prevented', () => {
    const { selection, keys } = setup();
    const all = key({ key: 'a', metaKey: true });
    expect(selection.keydown(all)).toBe('select-all');
    expect(all.defaultPrevented).toBe(true);
    expect(keys()).toEqual(KEYS);
    const esc = key({ key: 'Escape' });
    expect(selection.keydown(esc)).toBe('clear');
    expect(esc.defaultPrevented).toBe(true);
    expect(keys()).toEqual([]);
    expect(selection.keydown(key({ key: 'Escape' }))).toBeUndefined(); // nothing to clear: Escape stays free
  });

  it('ignores keys while an IME composes, and keys already handled', () => {
    const { selection, keys } = setup({}, {}, ['a']);
    expect(selection.keydown(key({ key: 'Escape', isComposing: true }))).toBeUndefined();
    expect(selection.keydown(key({ key: 'Escape', keyCode: 229 }))).toBeUndefined();
    const handled = key({ key: 'Escape' });
    handled.preventDefault();
    expect(selection.keydown(handled)).toBeUndefined();
    expect(keys()).toEqual(['a']);
  });

  it('clearOnEscape: false leaves Escape to the page', () => {
    const { selection } = setup({ clearOnEscape: false }, {}, ['a']);
    expect(selection.keydown(key({ key: 'Escape' }))).toBeUndefined();
  });

  it('itemAttrs and selectedIn are pure functions of state', () => {
    const { selection } = setup();
    expect(selection.itemAttrs({ value: ['b'] }, 'b')).toEqual({ 'aria-selected': 'true', 'data-selected': '' });
    expect(selection.itemAttrs({ value: ['b'] }, 'c')).toEqual({ 'aria-selected': 'false', 'data-selected': undefined });
    expect(selection.selectedIn({ value: { all: true, except: ['c'] } }, 'd')).toBe(true);
  });

  it('cleanup: destroy unsubscribes from the store', () => {
    const { selection, store, destroy } = setup();
    selection.choose('a', press);
    destroy();
    store.set({ value: ['z'] });
    expect(selection.anchor()).toBe('a'); // no subscriber reset it
  });
});

describe('selection helpers', () => {
  it('keysBetween runs both ways and is empty for a missing key', () => {
    expect(keysBetween(KEYS, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(keysBetween(KEYS, 'a', 'zz')).toEqual([]);
  });

  it('counts, membership and sameness over both value forms', () => {
    expect(selectionCount(['a', 'b'])).toBe(2);
    expect(selectionCount({ all: true, except: ['a'] }, 10)).toBe(9);
    expect(selectionIncludes({ all: true, except: ['a'] }, 'a')).toBe(false);
    expect(isSameSelection(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(isSameSelection(['a'], { all: true, except: [] })).toBe(false);
  });
});

describe('createSelection: review wave 1 (B2)', () => {
  it('B2: Ctrl+A twice on a virtual Select all clears every row, loaded or not', () => {
    const loaded = Array.from({ length: 50 }, (_, i) => `r${i}`);
    const store = createStore<State>({ value: [] });
    const s = createSelection<State>(
      { store, onDestroy: () => {} },
      { key: 'value', order: () => loaded, multiple: () => true, selectAll: 'virtual', total: () => 1000 },
    );
    s.keydown(key({ key: 'a', ctrlKey: true }));
    expect(s.count()).toBe(1000);
    s.keydown(key({ key: 'a', ctrlKey: true }));
    expect(s.count()).toBe(0);
    expect(store.get().value).toEqual([]);
    expect(s.allState()).toBe(false);
  });

  it('B2: the header checkbox over shown rows still turns off only the rows it shows', () => {
    const loaded = ['r0', 'r1', 'r2'];
    const store = createStore<State>({ value: [] });
    const s = createSelection<State>(
      { store, onDestroy: () => {} },
      { key: 'value', order: () => loaded, multiple: () => true, selectAll: 'virtual', total: () => 10 },
    );
    s.selectAll({ reason: 'select-all' });
    s.setAll(['r0', 'r1'], false, { reason: 'select-all' });
    expect(store.get().value).toEqual({ all: true, except: ['r0', 'r1'] });
    expect(s.count()).toBe(8);
  });
});
