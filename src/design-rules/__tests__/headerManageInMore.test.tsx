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

// An object page's header keeps destructive and settings acts in its More menu (`rules/extension-experience.md`,
// `[manage in more]`). The page-header contract states it (`manageInMore`,
// `sdk/patterns/page-header/treatment.ts`), so every column page a test audits gets it, not only extensions. This guard
// reads every page header in the product: no `actions`, `primary` or `controls` slot names a Remove, Delete, Uninstall
// or Settings label; and it proves the contract fails a labeled one and passes the icon-only run.
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PRODUCT_ROOTS, SRC, sourceFiles } from '../../../test/sourceIndex.ts';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { pageHeaderColumnTreatment } from '../../sdk/patterns/page-header/treatment.ts';
import { auditTreatments } from '../../sdk/testing/treatment.ts';
import { ACC_EXT_REMOVE } from '../../copy.ts';

/** A sample page: its title, its body and its one quick control. */
const T = { title: 'Sample', body: 'Body', pin: 'Pin' };

const FIX =
  "put Remove, Delete and Settings in the page's More menu (PageFrame `more`), never a labeled control in the header; the header run is the object's own quick controls, then More (rules/extension-experience.md rule 5; src/sdk/docs/index.md, \"A page, its title and its header row\")";

/** A copy name for a manage act: `ACC_EXT_REMOVE`, `ADK_DELETE_AGENT`, `ACC_EXT_SETTINGS`. */
const MANAGE_NAME = /\b[A-Z][A-Z0-9_]*_(REMOVE|DELETE|UNINSTALL|SETTINGS)(_[A-Z0-9_]+)?\b/g;
/** The slots that draw controls in the header row; `more` is the menu, where these acts belong. */
const SLOTS = ['actions', 'primary', 'controls'] as const;

function closeOf(src: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === openCh) depth += 1;
    else if (c === closeCh && --depth === 0) return i;
  }
  return src.length;
}

/** The opening tag of a JSX element that starts at `start` (braces and strings skipped). */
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

/** Manage-act copy names inside the header-row slots of every page header in `source`. */
export function manageInHeaderRow(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const hits: string[] = [];
  for (const m of code.matchAll(/<(PageFrame|PageHeader|PageHeaderColumn)\b/g)) {
    const tag = openingTag(code, m.index!);
    for (const slot of SLOTS) {
      const at = tag.search(new RegExp(`\\s${slot}=\\{`));
      if (at < 0) continue;
      const open = tag.indexOf('{', at);
      const value = tag.slice(open, closeOf(tag, open, '{', '}') + 1);
      for (const name of value.matchAll(MANAGE_NAME)) hits.push(`${slot}: ${name[0]}`);
    }
  }
  return hits;
}

const files = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ });
const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

describe('an object page header keeps Remove and Settings in More (`[manage in more]`)', () => {
  afterEach(cleanup);

  it('reads the page headers of the product', () => {
    const headers = files.reduce((n, f) => n + (f.text.match(/<(PageFrame|PageHeader|PageHeaderColumn)\b/g)?.length ?? 0), 0);
    expect(headers).toBeGreaterThan(30);
    expect(files.some((f) => rel(f.abs) === 'features/extensions/details/ExtensionDetailsPage.tsx')).toBe(true);
  });

  it('catches a labeled Remove in the actions slot and leaves the More items alone', () => {
    expect(manageInHeaderRow('<PageFrame id="x" actions={<><Button>{ACC_EXT_REMOVE}</Button>{pin}</>} />')).toEqual(['actions: ACC_EXT_REMOVE']);
    expect(manageInHeaderRow('<PageFrame id="x" actions={pin} more={[{ label: ACC_EXT_REMOVE }, { label: ACC_EXT_SETTINGS }]} />')).toEqual([]);
  });

  it('names no Remove, Delete or Settings in any header row slot', () => {
    const sites = files.flatMap((f) => manageInHeaderRow(f.text).map((hit) => `${rel(f.abs)}: ${hit}`));
    expect(sites, FIX).toEqual([]);
  });

  it('the page-header contract fails a labeled Remove in the row and passes the icon-only run with More', () => {
    const audit = () => auditTreatments(document.body, [{ name: 'pageHeaderColumnTreatment', contract: pageHeaderColumnTreatment }]);
    const more = [{ id: 'p-remove', label: ACC_EXT_REMOVE, onSelect: () => {} }];
    render(
      <MemoryRouter>
        <PageFrame id="p" title={T.title} actions={<HeaderIconButton id="p-pin" icon="keep" label={T.pin} onClick={() => {}} />} more={more}>
          <p>{T.body}</p>
        </PageFrame>
      </MemoryRouter>,
    );
    expect(audit().contracts[0].failures.map((f) => f.message)).toEqual([]);
    cleanup();
    render(
      <MemoryRouter>
        <PageFrame
          id="p"
          title={T.title}
          actions={
            <Button id="p-remove" type="button" variant="on-surface" size="ui-small">
              {ACC_EXT_REMOVE}
            </Button>
          }
        >
          <p>{T.body}</p>
        </PageFrame>
      </MemoryRouter>,
    );
    expect(audit().contracts[0].failures.map((f) => f.message).join('\n')).toContain('[manage in more]');
  });
});
