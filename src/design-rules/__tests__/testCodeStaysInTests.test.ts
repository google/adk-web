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

// Code under a `__tests__` folder never ships. Every guard skips `__tests__` folders, and
// the lint rules skip them too, so a hand-built widget kept in `features/x/__tests__/menuParts.tsx` would pass every
// check the day a screen imported it. So no module outside a `__tests__` folder, and no test-free entry point
// (`vite.config.ts`), imports from one: a static import, a re-export, a dynamic `import()` or a `require`.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { REPO, SRC } from '../../../test/sourceIndex.ts';

// A source scan of the whole tree takes seconds when many test files run at once.
vi.setConfig({ testTimeout: 60_000 });

const IN_TESTS = /(^|\/)__tests__\//;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
/** Every module specifier in a file: `from '…'`, `import '…'`, `import('…')`, `require('…')`. */
export const specifiers = (code: string): string[] =>
  [...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"`]([^'"`]+)['"`]|\brequire\s*\(\s*['"]([^'"]+)['"]/g)].map(
    (m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? '',
  );

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.[cm]?[jt]sx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('code in a __tests__ folder never ships', () => {
  it('reads every way to import', () => {
    expect(specifiers("import { A } from './__tests__/a.tsx';\nexport * from \"../__tests__/b\";\nconst c = await import('./__tests__/c');\nrequire('./__tests__/d');")).toEqual([
      './__tests__/a.tsx',
      '../__tests__/b',
      './__tests__/c',
      './__tests__/d',
    ]);
  });

  it('no module outside a __tests__ folder imports from one', () => {
    const files = [...walk(SRC), path.join(REPO, 'vite.config.ts')].filter((f) => fs.existsSync(f));
    const rel = (f: string) => path.relative(REPO, f).split(path.sep).join('/');
    const product = files.filter((f) => !IN_TESTS.test(rel(f)) && !TEST_FILE.test(f));
    expect(product.length).toBeGreaterThan(500);
    const offenders = product.flatMap((f) =>
      specifiers(fs.readFileSync(f, 'utf8'))
        .filter((s) => IN_TESTS.test(s.replace(/^@\/src\//, 'src/')))
        .map((s) => `${rel(f)} imports ${s}`),
    );
    expect(offenders, 'move shipped code out of the __tests__ folder; a screen never imports test code (src/sdk/docs/guards.md)').toEqual([]);
  });
});

// The name-based twin: lint, the ratchet scan and the source guards also skip a file named
// `*.test.*` or `*.spec.*` wherever it sits, and Vitest runs only `__tests__/**/*.test.*`, so such a file outside a
// `__tests__` folder is never a test either: it is shipped code that no guard reads.
describe('a file named like a test is a test, in a __tests__ folder', () => {
  const rel = (f: string) => path.relative(REPO, f).split(path.sep).join('/');
  const NAMED_LIKE_A_TEST = /\.(test|spec)(\.[cm]?[jt]sx?)?$/;

  it('reads a test-named specifier with or without its extension', () => {
    expect(['./menuParts.test.tsx', './menuParts.test', '../x/rows.spec.ts', './testing.ts', './spec/rows.ts'].filter((s) => NAMED_LIKE_A_TEST.test(s))).toEqual([
      './menuParts.test.tsx',
      './menuParts.test',
      '../x/rows.spec.ts',
    ]);
  });

  it('no module outside a __tests__ folder imports a *.test.* or *.spec.* file', () => {
    const product = [...walk(SRC), path.join(REPO, 'vite.config.ts')].filter((f) => fs.existsSync(f) && !IN_TESTS.test(rel(f)) && !TEST_FILE.test(f));
    expect(product.length).toBeGreaterThan(500);
    const offenders = product.flatMap((f) =>
      specifiers(fs.readFileSync(f, 'utf8'))
        .filter((s) => NAMED_LIKE_A_TEST.test(s))
        .map((s) => `${rel(f)} imports ${s}`),
    );
    expect(offenders, 'a screen never imports a test file: move the shipped code into a module with a plain name (src/sdk/docs/guards.md)').toEqual([]);
  });

  // The folders `eslint.config.js` ignores as a whole: a screen that imports from one ships
  // code no lint rule and no guard reads.
  it('no module under src/ imports from a folder the lint config ignores (vendor, scratch, test, build, dist)', () => {
    const IGNORED = /^(vendor|scratch|test|build|dist)\//;
    const target = (from: string, spec: string) =>
      spec.startsWith('.') ? rel(path.resolve(path.dirname(from), spec)) : spec.startsWith('@/') ? spec.slice(2) : null;
    expect(target(path.join(SRC, 'features/x/Screen.tsx'), '../../../scratch/widget.tsx')).toBe('scratch/widget.tsx');
    const product = walk(SRC).filter((f) => !IN_TESTS.test(rel(f)) && !TEST_FILE.test(f));
    const offenders = product.flatMap((f) =>
      specifiers(fs.readFileSync(f, 'utf8'))
        .filter((s) => IGNORED.test(target(f, s) ?? ''))
        .map((s) => `${rel(f)} imports ${s}`),
    );
    expect(offenders, 'a screen imports only code the lint rules read: move the module under src/ (src/sdk/docs/guards.md)').toEqual([]);
  });

  it('no *.test.* or *.spec.* file sits outside a __tests__ folder under src/', () => {
    const offenders = walk(SRC)
      .map(rel)
      .filter((f) => TEST_FILE.test(f) && !IN_TESTS.test(f));
    expect(
      offenders,
      'a test file lives in a __tests__ folder (no project runs it elsewhere, and every guard skips it); shipped code takes a plain name (src/sdk/docs/guards.md)',
    ).toEqual([]);
  });
});
