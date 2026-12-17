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
import { describe, expect, it } from 'vitest';

const src = fs.readFileSync(path.join(__dirname, '..', 'UnifiedHome.tsx'), 'utf8');

describe('Home motion (dl6-03, `motion-transitions.md` tab switches)', () => {
  it('crossfades a tab switch on the view fade from platform/core/motion.ts, with no duration or ease of its own', () => {
    expect(src).toMatch(/<AnimatePresence mode="wait"/);
    expect(src).toMatch(/exit=\{reduce \? undefined : ADK_VIEW_EXIT\}/);
    expect(src).toMatch(/animate=\{ADK_VIEW_SHOWN\}/);
    expect(src).not.toMatch(/\bduration:\s*[\d.]+/);
    expect(src).not.toMatch(/\bACC_EASE_GLIDE\b/);
  });

  it('never replays the section entrance after a tab switch: the sections start at rest', () => {
    expect(src).toMatch(/initial=\{switched \? false : undefined\}/);
  });
});
