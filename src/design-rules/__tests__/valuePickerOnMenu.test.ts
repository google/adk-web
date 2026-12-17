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

// A value picker is the select pattern, never the kit Menu (`src/sdk/docs/patterns-select.md`:
// "a value picker pops a listbox, never a menu"). The kit Menu runs actions and view options. The guard reads the syntax
// tree: a file is a value picker on the Menu when it renders `MenuItem` (or `MenuListItem`) rows that pick one value
// (`selectionType="single"`, `role="menuitemradio"`, or a `selected` that compares) and also shows, outside those rows, the value they compare
// (the trigger's label: `{current.label}`, `label={…value…}`). Remaining sites wait for migration onto `Select`;
// the list only shrinks.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { PRODUCT_ROOTS, SRC, sourceFiles, sourcePaths } from '../../../test/sourceIndex.ts';

// A source scan of the whole tree takes seconds when many test files run at once.
vi.setConfig({ testTimeout: 60_000 });

/** Files that pick a value through the kit Menu today, each with its way out. Shrink only. */
const PICKERS_PENDING: Record<string, string> = {
  'features/playground/HeaderPickers.tsx': 'session pill includes New session action row alongside picked sessions',
};

const ROW_TAGS = new Set(['MenuItem', 'MenuListItem']);
const OWNERS = ['ui/menu/'];

const attr = (el: ts.JsxOpeningLikeElement, name: string) =>
  el.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
const attrString = (el: ts.JsxOpeningLikeElement, name: string) => {
  const a = attr(el, name);
  if (!a || !a.initializer) return null;
  if (ts.isStringLiteral(a.initializer)) return a.initializer.text;
  if (ts.isJsxExpression(a.initializer) && a.initializer.expression && ts.isStringLiteralLike(a.initializer.expression)) return a.initializer.expression.text;
  return null;
};
/** A name read as a value: not a property name (`s.id`), an attribute name or a parameter. */
const isValueName = (n: ts.Identifier) =>
  !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !ts.isParameter(n.parent) && !ts.isPropertyAssignment(n.parent) && !ts.isJsxAttribute(n.parent);
const identifiersIn = (node: ts.Node | undefined, out = new Set<string>()) => {
  if (!node) return out;
  if (ts.isIdentifier(node) && isValueName(node)) out.add(node.text);
  ts.forEachChild(node, (c) => void identifiersIn(c, out));
  return out;
};

/** The component a node sits in: the nearest function that is not a callback. */
function componentOf(n: ts.Node): ts.Node | null {
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent)
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p) || ts.isFunctionDeclaration(p)) && !(p.parent && ts.isCallExpression(p.parent) && !/^(forwardRef|memo)$/.test(p.parent.expression.getText())))
      return p;
  return null;
}

/** Why a file is a value picker on the kit Menu, or null. */
export function menuPickerReason(code: string, file = 'x.tsx'): string | null {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const picked = new Set<string>();
  const rows: ts.Node[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ROW_TAGS.has(n.tagName.getText(sf))) {
      // A row that picks one value: the single selection type, the radio role, or a `selected` that compares
      // (`selected={n === rowsPerPage}`, the DataTable rows-per-page shape).
      const sel = attr(n, 'selected');
      const compares = !!sel?.initializer && ts.isJsxExpression(sel.initializer) && !!sel.initializer.expression && ts.isBinaryExpression(sel.initializer.expression) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(sel.initializer.expression.operatorToken.kind);
      const single = attrString(n, 'selectionType') === 'single' || attrString(n, 'role') === 'menuitemradio' || compares;
      if (single) {
        rows.push(ts.isJsxOpeningElement(n) ? n.parent : n);
        // The row's own loop variables (`(r) => <MenuItem selected={r === range} />`) are not the picked value.
        const params = new Set<string>();
        for (let p: ts.Node | undefined = n.parent; p; p = p.parent)
          if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && p.parent && ts.isCallExpression(p.parent)) for (const q of p.parameters) identifiersIn(q.name, params);
        for (const name of ['selected', 'checked', 'aria-checked', 'isSelected']) {
          const a = attr(n, name);
          if (a?.initializer && ts.isJsxExpression(a.initializer)) for (const id of identifiersIn(a.initializer.expression)) if (!params.has(id)) picked.add(id);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!rows.length) return null;
  // A row's loop callback (`items.map((item) => { const d = …; return <MenuItem /> })`) belongs to the rows too.
  const scopes = rows.map((r) => {
    let top: ts.Node = r;
    for (let p: ts.Node | undefined = r.parent; p; p = p.parent) if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && p.parent && ts.isCallExpression(p.parent)) top = p;
    return top;
  });
  /** The components that draw the rows: the value must show in one of them. */
  const homes = new Set(rows.map((r) => componentOf(r)));
  const inRows = (n: ts.Node) => scopes.some((r) => n.getStart(sf) >= r.getStart(sf) && n.end <= r.end);
  // A label the caller computes from the picked value and passes in (`({ label, currentId }) => …`): a prop named
  // like a shown value, in a component whose radio rows compare another of its props.
  const SHOWN_PROP = /^(label|value|current\w*|selected\w*|picked\w*|chosen\w*)$/;
  const propsOf = (n: ts.Node): string[] => {
    const c = componentOf(n);
    const first = c && (ts.isArrowFunction(c) || ts.isFunctionExpression(c) || ts.isFunctionDeclaration(c)) ? c.parameters[0] : undefined;
    return first && ts.isObjectBindingPattern(first.name) ? first.name.elements.map((e) => e.name.getText(sf)) : [];
  };
  for (const r of rows) {
    const props = propsOf(r);
    const inRow = identifiersIn(r);
    // A prop the row draws itself (`headline={label}`) is the row's own text, not the trigger's.
    if (props.some((p) => picked.has(p))) for (const p of props) if (SHOWN_PROP.test(p) && !inRow.has(p)) picked.add(p);
  }
  // Names derived from the picked value: `const current = items.find((s) => s.id === currentId)`.
  const shown = new Set(picked);
  const derive = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name) && !inRows(n) && [...identifiersIn(n.initializer)].some((id) => picked.has(id))) shown.add(n.name.text);
    ts.forEachChild(n, derive);
  };
  derive(sf);
  // Loop variables and the row props themselves say nothing; the value shows when a name of `shown` is rendered outside
  // the rows: as text, or as a label-like prop of another element.
  const generic = new Set(['m', 's', 'o', 'opt', 'option', 'item', 'i', 'id', 'x', 'true', 'false', 'undefined', 'null']);
  let hit: string | null = null;
  const look = (n: ts.Node) => {
    if (hit) return;
    if (!inRows(n) && homes.has(componentOf(n))) {
      const label = ts.isJsxAttribute(n) && /^(label|title|value|headline|children|aria-label|text)$/.test(n.name.getText(sf)) ? n.initializer : null;
      const text = ts.isJsxExpression(n) && n.parent && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent)) ? n : null;
      const expr = label ?? text;
      const outside = (node: ts.Node | undefined, out: ts.Identifier[] = []): ts.Identifier[] => {
        if (!node || inRows(node)) return out;
        if (ts.isIdentifier(node) && isValueName(node)) out.push(node);
        ts.forEachChild(node, (c) => void outside(c, out));
        return out;
      };
      if (expr) for (const id of outside(expr).map((x) => x.text)) if (shown.has(id) && !generic.has(id)) hit = `shows \`${id}\` outside its radio rows (line ${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1})`;
    }
    ts.forEachChild(n, look);
  };
  look(sf);
  return hit;
}

describe('a value picker is the select pattern, not the kit Menu', () => {
  it('flags a Menu whose radio rows pick the value its trigger shows, and passes a menu of actions', () => {
    const picker = [
      "export const P = () => {",
      "  const [range, setRange] = useState('7d');",
      '  return (<>',
      '    <button onClick={open}>{range}</button>',
      '    <Menu open={o}>{RANGES.map((r) => <MenuItem key={r} selectionType="single" selected={r === range} headline={r} onClick={() => setRange(r)} />)}</Menu>',
      '  </>);',
      '};',
    ].join('\n');
    expect(menuPickerReason(picker)).toMatch(/shows `range`/);
    const derived = picker.replace('{range}</button>', '{current.label}</button>').replace("const [range", "const current = OPTS.find((x) => x.id === range);\n  const [range");
    expect(menuPickerReason(derived)).toMatch(/shows `current`/);
    // A view option in a menu whose trigger says what it does, not what is picked.
    expect(menuPickerReason(picker.replace('{range}</button>', '{SORT_LABEL}</button>'))).toBeNull();
    expect(menuPickerReason('export const A = () => <Menu><MenuItem headline={EDIT} onClick={edit} /></Menu>;')).toBeNull();
    // The trigger's label computed by the caller and passed in beside the picked id.
    const passed = [
      'export const P = ({ label, currentId, items }: Props) => (<>',
      '  <PickerButton label={label} onClick={open} />',
      '  <Menu>{items.map((s) => <MenuItem key={s.id} role="menuitemradio" aria-checked={s.id === currentId} headline={s.title} />)}</Menu>',
      '</>);',
    ].join('\n');
    expect(menuPickerReason(passed)).toMatch(/shows `label`/);
    // Rows that only compare in `selected` (no selection type), with the trigger text the compared value.
    const compared = [
      'export const Pager = ({ rowsPerPage, set }: P) => (<>',
      '  <button onClick={open}>{rowsPerPage}</button>',
      '  <Menu>{[10, 25].map((n) => <MenuItem key={n} headline={String(n)} selected={n === rowsPerPage} onClick={() => set(n)} />)}</Menu>',
      '</>);',
    ].join('\n');
    expect(menuPickerReason(compared)).toMatch(/shows `rowsPerPage`/);
  });

  it('finds no value picker on the kit Menu outside the shrinking list', () => {
    const found = sourcePaths(SRC)
      .map((f) => path.relative(SRC, f).split(path.sep).join('/'))
      .filter((f) => /\.tsx$/.test(f) && !/(^|\/)__tests__\//.test(f) && !OWNERS.some((o) => f.startsWith(o)))
      .map((f) => [f, menuPickerReason(fs.readFileSync(path.join(SRC, f), 'utf8'), f)] as const)
      .filter((e): e is readonly [string, string] => e[1] !== null);
    const fresh = found.filter(([f]) => !(f in PICKERS_PENDING)).map(([f, why]) => `${f}: ${why}`);
    expect(fresh, 'a control that shows a value and changes it is the Select pattern (src/sdk/docs/patterns-select.md), not the kit Menu').toEqual([]);
    const stale = Object.keys(PICKERS_PENDING).filter((f) => !found.some(([g]) => g === f));
    expect(stale).toEqual([]);
  });
});

describe('dropdown fields: one density, no native selects, and drop arrows stay in their owners', () => {
  const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');
  const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const NATIVE_SELECT_BASELINE: string[] = [];

  it('the field has one density: no compact box that takes its label from outside', () => {
    const text = sourceFiles(PRODUCT_ROOTS).find((f) => rel(f.abs) === 'ui/shared/SettingsFields.tsx')!.text;
    const start = text.indexOf('interface AccFieldButtonProps');
    const end = text.indexOf("FieldButton.displayName = 'FieldButton'");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const owner = stripComments(text.slice(start, end));
    expect(owner, 'a compact variant').not.toMatch(/\bcompact\b/);
    expect(owner, 'a label outside the box').not.toMatch(/\blabelledBy\b/);
  });

  it('no new native select anywhere in the command center', () => {
    const offenders = sourceFiles(PRODUCT_ROOTS)
      .filter((f) => /<select\b/.test(stripComments(f.text)))
      .map((f) => rel(f.abs))
      .sort();
    expect(offenders, 'a native <select>: use SettingsSelectField (a dialog: FormSelectField)').toEqual(NATIVE_SELECT_BASELINE);
  });

  const DROP_ARROW_OWNERS: Record<string, string> = {
    'ui/shared/SettingsFields.tsx': 'the dropdown field itself',
    'platform/shared/PillSelect.tsx': 'PillSelect inline objective pick',
    'platform/shared/RangeMenu.tsx': 'quiet time range menu',
    'features/inspector/InspectorView.tsx': 'quiet inspector picker menu',
    'features/playground/HeaderPickers.tsx': 'Playground header picker',
    'features/playground/TrySwitcher.tsx': 'Playground banner environment switcher',
    'platform/shared/RunPicker.tsx': 'trace run picker in canvas toolbar',
  };

  it('a drop arrow is drawn by the field or by a known quiet menu', () => {
    const drawers = sourceFiles(PRODUCT_ROOTS)
      .filter((f) => stripComments(f.text).includes('arrow_drop_down'))
      .map((f) => rel(f.abs))
      .sort();
    const unknown = drawers.filter((f) => !(f in DROP_ARROW_OWNERS));
    expect(unknown, 'a new hand-drawn dropdown: use SettingsSelectField / FormSelectField').toEqual([]);
    const gone = Object.keys(DROP_ARROW_OWNERS).filter((f) => !drawers.includes(f));
    expect(gone, 'no longer draws a drop arrow: remove from list').toEqual([]);
  });
});
