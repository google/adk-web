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

// Every module under src/ is one the repo lint rules read: the rules' `files` globs and the
// ratchet scan take `.ts`, `.tsx`, `.js`, `.jsx`, `.mts` and `.cts`, so a `.mjs` or `.cjs` screen module (a window key
// listener, Web Storage) imported by a `.ts` file passed every lint check.
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

describe('src/ holds only modules the lint rules read', () => {
  it('no .mjs or .cjs module under src/', () => {
    const offenders = sourceFiles(SRC, { ext: /\.[cm]js$/, skipDirs: ['node_modules'], tests: true }).map((f) => f.path);
    expect(offenders, 'write the module as .ts or .tsx, so the repo lint rules and guards read it (src/sdk/docs/guards.md)').toEqual([]);
  });
});
