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

// Guards the analyzer's boundary: the core (analyze.ts, model.ts) is true for every agent, so it
// never imports an archetype module (the harness module's phases and episodes build on it, not the
// other way round) or any extension.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 30_000 });

const atifDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const importsOf = (file: string): string[] =>
  [...fs.readFileSync(path.join(atifDir, file), 'utf8').matchAll(/from\s+['"]([^'"]+)['"]/g)].map(
    (m) => m[1],
  );

describe('ATIF core boundary', () => {
  it('reads the imports it checks', () => {
    expect(importsOf('analyze.ts')).toContain('../../../platform/traces/atifModel.ts');
    expect(importsOf('../registry.ts')).toContain('../../archetypes/registry.ts');
  });

  it.each(['analyze.ts', '../../../platform/traces/atifModel.ts'])('%s imports nothing from harness/, archetypes/ or extensions/', (file) => {
    expect(importsOf(file).filter((p) => /(^|\/)(harness|archetypes|extensions)\//.test(p))).toEqual([]);
  });
});
