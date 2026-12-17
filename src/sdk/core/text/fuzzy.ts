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

// Scoring, filtering and announcing what a search finds. `fuzzyScore` ranks one text, from 0 (no match) to 1 (the
// same text), by tier: the whole text, a prefix, a word start, any substring, the letters in order (with bonuses for
// word starts and runs, so "gp" finds "Git push"), then one swapped pair of letters ("teh" finds "the"), always
// below every real match. `filterItems` is the one filter behind every search box: fields, keywords, trees (a
// parent kept for a matching child, or a matching parent keeping its children), ranges to highlight, and presets
// with ACC's current rules. Matching folds case and accents in the person's language (`match.ts`).

import { sdkTextNoResults, sdkTextResults } from '../../../copy/sdkText.ts';
import { announce } from '../kernel/announce.ts';
import { messagesOf } from '../kernel/messages.ts';
import { folderFor, locateMatch, sourceRanges, type FoldedText, type LocatedMatch, type MatchMode, type MatchOptions, type MatchRange } from './match.ts';

/** A small bonus for how much of the text the query covers, so "Set" ranks above "Settings" for "set". */
const coverage = (needle: string, folded: FoldedText) => (0.09 * needle.length) / Math.max(folded.text.trim().length, needle.length);

/** The score of a located match, by tier. Transposed matches stay under 0.1, below every letters-in-order match. */
export function scoreOfMatch(found: LocatedMatch | null, needle: string, folded: FoldedText): number {
  if (!found) return 0;
  switch (found.tier) {
    case 'exact':
      return 1;
    case 'prefix':
      return 0.9 + coverage(needle, folded);
    case 'word':
      return 0.75 + coverage(needle, folded);
    case 'words':
      return 0.7 + coverage(needle, folded);
    case 'substring':
      return 0.6 + coverage(needle, folded);
    case 'letters':
      return 0.1 + (0.4 * found.bonus) / (2 * found.letters);
    case 'transposed':
      return 0.05 + 0.04 * Math.min(1, needle.length / Math.max(1, folded.text.length));
  }
}

/** How well `text` matches `query`, from 0 (no match) to 1 (the same text), ignoring case and accents. */
export function fuzzyScore(text: string, query: string, options: MatchOptions = {}): number {
  const folder = folderFor(options.locale);
  const needle = folder.foldQuery(query);
  if (!needle) return 1;
  const folded = folder.fold(text);
  return scoreOfMatch(locateMatch(folded, needle, 'fuzzy', folder.locale), needle, folded);
}

/**
 * The best `fuzzyScore` over an item's label and keywords. A keyword counts a little less than the label (0.95), so
 * a label match wins a tie.
 */
export function fuzzyFilter(item: { label: string; keywords?: readonly string[] }, query: string, options: MatchOptions = {}): number {
  let best = fuzzyScore(item.label, query, options);
  for (const keyword of item.keywords ?? []) best = Math.max(best, fuzzyScore(keyword, query, options) * 0.95);
  return best;
}

export interface FilterItemsOptions<T> {
  /** The text a person searches: one string, or several fields (a name, an owner, a team). Empty fields are skipped. */
  text: (item: T) => string | readonly (string | null | undefined)[];
  /** Words that also find the item but are not shown; they score 0.95 of a label match and have no ranges. */
  keywords?: (item: T) => readonly string[] | undefined;
  /** Defaults to `contains`, today's rule in every ACC search. */
  mode?: MatchMode;
  /** Best score first (stable). Defaults to true for `fuzzy`, else source order. */
  sort?: boolean;
  /** Children of a tree item (a submenu, a trace span's children). */
  children?: (item: T) => readonly T[] | undefined;
  /** A matching parent keeps all its children (the menu's submenus). Defaults to true. */
  keepChildrenOfMatch?: boolean;
  /** A parent stays when one of its children matches (trace rows keep their ancestors). Defaults to true. */
  keepAncestors?: boolean;
  /** At most this many top-level results, after sorting. */
  limit?: number;
  locale?: string;
}

export interface FilterResult<T> {
  item: T;
  /** 0 to 1; 1 for every item when the query is empty; 0 when kept only for a child or by its parent. */
  score: number;
  /** Whether the item itself matched (not only kept for a child or by a matching parent). */
  matched: boolean;
  /** Which field of `text` matched best, or -1 (a keyword, or no match). */
  field: number;
  /** Ranges in that field's text, for `matchSegments`. */
  ranges: MatchRange[];
  children: FilterResult<T>[];
}

/**
 * Named presets with ACC's rules today. `menu`: the kit menu's search (a substring of the label or supporting text,
 * source order, a matching parent keeps its submenu, a matching child keeps its parent). `table`: the fleet, eval
 * and trace tables' substring filters. `ask`: the Ask bar's rule (every word of the query starts a word of the
 * label). `palette`: ranked fuzzy matching for a command palette. All of them fold case and accents, which ACC's
 * `toLowerCase().includes` copies did not.
 */
export const MATCH_PRESETS = {
  menu: { mode: 'contains', sort: false, keepChildrenOfMatch: true, keepAncestors: true },
  table: { mode: 'contains', sort: false },
  ask: { mode: 'words', sort: false },
  palette: { mode: 'fuzzy', sort: true },
} as const satisfies Record<string, Partial<FilterItemsOptions<unknown>>>;

const fieldsOf = (value: string | readonly (string | null | undefined)[]): readonly (string | null | undefined)[] =>
  typeof value === 'string' ? [value] : value;

/**
 * Filters (and with `sort`, ranks) items by what a person typed, with ranges to highlight. An empty query keeps
 * every item in source order. Walks trees through `children`.
 */
export function filterItems<T>(items: readonly T[], query: string, options: FilterItemsOptions<T>): FilterResult<T>[] {
  const folder = folderFor(options.locale);
  const needle = folder.foldQuery(query);
  const mode = options.mode ?? 'contains';
  const sort = options.sort ?? mode === 'fuzzy';
  const keepChildren = options.keepChildrenOfMatch ?? true;
  const keepAncestors = options.keepAncestors ?? true;

  const judge = (item: T): Pick<FilterResult<T>, 'score' | 'field' | 'ranges'> => {
    if (!needle) return { score: 1, field: -1, ranges: [] };
    let best = { score: 0, field: -1, ranges: [] as MatchRange[] };
    fieldsOf(options.text(item)).forEach((text, field) => {
      if (!text) return;
      const folded = folder.fold(text);
      const found = locateMatch(folded, needle, mode, folder.locale);
      const score = scoreOfMatch(found, needle, folded);
      if (found && score > best.score) best = { score, field, ranges: sourceRanges(folded, found.ranges) };
    });
    for (const keyword of options.keywords?.(item) ?? []) {
      const folded = folder.fold(keyword);
      const score = scoreOfMatch(locateMatch(folded, needle, mode, folder.locale), needle, folded) * 0.95;
      if (score > best.score) best = { score, field: -1, ranges: [] };
    }
    return best;
  };

  const visit = (list: readonly T[], forced: boolean): FilterResult<T>[] => {
    const out: FilterResult<T>[] = [];
    for (const item of list) {
      const verdict = judge(item);
      const matched = verdict.score > 0;
      const kids = options.children?.(item) ?? [];
      const children = kids.length ? visit(kids, forced || (matched && keepChildren)) : [];
      if (forced || matched || (keepAncestors && children.length)) {
        out.push({ item, ...verdict, score: matched ? verdict.score : 0, matched, children });
      }
    }
    return sort && needle ? out.sort((a, b) => b.score - a.score) : out;
  };

  const results = visit(items, false);
  return options.limit === undefined ? results : results.slice(0, Math.max(0, options.limit));
}

export type ResultMessages = {
  results: (result: { count: number; first?: string }) => string;
  noResults: () => string;
};

export interface ResultAnnouncerOptions {
  /** Milliseconds after the last update before speaking. Defaults to 400, the Ask bar's delay. */
  delay?: number;
  messages?: Partial<ResultMessages>;
  /** Speaks a message; defaults to the SDK's polite live region (`announce`). */
  speak?: (message: string) => void;
}

export interface ResultAnnouncer {
  /** Reports the latest result; speaks it after the delay unless another update comes first. */
  update(result: { count: number; first?: string }): void;
  /** Drops a pending message. */
  cancel(): void;
  /** Forgets the last message spoken, so the same one is read again. */
  reset(): void;
  destroy(): void;
}

/**
 * Tells a screen reader what a search found, once typing pauses: "3 results. First: Billing agent", or "No results".
 * The same message twice in a row is read once, so a keystroke that changes nothing stays quiet.
 */
export function createResultAnnouncer(options: ResultAnnouncerOptions = {}): ResultAnnouncer {
  const delay = options.delay ?? 400;
  const messages = messagesOf<ResultMessages>({ results: sdkTextResults, noResults: sdkTextNoResults }, options.messages);
  const speak = options.speak ?? ((message: string) => announce(message));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = '';
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    update(result) {
      cancel();
      const message = result.count > 0 ? messages.results(result) : messages.noResults();
      timer = setTimeout(() => {
        timer = undefined;
        if (message === last) return;
        last = message;
        speak(message);
      }, delay);
    },
    cancel,
    reset() {
      last = '';
    },
    destroy() {
      cancel();
      last = '';
    },
  };
}
