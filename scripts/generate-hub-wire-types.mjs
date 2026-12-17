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

// Generates src/hub/wireTypes.generated.ts from schemas/*.schema.json
// and schemas/commands/*.schema.json using json-schema-to-typescript.
// Pass --check to fail if the checked-in file is out of date with the vendored schemas.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'json-schema-to-typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '..');
const SCHEMAS_DIR = path.join(UI_ROOT, 'schemas');
const OUTPUT_FILE = path.join(UI_ROOT, 'src/hub/wireTypes.generated.ts');

const HEADER = `// Copyright 2026 Google LLC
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

// AUTO-GENERATED FILE: DO NOT EDIT.
// Generated from schemas/*.schema.json and schemas/commands/*.schema.json
// by \`npm run generate:hub-wire-types\` (json-schema-to-typescript).

`;

function pascal(input) {
  return String(input)
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

const asciiCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function listSchemaFiles() {
  const top = fs
    .readdirSync(SCHEMAS_DIR)
    .filter((f) => f.endsWith('.schema.json'))
    .map((f) => path.join(SCHEMAS_DIR, f));
  const commandsDir = path.join(SCHEMAS_DIR, 'commands');
  const commands = fs.existsSync(commandsDir)
    ? fs
        .readdirSync(commandsDir)
        .filter((f) => f.endsWith('.schema.json'))
        .map((f) => path.join(commandsDir, f))
    : [];
  return [...top, ...commands].sort(asciiCompare);
}

const SCHEMA_MAP_KEYS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);

// Strip schema prose keywords before compile so internal markers or doc URLs never leak into ui/,
// without touching property/definition keys named `description` inside schema maps.
function prepareSchema(node, inSchemaMap = false) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) prepareSchema(item, false);
    return;
  }
  if (!inSchemaMap) {
    if (typeof node.description === 'string') delete node.description;
    if (typeof node.$comment === 'string') delete node.$comment;
    if (node.type === 'string') {
      for (const key of ['anyOf', 'oneOf']) {
        if (Array.isArray(node[key])) {
          for (const branch of node[key]) {
            if (
              branch &&
              typeof branch === 'object' &&
              !branch.type &&
              !branch.enum &&
              !branch.const &&
              (branch.pattern || branch.minLength !== undefined || branch.maxLength !== undefined || branch.format)
            ) {
              branch.type = 'string';
            }
          }
        }
      }
    }
  }
  for (const [key, value] of Object.entries(node)) {
    prepareSchema(value, !inSchemaMap && SCHEMA_MAP_KEYS.has(key));
  }
}

function loadSchemaFile(filePath) {
  const schema = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  prepareSchema(schema);
  return schema;
}

export async function renderHubWireTypes() {
  const files = listSchemaFiles();
  const sections = [];

  for (const file of files) {
    const rel = path.relative(SCHEMAS_DIR, file).replace(/\\/g, '/');
    const stem = rel.replace(/\.schema\.json$/, '');
    const rootName = `Wire${pascal(stem)}`;
    const schema = loadSchemaFile(file);
    const rootId = schema.$id;

    const compiled = await compile(schema, rootName, {
      bannerComment: '',
      cwd: path.dirname(file),
      additionalProperties: true,
      ignoreMinAndMaxItems: true,
      unknownAny: true,
      format: true,
      $refOptions: {
        resolve: {
          file: {
            read: (refFile) => {
              const refPath = refFile.url.startsWith('file://') ? fileURLToPath(refFile.url) : decodeURIComponent(refFile.url);
              return JSON.stringify(loadSchemaFile(refPath));
            },
          },
        },
      },
      style: {
        singleQuote: true,
        printWidth: 120,
      },
      customName: (node, keyNameFromDefinition) => {
        if (!keyNameFromDefinition && node.$id && node.$id === rootId) {
          return rootName;
        }
        if (keyNameFromDefinition) {
          return `${rootName}_${pascal(keyNameFromDefinition)}`;
        }
        if (node.$id && node.$id !== rootId) {
          const fallback = node.title || path.basename(node.$id, '.schema.json');
          return `${rootName}_${pascal(fallback)}`;
        }
        if (node.title) {
          return `${rootName}_${pascal(node.title)}`;
        }
        return undefined;
      },
    });

    sections.push(`// ─── ${rel} ───\n${compiled.trim()}`);
  }

  return `${HEADER}${sections.join('\n\n')}\n`;
}

async function main() {
  const check = process.argv.includes('--check');
  if (!fs.existsSync(SCHEMAS_DIR)) {
    throw new Error(`Missing vendored schemas directory: ${SCHEMAS_DIR}`);
  }
  const rendered = await renderHubWireTypes();

  if (check) {
    const current = fs.existsSync(OUTPUT_FILE) ? fs.readFileSync(OUTPUT_FILE, 'utf8') : '';
    if (current !== rendered) {
      console.error(
        `FAIL hub-wire-types: ${path.relative(UI_ROOT, OUTPUT_FILE)} is out of date with schemas/*.schema.json.`,
      );
      console.error('  fix: npm run generate:hub-wire-types');
      process.exit(1);
    }
    console.log(`check:hub-wire-types: ${path.relative(UI_ROOT, OUTPUT_FILE)} is up to date.`);
    return;
  }

  fs.writeFileSync(OUTPUT_FILE, rendered, 'utf8');
  console.log(`Generated ${path.relative(UI_ROOT, OUTPUT_FILE)} (${rendered.split('\n').length} lines).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
