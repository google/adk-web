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

// definePrimitive against plain DOM (dom project): validation, part attributes, press, keyed ids, page order, live
// attributes, controlled options, render subscription and cleanup. Also sourceOf and isFocusFromKeyboard.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announce, prepareAnnouncements } from '../announce.ts';
import { setSdkStrict } from '../dev.ts';
import { elements } from '../elements.ts';
import { isFocusFromKeyboard, resetInputTracking, sourceOf, trackInput } from '../inputSource.ts';
import { definePrimitive, propsOf } from '../primitive.ts';

type Options = { open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; onPick?: (key: string) => void };

const picker = definePrimitive({
  name: 'picker',
  state: (options: Options) => ({ open: options.open ?? options.defaultOpen ?? false, hovered: null as string | null }),
  sync: (options) => (options.open === undefined ? {} : { open: options.open }),
  live: ['hovered'],
  api: (context) => ({
    pick: (key: string) => context.options().onPick?.(key),
    hover: (key: string | null) => context.store.set({ hovered: key }),
    keys: () => elements(context, 'option').map((part) => part.key),
  }),
  parts: (part) => ({
    root: part({ attrs: (state) => ({ 'data-state': state.open ? 'open' : 'closed' }) }),
    option: part({
      props: propsOf<{ label: string }>(),
      role: 'option',
      focus: 'roving',
      press: ({ api, key }) => api.pick(key),
      attrs: (_state, { id }) => ({ id, tabindex: -1 }),
      live: (state, { key }) => ({ 'data-hovered': state.hovered === key ? '' : undefined }),
    }),
  }),
});

const mount = (html: string) => {
  // Bound options take focus through a tabindex, as `focus: 'roving'` requires.
  html = html.replace(/<div id="([abc])"><\/div>/g, '<div id="$1" tabindex="-1"></div>');
  document.body.innerHTML = html;
  return document.body;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('definePrimitive', () => {
  it('rejects a part whose role duty is missing, a role in attrs, and keys without a keydown', () => {
    const define = (parts: never) => () => definePrimitive({ name: 'broken', state: () => ({}), api: () => ({}), parts: () => parts });
    expect(define({ item: { role: 'menuitem', press: () => {} } } as never)).toThrow(/needs `focus`/);
    expect(define({ item: { role: 'option', focus: 'roving' } } as never)).toThrow(/needs `press`/);
    expect(define({ list: { role: 'listbox', keys: ['ArrowUp'] } } as never)).toThrow(/no `on.keydown`/);
    expect(() => definePrimitive({ name: 'Not Kebab', state: () => ({}), api: () => ({}), parts: () => ({}) })).toThrow(/kebab/);
  });

  it('warns (throws in strict mode) when attrs carry a role', () => {
    const roleInAttrs = definePrimitive({ name: 'role-in-attrs', state: () => ({}), api: () => ({}), parts: (part) => ({ root: part({ attrs: () => ({ role: 'list' }) }) }) });
    setSdkStrict(true);
    try {
      expect(() => roleInAttrs.create({}).part('root')).toThrow(/not in `attrs`/);
    } finally {
      setSdkStrict(false);
    }
  });

  it('writes the role, the part attribute and stable, escaped ids', () => {
    const instance = picker.create({}, { id: 'p1' });
    const root = instance.part('root');
    expect(root.attrs).toMatchObject({ 'data-sdk-part': 'picker', 'data-state': 'closed' });
    const option = instance.part('option', { key: 'a b', props: { label: 'A' } });
    expect(option.attrs).toMatchObject({ role: 'option', 'data-sdk-part': 'picker-option', id: 'p1-option-a_20_b', tabindex: -1 });
  });

  it('presses on click, and on Enter and Space for an element the browser does not activate', () => {
    const onPick = vi.fn();
    const instance = picker.create({ onPick });
    const host = mount('<div tabindex="-1" id="o"></div><button id="b"></button>');
    const div = host.querySelector<HTMLElement>('#o') as HTMLElement;
    const button = host.querySelector<HTMLElement>('#b') as HTMLElement;
    const { handlers } = instance.part('option', { key: 'x' });
    handlers.click?.(new MouseEvent('click', { cancelable: true }), div);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    Object.defineProperty(enter, 'target', { value: div });
    handlers.keydown?.(enter, div);
    const spaceDown = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
    Object.defineProperty(spaceDown, 'target', { value: div });
    handlers.keydown?.(spaceDown, div);
    expect(spaceDown.defaultPrevented).toBe(true);
    const spaceUp = new KeyboardEvent('keyup', { key: ' ', cancelable: true });
    Object.defineProperty(spaceUp, 'target', { value: div });
    handlers.keyup?.(spaceUp, div);
    expect(onPick).toHaveBeenCalledTimes(3);
    const nativeEnter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    Object.defineProperty(nativeEnter, 'target', { value: button });
    handlers.keydown?.(nativeEnter, button);
    expect(onPick).toHaveBeenCalledTimes(3);
    const prevented = new MouseEvent('click', { cancelable: true });
    prevented.preventDefault();
    handlers.click?.(prevented, div);
    expect(onPick).toHaveBeenCalledTimes(3);
  });

  it('skips key handlers during IME composition', () => {
    const onPick = vi.fn();
    const instance = picker.create({ onPick });
    const div = mount('<div tabindex="-1"></div>').firstElementChild as HTMLElement;
    const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, cancelable: true });
    Object.defineProperty(composing, 'target', { value: div });
    instance.part('option', { key: 'x' }).handlers.keydown?.(composing, div);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('lists bound parts in page order and writes live attributes without a render', () => {
    const instance = picker.create({});
    const host = mount('<div id="c"></div><div id="a"></div><div id="b"></div>');
    const [c, a, b] = ['c', 'a', 'b'].map((id) => host.querySelector<HTMLElement>(`#${id}`) as HTMLElement);
    const renders = vi.fn();
    instance.subscribe(renders);
    const unbind = [instance.bindPart('option', 'b', b as HTMLElement), instance.bindPart('option', 'c', c as HTMLElement), instance.bindPart('option', 'a', a as HTMLElement)];
    expect(instance.api.keys()).toEqual(['c', 'a', 'b']);
    instance.api.hover('a');
    expect(a?.hasAttribute('data-hovered')).toBe(true);
    instance.api.hover('b');
    expect(a?.hasAttribute('data-hovered')).toBe(false);
    expect(b?.hasAttribute('data-hovered')).toBe(true);
    expect(renders).not.toHaveBeenCalled();
    unbind.forEach((cleanup) => cleanup());
    expect(instance.api.keys()).toEqual([]);
  });

  it('previews a controlled value for the render, then syncs it on setOptions', () => {
    const instance = picker.create({ open: false });
    const renders = vi.fn();
    instance.subscribe(renders);
    instance.preview({ open: true });
    expect(instance.view().open).toBe(true);
    expect(instance.store.get().open).toBe(false);
    instance.setOptions({ open: true });
    expect(instance.store.get().open).toBe(true);
    expect(renders).toHaveBeenCalledTimes(1);
  });

  it('runs onDestroy cleanups in reverse order', () => {
    const order: string[] = [];
    const tracked = definePrimitive({
      name: 'tracked',
      state: () => ({}),
      api: (context) => {
        context.onDestroy(() => order.push('first'));
        context.onDestroy(() => order.push('second'));
        return {};
      },
      parts: () => ({}),
    });
    tracked.create({}).destroy();
    expect(order).toEqual(['second', 'first']);
  });
});

describe('sourceOf and isFocusFromKeyboard', () => {
  it('tells keyboard, pointer, virtual and programmatic input apart', () => {
    trackInput();
    resetInputTracking();
    expect(sourceOf()).toBe('programmatic');
    expect(sourceOf(new KeyboardEvent('keydown', { key: 'a' }))).toBe('keyboard');
    expect(sourceOf(new MouseEvent('click', { detail: 0 }))).toBe('virtual');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(isFocusFromKeyboard()).toBe(true);
    expect(sourceOf(new MouseEvent('click', { detail: 0 }))).toBe('keyboard');
    expect(sourceOf(new MouseEvent('click', { detail: 1 }))).toBe('mouse');
    expect(sourceOf({ nativeEvent: new KeyboardEvent('keydown', { key: 'x' }) })).toBe('keyboard');
  });
});

describe('announce', () => {
  it('prepares two hidden live regions and reads a repeated message again', async () => {
    prepareAnnouncements();
    const polite = document.querySelector('[data-sdk-announcer="polite"]') as HTMLElement;
    expect(polite.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('[data-sdk-announcer="assertive"]')?.getAttribute('role')).toBe('alert');
    announce('Moved to position 2 of 3');
    const first = polite.firstElementChild;
    expect(polite.textContent).toBe('Moved to position 2 of 3');
    announce('Moved to position 2 of 3');
    // A new node: the same text is an addition again, so it is read again.
    expect(polite.firstElementChild).not.toBe(first);
    expect(polite.textContent).toBe('Moved to position 2 of 3');
  });

  it('announcements use the page language', async () => {
    document.documentElement.lang = 'de';
    try {
      announce('Verschoben', { politeness: 'assertive' });
      const assertive = document.querySelector('[data-sdk-announcer="assertive"]') as HTMLElement;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(assertive.lastElementChild?.getAttribute('lang')).toBe('de');
      announce('Moved', { politeness: 'assertive', lang: 'en' });
      expect(assertive.lastElementChild?.getAttribute('lang')).toBe('en');
    } finally {
      document.documentElement.lang = '';
    }
  });
});
