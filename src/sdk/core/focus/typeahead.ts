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

import { isComposing } from '../kernel/events.ts';
import { foldText } from '../text/match.ts';

/**
 * Case, accents, width and special letters fold away the way the text family folds them, so "É" finds "editer",
 * "lodz" finds "Łódź" and "strasse" finds "Straße". One folding rule for typeahead, listbox filters and search.
 */
export const foldLabel = (text: string): string => foldText(text).trim();

type SegmenterLike = { segment(text: string): Iterable<unknown> };
let graphemes: SegmenterLike | null | undefined;
function graphemeCount(text: string): number {
  if (graphemes === undefined) {
    const Ctor = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: string }) => SegmenterLike }).Segmenter;
    graphemes = Ctor ? new Ctor(undefined, { granularity: 'grapheme' }) : null;
  }
  if (!graphemes) return [...text.normalize('NFC')].length;
  return Array.from(graphemes.segment(text)).length;
}

/** Whether a key is only combining marks (a second key event that finishes an accent or a vowel sign). */
const isCombining = (key: string) => key.length > 0 && /^\p{M}+$/u.test(key);

/** One user-perceived character: an astral emoji, a letter with its accents, a flag. */
const oneCharacter = (key: string) => key.length > 0 && key.length <= 16 && (isCombining(key) || graphemeCount(key) === 1);

/** The default pause, in milliseconds, after which a typeahead query clears (WAI-ARIA practices). */
export const TYPEAHEAD_TIMEOUT = 500;
/** A longer pause for people who type slowly or hear each item read first (a screen reader user). */
export const TYPEAHEAD_LONG_TIMEOUT = 1000;

/**
 * Whether a key press types one printable character a typeahead should search for: no Ctrl, Meta or Alt, and not
 * part of an input method composition (the IME guard).
 */
export function isTypeaheadKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'> & { isComposing?: boolean; keyCode?: number }): boolean {
  // A keydown with no key (Chrome's autofill sends a plain Event) types nothing (UI SDK #1087).
  if (typeof event.key !== 'string' || isComposing(event)) return false;
  return oneCharacter(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * What a person types to find an element: its visible text with whitespace collapsed and a space between its blocks
 * ("Starter $12", not "Starter$12"), skipping `aria-hidden` and `hidden` descendants (shortcut hints, check marks), else
 * its `aria-label`.
 */
export function labelOf(el: Element): string {
  const view = el.ownerDocument.defaultView;
  const walk = (node: Element): string => {
    let text = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 3) text += child.textContent ?? '';
      else if (child instanceof Element && !child.matches('[aria-hidden="true"], [hidden]')) {
        const own = walk(child);
        // A block, or an item of a flex or grid box, stands apart. Styles are read only where it has text.
        const apart =
          !!own.trim() && !!view && (!/^(inline|contents)/.test(view.getComputedStyle(child).display) || /flex|grid/.test(view.getComputedStyle(node).display));
        text += apart ? ` ${own} ` : own;
      }
    }
    return text;
  };
  const visible = walk(el).replace(/\s+/g, ' ').trim();
  return visible || (el.getAttribute('aria-label') ?? '');
}

export interface TypeaheadOptions {
  /**
   * Milliseconds of pause after which the query clears. Defaults to `TYPEAHEAD_TIMEOUT` (500). A function is read at
   * each key, so a setting can change it live; `TYPEAHEAD_LONG_TIMEOUT` suits slow typists and screen reader users.
   */
  timeout?: number | (() => number);
}

export interface Typeahead {
  /**
   * Adds a typed character and returns the index to focus, or -1. `current` is the focused index (-1 for none).
   * Pressing the same character again steps through the labels that start with it, unless a label starts with
   * the repeated characters ("ll" finds "Llama"). Space only continues a query in progress. A key that is only a
   * combining mark (an accent or a vowel sign sent as its own key event) joins the character before it, so the two
   * events search as one character.
   */
  search(key: string, labels: readonly string[], current: number): number;
  reset(): void;
  /** Whether a query is in progress, so Space continues it rather than activating. */
  active(): boolean;
  query(): string;
}

/** Typeahead as the WAI-ARIA practices describe it for menus, listboxes and trees. */
export function createTypeahead(options: TypeaheadOptions = {}): Typeahead {
  const timeoutOf = () => {
    const value = typeof options.timeout === 'function' ? options.timeout() : options.timeout;
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : TYPEAHEAD_TIMEOUT;
  };
  let query = '';
  // The query as typed, so a combining mark can join the character before it.
  let typed = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  const reset = () => {
    query = '';
    typed = '';
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const scan = (labels: readonly string[], prefix: string, start: number) => {
    const count = labels.length;
    for (let step = 0; step < count; step++) {
      const index = (((start + step) % count) + count) % count;
      if (foldLabel(labels[index] ?? '').startsWith(prefix)) return index;
    }
    return -1;
  };

  return {
    search(key, labels, current) {
      if (!oneCharacter(key) || (key === ' ' && !query)) return -1;
      if (isCombining(key)) {
        // A mark with nothing to join starts nothing; otherwise it finishes the last character and searches again.
        if (!typed) return -1;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(reset, timeoutOf());
        typed = (typed + key).normalize('NFC');
        query = foldLabel(typed) || typed;
        return scan(labels, query, Math.max(current, 0));
      }
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(reset, timeoutOf());
      typed += key;
      const char = foldLabel(key) || key;
      const stepping = query.length > 0 && [...query].every((c) => c === char);
      query += char;
      if (stepping) {
        const whole = scan(labels, query, Math.max(current, 0));
        return whole !== -1 ? whole : scan(labels, char, current + 1);
      }
      return scan(labels, query, query.length === 1 ? current + 1 : Math.max(current, 0));
    },
    reset,
    active: () => query.length > 0,
    query: () => query,
  };
}
