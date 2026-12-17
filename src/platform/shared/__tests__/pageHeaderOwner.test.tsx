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

// Guards one owner for a page's header row. Every page header draws through the page-header
// pattern, so a census, `checkTreatment` and a developer's agent find one owner: `PageFrame` through
// `PageHeaderColumn`, and a full-bleed page through `PageHeader`.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render as rtlRender, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PageFrame } from '../PageFrame.tsx';
import { PageHeader } from '../../../sdk/patterns/page-header/PageHeader.tsx';
import {
  pageHeaderColumnHeroTreatment,
  pageHeaderColumnTreatment,
  pageHeaderColumnUntitledTreatment,
  pageHeaderControlTreatment,
  pageHeaderTreatment,
} from '../../../sdk/patterns/page-header/treatment.ts';
import { auditTreatments } from '../../../sdk/testing/treatment.ts';
import { PRODUCT_ROOTS, SRC, readSource, sourcePaths } from '../../../../test/sourceIndex.ts';
import { ACC_HERO_TITLE, ACC_PAGE_TITLE } from '../../../ui/shared/calm/calm.ts';

const render = (ui: React.ReactElement) => rtlRender(<ThemeProvider>{ui}</ThemeProvider>);
const CONTRACTS = [
  { name: 'pageHeaderTreatment', contract: pageHeaderTreatment },
  { name: 'pageHeaderControlTreatment', contract: pageHeaderControlTreatment },
  { name: 'pageHeaderColumnTreatment', contract: pageHeaderColumnTreatment },
  { name: 'pageHeaderColumnHeroTreatment', contract: pageHeaderColumnHeroTreatment },
  { name: 'pageHeaderColumnUntitledTreatment', contract: pageHeaderColumnUntitledTreatment },
];

// Test fixtures, not product copy.
const T = { title: 'Evaluation runs', tag: 'Substrate', body: 'Body' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** Every `.ts`/`.tsx` file under `dir`, tests excluded. */
const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : sources(full);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
  });

describe('one owner for a page header row', () => {
  it('PageFrame draws its header through the page-header pattern, every title look covered by a contract', () => {
    for (const props of [{}, { tag: T.tag }, { titleFocusable: true }, { wrapTitle: true }, { hero: true }]) {
      cleanup();
      render(
        <PageFrame id="p" title={T.title} {...props}>
          {T.body}
        </PageFrame>,
      );
      const root = document.querySelector('[data-sdk-pattern="page-header"]');
      expect(root, JSON.stringify(props)).not.toBeNull();
      expect(root!.querySelector('h1')).not.toBeNull();
      const report = auditTreatments(document.body, CONTRACTS);
      expect(report.uncovered.map((u) => u.where), JSON.stringify(props)).toEqual([]);
      expect(
        report.contracts.flatMap((c) => c.failures.map((f) => `${c.name}: ${f.id}: ${f.message}`)),
        JSON.stringify(props),
      ).toEqual([]);
    }
  });

  it('a hidden title with header controls is a pattern root too', () => {
    render(
      <PageFrame id="p" title={T.title} titleHidden more={[{ id: 'p-x', label: T.tag, onSelect: () => {} }]}>
        {T.body}
      </PageFrame>,
    );
    expect(screen.getByRole('heading', { level: 1, name: T.title }).closest('[data-sdk-pattern="page-header"]')).not.toBeNull();
    const report = auditTreatments(document.body, CONTRACTS);
    expect(report.uncovered).toEqual([]);
    expect(report.contracts.find((c) => c.name === 'pageHeaderColumnUntitledTreatment')!.checked).toBe(1);
    expect(report.passed).toBe(true);
  });

  it('a title of controls (the Playground) meets its own contract', () => {
    render(<PageHeader idPrefix="p" titleInset="control" entrance="none" title={<button type="button">{T.title}</button>} />);
    const report = auditTreatments(document.body, CONTRACTS);
    expect(report.uncovered).toEqual([]);
    const control = report.contracts.find((c) => c.name === 'pageHeaderControlTreatment')!;
    expect(control.checked).toBe(1);
    expect(control.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.contracts.find((c) => c.name === 'pageHeaderTreatment')!.checked).toBe(0);
  });

  it('no product file draws the kit header row itself: the page-header pattern is its one caller', () => {
    const callers = sources(SRC).filter((file) => {
      if (file.includes(`${path.sep}sdk${path.sep}patterns${path.sep}page-header${path.sep}`)) return false;
      return /from\s+['"][./]*\/?(?:\.\.\/)*ui\/shared\/PageHeader\.tsx['"]/.test(fs.readFileSync(file, 'utf8'));
    });
    expect(callers.map((f) => path.relative(SRC, f))).toEqual([]);
  });
});

// ---- Merged from pageTitle.test.ts: every visible <h1> takes ACC_PAGE_TITLE ----

const H1 = /<(?:motion\.)?h1\b/g;

function openingTag(src: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (depth === 0 && (c === '"' || c === "'")) quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

export function pageTitlesIn(source: string): { page: number; hidden: number; header: number; own: string[] } {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const local = [...code.matchAll(/const (\w+) = `[^`]*\$\{(?:ACC_PAGE_TITLE|ACC_HERO_TITLE)\}[^`]*`/g)].map((m) => m[1]);
  const out = { page: 0, hidden: 0, header: 0, own: [] as string[] };
  for (const m of code.matchAll(H1)) {
    const tag = openingTag(code, m.index!);
    if (/\b(?:ACC_PAGE_TITLE|ACC_HERO_TITLE)\b/.test(tag) || local.some((name) => new RegExp(`\\b${name}\\b`).test(tag))) out.page += 1;
    else if (/className=(?:"sr-only"|\{'sr-only'\})/.test(tag)) out.hidden += 1;
    else if (/className=\{titleClass\(/.test(tag)) out.header += 1;
    else out.own.push(tag.replace(/\s+/g, ' ').slice(0, 120));
  }
  return out;
}

const PAGE_TITLE_EXCEPTIONS: Record<string, number> = {
  'features/action-tab/ActionTabPage.tsx': 1,
};

describe('every page title is the page title', () => {
  it('reads a title the way pages write it', () => {
    expect(pageTitlesIn(`<h1 className={cn('min-w-0 truncate', ACC_PAGE_TITLE)}>{title}</h1>`).page).toBe(1);
    expect(pageTitlesIn(`<motion.h1 tabIndex={-1} className={cn('outline-none', ACC_PAGE_TITLE)}>{t}</motion.h1>`).page).toBe(1);
    expect(pageTitlesIn("const TITLE_CLASS = `min-w-0 truncate ${ACC_PAGE_TITLE}`;\n<h1 className={titleHidden ? 'sr-only' : cn(TITLE_CLASS)}>a</h1>").page).toBe(1);
    expect(pageTitlesIn(`<h1 className="sr-only">{title}</h1>`).hidden).toBe(1);
    expect(pageTitlesIn(`<h1 className={titleClass(titleInset)}>{title}</h1>`).header).toBe(1);
    expect(pageTitlesIn(`<h1 id="adk-inspector-title" className="truncate body-large-emphasized text-ui-on-surface">`).own).toHaveLength(1);
    expect(pageTitlesIn(`<h1 className="min-w-0 truncate headline-large font-normal text-ui-on-surface">`).own).toHaveLength(1);
    expect(pageTitlesIn(`/** <h1 className="headline-small"> */\n// <h1 className="title-large">`).own).toHaveLength(0);
  });

  it('is Headline L in ink, while landing heroes keep Display M', () => {
    expect(ACC_PAGE_TITLE).toContain('headline-large');
    expect(ACC_PAGE_TITLE).toContain('text-ui-on-surface');
    expect(ACC_PAGE_TITLE).not.toContain('text-ui-on-surface-variant');
    expect(ACC_HERO_TITLE).toContain('display-medium');
    expect(ACC_HERO_TITLE).toContain('text-ui-on-surface');
  });

  it('gives PageHeader a text title in the page title; only a header of controls keeps the control type', () => {
    const src = readSource(path.join(SRC, 'ui/shared/PageHeader.tsx'));
    const fn = src.slice(src.indexOf('const titleClass ='), src.indexOf('interface AccPageHeaderProps'));
    expect(fn).toMatch(/inset === 'control'/);
    expect(fn).toMatch(/\bACC_PAGE_TITLE\b/);
  });

  it('holds in every ADK page and shared part', () => {
    const found: Record<string, number> = {};
    const lines: string[] = [];
    let titles = 0;
    for (const file of sourcePaths([...PRODUCT_ROOTS, path.join(SRC, 'sdk/patterns')], { ext: /\.tsx$/ })) {
      const rel = path.relative(SRC, file);
      const { page, hidden, header, own } = pageTitlesIn(readSource(file));
      titles += page + hidden + header + own.length;
      if (own.length) {
        found[rel] = own.length;
        lines.push(...own.map((tag) => `${rel}: ${tag}`));
      }
    }
    expect(titles).toBeGreaterThanOrEqual(7);
    expect(found, lines.join('\n')).toEqual(PAGE_TITLE_EXCEPTIONS);
  });
});
