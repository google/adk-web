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

// Undo never sticks (after `undoSource`, or on a control already at the
// value it goes back to), records nothing its own restore causes (an `onValueChange` cascade), and puts several
// controls back newest first. Redo after a new change is cleared as before. The tests marked "failed before" failed
// on the earlier code.
import { afterEach, describe, expect, it } from 'vitest';
import { createChange } from '../../kernel/change.ts';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createStore } from '../../kernel/store.ts';
import { withSource } from '../../observe/observe.ts';
import { createHistory, type History } from '../history.ts';

const histories: History[] = [];
afterEach(() => {
  while (histories.length) histories.pop()?.destroy();
  resetInputTracking();
});
const make = () => {
  const history = createHistory({ coalesce: false, announce: false });
  histories.push(history);
  return history;
};
type Opts = { onValueChange?: (value: string) => void };
const owner = (initial: string, options: Opts = {}) => {
  const store = createStore({ value: initial });
  const change = createChange<Opts, { value: string }>({ store, options: () => options });
  return { store, change };
};

describe('XH-07: undo goes newest first, records none of its own effects, and never sticks', () => {
  it('steps past an entry undoSource("agent") reverted (failed before: undo() failed and stayed at v1)', () => {
    const a = owner('v0');
    const history = make();
    a.change('value', 'v1', { reason: 'item-press', source: 'keyboard' });
    withSource('agent', () => a.change('value', 'v2', { reason: 'item-press' }));
    expect(history.undoSource('agent')).toEqual([]);
    expect(a.store.get().value).toBe('v1');
    expect(history.undo()).toEqual([]);
    expect(a.store.get().value).toBe('v0');
    expect(history.position()).toBe(0);
    // Redo brings the person's change back, not the reverted agent one.
    expect(history.redo()).toEqual([]);
    expect(a.store.get().value).toBe('v1');
  });

  it('moves on when the control already holds the value undo puts back (failed before: wedged)', () => {
    const a = owner('a');
    const history = make();
    a.change('value', 'b', { reason: 'item-press' });
    // Something the history does not record puts the old value back (an app reset that the bus misses is the same).
    a.store.set({ value: 'a' });
    expect(history.undo()).toEqual([]);
    expect(history.position()).toBe(0);
    expect(history.canRedo()).toBe(true);
  });

  it("records no entry for a change an undo's own restore causes (failed before: a third entry, redo lost)", () => {
    const zone = owner('us-east');
    const region = owner('us', {
      // Picking a region moves the zone to that region's default.
      onValueChange: (value) => zone.change('value', value === 'eu' ? 'eu-west' : 'us-default', { reason: 'imperative' }),
    });
    const history = make();
    region.change('value', 'eu', { reason: 'item-press' });
    expect(history.entries().map((e) => `${e.previous}->${e.value}`)).toEqual(['us-east->eu-west', 'us->eu']);
    expect(history.undo()).toEqual([]);
    expect(region.store.get().value).toBe('us');
    expect(history.entries()).toHaveLength(2);
    expect(history.position()).toBe(1);
    expect(history.canRedo()).toBe(true);
  });

  it('a multi-step undo puts the newest change back first (failed before: oldest first)', () => {
    const order: string[] = [];
    const country = owner('us', { onValueChange: (value) => order.push(`country:${value}`) });
    const city = owner('nyc', { onValueChange: (value) => order.push(`city:${value}`) });
    const history = make();
    country.change('value', 'fr', { reason: 'item-press' });
    city.change('value', 'paris', { reason: 'item-press' });
    order.length = 0;
    expect(history.seek(0)).toEqual([]);
    expect(order).toEqual(['city:nyc', 'country:us']);
    order.length = 0;
    expect(history.seek(2)).toEqual([]);
    expect(order).toEqual(['country:fr', 'city:paris']);
  });

  it('a new change after an undo clears the redo tail (guard)', () => {
    const a = owner('a');
    const history = make();
    a.change('value', 'b', { reason: 'item-press' });
    a.change('value', 'c', { reason: 'item-press' });
    history.undo();
    a.change('value', 'd', { reason: 'item-press' });
    expect(history.canRedo()).toBe(false);
    expect(history.entries().map((e) => e.value)).toEqual(['b', 'd']);
  });
});
