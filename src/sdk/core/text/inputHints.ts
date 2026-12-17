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

// What a text field offers as someone types: `inputHints` picks a phone's keyboard and Return key, autofill,
// capitals, corrections and spelling for a kind of field. How a field hears Enter is `enterKey.ts`; how it reports
// committed text under an input method is `committedInput.ts`. Both are re-exported here, so older imports of this
// module keep working.

/** What a phone labels the Return key, through `enterkeyhint`. */
export type EnterKeyHint = 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';

/** The kinds of field `inputHints` knows. `command` is the Ask bar; `code` an exact token (a hex color, an id). */
export type InputHintKind =
  | 'search'
  | 'command'
  | 'message'
  | 'email'
  | 'tel'
  | 'url'
  | 'one-time-code'
  | 'numeric'
  | 'decimal'
  | 'name'
  | 'username'
  | 'current-password'
  | 'new-password'
  | 'postal-code'
  | 'code';

/** The attributes, spelled for the DOM (`inputmode`), as core spells every attribute. */
export interface InputHints {
  inputmode?: 'search' | 'email' | 'tel' | 'url' | 'numeric' | 'decimal';
  enterkeyhint?: EnterKeyHint;
  autocomplete?: string;
  autocapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autocorrect?: 'on' | 'off';
  spellcheck?: 'true' | 'false';
}

/** The same attributes spelled as React props (`inputMode`), for spreading on a JSX element directly. */
export interface InputHintProps {
  inputMode?: InputHints['inputmode'];
  enterKeyHint?: EnterKeyHint;
  autoComplete?: string;
  autoCapitalize?: InputHints['autocapitalize'];
  autoCorrect?: InputHints['autocorrect'];
  spellCheck?: InputHints['spellcheck'];
}

export interface InputHintOptions {
  /** What the Return key says, like `next` for a field with more after it. Replaces the kind's own. */
  enter?: EnterKeyHint;
}

// Typed exactly as meant (an address, a code): no capitals, corrections or spelling marks.
const EXACT = { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' } as const;

const KINDS: Readonly<Record<InputHintKind, InputHints>> = {
  search: { inputmode: 'search', enterkeyhint: 'search', autocomplete: 'off', ...EXACT },
  // The Ask bar today: `enterKeyHint="go" spellCheck={false} autoComplete="off"` (features/ask/CommandBar.tsx).
  command: { enterkeyhint: 'go', autocomplete: 'off', ...EXACT },
  message: { enterkeyhint: 'send', autocomplete: 'off', autocapitalize: 'sentences', autocorrect: 'on', spellcheck: 'true' },
  email: { inputmode: 'email', autocomplete: 'email', ...EXACT },
  tel: { inputmode: 'tel', autocomplete: 'tel' },
  url: { inputmode: 'url', autocomplete: 'url', ...EXACT },
  'one-time-code': { inputmode: 'numeric', autocomplete: 'one-time-code', ...EXACT },
  numeric: { inputmode: 'numeric', autocomplete: 'off' },
  decimal: { inputmode: 'decimal', autocomplete: 'off' },
  name: { autocomplete: 'name', autocapitalize: 'words', autocorrect: 'off', spellcheck: 'false' },
  username: { autocomplete: 'username', ...EXACT },
  'current-password': { autocomplete: 'current-password', ...EXACT },
  'new-password': { autocomplete: 'new-password', ...EXACT },
  'postal-code': { autocomplete: 'postal-code', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false' },
  code: { autocomplete: 'off', ...EXACT },
};

/**
 * The attributes that suit a field of `kind`, spelled for the DOM: spread them through a primitive part's `attrs`,
 * or use `inputHintProps` in JSX. Attributes the caller sets after them win.
 */
export function inputHints(kind: InputHintKind, options: InputHintOptions = {}): InputHints {
  const hints: InputHints = { ...KINDS[kind] };
  if (options.enter) hints.enterkeyhint = options.enter;
  return hints;
}

/** `inputHints` spelled as React props: `<input {...inputHintProps('search')} />`. */
export function inputHintProps(kind: InputHintKind, options: InputHintOptions = {}): InputHintProps {
  const hints = inputHints(kind, options);
  const props: InputHintProps = {};
  if (hints.inputmode) props.inputMode = hints.inputmode;
  if (hints.enterkeyhint) props.enterKeyHint = hints.enterkeyhint;
  if (hints.autocomplete) props.autoComplete = hints.autocomplete;
  if (hints.autocapitalize) props.autoCapitalize = hints.autocapitalize;
  if (hints.autocorrect) props.autoCorrect = hints.autocorrect;
  if (hints.spellcheck) props.spellCheck = hints.spellcheck;
  return props;
}

// Moved to their own modules; re-exported so `import { handleEnterKey } from './inputHints.ts'` keeps working.
export {
  enterIntent,
  handleEnterKey,
  isSubmitKey,
  type EnterIntent,
  type EnterIntentOptions,
  type EnterPolicy,
  type HandleEnterOptions,
  type KeyEventLike,
} from './enterKey.ts';
export { bindCommittedInput, createCommittedInput, type CommittedInput, type CommittedInputOptions } from './committedInput.ts';
