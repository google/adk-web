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

import React from 'react';

/** Fades a word in as it arrives (`index.css`); off under reduced motion. */
export const ACC_WORD_IN_CLASS = 'acc-word-in';

/** A word with the space after it. */
const WORD = /\S+\s*|\s+/g;

/**
 * `text` (starting at `offset` in the reply) as the words that start before `cursor`, each in a
 * span that fades in when it mounts. Keys are reply offsets, so a word that has arrived keeps its
 * span and never fades twice.
 */
export function streamWords(text: string, offset: number, cursor: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  for (const m of text.matchAll(WORD)) {
    const at = offset + m.index;
    if (at >= cursor) break;
    out.push(
      <span key={`w${at}`} className={ACC_WORD_IN_CLASS}>
        {m[0]}
      </span>,
    );
  }
  return out;
}
