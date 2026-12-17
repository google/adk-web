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

// Build-time Tailwind (`tailwind.config.cjs`) emits only class names it reads whole in `src/` (tests excluded and, in
// production, the SDK gallery and test helpers), so a
// variant or arbitrary value assembled from `${...}` ships no CSS (the Key metrics grids stuck at two columns after #1557).
import { describe, expect, it } from 'vitest';
import { sourceFiles } from '../../../test/sourceIndex.ts';

/** A Tailwind utility's leading word (the families this app styles with), so ids and keys such as `${app}:run` pass. */
const UTILITY =
  '-?(?:grid|col|row|flex|gap|space|rounded|border|ring|divide|shadow|opacity|bg|text|font|leading|tracking|' +
  'p[xytrblse]?|m[xytrblse]?|w|h|size|min|max|inset|top|right|bottom|left|start|end|z|order|basis|grow|shrink|' +
  'items|justify|self|content|place|overflow|hidden|block|inline|contents|translate|scale|rotate)(?:-|\\b)';
/** `${WIDE}:grid-cols-4`: an interpolated variant before a utility. */
const VARIANT = new RegExp(`\\$\\{[^}]+\\}:${UTILITY}`);
/** `gap-[${px}px]`: an interpolated arbitrary value. */
const ARBITRARY = /\b[a-z][\w-]*-\[[^\]\s]*\$\{/;
const COMMENT = /^\s*(?:\/\/|\/?\*)/;

export const assemblesTailwindClass = (line: string): boolean =>
  !COMMENT.test(line) && (VARIANT.test(line) || ARBITRARY.test(line));

describe('static Tailwind class names', () => {
  it('flags interpolated variants and arbitrary values', () => {
    expect(assemblesTailwindClass('const g = `grid ${ACC_STATUS_WIDE}:grid-cols-4`;')).toBe(true);
    expect(assemblesTailwindClass('const gap = `gap-[${ACC_GROUP_GAP_PX}px]`;')).toBe(true);
    expect(assemblesTailwindClass("const g = 'grid min-[900px]:grid-cols-4';")).toBe(false);
    expect(assemblesTailwindClass('const id = `${app}:error-alert`;')).toBe(false);
    expect(assemblesTailwindClass('    // not an interpolated `mr-[${n}px]`')).toBe(false);
  });

  it('no product source builds a Tailwind class from `${...}`', () => {
    const hits = sourceFiles().flatMap((f) =>
      f.text.split('\n').flatMap((line, i) => (assemblesTailwindClass(line) ? [`${f.path}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });
});
