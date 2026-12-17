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
 * check-supply-chain.cjs
 *
 * Fails when a file that runs at build or deploy time downloads code without
 * verifying it. These are the two patterns supply-chain scanners flag as
 * vulnerabilities. pip called by path (`.venv/bin/pip`) counts too.
 *
 *   pip-hashes     `pip install` / `pip download` / `uv pip install|sync`
 *                  without `--require-hashes`. Install from a hash-locked
 *                  requirements.txt instead.
 *   pipe-to-shell  curl or wget output fed straight into a shell. Copy the
 *                  tool from a digest-pinned image, check a pinned download's sha256
 *                  before running it, or vendor the script.
 *
 * Scans tracked Dockerfiles, shell scripts, Makefiles/justfiles, package.json
 * files, and Cloud Build / GitHub Actions configs. Backslash-continued lines
 * are joined first, so a flag on a continuation line counts. Comment lines and
 * text inside an echo/printf string are ignored.
 *
 * Run via `npm run check:supply-chain` (also the first step of `npm run lint`).
 * Pass file paths to scan only those files (used to test the check itself).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

// Files that run at build or deploy time.
const SCANNED = [
  /(^|\/)Dockerfile(\.[\w.-]+)?$/,
  /\.dockerfile$/i,
  /\.(sh|bash)$/,
  /(^|\/)(Makefile|justfile)$/,
  /(^|\/)package\.json$/,
  /(^|\/)cloudbuild[\w.-]*\.ya?ml$/,
  /^scripts\/cloudbuild\//,
  /^\.github\/workflows\/[^/]+\.ya?ml$/,
];

// The patterns are assembled from pieces so this file's own source never
// reads like the commands it looks for.
const FETCH = '\\b(?:curl|wget)\\b';
const SHELL = '(?:sudo\\s+(?:-\\S+\\s+)*)?(?:env\\s+(?:\\S+=\\S*\\s+)*)?(?:ba|z|da|k)?sh\\b';
const SINGLE_PIPE = '(?<!\\|)\\|(?!\\|)';

const RULES = [
  {
    id: 'pip-hashes',
    // `/` in the lead-in class catches pip called by path, e.g. `.venv/bin/pip`.
    re: /(?:^|[\s;&|(`"'/])((?:pip[\d.]*|python[\d.]*\s+-m\s+pip|uv\s+pip)\s+(?:install|download|sync)\b)/g,
    // Each install command must carry the flag itself, so check only the
    // command segment that starts at the match.
    allowed: (line, start) =>
      /--require-hashes\b/.test(line.slice(start).split(/&&|\|\|?|;/)[0]),
    fix: 'pin packages with hashes in a lockfile (e.g. uv pip compile --generate-hashes) and install with --require-hashes',
  },
  {
    id: 'pipe-to-shell',
    re: new RegExp(
      [
        `(${FETCH}.*${SINGLE_PIPE}\\s*${SHELL})`, // fetch, then a pipe into a shell
        `(\\b(?:ba|z|da|k)?sh\\s+(?:-\\w+\\s+)*["']?\\$\\(\\s*${FETCH})`, // shell -c "$(fetch ...)"
        `(\\b(?:(?:ba|z|da|k)?sh|source|\\.)\\s+<\\(\\s*${FETCH})`, // shell <(fetch ...)
      ].join('|'),
      'g',
    ),
    allowed: () => false,
    fix: "copy the tool from a digest-pinned image, check a pinned download's sha256 before running it, or vendor the script",
  },
];

const SKIP_WALK_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '_internal', '.venv', '__pycache__']);

function walkScannedFiles(dir, relPrefix = '') {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_WALK_DIRS.has(entry.name)) continue;
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkScannedFiles(full, rel));
    } else if (entry.isFile() && SCANNED.some((re) => re.test(rel))) {
      results.push(full);
    }
  }
  return results;
}

function listFiles(argv) {
  if (argv.length > 0) return argv.map((f) => path.resolve(f));
  // Tracked plus untracked-but-not-ignored files, so a new Dockerfile is
  // checked before `git add`; paths deleted in the working tree are skipped.
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return [...new Set(out.split('\0'))]
      .filter((f) => f && SCANNED.some((re) => re.test(f)))
      .map((f) => path.join(ROOT, f))
      .filter((f) => fs.existsSync(f));
  } catch {
    // Stripped export snapshots and tarballs have no .git metadata; fall back to walking ROOT.
    return walkScannedFiles(ROOT).sort();
  }
}

// Joins backslash-continued lines; each entry keeps its first line number.
function logicalLines(text) {
  const lines = [];
  let buf = '';
  let startLine = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!buf) startLine = i + 1;
    const continued = /\\\s*$/.test(raw);
    buf += (buf ? ' ' : '') + (continued ? raw.replace(/\\\s*$/, '') : raw);
    if (!continued) {
      lines.push({ n: startLine, text: buf });
      buf = '';
    }
  });
  if (buf) lines.push({ n: startLine, text: buf });
  return lines;
}

// True when index sits inside a quoted argument of the last echo/printf
// before it, e.g. `echo "Run: pip install foo"` is a message, not a command.
function insideEchoString(line, index) {
  const before = line.slice(0, index);
  const calls = [...before.matchAll(/\b(?:echo|printf)\b/g)];
  if (calls.length === 0) return false;
  const tail = before.slice(calls[calls.length - 1].index);
  const count = (ch) => tail.split(ch).length - 1;
  return count('"') % 2 === 1 || count("'") % 2 === 1;
}

function scanFile(file) {
  const findings = [];
  const text = fs.readFileSync(file, 'utf8');
  for (const { n, text: line } of logicalLines(text)) {
    if (/^\s*#/.test(line)) continue;
    for (const rule of RULES) {
      for (const m of line.matchAll(rule.re)) {
        const hit = m.slice(1).find(Boolean);
        const start = m.index + m[0].indexOf(hit);
        if (insideEchoString(line, start) || rule.allowed(line, start)) continue;
        findings.push({ rule, n, snippet: line.trim().slice(0, 160) });
      }
    }
  }
  return findings;
}

function main() {
  const files = listFiles(process.argv.slice(2));
  let failures = 0;
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const shown = rel.startsWith('..') ? file : rel;
    for (const { rule, n, snippet } of scanFile(file)) {
      failures += 1;
      console.error(`FAIL ${rule.id}: ${shown}:${n}: ${snippet}`);
      console.error(`  fix: ${rule.fix}`);
    }
  }
  console.log(`check-supply-chain: ${files.length} file(s) scanned, ${failures} violation(s).`);
  if (failures > 0) process.exit(1);
}

main();
