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

// Typeahead do-better items deferred by the text lane: combining sequences typed as two key events, grapheme keys,
// a live timeout option, and one folding rule shared with the text family (review wave1-families M4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TYPEAHEAD_LONG_TIMEOUT, TYPEAHEAD_TIMEOUT, createTypeahead, foldLabel, isTypeaheadKey } from '../typeahead.ts';

const key = (k: string) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false });

describe('typeahead sequences', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a combining accent typed as its own key joins the letter before it and keeps the match', () => {
    const labels = ['Alpha', 'école', 'Echo'];
    const t = createTypeahead();
    expect(t.search('e', labels, -1)).toBe(1);
    // U+0301 COMBINING ACUTE ACCENT arrives as a second key event: still one character, focus stays.
    expect(isTypeaheadKey(key('\u0301'))).toBe(true);
    expect(t.search('\u0301', labels, 1)).toBe(1);
    expect(t.search('c', labels, 1)).toBe(1);
    expect(t.query()).toBe('ec');
  });

  it('a vowel sign typed after its consonant narrows the query (Devanagari)', () => {
    const labels = ['कमल', 'किताब', 'कुर्सी'];
    const t = createTypeahead();
    expect(t.search('क', labels, -1)).toBe(0);
    expect(t.search('\u093F', labels, 0)).toBe(1); // ि
    expect(t.search('\u0941', labels, 1)).toBe(-1); // a second mark: कि + ु matches nothing
  });

  it('a lone combining mark with nothing before it starts no query', () => {
    const t = createTypeahead();
    expect(t.search('\u0301', ['Alpha'], -1)).toBe(-1);
    expect(t.active()).toBe(false);
  });

  it('a decomposed letter, an astral emoji and a flag each count as one character', () => {
    expect(isTypeaheadKey(key('e\u0301'))).toBe(true);
    expect(isTypeaheadKey(key('👍🏽'))).toBe(true);
    expect(isTypeaheadKey(key('🇫🇷'))).toBe(true);
    expect(isTypeaheadKey(key('ab'))).toBe(false);
    expect(isTypeaheadKey(key('Enter'))).toBe(false);
    const t = createTypeahead();
    expect(t.search('🇫🇷', ['Alpha', '🇫🇷 France'], -1)).toBe(1);
  });

  it('timeout may be a function read at each key, and the long preset keeps a slow query alive', () => {
    let slow = false;
    const t = createTypeahead({ timeout: () => (slow ? TYPEAHEAD_LONG_TIMEOUT : TYPEAHEAD_TIMEOUT) });
    const labels = ['Catalog', 'Checkout'];
    t.search('c', labels, -1);
    vi.advanceTimersByTime(TYPEAHEAD_TIMEOUT + 10);
    expect(t.active()).toBe(false);
    slow = true;
    t.search('c', labels, -1);
    vi.advanceTimersByTime(TYPEAHEAD_TIMEOUT + 10);
    expect(t.active()).toBe(true);
    expect(t.search('h', labels, 0)).toBe(1);
    vi.advanceTimersByTime(TYPEAHEAD_LONG_TIMEOUT + 10);
    expect(t.active()).toBe(false);
  });
});

describe('foldLabel folds like the text family (M4)', () => {
  it('folds special letters, expansions and width, not only accents', () => {
    expect(foldLabel('Łódź office')).toBe('lodz office');
    expect(foldLabel('Øresund')).toBe('oresund');
    expect(foldLabel('Straße')).toBe('strasse');
    expect(foldLabel('ＡＢＣ')).toBe('abc');
    expect(foldLabel('  Éditer ')).toBe('editer');
  });

  it('typeahead finds "Łódź" from "l" then "o"', () => {
    const t = createTypeahead();
    expect(t.search('l', ['Alpha', 'Łódź'], -1)).toBe(1);
    expect(t.search('o', ['Alpha', 'Łódź'], 1)).toBe(1);
  });
});
