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

import { describe, expect, it, vi } from 'vitest';
import { createFolder, foldText, matchesText, matchRanges, matchSegments, type MatchRange } from '../match.ts';

const marked = (text: string, ranges: MatchRange[]) =>
  matchSegments(text, ranges)
    .map((segment) => (segment.match ? `[${segment.text}]` : segment.text))
    .join('');

describe('folding', () => {
  const en = createFolder('en-US');

  it('folds case and accents the way the collator does, letters NFD cannot take apart included', () => {
    expect(en.fold('Łódź').text).toBe('lodz');
    expect(en.fold('Øresund').text).toBe('oresund');
    expect(en.fold('Café').text).toBe('cafe');
    expect(en.fold('đ').text).toBe('d');
  });

  it('keeps letters apart where the language does: Swedish ä is not a, Danish ø is not o', () => {
    expect(createFolder('sv').fold('ä').text).toBe('ä');
    expect(createFolder('da').fold('Øresund').text).toBe('øresund');
    expect(createFolder('fr').fold('ä').text).toBe('a');
  });

  it('follows German search collation: "Mueller" finds "Müller", and the bare vowel does not', () => {
    expect(matchRanges('Müller support', 'mueller', 'contains', { locale: 'de-DE' })).toEqual([{ start: 0, end: 6 }]);
    expect(matchRanges('Müller support', 'muller', 'contains', { locale: 'de-DE' })).toEqual([]);
    expect(matchRanges('Müller support', 'muller', 'contains', { locale: 'en-US' })).toEqual([{ start: 0, end: 6 }]);
  });

  it('lowercases the Turkish way in Turkish', () => {
    expect(createFolder('tr').fold('ISTANBUL').text).toBe('ıstanbul');
    expect(en.fold('ISTANBUL').text).toBe('istanbul');
  });

  it('expands letters the collator spells with two: ß finds "ss", æ finds "ae"', () => {
    expect(en.fold('Straße').text).toBe('strasse');
    expect(en.fold('æble').text).toBe('aeble');
    expect(matchRanges('Straße route planner', 'strasse', 'contains', { locale: 'en-US' })).toEqual([{ start: 0, end: 6 }]);
  });

  it('folds full-width letters and half-width katakana to their usual forms', () => {
    expect(en.fold('ＡＢＣ').text).toBe('abc');
    expect(en.fold('ｶﾀｶﾅ').text).toBe('カタカナ');
  });

  it('matches a decomposed accent (e + U+0301) against a composed query and highlights the whole letter', () => {
    const text = 'e\u0301cole';
    expect(en.fold(text).text).toBe('ecole');
    expect(matchRanges(text, 'école', 'contains', { locale: 'en-US' })).toEqual([{ start: 0, end: 6 }]);
    expect(matchRanges(text, 'é', 'contains', { locale: 'en-US' })).toEqual([{ start: 0, end: 2 }]);
  });

  it('maps every folded unit back to its source range', () => {
    const folded = en.fold('Straße');
    expect(folded.text.length).toBe(7);
    expect(Array.from(folded.starts ?? [])).toEqual([0, 1, 2, 3, 4, 4, 5]);
    expect(Array.from(folded.ends ?? [])).toEqual([1, 2, 3, 4, 5, 5, 6]);
    expect(en.fold('plain ascii').starts).toBeNull();
  });

  it('keeps its text cache bounded, so labels that come and go cannot grow it forever', () => {
    const folder = createFolder('en-US');
    for (let index = 0; index < 50_010; index++) folder.fold(`label ${index}`);
    expect(folder.fold('label 50009').text).toBe('label 50009');
  });

  it('follows a change of the person language on the next call, with no languagechange listener', () => {
    vi.stubGlobal('navigator', { languages: ['sv-SE'] });
    expect(foldText('ä')).toBe('ä');
    vi.stubGlobal('navigator', { languages: ['fr-FR'] });
    expect(foldText('ä')).toBe('a');
    vi.unstubAllGlobals();
  });
});

describe('matchRanges', () => {
  it('contains marks the first place the text appears, in the original text', () => {
    expect(marked('Café orders agent', matchRanges('Café orders agent', 'cafe'))).toBe('[Café] orders agent');
    expect(marked('Support triage', matchRanges('Support triage', 'port'))).toBe('Sup[port] triage');
  });

  it('startsWith marks the start, past a label leading spaces', () => {
    expect(matchRanges('  Billing agent', 'bill', 'startsWith')).toEqual([{ start: 2, end: 6 }]);
    expect(matchRanges('Billing agent', 'agent', 'startsWith')).toEqual([]);
  });

  it('fuzzy prefers a word start, then marks each letter, joining neighbours', () => {
    expect(marked('Rush push', matchRanges('Rush push', 'ush', 'fuzzy'))).toBe('R[ush] push');
    expect(marked('Git push reviewer', matchRanges('Git push reviewer', 'push', 'fuzzy'))).toBe('Git [push] reviewer');
    expect(marked('Git push reviewer', matchRanges('Git push reviewer', 'gpr', 'fuzzy'))).toBe('[G]it [p]ush [r]eviewer');
    expect(marked('Git push', matchRanges('Git push', 'git ps', 'fuzzy'))).toBe('[Git] [p]u[s]h');
  });

  it('words mode needs every query word at a word start, in any order (the Ask bar rule)', () => {
    expect(marked('Git push reviewer', matchRanges('Git push reviewer', 'rev git', 'words'))).toBe('[Git] push [rev]iewer');
    expect(matchRanges('Git push reviewer', 'ush', 'words')).toEqual([]);
    expect(matchRanges('Git push reviewer', 'git zzz', 'words')).toEqual([]);
  });

  it('finds camel-case humps as word starts', () => {
    expect(marked('invoiceMatcher', matchRanges('invoiceMatcher', 'mat', 'words'))).toBe('invoice[Mat]cher');
  });

  it('finds "京" at the word start of 京都 in 東京の京都, using segmenter word boundaries', () => {
    expect(matchRanges('東京の京都', '京', 'fuzzy', { locale: 'ja' })).toEqual([{ start: 3, end: 4 }]);
    expect(matchRanges('東京の京都', '京', 'contains', { locale: 'ja' })).toEqual([{ start: 1, end: 2 }]);
    expect(matchesText('東京の京都 concierge', '京都 con', 'words', { locale: 'ja' })).toBe(true);
  });

  it('highlights a whole emoji or grapheme cluster, never half of a surrogate pair', () => {
    const family = 'Delivery 👩‍👩‍👧 tracker';
    const [range] = matchRanges(family, '👩', 'contains');
    expect(family.slice(range?.start, range?.end)).toBe('👩‍👩‍👧');
    const flag = 'Ferry 🇩🇰 desk';
    for (const { start, end } of matchRanges(flag, '🇩', 'contains')) expect(flag.slice(start, end)).toBe('🇩🇰');
    const truck = 'Delivery 🚚 tracker';
    const [only] = matchRanges(truck, '🚚', 'fuzzy');
    expect(truck.slice(only?.start, only?.end)).toBe('🚚');
  });

  it('gives no ranges for an empty query or no match', () => {
    expect(matchRanges('Billing agent', '   ')).toEqual([]);
    expect(matchRanges('Billing agent', 'zzz', 'fuzzy')).toEqual([]);
    expect(matchesText('Billing agent', '')).toBe(true);
  });

  it('trims the query and collapses its inner spaces', () => {
    expect(matchRanges('Git push', '  git   push ')).toEqual([{ start: 0, end: 8 }]);
  });

  it('marks a one-transposition typo in fuzzy mode, so the score and the ranges agree', () => {
    expect(marked('The weekly digest', matchRanges('The weekly digest', 'teh', 'fuzzy'))).toBe('[The] weekly digest');
    expect(matchRanges('The weekly digest', 'teh', 'contains')).toEqual([]);
  });
});

describe('matchSegments', () => {
  it('splits text into matched and unmatched pieces, keeping the trailing text', () => {
    expect(matchSegments('Billing agent', [{ start: 0, end: 4 }])).toEqual([
      { text: 'Bill', match: true },
      { text: 'ing agent', match: false },
    ]);
  });

  it('gives one unmatched segment without ranges', () => {
    expect(matchSegments('Billing', [])).toEqual([{ text: 'Billing', match: false }]);
  });

  it('sorts, clamps and joins unsorted or overlapping ranges', () => {
    expect(
      matchSegments('abcdef', [
        { start: 4, end: 99 },
        { start: 0, end: 2 },
        { start: 1, end: 3 },
        { start: -5, end: 0 },
      ]),
    ).toEqual([
      { text: 'abc', match: true },
      { text: 'd', match: false },
      { text: 'ef', match: true },
    ]);
  });
});
