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

// Touch targets on narrow touch screens (#307): controls grow where a row asks for it, and nothing draws an invisible
// hit box over its neighbours (an `::after` on every control broke the UI kit state layers and took taps meant for
// the control beside it). With a mouse nothing changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(HERE, '../../../index.css'), 'utf8');
const block = css.slice(css.indexOf('/* [responsive]'), css.indexOf('/* [/responsive] */'));

describe('touch targets', () => {
  it('grow only on a touch screen below lg, and only by size', () => {
    const media = block.slice(block.indexOf('@media'));
    expect(media.startsWith('@media (pointer: coarse) and (max-width: 1023px)')).toBe(true);
    expect(media).toContain('.acc-touch-coarse');
    expect(block).not.toMatch(/::?after/);
    expect(block).not.toMatch(/position:\s*relative/);
  });

  it('grows every checkbox target there (#440)', () => {
    const media = block.slice(block.indexOf('@media'));
    expect(media).toContain('[data-acc-checkbox]');
    const checkbox = fs.readFileSync(path.resolve(HERE, '../../ui/switches-controls/Checkbox.tsx'), 'utf8');
    expect(checkbox).toContain('data-acc-checkbox=""');
  });
});
