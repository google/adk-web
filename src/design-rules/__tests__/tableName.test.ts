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

// Guards `[table name]` (WCAG 1.3.1, 4.1.2; conformance rule `table.name`, which failed on 4 of 13 sample tables in
// rounds 1 and 2): every `<table>` a product file draws carries its own accessible name, `aria-labelledby` pointing at
// the title of the section it sits in (`<section id>-title`), or `aria-label` with the page's title when the table is
// the page's only block. The SDK `table` pattern names its table itself (`title` or `label`). The pending list names the
// tables of files other lanes own; it only shrinks.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles, PRODUCT_ROOTS } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');
const codeOf = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** Each `<table ...>` opening tag in a file's JSX, braces balanced (an attribute can hold `=>`). */
export function tableTags(text: string): string[] {
  const code = codeOf(text);
  const tags: string[] = [];
  for (const m of code.matchAll(/<table[\s>]/g)) {
    let depth = 0;
    for (let i = m.index; i < code.length; i++) {
      const c = code[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) {
        tags.push(code.slice(m.index, i + 1));
        break;
      }
    }
  }
  return tags;
}

/** Whether an opening tag names its table. */
export const named = (tag: string): boolean => /\baria-label(ledby)?=/.test(tag);

/** Unnamed tables in files other lanes own, with the owner. The list only shrinks. */
const PENDING: Readonly<Record<string, string>> = {
  'ui/shared/conversation/MarkdownLite.tsx': 'chat markdown tables rendered inside conversation messages',
};

const roots = [...PRODUCT_ROOTS, path.join(SRC, 'sdk/patterns'), path.join(SRC, 'ui/data-display')];
const population = () =>
  sourceFiles(roots, { ext: /\.tsx$/ })
    .filter((f) => !/__tests__|\/gallery\//.test(f.abs))
    .map((f) => ({ file: rel(f.abs), tags: tableTags(f.text) }))
    .filter((f) => f.tags.length > 0);

describe('[table name] every table has an accessible name', () => {
  it('reads opening tags (canaries)', () => {
    expect(tableTags('<table ref={r} onKeyDown={(e) => e.x > 1} aria-label={L}>')).toHaveLength(1);
    expect(named(tableTags('<table ref={r} onKeyDown={(e) => e.x > 1} aria-label={L}>')[0]!)).toBe(true);
    expect(named(tableTags('<table id="x" {...tableLayout(w)}>')[0]!)).toBe(false);
    expect(named('<table\n  aria-labelledby={`${id}-title`}\n>')).toBe(true);
    expect(tableTags('/** a `<table id>` in a comment */ const y = 1;')).toHaveLength(0);
  });

  it('scans a real population', () => {
    const all = population();
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(all.filter((f) => f.tags.every(named)).length).toBeGreaterThanOrEqual(15);
  });

  it('finds no unnamed table outside the pending list', () => {
    const offenders = population()
      .filter((f) => !PENDING[f.file] && !f.tags.every(named))
      .map((f) => `${f.file}: ${f.tags.filter((t) => !named(t)).length} unnamed`);
    expect(offenders).toEqual([]);
  });

  it('keeps no stale pending entry', () => {
    const byFile = new Map(population().map((f) => [f.file, f.tags.every(named)]));
    expect(Object.keys(PENDING).filter((file) => byFile.get(file) !== false)).toEqual([]);
  });
});
