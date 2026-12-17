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
import { afterEach, describe, expect, it } from 'vitest';
import {
  internalAllowlist,
  loadInternalHandRolledRatchet,
  loadInternalTestConfig,
} from '../internalConfig.ts';
import { PRODUCT_ROOTS, SRC } from '../sourceIndex.ts';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-internal-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('test/internalConfig.ts', () => {
  it('returns empty defaults when optional internal config files are absent', () => {
    const emptyDir = makeTempDir();
    expect(loadInternalTestConfig(emptyDir)).toEqual({
      nonProductDirs: [],
      domTsTests: [],
      domShardWeights: {},
    });
    expect(internalAllowlist('cardGap', 'PRE_PORT_GRID_GAPS', { fallback: 1 }, emptyDir)).toEqual({
      fallback: 1,
    });
    expect(loadInternalHandRolledRatchet(emptyDir)).toEqual({});
  });

  it('loads partial test-config.json merged with empty defaults', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'test-config.json'),
      JSON.stringify({ nonProductDirs: ['alpha'], domShardWeights: { 'a.test.tsx': 42 } }),
      'utf8',
    );
    expect(loadInternalTestConfig(dir)).toEqual({
      nonProductDirs: ['alpha'],
      domTsTests: [],
      domShardWeights: { 'a.test.tsx': 42 },
    });
  });

  it('loads allowlists, returns fallback for missing keys, and preserves falsy values', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'guard-allowlists.json'),
      JSON.stringify({
        sampleGuard: {
          items: ['a.ts'],
          zero: 0,
          flag: false,
        },
      }),
      'utf8',
    );
    expect(internalAllowlist<string[]>('sampleGuard', 'items', [], dir)).toEqual(['a.ts']);
    expect(internalAllowlist('sampleGuard', 'zero', 99, dir)).toBe(0);
    expect(internalAllowlist('sampleGuard', 'flag', true, dir)).toBe(false);
    expect(internalAllowlist('sampleGuard', 'missing', ['fb'], dir)).toEqual(['fb']);
    expect(internalAllowlist('unknownGuard', 'items', ['fb'], dir)).toEqual(['fb']);
  });

  it('loads hand-rolled ratchet files and defaults to empty object when files key is absent', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'hand-rolled-ratchet.json'),
      JSON.stringify({ files: { 'src/_internal/a.ts': { 'web-storage': 2 } } }),
      'utf8',
    );
    expect(loadInternalHandRolledRatchet(dir)).toEqual({
      'src/_internal/a.ts': { 'web-storage': 2 },
    });

    fs.writeFileSync(path.join(dir, 'hand-rolled-ratchet.json'), JSON.stringify({}), 'utf8');
    expect(loadInternalHandRolledRatchet(dir)).toEqual({});
  });

  it('excludes configured internal nonProductDirs from PRODUCT_ROOTS', () => {
    const { nonProductDirs } = loadInternalTestConfig();
    const internalRoot = path.join(SRC, '_internal');
    if (!fs.existsSync(internalRoot)) return;
    for (const dir of nonProductDirs) {
      expect(PRODUCT_ROOTS).not.toContain(path.join(internalRoot, dir));
    }
  });
});
