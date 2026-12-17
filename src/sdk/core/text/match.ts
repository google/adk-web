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

// How text matches what a person typed, in their language. Folding asks `Intl.Collator` (base sensitivity) which
// case, accent and width differences don't count there, one cluster (a letter and its combining marks) at a time,
// and keeps a map from every folded unit back to the cluster it came from. So a folded text may be longer or shorter
// than its source ("ß" folds to "ss", "e" plus a combining accent to "e") and a match still maps back to a range of
// the label. Ranges snap outward to grapheme clusters, so a highlight never cuts an emoji or a surrogate pair in
// half. Word starts come from separators and camel case, and from `Intl.Segmenter` for scripts written without
// spaces (Chinese, Japanese, Thai). Pure functions with bounded caches; nothing touches the DOM.

import { userLocale } from './locale.ts';

/** A matched part of a text, from `start` up to `end`, as `slice` takes them (UTF-16 indexes into the source). */
export interface MatchRange {
  start: number;
  end: number;
}

/** A piece of a text and whether the query matched it, in order: render matched pieces in a `<mark>`. */
export interface MatchSegment {
  text: string;
  match: boolean;
}

/**
 * How a query matches a text. `contains`: the first place it appears. `startsWith`: the start (past leading
 * spaces). `words`: every word of the query starts a word of the text, in any order (the Ask bar's rule).
 * `fuzzy`: the whole query where it appears (a word start preferred), else its letters in order, else the query
 * with two neighbouring letters swapped ("teh" finds "the").
 */
export type MatchMode = 'contains' | 'startsWith' | 'words' | 'fuzzy';

export interface MatchOptions {
  /** The language to fold case and accents in. Defaults to the person's (`userLocale()`), read per call. */
  locale?: string;
}

/** Text folded for matching, with each folded UTF-16 unit mapped back to the source range it came from. */
export interface FoldedText {
  readonly source: string;
  readonly text: string;
  /** Source start of each folded unit; null when folding kept every unit in place (ASCII text). */
  readonly starts: Int32Array | null;
  /** Source end of each folded unit; null when folding kept every unit in place. */
  readonly ends: Int32Array | null;
}

/** Folds texts in one locale, with caches for clusters and texts. */
export interface Folder {
  readonly locale: string | undefined;
  fold(text: string): FoldedText;
  /** A query folded the way `fold` folds labels: trimmed, inner spaces collapsed to one. */
  foldQuery(query: string): string;
}

/** How well a query matched, best first. Scores are derived from the tier (`fuzzy.ts`). */
export type MatchTier = 'exact' | 'prefix' | 'word' | 'substring' | 'words' | 'letters' | 'transposed';

/** What `locateMatch` found: its tier and the folded ranges, plus word-start bonuses for letter matches. */
export interface LocatedMatch {
  tier: MatchTier;
  /** Ranges in the folded text; `sourceRanges` maps them back. */
  ranges: MatchRange[];
  /** For `letters`: word-start and run bonuses, and how many letters matched. */
  bonus: number;
  letters: number;
}

// Internal: a folded text with lazily computed word starts and grapheme boundaries.
interface Folded extends FoldedText {
  words?: Uint8Array;
  graphemes?: Uint8Array | null;
}

const ASCII = /^[\x00-\x7f]*$/;
const MARKS = /\p{M}+/gu;
const MARK = /^\p{M}$/u;
const LATIN = /^\p{Script=Latin}$/u;
const SEPARATOR = /^[\s\p{P}\p{S}]$/u;
const UPPER = /^\p{Lu}$/u;
const LOWER = /^\p{Ll}$/u;
// Scripts written without spaces between words: their word starts come from `Intl.Segmenter`.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
// Locales whose lowercase differs from the default one (Turkish dotless i).
const SPECIAL_CASE = /^(tr|az|lt)(-|$)/i;
// Latin letters the collator may equate with two letters, tried after the single letters.
const EXPANSIONS: Readonly<Record<string, string>> = {
  ß: 'ss',
  ẞ: 'ss',
  æ: 'ae',
  Æ: 'ae',
  œ: 'oe',
  Œ: 'oe',
  ĳ: 'ij',
  Ĳ: 'ij',
  þ: 'th',
  Þ: 'th',
  // German search collation equates the umlauts with their two-letter spellings, not with the bare vowel.
  ä: 'ae',
  Ä: 'ae',
  ö: 'oe',
  Ö: 'oe',
  ü: 'ue',
  Ü: 'ue',
};
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** Bounded, so labels that come and go can't grow a cache forever. */
const TEXT_CACHE_LIMIT = 50_000;
const FOLDER_CACHE_LIMIT = 16;

const codePointLength = (text: string, index: number) => {
  const code = text.charCodeAt(index);
  return code >= 0xd800 && code <= 0xdbff && index + 1 < text.length ? 2 : 1;
};

const isMarkAt = (text: string, index: number) => {
  const code = text.charCodeAt(index);
  if (code < 0x300) return false;
  return MARK.test(text.slice(index, index + codePointLength(text, index)));
};

type SegmenterLike = { segment(text: string): Iterable<{ index: number; isWordLike?: boolean }> };
type SegmenterCtor = new (locale: string | undefined, options: { granularity: 'word' | 'grapheme' }) => SegmenterLike;

const segmenterCtor = (): SegmenterCtor | undefined => (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;

/** Creates a folder for one locale: `createFolder('sv').fold('ä').text` is "ä", while English folds it to "a". */
export function createFolder(locale?: string): Folder {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', usage: 'search' });
  const lower = locale && SPECIAL_CASE.test(locale) ? (text: string) => text.toLocaleLowerCase(locale) : (text: string) => text.toLowerCase();
  const clusters = new Map<string, string>();
  const texts = new Map<string, Folded>();
  const same = (a: string, b: string) => collator.compare(a, b) === 0;

  function foldCluster(cluster: string): string {
    const cached = clusters.get(cluster);
    if (cached !== undefined) return cached;
    const composed = cluster.normalize('NFC');
    const lowered = lower(composed);
    // Compatibility forms too, so full-width "Ａ" folds to "a" and half-width katakana to full width.
    const stripped = lower(composed.normalize('NFKD').replace(MARKS, ''));
    let folded: string | undefined;
    if (stripped && stripped !== lowered && same(composed, stripped)) {
      folded = stripped;
    } else if (composed.length <= 2 && [...composed].length === 1 && composed > '\x7f' && LATIN.test(composed)) {
      // Letters NFKD can't take apart (ø, ł, đ), and ones the collator spells with two (ß).
      folded = [...LETTERS].find((letter) => same(composed, letter));
      const expansion = EXPANSIONS[composed];
      if (folded === undefined && expansion && same(composed, expansion)) folded = expansion;
    }
    folded ??= lowered || cluster;
    clusters.set(cluster, folded);
    return folded;
  }

  function fold(text: string): FoldedText {
    const cached = texts.get(text);
    if (cached) return cached;
    let folded: Folded;
    if (ASCII.test(text)) {
      const lowered = lower(text);
      folded = lowered.length === text.length ? { source: text, text: lowered, starts: null, ends: null } : mapped(text);
    } else {
      folded = mapped(text);
    }
    if (texts.size >= TEXT_CACHE_LIMIT) texts.clear();
    texts.set(text, folded);
    return folded;
  }

  function mapped(text: string): Folded {
    let out = '';
    const starts: number[] = [];
    const ends: number[] = [];
    let index = 0;
    while (index < text.length) {
      const begin = index;
      index += codePointLength(text, index);
      while (index < text.length && isMarkAt(text, index)) index += codePointLength(text, index);
      const code = text.charCodeAt(begin);
      const piece = index - begin === 1 && code < 0x80 ? lower(text[begin] as string) : foldCluster(text.slice(begin, index));
      out += piece;
      for (let unit = 0; unit < piece.length; unit++) {
        starts.push(begin);
        ends.push(index);
      }
    }
    return { source: text, text: out, starts: Int32Array.from(starts), ends: Int32Array.from(ends) };
  }

  return {
    locale,
    fold,
    foldQuery: (query) => fold(query.trim().replace(/\s+/g, ' ')).text.trim(),
  };
}

const folders = new Map<string, Folder>();

/** The folder for a locale, made once (a small bounded cache). Without one, the person's language, read per call. */
export function folderFor(locale?: string): Folder {
  const key = locale ?? userLocale() ?? '';
  let folder = folders.get(key);
  if (!folder) {
    if (folders.size >= FOLDER_CACHE_LIMIT) folders.clear();
    folder = createFolder(key || undefined);
    folders.set(key, folder);
  }
  return folder;
}

/** Text folded for matching: case, accents and widths that don't count in the language are gone. */
export const foldText = (text: string, locale?: string): string => folderFor(locale).fold(text).text;

const sourceStart = (folded: FoldedText, index: number) => (folded.starts ? (folded.starts[index] ?? folded.source.length) : index);
const sourceEnd = (folded: FoldedText, index: number) => (folded.ends ? (folded.ends[index] ?? folded.source.length) : index + 1);

const segmenters = new Map<string, SegmenterLike | null>();
function segmenterFor(locale: string | undefined, granularity: 'word' | 'grapheme'): SegmenterLike | null {
  const key = `${granularity}:${locale ?? ''}`;
  if (!segmenters.has(key)) {
    const Ctor = segmenterCtor();
    let made: SegmenterLike | null;
    try {
      made = Ctor ? new Ctor(locale, { granularity }) : null;
    } catch {
      made = null;
    }
    segmenters.set(key, made);
  }
  return segmenters.get(key) ?? null;
}

type CharKind = 'separator' | 'upper' | 'lower' | 'mark' | 'other';
function kindOf(char: string): CharKind {
  const code = char.charCodeAt(0);
  if (code < 0x80) {
    if (code >= 97 && code <= 122) return 'lower';
    if (code >= 65 && code <= 90) return 'upper';
    if (code >= 48 && code <= 57) return 'other';
    return 'separator';
  }
  if (MARK.test(char)) return 'mark';
  if (SEPARATOR.test(char)) return 'separator';
  if (UPPER.test(char)) return 'upper';
  if (LOWER.test(char)) return 'lower';
  return 'other';
}

/** Word starts in source indexes: after a separator, at a camel-case hump, and at segmenter word boundaries. */
function sourceWordStarts(source: string, locale: string | undefined): Uint8Array {
  const starts = new Uint8Array(source.length + 1);
  let previous: CharKind = 'separator';
  for (let index = 0; index < source.length; ) {
    const size = codePointLength(source, index);
    const kind = kindOf(source.slice(index, index + size));
    if (kind !== 'separator' && kind !== 'mark' && (previous === 'separator' || (previous === 'lower' && kind === 'upper'))) {
      starts[index] = 1;
    }
    if (kind !== 'mark') previous = kind;
    index += size;
  }
  if (UNSPACED.test(source)) {
    const segmenter = segmenterFor(locale, 'word');
    if (segmenter) for (const segment of segmenter.segment(source)) if (segment.isWordLike !== false) starts[segment.index] = 1;
  }
  return starts;
}

function wordStarts(folded: Folded, locale: string | undefined): Uint8Array {
  if (folded.words) return folded.words;
  const source = sourceWordStarts(folded.source, locale);
  const words = new Uint8Array(folded.text.length);
  for (let index = 0; index < folded.text.length; index++) {
    const start = sourceStart(folded, index);
    const first = index === 0 || sourceStart(folded, index - 1) !== start;
    if (first && source[start]) words[index] = 1;
  }
  folded.words = words;
  return words;
}

/** Grapheme boundaries in source indexes (1 where a cluster starts or the text ends); null for ASCII text. */
function graphemeBoundaries(folded: Folded): Uint8Array | null {
  if (folded.graphemes !== undefined) return folded.graphemes;
  const { source } = folded;
  if (!folded.starts) return (folded.graphemes = null);
  const bounds = new Uint8Array(source.length + 1);
  bounds[source.length] = 1;
  const segmenter = segmenterFor(undefined, 'grapheme');
  if (segmenter) {
    for (const segment of segmenter.segment(source)) bounds[segment.index] = 1;
  } else {
    // No segmenter: never split a surrogate pair, a letter from its marks, or an emoji joined with ZWJ.
    let joined = false;
    for (let index = 0; index < source.length; ) {
      const size = codePointLength(source, index);
      const code = source.codePointAt(index) ?? 0;
      const extends_ = isMarkAt(source, index) || code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f) || (code >= 0x1f3fb && code <= 0x1f3ff);
      if (!extends_ && !joined) bounds[index] = 1;
      joined = code === 0x200d;
      index += size;
    }
  }
  return (folded.graphemes = bounds);
}

const leadingSpaces = (text: string) => {
  let index = 0;
  while (index < text.length && text.charCodeAt(index) <= 32) index++;
  return index;
};

/** The first place `needle` starts a word at or after `from`, or -1. */
function wordStartIndex(text: string, needle: string, words: Uint8Array, from: number): number {
  for (let index = text.indexOf(needle, from); index !== -1; index = text.indexOf(needle, index + 1)) {
    if (words[index]) return index;
  }
  return -1;
}

/** The query's letters in order (spaces only separate words), with neighbours joined into one range. */
function letterMatch(folded: Folded, needle: string, locale: string | undefined): LocatedMatch | null {
  const text = folded.text;
  const ranges: MatchRange[] = [];
  let position = 0;
  let previous = -2;
  let bonus = 0;
  let letters = 0;
  let words: Uint8Array | undefined;
  for (let index = 0; index < needle.length; index++) {
    const char = needle[index] as string;
    if (char === ' ') continue;
    const found = text.indexOf(char, position);
    if (found === -1) return null;
    words ??= wordStarts(folded, locale);
    letters++;
    if (words[found]) bonus++;
    if (found === previous + 1) bonus++;
    const last = ranges[ranges.length - 1];
    if (last && last.end === found) last.end = found + 1;
    else ranges.push({ start: found, end: found + 1 });
    previous = found;
    position = found + 1;
  }
  return letters ? { tier: 'letters', ranges, bonus, letters } : null;
}

/** The query with one pair of neighbouring letters swapped, found anywhere (a word start preferred). */
function transposedMatch(folded: Folded, needle: string, locale: string | undefined): LocatedMatch | null {
  if (needle.replace(/ /g, '').length < 3) return null;
  const text = folded.text;
  for (let index = 0; index + 1 < needle.length; index++) {
    const a = needle[index] as string;
    const b = needle[index + 1] as string;
    if (a === b || a === ' ' || b === ' ') continue;
    const swapped = needle.slice(0, index) + b + a + needle.slice(index + 2);
    const at = text.indexOf(swapped);
    if (at === -1) continue;
    const word = wordStartIndex(text, swapped, wordStarts(folded, locale), at);
    const start = word === -1 ? at : word;
    return { tier: 'transposed', ranges: [{ start, end: start + swapped.length }], bonus: 0, letters: 0 };
  }
  return null;
}

const single = (tier: MatchTier, start: number, length: number): LocatedMatch => ({
  tier,
  ranges: [{ start, end: start + length }],
  bonus: 0,
  letters: 0,
});

/**
 * Finds a folded query in a folded text by `mode`, or null. Shared by `matchRanges` and `fuzzyScore`, so a score
 * above 0 always comes with ranges to highlight, and the other way round.
 */
export function locateMatch(foldedText: FoldedText, needle: string, mode: MatchMode, locale?: string): LocatedMatch | null {
  const folded = foldedText as Folded;
  const text = folded.text;
  if (!needle) return null;
  const lead = leadingSpaces(text);
  const whole = () => text.trim() === needle;
  if (mode === 'startsWith') {
    return text.startsWith(needle, lead) ? single(whole() ? 'exact' : 'prefix', lead, needle.length) : null;
  }
  if (mode === 'words') {
    const words = wordStarts(folded, locale);
    const ranges: MatchRange[] = [];
    for (const term of needle.split(' ')) {
      if (!term) continue;
      const at = wordStartIndex(text, term, words, 0);
      if (at === -1) return null;
      ranges.push({ start: at, end: at + term.length });
    }
    if (!ranges.length) return null;
    const first = ranges[0] as MatchRange;
    const tier: MatchTier = ranges.length === 1 ? (whole() ? 'exact' : first.start === lead ? 'prefix' : 'word') : 'words';
    return { tier, ranges: mergeRanges(ranges), bonus: 0, letters: 0 };
  }
  const at = text.indexOf(needle);
  if (at !== -1) {
    if (whole()) return single('exact', lead, needle.length);
    if (at === lead) return single('prefix', at, needle.length);
    const word = wordStartIndex(text, needle, wordStarts(folded, locale), at);
    if (word !== -1) return single('word', mode === 'fuzzy' ? word : at, needle.length);
    return single('substring', at, needle.length);
  }
  if (mode !== 'fuzzy') return null;
  return letterMatch(folded, needle, locale) ?? transposedMatch(folded, needle, locale);
}

/** Sorted, with overlapping and touching ranges joined. */
function mergeRanges(ranges: readonly MatchRange[]): MatchRange[] {
  const sorted = ranges.filter((range) => range.end > range.start).sort((a, b) => a.start - b.start);
  const out: MatchRange[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else out.push({ start: range.start, end: range.end });
  }
  return out;
}

/** Folded ranges mapped back to the source, snapped outward to whole grapheme clusters, then joined. */
export function sourceRanges(foldedText: FoldedText, ranges: readonly MatchRange[]): MatchRange[] {
  const folded = foldedText as Folded;
  const bounds = graphemeBoundaries(folded);
  const length = folded.source.length;
  return mergeRanges(
    ranges.map(({ start, end }) => {
      let from = sourceStart(folded, start);
      let to = sourceEnd(folded, end - 1);
      if (bounds) {
        while (from > 0 && !bounds[from]) from--;
        while (to < length && !bounds[to]) to++;
      }
      return { start: from, end: to };
    }),
  );
}

/**
 * The ranges of `text` that `query` matched, the way a filter in `mode` matches, in source indexes. Empty when
 * nothing matched (or only a keyword did). Case, accents and widths fold in the person's language (or `locale`).
 */
export function matchRanges(text: string, query: string, mode: MatchMode = 'contains', options: MatchOptions = {}): MatchRange[] {
  const folder = folderFor(options.locale);
  const needle = folder.foldQuery(query);
  if (!needle) return [];
  const folded = folder.fold(text);
  const found = locateMatch(folded, needle, mode, folder.locale);
  return found ? sourceRanges(folded, found.ranges) : [];
}

/** Whether `query` matches `text` in `mode`. An empty query matches everything. */
export function matchesText(text: string, query: string, mode: MatchMode = 'contains', options: MatchOptions = {}): boolean {
  const folder = folderFor(options.locale);
  const needle = folder.foldQuery(query);
  return !needle || locateMatch(folder.fold(text), needle, mode, folder.locale) !== null;
}

/**
 * Text split into the pieces a query matched and the pieces it didn't, in order. Ranges may come unsorted or
 * overlapping; they are clamped to the text and joined.
 */
export function matchSegments(text: string, ranges: readonly MatchRange[]): MatchSegment[] {
  const clean = mergeRanges(
    ranges.map((range) => ({ start: Math.max(0, Math.min(text.length, range.start)), end: Math.max(0, Math.min(text.length, range.end)) })),
  );
  if (!clean.length) return [{ text, match: false }];
  const segments: MatchSegment[] = [];
  let position = 0;
  for (const { start, end } of clean) {
    if (start > position) segments.push({ text: text.slice(position, start), match: false });
    segments.push({ text: text.slice(start, end), match: true });
    position = end;
  }
  if (position < text.length) segments.push({ text: text.slice(position), match: false });
  return segments;
}
