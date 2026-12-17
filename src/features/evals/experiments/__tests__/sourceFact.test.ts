// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { describe, expect, it } from 'vitest';
import { sourceFact } from '../ExperimentBits.tsx';

describe('sourceFact', () => {
  it('names the engine beside the source only when they differ', () => {
    expect(sourceFact({ source: 'ax', engine: 'harbor', engineVersion: '0.25.0' })).toBe('Ax (Harbor 0.25.0)');
    expect(sourceFact({ source: 'harbor', engine: 'harbor', engineVersion: '0.25.0' })).toBe('Harbor 0.25.0');
    expect(sourceFact({ source: 'ax', engine: 'harbor' })).toBe('Ax');
    expect(sourceFact({ source: 'agents-cli', engine: '', engineVersion: '2.0.0' })).toBe('agents-cli 2.0.0');
  });
});
