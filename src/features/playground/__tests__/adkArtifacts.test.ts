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

import { describe, expect, it } from 'vitest';
import { artifactKey, artifactRefs } from '../adkArtifacts.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';

const saved = (id: string, delta: Record<string, number>): AdkEvent => ({ id, author: 'bot', actions: { artifactDelta: delta } });

describe('artifactRefs', () => {
  it('lists every version of a name saved more than once, newest first', () => {
    // Two images saved as image.jpg: the first is version 0, the second version 1.
    const events = [saved('e1', { 'image.jpg': 0 }), saved('e2', { 'image.jpg': 1 })];
    expect(artifactRefs(['image.jpg'], events)).toEqual([
      { name: 'image.jpg', version: 1 },
      { name: 'image.jpg', version: 0 },
    ]);
  });

  it('keeps a name saved once, or not seen in the events, as one row that opens its latest', () => {
    const events = [saved('e1', { 'report.html': 0 })];
    expect(artifactRefs(['report.html', 'older.txt'], events)).toEqual([{ name: 'report.html' }, { name: 'older.txt' }]);
  });

  it('gives each row its own key', () => {
    expect(artifactKey({ name: 'image.jpg', version: 0 })).not.toBe(artifactKey({ name: 'image.jpg', version: 1 }));
    expect(artifactKey({ name: 'image.jpg' })).toBe('image.jpg');
  });
});
