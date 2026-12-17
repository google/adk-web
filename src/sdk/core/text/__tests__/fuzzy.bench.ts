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

import { bench, describe } from 'vitest';
import { filterItems } from '../fuzzy.ts';

const WORDS = ['billing', 'café', 'support', 'triage', 'push', 'reviewer', 'Straße', '東京', 'digest', 'orders'];
const ITEMS = Array.from({ length: 10_000 }, (_, index) => ({
  name: `${WORDS[index % 10]} ${WORDS[(index * 7) % 10]} agent ${index}`,
}));

filterItems(ITEMS, 'b', { text: (row) => row.name, mode: 'fuzzy' });

describe('filterItems 10k labels', () => {
  for (const query of ['bi', 'bil', 'bill', 'rvw', 'push dig', 'tirage']) {
    bench(`fuzzy "${query}"`, () => {
      filterItems(ITEMS, query, { text: (row) => row.name, mode: 'fuzzy' });
    });
  }
});
