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

// Guards the whole recipes on the family pages (`src/sdk/docs/*.md` other than `patterns-*.md`, which
// `docsExamples.test.ts` covers). A family page mostly shows fragments; a fenced `tsx` block whose first line names its
// file (`// File: src/features/<feature>/X.tsx`) is a whole example an agent copies, so it type-checks against the tree
// with the repo's `tsconfig.json` and passes the repo's ESLint config at that path (for example, the in-place
// dialog recipe in `popups.md`). A failure names the page, the block and the line.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI = path.resolve(DOCS, '../../..');
const FILE_LINE = /^\/\/ File: (src\/[\w<>./-]+\.tsx?)[ \t]*$/;

interface Recipe {
  page: string;
  line: number;
  file: string;
  code: string;
}

/** The blocks of a page that name their file, placed at that file (a `<placeholder>` folder stands for any name). */
function recipes(page: string, text: string): Recipe[] {
  const found: Recipe[] = [];
  for (const m of text.matchAll(/^```(tsx?)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)) {
    const named = m[2].split('\n', 1)[0].match(FILE_LINE)?.[1];
    if (!named) continue;
    const at = named.replace(/<[^>/]+>/g, '__docs_examples__');
    const file = path.join(UI, path.dirname(at), `${page.replace(/\.md$/, '')}-${found.length + 1}-${path.basename(at)}`);
    found.push({ page, line: text.slice(0, m.index).split('\n').length + 1, file, code: m[2] });
  }
  return found;
}

const pages = fs
  .readdirSync(DOCS)
  .filter((f) => f.endsWith('.md') && !/^patterns-/.test(f))
  .sort();
const all = pages.flatMap((page) => recipes(page, fs.readFileSync(path.join(DOCS, page), 'utf8')));

function typeCheck(list: readonly Recipe[]): string[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(path.join(UI, 'tsconfig.json'), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    },
  });
  if (!parsed) throw new Error('tsconfig.json did not parse');
  const options = { ...parsed.options, noEmit: true };
  const virtual = new Map(list.map((r) => [r.file, r]));
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (f) => virtual.has(f) || fileExists.call(host, f);
  host.readFile = (f) => virtual.get(f)?.code ?? readFile.call(host, f);
  host.getSourceFile = (f, lang, onError, create) => {
    const r = virtual.get(f);
    if (r) return ts.createSourceFile(f, r.code, lang, true, ts.ScriptKind.TSX);
    return getSourceFile.call(host, f, lang, onError, create);
  };
  const program = ts.createProgram({ rootNames: [...virtual.keys()], options, host });
  return list.flatMap((r) => {
    const sf = program.getSourceFile(r.file);
    if (!sf) return [`${r.page} (page line ${r.line}): not compiled`];
    return [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)].map((d) => {
      const at = d.start === undefined ? 0 : sf.getLineAndCharacterOfPosition(d.start).line;
      return `${r.page} (page line ${r.line + at}): TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
    });
  });
}

async function lint(list: readonly Recipe[]): Promise<string[]> {
  const eslint = new ESLint({ cwd: UI });
  const found: string[] = [];
  for (const r of list) {
    const [result] = await eslint.lintText(r.code, { filePath: r.file });
    for (const m of result.messages) found.push(`${r.page} (page line ${r.line + m.line - 1}): ${m.ruleId ?? 'parse'} ${m.message}`);
  }
  return found;
}

describe('the family pages\u2019 whole recipes', () => {
  it('finds the population it guards: the in-place dialog recipe of popups.md', () => {
    expect(all.map((r) => r.page)).toContain('popups.md');
  });

  it('catches a recipe that does not compile (the check is live)', () => {
    const probe = recipes('probe.md', ['```tsx', '// File: src/features/<feature>/Probe.tsx', 'export const n: number = missing;', '```'].join('\n'));
    expect(typeCheck(probe).some((e) => /TS2304 .*'missing'/.test(e))).toBe(true);
  }, 60_000);

  it('type-check against the tree', () => {
    expect(typeCheck(all)).toEqual([]);
  }, 60_000);

  it('pass the repo\u2019s lint rules where they would live', async () => {
    expect(await lint(all)).toEqual([]);
  }, 120_000);
});
