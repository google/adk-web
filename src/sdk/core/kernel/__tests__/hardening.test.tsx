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

// Kernel hardening: each test failed before its fix.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANNOUNCE_CLEAR_MS, announce, prepareAnnouncements } from '../announce.ts';
import { createChange, createCommit, dispatch } from '../change.ts';
import { definePrimitive, type PartContext } from '../primitive.ts';
import { createStore } from '../store.ts';

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const key = (type: 'keydown' | 'keyup', k: string, target: HTMLElement) => {
  const event = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'target', { value: target });
  return event;
};

describe('press: Space activates only the element that got the keydown (K2)', () => {
  const onPress = vi.fn();
  const menu = definePrimitive({
    name: 'space-menu',
    state: () => ({}),
    api: () => ({}),
    parts: (part) => ({
      item: part({ role: 'menuitem', focus: 'roving', press: () => onPress() }),
    }),
  });

  it('a Space keyup on an item that never got the keydown presses nothing', () => {
    onPress.mockClear();
    const inst = menu.create({});
    const el = document.createElement('div');
    el.tabIndex = -1;
    document.body.append(el);
    inst.part('item').handlers.keyup!(key('keyup', ' ', el), el);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('keydown then keyup on the same item presses once', () => {
    onPress.mockClear();
    const inst = menu.create({});
    const el = document.createElement('div');
    const { handlers } = inst.part('item');
    handlers.keydown!(key('keydown', ' ', el), el);
    handlers.keyup!(key('keyup', ' ', el), el);
    handlers.keyup!(key('keyup', ' ', el), el);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('focus leaving between keydown and keyup disarms the item', () => {
    onPress.mockClear();
    const inst = menu.create({});
    const el = document.createElement('div');
    const { handlers } = inst.part('item');
    handlers.keydown!(key('keydown', ' ', el), el);
    const out = new FocusEvent('focusout', { bubbles: true });
    Object.defineProperty(out, 'target', { value: el });
    handlers.focusout!(out, el);
    handlers.keyup!(key('keyup', ' ', el), el);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('part ids follow an author id (K3)', () => {
  const pair = definePrimitive({
    name: 'pair',
    state: () => ({}),
    api: (context) => ({ triggerId: () => context.partId('trigger') }),
    parts: (part) => ({
      trigger: part({ attrs: (_s, { id }) => ({ id }) }),
      popup: part({ attrs: (_s, { partId }) => ({ 'aria-labelledby': partId('trigger') }) }),
    }),
  });

  it('references built with partId follow setPartId, and dropping it restores the generated id', () => {
    const inst = pair.create({}, { id: 'p1' });
    expect(inst.part('popup').attrs['aria-labelledby']).toBe('p1-trigger');
    expect(inst.setPartId('trigger', '', 'actions-button')).toBe(true);
    expect(inst.setPartId('trigger', '', 'actions-button')).toBe(false);
    expect(inst.part('popup').attrs['aria-labelledby']).toBe('actions-button');
    expect(inst.part('trigger').attrs.id).toBe('actions-button');
    expect(inst.api.triggerId()).toBe('actions-button');
    expect(inst.setPartId('trigger', '', undefined)).toBe(true);
    expect(inst.api.triggerId()).toBe('p1-trigger');
  });
});

describe('per-key part state is pruned when a key leaves (K6)', () => {
  const contexts: PartContext<object, unknown, unknown>[] = [];
  const list = definePrimitive({
    name: 'keyed-list',
    state: () => ({}),
    api: () => ({}),
    parts: (part) => ({
      row: part({
        bind: (_el, ctx) => {
          contexts.push(ctx);
        },
      }),
    }),
  });

  it('a key that leaves gets a fresh context when it returns; a key re-bound in the same tick keeps its own', async () => {
    contexts.length = 0;
    const inst = list.create({});
    const el = document.createElement('div');
    const unbind = inst.bindPart('row', 'a', el);
    // Moved: unbind and bind in one commit keep the context.
    unbind();
    const unbindMoved = inst.bindPart('row', 'a', document.createElement('div'));
    await Promise.resolve();
    expect(contexts[1]).toBe(contexts[0]);
    // Left: after the microtask the context is gone, so a later return builds a new one.
    unbindMoved();
    await Promise.resolve();
    inst.bindPart('row', 'a', document.createElement('div'));
    expect(contexts[2]).not.toBe(contexts[0]);
  });

  it('1,000 keys rendered in turn leave no context behind', async () => {
    contexts.length = 0;
    const inst = list.create({});
    for (let i = 0; i < 1000; i++) {
      const unbind = inst.bindPart('row', `k${i}`, document.createElement('div'));
      unbind();
    }
    await Promise.resolve();
    const again = inst.bindPart('row', 'k0', document.createElement('div'));
    expect(contexts.at(-1)).not.toBe(contexts[0]);
    again();
  });
});

describe('store re-entrancy and empty batches (K7)', () => {
  it('a set inside a listener reaches later listeners once, with the state the last pass delivered', () => {
    const store = createStore({ n: 0 });
    const heard: [number, number][] = [];
    store.subscribe((s) => {
      if (s.n === 1) store.set({ n: 2 });
    });
    store.subscribe((s, p) => heard.push([s.n, p.n]));
    store.set({ n: 1 });
    expect(heard).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });

  it('a batch that sets a value and sets it back notifies nobody', () => {
    const store = createStore({ n: 0 });
    const heard = vi.fn();
    store.subscribe(heard);
    store.batch(() => {
      store.set({ n: 1 });
      store.set({ n: 0 });
    });
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('nothing runs after destroy (K8)', () => {
  type O = { onValueChange?: (v: string) => void; onValueCommit?: (v: string) => void; onDelete?: (v: string) => void };
  const field = definePrimitive({
    name: 'destroy-field',
    state: () => ({ value: 'a' }),
    api: (context) => {
      const change = createChange(context);
      const commit = createCommit(context);
      return {
        set: (v: string) => change('value', v, { reason: 'imperative' }),
        commit: (v: string) => commit('value', v, { reason: 'imperative' }),
        remove: (v: string) => dispatch(context, 'onDelete', v, { reason: 'imperative' }),
        late: (cleanup: () => void) => context.onDestroy(cleanup),
      };
    },
    parts: (part) => ({ root: part({}) }),
  });

  it('change, commit and dispatch call nothing and write nothing; a late onDestroy runs at once', () => {
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();
    const onDelete = vi.fn();
    const inst = field.create({ onValueChange, onValueCommit, onDelete } as O);
    inst.destroy();
    expect(inst.destroyed()).toBe(true);
    expect(inst.api.set('b')).toBe(false);
    inst.api.commit('b');
    expect(inst.api.remove('b')).toBe(true);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onValueCommit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(inst.store.get().value).toBe('a');
    const cleanup = vi.fn();
    inst.api.late(cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe('announce (K4 and the opt-in queue)', () => {
  it('by default the newest message replaces one not yet read', () => {
    prepareAnnouncements();
    announce('3 selected');
    announce('4 selected');
    const polite = document.querySelector('[data-sdk-announcer="polite"]') as HTMLElement;
    expect(polite.children).toHaveLength(1);
    expect(polite.textContent).toBe('4 selected');
  });

  it('queue keeps both messages, in order, and drops an identical repeat inside the repeat window', () => {
    prepareAnnouncements();
    announce('a.txt arrived', { queue: true });
    announce('b.txt arrived', { queue: true });
    announce('b.txt arrived', { queue: true });
    const polite = document.querySelector('[data-sdk-announcer="polite"]') as HTMLElement;
    expect([...polite.children].map((node) => node.textContent)).toEqual(['a.txt arrived', 'b.txt arrived']);
  });

  it('a queued message made while the region is new waits behind the first, in order', async () => {
    announce('one', { queue: true });
    announce('two', { queue: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const polite = document.querySelector('[data-sdk-announcer="polite"]') as HTMLElement;
    expect([...polite.children].map((node) => node.textContent)).toEqual(['one', 'two']);
  });

  it('lands inside the topmost open aria-modal dialog, where a reader still listens', async () => {
    prepareAnnouncements();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    announce('Saved');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const inside = dialog.querySelector('[data-sdk-announcer="polite"]');
    expect(inside?.textContent).toBe('Saved');
    expect(inside?.getAttribute('aria-live')).toBe('polite');
  });

  it('removes a message after ANNOUNCE_CLEAR_MS, so no stale text stays at the page end', () => {
    vi.useFakeTimers();
    prepareAnnouncements();
    announce('Moved to position 3 of 5');
    const polite = document.querySelector('[data-sdk-announcer="polite"]') as HTMLElement;
    expect(polite.textContent).toBe('Moved to position 3 of 5');
    vi.advanceTimersByTime(ANNOUNCE_CLEAR_MS + 1);
    expect(polite.textContent).toBe('');
  });
});
