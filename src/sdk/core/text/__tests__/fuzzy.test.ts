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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { sdkTextNoResults, sdkTextResults } from '../../../../copy/sdkText.ts';
import { MATCH_PRESETS, createResultAnnouncer, filterItems, fuzzyFilter, fuzzyScore } from '../fuzzy.ts';
import { matchRanges } from '../match.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('fuzzyScore', () => {
  it('scores an empty query 1 and no match 0', () => {
    expect(fuzzyScore('Billing agent', '')).toBe(1);
    expect(fuzzyScore('Billing agent', 'zzz')).toBe(0);
  });

  it('ranks the whole text, a prefix, a word start, a substring, then letters in order', () => {
    const exact = fuzzyScore('Push', 'push');
    const prefix = fuzzyScore('Push changes', 'push');
    const word = fuzzyScore('Git push', 'push');
    const substring = fuzzyScore('Rushpush', 'push');
    const letters = fuzzyScore('Pull us home', 'push');
    expect(exact).toBe(1);
    expect(prefix).toBeLessThan(exact);
    expect(word).toBeLessThan(prefix);
    expect(substring).toBeLessThan(word);
    expect(letters).toBeLessThan(substring);
    expect(letters).toBeGreaterThan(0);
  });

  it('ranks "Set" above "Settings" for "set" by how much of the text the query covers', () => {
    expect(fuzzyScore('Set', 'set')).toBeGreaterThan(fuzzyScore('Settings', 'set'));
    expect(fuzzyScore('Set up', 'set')).toBeGreaterThan(fuzzyScore('Settings', 'set'));
  });

  it('gives word starts and runs a bonus, so "gp" finds "Git push" above "grape"', () => {
    expect(fuzzyScore('Git push', 'gp')).toBeGreaterThan(fuzzyScore('grape', 'gp'));
  });

  it('ranks a query with one transposition ("teh" finds "the") below exact and prefix matches', () => {
    const typo = fuzzyScore('the', 'teh');
    expect(typo).toBeGreaterThan(0);
    expect(typo).toBeLessThan(fuzzyScore('teh', 'teh'));
    expect(typo).toBeLessThan(fuzzyScore('Tehran weather desk', 'teh'));
    // Below every letters-in-order match too, so a real match always outranks a typo.
    expect(typo).toBeLessThan(fuzzyScore('tech', 'teh'));
    expect(fuzzyScore('the', 'th')).toBeGreaterThan(typo);
    // Two letters swapped is noise below three letters.
    expect(fuzzyScore('ab', 'ba')).toBe(0);
  });

  it('agrees with matchRanges: a score above 0 always has ranges to highlight', () => {
    const labels = ['The weekly digest', 'Git push', 'Café orders', '東京の京都', 'Delivery 🚚 tracker', 'invoiceMatcher'];
    const queries = ['teh', 'gp', 'cafe', '京', '🚚', 'mtch', 'xyz', 'gpx'];
    for (const label of labels) {
      for (const query of queries) {
        expect(fuzzyScore(label, query, { locale: 'ja' }) > 0, `${label} / ${query}`).toBe(matchRanges(label, query, 'fuzzy', { locale: 'ja' }).length > 0);
      }
    }
  });

  it('scores a segmenter word start in Japanese as a word start, not a mid-word substring', () => {
    expect(fuzzyScore('東京の京都', '京', { locale: 'ja' })).toBeGreaterThanOrEqual(0.75);
  });

  it('fuzzyFilter counts a keyword a little less than the label', () => {
    expect(fuzzyFilter({ label: 'Billing agent', keywords: ['invoices'] }, 'invoices')).toBeCloseTo(0.95);
    expect(fuzzyFilter({ label: 'Invoices', keywords: ['invoices'] }, 'invoices')).toBe(1);
  });
});

interface Row {
  name: string;
  owner?: string;
  keywords?: string[];
  children?: Row[];
}

const ROWS: Row[] = [
  { name: 'Billing agent', owner: 'Ana Lopez' },
  { name: 'Café orders agent', owner: 'Sam Lee', keywords: ['coffee'] },
  { name: 'Support triage', owner: 'Zoë Brandt' },
  { name: 'Git push reviewer', owner: 'Kai Ito' },
];

describe('filterItems', () => {
  it('keeps every item in source order for an empty query', () => {
    const results = filterItems(ROWS, '  ', { text: (row) => row.name });
    expect(results.map((result) => result.item.name)).toEqual(ROWS.map((row) => row.name));
    expect(results.every((result) => result.score === 1 && result.matched)).toBe(true);
  });

  it('matches any field, folds accents, and reports the field and ranges to highlight', () => {
    const [hit, ...rest] = filterItems(ROWS, 'zoe', { text: (row) => [row.name, row.owner] });
    expect(rest).toEqual([]);
    expect(hit?.item.name).toBe('Support triage');
    expect(hit?.field).toBe(1);
    expect(hit?.ranges).toEqual([{ start: 0, end: 3 }]);
  });

  it('finds an item by a keyword, with no ranges', () => {
    const [hit] = filterItems(ROWS, 'coffee', { text: (row) => row.name, keywords: (row) => row.keywords });
    expect(hit?.item.name).toBe('Café orders agent');
    expect(hit?.field).toBe(-1);
    expect(hit?.ranges).toEqual([]);
  });

  it('keeps source order by default and ranks best first for fuzzy or with sort', () => {
    const items: Row[] = [{ name: 'Rushpush' }, { name: 'Push' }, { name: 'Git push' }];
    expect(filterItems(items, 'push', { text: (row) => row.name }).map((r) => r.item.name)).toEqual(['Rushpush', 'Push', 'Git push']);
    expect(filterItems(items, 'push', { text: (row) => row.name, mode: 'fuzzy' }).map((r) => r.item.name)).toEqual(['Push', 'Git push', 'Rushpush']);
    expect(filterItems(items, 'push', { text: (row) => row.name, sort: true, limit: 1 }).map((r) => r.item.name)).toEqual(['Push']);
  });

  it('menu preset: a matching parent keeps its whole submenu; a matching child keeps its parent', () => {
    const tree: Row[] = [
      { name: 'Share', children: [{ name: 'Copy link' }, { name: 'Email' }] },
      { name: 'Export', children: [{ name: 'CSV' }, { name: 'Sheets' }] },
      { name: 'Delete' },
    ];
    const options = { ...MATCH_PRESETS.menu, text: (row: Row) => row.name, children: (row: Row) => row.children };
    const byParent = filterItems(tree, 'share', options);
    expect(byParent.map((r) => r.item.name)).toEqual(['Share']);
    expect(byParent[0]?.children.map((r) => r.item.name)).toEqual(['Copy link', 'Email']);
    expect(byParent[0]?.children.every((r) => !r.matched && r.score === 0)).toBe(true);
    const byChild = filterItems(tree, 'csv', options);
    expect(byChild.map((r) => r.item.name)).toEqual(['Export']);
    expect(byChild[0]?.matched).toBe(false);
    expect(byChild[0]?.children.map((r) => r.item.name)).toEqual(['CSV']);
  });

  it('drops ancestors when keepAncestors is false and filters children when keepChildrenOfMatch is false', () => {
    const tree: Row[] = [{ name: 'Share', children: [{ name: 'Share link' }, { name: 'Email' }] }];
    const strict = filterItems(tree, 'share', { text: (row) => row.name, children: (row) => row.children, keepChildrenOfMatch: false });
    expect(strict[0]?.children.map((r) => r.item.name)).toEqual(['Share link']);
    expect(filterItems(tree, 'email', { text: (row) => row.name, children: (row) => row.children, keepAncestors: false })).toEqual([]);
  });

  it('ask preset needs every word at a word start (askResolver prefixMatch)', () => {
    const options = { ...MATCH_PRESETS.ask, text: (row: Row) => row.name };
    expect(filterItems(ROWS, 'rev git', options).map((r) => r.item.name)).toEqual(['Git push reviewer']);
    expect(filterItems(ROWS, 'iew', options)).toEqual([]);
  });

  it('matches across 10k labels consistently using cached fold state', () => {
    const words = ['billing', 'café', 'support', 'triage', 'push', 'reviewer', 'Straße', '東京', 'digest', 'orders'];
    const labels = Array.from({ length: 10_000 }, (_, index) => `${words[index % 10]} ${words[(index * 7) % 10]} agent ${index}`);
    const items = labels.map((name) => ({ name }));
    // The first call folds every label once; subsequent queries reuse cached folds.
    filterItems(items, 'b', { text: (row) => row.name, mode: 'fuzzy' });
    for (const query of ['bi', 'bil', 'bill', 'rvw', 'push dig', 'tirage']) {
      const results = filterItems(items, query, { text: (row) => row.name, mode: 'fuzzy' });
      expect(results.length, query).toBeGreaterThan(0);
    }
  });
});

describe('createResultAnnouncer', () => {
  it('speaks the Ask bar wording 400ms after typing pauses, and only the latest result', () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const announcer = createResultAnnouncer({ speak: (message) => spoken.push(message) });
    announcer.update({ count: 5, first: 'Billing agent' });
    vi.advanceTimersByTime(399);
    announcer.update({ count: 1, first: 'Billing agent' });
    vi.advanceTimersByTime(399);
    expect(spoken).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(spoken).toEqual([sdkTextResults({ count: 1, first: 'Billing agent' })]);
    expect(spoken[0]).toBe('1 result. First: Billing agent');
  });

  it('says nothing found, and does not repeat the same message for a keystroke that changes nothing', () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const announcer = createResultAnnouncer({ speak: (message) => spoken.push(message), delay: 10 });
    announcer.update({ count: 0 });
    vi.advanceTimersByTime(10);
    announcer.update({ count: 0 });
    vi.advanceTimersByTime(10);
    expect(spoken).toEqual([sdkTextNoResults()]);
    announcer.reset();
    announcer.update({ count: 0 });
    vi.advanceTimersByTime(10);
    expect(spoken).toHaveLength(2);
  });

  it('takes messages from the caller and leaves no timer after destroy', () => {
    vi.useFakeTimers();
    const spoken: string[] = [];
    const announcer = createResultAnnouncer({ speak: (message) => spoken.push(message), messages: { results: ({ count }) => `n=${count}` } });
    announcer.update({ count: 2 });
    expect(vi.getTimerCount()).toBe(1);
    announcer.destroy();
    expect(vi.getTimerCount()).toBe(0);
    announcer.update({ count: 3 });
    vi.runAllTimers();
    expect(spoken).toEqual(['n=3']);
  });
});
