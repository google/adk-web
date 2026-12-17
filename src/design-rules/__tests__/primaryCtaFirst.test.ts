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

// Guards `../rules/primary-cta-first.md` (`[primary cta first]`): in an item's run of actions (a Needs attention
// row, a card, a panel section), the accent `<Button>` comes first, before every other labeled button. A run is the
// buttons one JSX parent draws, through fragments, `Tooltip` wrappers and conditionals, with each branch of `a ? b : c`
// read as its own case. The parser (not a regex) reads the source, so comments and strings never count. A variant set
// through a spread or a variable is not seen: write `variant="accent"` where the button is drawn.
import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles, PRODUCT_ROOTS } from '../../../test/sourceIndex.ts';

const ROOT = SRC;

/**
 * Runs that keep the accent last, by `<file from command-center>#<accent button id>`, each with its reason. Only a frame
 * belongs here (rule 2): a page or panel header (accent pill, then More and ✕), a canvas tab toolbar, a dialog footer
 * (confirm beside Cancel). It only grows with a reason. Empty since New agent became a modal (`[modal in place]`):
 * its footer is a dialog's, Cancel then the tonal confirm.
 */
const ACCENT_LAST: Readonly<Record<string, string>> = {};

/** Wrappers that sit around a button without leaving its run. */
const WRAPPERS = new Set(['Tooltip', 'Fragment', 'React.Fragment']);
/** At most this many conditional cases per run (two branches per `a ? b : c`). */
const CASE_CAP = 64;

interface RunButton {
  start: number;
  line: number;
  id: string;
  name: string;
  accent: boolean;
  labeled: boolean;
}
type Slot = { button: RunButton } | { branches: [Slot[], Slot[]] };

export interface RunFinding {
  line: number;
  /** The accent button's `id`, or its label when it has none. */
  accent: string;
  /** The run in order, the accent marked `*`. */
  order: string;
}

const openingOf = (el: ts.JsxElement | ts.JsxSelfClosingElement) => (ts.isJsxElement(el) ? el.openingElement : el);
const attrOf = (open: ts.JsxOpeningLikeElement, name: string) =>
  open.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);

function attrText(open: ts.JsxOpeningLikeElement, name: string): string {
  const init = attrOf(open, name)?.initializer;
  if (!init) return '';
  if (ts.isStringLiteral(init)) return init.text;
  const e = ts.isJsxExpression(init) ? init.expression : undefined;
  if (!e) return '';
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  return e.getText();
}

/** `variant="accent"`, or a conditional that can pick it (`variant={primary ? 'accent' : 'tonal-kit'}`). */
function isAccentVariant(open: ts.JsxOpeningLikeElement): boolean {
  const init = attrOf(open, 'variant')?.initializer;
  if (!init) return false;
  if (ts.isStringLiteral(init)) return init.text === 'accent';
  const e = ts.isJsxExpression(init) ? init.expression : undefined;
  return Boolean(e && /(['"`])accent\1/.test(e.getText()));
}

function isLabeled(el: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  if (!ts.isJsxElement(el)) return Boolean(attrOf(el, 'children'));
  return el.children.some((c) => (ts.isJsxText(c) ? c.text.trim() !== '' : ts.isJsxExpression(c) ? Boolean(c.expression) : true));
}

function buttonOf(el: ts.JsxElement | ts.JsxSelfClosingElement, sf: ts.SourceFile): RunButton | null {
  const open = openingOf(el);
  const tag = open.tagName.getText();
  const rawAccent = tag === 'button' && /\bbg-ui-accent(?![-\w])/.test(attrText(open, 'className'));
  if (tag !== 'Button' && !rawAccent) return null;
  const label = ts.isJsxElement(el) ? el.children.map((c) => c.getText()).join('').replace(/\s+/g, ' ').trim() : '';
  const start = el.getStart(sf);
  return {
    start,
    line: sf.getLineAndCharacterOfPosition(start).line + 1,
    id: attrText(open, 'id'),
    name: label || attrText(open, 'aria-label') || attrText(open, 'id') || tag,
    accent: rawAccent || isAccentVariant(open),
    labeled: isLabeled(el),
  };
}

function slotsOfChildren(children: ts.NodeArray<ts.JsxChild>, sf: ts.SourceFile): Slot[] {
  return children.flatMap((c) => slotsOf(c, sf));
}

function slotsOf(node: ts.Node, sf: ts.SourceFile): Slot[] {
  if (ts.isJsxFragment(node)) return slotsOfChildren(node.children, sf);
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const button = buttonOf(node, sf);
    if (button) return [{ button }];
    if (ts.isJsxElement(node) && WRAPPERS.has(node.openingElement.tagName.getText())) return slotsOfChildren(node.children, sf);
    return [];
  }
  if (ts.isJsxExpression(node)) return node.expression ? slotsOfExpr(node.expression, sf) : [];
  return [];
}

function slotsOfExpr(e: ts.Expression, sf: ts.SourceFile): Slot[] {
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    const gate = op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken;
    return gate ? slotsOfExpr(e.right, sf) : [];
  }
  if (ts.isConditionalExpression(e)) return [{ branches: [slotsOfExpr(e.whenTrue, sf), slotsOfExpr(e.whenFalse, sf)] }];
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return slotsOf(e, sf);
  return [];
}

/** Every order the run can draw, one per choice of conditional branches. */
function casesOf(slots: readonly Slot[]): RunButton[][] {
  let cases: RunButton[][] = [[]];
  for (const slot of slots) {
    if ('button' in slot) {
      cases = cases.map((c) => [...c, slot.button]);
      continue;
    }
    const next: RunButton[][] = [];
    for (const c of cases) for (const branch of slot.branches) for (const tail of casesOf(branch)) next.push([...c, ...tail]);
    cases = next.slice(0, CASE_CAP);
  }
  return cases;
}

/** The file's runs that hold an accent button and another labeled one: `bad` puts a labeled button before the accent. */
export function scanRuns(fileName: string, text: string): { bad: RunFinding[]; good: RunFinding[] } {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const seen = new Set<string>();
  const bad: RunFinding[] = [];
  const good: RunFinding[] = [];
  const visit = (node: ts.Node) => {
    const parent = ts.isJsxFragment(node) || (ts.isJsxElement(node) && !buttonOf(node, sf));
    if (parent) {
      for (const run of casesOf(slotsOfChildren(node.children, sf))) {
        const at = run.findIndex((b) => b.accent);
        if (at < 0) continue;
        const others = run.filter((b, i) => i !== at && b.labeled);
        if (others.length === 0) continue;
        const key = `${run[at].start}:${others.map((b) => b.start).join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const finding = {
          line: run[at].line,
          accent: run[at].id || run[at].name,
          order: run.map((b) => (b === run[at] ? `${b.name}*` : b.name)).join(' | '),
        };
        (run.slice(0, at).some((b) => b.labeled) ? bad : good).push(finding);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { bad, good };
}

const scan = () =>
  sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ }).map((f) => ({ rel: path.relative(ROOT, f.abs).split(path.sep).join('/'), ...scanRuns(f.abs, f.text) }));

describe('primary CTA first (`[primary cta first]`)', () => {
  it('catches a labeled button before the accent, in every conditional case', () => {
    const check = (jsx: string) => scanRuns('probe.tsx', `const x = (${jsx});`).bad.length;
    expect(check('<div><Button variant="on-surface">Deny</Button><Button variant="accent">Approve</Button></div>')).toBe(1);
    expect(check('<div><Button variant="accent">Approve</Button><Button variant="on-surface">Deny</Button></div>')).toBe(0);
    // The approval row's shape: a fragment in one branch of a conditional, then icon-only actions.
    expect(
      check(
        '<div>{waiting ? (<><Button variant="on-surface">Deny</Button><Button variant="accent">Approve</Button></>) : (<Button variant="accent">Open</Button>)}<HeaderIconButton icon="schedule" /></div>',
      ),
    ).toBe(1);
    // Behind a gate and inside a Tooltip, the order still counts; a raw accent button counts as the accent.
    expect(check('<div>{dirty && <Button {...ACC_CARD_BUTTON}>Reset</Button>}<Tooltip><Button variant="accent">Try</Button></Tooltip></div>')).toBe(1);
    expect(check('<div><Button>Cancel</Button><button className="bg-ui-accent px-4">Save</button></div>')).toBe(1);
    // Two branches of one conditional never draw together; an icon-only button before the accent is not a labeled one.
    expect(check('<div>{a ? <Button>Cancel</Button> : <Button variant="accent">Go</Button>}</div>')).toBe(0);
    expect(check('<div><Button icon={<Icon>tune</Icon>} aria-label="Tune" /><Button variant="accent">Go</Button></div>')).toBe(0);
    // An accent container fill is not the accent button.
    expect(check('<div><Button>Cancel</Button><button className="bg-ui-accent-container">Pick</button></div>')).toBe(0);
  });

  it('finds the runs it guards', () => {
    const runs = scan().flatMap((f) => [...f.bad, ...f.good]);
    // The harness approval card and write gate, and the four harness builder runs. Needs attention's approval row left
    // the count on 2026-11-16: its Deny is icon-only, so its run holds one labeled button (Approve, the accent). The
    // Extensions drawer's Substrate fleet card (New agent, then Open Substrate) left on 2026-11-24 with the card itself
    // (`rules/extension-experience.md`, `[extension details]` rule 1: one card for every extension).
    if (fs.existsSync(path.join(SRC, '_internal'))) expect(runs.length).toBeGreaterThanOrEqual(5);
  });

  it('puts the accent first in every item run', () => {
    const offenders = scan().flatMap((f) =>
      f.bad.filter((b) => !(`${f.rel}#${b.accent}` in ACCENT_LAST)).map((b) => `${f.rel}:${b.line}  ${b.order}`),
    );
    expect(offenders, 'Move the accent button to the front of its run (rules/primary-cta-first.md).').toEqual([]);
  });

  it('lists no exception that is gone', () => {
    const lastNow = new Set(scan().flatMap((f) => f.bad.map((b) => `${f.rel}#${b.accent}`)));
    expect(Object.keys(ACCENT_LAST).filter((k) => !lastNow.has(k))).toEqual([]);
  });
});
