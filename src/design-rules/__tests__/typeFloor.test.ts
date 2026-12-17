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

// Guards the type floor (`rules/typography.md`): Body S (13px) is the smallest text. A label pill is
// the kit's Label pill (`StatusBadge variant="label"`, Body S), never a hand-built 10, 11 or 12px pill.
// Across the product the count of smaller sizes only shrinks.
// only shrinks, and only the files in BELOW_FLOOR_LEFT may hold one.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_ROOTS, SRC, UI_KIT_ROOTS, sourceFiles } from '../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../test/internalConfig.ts';

/**
 * A text size written as a Tailwind class (px or rem), `text-xs`, or a font size in an inline style or CSS text (a
 * number, a px or rem string). String, rem and CSS forms count too.
 */
const TEXT_SIZE = /\btext-\[(\d+(?:\.\d+)?)(px|rem)\]|\btext-xs\b|\bfont(?:Size|-size):\s*['"]?(\d+(?:\.\d+)?)(px|rem)?/g;
const FLOOR_PX = 13;
/**
 * Text shrunk by a transform: `text-[13px] scale-90` draws at about 11.7px. A class string
 * (or style object) that sets a type size or role and a resting scale under 1 (`scale-90`, `scale-[0.85]`,
 * `transform: 'scale(0.9)'`, `zoom: 0.9`) counts as a size under the floor. A scale with a variant (`hover:`,
 * `data-[state=closed]:`) or beside `opacity-0` is motion, not a size. A scale on a parent of the text is beyond a
 * source scan: the rendered check (computed font size times the transform) closes it.
 */
const SCALED = /(?:^|[\s"'`])(?:-?scale-(?:[1-9]\d?|\[0?\.\d+\])|scale-[xy]-(?:[1-9]\d?|\[0?\.\d+\]))(?=$|[\s"'`])|\btransform\s*:\s*['"`]?scale\(\s*0?\.\d+|\bzoom\s*:\s*['"]?0?\.\d+/;
const SIZED = /\btext-\[[\d.]+(?:px|rem)\]|\btext-(?:xs|sm|base)\b|\b(?:body|label|title|headline|display)-(?:small|medium|large)\b|\bfont(?:Size|-size)\s*:/;
const CHUNKS = /(["'`])((?:\\.|(?!\1)[^\\])*)\1|\{\{[^{}]*\}\}/g;
function scaledText(code: string): number {
  let n = 0;
  for (const m of code.matchAll(CHUNKS)) {
    const chunk = m[2] ?? m[0];
    if (SCALED.test(chunk) && SIZED.test(chunk) && !/\bopacity-0\b/.test(chunk)) n++;
  }
  return n;
}

/** How many text sizes under the 13px floor `code` writes; a rem is 16px. */
function belowFloor(code: string): number {
  let n = scaledText(code);
  for (const m of code.matchAll(TEXT_SIZE)) {
    if (m[0] === 'text-xs') {
      n++;
      continue;
    }
    const value = Number(m[1] ?? m[3]);
    const px = (m[2] ?? m[4]) === 'rem' ? value * 16 : value;
    if (px < FLOOR_PX) n++;
  }
  return n;
}

const FLOOR_HELP =
  'Body S (13px) is the smallest text: use the type role (`body-small`, or the kit Label pill `StatusBadge variant="label"`), and no scale under 1 on text (rules/typography.md; src/sdk/docs/guards.md)';

const CLEANED = [
  'features/inspector/graph/GraphTab.tsx',
  'features/playground/canvas/EventsTab.tsx',
  'archetypes/workflow/graph/WorkflowNodeDetails.tsx',
];
const allCleaned = [...CLEANED, ...internalAllowlist<string[]>('typeFloor', 'CLEANED', [])];

/** Product sizes under 13px ceiling. Lower it when a site is fixed; never raise it. */
const PRODUCT_CEILING = 2;

/** The only product files that still hold a size under 13px, each with its most and the reason. Shrink, never add. */
const BELOW_FLOOR_LEFT: Record<string, { most: number; why: string }> = {
  'ui/shared/dataviz/viz.ts': { most: 2, why: 'chart tick and callout 12px (pending chart typography decision)' },
};

/** Legacy UI-kit primitives outside PRODUCT_ROOTS that still hold a size under 13px. Shrink, never add. */
const KIT_BELOW_FLOOR_ALLOWED: Record<string, { most: number; why: string }> = {
  'ui/switches-controls/Switch.tsx': { most: 2, why: '10px icon inside small/xsmall switch thumb' },
};

describe('type floor: nothing under Body S (13px)', () => {
  it('flags sizes under 13px', () => {
    expect(belowFloor("className='text-[11px] text-[12.5px] text-xs'")).toBe(3);
    expect(belowFloor("className='text-[13px] body-small'")).toBe(0);
    expect(belowFloor('style={{ fontSize: 12 }}')).toBe(1);
    expect(belowFloor("style={{ fontSize: '11px' }} className='text-[0.7rem]'")).toBe(2);
    expect(belowFloor('const css = `font-size: 11px; font-size: 12.5px;`')).toBe(2);
    expect(belowFloor("style={{ fontSize: 13, lineHeight: 1 }} className='text-[0.8125rem] text-[15px]'")).toBe(0);
    // A size shrunk by a transform, and the motion that is not one.
    expect(belowFloor('<span className="text-[13px] scale-90">x</span>')).toBe(1);
    expect(belowFloor('<span className="body-small scale-[0.85]">x</span>')).toBe(1);
    expect(belowFloor("<span style={{ fontSize: 13, transform: 'scale(0.9)' }}>x</span>")).toBe(1);
    expect(belowFloor('<div className="body-small translate-y-2 scale-95 opacity-0 duration-short3" />')).toBe(0);
    expect(belowFloor('<div className="body-small data-[state=closed]:scale-95 hover:scale-90" />')).toBe(0);
    expect(belowFloor('<div className="body-small scale-100" />')).toBe(0);
  });

  const HAS_INTERNAL = fs.existsSync(path.join(SRC, '_internal'));
  const ACTIVE_CLEANED = allCleaned.filter((rel) => HAS_INTERNAL || !rel.startsWith('_internal/'));

  it.each(ACTIVE_CLEANED)('%s holds no text under 13px', (rel) => {
    expect(belowFloor(fs.readFileSync(path.join(SRC, rel), 'utf8'))).toBe(0);
  });

  it('draws the graph, capability, event and workflow pills as the kit Label pill', () => {
    for (const rel of allCleaned.slice(0, 4).filter((r) => HAS_INTERNAL || !r.startsWith('_internal/'))) {
      expect(fs.readFileSync(path.join(SRC, rel), 'utf8'), rel).toMatch(/<StatusBadge\s+variant="label"/);
    }
  });

  it('keeps the product count of sizes under 13px at or under its ceiling', () => {
    const total = sourceFiles(PRODUCT_ROOTS).reduce((n, f) => n + belowFloor(f.text), 0);
    expect(total, FLOOR_HELP).toBeLessThanOrEqual(PRODUCT_CEILING);
  });

  it('finds sizes under 13px only in the files left, each at or under its count', () => {
    const files = sourceFiles(PRODUCT_ROOTS);
    expect(files.length).toBeGreaterThan(300);
    const over = files
      .map((f) => ({ rel: path.relative(SRC, f.abs), n: belowFloor(f.text) }))
      .filter(({ rel, n }) => n > (BELOW_FLOOR_LEFT[rel]?.most ?? 0))
      .map(({ rel, n }) => `${rel}: ${n}`);
    expect(over, FLOOR_HELP).toEqual([]);
  });

  it('guards UI_KIT_ROOTS against sizes under 13px beyond the shrinking allowlist', () => {
    const files = sourceFiles(UI_KIT_ROOTS);
    expect(files.length).toBeGreaterThan(320);
    const over = files
      .map((f) => ({ rel: path.relative(SRC, f.abs).split(path.sep).join('/'), n: belowFloor(f.text) }))
      .filter(({ rel, n }) => n > (BELOW_FLOOR_LEFT[rel]?.most ?? KIT_BELOW_FLOOR_ALLOWED[rel]?.most ?? 0))
      .map(({ rel, n }) => `${rel}: ${n}`);
    expect(over, FLOOR_HELP).toEqual([]);
  });
});
