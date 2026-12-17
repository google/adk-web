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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');

const APACHE_MARKER = 'Licensed under the Apache License, Version 2.0';
const SOURCE_EXT_RE = /\.(?:[cm]?[jt]sx?|css|py|sh|ya?ml)$/;

const TARGETS = [
  { dir: UI_ROOT, extRe: SOURCE_EXT_RE, recursive: false },
  { dir: path.join(UI_ROOT, 'src'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'eslint-rules'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'test'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'vite-plugins'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'scripts'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, '.github'), extRe: SOURCE_EXT_RE, recursive: true },
] as const;

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git']);

type CommentStyle = 'slash' | 'block' | 'hash';

function commentStyleForFile(filePath: string): CommentStyle {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.css') return 'block';
  if (ext === '.py' || ext === '.sh' || ext === '.yaml' || ext === '.yml') return 'hash';
  return 'slash';
}

function walkFiles(dir: string, extRe: RegExp, recursive = true, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) walkFiles(full, extRe, true, out);
    } else if (extRe.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function hasLeadingApacheHeader(text: string, filePath: string): boolean {
  const style = commentStyleForFile(filePath);
  const raw = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const lines = raw.split(/\r?\n/);
  let inBlock = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (inBlock) {
      if (trimmed.includes(APACHE_MARKER)) return true;
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed === '') continue;
    if (style === 'hash') {
      if (trimmed.startsWith('#')) {
        if (trimmed.includes(APACHE_MARKER)) return true;
        continue;
      }
      break;
    }
    if (style === 'block') {
      if (i === 0 && /^@charset\b/i.test(trimmed)) continue;
      if (trimmed.startsWith('/*')) {
        if (trimmed.includes(APACHE_MARKER)) return true;
        if (!trimmed.includes('*/')) inBlock = true;
        continue;
      }
      break;
    }
    if (i === 0 && trimmed.startsWith('#!')) continue;
    if (trimmed.startsWith('//')) {
      if (trimmed.includes(APACHE_MARKER)) return true;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (trimmed.includes(APACHE_MARKER)) return true;
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    break;
  }
  return false;
}

describe('Apache 2.0 license headers', () => {
  it('are present in 100% of source, config, style, script, eslint-rules/, and YAML files', () => {
    const files = TARGETS.flatMap(({ dir, extRe, recursive }) => walkFiles(dir, extRe, recursive)).sort();
    expect(files.length).toBeGreaterThan(0);

    const missing: string[] = [];
    for (const absPath of files) {
      const content = fs.readFileSync(absPath, 'utf8');
      if (!hasLeadingApacheHeader(content, absPath)) {
        missing.push(path.relative(UI_ROOT, absPath).split(path.sep).join('/'));
      }
    }

    expect(
      missing,
      'Missing Apache 2.0 license header (run: node scripts/codemods/add-apache-headers.mjs)',
    ).toEqual([]);
  });

  it.each<[string, string, string, boolean]>([
    ['slash header in TS', 'a.ts', '// Licensed under the Apache License, Version 2.0\nexport const x = 1;\n', true],
    ['shebang + slash header in CJS', 'a.cjs', '#!/usr/bin/env node\n// Licensed under the Apache License, Version 2.0\n', true],
    ['block header in CSS', 'a.css', '/*\n * Licensed under the Apache License, Version 2.0\n */\n.a {}\n', true],
    ['charset + block header in CSS', 'a.css', '@charset "utf-8";\n/* Licensed under the Apache License, Version 2.0 */\n.a {}\n', true],
    ['hash header in YAML', 'a.yaml', '# yaml-language-server: $schema=x\n# Licensed under the Apache License, Version 2.0\nk: v\n', true],
    ['shebang + hash header in shell', 'a.sh', '#!/bin/bash\n# Licensed under the Apache License, Version 2.0\necho hi\n', true],
    ['marker after code is rejected', 'a.ts', 'export const x = 1;\n// Licensed under the Apache License, Version 2.0\n', false],
    ['slash comment in CSS is rejected', 'a.css', '// Licensed under the Apache License, Version 2.0\n.a {}\n', false],
    ['hash comment in TS is rejected', 'a.ts', '# Licensed under the Apache License, Version 2.0\nexport const x = 1;\n', false],
  ])('detects leading headers accurately: %s', (_label, filePath, content, expected) => {
    expect(hasLeadingApacheHeader(content, filePath)).toBe(expected);
  });
});
