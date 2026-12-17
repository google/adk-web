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

// createListbox against plain DOM (dom project): roving and aria-activedescendant focus, filtering, selection.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { SDK_ANNOUNCER_ATTR } from '../../kernel/announce.ts';
import { ACC_SEARCH_MENU, createListbox, type ListData, type ListboxOptions } from '../listbox.ts';

type State = { active: string | null; value: string | string[] | null };

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const key = (k: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true, ...init });

function roving(labels: string[], options: Partial<ListboxOptions<State>> = {}, disabled: string[] = [], initial: State['value'] = null) {
  document.body.innerHTML = `<div role="listbox" id="list">${labels.map((l) => `<div role="option" data-key="${l}">${l}</div>`).join('')}</div><button id="after">after</button>`;
  const store = createStore<State>({ active: null, value: initial });
  const destroyers: (() => void)[] = [];
  const onValueChange = vi.fn();
  const listbox = createListbox<State>(
    { id: 'lb', store, onDestroy: (c) => destroyers.push(c), options: () => ({ onValueChange }) },
    { key: 'active', selection: { key: 'value' }, ...options },
  );
  const el = (k: string) => document.querySelector<HTMLElement>(`[data-key="${k}"]`) as HTMLElement;
  for (const l of labels) {
    listbox.bind(el(l), { key: l, props: { disabled: disabled.includes(l) } });
  }
  listbox.bindList(document.getElementById('list') as HTMLElement);
  const render = () => {
    for (const l of labels) {
      const attrs = listbox.optionAttrs(store.get(), { key: l, props: { disabled: disabled.includes(l) } });
      for (const [name, value] of Object.entries(attrs)) {
        if (value === undefined) el(l).removeAttribute(name);
        else el(l).setAttribute(name, String(value));
      }
    }
  };
  store.subscribe(render);
  render();
  const press = (k: string, init: KeyboardEventInit = {}) => {
    const event = key(k, init);
    const result = listbox.keydown(event, document.activeElement as HTMLElement);
    render();
    return { result, event };
  };
  return { store, listbox, el, press, render, onValueChange, destroy: () => destroyers.forEach((c) => c()) };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('createListbox, roving focus (a standalone listbox)', () => {
  it('gives one tab stop on the selected option, as APG listbox asks, and moves DOM focus with the arrows', async () => {
    const { el, press, store } = roving(['a', 'b', 'c'], {}, [], 'b');
    await flush();
    expect(el('b').getAttribute('tabindex')).toBe('0');
    expect(el('a').getAttribute('tabindex')).toBe('-1');
    el('b').focus();
    expect(press('ArrowDown').result).toEqual({ type: 'move', key: 'c', reason: 'list-navigation' });
    expect(document.activeElement).toBe(el('c'));
    expect(store.get().active).toBe('c');
    press('Home');
    expect(document.activeElement).toBe(el('a'));
    press('End');
    expect(document.activeElement).toBe(el('c'));
  });

  it('wraps by default and stops at the ends with loop off', async () => {
    const wrap = roving(['a', 'b']);
    await flush();
    wrap.el('b').focus();
    wrap.press('ArrowDown');
    expect(document.activeElement).toBe(wrap.el('a'));
    const stop = roving(['a', 'b'], { loop: () => false });
    await flush();
    stop.el('b').focus();
    stop.press('ArrowDown');
    expect(document.activeElement).toBe(stop.el('b'));
  });

  it('skips disabled options on the arrows and refuses to select them', async () => {
    const { el, press, store, listbox } = roving(['a', 'b', 'c'], {}, ['b']);
    await flush();
    el('a').focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(el('c'));
    expect(listbox.select('b')).toBe(false);
    expect(el('b').getAttribute('aria-disabled')).toBe('true');
    expect(store.get().value).toBeNull();
  });

  it('Space selects the focused option and calls onValueChange with an item-press reason (uncontrolled)', async () => {
    const { el, press, store, onValueChange } = roving(['a', 'b']);
    await flush();
    el('a').focus();
    expect(press(' ').result).toEqual({ type: 'select', key: 'a' });
    expect(store.get().value).toBe('a');
    expect(onValueChange).toHaveBeenCalledWith('a', expect.objectContaining({ reason: 'item-press' }));
    expect(el('a').getAttribute('aria-selected')).toBe('true');
    expect(el('b').getAttribute('aria-selected')).toBe('false');
  });

  it('reports but never writes a controlled value', async () => {
    document.body.innerHTML = '<div role="listbox"><div role="option" id="x">x</div></div>';
    const store = createStore<State>({ active: null, value: null });
    const onValueChange = vi.fn();
    const listbox = createListbox<State>(
      { id: 'c', store, onDestroy: () => {}, options: () => ({ onValueChange }), isControlled: (k) => k === 'value' },
      { key: 'active', selection: { key: 'value' } },
    );
    listbox.bind(document.getElementById('x') as HTMLElement, { key: 'x', props: {} });
    expect(listbox.select('x')).toBe(true);
    expect(onValueChange).toHaveBeenCalledWith('x', expect.anything());
    expect(store.get().value).toBeNull();
  });

  it('toggles in a multi-select listbox with Space, selects all with Ctrl+A, and marks aria-multiselectable', async () => {
    const { el, press, store, listbox } = roving(['a', 'b', 'c'], { selection: { key: 'value', multiple: () => true } }, ['c'], []);
    await flush();
    el('a').focus();
    press(' ');
    press('ArrowDown');
    press(' ');
    expect(store.get().value).toEqual(['a', 'b']);
    press(' ');
    expect(store.get().value).toEqual(['a']);
    press('a', { ctrlKey: true });
    expect(store.get().value).toEqual(['a', 'b']);
    expect(listbox.listAttrs(store.get())['aria-multiselectable']).toBe('true');
  });

  it('selection follows focus when asked (single select)', async () => {
    const { el, press, store } = roving(['a', 'b'], { selection: { key: 'value', followsFocus: () => true } });
    await flush();
    el('a').focus();
    press('ArrowDown');
    expect(store.get().value).toBe('b');
  });

  it('types ahead, and Space continues a query in progress instead of selecting', async () => {
    const { el, press, store } = roving(['New York', 'Newark', 'Boston']);
    await flush();
    el('Boston').focus();
    press('n');
    expect(document.activeElement).toBe(el('New York'));
    press('e');
    press('w');
    press(' ');
    expect(store.get().value).toBeNull();
    expect(document.activeElement).toBe(el('New York'));
  });

  it('pages ten options with PageDown and PageUp', async () => {
    const labels = Array.from({ length: 25 }, (_, i) => `o${i}`);
    const { el, press } = roving(labels);
    await flush();
    el('o0').focus();
    press('PageDown');
    expect(document.activeElement).toBe(el('o10'));
    press('PageUp');
    expect(document.activeElement).toBe(el('o0'));
  });

  it('swaps Left and Right in a horizontal listbox in RTL', async () => {
    const { el, press } = roving(['a', 'b', 'c'], { orientation: () => 'horizontal', loop: () => false });
    document.getElementById('list')?.setAttribute('dir', 'rtl');
    await flush();
    el('a').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(el('b'));
    press('ArrowRight');
    expect(document.activeElement).toBe(el('a'));
  });

  it('ignores keys while an IME composes (keyCode 229 included)', async () => {
    const { el, press } = roving(['a', 'b']);
    await flush();
    el('a').focus();
    expect(press('ArrowDown', { isComposing: true }).result).toBeUndefined();
    expect(press('ArrowDown', { keyCode: 229 } as KeyboardEventInit).result).toBeUndefined();
    expect(document.activeElement).toBe(el('a'));
  });

  it('reaches unrendered keys of a virtual list through createRovingFocus order + reveal', async () => {
    document.body.innerHTML = '<div role="listbox" id="list"></div>';
    const list = document.getElementById('list') as HTMLElement;
    const items: ListData = Array.from({ length: 100 }, (_, i) => `row${i}`);
    const store = createStore<State>({ active: null, value: null });
    const reveal = vi.fn();
    const listbox = createListbox<State>({ id: 'v', store, onDestroy: () => {} }, { key: 'active', items: () => items, reveal, loop: () => false });
    const mount = (k: string) => {
      const el = document.createElement('div');
      el.setAttribute('role', 'option');
      el.tabIndex = -1;
      el.textContent = k;
      list.append(el);
      return listbox.bind(el, { key: k, props: {} });
    };
    for (let i = 0; i < 5; i++) mount(`row${i}`);
    await flush();
    (list.children[4] as HTMLElement).focus();
    listbox.keydown(key('End'), list.children[4] as HTMLElement);
    expect(reveal).toHaveBeenCalledWith('row99');
    expect(store.get().active).toBe('row99');
    mount('row99');
    await flush();
    expect(document.activeElement?.textContent).toBe('row99');
  });

  it('leaves no listener after destroy', async () => {
    const { el, destroy, store, press } = roving(['a', 'b']);
    await flush();
    destroy();
    el('a').focus();
    press('ArrowDown');
    expect(store.get().active).toBe('a');
  });
});

describe('createListbox, aria-activedescendant (a combobox)', () => {
  const data: ListData = [
    { type: 'group', id: 'live', label: 'Live', items: [{ value: 'billing', label: 'Billing agent', keywords: ['invoices'] }, { value: 'resume', label: 'Résumé screener' }] },
    { type: 'separator' },
    { type: 'group', id: 'drafts', label: 'Drafts', items: [{ value: 'refunds', label: 'Refunds agent', disabled: true }, 'support'] },
  ];

  function combobox(options: Partial<ListboxOptions<State>> = {}) {
    document.body.innerHTML = '<input id="input" /><div role="listbox" id="lb-listbox"></div>';
    const input = document.getElementById('input') as HTMLInputElement;
    const store = createStore<State>({ active: null, value: null });
    let query = '';
    const listbox = createListbox<State>(
      { id: 'lb', store, onDestroy: () => {} },
      { key: 'active', focus: 'activedescendant', items: () => data, query: () => query, ...options },
    );
    const type = (text: string) => {
      query = text;
      input.value = text;
      listbox.update();
    };
    input.focus();
    const press = (k: string, init: KeyboardEventInit = {}) => listbox.keydown(key(k, init), input);
    return { input, store, listbox, type, press };
  }

  it('keeps DOM focus on the input and names the highlight with aria-activedescendant', () => {
    const { input, press, store, listbox } = combobox();
    press('ArrowDown');
    expect(document.activeElement).toBe(input);
    expect(store.get().active).toBe('billing');
    expect(listbox.inputAttrs(store.get(), { expanded: true })).toMatchObject({
      'aria-activedescendant': 'lb-option-billing',
      'aria-controls': 'lb-listbox',
      'aria-expanded': 'true',
      'aria-autocomplete': 'list',
    });
    expect(listbox.inputAttrs(store.get(), { expanded: false })['aria-activedescendant']).toBeUndefined();
  });

  it('skips disabled options, wraps, and leaves Home, End and letters to the field caret', () => {
    const { press, store } = combobox();
    press('ArrowUp');
    expect(store.get().active).toBe('support');
    press('ArrowUp');
    expect(store.get().active).toBe('resume');
    expect(press('Home')).toBeUndefined();
    expect(press('b')).toBeUndefined();
    expect(store.get().active).toBe('resume');
  });

  it('filters with case and accents folded, keeps matching groups, drops separators, and reads out the count', async () => {
    const { type, listbox } = combobox();
    type('resume');
    expect(listbox.entries().map((e) => e.key)).toEqual(['resume']);
    expect(listbox.visibleData()).toEqual([expect.objectContaining({ type: 'group', id: 'live', entries: [expect.objectContaining({ key: 'resume' })] })]);
    type('invoices');
    expect(listbox.entries().map((e) => e.key)).toEqual(['billing']);
    await flush();
    expect(document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`)?.textContent).toBe('1 result');
    type('zzz');
    await flush();
    expect(document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`)?.textContent).toBe('No results');
  });

  it('clears a highlight the query hid, so an empty list highlights nothing', () => {
    const { type, press, store, listbox } = combobox();
    press('ArrowDown');
    type('support');
    expect(store.get().active).toBeNull();
    expect(listbox.activeId(store.get())).toBeUndefined();
    expect(press('Enter')).toBeUndefined();
  });

  it('ranks by a scoring filter, best first, ties in data order', () => {
    const { type, listbox } = combobox({ filter: () => (item, q) => (item.label.toLowerCase().startsWith(q) ? 2 : item.label.toLowerCase().includes(q) ? 1 : 0) });
    type('r');
    expect(listbox.entries().map((e) => e.key)).toEqual(['resume', 'refunds', 'support']);
    expect(listbox.visibleData().every((row) => row.type === 'option')).toBe(true);
  });

  it('chooses with Enter, and the ACC search menu also chooses with Tab, ArrowRight at the caret end, and the first match', () => {
    const plain = combobox();
    plain.press('ArrowDown');
    expect(plain.press('Enter')).toEqual({ type: 'choose', key: 'billing', via: 'Enter' });
    const acc = combobox({ ...ACC_SEARCH_MENU });
    acc.type('sup');
    expect(acc.press('Enter')).toEqual({ type: 'choose', key: 'support', via: 'Enter' });
    acc.press('ArrowDown');
    expect(acc.press('Tab')).toEqual({ type: 'choose', key: 'support', via: 'Tab' });
    acc.input.setSelectionRange(1, 1);
    expect(acc.press('ArrowRight')).toBeUndefined();
    acc.input.setSelectionRange(3, 3);
    expect(acc.press('ArrowRight')).toEqual({ type: 'choose', key: 'support', via: 'ArrowRight' });
  });

  it('moves with Ctrl+N and Ctrl+P on Apple platforms, and to the ends with Cmd+arrows', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const { press, store } = combobox();
    press('n', { ctrlKey: true });
    expect(store.get().active).toBe('billing');
    press('ArrowDown', { metaKey: true });
    expect(store.get().active).toBe('support');
    press('p', { ctrlKey: true });
    expect(store.get().active).toBe('resume');
    platform.mockRestore();
  });

  it('auto-highlights the first match when asked, and runs onEnd at the last option', () => {
    const onEnd = vi.fn();
    const { type, store, press } = combobox({ autoHighlight: () => true, onEnd });
    type('agent');
    expect(store.get().active).toBe('billing');
    expect(onEnd).not.toHaveBeenCalled();
    type('');
    press('ArrowDown', { metaKey: true });
    expect(store.get().active).toBe('support');
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps focus in the input on an option press (pointerdown prevented) and highlights on pointer move without scrolling', () => {
    const { listbox, store } = combobox();
    const down = new MouseEvent('pointerdown', { cancelable: true });
    listbox.pointerdown(down);
    expect(down.defaultPrevented).toBe(true);
    listbox.pointermove('resume');
    expect(store.get().active).toBe('resume');
    listbox.pointermove('refunds');
    expect(store.get().active).toBe('resume');
  });

  it('scrolls the highlight into view inside the list only, never the page', () => {
    document.body.innerHTML = '<div role="listbox" id="list"><div role="option" id="a">a</div><div role="option" id="b">b</div></div>';
    const list = document.getElementById('list') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;
    list.getBoundingClientRect = () => ({ top: 0, bottom: 100, left: 0, right: 100 }) as DOMRect;
    b.getBoundingClientRect = () => ({ top: 120, bottom: 150, left: 0, right: 100 }) as DOMRect;
    const store = createStore<State>({ active: null, value: null });
    const listbox = createListbox<State>({ id: 's', store, onDestroy: () => {} }, { key: 'active', focus: 'activedescendant' });
    listbox.bindList(list);
    listbox.bind(document.getElementById('a') as HTMLElement, { key: 'a', props: {} });
    listbox.bind(b, { key: 'b', props: {} });
    const scrollIntoView = vi.fn();
    b.scrollIntoView = scrollIntoView;
    listbox.highlight('b');
    expect(list.scrollTop).toBe(50);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
