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

// createRovingFocus against plain DOM (dom project).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createRovingFocus, type RovingFocusOptions } from '../rovingFocus.ts';

type State = { stop: string | null };
type Meta = { disabled?: boolean; preferred?: boolean };

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(labels: string[], options: Partial<RovingFocusOptions<State, Meta>> = {}, metas: Record<string, Meta> = {}) {
  document.body.innerHTML = `<div id="group">${labels.map((label) => `<button tabindex="-1" data-key="${label}">${label}</button>`).join('')}</div><button id="after">after</button>`;
  const store = createStore<State>({ stop: null });
  const destroyers: (() => void)[] = [];
  const roving = createRovingFocus<State, Meta>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'stop',
      disabled: (item) => !!metas[item.key]?.disabled,
      preferred: (item) => !!metas[item.key]?.preferred,
      ...options,
    },
  );
  const el = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`) as HTMLElement;
  const unbind = new Map<string, () => void>();
  for (const label of labels) unbind.set(label, roving.bind(el(label), { key: label, props: metas[label] ?? {} }));
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const target = document.activeElement as HTMLElement;
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
    return { move: roving.keydown(event, target), event };
  };
  return { store, roving, el, press, unbind, destroy: () => destroyers.forEach((cleanup) => cleanup()) };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createRovingFocus', () => {
  it('gives the group one tab stop, on the preferred enabled item once items bind', async () => {
    const { store, roving } = setup(['a', 'b', 'c'], {}, { a: { disabled: true }, c: { preferred: true } });
    expect(roving.tabIndex(store.get(), { key: 'b', props: {} })).toBe(0);
    expect(roving.tabIndex(store.get(), { key: 'c', props: {} })).toBe(-1);
    await flush();
    expect(store.get().stop).toBe('c');
    expect(['a', 'b', 'c'].map((key) => roving.tabIndex(store.get(), { key, props: {} }))).toEqual([-1, -1, 0]);
  });

  it('moves with ArrowDown and ArrowUp, Home and End, and stops at the ends without loop', async () => {
    const { el, press } = setup(['a', 'b', 'c']);
    await flush();
    el('a').focus();
    expect(press('ArrowDown').move).toEqual({ key: 'b', from: 'a', shift: false, reason: 'list-navigation' });
    expect(document.activeElement).toBe(el('b'));
    press('End');
    expect(document.activeElement).toBe(el('c'));
    expect(press('ArrowDown').move?.key).toBe('c');
    press('Home');
    expect(document.activeElement).toBe(el('a'));
    press('ArrowUp');
    expect(document.activeElement).toBe(el('a'));
    expect(press('ArrowRight').move).toBeUndefined();
  });

  it('loops, and swaps Left and Right in a right-to-left horizontal group', async () => {
    const { el, press } = setup(['a', 'b', 'c'], { orientation: () => 'horizontal', loop: () => true });
    await flush();
    el('c').focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(el('a'));
    document.getElementById('group')?.setAttribute('dir', 'rtl');
    press('ArrowRight');
    expect(document.activeElement).toBe(el('c'));
    press('ArrowLeft');
    expect(document.activeElement).toBe(el('a'));
  });

  it('lets disabled items take focus by default, and skips them with skipDisabled', async () => {
    const metas = { b: { disabled: true } };
    const kept = setup(['a', 'b', 'c'], {}, metas);
    await flush();
    kept.el('a').focus();
    kept.press('ArrowDown');
    expect(document.activeElement).toBe(kept.el('b'));
    const skipping = setup(['a', 'b', 'c'], { skipDisabled: () => true }, metas);
    await flush();
    skipping.el('a').focus();
    skipping.press('ArrowDown');
    expect(document.activeElement).toBe(skipping.el('c'));
  });

  it('runs typeahead on printable keys, cycling a repeated letter, and leaves Space alone before a query', async () => {
    const { el, press } = setup(['Billing', 'Catalog', 'Checkout', 'Support'], { typeahead: true });
    await flush();
    el('Billing').focus();
    expect(press('c').move).toMatchObject({ key: 'Catalog', reason: 'typeahead' });
    press('c');
    expect(document.activeElement).toBe(el('Checkout'));
    press('ArrowDown');
    const space = press(' ');
    expect(space.move).toBeUndefined();
    expect(space.event.defaultPrevented).toBe(false);
  });

  it('ignores keys during IME composition and keys already handled', async () => {
    const { el, press } = setup(['a', 'b'], { typeahead: true });
    await flush();
    el('a').focus();
    expect(press('ArrowDown', { isComposing: true }).move).toBeUndefined();
    expect(press('b', { keyCode: 229 } as KeyboardEventInit).move).toBeUndefined();
    expect(document.activeElement).toBe(el('a'));
  });

  it('walks a virtual order, reveals an unrendered key and focuses it once it binds', async () => {
    const reveal = vi.fn();
    const order = ['a', 'b', 'c', 'd'];
    const { el, press, roving, store } = setup(['a', 'b'], { order: () => order, reveal });
    await flush();
    el('b').focus();
    press('ArrowDown');
    expect(reveal).toHaveBeenCalledWith('c');
    expect(store.get().stop).toBe('c');
    const c = document.createElement('button');
    c.tabIndex = -1;
    c.dataset.key = 'c';
    document.getElementById('group')?.append(c);
    roving.bind(c, { key: 'c', props: {} });
    await flush();
    expect(document.activeElement).toBe(c);
  });

  it('moves focus to the neighbor when the focused item is removed and does not come back', async () => {
    const { el, unbind } = setup(['a', 'b', 'c']);
    await flush();
    el('b').focus();
    const b = el('b');
    unbind.get('b')?.();
    b.remove();
    await flush();
    await flush();
    expect(document.activeElement).toBe(el('c'));
  });

  it('returns the stop to the preferred item when it does not remember', async () => {
    const metas: Record<string, Meta> = { a: { preferred: true } };
    const { el, store, roving } = setup(['a', 'b'], { remember: false }, metas);
    await flush();
    el('b').focus();
    expect(store.get().stop).toBe('b');
    // While b holds focus it keeps the stop (review XF-06: this test once called check() here and hid the defect).
    roving.check();
    expect(store.get().stop).toBe('b');
    (document.getElementById('after') as HTMLElement).focus();
    await flush();
    expect(store.get().stop).toBe('a');
  });
});
