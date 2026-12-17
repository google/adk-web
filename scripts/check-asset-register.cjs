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
 * check-asset-register.cjs
 *
 * Verifies every binary, SVG, and animation asset under public and src
 * against asset-register.json:
 *   1. Every discovered asset has a register entry.
 *   2. Every register entry points to an existing file on disk.
 *   3. Every entry's sha256 matches the file's bytes.
 *   4. Every entry carries required metadata (kind, description, license,
 *      source, status, and reason/question when required).
 *   5. In strict mode (--strict or ACC_STRICT_ASSETS=1), fails on any entry
 *      with status "restricted".
 *
 * Usage (from repo root):
 *   node scripts/check-asset-register.cjs
 *   node scripts/check-asset-register.cjs --strict
 *   ACC_STRICT_ASSETS=1 node scripts/check-asset-register.cjs
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_REGISTER = 'asset-register.json';
const SCAN_DIRS = ['public', 'src'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '_internal', '.venv', '.adk', '__pycache__']);

const ASSET_EXTENSIONS = new Set([
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.avif',
  '.svg',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.lottie',
  '.riv',
]);

const VALID_STATUSES = new Set(['ok', 'restricted', 'needs-decision']);
const SHA256_RE = /^[a-f0-9]{64}$/;

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function sha256File(absPath) {
  const buf = fs.readFileSync(absPath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function hasNulByte(absPath) {
  const fd = fs.openSync(absPath, 'r');
  try {
    const probe = Buffer.alloc(8192);
    const bytesRead = fs.readSync(fd, probe, 0, probe.length, 0);
    return probe.subarray(0, bytesRead).includes(0);
  } finally {
    fs.closeSync(fd);
  }
}

function isLottieJson(absPath) {
  if (!absPath.toLowerCase().endsWith('.json')) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof parsed.v === 'string' &&
      typeof parsed.fr === 'number' &&
      typeof parsed.ip === 'number' &&
      typeof parsed.op === 'number' &&
      Array.isArray(parsed.layers)
    );
  } catch {
    return false;
  }
}

function isAssetFile(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ASSET_EXTENSIONS.has(ext)) return true;
  if (ext === '.json') return isLottieJson(absPath);
  return hasNulByte(absPath);
}

/** Discovers every binary, SVG, and animation asset under public/ and src/. */
function discoverAssets(rootDir, scanDirs = SCAN_DIRS) {
  const found = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const abs = path.join(dir, entry.name);
        if (isAssetFile(abs)) {
          found.push(toPosix(path.relative(rootDir, abs)));
        }
      }
    }
  }

  for (const relDir of scanDirs) {
    walk(path.join(rootDir, relDir));
  }

  return found.sort();
}

function isStrictEnv(env = process.env) {
  const raw = String(env.ACC_STRICT_ASSETS || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Checks the asset register against files on disk.
 * Returns `{ errors, checkedCount, restricted, needsDecision }`.
 */
function checkAssetRegister({ rootDir, registerPath = path.join(rootDir, DEFAULT_REGISTER), strict = false, scanDirs = SCAN_DIRS }) {
  const errors = [];
  const restricted = [];
  const needsDecision = [];

  if (!fs.existsSync(registerPath)) {
    return {
      errors: [`Asset register not found: ${toPosix(path.relative(rootDir, registerPath))}`],
      checkedCount: 0,
      restricted,
      needsDecision,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(registerPath, 'utf8'));
  } catch (err) {
    return {
      errors: [`Asset register is not valid JSON (${err.message})`],
      checkedCount: 0,
      restricted,
      needsDecision,
    };
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.assets)) {
    return {
      errors: ['Asset register must be a JSON object with an "assets" array.'],
      checkedCount: 0,
      restricted,
      needsDecision,
    };
  }

  const byPath = new Map();
  for (let i = 0; i < parsed.assets.length; i += 1) {
    const entry = parsed.assets[i];
    const label = `assets[${i}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${label}: entry must be an object.`);
      continue;
    }

    if (!isNonEmptyString(entry.path)) {
      errors.push(`${label}: missing non-empty "path".`);
      continue;
    }

    const relPath = toPosix(entry.path);
    if (relPath !== entry.path || relPath.startsWith('/') || relPath.includes('..')) {
      errors.push(`${relPath}: path must be a normalized relative POSIX path.`);
    }
    if (byPath.has(relPath)) {
      errors.push(`${relPath}: duplicate entry in asset register.`);
      continue;
    }
    byPath.set(relPath, entry);

    if (!isNonEmptyString(entry.sha256) || !SHA256_RE.test(entry.sha256)) {
      errors.push(`${relPath}: "sha256" must be a 64-character lowercase hex digest.`);
    }
    for (const field of ['kind', 'description', 'license', 'source']) {
      if (!isNonEmptyString(entry[field])) {
        errors.push(`${relPath}: missing required field "${field}".`);
      }
    }
    if (!VALID_STATUSES.has(entry.status)) {
      errors.push(`${relPath}: "status" must be one of ok, restricted, or needs-decision.`);
    } else if (entry.status === 'restricted') {
      if (!isNonEmptyString(entry.reason)) {
        errors.push(`${relPath}: restricted entry must include a non-empty "reason".`);
      }
      restricted.push(entry);
    } else if (entry.status === 'needs-decision') {
      if (!isNonEmptyString(entry.question)) {
        errors.push(`${relPath}: needs-decision entry must include a non-empty "question".`);
      }
      needsDecision.push(entry);
    }

    if (entry.licenseFile !== undefined) {
      if (!isNonEmptyString(entry.licenseFile)) {
        errors.push(`${relPath}: "licenseFile" must be a non-empty relative path when present.`);
      } else {
        const licAbs = path.join(rootDir, entry.licenseFile);
        if (!fs.existsSync(licAbs)) {
          errors.push(`${relPath}: licenseFile "${entry.licenseFile}" does not exist.`);
        }
      }
    }

    if (entry.includeInNotices !== undefined && typeof entry.includeInNotices !== 'boolean') {
      errors.push(`${relPath}: "includeInNotices" must be a boolean when present.`);
    }

    const abs = path.join(rootDir, relPath);
    if (!fs.existsSync(abs)) {
      errors.push(`${relPath}: registered asset file is missing on disk (remove the stale entry or restore the file).`);
      continue;
    }

    const actualSha = sha256File(abs);
    if (SHA256_RE.test(String(entry.sha256 || '')) && actualSha !== entry.sha256) {
      errors.push(`${relPath}: sha256 mismatch (register has ${entry.sha256}, file on disk is ${actualSha}).`);
    }
  }

  const discovered = discoverAssets(rootDir, scanDirs);
  for (const relPath of discovered) {
    if (!byPath.has(relPath)) {
      const actualSha = sha256File(path.join(rootDir, relPath));
      errors.push(`${relPath}: unlisted asset (add an entry to ${DEFAULT_REGISTER} with sha256 ${actualSha}).`);
    }
  }

  if (strict) {
    for (const entry of restricted) {
      errors.push(`${entry.path}: restricted asset (${entry.license}): ${entry.reason}`);
    }
  }

  return {
    errors,
    checkedCount: discovered.length,
    restricted,
    needsDecision,
  };
}

function run(argv, io = { log: console.log, error: console.error, env: process.env }) {
  const arg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const rootDir = path.resolve(arg('--root') || path.join(__dirname, '..'));
  const registerPath = path.resolve(rootDir, arg('--register') || DEFAULT_REGISTER);
  const strict = argv.includes('--strict') || isStrictEnv(io.env || process.env);
  const quiet = argv.includes('--quiet');

  const result = checkAssetRegister({ rootDir, registerPath, strict });
  if (result.errors.length > 0) {
    io.error(`Asset register check failed (${result.errors.length} issue(s)):`);
    for (const err of result.errors) {
      io.error(`  - ${err}`);
    }
    return 1;
  }

  if (!quiet) {
    io.log(
      `Asset register holds: ${result.checkedCount} asset(s) verified` +
        ` (${result.restricted.length} restricted, ${result.needsDecision.length} needs-decision` +
        `${strict ? ', strict mode' : ''}).`,
    );
  }
  return 0;
}

module.exports = {
  ASSET_EXTENSIONS,
  DEFAULT_REGISTER,
  SCAN_DIRS,
  checkAssetRegister,
  discoverAssets,
  isLottieJson,
  isStrictEnv,
  run,
  sha256File,
};

if (require.main === module) {
  process.exitCode = run(process.argv.slice(2));
}
