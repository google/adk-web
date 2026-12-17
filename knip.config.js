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

const root = path.dirname(fileURLToPath(import.meta.url));
const hasInternal = fs.existsSync(path.join(root, 'src', '_internal'));

export default {
  entry: [
    'src/sdk/index.ts!',
    'src/styles/materialSymbolsSubset.ts!',
    'src/features/playground/adkSamples.ts!',
    ...(hasInternal ? ['src/_internal/*.ts!'] : []),
    'scripts/browser-smoke.mjs!',
  ],
  project: [
    'src/**/*.{ts,tsx}!',
    '!src/**/__tests__/**',
    '!src/**/testing/**',
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/sdk/patterns/**/treatment.ts',
  ],
  ignore: [
    'src/ui/foundation/chips/ChipGroup.tsx',
    'src/ui/overlays/dialogFooter.ts',
  ],
};
