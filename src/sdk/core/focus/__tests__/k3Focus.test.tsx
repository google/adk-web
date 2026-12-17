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

// createRovingFocus findings (remember: false never restores the preferred stop on blur, and
// options are read once; the pre-bind claim survives a pass that dropped the claimed item). Each test failed
// before the fix.
import { afterEach, describe, expect, it } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createRovingFocus, type RovingFocusOptions } from '../rovingFocus.ts';

type State = { stop: string | null };
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(options: Partial<RovingFocusOptions<State, { preferred?: boolean }>>, preferred = 'a') {
  document.body.innerHTML = `<div>${['a', 'b', 'c'].map((key) => `<button tabindex="-1" id="${key}">${key}</button>`).join('')}</div><button id="out">out</button>`;
  const store = createStore<State>({ stop: null });
  const roving = createRovingFocus<State, { preferred?: boolean }>(
    { store, onDestroy: () => {} },
    // Descriptors, not a spread, so a getter in `options` stays a getter.
    Object.defineProperties(
      { key: 'stop', preferred: (item: { key: string }) => item.key === preferred, orientation: () => 'vertical' as const },
      Object.getOwnPropertyDescriptors(options),
    ) as RovingFocusOptions<State, { preferred?: boolean }>,
  );
  for (const key of ['a', 'b', 'c']) roving.bind(document.getElementById(key) as HTMLElement, { key, props: {} });
  return { store, roving };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('XF-06: remember: false in createRovingFocus', () => {
  it('focus leaving the group sends the stop back to the preferred item (the reviewer reproduction)', async () => {
    const { store } = setup({ remember: false });
    await flush();
    expect(store.get().stop).toBe('a');
    (document.getElementById('b') as HTMLElement).focus();
    await flush();
    expect(store.get().stop).toBe('b');
    (document.getElementById('out') as HTMLElement).focus();
    await flush();
    expect(store.get().stop).toBe('a');
  });

  it('check() never takes the stop from the item that holds focus', async () => {
    const { store, roving } = setup({ remember: false });
    await flush();
    (document.getElementById('c') as HTMLElement).focus();
    roving.check();
    expect(store.get().stop).toBe('c');
  });

  it('a remember function is read at each use', async () => {
    let remember = true;
    const { store } = setup({ remember: () => remember });
    await flush();
    (document.getElementById('b') as HTMLElement).focus();
    (document.getElementById('out') as HTMLElement).focus();
    await flush();
    expect(store.get().stop).toBe('b');
    remember = false;
    (document.getElementById('c') as HTMLElement).focus();
    (document.getElementById('out') as HTMLElement).focus();
    await flush();
    expect(store.get().stop).toBe('a');
  });
});

describe('XF-06: typeahead options are read at each key', () => {
  it('a getter that turns typeahead on after creation takes effect', async () => {
    let typeahead: boolean | undefined;
    const { store, roving } = setup({
      get typeahead() {
        return typeahead;
      },
    } as Partial<RovingFocusOptions<State>>);
    await flush();
    const a = document.getElementById('a') as HTMLElement;
    a.focus();
    expect(roving.keydown(new KeyboardEvent('keydown', { key: 'c', cancelable: true }), a)).toBeUndefined();
    typeahead = true;
    expect(roving.keydown(new KeyboardEvent('keydown', { key: 'c', cancelable: true }), a)?.key).toBe('c');
    await flush();
    expect(store.get().stop).toBe('c');
  });
});

describe('XF-17: the claim before any item binds', () => {
  it('a pass without the claimed item claims the first eligible item of that pass', () => {
    const store = createStore<State>({ stop: null });
    const roving = createRovingFocus<State>({ store, onDestroy: () => {} }, { key: 'stop' });
    expect(['a', 'b', 'c'].map((key) => roving.tabIndex(store.get(), { key, props: undefined }))).toEqual([0, -1, -1]);
    expect(['b', 'c'].map((key) => roving.tabIndex(store.get(), { key, props: undefined }))).toEqual([0, -1]);
    // The same pass asked again keeps its claim.
    expect(['b', 'c'].map((key) => roving.tabIndex(store.get(), { key, props: undefined }))).toEqual([0, -1]);
  });
});
