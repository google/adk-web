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

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { MATERIAL_SYMBOLS_MAX_URL_LENGTH, MATERIAL_SYMBOLS_SUBSET, hasMaterialSymbol } from '../materialSymbolsSubset.ts';
import { materialSymbolsHref, namesHash } from '../../../scripts/generate-material-symbols-subset.mjs';

const uiRoot = path.resolve(__dirname, '../../..');
const html = fs.readFileSync(path.join(uiRoot, 'index.html'), 'utf8');
const tag = html.match(/<link id="material-symbols-css"[^>]*>/)?.[0] ?? '';
const href = tag.match(/href="([^"]+)"/)?.[1] ?? '';
const iconNames = tag.match(/data-icon-names="([^"]+)"/)?.[1] ?? '';

describe('Material Symbols Rounded subset', () => {
  it('index.html self-hosts the listed icons (run npm run generate:material-symbols)', () => {
    expect(href).toMatch(/^\/fonts\/material-symbols\/MaterialSymbolsRounded-Subset\.woff2\?v=[0-9a-f]{8}$/);
    expect(iconNames.split(',')).toEqual([...MATERIAL_SYMBOLS_SUBSET]);
    const [relPath, query] = href.split('?');
    const fontBytes = fs.readFileSync(path.join(uiRoot, 'public', relPath));
    const actualHash = crypto.createHash('md5').update(fontBytes).digest('hex').slice(0, 8);
    expect(query).toBe(`v=${actualHash}`);
  });

  it('ships the verbatim Apache-2.0 LICENSE beside the Material Symbols Rounded subset font', () => {
    const license = fs.readFileSync(path.join(uiRoot, 'public/fonts/material-symbols/LICENSE'), 'utf8');
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
  });

  it('serves a font fetched for this exact list, so no listed name draws as text (run npm run generate:material-symbols)', () => {
    const lock = JSON.parse(fs.readFileSync(path.join(uiRoot, 'src/styles/materialSymbolsFont.lock.json'), 'utf8'));
    expect(lock.names).toBe(namesHash([...MATERIAL_SYMBOLS_SUBSET]));
    expect(`v=${lock.font}`).toBe(href.split('?')[1]);
  });

  it('stays short enough that Google Fonts sends a subset, not the full font', () => {
    expect(materialSymbolsHref(MATERIAL_SYMBOLS_SUBSET).length).toBeLessThanOrEqual(MATERIAL_SYMBOLS_MAX_URL_LENGTH);
  });

  it('is sorted and unique', () => {
    expect([...new Set(MATERIAL_SYMBOLS_SUBSET)].sort()).toEqual([...MATERIAL_SYMBOLS_SUBSET]);
  });

  it('draws the glyphs the code snippet, case panel, chrome and mapped call sites ask for', () => {
    for (const name of [
      'wrap_text',
      'open_in_full',
      'add_2',
      'side_navigation',
      'left_panel_close',
      'left_panel_open',
      'present_to_all',
      'picture_as_pdf',
      'policy',
      'bolt',
      'prompt_suggestion',
      'sync_alt',
      'reset_settings',
    ]) {
      expect(hasMaterialSymbol(name), name).toBe(true);
    }
  });

  it('hides icons until the Material Symbols Rounded font is ready', () => {
    expect(html).toMatch(/html:not\(\.acc-icons-ready\) \.material-symbols-outlined/);
    expect(html).toMatch(/html:not\(\.acc-icons-ready\) \.material-symbols-rounded/);
    expect(html).toContain("fonts.load(\"24px 'Material Symbols Rounded'\"");
    expect(html).not.toMatch(/\/fonts\/[^"]*symbols\/(?!MaterialSymbolsRounded)/i);
    expect(html).not.toContain('GoogleSymbols-Subset');
    expect(html).not.toContain("'UI Symbols'");
    expect(html).not.toContain("'Google Symbols'");
  });
});
