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

// Guards `rules/icons-states-hover.md` (rules 2a and 2c): an icon's
// glyph size and weight come from the Icon component's ramp, never from a call site. No call site passes a
// `fontVariationSettings` wght or opsz, and a 36px icon button that is not a HeaderIconButton passes the action glyph
// size (`ACC_ACTION_GLYPH`, 20px) rather than leaving the IconButton's 24px.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { SRC, UI_KIT_ROOTS, sourceFiles } from '../../../test/sourceIndex.ts';

// A source scan of the whole tree takes seconds when many test files run at once.
vi.setConfig({ testTimeout: 60_000 });

/** The code with block and line comments removed; string literals are kept. */
const stripComments = (code: string) =>
  code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str?: string) => str ?? '');

/**
 * A `fontVariationSettings` (or the Tailwind `[font-variation-settings:…]` class) that sets the weight or optical size
 * axis, with the axis in either quote.
 */
const AXIS_OVERRIDE = /fontVariationSettings:\s*[^}\n]*(?:'|\\?")(?:wght|opsz)(?:'|\\?")|font-variation-settings:[^\]\s"`]*(?:'|")?(?:wght|opsz)/;
const axisOverrides = (code: string) => AXIS_OVERRIDE.test(stripComments(code));

// Remaining allowlisted sites, each with its reason. The test fails on a file missing here, so the list only shrinks.
const AXIS_OVERRIDE_ALLOWED: Record<string, string> = {
  'src/styles/Icons.tsx': 'the Icon component itself: the ramp and the per-glyph optical balance live here',
  'src/ui/shared/conversation/MarkdownLite.tsx': 'emphasized body text (wdth and wght of the type role), not a glyph',
};

const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** How many 36px `IconButton`s (`size="ui-small"`) hold an `Icon` with no size of its own, so it draws the button's 24px. */
function defaultGlyphIn36(code: string): number {
  const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const has = (o: ts.JsxOpeningLikeElement, name: string) => o.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(sf) === name);
  let n = 0;
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'IconButton') {
      const size = has(node.openingElement, 'size')?.initializer?.getText(sf) ?? '';
      if (/ui-small/.test(size))
        for (const c of node.children) {
          const o = ts.isJsxElement(c) ? c.openingElement : ts.isJsxSelfClosingElement(c) ? c : null;
          if (!o || o.tagName.getText(sf) !== 'Icon' || has(o, 'size')) continue;
          const sized = /fontSize|text-\[\d+px\]/.test(`${has(o, 'style')?.getText(sf) ?? ''} ${has(o, 'className')?.getText(sf) ?? ''}`);
          if (!sized) n++;
        }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return n;
}

/** 36px icon buttons that still draw a 24px glyph, per file. Shrink only. */
const GLYPH_24_LEFT: Record<string, number> = {};

describe('icon size and weight come from the Icon ramp', () => {
  it('flags a call-site weight or optical size and ignores comments', () => {
    expect(axisOverrides('<Icon style={{ fontVariationSettings: "\'wght\' 300" }}>x</Icon>')).toBe(true);
    expect(axisOverrides("const s = { fontVariationSettings: \"'wght' 300, 'opsz' 20\" };")).toBe(true);
    expect(axisOverrides("<Icon style={{ fontVariationSettings: \"'FILL' 1\" }}>x</Icon>")).toBe(false);
    expect(axisOverrides("// was fontVariationSettings: \"'wght' 200\"\nconst x = 1;")).toBe(false);
    // Catch double quotes inside single quotes and Tailwind arbitrary properties.
    expect(axisOverrides("<Icon style={{ fontVariationSettings: '\"wght\" 300' }}>x</Icon>")).toBe(true);
    expect(axisOverrides("<Icon className=\"[font-variation-settings:'wght'_300]\">x</Icon>")).toBe(true);
    expect(axisOverrides('<Icon className="[font-variation-settings:\'opsz\'_20]">x</Icon>')).toBe(true);
  });

  it('finds no call-site wght or opsz outside the known sites', () => {
    const files = sourceFiles([...UI_KIT_ROOTS, path.join(SRC, 'styles')]);
    expect(files.length).toBeGreaterThan(500);
    const found = files.filter((f) => axisOverrides(f.text)).map((f) => f.path);
    expect(found.filter((f) => !(f in AXIS_OVERRIDE_ALLOWED))).toEqual([]);
    for (const reason of Object.values(AXIS_OVERRIDE_ALLOWED)) expect(reason.length).toBeGreaterThanOrEqual(20);
  });

  it('draws every 36px icon button with the 20px action glyph, anywhere', () => {
    const files = sourceFiles(UI_KIT_ROOTS).filter((f) => f.abs.endsWith('.tsx'));
    const found: Record<string, number> = {};
    for (const f of files) {
      const n = defaultGlyphIn36(f.text);
      if (n) found[path.relative(SRC, f.abs)] = n;
    }
    const over = Object.entries(found)
      .filter(([rel, n]) => n > (GLYPH_24_LEFT[rel] ?? 0))
      .map(([rel, n]) => `${rel}: ${n}`);
    expect(over, 'give the Icon in a 36px IconButton size={ACC_ACTION_GLYPH} (src/ui/shared/HeaderIconButton.tsx), or use HeaderIconButton; a chat box control is a ComposerIconButton (src/ui/prompt/PromptActions.tsx)').toEqual([]);
    const stale = Object.entries(GLYPH_24_LEFT).filter(([rel, n]) => (found[rel] ?? 0) < n).map(([rel]) => rel);
    expect(stale).toEqual([]);
    expect(defaultGlyphIn36('<IconButton size="ui-small"><Icon>close</Icon></IconButton>')).toBe(1);
    expect(defaultGlyphIn36('<IconButton size="ui-small"><Icon size={ACC_ACTION_GLYPH}>close</Icon></IconButton>')).toBe(0);
    expect(defaultGlyphIn36('<IconButton size="ui-xsmall"><Icon>close</Icon></IconButton>')).toBe(0);
  });

  it('draws every chat box control through ComposerIconButton: 42px, the 24px glyph from the ramp, nothing at the call site', () => {
    // The chat box's controls are 42px with the 24px glyph (composer-from-design-layer.md: "42px controls 11px from the
    // box's edges"). Their owner is `ComposerIconButton`, the kit icon button at its `composer` size, as
    // `HeaderIconButton` owns the 36px action button: the files below draw every icon control through it.
    const COMPOSER_OWNER = 'ui/prompt/PromptActions.tsx';
    const COMPOSER_SITES = [COMPOSER_OWNER, 'features/playground/PlaygroundComposer.tsx', 'ui/prompt/MultiLinePromptInput.tsx'];
    const kit = stripComments(read('ui/actions/IconButton.tsx'));
    const composerSize = kit.match(/\n\s*composer: \{([^}]*\{[^}]*\}[^}]*)\}/)?.[1] ?? '';
    expect(composerSize).toMatch(/height: 'h-\[42px\]'/);
    expect(composerSize).toMatch(/default: 'w-\[42px\]'/);
    expect(composerSize).toMatch(/iconSize: 'text-\[24px\]'/);
    const owner = stripComments(read(COMPOSER_OWNER));
    expect(owner).toMatch(/export const ComposerIconButton\b[\s\S]*?<IconButton ref=\{ref\} \{\.\.\.props\} size="composer" \/>/);
    for (const rel of COMPOSER_SITES) {
      const code = stripComments(read(rel));
      // The owner holds the one kit icon button; the Playground holds none. (The prompt input's own expand button,
      // hidden in the ACC chat box by `hideExpandButton`, is another control.)
      if (rel !== 'ui/prompt/MultiLinePromptInput.tsx') expect(code.match(/<IconButton\b/g)?.length ?? 0, rel).toBe(rel === COMPOSER_OWNER ? 1 : 0);
      expect(code, rel).not.toMatch(/!(?:w|h)-\[\d+px\]/);
      const sf = ts.createSourceFile(rel, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const sized: string[] = [];
      const visit = (node: ts.Node) => {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'ComposerIconButton')
          for (const c of node.children) {
            const o = ts.isJsxElement(c) ? c.openingElement : ts.isJsxSelfClosingElement(c) ? c : null;
            if (o?.tagName.getText(sf) === 'Icon' && /\bsize=|fontSize|text-\[\d+px\]/.test(o.attributes.getText(sf))) sized.push(o.getText(sf));
          }
        ts.forEachChild(node, visit);
      };
      visit(sf);
      expect(sized, rel).toEqual([]);
    }
    expect(read('features/playground/PlaygroundComposer.tsx')).toMatch(/<ComposerIconButton\b/);
  });

  it.each([
    ['ui/feedback/Snackbar.tsx', 2],
    ['ui/overlays/Sheet.tsx', 3],
    ['features/playground/Thread.tsx', 1],
  ])('%s draws its 36px icon buttons with the 20px action glyph', (rel, count) => {
    const code = stripComments(read(rel));
    expect(code.match(/<Icon size=\{ACC_ACTION_GLYPH\}/g)?.length ?? 0).toBeGreaterThanOrEqual(count);
    expect(code).not.toMatch(/<Icon(?: className="[^"]*")?>(?:close|arrow_back|arrow_downward)<\/Icon>/);
  });
});
