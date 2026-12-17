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


// Guards the Traces histogram: the card is the in-page card frame (`ACC_CARD`, 24px corner and
// 16px on every side, call sites add nothing), and its brush paints the ink selection wash the Monitoring brush paints
// (`VIZ_INK.wash`; selection washes are ink), never an accent `color-mix` of its own.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const src = fs.readFileSync(path.join(__dirname, '..', 'TracesHistogram.tsx'), 'utf8');

describe('Traces histogram frame and brush (dl1-05, dl6-02)', () => {
  it('draws its card with the card frame alone', () => {
    expect(src).toMatch(/className=\{ACC_CARD\}/);
    expect(src).not.toMatch(/\bACC_CARD_SURFACE\b/);
    expect(src).not.toMatch(/\brounded-(?:large|medium|extra-large)\b/);
  });

  it('paints the brush selection in the ink wash, never an accent mix', () => {
    expect(src).toMatch(/BRUSH_WASH_STYLE: React\.CSSProperties = \{ background: VIZ_INK\.wash \}/);
    expect(src).not.toMatch(/color-mix\(/);
    expect(src).not.toMatch(/accent-fixed/);
  });
});
