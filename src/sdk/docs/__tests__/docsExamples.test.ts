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

// Guards the examples a developer's agent copies: every fenced `ts` or `tsx` block on a pattern page
// (`src/sdk/docs/patterns-*.md`) type-checks against the tree, as a file in `src/features/<feature>/`, with the
// repo's own `tsconfig.json`, and passes the repo's ESLint config there (the copy, layer, empty-state and
// hand-rolled-behavior rules). So each example names its imports, uses each owner's real props, and compiles and lints
// when an agent pastes it. A failure names the page, the block and the line: fix the example (or the owner it shows).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(DOCS, '../..');
const UI = path.resolve(SRC, '..');
/** Where each example "lives": pages write paths as from a file in `src/features/<feature>/`. */
const HOME = path.join(SRC, 'features', '__docs_examples__');

interface Example {
  page: string;
  index: number;
  /** The page line of the block's first code line. */
  line: number;
  file: string;
  code: string;
}

const pages = fs
  .readdirSync(DOCS)
  .filter((f) => /^patterns-[\w-]+\.md$/.test(f))
  .sort();

/**
 * A block may name where it lives on its first line, `// File: src/features/<feature>/__tests__/x.test.tsx`, so its
 * relative imports resolve from there; a `<placeholder>` folder stands for any name.
 */
const FILE_LINE = /^\/\/ File: (src\/[\w<>./-]+\.tsx?)[ \t]*$/;

/** Every fenced `ts` or `tsx` block of a Markdown text, with the page line of its first code line. */
function fencedExamples(page: string, text: string): Example[] {
  const found: Example[] = [];
  const fence = /^```(tsx?)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm;
  for (const m of text.matchAll(fence)) {
    const index = found.length + 1;
    const line = text.slice(0, m.index).split('\n').length + 1;
    const named = m[2].split('\n', 1)[0].match(FILE_LINE)?.[1];
    const dir = named ? path.dirname(path.join(UI, named.replace(/<[^>/]+>/g, '__docs_examples__'))) : HOME;
    const file = path.join(dir, `${page.replace(/\.md$/, '')}-${index}.tsx`);
    found.push({ page, index, line, file, code: m[2] });
  }
  return found;
}

const compilerOptions = (): ts.CompilerOptions => {
  const parsed = ts.getParsedCommandLineOfConfigFile(path.join(UI, 'tsconfig.json'), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    },
  });
  if (!parsed) throw new Error('tsconfig.json did not parse');
  return { ...parsed.options, noEmit: true };
};

/** Type-checks examples as virtual files in the tree; returns one line per diagnostic in an example. */
function typeCheck(examples: readonly Example[]): string[] {
  const options = compilerOptions();
  const virtual = new Map(examples.map((e) => [e.file, e]));
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (f) => virtual.has(f) || fileExists.call(host, f);
  host.readFile = (f) => virtual.get(f)?.code ?? readFile.call(host, f);
  host.getSourceFile = (f, lang, onError, create) => {
    const example = virtual.get(f);
    if (example) return ts.createSourceFile(f, example.code, lang, true, ts.ScriptKind.TSX);
    return getSourceFile.call(host, f, lang, onError, create);
  };
  const program = ts.createProgram({ rootNames: [...virtual.keys()], options, host });
  return examples.flatMap((e) => {
    const sf = program.getSourceFile(e.file);
    if (!sf) return [`${e.page} block ${e.index}: not compiled`];
    return [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)].map((d) => {
      const at = d.start === undefined ? 0 : sf.getLineAndCharacterOfPosition(d.start).line;
      return `${e.page} block ${e.index} (page line ${e.line + at}): TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
    });
  });
}

/** A block that only shows an import ("The one import") may leave its names unused. */
const importOnly = (code: string) =>
  ts.createSourceFile('block.tsx', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX).statements.every(ts.isImportDeclaration);

/** Lints examples with the repo's ESLint config at their virtual paths; returns one line per message. */
async function lint(examples: readonly Example[]): Promise<string[]> {
  const eslint = new ESLint({ cwd: UI });
  const found: string[] = [];
  for (const e of examples) {
    const [result] = await eslint.lintText(e.code, { filePath: e.file });
    for (const m of result.messages) {
      if (m.ruleId === '@typescript-eslint/no-unused-vars' && importOnly(e.code)) continue;
      found.push(`${e.page} block ${e.index} (page line ${e.line + m.line - 1}): ${m.ruleId ?? 'parse'} ${m.message}`);
    }
  }
  return found;
}

const examples = pages.flatMap((page) => fencedExamples(page, fs.readFileSync(path.join(DOCS, page), 'utf8')));

describe('the pattern pages\u2019 examples', () => {
  it('finds the population it guards', () => {
    expect(pages.length).toBeGreaterThanOrEqual(13);
    expect(examples.length).toBeGreaterThanOrEqual(26);
    // Every pattern page shows its import and at least one example.
    const thin = pages.filter((page) => examples.filter((e) => e.page === page).length < 2);
    expect(thin, 'a pattern page with fewer than two code blocks (the import and an example)').toEqual([]);
  });

  it('catches an example that does not compile (the check is live)', () => {
    const page = 'patterns-probe.md';
    const probe = fencedExamples(
      page,
      [
        '```tsx',
        "import { EmptyState } from '../../sdk/patterns/empty-state/EmptyState.tsx';",
        'export const Probe = () => <EmptyState scope="page" scene="traces" title="t" body="b" action={{ label: "a", onClick: () => {} }} />;',
        '```',
        '```ts',
        'const count: number = items.length;',
        '```',
      ].join('\n'),
    );
    const errors = typeCheck(probe);
    // The review's case: a direct `<EmptyState>` built from the AsyncSurface form lacks `id` (TS2322).
    expect(errors.some((e) => /block 1 .*TS2322 .*Property 'id' is missing/.test(e)), errors.join('\n')).toBe(true);
    expect(errors.some((e) => /block 2 .*TS2304 .*'items'/.test(e)), errors.join('\n')).toBe(true);
  }, 60_000);

  it('type-check against the tree and name every import', () => {
    expect(typeCheck(examples)).toEqual([]);
  }, 60_000);

  it('pass the repo\u2019s lint rules where they would live', async () => {
    expect(await lint(examples)).toEqual([]);
  }, 120_000);

  it('catches an example that breaks a repo rule (the lint check is live)', async () => {
    const probe = fencedExamples(
      'patterns-probe.md',
      ['```tsx', "import React from 'react';", 'export const Probe: React.FC = () => <p>Nothing here yet</p>;', '```'].join('\n'),
    );
    const errors = await lint(probe);
    expect(errors.some((e) => /acc\/no-inline-user-copy/.test(e)), errors.join('\n')).toBe(true);
  }, 120_000);
});
