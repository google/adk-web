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
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INTERNAL_RULES_DIR = path.join(REPO_ROOT, 'eslint-rules', '_internal');
const INTERNAL_SRC_DIR = path.join(REPO_ROOT, 'src', '_internal');

function readOptionalJson<T>(filename: string, fallback: T, rulesDir?: string): T {
  const dir = rulesDir ?? INTERNAL_RULES_DIR;
  if (!rulesDir && !fs.existsSync(INTERNAL_SRC_DIR)) return fallback;
  const abs = path.join(dir, filename);
  if (!fs.existsSync(abs)) return fallback;
  return JSON.parse(fs.readFileSync(abs, 'utf8')) as T;
}

export interface InternalTestConfig {
  readonly nonProductDirs: readonly string[];
  readonly domTsTests: readonly string[];
  readonly domShardWeights: Readonly<Record<string, number>>;
}

const EMPTY_TEST_CONFIG: InternalTestConfig = {
  nonProductDirs: [],
  domTsTests: [],
  domShardWeights: {},
};

let cachedTestConfig: InternalTestConfig | undefined;

export function loadInternalTestConfig(rulesDir?: string): InternalTestConfig {
  const read = (): InternalTestConfig => ({
    ...EMPTY_TEST_CONFIG,
    ...readOptionalJson<Partial<InternalTestConfig>>('test-config.json', {}, rulesDir),
  });
  return rulesDir !== undefined ? read() : (cachedTestConfig ??= read());
}

let cachedAllowlists: Record<string, Record<string, unknown>> | undefined;

export function internalAllowlist<T>(guardKey: string, listKey: string, fallback: T, rulesDir?: string): T {
  const allowlists =
    rulesDir !== undefined
      ? readOptionalJson<Record<string, Record<string, unknown>>>('guard-allowlists.json', {}, rulesDir)
      : (cachedAllowlists ??= readOptionalJson<Record<string, Record<string, unknown>>>('guard-allowlists.json', {}));
  const value = allowlists[guardKey]?.[listKey];
  return value !== undefined ? (value as T) : fallback;
}

export function loadInternalHandRolledRatchet(rulesDir?: string): Record<string, Record<string, number>> {
  return readOptionalJson<{ files?: Record<string, Record<string, number>> }>('hand-rolled-ratchet.json', {}, rulesDir).files ?? {};
}
