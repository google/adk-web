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

// Guards every icon literal across UI production sources and extension manifests against the
// self-hosted Material Symbols Rounded subset (`src/styles/materialSymbolsSubset.ts`),
// legacy alias map (`ICON_ALIASES`), and clean-room custom SVGs (`settings`, `search`, `edit`, `playlist_add`).
import fs from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { resolveIconName } from '../../styles/Icons.tsx';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';
import { REPO, SRC, UI_KIT_ROOTS, sourceFiles } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';

const CUSTOM_ICONS = new Set(['settings', 'search', 'edit', 'playlist_add']);

const IGNORED_NON_ICON_VALUES = new Set([
  'none',
  'default',
  'small',
  'medium',
  'large',
  'auto',
  'left',
  'right',
  'start',
  'end',
  'open',
  'approve',
  'register',
  'toggle',
]);

const SKIP_PREFIXES = ['src/styles/', 'src/sdk/gallery/', 'src/sdk/testing/'];
const allSkipPrefixes = [...SKIP_PREFIXES, ...internalAllowlist<string[]>('iconSubset', 'SKIP_PREFIXES', [])];
const ICON_TAGS = new Set(['Icon', 'LiveIcon']);
const ICON_PROPS = new Set(['icon', 'leadingSymbol', 'trailingSymbol', 'glyph', 'iconName']);
const ICON_NAME_RE = /^[a-z][a-z0-9_]*$/;
const MANIFEST_ICON_RE = /(?:^|[\s{,])["']?icon["']?\s*:\s*["']?([a-z][a-z0-9_]*)["']?/gm;

function isCarried(name: string): boolean {
  const resolved = resolveIconName(name);
  return CUSTOM_ICONS.has(resolved) || hasMaterialSymbol(resolved);
}

function collectStringLiterals(node: ts.Expression | undefined, out: string[]): void {
  if (!node) return;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    collectStringLiterals(node.expression, out);
    return;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const val = node.text.trim();
    if (ICON_NAME_RE.test(val) && !IGNORED_NON_ICON_VALUES.has(val)) out.push(val);
    return;
  }
  if (ts.isConditionalExpression(node)) {
    collectStringLiterals(node.whenTrue, out);
    collectStringLiterals(node.whenFalse, out);
  }
}

function unwrapObjectLiteral(node: ts.Expression | undefined): ts.ObjectLiteralExpression | null {
  let cur = node;
  while (cur && (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isParenthesizedExpression(cur))) {
    cur = cur.expression;
  }
  return cur && ts.isObjectLiteralExpression(cur) ? cur : null;
}

function propertyNameText(name: ts.PropertyName): string {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return '';
}

function collectManifestFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'tests') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectManifestFiles(full));
    } else if (
      /^(?:agents-cli-extension|listing|marketplace)\.ya?ml$/.test(entry.name) ||
      /^extension\.json$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

export function extractIconLiterals(code: string, fileName = 'file.tsx'): string[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName;
      if (ts.isIdentifier(tag) && ICON_TAGS.has(tag.text)) {
        for (const child of node.children) {
          if (ts.isJsxText(child)) {
            const text = child.text.trim();
            if (ICON_NAME_RE.test(text) && !IGNORED_NON_ICON_VALUES.has(text)) found.push(text);
          } else if (ts.isJsxExpression(child) && child.expression) {
            collectStringLiterals(child.expression, found);
          }
        }
      }
    } else if (ts.isJsxAttribute(node)) {
      const prop = node.name.getText(sf);
      if (ICON_PROPS.has(prop) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          const val = node.initializer.text.trim();
          if (ICON_NAME_RE.test(val) && !IGNORED_NON_ICON_VALUES.has(val)) found.push(val);
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          collectStringLiterals(node.initializer.expression, found);
        }
      }
    } else if (ts.isPropertyAssignment(node)) {
      const key = propertyNameText(node.name);
      if (ICON_PROPS.has(key)) {
        collectStringLiterals(node.initializer, found);
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const varName = node.name.text;
      if (/(?:ICON|GLYPH|Icon|Glyph)/.test(varName)) {
        const obj = unwrapObjectLiteral(node.initializer);
        if (obj) {
          for (const prop of obj.properties) {
            if (!ts.isPropertyAssignment(prop)) continue;
            const key = propertyNameText(prop.name);
            if (key.startsWith('data-') || key.startsWith('aria-') || ICON_PROPS.has(key)) continue;
            collectStringLiterals(prop.initializer, found);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return found;
}

describe('every UI and extension icon literal resolves in the Material Symbols subset', () => {
  it('extracts static children, JSX props, and icon maps without comments', () => {
    const sample = `
      // <Icon>missing_in_comment</Icon>
      const STATUS_ICON_MAP = { ok: 'check_circle', skip: 'none' } as const;
      export const X = () => (
        <>
          <Icon>settings</Icon>
          <LiveIcon>{'search'}</LiveIcon>
          <HeaderIconButton id="a" icon="close" label="Close" />
          <Button icon={ok ? 'add_2' : 'edit'}>Go</Button>
        </>
      );
    `;
    expect(extractIconLiterals(sample)).toEqual(['check_circle', 'settings', 'search', 'close', 'add_2', 'edit']);
  });

  it('has zero missing icon names across UI production sources', () => {
    const files = sourceFiles(UI_KIT_ROOTS).filter(
      (f) => !allSkipPrefixes.some((prefix) => f.path.startsWith(prefix)),
    );
    expect(files.length).toBeGreaterThan(100);

    const missing: string[] = [];
    for (const file of files) {
      for (const name of extractIconLiterals(file.text, file.path)) {
        if (!isCarried(name)) missing.push(`${file.path}: ${name}`);
      }
    }
    expect(
      missing,
      'Add missing glyphs to src/styles/materialSymbolsSubset.ts and run npm run generate:material-symbols, or switch to a carried glyph.',
    ).toEqual([]);
  });

  it('has zero missing icon names across extension manifests', () => {
    const manifestDirs = [
      path.join(REPO, 'src', 'platform', 'extensions', 'catalog'),
      path.join(REPO, 'src', '_internal', 'extensions', 'catalog'),
      path.join(REPO, 'src', '_internal', 'extensions', 'fixtures'),
      path.resolve(REPO, '..', 'cli', 'extensions'),
    ];
    const manifests = manifestDirs.flatMap(collectManifestFiles);
    const missing: string[] = [];
    for (const abs of manifests) {
      const text = fs.readFileSync(abs, 'utf8');
      const rel = path.relative(path.dirname(REPO), abs).split(path.sep).join('/');
      for (const m of text.matchAll(MANIFEST_ICON_RE)) {
        const name = m[1];
        if (!name || IGNORED_NON_ICON_VALUES.has(name)) continue;
        if (!isCarried(name)) missing.push(`${rel}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('keeps UI_KIT_ROOTS anchored at src/', () => {
    expect(fs.existsSync(SRC)).toBe(true);
  });
});
