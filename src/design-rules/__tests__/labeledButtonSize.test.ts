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

// Guards `rules/button-size-and-hierarchy.md`: a labeled product button is the kit's `ui-small` (36px, 12px sides, Body
// M). The legacy `small`, `xsmall` and `xxsmall` sizes stay inside the kit.
import { describe, expect, it } from 'vitest';
import { PRODUCT_ROOTS, sourceFiles } from '../../../test/sourceIndex.ts';

/** Each `<Button ...>` opening tag, read with brace depth so an arrow in a handler does not end it early. */
function buttonTags(src: string): string[] {
  const tags: string[] = [];
  for (const m of src.matchAll(/<Button\b/g)) {
    let depth = 0;
    let i = m.index! + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(src.slice(m.index!, i + 1));
  }
  return tags;
}
const LEGACY = /\bsize="(?:small|xsmall|xxsmall)"/;
const legacyButtons = (src: string) => buttonTags(src).filter((t) => LEGACY.test(t)).length;

// Product files that still pass a legacy size, each with its reason; the test fails on a file missing here.
const LEGACY_ALLOWED: Record<string, string> = {
  'src/ui/shared/canvas/TabToolbar.tsx': "the canvas tab toolbar's 32px labeled action (xsmall), the canvas header's compact size",
};

describe('labeled product buttons use ui-small', () => {
  it('reads multi-line tags and handlers', () => {
    expect(legacyButtons('<Button id="a"\n  onClick={() => go()}\n  size="small"\n>Go</Button>')).toBe(1);
    expect(legacyButtons('<Button size="ui-small" onClick={() => go()}>Go</Button>')).toBe(0);
  });

  it('finds no legacy size outside the known sites', () => {
    const files = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ });
    expect(files.length).toBeGreaterThan(300);
    const found = files.filter((f) => legacyButtons(f.text) > 0).map((f) => f.path);
    expect(found.filter((f) => !(f in LEGACY_ALLOWED))).toEqual([]);
    expect(found).not.toContain('src/features/fleet/identity/NewAgentPage.tsx');
    // Agent identity section's Save button uses ui-small.
    expect(found).not.toContain('src/platform/fleet/AgentIdentitySection.tsx');
  });
});
