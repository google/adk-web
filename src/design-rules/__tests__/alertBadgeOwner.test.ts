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

// One alert badge (`[alert badge]`, `rules/extension-experience.md` rule 8): a count on an icon is `AlertBadge`
// (`ui/shared/AlertBadge.tsx`), the error role with its count in surface-bright and a 2px ring in the surface behind it
// (`rules/extension-experience.md`).
// `app/__tests__/topBarPins.test.tsx` pins the owner's paint; this guard fails a badge built beside it: a pill or dot
// positioned on its icon (`absolute`, `rounded-full`) with a status or accent fill, in any product file but the owner.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';

const OWNER = 'ui/shared/AlertBadge.tsx';
const FIX = `draw a count or dot on an icon with AlertBadge (${OWNER}; src/sdk/docs/index.md, "A count on an icon"), never a pill of your own`;

/** A class string that places a round status or accent fill over its icon: a hand-built badge. */
const BADGE_CLASS = (cls: string): boolean => {
  const t = cls.split(/\s+/);
  // A layer that covers its host (`inset-0`: a pulse ring, a halo) is not a badge.
  return t.includes('absolute') && !t.includes('inset-0') && t.includes('rounded-full') && t.some((c) => /^bg-ui-(error|warning|positive|accent|accent-fixed|accent-container)$/.test(c));
};

/**
 * Count badges built before this guard, per file (a frozen baseline that may only shrink). The nav rail's collapsed
 * inbox count is a legacy nav rail badge (`ui/navigation-rail/`), and the navigation carries no badges;
 * it leaves with that option.
 */
const KNOWN: Record<string, number> = { 'ui/navigation-rail/NavRailListItem.tsx': 1 };

/** Every static class string in a file: `className="..."` and the literal parts of `className={`...`}`. */
export function badgeSites(text: string): number[] {
  const lines: number[] = [];
  for (const m of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g)) {
    const cls = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ' ');
    if (BADGE_CLASS(cls)) lines.push(text.slice(0, m.index).split('\n').length);
  }
  return lines;
}

const files = sourceFiles(SRC, { ext: /\.tsx$/, skipDirs: ['__tests__', 'node_modules', 'gallery', 'testing', 'tune'] });
const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

describe('one alert badge (`[alert badge]`)', () => {
  it('catches a hand-built count pill and passes a plain dot in ink', () => {
    expect(badgeSites('<span className="absolute -right-1 -top-1 h-4 min-w-4 rounded-full bg-ui-error px-1">{n}</span>')).toEqual([1]);
    expect(badgeSites('<span className={`absolute ${p} rounded-full bg-ui-accent-fixed`} />')).toEqual([1]);
    expect(badgeSites('<i className="absolute top-2 h-[2px] w-10 rounded-full bg-ui-on-surface" />')).toEqual([]);
  });

  it('finds the owner, so the scan reads the tree', () => {
    const owner = files.find((f) => rel(f.abs) === OWNER);
    expect(owner && badgeSites(owner.text).length).toBeGreaterThan(0);
  });

  it('draws no count badge beside the owner, past the known debt', () => {
    const sites = files
      .filter((f) => rel(f.abs) !== OWNER)
      .map((f) => [rel(f.abs), badgeSites(f.text)] as const)
      .filter(([file, lines]) => lines.length > (KNOWN[file] ?? 0))
      .map(([file, lines]) => `${file}:${lines.join(',')}`);
    expect(sites, FIX).toEqual([]);
  });

  it('lists no debt that is gone (the baseline only shrinks)', () => {
    const gone = Object.entries(KNOWN).filter(([file, n]) => {
      const f = files.find((x) => rel(x.abs) === file);
      return !f || badgeSites(f.text).length < n;
    });
    expect(gone.map(([file]) => file), 'lower or remove the entry in KNOWN').toEqual([]);
  });
});
