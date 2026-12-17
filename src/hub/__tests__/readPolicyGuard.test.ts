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

// One freshness table: every `staleTime` names a class of `readPolicy.ts`, so how long a hub read stays
// fresh is decided in one place. A numeric `staleTime` (or a `*_STALE_MS` constant set to a number) anywhere else fails.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

const POLICY = 'src/hub/readPolicy.ts';
const LITERAL = /staleTime:\s*[^,}\n]*?(?<![\w.'"])(?:\d[\d_]*|Infinity)\b|_STALE_MS\s*=\s*(?:\d|Infinity)/;

describe('read policy', () => {
  it('names a read class for every staleTime outside readPolicy.ts', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => f.path !== POLICY)
      .flatMap((f) =>
        f.text
          .split('\n')
          .map((line, i) => ({ line, at: `${path.relative(SRC, f.abs)}:${i + 1}` }))
          .filter(({ line }) => LITERAL.test(line))
          .map(({ at, line }) => `${at}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it('catches the shapes it guards', () => {
    for (const bad of ['staleTime: 60_000,', 'staleTime: Infinity });', 'staleTime: x ? 0 : 5,', 'const FOO_STALE_MS = 30_000;', 'staleTime: 5 * 60_000,']) {
      expect(LITERAL.test(bad), bad).toBe(true);
    }
    for (const ok of ["staleTime: staleFor('detail'),", 'staleTime: AGENTS_LIST_STALE_MS,', "staleTime: x ? staleFor('live') : staleFor('detail'),", "export const NAV_STALE_MS = staleFor('detail');"]) {
      expect(LITERAL.test(ok), ok).toBe(false);
    }
  });
});
