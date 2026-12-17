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

// A row's More menu is the table owner's (`rules/table-treatment.md`): a `MoreMenu` or kit `Menu` written into a table
// column's `cell` opens the row too when the table has `onOpen` (a press or Enter on More navigates away). The owner
// way is `actionsColumn({ ..., more })` (`sdk/patterns/table/Table.tsx`), whose More never opens the row. The check
// reads each `cell` (a property, a method, or a same-file function it names) and follows same-file components and
// helpers it renders or calls.
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

/** The table owners: their own `cell` renders the row's More through `TableRowActions`. */
const OWNER_DIRS = ['sdk/patterns/table/', 'ui/shared/table/'];
const ROW_MENU = /^(MoreMenu|Menu)$/;

/** Each `cell` in `text` that renders a row menu, as `line: <path to the menu>`. */
export function rowMenusInCells(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const decls = new Map<string, ts.Node>();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) decls.set(st.name.text, st);
    else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) decls.set(d.name.text, d);
  }
  const menuIn = (node: ts.Node, seen: Set<string>): string | null => {
    let hit: string | null = null;
    const follow = (name: string, via: string) => {
      if (!decls.has(name) || seen.has(name)) return;
      seen.add(name);
      const inner = menuIn(decls.get(name)!, seen);
      if (inner) hit = `${via} > ${inner}`;
    };
    const visit = (n: ts.Node) => {
      if (hit) return;
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName)) {
        const tag = n.tagName.text;
        if (ROW_MENU.test(tag)) {
          hit = tag;
          return;
        }
        follow(tag, tag);
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) follow(n.expression.text, `${n.expression.text}()`);
      if (!hit) ts.forEachChild(n, visit);
    };
    visit(node);
    return hit;
  };
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isPropertyAssignment(n) || ts.isMethodDeclaration(n) || ts.isShorthandPropertyAssignment(n)) && n.name.getText(sf) === 'cell') {
      const body = ts.isPropertyAssignment(n) ? n.initializer : ts.isShorthandPropertyAssignment(n) ? n.name : n;
      const named = ts.isIdentifier(body) ? decls.get(body.text) : undefined;
      const menu = menuIn(named ?? body, new Set());
      if (menu) out.push(`${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: ${menu}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const MESSAGE =
  'a row menu in a hand-written table column `cell`: a press or Enter on its More also opens the row. Pass `more` to `actionsColumn` (`sdk/patterns/table/Table.tsx`) instead; its More never opens the row (src/sdk/docs/patterns-table.md, "Do not hand-build")';

describe('a row menu in a table goes through actionsColumn', () => {
  it('reads a menu in a cell, through a same-file component or helper, and passes the owner column', () => {
    const hand = [
      "const columns = [{ key: 'actions', label: ACTIONS, numeric: true, fixed: true, cell: (a) => <MoreMenu idPrefix={a.id} items={items(a)} /> }];",
      'const RowMore = ({ a }) => <Menu trigger={<button />} items={[]} />;',
      "const more = (a) => <RowMore a={a} />;",
      "const columns2 = [{ key: 'actions', cell: more }, { key: 'x', cell(a) { return renderMenu(a); } }];",
      'function renderMenu(a) { return <MoreMenu idPrefix={a.id} items={[]} />; }',
    ].join('\n');
    expect(rowMenusInCells('features/x/Agents.tsx', hand)).toEqual(['1: MoreMenu', '4: RowMore > Menu', '4: renderMenu() > MoreMenu']);
    const owner = "const columns = [{ key: 'agent', cell: (a) => a.name }, actionsColumn({ id: 'agents', rowKey: (a) => a.name, actions: () => [], more: (a) => [{ id: 'pause', label: PAUSE, onSelect: () => pause(a) }] })];";
    expect(rowMenusInCells('features/x/Agents.tsx', owner)).toEqual([]);
  });

  it('no product table column renders a MoreMenu or Menu in its cell', () => {
    const files = sourceFiles(SRC, { ext: /\.tsx$/ }).map((f) => ({ file: path.relative(SRC, f.abs).split(path.sep).join('/'), text: f.text }));
    expect(files.length, "the scan reads the tree (476 .tsx files on 2026-11-24)").toBeGreaterThan(300);
    const offenders = files
      .filter((f) => !OWNER_DIRS.some((dir) => f.file.startsWith(dir)) && /\bcell\b/.test(f.text) && /<(MoreMenu|Menu)\b/.test(f.text))
      .flatMap((f) => rowMenusInCells(f.file, f.text).map((site) => `${f.file}:${site}`));
    expect(offenders, MESSAGE).toEqual([]);
  });
});
