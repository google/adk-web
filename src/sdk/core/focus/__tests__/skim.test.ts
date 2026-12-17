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

// createSkim as pure logic (unit project, no DOM): key events are plain objects shaped like KeyboardEvent.
import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createSkim, nearestSkimStop, skimBucketAt, type SkimOptions } from '../skim.ts';

type Key = Partial<Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'keyCode' | 'defaultPrevented'>>;
const key = (init: Key) => {
  const event = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, isComposing: false, defaultPrevented: false, ...init, prevented: false };
  return Object.assign(event, { preventDefault: () => (event.prevented = true) }) as unknown as KeyboardEvent & { prevented: boolean };
};

type S = { active: number | null };
const make = (count = 5, options: Partial<SkimOptions<S>> = {}) => {
  const store = createStore<S>({ active: null });
  const skim = createSkim<S>({ store }, { key: 'active', count: () => count, ...options });
  const at = () => skim.active(store.get());
  const keys = (...names: string[]) => names.map((name) => skim.keydown(key({ key: name })));
  return { store, skim, at, keys };
};

describe('createSkim', () => {
  it('lands the first arrow on the latest bucket, then steps one bucket and holds at the ends', () => {
    const { at, keys } = make(5);
    keys('ArrowLeft');
    expect(at()).toBe(4);
    keys('ArrowLeft', 'ArrowLeft');
    expect(at()).toBe(2);
    keys('ArrowRight', 'ArrowRight', 'ArrowRight');
    expect(at()).toBe(4);
    const { at: at2, keys: keys2 } = make(5);
    keys2('ArrowRight');
    expect(at2()).toBe(4);
  });

  it('jumps with Home and End, clears with Escape, and prevents only the keys it moves on', () => {
    const { skim, at } = make(6);
    const home = key({ key: 'Home' });
    expect(skim.keydown(home)).toEqual({ index: 0, reason: 'home' });
    expect(home.prevented).toBe(true);
    expect(skim.keydown(key({ key: 'End' }))).toEqual({ index: 5, reason: 'end' });
    const esc = key({ key: 'Escape' });
    expect(skim.keydown(esc)).toEqual({ index: null, reason: 'escape' });
    expect(at()).toBeNull();
    // A dialog around the chart still hears Escape.
    expect(esc.prevented).toBe(false);
    const enter = key({ key: 'Enter' });
    expect(skim.keydown(enter)).toBeUndefined();
    expect(enter.prevented).toBe(false);
  });

  it('leaves Up and Down alone unless the orientation is both (Up forward, Down back)', () => {
    const flat = make(5);
    expect(flat.keys('ArrowUp', 'ArrowDown')).toEqual([undefined, undefined]);
    expect(flat.at()).toBeNull();
    const both = make(5, { orientation: () => 'both' });
    both.keys('ArrowDown');
    expect(both.at()).toBe(4);
    both.keys('ArrowDown', 'ArrowDown', 'ArrowUp');
    expect(both.at()).toBe(3);
  });

  it('leaves Escape to the page when escape is off', () => {
    const { skim, at } = make(5, { escape: () => false });
    skim.keydown(key({ key: 'End' }));
    expect(skim.keydown(key({ key: 'Escape' }))).toBeUndefined();
    expect(at()).toBe(4);
  });

  it('steps only between buckets the skim may land on (a sparkline skips buckets with no value)', () => {
    const values = [1, undefined, 3, undefined, undefined, 6, undefined];
    const { skim, at, keys } = make(values.length, { defined: (i) => values[i] !== undefined });
    expect(skim.stops()).toEqual([0, 2, 5]);
    keys('ArrowLeft');
    expect(at()).toBe(5);
    keys('ArrowLeft');
    expect(at()).toBe(2);
    keys('End');
    expect(at()).toBe(5);
    skim.point(4);
    expect(at()).toBe(5);
    skim.point(1);
    expect(at()).toBe(0);
  });

  it('ignores chords, composition, handled keys, an empty plot and a disabled skim', () => {
    const { skim, at } = make(5);
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }, { defaultPrevented: true }]) {
      expect(skim.keydown(key({ key: 'ArrowLeft', ...init }))).toBeUndefined();
    }
    expect(at()).toBeNull();
    expect(skim.keydown(key({ key: 'ArrowLeft', shiftKey: true }))?.index).toBe(4);
    expect(make(0).keys('ArrowLeft', 'Home')).toEqual([undefined, undefined]);
    const off = make(5, { enabled: () => false });
    off.keys('End');
    off.skim.point(2);
    expect(off.at()).toBeNull();
  });

  it('reports each change once, with its reason, and never a repeat', () => {
    const onChange = vi.fn();
    const { skim, keys } = make(4, { onChange });
    skim.point(1);
    skim.point(1);
    keys('ArrowRight', 'End', 'End');
    skim.clear('leave');
    skim.clear('blur');
    expect(onChange.mock.calls.map(([index, details]) => [index, details.reason])).toEqual([
      [1, 'pointer'],
      [2, 'step'],
      [3, 'end'],
      [null, 'leave'],
    ]);
  });
});

describe('skimBucketAt and nearestSkimStop', () => {
  it('finds the bucket under an offset, and null outside the plot', () => {
    const plot = { start: 44, step: 10, count: 6 };
    expect(skimBucketAt(43.9, plot)).toBeNull();
    expect(skimBucketAt(44, plot)).toBe(0);
    expect(skimBucketAt(103.9, plot)).toBe(5);
    expect(skimBucketAt(104, plot)).toBeNull();
    expect(skimBucketAt(50, { ...plot, step: 0 })).toBeNull();
  });

  it('picks the nearest stop, the earlier one on a tie', () => {
    expect(nearestSkimStop([0, 2, 5], 3.4)).toBe(2);
    expect(nearestSkimStop([0, 2, 5], 3.5)).toBe(2);
    expect(nearestSkimStop([0, 2, 5], 3.6)).toBe(5);
    expect(nearestSkimStop([], 1)).toBeNull();
  });
});
