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
 * pack-ui-bundle.mjs
 *
 * Packages a built UI `dist/` directory into `<OUT_DIR>/acc-ui-<VERSION>.tar.gz`
 * and writes a sibling `<OUT_DIR>/acc-ui-<VERSION>.tar.gz.sha256` file using
 * standard `sha256sum` formatting (`<64-hex>  acc-ui-<VERSION>.tar.gz\n`).
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let version = process.env.VERSION || 'dev';
  let outDir = process.env.OUT_DIR || path.resolve(process.cwd(), 'bundle-dist');
  let srcDir = path.join(UI_ROOT, 'dist');

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const nextValue = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${arg}`);
      }
      i += 1;
      return argv[i];
    };
    if (arg === '--version') {
      version = nextValue();
    } else if (arg.startsWith('--version=')) {
      version = arg.slice('--version='.length);
    } else if (arg === '--out-dir') {
      outDir = nextValue();
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length);
    } else if (arg === '--src') {
      srcDir = nextValue();
    } else if (arg.startsWith('--src=')) {
      srcDir = arg.slice('--src='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return {
    version: version.trim(),
    outDir: path.resolve(process.cwd(), outDir),
    srcDir: path.resolve(process.cwd(), srcDir),
  };
}

function main() {
  const { version, outDir, srcDir } = parseArgs(process.argv.slice(2));
  if (!version || version.includes('/') || version.includes('\\') || version.includes('..')) {
    throw new Error(`Invalid VERSION ${JSON.stringify(version)}`);
  }
  if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
    throw new Error(`Source bundle directory does not exist: ${srcDir}`);
  }
  if (!fs.existsSync(path.join(srcDir, 'index.html'))) {
    throw new Error(`Source bundle directory missing index.html: ${srcDir}`);
  }
  const relOut = path.relative(srcDir, outDir);
  if (relOut === '' || (!relOut.startsWith('..') && !path.isAbsolute(relOut))) {
    throw new Error(`OUT_DIR (${outDir}) must not be inside or equal to source dir (${srcDir})`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const tarballName = `acc-ui-${version}.tar.gz`;
  const tarballPath = path.join(outDir, tarballName);
  const shaPath = `${tarballPath}.sha256`;

  execFileSync('tar', ['-C', srcDir, '-czf', tarballPath, '.'], { stdio: 'inherit' });

  const digest = crypto.createHash('sha256').update(fs.readFileSync(tarballPath)).digest('hex');
  fs.writeFileSync(shaPath, `${digest}  ${tarballName}\n`, 'utf8');
  const size = fs.statSync(tarballPath).size;
  console.log(`Wrote ${tarballPath} (${size} bytes) and ${shaPath} (${digest})`);
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err?.message ?? err}`);
  process.exit(1);
}
