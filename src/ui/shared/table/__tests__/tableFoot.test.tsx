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

// Guards the table foot: a table's foot is one 48px row under a hairline (`AccTableFoot`), its action centred,
// its meta at the row's end.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { readSource, sourcePaths, ADK_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { DIVIDER_ABOVE } from '../../../foundation/Divider.tsx';
import { ACC_TABLE_FOOT, TableFoot } from '../TableFoot.tsx';
import { ACC_O24_LIST_SHOW_MORE, ADK_OPERATE_SESSIONS_LATEST } from '../../../../copy.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = readSource(path.resolve(HERE, '../../../../../index.css'));


afterEach(cleanup);

describe('AccTableFoot', () => {
  it('is a 48px row under the rows line, a grid that centres its action', () => {
    for (const cls of DIVIDER_ABOVE.split(' ')) expect(ACC_TABLE_FOOT.split(' ')).toContain(cls);
    expect(ACC_TABLE_FOOT).toContain('acc-line-above');
    expect(ACC_TABLE_FOOT).toContain('h-12');
    expect(ACC_TABLE_FOOT).toContain('grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]');
    expect(ACC_TABLE_FOOT).toContain('before:bg-ui-on-surface-low');
    expect(ACC_TABLE_FOOT).not.toMatch(/acc-card-edge|\bmt-\d/);
  });

  it('puts the action in the middle column and the meta in the last', () => {
    const { container } = render(
      <TableFoot
        id="t-foot"
        action={<button type="button">{ACC_O24_LIST_SHOW_MORE}</button>}
        end={<span id="t-latest">{ADK_OPERATE_SESSIONS_LATEST.replace('{count}', '50')}</span>}
      />,
    );
    const foot = container.querySelector('#t-foot')!;
    expect(foot.hasAttribute('data-acc-table-foot')).toBe(true);
    const [mid, end] = Array.from(foot.children);
    expect(mid.className).toContain('col-start-2');
    expect(mid.className).toContain('justify-center');
    expect(mid.textContent).toBe(ACC_O24_LIST_SHOW_MORE);
    expect(end.className).toContain('col-start-3');
    expect(end.className).toContain('justify-end');
    expect(end.querySelector('#t-latest')).not.toBeNull();
  });

  it('keeps the end in the last column with no action, and renders nothing with neither', () => {
    const { container, rerender } = render(<TableFoot end={<span id="only-end">{ACC_O24_LIST_SHOW_MORE}</span>} />);
    const foot = container.querySelector('[data-acc-table-foot]')!;
    expect(foot.children).toHaveLength(1);
    expect(foot.firstElementChild!.className).toContain('col-start-3');
    rerender(<TableFoot action={false} end={false} />);
    expect(container.querySelector('[data-acc-table-foot]')).toBeNull();
    expect(container.innerHTML).toBe('');
  });
});

// Needs attention is now a connected vertical list with a centered trailing-chevron disclosure, not a table.
const FOOT_WORDS = ['ACC_O24_LIST_SHOW_MORE', 'ADK_LOGS_LOAD_MORE', 'ADK_OPERATE_SESSIONS_LATEST', 'ACC_MGR_SHOW_MORE'];
const walk = (dir: string | readonly string[]): string[] => sourcePaths(dir, { skipDirs: ['__tests__'], tests: true });

describe('table feet go through AccTableFoot', () => {
  it('every adk file rendering a table foot action imports AccTableFoot', () => {
    const offenders: string[] = [];
    const hosts: string[] = [];
    for (const file of walk(ADK_ROOTS)) {
      const rel = path.relative(SRC, file).split(path.sep).join('/');
      if (rel.startsWith('features/evals/')) continue;
      const src = readSource(file);
      if (!FOOT_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(src))) continue;
      hosts.push(rel);
      if (!/import \{[^}]*\bTableFoot\b[^}]*\} from '[^']*TableFoot\.tsx'/.test(src) || !/<TableFoot\b/.test(src)) {
        offenders.push(rel);
      }
    }
    expect(hosts.length).toBeGreaterThanOrEqual(3);
    expect(offenders).toEqual([]);
  });
});

describe('index.css [table foot]', () => {
  const start = INDEX_CSS.indexOf('/* [table foot]');
  const block = INDEX_CSS.slice(start, INDEX_CSS.indexOf('/* [/table foot] */'));

  it('holds the block, card pull and lit-row rules', () => {
    expect(start).toBeGreaterThan(-1);
    expect(block).toMatch(/\[data-acc-table-foot\]:last-child[\s\S]*?\{ margin-bottom: -23px; \}/);
    const hides = block.match(/~ \[data-acc-table-foot\]::before \{ opacity: 0/g) ?? [];
    expect(hides.length).toBeGreaterThanOrEqual(2);
    expect(block).toMatch(/tbody:last-of-type > tr\.acc-tr:last-child:is\([^)]*\.acc-tr-act:hover/);
    expect(block).toMatch(/\[role='table'\] > :last-child > \.acc-grid-row/);
    for (const rule of block.split('\n').filter((l) => l.includes(':has('))) {
      const inner = rule.slice(rule.indexOf(':has(') + 5);
      expect(inner.includes(':has(')).toBe(false);
    }
  });

  it('keeps spacing rhythm text-action pull out of a table foot', () => {
    const rhythm = INDEX_CSS.slice(INDEX_CSS.indexOf('/* [spacing rhythm]'), INDEX_CSS.indexOf('/* [/spacing rhythm] */'));
    const rules = rhythm.split('\n').filter((l) => l.startsWith('[data-section-card]'));
    expect(rules).toHaveLength(4);
    for (const r of rules) expect(r).toContain(':not([data-acc-table-foot] *)');
    expect(rhythm).toMatch(/\.acc-text-action[\s\S]*?margin-bottom: -6px/);
  });
});
