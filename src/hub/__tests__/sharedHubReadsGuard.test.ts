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

// Guard shared HubClient reads (`getInfo`, `listEvalRuns`, `listEvalDatasets`): callers outside `src/hub/`,
// `src/_internal/scenario/`, and the canonical query modules must go through `hubInfoQuery` / `listEvalRunsShared` /
// `listEvalDatasetsShared` so independent components never issue duplicate GET requests.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

function isAllowedSharedReadFile(relPath: string, extraAllowed: readonly string[]): boolean {
  const normalized = relPath.replaceAll(path.sep, '/');
  if (normalized.startsWith('src/hub/') || normalized.startsWith('src/_internal/scenario/')) return true;
  if (normalized.endsWith('.test.ts') || normalized.endsWith('.test.tsx') || normalized.includes('/__tests__/')) {
    return true;
  }
  return extraAllowed.includes(normalized);
}

describe('shared hub reads guard', () => {
  it('routes getInfo through hubInfoQuery / readHubInfo', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => !isAllowedSharedReadFile(f.path, []))
      .flatMap((f) =>
        f.text
          .split('\n')
          .map((line, i) => ({ line, at: `${f.path}:${i + 1}` }))
          .filter(({ line }) => /\.getInfo\s*\(/.test(line))
          .map(({ at, line }) => `${at}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it('routes listEvalRuns through evalRunsListQuery / listEvalRunsShared', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => !isAllowedSharedReadFile(f.path, ['src/platform/evals/evalRunList.ts']))
      .flatMap((f) =>
        f.text
          .split('\n')
          .map((line, i) => ({ line, at: `${f.path}:${i + 1}` }))
          .filter(({ line }) => /\.listEvalRuns\s*\(/.test(line))
          .map(({ at, line }) => `${at}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });

  it('routes listEvalDatasets through evalDatasetsListQuery / listEvalDatasetsShared', () => {
    const offenders = sourceFiles(SRC)
      .filter((f) => !isAllowedSharedReadFile(f.path, ['src/platform/evals/evalDatasetList.ts']))
      .flatMap((f) =>
        f.text
          .split('\n')
          .map((line, i) => ({ line, at: `${f.path}:${i + 1}` }))
          .filter(({ line }) => /\.listEvalDatasets\s*\(/.test(line))
          .map(({ at, line }) => `${at}: ${line.trim()}`),
      );
    expect(offenders).toEqual([]);
  });
});
