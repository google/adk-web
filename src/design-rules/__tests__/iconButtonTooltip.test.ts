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

// Guards `rules/icon-button-tooltip.md` (`[icon tooltip]`; design review 2026-11-25 on the Key metrics dialog's grip: "Have hover
// tooltip for those icon-only buttons. Make sure that's applied consistently across the prototype."). The guard reads the
// syntax tree: a control whose face is only a glyph (`<IconButton>`, `<ComposerIconButton>`, or a `<button>`, `<a>` or
// `role="button"` element holding an `<Icon>`, a `*Icon` component, an `<svg>` or an `<img>` and no words) sits in the
// kit `Tooltip`, in the same component, or is rendered through a name the component puts in a `Tooltip`. `HeaderIconButton`
// and `PanelIconButton` draw their own tip, so their call sites pass, and an info button that anchors the kit hover card
// (`HoverCard`) is named by the card. A native `title` on such a control fails too (`[tooltip text fits]`). A face it
// cannot read (a prop, a call) is left to review and the census.
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

// A source scan of the whole tree takes seconds when many test files run at once.
vi.setConfig({ testTimeout: 60_000 });

/** Kit files whose icon-only controls the product never draws, each with its way out. Shrink only. */
const PENDING: Record<string, string> = {
  'ui/navigation-rail/NavRail.tsx':
    "the rail header's back, collapse and search buttons: the shell hides that header (`showHeader={false}`, `hideSearchButton`); collapse and search draw hand-rolled tips",
  'ui/navigation-rail/NavRailListItem.tsx':
    'the admin-console, pin, more, secondary and expand buttons: no product row passes them (ModeNav rows are labeled)',
  'ui/navigation-rail/NavComboButton.tsx': "the combo row's unlabeled secondary button, drawn only by NavRailListItem's combo variant",
};

/** Folders the scan skips: the SDK gallery, the dev-only tuners and test helpers. */
const SKIP_DIRS = ['__tests__', 'node_modules', 'gallery', 'tune', 'testing'];

/** Icon-only by definition: the face is the child glyph. */
const ICON_BUTTONS = new Set(['IconButton', 'ComposerIconButton']);
/** Controls whose face may be words or a glyph. */
const CONTROLS = new Set(['button', 'a']);
const GLYPH = /^(Icon|svg|img)$|Icon$|Glyph$/;

type Face = 'glyph' | 'words' | 'unknown' | 'none';
type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;

const tagOf = (el: Jsx) => (ts.isJsxElement(el) ? el.openingElement.tagName : el.tagName).getText();
const attrsOf = (el: Jsx) => (ts.isJsxElement(el) ? el.openingElement.attributes : el.attributes);
const attr = (el: Jsx, name: string) =>
  attrsOf(el).properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
const attrText = (el: Jsx, name: string): string | null => {
  const a = attr(el, name);
  if (!a?.initializer) return null;
  if (ts.isStringLiteral(a.initializer)) return a.initializer.text;
  return a.initializer.getText();
};

/** Words win, then a face the scan cannot read, then a glyph. */
function join(faces: Face[]): Face {
  if (faces.includes('words')) return 'words';
  if (faces.includes('unknown')) return 'unknown';
  return faces.includes('glyph') ? 'glyph' : 'none';
}

function faceOfExpression(e: ts.Expression): Face {
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) return faceOfElement(e);
  if (ts.isJsxFragment(e)) return faceOfChildren(e.children);
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return faceOfExpression(e.right);
  if (ts.isConditionalExpression(e)) return join([faceOfExpression(e.whenTrue), faceOfExpression(e.whenFalse)]);
  if (e.kind === ts.SyntaxKind.NullKeyword || e.kind === ts.SyntaxKind.FalseKeyword || (ts.isIdentifier(e) && e.text === 'undefined')) return 'none';
  if (ts.isStringLiteralLike(e) || ts.isTemplateExpression(e) || ts.isNumericLiteral(e)) return 'words';
  return 'unknown';
}

function faceOfElement(el: Jsx): Face {
  const tag = tagOf(el);
  if (GLYPH.test(tag)) return 'glyph';
  // Words only a screen reader hears leave the face a glyph.
  if (/\bsr-only\b/.test(attrText(el, 'className') ?? '')) return 'none';
  const lower = /^[a-z]/.test(tag);
  if (ts.isJsxSelfClosingElement(el)) return lower ? 'none' : 'unknown';
  return lower ? faceOfChildren(el.children) : 'unknown';
}

function faceOfChildren(children: ts.NodeArray<ts.JsxChild>): Face {
  return join(
    children.map((c): Face => {
      if (ts.isJsxText(c)) return c.getText().trim() ? 'words' : 'none';
      if (ts.isJsxExpression(c)) return c.expression ? faceOfExpression(c.expression) : 'none';
      if (ts.isJsxFragment(c)) return faceOfChildren(c.children);
      return faceOfElement(c);
    }),
  );
}

/** Whether `el` is a control whose face is only a glyph. */
function iconOnly(el: Jsx): boolean {
  const tag = tagOf(el);
  const role = attrText(el, 'role');
  if (!ICON_BUTTONS.has(tag) && !CONTROLS.has(tag) && role !== 'button') return false;
  // A pass-through owner (`<IconButton ref={ref} {...props} />`) is judged at its call sites.
  if (ts.isJsxSelfClosingElement(el)) return false;
  return faceOfChildren(el.children) === 'glyph';
}

const isFunction = (n: ts.Node) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);

/** The kit `Tooltip` around `el` in its component, if any. */
function inTooltip(el: Jsx): boolean {
  for (let p: ts.Node | undefined = el.parent; p && !isFunction(p); p = p.parent) {
    if (ts.isJsxElement(p) && tagOf(p) === 'Tooltip') return true;
  }
  return false;
}

/** The component around `el` (the nearest function), or the file. */
function homeOf(n: ts.Node): ts.Node | undefined {
  let home: ts.Node | undefined = n.parent;
  while (home && !isFunction(home) && !ts.isSourceFile(home)) home = home.parent;
  return home;
}

/** Whether `home` renders the element named `tag` somewhere. */
function renders(home: ts.Node | undefined, tag: string): boolean {
  let found = false;
  const look = (n: ts.Node) => {
    if (found) return;
    if ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && tagOf(n) === tag) {
      found = true;
      return;
    }
    ts.forEachChild(n, look);
  };
  if (home) look(home);
  return found;
}

/** `el` is held in a name (`const node = <IconButton>…`, `node = (…)`) that its component renders inside a `Tooltip`. */
function heldInTooltip(el: Jsx): boolean {
  let name: string | null = null;
  let p: ts.Node | undefined = el.parent;
  while (p && (ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p) || ts.isBinaryExpression(p))) {
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(p.left)) {
      name = p.left.text;
      break;
    }
    p = p.parent;
  }
  if (!name && p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) name = p.name.text;
  if (!name) return false;
  const home = p ? homeOf(p) : undefined;
  let found = false;
  const look = (n: ts.Node) => {
    if (found) return;
    if (ts.isJsxExpression(n) && n.expression && ts.isIdentifier(n.expression) && n.expression.text === name && n.parent && ts.isJsxElement(n.parent) && tagOf(n.parent) === 'Tooltip') {
      found = true;
      return;
    }
    ts.forEachChild(n, look);
  };
  if (home) look(home);
  return found;
}

export interface IconTipFinding {
  line: number;
  tag: string;
  why: string;
}

/** Every icon-only control in `code` with no kit tooltip, or with a native `title`. */
export function iconTipFindings(code: string, file = 'x.tsx'): IconTipFinding[] {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: IconTipFinding[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && iconOnly(n)) {
      const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
      const tag = tagOf(n);
      if (attr(n, 'title')) out.push({ line, tag, why: 'a native `title`: move it to the kit Tooltip' });
      // A control that anchors the kit hover card (`HoverCard`, opened on hover and focus) is named by the card's title.
      else if (!inTooltip(n) && !heldInTooltip(n) && !renders(homeOf(n), 'HoverCard'))
        out.push({ line, tag, why: 'no kit Tooltip: wrap it, or use HeaderIconButton' });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('every icon-only control names itself in the kit tooltip (`[icon tooltip]`)', () => {
  it('flags a bare glyph control and a native title, and passes a tipped one, an owner and a labeled one', () => {
    const bare = 'export const A = () => <button aria-label={CLOSE} onClick={close}><Icon size={16}>close</Icon></button>;';
    expect(iconTipFindings(bare)).toEqual([{ line: 1, tag: 'button', why: expect.stringMatching(/no kit Tooltip/) }]);
    const grip = 'export const G = () => <span><button aria-label={MOVE}><GripIcon size={18} /></button></span>;';
    expect(iconTipFindings(grip)).toHaveLength(1);
    const kit = 'export const K = () => <IconButton aria-label={NEXT}><Icon>chevron_right</Icon></IconButton>;';
    expect(iconTipFindings(kit)).toHaveLength(1);
    const svg = 'export const P = () => <div role="button" tabIndex={0} aria-label={PIN}><svg viewBox="0 0 10 10" /></div>;';
    expect(iconTipFindings(svg)).toHaveLength(1);
    const titled = 'export const T = () => <Tooltip content={X}><button title={X} aria-label={X}><Icon>x</Icon></button></Tooltip>;';
    expect(iconTipFindings(titled)).toEqual([{ line: 1, tag: 'button', why: expect.stringMatching(/native `title`/) }]);
    const toggled = 'export const C = ({ open }) => <button aria-label={X}>{open ? <Icon>expand_less</Icon> : <Icon>expand_more</Icon>}</button>;';
    expect(iconTipFindings(toggled)).toHaveLength(1);

    expect(iconTipFindings(bare.replace('<button', '<Tooltip content={CLOSE}><button').replace('</button>', '</button></Tooltip>'))).toEqual([]);
    expect(iconTipFindings(`export const H = () => <HeaderIconButton id="x" icon="close" label={CLOSE} />;`)).toEqual([]);
    expect(iconTipFindings('export const L = () => <button onClick={go}><Icon>add</Icon>{ADD_LABEL}</button>;')).toEqual([]);
    expect(iconTipFindings('export const W = () => <button onClick={go}><Icon>add</Icon>Add</button>;')).toEqual([]);
    expect(iconTipFindings('export const S = () => <button><Icon>x</Icon><span className="sr-only">{X}</span></button>;')).toHaveLength(1);
    expect(iconTipFindings('export const O = (props) => <IconButton ref={ref} {...props} size="composer" />;')).toEqual([]);
    // A control held in a name and rendered inside a Tooltip (MenuItem's trailing buttons).
    const held = [
      'export const M = ({ tip }) => {',
      '  let node;',
      '  node = (<IconButton onClick={go}><Icon>push_pin</Icon></IconButton>);',
      '  return tip ? <Tooltip content={tip}>{node}</Tooltip> : node;',
      '};',
    ].join('\n');
    expect(iconTipFindings(held)).toEqual([]);
    // An info button that anchors the kit hover card, opened on hover and focus (the Playground banner's why).
    const why = [
      'export const Why = ({ why }) => {',
      '  const hover = useHoverCard();',
      '  return (<><button ref={set} aria-label={WHY} onPointerEnter={(e) => hover.enter(e.currentTarget)}><Icon>info</Icon></button>',
      '    {hover.open && <HoverCard title={WHY} anchor={button}>{why}</HoverCard>}</>);',
      '};',
    ].join('\n');
    expect(iconTipFindings(why)).toEqual([]);
    expect(iconTipFindings(why.replace(/<HoverCard[^]*<\/HoverCard>/, '<HoverFloat anchor={button}>{why}</HoverFloat>'))).toHaveLength(1);
  });

  it('finds no icon-only control without a kit tooltip outside the shrinking list', () => {
    const found = sourceFiles(SRC, { ext: /\.tsx$/, skipDirs: SKIP_DIRS })
      .filter((f) => !/\.demo\.tsx$/.test(f.path))
      .map((f) => [f.path.replace(/^src\//, ''), iconTipFindings(f.text, f.path)] as const)
      .filter(([, hits]) => hits.length > 0);
    const fresh = found
      .filter(([f]) => !(f in PENDING))
      .flatMap(([f, hits]) => hits.map((h) => `${f}:${h.line} <${h.tag}>: ${h.why}`));
    expect(fresh, 'an icon-only control names itself on hover and focus (rules/icon-button-tooltip.md)').toEqual([]);
    const stale = Object.keys(PENDING).filter((f) => !found.some(([g]) => g === f));
    expect(stale, 'fixed: take the file off PENDING').toEqual([]);
  });
});
