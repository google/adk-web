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
import os from 'node:os';
import path from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { UI_CONTRACT_VERSION } from '../../src/hub/contractVersion.ts';
import {
  BUNDLE_MANIFEST_FILE,
  buildBundleManifest,
  bundleManifestPlugin,
  requiresHubContractRange,
} from '../bundleManifest.ts';

type Hook = (...args: unknown[]) => unknown;
const hook = (plugin: Plugin, name: keyof Plugin) => plugin[name] as unknown as Hook;

const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe('bundleManifest Vite plugin', () => {
  it.each([
    ['1.0', '>=1.0,<2.0'],
    ['2.10', '>=2.10,<3.0'],
    [' 1.2 ', '>=1.2,<2.0'],
  ])('derives hub contract range for %j -> %j', (version, expectedRange) => {
    expect(requiresHubContractRange(version)).toBe(expectedRange);
  });

  it.each(['', '1', '1.0.0', 'v1.0', '1.a'])('rejects invalid contract version %j', (bad) => {
    expect(() => requiresHubContractRange(bad)).toThrow(/Invalid UI_CONTRACT_VERSION/);
  });

  it('builds a manifest matching UI_CONTRACT_VERSION by default and normalizes input', () => {
    expect(buildBundleManifest()).toEqual({
      ui_contract_version: UI_CONTRACT_VERSION,
      requires_hub_contract: requiresHubContractRange(UI_CONTRACT_VERSION),
    });
    expect(buildBundleManifest(' 1.2 ')).toEqual({
      ui_contract_version: '1.2',
      requires_hub_contract: '>=1.2,<2.0',
    });
  });

  it('writes bundle-manifest.json on build closeBundle and skips on build error', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-bundle-manifest-'));
    temps.push(root);
    const distDir = path.join(root, 'dist');
    fs.mkdirSync(distDir, { recursive: true });

    const plugin = bundleManifestPlugin();
    expect(plugin.apply).toBe('build');
    hook(plugin, 'configResolved')({ command: 'build', root, build: { outDir: 'dist' } } as unknown as ResolvedConfig);

    hook(plugin, 'closeBundle')(new Error('build failed'));
    expect(fs.existsSync(path.join(distDir, BUNDLE_MANIFEST_FILE))).toBe(false);

    hook(plugin, 'closeBundle')();
    const raw = fs.readFileSync(path.join(distDir, BUNDLE_MANIFEST_FILE), 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(JSON.parse(raw)).toEqual(buildBundleManifest());
  });
});
