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
 * run-ci-static.mjs
 *
 * Runs `npm run build:hub:clean` and `npm run lint` in parallel after clearing
 * any stale `dist/` directory so `npm run lint` (including optional brand checks)
 * never races against `vite build` emptying `dist/`.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = ['build:hub:clean', 'lint'];

fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });

function runNpmScript(script) {
  return new Promise((resolve) => {
    const child = spawn('npm', ['run', script], {
      cwd: ROOT,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (err) => {
      chunks.push(Buffer.from(`${err?.stack ?? err}\n`));
      resolve({ script, code: 1, output: Buffer.concat(chunks).toString('utf8') });
    });
    child.on('close', (code, signal) => {
      const exitCode = typeof code === 'number' ? code : 1;
      let output = Buffer.concat(chunks).toString('utf8');
      if (signal) output += `\nTerminated by signal ${signal}\n`;
      resolve({ script, code: exitCode, output });
    });
  });
}

const results = await Promise.all(SCRIPTS.map(runNpmScript));

let failed = false;
for (const { script, code, output } of results) {
  process.stdout.write(`=== npm run ${script} (exit ${code}) ===\n${output}`);
  if (!output.endsWith('\n')) process.stdout.write('\n');
  if (code !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
