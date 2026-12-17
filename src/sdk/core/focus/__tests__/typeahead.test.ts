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

// Pure focus helpers (node project): key steps, index moves, the tab stop rule, typeahead.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveIndex, rovingStop, stepFor } from '../collection.ts';
import { createTypeahead, foldLabel, isTypeaheadKey } from '../typeahead.ts';

describe('stepFor and moveIndex', () => {
  it('maps arrows by orientation and swaps the inline arrows right to left', () => {
    expect(stepFor('ArrowDown', 'vertical', false)).toBe(1);
    expect(stepFor('ArrowRight', 'vertical', false)).toBeUndefined();
    expect(stepFor('ArrowRight', 'horizontal', false)).toBe(1);
    expect(stepFor('ArrowRight', 'horizontal', true)).toBe(-1);
    expect(stepFor('ArrowLeft', 'both', true)).toBe(1);
    expect(stepFor('ArrowUp', 'both', false)).toBe(-1);
    expect(stepFor('Home', 'horizontal', true)).toBe('first');
    expect(stepFor('End', 'vertical', false)).toBe('last');
  });

  it('stops at the ends unless it loops', () => {
    expect(moveIndex(2, 1, 3, false)).toBe(2);
    expect(moveIndex(2, 1, 3, true)).toBe(0);
    expect(moveIndex(0, -1, 3, true)).toBe(2);
    expect(moveIndex(-1, 1, 3, false)).toBe(0);
    expect(moveIndex(1, 'last', 3, false)).toBe(2);
    expect(moveIndex(0, 1, 0, true)).toBe(-1);
  });

  it('puts the stop on the remembered, then preferred enabled, then first enabled item', () => {
    const items = [
      { key: 'a', disabled: true, focusable: true, preferred: false },
      { key: 'b', disabled: false, focusable: true, preferred: false },
      { key: 'c', disabled: false, focusable: true, preferred: true },
      { key: 'd', disabled: false, focusable: false, preferred: false },
    ];
    expect(rovingStop(items, 'd')).toBe('c');
    expect(rovingStop(items, 'a')).toBe('a');
    expect(rovingStop(items, null)).toBe('c');
    expect(rovingStop(items.map((item) => ({ ...item, preferred: false })), null)).toBe('b');
    expect(rovingStop([], null)).toBeNull();
  });
});

describe('createTypeahead', () => {
  const labels = ['Billing agent', 'Catalog agent', 'Checkout agent', 'Éditer', 'Llama', 'Lens'];

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('finds the next label that starts with the query, after the current one', () => {
    const typeahead = createTypeahead();
    expect(typeahead.search('c', labels, 0)).toBe(1);
    expect(typeahead.search('h', labels, 1)).toBe(2);
  });

  it('cycles through labels that start with a repeated letter', () => {
    const typeahead = createTypeahead();
    expect(typeahead.search('c', labels, -1)).toBe(1);
    expect(typeahead.search('c', labels, 1)).toBe(2);
    expect(typeahead.search('c', labels, 2)).toBe(1);
  });

  it('prefers a label that starts with the repeated letters ("ll" finds Llama)', () => {
    const typeahead = createTypeahead();
    expect(typeahead.search('l', labels, 5)).toBe(4);
    expect(typeahead.search('l', labels, 4)).toBe(4);
  });

  it('clears the query after the timeout, and Space only continues a query', () => {
    const typeahead = createTypeahead({ timeout: 300 });
    expect(typeahead.search(' ', labels, 0)).toBe(-1);
    typeahead.search('c', labels, 0);
    expect(typeahead.active()).toBe(true);
    vi.advanceTimersByTime(301);
    expect(typeahead.active()).toBe(false);
    expect(typeahead.search('b', labels, 3)).toBe(0);
  });

  it('folds case and accents', () => {
    expect(foldLabel('  Éditer ')).toBe('editer');
    expect(createTypeahead().search('E', labels, 0)).toBe(3);
  });

  it('ignores modified keys, non-characters and IME composition', () => {
    const key = (init: Partial<KeyboardEvent> & { key: string }) => ({ ctrlKey: false, metaKey: false, altKey: false, ...init });
    expect(isTypeaheadKey(key({ key: 'a' }))).toBe(true);
    expect(isTypeaheadKey(key({ key: 'a', metaKey: true }))).toBe(false);
    expect(isTypeaheadKey(key({ key: 'ArrowDown' }))).toBe(false);
    expect(isTypeaheadKey({ ...key({ key: 'あ' }), isComposing: true })).toBe(false);
    expect(isTypeaheadKey({ ...key({ key: 'a' }), keyCode: 229 })).toBe(false);
  });
});
