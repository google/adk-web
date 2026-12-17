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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { stripCssComments, stripHtmlAndStyleComments, stripHtmlCommentsPlugin } from '../stripHtmlComments.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');

describe('stripHtmlComments Vite plugin', () => {
  it('strips CSS block comments while keeping quoted strings and separating adjacent tokens', () => {
    const css = [
      '/* leading comment */',
      'body {',
      '  content: "/* keep inside double quotes */";',
      "  background: url('data:image/svg+xml,/* keep inside single quotes */');",
      '  margin: 0/*inline*/auto;',
      '}',
    ].join('\n');

    const stripped = stripCssComments(css);
    expect(stripped).not.toContain('leading comment');
    expect(stripped).not.toContain('inline');
    expect(stripped).toContain('"/* keep inside double quotes */"');
    expect(stripped).toContain("'data:image/svg+xml,/* keep inside single quotes */'");
    expect(stripped).toContain('margin: 0 auto;');
  });

  it('strips HTML comments and inline style comments without touching scripts or quoted tag attributes', () => {
    const html = [
      '<!DOCTYPE html>',
      '<html>',
      '<head>',
      '  <!-- secret comment -->',
      '  <meta name="test" content="<!-- kept in attribute -->" />',
      '  <style>',
      '    /* style comment */',
      '    html { color: red; }',
      '  </style>',
      '  <script>',
      '    var marker = "<!-- kept in script -->";',
      '  </script>',
      '</head>',
      '<body><!-- trailing --></body>',
      '</html>',
    ].join('\n');

    const stripped = stripHtmlAndStyleComments(html);
    expect(stripped).not.toContain('secret comment');
    expect(stripped).not.toContain('style comment');
    expect(stripped).not.toContain('trailing');
    expect(stripped).toContain('content="<!-- kept in attribute -->"');
    expect(stripped).toContain('var marker = "<!-- kept in script -->";');
    expect(stripped).toContain('html { color: red; }');
  });

  it('removes all HTML and inline style comments from ui/index.html while keeping base href and rules intact', () => {
    const sourceHtml = fs.readFileSync(path.join(UI_ROOT, 'index.html'), 'utf8');
    // Source file still keeps its generator sentinel comments.
    expect(sourceHtml).toContain('MATERIAL-SYMBOLS-SUBSET:START');
    expect(sourceHtml).toContain('MATERIAL-SYMBOLS-SUBSET:END');

    const plugin = stripHtmlCommentsPlugin();
    const transform = plugin.transformIndexHtml as { order: string; handler: (html: string) => string };
    const builtHtml = transform.handler(sourceHtml);

    expect(builtHtml).not.toContain('<!--');
    expect(builtHtml).not.toContain('MATERIAL-SYMBOLS-SUBSET:START');
    expect(builtHtml).not.toContain('MATERIAL-SYMBOLS-SUBSET:END');
    expect(builtHtml).toContain('<base href="./" />');
    expect(builtHtml).toContain('acc.theme.mode');

    const styleBlocks = [...builtHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
    expect(styleBlocks.length).toBeGreaterThanOrEqual(5);
    for (const block of styleBlocks) {
      expect(block[1]).not.toMatch(/\/\*[\s\S]*?\*\//);
    }
  });
});
