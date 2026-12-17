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

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const BUNDLE_MANIFEST_FILENAME = 'bundle-manifest.json';
const MAJOR_MINOR_RE = /^\d+\.\d+$/;
const HUB_CONTRACT_RANGE_RE = /^>=\d+\.\d+,<\d+\.\d+$/;

const PUBLIC_DENY_PATTERNS = [
  ['sample data', /sample data/i],
  ['cdn.tailwindcss.com', /cdn\.tailwindcss\.com/],
  ['cdnjs.cloudflare.com', /cdnjs\.cloudflare\.com/],
  ['fonts.googleapis.com', /fonts\.googleapis\.com/],
  ['fonts.gstatic.com', /fonts\.gstatic\.com/],
  ['/tmp/', /(?<![\w.])\/tmp\//],
  ['GoogleSymbols', /google[-_ ]?symbols/i],
  ['GoogleSansText', /google[-_ ]?sans[-_ ]?text/i],
];

const FONT_EXTS = new Set(['.woff2', '.woff', '.ttf', '.otf']);
const FORBIDDEN_FONT_PATH_PATTERNS = [
  /google[-_ ]?symbols/i,
  /google[-_ ]?sans[-_ ]?text/i,
  /google[-_ ]?sans[-_ ]?mono/i,
  /google[-_ ]?sans[-_ ]?display/i,
  /googlesans-400/i,
];

function loadOptionalBundleChecker() {
  const checkerPath = path.join(UI_ROOT, 'eslint-rules/_internal/bundle-markers.cjs');
  if (!fs.existsSync(checkerPath)) return null;
  return require(checkerPath);
}

function walkFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(abs));
    } else if (entry.isFile()) {
      files.push(abs);
    }
  }
  return files;
}

function invalidBundleManifest(targetDir) {
  const manifestPath = path.join(targetDir, BUNDLE_MANIFEST_FILENAME);
  if (!fs.existsSync(manifestPath) || !fs.statSync(manifestPath).isFile()) {
    return `${targetDir}: missing ${BUNDLE_MANIFEST_FILENAME} (run \`npm run build:hub\` first)`;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return `${targetDir}: invalid ${BUNDLE_MANIFEST_FILENAME}: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return `${targetDir}: ${BUNDLE_MANIFEST_FILENAME} must be a JSON object`;
  }
  const uiVer = data.ui_contract_version;
  if (typeof uiVer !== 'string' || !MAJOR_MINOR_RE.test(uiVer)) {
    return `${targetDir}: ${BUNDLE_MANIFEST_FILENAME} has invalid ui_contract_version: ${JSON.stringify(uiVer)} (expected MAJOR.MINOR)`;
  }
  const reqRange = data.requires_hub_contract;
  if (typeof reqRange !== 'string' || !HUB_CONTRACT_RANGE_RE.test(reqRange)) {
    return `${targetDir}: ${BUNDLE_MANIFEST_FILENAME} has invalid requires_hub_contract: ${JSON.stringify(reqRange)} (expected >=MAJOR.MINOR,<MAJOR.MINOR)`;
  }
  return null;
}

/**
 * @typedef {{ rel: string; ext: string; text: string }} ScannedBundleFile
 * @typedef {{
 *   errors?: string[];
 *   denyPatterns?: Array<[string, RegExp]>;
 *   forbiddenFontPatterns?: RegExp[];
 *   checkFiles?: (files: ScannedBundleFile[]) => string[];
 * }} ResolvedExtraChecks
 * @typedef {{ resolveBundleChecks: (extraArgs: string[]) => ResolvedExtraChecks }} OptionalBundleChecker
 */

/**
 * @param {string[]} extraArgs
 * @param {OptionalBundleChecker | null} optionalChecker
 * @returns {{ errors: string[]; denyPatterns: Array<[string, RegExp]>; forbiddenFontPatterns: RegExp[]; checkFiles?: (files: ScannedBundleFile[]) => string[] }}
 */
function resolveExtraChecks(extraArgs, optionalChecker) {
  if (optionalChecker?.resolveBundleChecks) {
    const resolved = optionalChecker.resolveBundleChecks(extraArgs);
    return {
      errors: resolved.errors ?? [],
      denyPatterns: resolved.denyPatterns ?? [],
      forbiddenFontPatterns: resolved.forbiddenFontPatterns ?? [],
      checkFiles: resolved.checkFiles,
    };
  }
  return {
    errors: extraArgs.map((arg) => `Unknown option: ${arg}`),
    denyPatterns: [],
    forbiddenFontPatterns: [],
  };
}

/**
 * Returns error messages (empty when valid); rejects `extraArgs` unless `optionalChecker.resolveBundleChecks` accepts them.
 *
 * @param {string} targetDir
 * @param {{ requireIndex?: boolean; extraArgs?: string[] }} [options]
 * @param {OptionalBundleChecker | null} [optionalChecker]
 * @returns {string[]}
 */
export function checkTarget(
  targetDir,
  { requireIndex = false, extraArgs = [] } = {},
  optionalChecker = null,
) {
  const extra = resolveExtraChecks(extraArgs, optionalChecker);
  if (extra.errors.length > 0) return extra.errors;

  const errors = [];
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    return [`${targetDir}: bundle directory does not exist`];
  }
  if (requireIndex) {
    if (!fs.existsSync(path.join(targetDir, 'index.html'))) {
      errors.push(`${targetDir}: missing index.html (run \`npm run build:hub\` first)`);
      return errors;
    }
    const manifestError = invalidBundleManifest(targetDir);
    if (manifestError) {
      errors.push(manifestError);
      return errors;
    }
  }

  const denyPatterns = [...PUBLIC_DENY_PATTERNS, ...extra.denyPatterns];
  const fontPatterns = [...FORBIDDEN_FONT_PATH_PATTERNS, ...extra.forbiddenFontPatterns];
  const counts = new Map();
  const scannedFiles = [];

  for (const abs of walkFiles(targetDir)) {
    const rel = path.relative(targetDir, abs).split(path.sep).join('/');
    if (rel.includes(',')) {
      errors.push(`${rel}: filename contains ',' which breaks PEP 427 RECORD parsing`);
    }
    const ext = path.extname(rel).toLowerCase();
    if (FONT_EXTS.has(ext) && fontPatterns.some((re) => re.test(rel))) {
      errors.push(`${rel}: forbidden proprietary font filename`);
    }

    const text = fs.readFileSync(abs, 'utf8');
    if (extra.checkFiles) {
      scannedFiles.push({ rel, ext, text });
    }

    for (const line of text.split(/\r?\n/)) {
      for (const [name, re] of denyPatterns) {
        if (re.test(line)) {
          const key = `${name}\0${rel}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
  }

  for (const [key, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [name, rel] = key.split('\0');
    errors.push(`${rel}: ${count} line(s) match ${JSON.stringify(name)}`);
  }

  if (extra.checkFiles) {
    errors.push(...extra.checkFiles(scannedFiles));
  }

  return errors;
}

function main() {
  const args = process.argv.slice(2);
  let requireIndex = false;
  const extraArgs = [];
  const targets = [];
  for (const arg of args) {
    if (arg === '--require') requireIndex = true;
    else if (arg.startsWith('-')) extraArgs.push(arg);
    else targets.push(arg);
  }
  const resolvedTargets = (targets.length ? targets : ['dist']).map((t) => path.resolve(UI_ROOT, t));
  const optionalChecker = loadOptionalBundleChecker();

  const argErrors = resolveExtraChecks(extraArgs, optionalChecker).errors;
  if (argErrors.length > 0) {
    for (const err of argErrors) console.error(`ERROR: ${err}`);
    process.exit(1);
  }

  const allErrors = [];
  for (const target of resolvedTargets) {
    allErrors.push(...checkTarget(target, { requireIndex, extraArgs }, optionalChecker));
  }

  if (allErrors.length > 0) {
    for (const err of allErrors) {
      console.error(`ERROR: ${err}`);
    }
    process.exit(1);
  }
  console.log('UI bundle check passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
