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

// Member order persistence: the connected columns policy (`acc.columns.<key>`: saved ids first, new ids
// at the end, hidden ids keep their place after the shown ones) and the section stack policy (new ids after their
// default predecessor, hidden ids in their own slot, default stored empty), controlled and uncontrolled.
import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import {
  COLUMN_ORDER_PREFIX,
  ORDER_COLUMNS,
  ORDER_SECTIONS,
  createColumnOrder,
  mergeOrder,
  parseOrder,
  saveOrder,
  type OrderStorage,
} from '../columnOrder.ts';

const memory = (seed: Record<string, string> = {}) => {
  const data = new Map(Object.entries(seed));
  const storage: OrderStorage & { data: Map<string, string> } = {
    data,
    read: (key) => data.get(key) ?? null,
    write: (key, value) => {
      if (value === null) data.delete(key);
      else data.set(key, value);
    },
  };
  return storage;
};

describe('parseOrder', () => {
  it('reads a JSON array of strings, dropping non-strings and duplicates; anything else is no order', () => {
    expect(parseOrder('["b","a"]')).toEqual(['b', 'a']);
    expect(parseOrder('["b",1,null,"b","a"]')).toEqual(['b', 'a']);
    for (const raw of [null, undefined, '', '{', '{"a":1}', '"a"', '42']) expect(parseOrder(raw)).toEqual([]);
  });
});

describe('mergeOrder and saveOrder (connected columns)', () => {
  it('A2.21: draws saved ids still present in their saved order, then new ids in host order', () => {
    expect(mergeOrder(['c', 'a'], ['a', 'b', 'c'])).toEqual(['c', 'a', 'b']);
    expect(mergeOrder([], ['a', 'b'])).toEqual(['a', 'b']);
    expect(mergeOrder(['x', 'b'], ['a', 'b'])).toEqual(['b', 'a']);
  });

  it('A2.21: a hidden id keeps its saved place after the shown ones, so changing the set never drops it', () => {
    expect(saveOrder(['b', 'a'], ['c', 'a', 'b'])).toEqual(['b', 'a', 'c']);
    expect(mergeOrder(saveOrder(['b', 'a'], ['c', 'a', 'b']), ['a', 'b', 'c'])).toEqual(['b', 'a', 'c']);
  });

  it('drops duplicate ids in the saved order, the host ids and the next order', () => {
    expect(mergeOrder(['a', 'a', 'b'], ['b', 'a', 'a'])).toEqual(['a', 'b']);
    expect(saveOrder(['a', 'a'], ['b', 'b'])).toEqual(['a', 'b']);
  });
});

describe('the section stack policy', () => {
  it('a new section joins after its default predecessor', () => {
    expect(mergeOrder(['inventory', 'cost'], ['fleet', 'kpis', 'inventory', 'cost'], ORDER_SECTIONS)).toEqual(['fleet', 'kpis', 'inventory', 'cost']);
    expect(mergeOrder(['cost', 'inventory'], ['inventory', 'issues', 'cost'], ORDER_SECTIONS)).toEqual(['cost', 'inventory', 'issues']);
  });

  it('a hidden section keeps its own slot while the shown ones take the remaining slots in order', () => {
    expect(saveOrder(['c', 'a'], ['a', 'h', 'c'], ORDER_SECTIONS)).toEqual(['c', 'h', 'a']);
    expect(saveOrder(['c', 'a', 'n'], ['a', 'h', 'c'], ORDER_SECTIONS)).toEqual(['c', 'h', 'a', 'n']);
  });

  it('stores an order equal to the default as empty, so a later default applies', () => {
    const store = createStore<{ saved: string[] }>({ saved: ['b', 'a'] });
    const order = createColumnOrder({ store }, { key: 'saved', ids: () => ['a', 'b'], policy: ORDER_SECTIONS });
    expect(order.order()).toEqual(['b', 'a']);
    expect(order.set(['a', 'b'])).toBe(true);
    expect(store.get().saved).toEqual([]);
    expect(ORDER_COLUMNS.emptyWhenDefault).toBe(false);
  });
});

describe('createColumnOrder', () => {
  it('loads the stored order, writes each change, and resets to the host default (uncontrolled)', () => {
    const storage = memory({ [`${COLUMN_ORDER_PREFIX}harness-overview`]: '["c","a"]' });
    const store = createStore<{ saved: string[] }>({ saved: [] });
    const order = createColumnOrder({ store }, { key: 'saved', ids: () => ['a', 'b', 'c'], storage, storageKey: 'acc.columns.harness-overview' });
    expect(order.order()).toEqual(['c', 'a', 'b']);
    expect(order.set(['b', 'c', 'a'], { reason: 'drop' })).toBe(true);
    expect(storage.data.get('acc.columns.harness-overview')).toBe('["b","c","a"]');
    expect(order.set(['b', 'c', 'a'])).toBe(false);
    expect(order.reset()).toBe(true);
    expect(storage.data.has('acc.columns.harness-overview')).toBe(false);
    expect(order.order()).toEqual(['a', 'b', 'c']);
  });

  it('reports a change with the order to draw, the saved order and the reason; cancel refuses it', () => {
    const store = createStore<{ saved: string[] }>({ saved: [] });
    const onValueChange = vi.fn((_order: string[], details: { cancel(): void; reason: string }) => {
      if (details.reason === 'keyboard-move') details.cancel();
    });
    const order = createColumnOrder({ store }, { key: 'saved', ids: () => ['a', 'b'], onValueChange });
    expect(order.set(['b', 'a'], { reason: 'keyboard-move' })).toBe(false);
    expect(store.get().saved).toEqual([]);
    expect(order.set(['b', 'a'], { reason: 'drop' })).toBe(true);
    expect(onValueChange.mock.calls[1][0]).toEqual(['b', 'a']);
    expect(onValueChange.mock.calls[1][1]).toMatchObject({ reason: 'drop', source: 'programmatic', saved: ['b', 'a'] });
  });

  it('a controlled order reports and never writes the store or the storage', () => {
    const storage = memory();
    const store = createStore<{ saved: string[] }>({ saved: [] });
    let value: string[] = ['b', 'a'];
    const heard: string[][] = [];
    const order = createColumnOrder(
      { store },
      { key: 'saved', ids: () => ['a', 'b'], storage, storageKey: 'k', value: () => value, onValueChange: (next) => heard.push(next) },
    );
    expect(order.order()).toEqual(['b', 'a']);
    expect(order.set(['a', 'b'])).toBe(true);
    expect(heard).toEqual([['a', 'b']]);
    expect(store.get().saved).toEqual([]);
    expect(storage.data.size).toBe(0);
    value = ['a', 'b'];
    expect(order.order()).toEqual(['a', 'b']);
  });

  it('keeps working for the session when the storage throws on read or write', () => {
    const storage: OrderStorage = {
      read: () => {
        throw new Error('blocked');
      },
      write: () => {
        throw new Error('quota');
      },
    };
    const store = createStore<{ saved: string[] }>({ saved: [] });
    const order = createColumnOrder({ store }, { key: 'saved', ids: () => ['a', 'b'], storage, storageKey: 'k' });
    expect(order.order()).toEqual(['a', 'b']);
    expect(() => order.set(['b', 'a'])).not.toThrow();
    expect(order.order()).toEqual(['b', 'a']);
  });

  it('a hidden column keeps its saved place across a set made while it is not shown', () => {
    const store = createStore<{ saved: string[] }>({ saved: ['c', 'a', 'b'] });
    let ids = ['a', 'b'];
    const order = createColumnOrder({ store }, { key: 'saved', ids: () => ids });
    order.set(['b', 'a']);
    expect(order.saved()).toEqual(['b', 'a', 'c']);
    ids = ['a', 'b', 'c'];
    expect(order.order()).toEqual(['b', 'a', 'c']);
  });
});
