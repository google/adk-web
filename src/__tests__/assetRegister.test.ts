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
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

interface AssetEntry {
  path: string;
  sha256: string;
  kind: string;
  description: string;
  license: string;
  licenseFile?: string;
  source: string;
  status: 'ok' | 'restricted' | 'needs-decision';
  reason?: string;
  question?: string;
}

interface CheckResult {
  errors: string[];
  checkedCount: number;
  restricted: AssetEntry[];
  needsDecision: AssetEntry[];
}

interface AssetRegisterModule {
  checkAssetRegister: (opts: {
    rootDir: string;
    registerPath?: string;
    strict?: boolean;
  }) => CheckResult;
  run: (argv: string[], io?: { log: (s: string) => void; error: (s: string) => void; env?: Record<string, string> }) => number;
  sha256File: (absPath: string) => string;
}

const assetCheck = require('../../scripts/check-asset-register.cjs') as AssetRegisterModule;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');

const tempDirs: string[] = [];

function makeTempUi(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-asset-register-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  return dir;
}

function writeRegister(rootDir: string, assets: AssetEntry[]): void {
  fs.writeFileSync(path.join(rootDir, 'asset-register.json'), JSON.stringify({ schemaVersion: 1, assets }, null, 2));
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('asset register guard', () => {
  it('passes on the current tree in default mode with zero needs-decision extension assets', () => {
    const result = assetCheck.checkAssetRegister({ rootDir: UI_ROOT, strict: false });
    expect(result.errors).toEqual([]);
    expect(result.checkedCount).toBeGreaterThanOrEqual(8);
    const extPaths = result.needsDecision
      .map((entry) => entry.path)
      .filter((p) => p.startsWith('src/platform/extensions/'));
    expect(extPaths).toEqual([]);
  });

  it('passes in strict mode on the current tree with zero restricted assets', () => {
    const result = assetCheck.checkAssetRegister({ rootDir: UI_ROOT, strict: true });
    expect(result.errors).toEqual([]);
    expect(result.restricted).toEqual([]);
  });

  it('fails when an unlisted binary, SVG, or Lottie animation asset is added', () => {
    const root = makeTempUi();
    writeRegister(root, []);

    fs.writeFileSync(path.join(root, 'public', 'extra.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));
    fs.writeFileSync(path.join(root, 'src', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    fs.writeFileSync(
      path.join(root, 'src', 'anim.json'),
      JSON.stringify({ v: '5.12.1', fr: 30, ip: 0, op: 60, layers: [] }),
    );
    // Plain non-Lottie JSON fixtures must not be flagged as assets.
    fs.writeFileSync(path.join(root, 'src', 'fixture.json'), JSON.stringify({ ok: true }));

    const result = assetCheck.checkAssetRegister({ rootDir: root });
    expect(result.errors).toHaveLength(3);
    expect(result.errors.some((e) => e.includes('public/extra.png') && e.includes('unlisted'))).toBe(true);
    expect(result.errors.some((e) => e.includes('src/icon.svg') && e.includes('unlisted'))).toBe(true);
    expect(result.errors.some((e) => e.includes('src/anim.json') && e.includes('unlisted'))).toBe(true);
  });

  it('discovers unlisted binary and SVG assets under public/ and src/ while skipping _internal', () => {
    const root = makeTempUi();
    writeRegister(root, []);

    const extUiDir = path.join(root, 'src', 'platform', 'extensions', 'catalog', 'sample-ext', 'ui');
    fs.mkdirSync(extUiDir, { recursive: true });
    fs.writeFileSync(path.join(extUiDir, 'hero.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    fs.writeFileSync(path.join(extUiDir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));

    const internalDir = path.join(root, 'src', '_internal', 'extensions', 'catalog', 'internal-ext', 'ui');
    fs.mkdirSync(internalDir, { recursive: true });
    fs.writeFileSync(path.join(internalDir, 'hero.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    const result = assetCheck.checkAssetRegister({ rootDir: root });
    expect(result.errors).toHaveLength(2);
    expect(result.errors.some((e) => e.includes('src/platform/extensions/catalog/sample-ext/ui/hero.svg') && e.includes('unlisted'))).toBe(true);
    expect(result.errors.some((e) => e.includes('src/platform/extensions/catalog/sample-ext/ui/logo.png') && e.includes('unlisted'))).toBe(true);
  });

  it('fails when a registered asset changes bytes (sha256 mismatch)', () => {
    const root = makeTempUi();
    const file = path.join(root, 'public', 'logo.svg');
    fs.writeFileSync(file, '<svg></svg>');
    const originalHash = assetCheck.sha256File(file);
    writeRegister(root, [
      {
        path: 'public/logo.svg',
        sha256: originalHash,
        kind: 'logo',
        description: 'Sample logo',
        license: 'Apache-2.0',
        source: 'original',
        status: 'ok',
      },
    ]);

    expect(assetCheck.checkAssetRegister({ rootDir: root, strict: true }).errors).toEqual([]);

    fs.writeFileSync(file, '<svg><rect /></svg>');
    const changed = assetCheck.checkAssetRegister({ rootDir: root });
    expect(changed.errors).toHaveLength(1);
    expect(changed.errors[0]).toContain('sha256 mismatch');
  });

  it('fails when a registered asset is removed from disk without updating the register', () => {
    const root = makeTempUi();
    writeRegister(root, [
      {
        path: 'public/gone.woff2',
        sha256: '0'.repeat(64),
        kind: 'font',
        description: 'Deleted font',
        license: 'OFL-1.1',
        source: 'example',
        status: 'ok',
      },
    ]);

    const result = assetCheck.checkAssetRegister({ rootDir: root });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('missing on disk');
  });

  it('enables strict mode via --strict or ACC_STRICT_ASSETS=1', () => {
    const root = makeTempUi();
    const file = path.join(root, 'public', 'bad.woff2');
    fs.writeFileSync(file, Buffer.from([0x77, 0x4f, 0x46, 0x32, 0x00]));
    writeRegister(root, [
      {
        path: 'public/bad.woff2',
        sha256: assetCheck.sha256File(file),
        kind: 'font',
        description: 'Restricted test font',
        license: 'Proprietary',
        source: 'internal',
        status: 'restricted',
        reason: 'Must not ship publicly.',
      },
    ]);

    const logs: string[] = [];
    const errs: string[] = [];
    const io = { log: (s: string) => logs.push(s), error: (s: string) => errs.push(s), env: {} as Record<string, string> };

    expect(assetCheck.run(['--root', root], io)).toBe(0);
    expect(assetCheck.run(['--root', root, '--strict'], io)).toBe(1);
    expect(errs.join('\n')).toContain('public/bad.woff2: restricted asset');

    const envErrs: string[] = [];
    const envCode = assetCheck.run(['--root', root], {
      log: () => {},
      error: (s: string) => envErrs.push(s),
      env: { ACC_STRICT_ASSETS: '1' },
    });
    expect(envCode).toBe(1);
    expect(envErrs.join('\n')).toContain('public/bad.woff2: restricted asset');
  });
});
