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

// Guard `[movement color]`: one VIZ_TONE_TEXT owner in dataviz/accViz.ts, used on both arrow and amount,
// and upIsGood === null always yields neutral.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VIZ_TONE_TEXT, vizTone } from '../../ui/shared/dataviz/viz.ts';
import { PRODUCT_ROOTS, SRC } from '../../../test/sourceIndex.ts';

const ROOT = SRC;

const walk = (dir: string): string[] => {
  if (fs.statSync(dir).isFile()) return dir.endsWith('.ts') || dir.endsWith('.tsx') ? [dir] : [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(full);
    return entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') ? [full] : [];
  });
};

describe('[movement color]', () => {
  it('maps upIsGood true/false/null cleanly in vizTone', () => {
    expect(vizTone('up', true)).toBe('good');
    expect(vizTone('down', true)).toBe('bad');
    expect(vizTone('up', false)).toBe('bad');
    expect(vizTone('down', false)).toBe('good');
    expect(vizTone('up', null)).toBe('neutral');
    expect(vizTone('down', null)).toBe('neutral');
    expect(vizTone('none', true)).toBe('neutral');
  });

  it('keeps VIZ_TONE_TEXT defined once in shared/dataviz/accViz.ts and consumed by AccStatusCard and footers', () => {
    const files = PRODUCT_ROOTS.flatMap(walk);
    const definitions = files.filter((f) => fs.readFileSync(f, 'utf8').includes('export const VIZ_TONE_TEXT'));
    expect(definitions.map((f) => path.relative(ROOT, f))).toEqual(['ui/shared/dataviz/viz.ts']);

    expect(VIZ_TONE_TEXT).toEqual({
      good: 'text-ui-positive',
      bad: 'text-ui-error',
      neutral: 'text-ui-on-surface-variant',
    });

    const card = fs.readFileSync(path.join(ROOT, 'platform/shared/calm/StatusCard.tsx'), 'utf8');
    const footer = fs.readFileSync(path.join(ROOT, 'platform/shared/calm/statusFooterRows.tsx'), 'utf8');
    expect(card).toContain('VIZ_TONE_TEXT[tone]');
    expect(footer).toContain('VIZ_TONE_TEXT[r.tone]');
  });
});
