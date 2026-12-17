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

// The change bus in `createChange`, `createCommit` and `dispatch`, and `observe`, `elementOf` and `withSource` on it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChange, createCommit, dispatch, listenChanges, type ChangeNotice } from '../../kernel/change.ts';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createStore, type Store } from '../../kernel/store.ts';
import { elementOf, observe, withSource, type ObservedChange } from '../observe.ts';

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()?.();
  document.body.innerHTML = '';
  resetInputTracking();
});

const heard = (options: Parameters<typeof observe>[1] = {}) => {
  const list: ObservedChange[] = [];
  stops.push(observe((change) => list.push(change), options));
  return list;
};

/** A keyboard event dispatched on `el`, so its `target` is set when a change reads it. */
const keyOn = (el: Element, key = 'ArrowDown') => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true });
  el.dispatchEvent(event);
  return event;
};

function countingStore<S extends object>(initial: S) {
  const store = createStore(initial);
  let reads = 0;
  const counted: Store<S> = { ...store, get: () => (reads++, store.get()) };
  return { store: counted, reads: () => reads };
}

describe('change bus', () => {
  it('costs nothing when nobody observes: the store is read no more than before', () => {
    const quiet = countingStore({ value: 'a' });
    const change = createChange({ store: quiet.store, options: () => ({}) });
    change('value', 'b', { reason: 'imperative' });
    const alone = quiet.reads();

    const loud = countingStore({ value: 'a' });
    const changeLoud = createChange({ store: loud.store, options: () => ({}) });
    const notices: ChangeNotice[] = [];
    stops.push(listenChanges((notice) => notices.push(notice)));
    changeLoud('value', 'b', { reason: 'imperative' });
    expect(loud.reads()).toBe(alone + 1);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: 'change', key: 'value', value: 'b', previous: 'a', reason: 'imperative', source: 'programmatic' });
  });

  it('reports only the change that won: a canceled change and the outer change of a redirect make no notice', () => {
    const store = createStore({ value: 'a' });
    const notices: ChangeNotice[] = [];
    stops.push(listenChanges((notice) => notices.push(notice)));
    let change: ReturnType<typeof createChange<{ onValueChange?: (v: string, d: { cancel(): void }) => void }, { value: string }>>;
    const options: { onValueChange?: (v: string, d: { cancel(): void }) => void } = {
      onValueChange: (value, details) => {
        if (value === 'x') details.cancel();
        if (value === 'b') change('value', 'c', { reason: 'imperative' });
      },
    };
    change = createChange({ store, options: () => options });
    expect(change('value', 'x', { reason: 'imperative' })).toBe(false);
    expect(notices).toHaveLength(0);
    change('value', 'b', { reason: 'imperative' });
    expect(store.get().value).toBe('c');
    expect(notices.map((n) => n.value)).toEqual(['c']);
  });

  it('reports a controlled change (the callback ran, the store did not change) with its rewrite', () => {
    const store = createStore({ value: 'a' });
    const onValueChange = vi.fn();
    const change = createChange({ store, options: () => ({ onValueChange }), isControlled: () => true });
    const notices: ChangeNotice[] = [];
    stops.push(listenChanges((notice) => notices.push(notice)));
    change('value', 'b', { reason: 'item-press' });
    expect(store.get().value).toBe('a');
    expect(notices[0]).toMatchObject({ key: 'value', value: 'b', previous: 'a' });
    notices[0].rewrite?.('z', { reason: 'history' });
    expect(onValueChange).toHaveBeenLastCalledWith('z', expect.objectContaining({ reason: 'history' }));
  });

  it('reports commits and dispatches, and never a canceled dispatch', () => {
    const store = createStore({ value: 1 });
    const notices: ChangeNotice[] = [];
    stops.push(listenChanges((notice) => notices.push(notice)));
    createCommit({ store, options: () => ({}) })('value', 5, { reason: 'drag' });
    dispatch({ options: () => ({}) }, 'onDelete', 'row-1', { reason: 'item-press' });
    dispatch({ options: () => ({ onDelete: (_v: unknown, d: { cancel(): void }) => d.cancel() }) }, 'onDelete', 'row-2', { reason: 'item-press' });
    expect(notices.map((n) => [n.kind, n.key, n.value])).toEqual([
      ['commit', 'value', 5],
      ['dispatch', 'onDelete', 'row-1'],
    ]);
  });

  it('an observer that throws never breaks the change', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createStore({ value: 'a' });
    stops.push(listenChanges(() => {
      throw new Error('observer');
    }));
    expect(createChange({ store, options: () => ({}) })('value', 'b', { reason: 'imperative' })).toBe(true);
    expect(store.get().value).toBe('b');
    errors.mockRestore();
  });
});

describe('observe', () => {
  it('names the component by its context and points at its root element', () => {
    document.body.innerHTML = '<div data-sdk-part="switcher" aria-label="Region"><button data-sdk-part="switcher-item">Iowa</button></div>';
    const root = document.querySelector('[data-sdk-part="switcher"]') as HTMLElement;
    const store = createStore({ value: 'iowa' });
    const change = createChange({ store, options: () => ({}), id: 'sw1', name: 'switcher', element: () => root });
    const list = heard();
    change('value', 'tokyo', { reason: 'item-press', event: keyOn(root.querySelector('button')!, 'Enter') });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ component: 'switcher', id: 'sw1', label: 'Region', key: 'value', value: 'tokyo', previous: 'iowa', source: 'keyboard', kind: 'change' });
    expect(elementOf(list[0].ref)).toBe(root);
  });

  it('finds the root of an owner without an element from the event target and its data-sdk-part marks', () => {
    document.body.innerHTML =
      '<span id="l">Steps</span><div data-sdk-part="listbox" aria-labelledby="l"><div data-sdk-part="listbox-option" role="option">Plan</div></div>';
    const option = document.querySelector('[role="option"]') as HTMLElement;
    const store = createStore({ value: null as string | null });
    const change = createChange({ store, options: () => ({}) });
    const list = heard();
    change('value', 'plan', { reason: 'item-press', event: keyOn(option, ' ') });
    expect(list[0]).toMatchObject({ component: 'listbox', label: 'Steps' });
    expect(elementOf(list[0].ref)).toBe(document.querySelector('[data-sdk-part="listbox"]'));
  });

  it('holds a person’s steps on a committed key and reports one settled change at the commit; live hears each step', () => {
    document.body.innerHTML = '<div data-sdk-part="resize" aria-label="Width"><div data-sdk-part="resize-handle" tabindex="0"></div></div>';
    const handle = document.querySelector('[data-sdk-part="resize-handle"]') as HTMLElement;
    const store = createStore({ value: 100 });
    const context = { store, options: () => ({}), commits: ['value'] as const };
    const change = createChange(context);
    const commit = createCommit(context);
    const settled = heard();
    const live = heard({ live: true });
    change('value', 110, { reason: 'keyboard-move', event: keyOn(handle) });
    change('value', 120, { reason: 'keyboard-move', event: keyOn(handle) });
    expect(settled).toHaveLength(0);
    expect(live.map((c) => c.value)).toEqual([110, 120]);
    commit('value', 120, { reason: 'keyboard-move', event: keyOn(handle) });
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ value: 120, previous: 100, label: 'Width' });
    expect(live).toHaveLength(2);
    // A change no person made has no interaction to commit it, so it comes at once.
    change('value', 90, { reason: 'imperative' });
    expect(settled.map((c) => c.value)).toEqual([120, 90]);
  });

  it('learns a committed key from the owner’s first commit when the context declares none', () => {
    const store = createStore({ value: 1 });
    const context = { store, options: () => ({}) };
    const change = createChange(context);
    const commit = createCommit(context);
    const settled = heard();
    document.body.innerHTML = '<div data-sdk-part="slider"><div data-sdk-part="slider-thumb" tabindex="0"></div></div>';
    const thumb = document.querySelector('[data-sdk-part="slider-thumb"]')!;
    change('value', 2, { reason: 'keyboard-move', event: keyOn(thumb) });
    commit('value', 2, { reason: 'keyboard-move' });
    expect(settled.map((c) => c.value)).toEqual([2]);
    change('value', 3, { reason: 'keyboard-move', event: keyOn(thumb) });
    change('value', 4, { reason: 'keyboard-move', event: keyOn(thumb) });
    expect(settled.map((c) => c.value)).toEqual([2]);
    commit('value', 4, { reason: 'keyboard-move' });
    expect(settled.slice(1)).toEqual([expect.objectContaining({ value: 4, previous: 2 })]);
  });

  it('within hears only components inside the element', () => {
    document.body.innerHTML = '<section id="in"><div data-sdk-part="a"></div></section><div data-sdk-part="b"></div>';
    const inside = createChange({ store: createStore({ value: 0 }), options: () => ({}), element: () => document.querySelector('[data-sdk-part="a"]') as HTMLElement });
    const outside = createChange({ store: createStore({ value: 0 }), options: () => ({}), element: () => document.querySelector('[data-sdk-part="b"]') as HTMLElement });
    const list = heard({ within: () => document.getElementById('in') });
    inside('value', 1, { reason: 'imperative' });
    outside('value', 1, { reason: 'imperative' });
    expect(list.map((c) => c.component)).toEqual(['a']);
  });

  it('redacts a value inside data-agent-secret, and a password field', () => {
    document.body.innerHTML = '<div data-agent-secret><div data-sdk-part="token"></div></div><div data-sdk-part="pw"><input type="password" /></div>';
    const token = createChange({ store: createStore({ value: 'old' }), options: () => ({}), element: () => document.querySelector('[data-sdk-part="token"]') as HTMLElement });
    const pw = createChange({ store: createStore({ value: 'old' }), options: () => ({}), element: () => document.querySelector('[data-sdk-part="pw"]') as HTMLElement });
    const list = heard();
    token('value', 'new', { reason: 'imperative' });
    pw('value', 'hunter2', { reason: 'imperative' });
    expect(list.map((c) => [c.value, c.previous, c.secret])).toEqual([
      ['[redacted]', '[redacted]', true],
      ['[redacted]', '[redacted]', true],
    ]);
  });

  it('stops hearing when the returned function runs', () => {
    const change = createChange({ store: createStore({ value: 0 }), options: () => ({}) });
    const list: ObservedChange[] = [];
    const stop = observe((c) => list.push(c));
    change('value', 1, { reason: 'imperative' });
    stop();
    change('value', 2, { reason: 'imperative' });
    expect(list.map((c) => c.value)).toEqual([1]);
  });
});

describe('withSource', () => {
  it('makes every change it runs report the agent, even one with a keyboard event', () => {
    document.body.innerHTML = '<button data-sdk-part="x">X</button>';
    const button = document.querySelector('button')!;
    const change = createChange({ store: createStore({ value: 0 }), options: () => ({}) });
    const list = heard();
    const returned = withSource('agent', () => {
      change('value', 1, { reason: 'item-press', event: keyOn(button, 'Enter') });
      return 'done';
    });
    expect(returned).toBe('done');
    change('value', 2, { reason: 'imperative' });
    expect(list.map((c) => c.source)).toEqual(['agent', 'programmatic']);
  });

  it('a person’s source fills in only where no event names one, and nesting restores the outer source', () => {
    document.body.innerHTML = '<button data-sdk-part="x">X</button>';
    const change = createChange({ store: createStore({ value: 0 }), options: () => ({}) });
    const list = heard();
    withSource('keyboard', () => {
      change('value', 1, { reason: 'imperative' });
      withSource('agent', () => change('value', 2, { reason: 'imperative' }));
      change('value', 3, { reason: 'imperative', source: 'mouse' });
    });
    expect(list.map((c) => c.source)).toEqual(['keyboard', 'agent', 'mouse']);
  });

  it('restores the outer source when the run throws', () => {
    const change = createChange({ store: createStore({ value: 0 }), options: () => ({}) });
    const list = heard();
    expect(() =>
      withSource('agent', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    change('value', 1, { reason: 'imperative' });
    expect(list[0].source).toBe('programmatic');
  });
});
