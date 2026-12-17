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

// The card grids of one file, read from its syntax tree, for the card-gap and connected-columns guards
// (`rules/card-gap.md`, `rules/connected-columns.md`). A grid is a host element whose classes or inline style set equal columns:
// `grid-cols-N`, `grid-cols-[repeat(…)]`, `grid-flow-col` with `auto-cols-*`, or a `gridTemplateColumns: 'repeat(…)'`
// style, also through a same-file constant. It holds cards when its children draw them: the card class (`ACC_CARD`,
// `ACC_CARD_SURFACE`, `cardClass(`, `rounded-card`), a component named `…Card` or `…Tile`, or a component or function
// of the same file that draws one, or a direct child that is a framed block (a surface fill with corners). So a form laid out in two columns is no card grid and needs no registration, and a
// card behind a helper is still a card.
import ts from 'typescript';

/** One equal-column grid. */
export interface GridSite {
  /** 1-based line of the host element (or of the class constant). */
  line: number;
  /** The host's class and style text, constants resolved. */
  host: string;
  /** Its children draw cards (see above). */
  cards: boolean;
  /** Its children draw in-page cards through the card class (`ACC_CARD`, `ACC_CARD_SURFACE`, `cardClass(`). */
  inPageCards: boolean;
  /** The cards come from a `.map(` (a list of tiles). */
  mapped: boolean;
  /**
   * Its direct children (or the roots a `.map(` returns) are in-page cards: the element carries the card class, or it is a
   * same-file component or function whose root does. Catches grids of tiles laid out by hand.
   */
  tiles: boolean;
  /** Two to eleven equal columns at some breakpoint, an auto-flow of columns, or an inline `repeat(…)` (not a 12-column layout). */
  multiColumn: boolean;
  /** The host states a gap of its own (a class `gap-N` / `gap-[Npx]`, or an inline `gap`, `columnGap`, `rowGap`). */
  ownGap: boolean;
  /** Two columns at some breakpoint. */
  twoColumns: boolean;
  /** Found as a class constant that no element of the file uses (another file draws it). */
  constant: boolean;
}

const EQUAL_CLASS = /\bgrid-cols-(?:\d+|\[repeat\()|\bgrid-flow-col\b[\s\S]*\bauto-cols-|\bauto-cols-[\s\S]*\bgrid-flow-col\b/;
const EQUAL_STYLE = /\bgridTemplateColumns\s*:\s*[`'"]\s*repeat\(|\bgridAutoFlow\s*:\s*[`'"]column/;
const OWN_GAP_CLASS = /(?<![\w-])gap-(?:x-|y-)?(?:\d|\[(?!var\())/;
const OWN_GAP_STYLE = /\b(?:gap|columnGap|rowGap)\s*:/;
const MULTI_COLUMN =
  /\bgrid-cols-(?:[2-9]|1[01])(?![\w-])|\bgrid-cols-\[repeat\((?:[2-9]|auto)|\bgrid-flow-col\b|gridTemplateColumns\s*:\s*[`'"]\s*repeat\(|gridAutoFlow\s*:\s*[`'"]column/;
const TWO_COLUMNS =
  /(?:^|[\s"'`:])(?:[a-z0-9-]+:|min-\[\d+px\]:)?grid-cols-2(?![\w-])|grid-cols-\[repeat\(2,|grid-cols-\[minmax\(0,[\d.]+fr\)_minmax\(0,[\d.]+fr\)\]|repeat\(\s*2\s*,/;
/** The card class in code: the card constant (not `ACC_CARD_GAP` and kin), its surface, the helper, the corner token. */
const IN_PAGE_CARD = /\bACC_CARD\b(?!_)|\bACC_CARD_SURFACE\b|\bcardClass\(|\brounded-card\b/;
/** A framed block: a surface fill with corners (an inset tile, a panel), read on a grid's direct children only. */
const SURFACE_FILL = /\bbg-ui-surface(?:-dim|-bright|-container[\w-]*)?\b|\bACC_CARD_INSET_(?:BLOCK|FILL)\b/;
const ROUNDED = /\brounded-(?!none\b)|\bACC_CARD_INSET_BLOCK\b/;
/** A component that is a card or tile by name; a hover card is a float, not a card in the grid. */
const CARD_TAG = /^(?!.*Hover)[A-Z]\w*(?:Card|Tile)$/;

/** The card grids of one file. `rel` only picks the parser's dialect. */
export function cardGridSites(code: string, rel = 'file.tsx'): GridSite[] {
  const sf = ts.createSourceFile(rel, code, ts.ScriptTarget.Latest, true, rel.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  // Same-file string constants (one level), and same-file functions and components with their bodies.
  const strings = new Map<string, string>();
  const bodies = new Map<string, ts.Node>();
  const visitDecl = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      let init: ts.Expression = node.initializer;
      while (ts.isAsExpression(init) || ts.isParenthesizedExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression;
      // Any value a class can come from: a string, a template, `[...].join(' ')`, `cn(...)`, another constant.
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) bodies.set(node.name.text, init.body);
      else if (!ts.isObjectLiteralExpression(init) && init.getText(sf).length < 400) strings.set(node.name.text, init.getText(sf));
      if (ts.isCallExpression(init)) {
        // forwardRef(...), memo(...): the component is the argument.
        const fn = init.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
        if (fn) bodies.set(node.name.text, fn);
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name && node.body) bodies.set(node.name.text, node.body);
    ts.forEachChild(node, visitDecl);
  };
  visitDecl(sf);

  const resolve = (text: string) => text.replace(/\b[A-Z][A-Z0-9_]+\b/g, (name) => (strings.has(name) ? `${name} ${strings.get(name)}` : name));

  // Which same-file functions draw cards, to a depth of three.
  const drawsCard = new Map<string, { any: boolean; inPage: boolean }>();
  const cardsIn = (node: ts.Node, depth: number): { any: boolean; inPage: boolean } => {
    let any = false;
    let inPage = false;
    const visit = (n: ts.Node) => {
      if (any && inPage) return;
      const text = n.getText(sf);
      if ((ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) && IN_PAGE_CARD.test(resolve(text))) {
        any = true;
        inPage = true;
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'cardClass') any = inPage = true;
      const tag = ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n) ? n.tagName.getText(sf) : null;
      const callee = ts.isCallExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : null;
      for (const name of [tag, callee]) {
        if (!name) continue;
        if (tag === name && CARD_TAG.test(name.split('.').pop() || '')) any = true;
        if (bodies.has(name) && depth > 0) {
          const inner = drawsCardOf(name, depth - 1);
          any ||= inner.any;
          inPage ||= inner.inPage;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return { any, inPage };
  };
  function drawsCardOf(name: string, depth: number) {
    if (!drawsCard.has(name)) {
      drawsCard.set(name, { any: false, inPage: false });
      drawsCard.set(name, cardsIn(bodies.get(name)!, depth));
    }
    return drawsCard.get(name)!;
  }

  const sites: GridSite[] = [];
  const usedConstants = new Set<string>();
  const attrText = (attrs: ts.JsxAttributes, name: string) => {
    for (const a of attrs.properties) if (ts.isJsxAttribute(a) && a.name.getText(sf) === name && a.initializer) return a.initializer.getText(sf);
    return '';
  };
  const visitJsx = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const cls = attrText(opening.attributes, 'className');
      const style = attrText(opening.attributes, 'style');
      for (const m of `${cls} ${style}`.matchAll(/\b[A-Z][A-Z0-9_]+\b/g)) usedConstants.add(m[0]);
      const classes = resolve(cls);
      const styles = resolve(style);
      if (EQUAL_CLASS.test(classes) || EQUAL_STYLE.test(styles)) {
        const children = ts.isJsxElement(node) ? node.children : ts.factory.createNodeArray<ts.JsxChild>([]);
        let any = false;
        let inPage = false;
        let mapped = false;
        const framed = (el: ts.Node | undefined) => {
          if (!el || !(ts.isJsxElement(el) || ts.isJsxSelfClosingElement(el))) return false;
          const text = resolve(attrText((ts.isJsxElement(el) ? el.openingElement : el).attributes, 'className'));
          return SURFACE_FILL.test(text) && ROUNDED.test(text);
        };
        const firstJsx = (n: ts.Node): ts.Node | undefined => {
          if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) return n;
          let found: ts.Node | undefined;
          ts.forEachChild(n, (c) => {
            found ||= firstJsx(c);
          });
          return found;
        };
        /** An element that is an in-page card: its own class, or the root of the same-file component it names. */
        const isCardEl = (el: ts.Node | undefined, depth = 2): boolean => {
          if (!el || !(ts.isJsxElement(el) || ts.isJsxSelfClosingElement(el))) return false;
          const opening = ts.isJsxElement(el) ? el.openingElement : el;
          if (IN_PAGE_CARD.test(resolve(attrText(opening.attributes, 'className')))) return true;
          const tag = opening.tagName.getText(sf);
          return depth > 0 && bodies.has(tag) && isCardEl(firstJsx(bodies.get(tag)!), depth - 1);
        };
        /** The roots a child stands for: the element itself, or what `.map(` callbacks and same-file calls return. */
        const rootsOf = (child: ts.Node): ts.Node[] => {
          if (!ts.isJsxExpression(child)) return [child];
          const out: ts.Node[] = [];
          const visit = (n: ts.Node) => {
            if (ts.isCallExpression(n)) {
              const fn = n.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
              if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'map' && fn) {
                const root = firstJsx(fn.body);
                if (root) out.push(root);
                return;
              }
              if (ts.isIdentifier(n.expression) && bodies.has(n.expression.text)) {
                const root = firstJsx(bodies.get(n.expression.text)!);
                if (root) out.push(root);
              }
            }
            ts.forEachChild(n, visit);
          };
          visit(child);
          return out;
        };
        let tiles = false;
        for (const child of children) {
          const c = cardsIn(child, 3);
          if (framed(ts.isJsxExpression(child) ? firstJsx(child) : child)) c.any = true;
          if (rootsOf(child).some((r) => isCardEl(r))) tiles = true;
          any ||= c.any;
          inPage ||= c.inPage;
          if (c.any && /\.map\(/.test(child.getText(sf))) mapped = true;
        }
        sites.push({
          line: lineOf(opening),
          host: `${classes} ${styles}`.trim(),
          cards: any,
          inPageCards: inPage,
          mapped,
          tiles,
          multiColumn: MULTI_COLUMN.test(classes) || MULTI_COLUMN.test(styles),
          ownGap: OWN_GAP_CLASS.test(classes) || OWN_GAP_STYLE.test(styles),
          twoColumns: TWO_COLUMNS.test(classes) || TWO_COLUMNS.test(styles),
          constant: false,
        });
      }
    }
    ts.forEachChild(node, visitJsx);
  };
  visitJsx(sf);

  // A grid class kept in a constant that no element here uses: another file draws it. Its children are unknown, so it
  // counts as a card grid (the guard's old reading).
  for (const [name, text] of strings) {
    if (usedConstants.has(name) || !/^[`'"]/.test(text) || !EQUAL_CLASS.test(text) || !/\bgrid\b/.test(text)) continue;
    const decl = findDecl(sf, name);
    sites.push({
      line: decl ? lineOf(decl) : 0,
      host: text,
      cards: true,
      inPageCards: false,
      mapped: false,
      tiles: false,
      multiColumn: MULTI_COLUMN.test(text),
      ownGap: OWN_GAP_CLASS.test(text),
      twoColumns: TWO_COLUMNS.test(text),
      constant: true,
    });
  }
  return sites.sort((a, b) => a.line - b.line);
}

function findDecl(sf: ts.SourceFile, name: string): ts.Node | null {
  let out: ts.Node | null = null;
  const visit = (n: ts.Node) => {
    if (out) return;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name) out = n;
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
