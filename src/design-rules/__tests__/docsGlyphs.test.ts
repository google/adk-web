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

// Every glyph a docs example, gallery demo, or frame pattern names is one the app's icon fonts carry
// (`rules/icons-states-hover.md`). Agents copy these pages, so a glyph that no font has draws its name as a word. Reads
// `icon="…"`, `leadingSymbol`, `trailingSymbol`, `symbol`, `glyph`, `iconName`, `icon: '…'` in an object, and the text
// child of `<Icon>`, in every page under `src/sdk/docs`, every file under `src/sdk/gallery/demos`, and the frame patterns.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';
import { SRC } from '../../../test/sourceIndex.ts';

// A source scan of the whole tree takes seconds when many test files run at once.
vi.setConfig({ testTimeout: 60_000 });

const GLYPH_PROP = /\b(?:icon|leadingSymbol|trailingSymbol|symbol|glyph|iconName)(?:=\{?|\s*:\s*)["'`]([a-z][a-z0-9_]*)["'`]/g;
const ICON_CHILD = /<Icon\b[^>]*>\s*\{?\s*["'`]?([a-z][a-z0-9_]*)["'`]?\s*\}?\s*<\/Icon>/g;

/** The glyph names a piece of code names. */
export const glyphNames = (code: string): string[] => [...code.matchAll(GLYPH_PROP), ...code.matchAll(ICON_CHILD)].map((m) => m[1]!);
/** The fenced code blocks of a Markdown page: what an agent copies. */
const codeBlocks = (md: string) => [...md.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]!).join('\n');
const carried = (name: string) => hasMaterialSymbol(name);

const FRAME_PATTERN_FILES = [
  'sdk/patterns/section-header/SectionHeader.tsx',
  'sdk/patterns/page-header/PageHeader.tsx',
  'sdk/patterns/empty-state/EmptyState.tsx',
  'sdk/patterns/panel/Panel.tsx',
];

describe('docs examples, gallery demos, and frame patterns name only glyphs the fonts carry', () => {
  it('reads every spelling of a glyph name', () => {
    expect(glyphNames('<IconButton icon="close" /> <MenuItem leadingSymbol="add_2" trailingSymbol={\'check\'} />')).toEqual(['close', 'add_2', 'check']);
    expect(glyphNames("{ id: 'x', icon: 'info' } <Icon size={20}>arrow_drop_down</Icon> <Icon>{'search'}</Icon>")).toEqual(['info', 'arrow_drop_down', 'search']);
    expect(carried('filter_alt_off')).toBe(false);
  });

  it('every glyph in a docs page example, gallery demo, and frame pattern is carried', () => {
    const docs = fs.readdirSync(path.join(SRC, 'sdk/docs')).filter((f) => f.endsWith('.md'));
    const demos = fs.readdirSync(path.join(SRC, 'sdk/gallery/demos')).filter((f) => /\.tsx?$/.test(f));
    expect(docs.length).toBeGreaterThan(10);
    const found = [
      ...docs.flatMap((f) => glyphNames(codeBlocks(fs.readFileSync(path.join(SRC, 'sdk/docs', f), 'utf8'))).map((name) => ({ file: `sdk/docs/${f}`, name }))),
      ...demos.flatMap((f) => glyphNames(fs.readFileSync(path.join(SRC, 'sdk/gallery/demos', f), 'utf8')).map((name) => ({ file: `sdk/gallery/demos/${f}`, name }))),
      ...FRAME_PATTERN_FILES.flatMap((file) => glyphNames(fs.readFileSync(path.join(SRC, file), 'utf8')).map((name) => ({ file, name }))),
    ];
    expect(found.length).toBeGreaterThan(20);
    expect(
      found.filter(({ name }) => !carried(name)).map(({ file, name }) => `${file}: ${name}`),
      'use a glyph that the Material Symbols Rounded subset carries (src/styles/materialSymbolsSubset.ts)',
    ).toEqual([]);
  });
});
