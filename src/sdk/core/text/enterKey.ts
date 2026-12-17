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

// How a text field hears Enter: `enterIntent` and `handleEnterKey` read it the way each ACC field means it (send, new
// line, open in a new tab) and never while an input method is still composing, so confirming a Japanese candidate
// never sends.

import { isComposing } from '../kernel/events.ts';

/**
 * How a field reads Enter, each one an ACC field's rule today.
 * - `commit` (rename, settings, hex, search fields): Enter submits, with or without a modifier.
 * - `composer` (the chat composer): Shift+Enter is a new line; Enter with any other modifier or none sends.
 * - `command` (the Ask bar): Enter goes; Cmd or Ctrl+Enter is the alternate action (a new tab).
 * - `modifier` (long-form text): Cmd or Ctrl+Enter submits; Enter alone is a new line.
 */
export type EnterPolicy = 'commit' | 'composer' | 'command' | 'modifier';

/** What a key press means: submit, a new line (leave the browser's default), or the alternate action. */
export type EnterIntent = 'submit' | 'newline' | 'alternate';

/** A DOM keyboard event or a React synthetic one: the fields Enter handling reads. */
export type KeyEventLike = {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  preventDefault?: () => void;
  stopPropagation?: () => void;
  nativeEvent?: unknown;
};

export interface EnterIntentOptions {
  policy?: EnterPolicy;
  /** More keys that submit, like `,` for a chip input. A listed `,` also takes the full-width `，`. */
  keys?: readonly string[];
  /** Whether a key another handler already prevented still counts. Defaults to false. */
  handled?: boolean;
}

const FULL_WIDTH: Readonly<Record<string, string>> = { '，': ',', '；': ';', '　': ' ' };

const nativeOf = (event: KeyEventLike): KeyEventLike =>
  (event.nativeEvent && typeof event.nativeEvent === 'object' ? event.nativeEvent : event) as KeyEventLike;

/**
 * What a key press on a text field means under `policy`, or undefined when it means nothing here: another key, a
 * key held down by an input method (the IME guard: `isComposing`, and key code 229 for Safari), or a key another
 * handler already prevented. Takes a DOM event or a React synthetic event.
 */
export function enterIntent(event: KeyEventLike, options: EnterIntentOptions | EnterPolicy = {}): EnterIntent | undefined {
  const { policy = 'commit', keys = [], handled = false } = typeof options === 'string' ? { policy: options } : options;
  const native = nativeOf(event);
  if (isComposing(native)) return undefined;
  if (!handled && (native.defaultPrevented || event.defaultPrevented)) return undefined;
  const key = native.key;
  const ctrlOrMeta = !!(native.ctrlKey || native.metaKey);
  if (key !== 'Enter') {
    const plain = FULL_WIDTH[key] ?? key;
    return keys.includes(key) || keys.includes(plain) ? (ctrlOrMeta || native.altKey ? undefined : 'submit') : undefined;
  }
  switch (policy) {
    case 'commit':
      return 'submit';
    case 'composer':
      return native.shiftKey ? 'newline' : 'submit';
    case 'command':
      return ctrlOrMeta ? 'alternate' : 'submit';
    case 'modifier':
      return ctrlOrMeta ? 'submit' : 'newline';
  }
}

/** Whether a key press submits under `policy` (default `commit`): the one-line IME-safe replacement for `e.key === 'Enter'`. */
export const isSubmitKey = (event: KeyEventLike, options: EnterIntentOptions | EnterPolicy = {}): boolean =>
  enterIntent(event, options) === 'submit';

export interface HandleEnterOptions extends EnterIntentOptions {
  submit?: (event: KeyEventLike) => void;
  alternate?: (event: KeyEventLike) => void;
  /** Also stop the key from reaching handlers above (the settings fields do). Defaults to false. */
  stop?: boolean;
  /** Whether a held-down Enter repeats the action. Defaults to false: one press, one send. */
  repeat?: boolean;
}

/**
 * Handles Enter on a text field in one call: `onKeyDown={(e) => handleEnterKey(e, { policy: 'composer', submit })}`.
 * Prevents the default and runs `submit` or `alternate`; leaves a new line to the browser; a held-down Enter is
 * prevented but does not repeat the action. Returns what the press meant.
 */
export function handleEnterKey(event: KeyEventLike, options: HandleEnterOptions): EnterIntent | undefined {
  const intent = enterIntent(event, options);
  if (!intent || intent === 'newline') return intent;
  event.preventDefault?.();
  if (options.stop) event.stopPropagation?.();
  if (nativeOf(event).repeat && !options.repeat) return undefined;
  if (intent === 'submit') options.submit?.(event);
  else options.alternate?.(event);
  return intent;
}
