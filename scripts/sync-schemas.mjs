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

// Syncs vendored JSON Schemas and contract JSON files into schemas/ from a local
// agents-cli schemas directory.
// Preserves schemas/extensions/ (UI-owned extension manifest schema).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '..');
const DEST_DIR = path.join(UI_ROOT, 'schemas');
const COMPARE_RULES_DEST = path.join(UI_ROOT, 'src/hub/contracts/eval-compare-rules.json');

const EXTRA_JSON_FILES = ['cli-commands.json', 'hub-info-defaults.json', 'eval-compare-rules.json'];
const EXCLUDED_SCHEMA_PREFIXES = ['substrate-'];

function resolveSourceDir(argv) {
  const argPath = argv.find((a) => !a.startsWith('-'));
  if (argPath) return path.resolve(process.cwd(), argPath);
  if (process.env.ACC_SCHEMAS_DIR) return path.resolve(process.cwd(), process.env.ACC_SCHEMAS_DIR);
  return null;
}

function sanitizeSchemaContent(filename, rawText) {
  if (filename === 'hub-info-v1.schema.json') {
    return rawText.replace(
      /`\/apps\/\{app\}\/harness\/\*` route(?: \(#62\))?/g,
      'optional agent harness capability routes',
    );
  }
  return rawText;
}

function removeStaleSchemas(dir, expectedNames) {
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.schema.json')) continue;
    if (!expectedNames.has(entry.name)) {
      fs.unlinkSync(path.join(dir, entry.name));
      removed += 1;
    }
  }
  return removed;
}

function syncDir(srcDir) {
  fs.mkdirSync(DEST_DIR, { recursive: true });
  const commandsSrc = path.join(srcDir, 'commands');
  const commandsDest = path.join(DEST_DIR, 'commands');
  fs.mkdirSync(commandsDest, { recursive: true });

  const topSchemas = fs
    .readdirSync(srcDir)
    .filter(
      (f) =>
        f.endsWith('.schema.json') && !EXCLUDED_SCHEMA_PREFIXES.some((prefix) => f.startsWith(prefix)),
    )
    .sort();

  const commandSchemas = fs.existsSync(commandsSrc)
    ? fs
        .readdirSync(commandsSrc)
        .filter((f) => f.endsWith('.schema.json'))
        .sort()
    : [];

  let copied = 0;
  for (const file of topSchemas) {
    const raw = fs.readFileSync(path.join(srcDir, file), 'utf8');
    fs.writeFileSync(path.join(DEST_DIR, file), sanitizeSchemaContent(file, raw), 'utf8');
    copied += 1;
  }

  for (const file of commandSchemas) {
    const raw = fs.readFileSync(path.join(commandsSrc, file), 'utf8');
    fs.writeFileSync(path.join(commandsDest, file), sanitizeSchemaContent(file, raw), 'utf8');
    copied += 1;
  }

  for (const file of EXTRA_JSON_FILES) {
    const srcPath = path.join(srcDir, file);
    if (!fs.existsSync(srcPath)) continue;
    const raw = fs.readFileSync(srcPath, 'utf8');
    fs.writeFileSync(path.join(DEST_DIR, file), raw, 'utf8');
    copied += 1;
    if (file === 'eval-compare-rules.json') {
      fs.mkdirSync(path.dirname(COMPARE_RULES_DEST), { recursive: true });
      fs.writeFileSync(COMPARE_RULES_DEST, raw, 'utf8');
    }
  }

  const removedTop = removeStaleSchemas(DEST_DIR, new Set(topSchemas));
  const removedCommands = removeStaleSchemas(commandsDest, new Set(commandSchemas));
  return { copied, removed: removedTop + removedCommands };
}

function main() {
  const srcDir = resolveSourceDir(process.argv.slice(2));
  if (!srcDir || !fs.existsSync(srcDir)) {
    console.error('Usage: npm run sync:schemas -- <path-to-schemas-dir>');
    console.error('Could not find source schemas directory (pass a path or set ACC_SCHEMAS_DIR).');
    process.exit(1);
  }
  const { copied, removed } = syncDir(srcDir);
  console.log(`Synced ${copied} schema/contract file(s) from ${srcDir} to schemas/ (removed ${removed} stale).`);
}

main();
