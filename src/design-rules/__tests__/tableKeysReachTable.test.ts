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

// Guards `[table keys]` (`rules/table-treatment.md`) at the cells: the row keys reach a kit table through
// React's bubbling `onKeyDown` on its scroller (`ui/shared/table/tableGrid.ts`), so a control that stops every keydown
// kills ArrowDown, ArrowUp, Home, End, Page Down and Page Up wherever focus rests on it. A control in a row that opens
// something stops only the keys it uses: `ROW_PRESS_GUARD` or `stopRowPress` (`ui/shared/table/cellKeys.ts`) stop Enter
// and Space. This scan fails on an `onKeyDown` (or a handler it names) that calls `stopPropagation()` and reads no key.
// A wrapper around a portaled dialog may keep the dialog's keys from the row; those are listed with their reason.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, readSource, sourceFiles, PRODUCT_ROOTS } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

/** The `{...}` expression that starts at `at` (an opening brace), braces balanced. */
function braced(text: string, at: number): string {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(at + 1, i);
  }
  return '';
}

/** Lines whose `onKeyDown` stops every key: it calls `stopPropagation()` and reads no `key`. */
export function stopsEveryKey(text: string): number[] {
  const lines: number[] = [];
  for (const m of text.matchAll(/onKeyDown(Capture)?=\{/g)) {
    let body = braced(text, m.index + m[0].length - 1).trim();
    // A named handler: read its definition in the same file.
    if (/^[\w.]+$/.test(body)) {
      const name = body.split('.').pop() as string;
      const def = new RegExp(`(?:const|function)\\s+${name}\\b[^]*?(?:\\n\\}|;\\n)`).exec(text);
      if (def) body = def[0];
    }
    if (!/stopPropagation\(\)/.test(body)) continue;
    if (/\.key\b|\bkey\s*===|\bincludes\(/.test(body)) continue;
    lines.push(text.slice(0, m.index).split('\n').length);
  }
  return lines;
}

/** Wrappers that may stop every key, with why. */
const ALLOWED: Readonly<Record<string, string>> = {
  'features/fleet/tables/StatusCell.tsx': 'wraps the portaled RegisterAgentDialog: its keys must not open the row under it',
  'ui/overlays/dialogs/RenameDialog.tsx': 'a dialog field: its keys must not reach the list row it was opened from',
};

/** Remaining cell controls pending migration; the list only shrinks. */
const PENDING: Readonly<Record<string, string>> = {};

const roots = [...PRODUCT_ROOTS, path.join(SRC, 'sdk/patterns'), path.join(SRC, 'ui/data-display'), path.join(SRC, 'ui/overlays')];
const population = () =>
  sourceFiles(roots, { ext: /\.tsx?$/ })
    .filter((f) => !/__tests__|\/gallery\//.test(f.abs))
    .map((f) => ({ file: rel(f.abs), lines: stopsEveryKey(f.text) }));

describe('[table keys] cell controls let the row keys reach the table', () => {
  it('reads handlers (canaries)', () => {
    expect(stopsEveryKey('<span onKeyDown={(e) => e.stopPropagation()}>')).toEqual([1]);
    expect(stopsEveryKey('<td\n  onKeyDown={(event) => {\n    event.stopPropagation();\n  }}\n/>')).toEqual([2]);
    expect(stopsEveryKey('const stop = (e: React.SyntheticEvent) => e.stopPropagation();\n<span onKeyDown={stop} />')).toEqual([2]);
    expect(stopsEveryKey("<span onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}>")).toEqual([]);
    expect(stopsEveryKey('<span {...ROW_PRESS_GUARD}>')).toEqual([]);
  });

  it('finds no control that stops every key outside the lists', () => {
    const offenders = population()
      .filter((f) => f.lines.length && !ALLOWED[f.file] && !PENDING[f.file])
      .map((f) => `${f.file}:${f.lines.join(',')}`);
    expect(offenders).toEqual([]);
  });

  it('keeps no stale entry: each listed file still stops every key', () => {
    const byFile = new Map(population().map((f) => [f.file, f.lines.length > 0]));
    const stale = [...Object.keys(ALLOWED), ...Object.keys(PENDING)].filter((file) => !byFile.get(file));
    expect(stale).toEqual([]);
  });

  it('the four measured cells stop only Enter and Space', () => {
    for (const file of [
      'platform/evals/runsShared.tsx',
      'features/deployments/DeploymentsTable.tsx',
      'features/fleet/home/detail/HomeFactTable.tsx',
    ]) {
      const text = readSource(path.join(SRC, file));
      expect(text, file).toMatch(/\bROW_PRESS_GUARD\b|\bstopRowPress\b/);
      expect(stopsEveryKey(text), file).toEqual([]);
    }
  });
});
