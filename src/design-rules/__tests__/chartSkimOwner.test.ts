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

// Guards `[one skim]` (`../rules/chart-hover-stable.md`): every chart skims through the SDK skim (`useSkim` in
// `src/sdk/react/useSkim.ts`, over `createSkim` in `src/sdk/core/focus/skim.ts`). A chart file (it draws an `<svg>` or a
// `<canvas>`) fails when it reads the Left or Right arrow itself, or draws a guideline on the hovered bucket (an SVG
// `<line>` with one x for both ends, mounted by a condition; a canvas `moveTo(x, …)` then `lineTo(x, …)` under a hover
// condition) without importing the skim. Keyed widgets that are not a skim say so by their role: a slider
// (`role="slider"`), a grid (`role="grid"` or `useGridFocus`) or a roving group (`useRovingFocus`). The TypeScript
// parser reads the source, so comments never count.
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles, PRODUCT_ROOTS } from '../../../test/sourceIndex.ts';

const SKIM_NAMES = /^(?:useSkim|createSkim)$/;
const NOT_SKIM_ROLE = /^(?:slider|grid)$/;
const NOT_SKIM_HOOK = /^(?:useGridFocus|createGridFocus|useRovingFocus|createRovingFocus)$/;
const HOVER_COND = /\b(?:hover|hovered|active|shown|skim)\b/i;

export interface SkimFinding {
  line: number;
  kind: 'keys' | 'guide';
  detail: string;
}

const isNumeric = (text: string) => /^-?\d+(?:\.\d+)?$/.test(text.trim());

/** What a source file does that only the skim may do, and whether it uses the skim. */
export function skimFindings(fileName: string, code: string): SkimFinding[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  let chart = false;
  let usesSkim = false;
  let notSkim = false;
  const keys: SkimFinding[] = [];
  const guides: SkimFinding[] = [];

  const attrText = (open: ts.JsxOpeningLikeElement, name: string) => {
    const a = open.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
    const init = a?.initializer;
    if (!init) return null;
    if (ts.isStringLiteral(init)) return JSON.stringify(init.text);
    return ts.isJsxExpression(init) && init.expression ? init.expression.getText() : null;
  };
  /** Whether a node sits in the branch of a condition (`{cond && …}`, `cond ? … : …`, `if (cond)`) that reads hover. */
  const underHover = (node: ts.Node) => {
    for (let n: ts.Node | undefined = node.parent; n && !ts.isSourceFile(n); n = n.parent) {
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && HOVER_COND.test(n.left.getText())) return true;
      if (ts.isConditionalExpression(n) && HOVER_COND.test(n.condition.getText())) return true;
      if (ts.isIfStatement(n) && HOVER_COND.test(n.expression.getText())) return true;
    }
    return false;
  };

  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) {
      for (const el of n.importClause.namedBindings.elements) {
        if (SKIM_NAMES.test(el.name.text)) usesSkim = true;
        if (NOT_SKIM_HOOK.test(el.name.text)) notSkim = true;
      }
    }
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (tag === 'svg' || tag === 'canvas') chart = true;
      const role = attrText(n, 'role');
      if (role && NOT_SKIM_ROLE.test(role.replace(/['"`]/g, ''))) notSkim = true;
      if (tag === 'line') {
        const x1 = attrText(n, 'x1');
        const x2 = attrText(n, 'x2');
        if (x1 && x1 === x2 && !isNumeric(x1) && underHover(n)) guides.push({ line: lineOf(n), kind: 'guide', detail: `a hover guideline <line x1={${x1}} x2={${x2}}>` });
      }
    }
    if (ts.isPropertyAssignment(n) && n.name.getText() === 'role' && ts.isStringLiteral(n.initializer) && NOT_SKIM_ROLE.test(n.initializer.text)) notSkim = true;
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /^Arrow(?:Left|Right)$/.test(n.text) && !ts.isImportDeclaration(n.parent)) {
      keys.push({ line: lineOf(n), kind: 'keys', detail: `reads the '${n.text}' key itself` });
    }
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && /^Arrow(?:Left|Right)$/.test(n.name.text)) {
      keys.push({ line: lineOf(n), kind: 'keys', detail: `a key map entry for ${n.name.text}` });
    }
    // A canvas guideline: `ctx.moveTo(x, …)` and then `ctx.lineTo(x, …)` at one x, under a hover condition.
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'lineTo' && n.arguments.length === 2) {
      const x = n.arguments[0].getText();
      const block = n.parent?.parent;
      if (!isNumeric(x) && block && (ts.isBlock(block) || ts.isSourceFile(block)) && underHover(n)) {
        const statements = [...block.statements];
        const at = statements.findIndex((s) => s.pos <= n.pos && n.end <= s.end);
        const before = statements.slice(Math.max(0, at - 2), at).map((s) => s.getText());
        if (before.some((t) => t.replace(/\s+/g, '').includes(`.moveTo(${x.replace(/\s+/g, '')},`))) {
          guides.push({ line: lineOf(n), kind: 'guide', detail: `a hover guideline drawn on a canvas at x = ${x}` });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!chart || notSkim) return [];
  // A chart on the skim may still not read the arrows itself; its guideline is fine.
  return usesSkim ? keys : [...keys, ...guides];
}

describe('[one skim] every chart skims through the SDK skim (useSkim)', () => {
  const files = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ });
  const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

  it('finds the charts that skim, on the skim', () => {
    const onSkim = files.filter((f) => /<(?:svg|canvas)\b/.test(f.text) && /\buseSkim\b/.test(f.text)).map((f) => rel(f.abs));
    expect(onSkim).toEqual(
      expect.arrayContaining([
        'features/monitoring/MetricChartCard.tsx',
        'ui/shared/dataviz/VizParts.tsx',
        'features/fleet/home/groups/InventoryDeploymentsChart.tsx',
        'features/fleet/home/groups/IssuesSeverityChart.tsx',
        'features/evals/experiments/ExperimentClimb.tsx',
      ]),
    );
  });

  it('finds no chart that reads the arrow keys or draws a hover guideline by hand', () => {
    const findings = files.flatMap((f) => skimFindings(f.abs, f.text).map((x) => `${rel(f.abs)}:${x.line} ${x.kind}: ${x.detail}`));
    expect(findings).toEqual([]);
  });

  it('catches a hand-rolled skim, an SVG guideline and a canvas guideline, and passes the same chart on the skim', () => {
    const handKeys = `
      export const C = () => {
        const [active, setActive] = useState<number | null>(null);
        const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'ArrowLeft') setActive(0); };
        return <svg onKeyDown={onKeyDown}>{active !== null && <line x1={x(active)} x2={x(active)} y1={0} y2={9} />}</svg>;
      };`;
    expect(skimFindings('C.tsx', handKeys).map((f) => f.kind)).toEqual(['keys', 'guide']);

    const keyMap = `export const C = () => { const step = { ArrowLeft: -1, ArrowRight: 1 }; return <svg />; };`;
    expect(skimFindings('C.tsx', keyMap)).toHaveLength(2);

    const guideOnly = `
      export const C = () => {
        const [hover, setHover] = useState<number | null>(null);
        return <svg onMouseMove={() => setHover(1)}>{hover !== null && <line x1={cx} x2={cx} y1={0} y2={9} />}</svg>;
      };`;
    expect(skimFindings('C.tsx', guideOnly).map((f) => f.kind)).toEqual(['guide']);

    const canvas = `
      function draw(ctx: CanvasRenderingContext2D, m: { hover: number | null }) {
        if (m.hover !== null) {
          const hx = xOf(m.hover);
          ctx.beginPath();
          ctx.moveTo(hx, 0);
          ctx.lineTo(hx, HEIGHT);
          ctx.stroke();
        }
      }
      export const C = () => <canvas />;`;
    expect(skimFindings('C.tsx', canvas).map((f) => f.kind)).toEqual(['guide']);

    const onSkim = `
      import { useSkim } from '../../sdk/react/useSkim.ts';
      export const C = () => {
        const skim = useSkim({ count: 5 });
        return <svg onKeyDown={skim.onKeyDown}>{skim.active !== null && <line x1={x(skim.active)} x2={x(skim.active)} y1={0} y2={9} />}</svg>;
      };`;
    expect(skimFindings('C.tsx', onSkim)).toEqual([]);

    const onSkimWithOwnKeys = `
      import { useSkim } from '../../sdk/react/useSkim.ts';
      export const C = () => {
        const skim = useSkim({ count: 5 });
        return <svg onKeyDown={(e) => (e.key === 'ArrowRight' ? skim.set(1) : skim.onKeyDown(e))} />;
      };`;
    expect(skimFindings('C.tsx', onSkimWithOwnKeys).map((f) => f.kind)).toEqual(['keys']);
  });

  it('leaves keyed widgets that are not a skim, a static rule and a non-chart file alone', () => {
    const slider = `export const S = () => <div role="slider" onKeyDown={(e) => e.key === 'ArrowLeft'}><svg /></div>;`;
    expect(skimFindings('S.tsx', slider)).toEqual([]);
    const grid = `import { useGridFocus } from 'x'; export const G = () => <svg onKeyDown={(e) => e.key === 'ArrowRight'} />;`;
    expect(skimFindings('G.tsx', grid)).toEqual([]);
    const staticRule = `export const R = () => <svg><line x1={5} x2={5} y1={0} y2={9} /><line x1={mark} x2={mark} y1={0} y2={9} /></svg>;`;
    expect(skimFindings('R.tsx', staticRule)).toEqual([]);
    const noChart = `export const T = () => <div onKeyDown={(e) => e.key === 'ArrowLeft'} />;`;
    expect(skimFindings('T.tsx', noChart)).toEqual([]);
  });
});
