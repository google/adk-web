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

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { lensModelGet, lensModelPut, lensModelsClear, lensModelsSize } from '../lensModelCache.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  lensModelsClear();
});

it('returns a model within the TTL and forgets it after', () => {
  const model = {} as AtifModel;
  lensModelPut('k', model);
  expect(lensModelGet('k')).toBe(model);
  vi.advanceTimersByTime(61_000);
  expect(lensModelGet('k')).toBeNull();
});

it('purges expired entries when another is put', () => {
  lensModelPut('old', {} as AtifModel);
  vi.advanceTimersByTime(61_000);
  lensModelPut('new', {} as AtifModel);
  expect(lensModelsSize()).toBe(1);
});
