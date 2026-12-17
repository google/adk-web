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
 * Guard: a state changes ink, fill or a state layer, never the type
 * (command-center/AGENTS.md "States: ink and fill, never type"; user call
 * 2026-10-09). A bolder selected label is wider: it shifts the text after it
 * (the projects panel's chat count moved 3.5px) or re-wraps it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC } from '../../../test/sourceIndex.ts';

const ACC_DIR = SRC;

/** A class that changes a text's metrics: an emphasized type role or a Tailwind weight. */
const METRICS = /\b(?:body|label|title|headline|display)-(?:xsmall|small|medium|large)-emphasized\b|\bfont-(?:light|normal|medium|semibold|bold|extrabold|black)\b/;
const STATE_WORD = '(?:selected|isSelected|active|isActive|current|isCurrent|picked)';
/** `selected ? '…-emphasized'`, `isActive && 'font-medium'` on one line. */
const SAME_LINE = new RegExp(`\\b${STATE_WORD}\\b\\s*(?:\\?|&&)[^,;]*?(?:${METRICS.source})`);
/** A state on one line, its branch on the next: `: selected` then `? 'body-xsmall-emphasized …'`. */
const ENDS_WITH_STATE = new RegExp(`\\b${STATE_WORD}\\s*$`);
const BRANCH = /^\s*(?:\?|&&)/;

/**
 * Older surfaces that still swap weight on a state, waiting on a user call (the
 * text tabs follow the Usage page's "active tab medium", 2026-10-08). The list
 * only shrinks: drop an entry when its surface is fixed.
 */
const KNOWN: string[] = [];

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return /\.(tsx?|jsx?)$/.test(entry.name) ? [full] : [];
  });

describe('a state never changes type metrics', () => {
  it('no page swaps a type weight on selected, active or current', () => {
    const files = sources(ACC_DIR);
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const split = i > 0 && ENDS_WITH_STATE.test(lines[i - 1]) && BRANCH.test(line) && METRICS.test(line);
        if (SAME_LINE.test(line) || split) offenders.push(`${path.relative(ACC_DIR, file)}:${i + 1}`);
      });
    }
    expect(offenders.filter((o) => !KNOWN.some((k) => o.startsWith(`${k}:`)))).toEqual([]);
    for (const known of KNOWN) expect(offenders.some((o) => o.startsWith(`${known}:`)), `${known} is fixed: drop it from KNOWN`).toBe(true);
  });
});
