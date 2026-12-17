#!/usr/bin/env node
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

/**
 * Prepends the standard Apache 2.0 license header to all source, config, style,
 * script, and YAML files that do not yet carry one, preserving any
 * leading shebang, `@vitest-environment`, `/// <reference ... />`,
 * `# yaml-language-server:`, or `@charset` directive at the top.
 *
 * Usage:
 *   node scripts/codemods/add-apache-headers.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');
const DRY_RUN = process.argv.includes('--dry-run');

export const APACHE_MARKER = 'Licensed under the Apache License, Version 2.0';

const APACHE_HEADER_LINES = [
  'Copyright 2026 Google LLC',
  '',
  'Licensed under the Apache License, Version 2.0 (the "License");',
  'you may not use this file except in compliance with the License.',
  'You may obtain a copy of the License at',
  '',
  '    https://www.apache.org/licenses/LICENSE-2.0',
  '',
  'Unless required by applicable law or agreed to in writing, software',
  'distributed under the License is distributed on an "AS IS" BASIS,',
  'WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.',
  'See the License for the specific language governing permissions and',
  'limitations under the License.',
];

export function formatApacheHeader(style) {
  if (style === 'block') {
    return ['/*', ...APACHE_HEADER_LINES.map((line) => (line ? ` * ${line}` : ' *')), ' */'].join('\n');
  }
  const prefix = style === 'hash' ? '#' : '//';
  return APACHE_HEADER_LINES.map((line) => (line ? `${prefix} ${line}` : prefix)).join('\n');
}

export const APACHE_HEADER = formatApacheHeader('slash');

export const SOURCE_EXT_RE = /\.(?:[cm]?[jt]sx?|css|py|sh|ya?ml)$/;

const TARGET_SPECS = [
  { dir: UI_ROOT, extRe: SOURCE_EXT_RE, recursive: false },
  { dir: path.join(UI_ROOT, 'src'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'eslint-rules'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'test'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'vite-plugins'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, 'scripts'), extRe: SOURCE_EXT_RE, recursive: true },
  { dir: path.join(UI_ROOT, '.github'), extRe: SOURCE_EXT_RE, recursive: true },
];

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git']);

export function commentStyleForFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.css') return 'block';
  if (ext === '.py' || ext === '.sh' || ext === '.yaml' || ext === '.yml') return 'hash';
  return 'slash';
}

function walkFiles(dir, extRe, recursive = true, out = []) {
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

function splitLeadingDirectives(text, style) {
  const lines = text.split(/\r?\n/);
  let shebang = '';
  const directives = [];
  let idx = 0;

  if (style !== 'block' && idx < lines.length && lines[idx].startsWith('#!')) {
    shebang = lines[idx];
    idx += 1;
  }

  while (idx < lines.length) {
    const trimmed = lines[idx].trim();
    if (trimmed === '' && (shebang || directives.length > 0)) {
      idx += 1;
      continue;
    }
    if (style === 'hash') {
      if (/^#\s*(?:yaml-language-server:|-\*-\s*coding:)/.test(trimmed)) {
        directives.push(lines[idx]);
        idx += 1;
        continue;
      }
      break;
    }
    if (style === 'block') {
      if (/^@charset\b/i.test(trimmed)) {
        directives.push(lines[idx]);
        idx += 1;
        continue;
      }
      break;
    }
    if (
      /^\/\/\/\s*<reference\b/.test(trimmed) ||
      /^\/\/\s*@vitest-environment\b/.test(trimmed) ||
      /^\/\*\s*@vitest-environment\b[\s\S]*\*\/$/.test(trimmed)
    ) {
      directives.push(lines[idx]);
      idx += 1;
      continue;
    }
    if (/^\/\*\s*@vitest-environment\b/.test(trimmed)) {
      while (idx < lines.length) {
        directives.push(lines[idx]);
        const done = lines[idx].includes('*/');
        idx += 1;
        if (done) break;
      }
      continue;
    }
    break;
  }

  while (idx < lines.length && lines[idx].trim() === '') {
    idx += 1;
  }

  return {
    shebang,
    directives: directives.join('\n'),
    body: lines.slice(idx).join('\n'),
  };
}

export function hasLeadingApacheHeader(text, filePath = 'file.ts') {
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

export function stampApacheHeader(text, filePath = 'file.ts') {
  if (hasLeadingApacheHeader(text, filePath)) return null;

  const style = commentStyleForFile(filePath);
  const hasBom = text.startsWith('\uFEFF');
  const raw = hasBom ? text.slice(1) : text;
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const { shebang, directives, body } = splitLeadingDirectives(raw, style);
  const header = formatApacheHeader(style);

  let head = header;
  if (shebang && directives) {
    head = `${shebang}\n${directives}\n\n${header}`;
  } else if (shebang) {
    head = `${shebang}\n${header}`;
  } else if (directives) {
    head = `${directives}\n\n${header}`;
  }

  const joined = body ? `${head}\n\n${body}` : `${head}\n`;
  const normalized = eol === '\n' ? joined : joined.replace(/\n/g, '\r\n');
  return hasBom ? `\uFEFF${normalized}` : normalized;
}

function main() {
  const files = TARGET_SPECS.flatMap(({ dir, extRe, recursive }) => walkFiles(dir, extRe, recursive)).sort();
  let updated = 0;

  for (const file of files) {
    const original = fs.readFileSync(file, 'utf8');
    const next = stampApacheHeader(original, file);
    if (next === null) continue;
    updated += 1;
    if (!DRY_RUN) {
      fs.writeFileSync(file, next, 'utf8');
    }
  }

  const mode = DRY_RUN ? ' (dry-run)' : '';
  console.log(`add-apache-headers${mode}: scanned ${files.length} files, updated ${updated} files`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
