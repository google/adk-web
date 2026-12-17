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

// Guards consistent terminology and duplicate-free copy exports across `src/copy.ts` and `src/copy/*.ts`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COPY_MAIN = path.join(SRC, 'copy.ts');
const COPY_DIR = path.join(SRC, 'copy');

function copyFiles(): string[] {
  const modular = fs.existsSync(COPY_DIR)
    ? fs
        .readdirSync(COPY_DIR)
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
        .sort()
        .map((f) => path.join(COPY_DIR, f))
    : [];
  return [COPY_MAIN, ...modular];
}

function exportedNames(code: string, fileName: string): string[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  for (const stmt of sf.statements) {
    const isExported = ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;
    if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) out.push(d.name.text);
      }
    } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt) || ts.isEnumDeclaration(stmt)) && stmt.name) {
      out.push(stmt.name.text);
    }
  }
  return out;
}

function literals(code: string, fileName: string): string[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

export const TERMS: { banned: RegExp; write: string; allowFiles?: ReadonlySet<string> }[] = [
  { banned: /\blife[\s\u2010-\u2014-]+cycle/i, write: 'lifecycle' },
  { banned: /\bby deployment\b/i, write: 'by runtime', allowFiles: new Set(['copy/fleetMap.ts']) },
  { banned: /\bdeploy(?:ment)? target\b/i, write: 'runtime', allowFiles: new Set(['copy/fleetMap.ts']) },
  { banned: /\b(?:Dev|Stg|Prd) gate\b/, write: 'Development gate / Staging gate / Production gate' },
  { banned: /\bStaging & dev\b|\bdev & staging\b/i, write: 'Staging & development / Development & staging' },
  // An agent no catalog record lists is "unregistered" (`rules/copy-terms.md`), matching Register agent; the hub's `unlisted`
  // state, ids and `?unlisted=1` keep their code name.
  { banned: /\bunlisted\b/i, write: 'unregistered' },
  { banned: /\badk[\s-]+web\b/i, write: 'Agent Command Center or local runtime' },
];

export function misspelledTerms(text: string, relFile = ''): string[] {
  return TERMS.filter((t) => !t.allowFiles?.has(relFile) && t.banned.test(text)).map((t) => t.write);
}

describe('copy spells each term one way and keeps exports unique', () => {
  it('catches multi-word lifecycle and legacy target spellings', () => {
    expect(misspelledTerms('Life cycle')).toEqual(['lifecycle']);
    expect(misspelledTerms('Agents by the life-cycle step they are at')).toEqual(['lifecycle']);
    expect(misspelledTerms('Lifecycle: In production')).toEqual([]);
    expect(misspelledTerms('By deployment')).toEqual(['by runtime']);
    expect(misspelledTerms('Deploy target')).toEqual(['runtime']);
    expect(misspelledTerms('Dev gate')).toEqual(['Development gate / Staging gate / Production gate']);
    expect(misspelledTerms('Staging & dev')).toEqual(['Staging & development / Development & staging']);
    expect(misspelledTerms('Show unlisted')).toEqual(['unregistered']);
    expect(misspelledTerms('Unlisted')).toEqual(['unregistered']);
    expect(misspelledTerms('Unregistered')).toEqual([]);
    expect(misspelledTerms('adk web on this machine')).toEqual(['Agent Command Center or local runtime']);
    expect(misspelledTerms('adk-web-you')).toEqual(['Agent Command Center or local runtime']);
  });

  it('has zero duplicate export names across copy.ts and copy/*.ts (Rollup build requirement)', () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const file of copyFiles()) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      for (const name of exportedNames(fs.readFileSync(file, 'utf8'), file)) {
        const prev = seen.get(name);
        if (prev) duplicates.push(`${name}: ${prev} and ${rel}`);
        else seen.set(name, rel);
      }
    }
    expect(duplicates).toEqual([]);
  });

  it('holds across all string literals in copy.ts and copy/*.ts', () => {
    const files = copyFiles();
    let count = 0;
    const problems: string[] = [];
    for (const file of files) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      const strings = literals(fs.readFileSync(file, 'utf8'), file);
      count += strings.length;
      for (const s of strings) {
        for (const w of misspelledTerms(s, rel)) problems.push(`${rel} "${s.slice(0, 80)}": write "${w}"`);
      }
    }
    expect(count).toBeGreaterThan(2000);
    expect(problems).toEqual([]);
  });

  // Every show-more control reads "Show more" without an inline count (`rules/copy-terms.md`).
  it('a show-more label carries no count', () => {
    const counted = copyFiles().flatMap((file) => {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      return (fs.readFileSync(file, 'utf8').match(/Show (?:\$\{|\{|\d)[^'"`\n]*more/g) ?? []).map((m) => `${rel}: ${m}`);
    });
    expect(counted).toEqual([]);
  });
});
