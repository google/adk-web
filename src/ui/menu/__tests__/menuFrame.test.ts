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

// The kit Menu owns its frame (surface-bright, the 12px float corner, the themed elevation glow)
// and MenuItem owns its glyphs' weight through the Icon ramp. These source scans fail
// when a call site sets a corner or a shadow on a `<Menu>` or when MenuItem sets `wght` or `opsz` on a glyph.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { SRC, UI_KIT_ROOTS, sourceFiles, sourcePaths } from '../../../../test/sourceIndex.ts';

vi.setConfig({ testTimeout: 60_000 });

/** The opening tag that starts at `at`, up to the `>` outside every brace, string and template. */
function openingTag(src: string, at: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== '\\') quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return src.slice(at, i + 1);
  }
  return '';
}

/** Every `<Menu …>` opening tag in the app and kit sources, with its file. */
function menuTags(): { file: string; tag: string }[] {
  const out: { file: string; tag: string }[] = [];
  for (const file of sourcePaths(UI_KIT_ROOTS, { ext: /\.tsx$/ })) {
    if (file.includes(`${path.sep}gallery${path.sep}`)) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<Menu[\s>]/g)) out.push({ file: path.relative(SRC, file), tag: openingTag(src, m.index ?? 0) });
  }
  return out;
}

/** A corner or shadow class in a tag's `className` (`rounded-*`, `!rounded-*`, `shadow-*`, `!shadow-*`). */
const FRAME_CLASS = /(^|[\s`'"{!])(rounded|shadow)(-|\b)/;

describe('the Menu frame has one owner', () => {
  it('no <Menu> call site sets a corner radius or a shadow in its className', () => {
    const tags = menuTags();
    // The population: every floating and embedded menu in the app; an empty scan is no pass.
    const minTags = fs.existsSync(path.join(SRC, '_internal')) ? 17 : 16;
    expect(tags.length).toBeGreaterThanOrEqual(minTags);
    const offenders = tags
      .map(({ file, tag }) => ({ file, className: tag.match(/className=(\{`[^`]*`\}|"[^"]*"|\{[^}]*\})/)?.[1] ?? '' }))
      .filter(({ className }) => FRAME_CLASS.test(className));
    expect(offenders).toEqual([]);
  });

  it('the scan catches the shape it guards', () => {
    const tag = openingTag("<Menu anchorEl={a} className={`!p-2 !rounded-[20px] select-none ${x ? 'y' : ''}`} open>", 0);
    expect(FRAME_CLASS.test(tag.match(/className=(\{`[^`]*`\})/)?.[1] ?? '')).toBe(true);
    expect(FRAME_CLASS.test('{`!p-2 select-none !w-[280px]`}')).toBe(false);
  });
});

describe('MenuItem glyphs take their weight from the Icon ramp', () => {
  it('MenuItem sets no wght or opsz axis at a call site', () => {
    const src = fs.readFileSync(path.join(SRC, 'ui/menu/MenuItem.tsx'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/fontVariationSettings/);
    expect(src).not.toMatch(/'(wght|opsz)'\s*\d/);
  });
});

const MENU_TAGS = /^(Menu|MenuDeprecated|MenuList)$/;
const INDIRECT_FRAME_CLASS = /(^|[\s`'"{!(,])!?(rounded|shadow)(-|\b)/;
const FRAME_STYLE = /\b(borderRadius|boxShadow|border-radius|box-shadow)\s*:/;

/** The frame a call site sets on a kit menu, as one line per site. */
export function menuFrameOverrides(code: string): string[] {
  const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = new Map<string, string>();
  const collect = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) consts.set(n.name.text, n.initializer.getText(sf));
    ts.forEachChild(n, collect);
  };
  collect(sf);
  const resolve = (text: string, depth = 0): string =>
    depth > 3 ? text : text.replace(/\b[A-Za-z_]\w*\b/g, (name) => (consts.has(name) ? ` ${resolve(consts.get(name)!, depth + 1)} ` : name));
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && MENU_TAGS.test(n.tagName.getText(sf))) {
      for (const p of n.attributes.properties) {
        const text = ts.isJsxSpreadAttribute(p) ? resolve(p.expression.getText(sf)) : ts.isJsxAttribute(p) && p.initializer ? resolve(p.initializer.getText(sf)) : '';
        const name = ts.isJsxAttribute(p) ? p.name.getText(sf) : '...';
        const line = sf.getLineAndCharacterOfPosition(p.getStart(sf)).line + 1;
        if ((name === 'className' || name === '...') && INDIRECT_FRAME_CLASS.test(text)) out.push(`${line}: a corner or shadow class on <${n.tagName.getText(sf)}>`);
        if ((name === 'style' || name === 'sx' || name === '...') && FRAME_STYLE.test(text)) out.push(`${line}: a corner or shadow style on <${n.tagName.getText(sf)}>`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('the Menu frame has one owner, through constants and styles too', () => {
  it('flags the three shapes the class scan missed', () => {
    expect(menuFrameOverrides("const MENU_FRAME = '!rounded-[20px] p-2';\nexport const A = () => <Menu className={MENU_FRAME} open />;")).toHaveLength(1);
    expect(menuFrameOverrides('export const A = () => <Menu style={{ borderRadius: 20 }} open />;')).toHaveLength(1);
    expect(menuFrameOverrides('export const A = () => <MenuDeprecated className="shadow-lg" open />;')).toHaveLength(1);
    expect(menuFrameOverrides("const W = 'w-[280px]';\nexport const A = () => <Menu className={cn(W, 'p-2')} open />;")).toEqual([]);
  });

  it('no kit menu call site sets a corner or a shadow', () => {
    const files = sourceFiles(UI_KIT_ROOTS).filter((f) => f.abs.endsWith('.tsx') && !f.abs.includes(`${path.sep}ui${path.sep}menu${path.sep}`));
    expect(files.length).toBeGreaterThan(300);
    const offenders = files.flatMap((f) => menuFrameOverrides(f.text).map((hit) => `${path.relative(SRC, f.abs)}:${hit}`));
    expect(offenders, 'the kit Menu draws its own frame (src/ui/menu/Menu.tsx); remove the corner or shadow (src/sdk/docs/popups.md)').toEqual([]);
  });
});
