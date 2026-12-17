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

/**
 * "Read as": what the resolver understood, one Label pill per run of words (research/oct22/ask-without-chatbot.md §2).
 * Guessed, unused, and unread tokens say so in text so meaning never rides on style alone.
 */
import { accAskGuessed, accAskIgnored, accAskNotRead, accAskReadUnparsed } from '../../copy.ts';
import type { AskToken } from './askResolver.ts';

/** One token as words: guessed and unused readings say so in the text itself, unread words keep their quotes. */
const tokenWords = (t: AskToken): string =>
  t.role === 'unparsed'
    ? accAskNotRead(accAskReadUnparsed(t.label))
    : t.role === 'ignored'
      ? accAskIgnored(t.label)
      : t.guessed
        ? accAskGuessed(t.label)
        : t.label;

/** The whole reading as one plain line ("billing_assistant, Traces, Today"), for a muted second line or description. */
export const askReadText = (tokens: readonly AskToken[]): string => tokens.map(tokenWords).join(', ');

/**
 * Only what the words didn't settle: unread words, guessed readings, filters the place won't use.
 */
export const askReadCaveats = (tokens: readonly AskToken[]): string[] =>
  tokens.filter((t) => t.role === 'unparsed' || t.role === 'ignored' || t.guessed).map(tokenWords);
