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

// Guards `[section gap]` with C10 baked 16px default (UI kit spacing l).
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../test/sourceIndex.ts';
import {
  ACC_SECTION,
  ACC_SECTION_BODY,
  ACC_SECTION_GAP,
  ACC_SECTION_GAP_DEFAULT,
  ACC_SECTION_GAP_VAR,
  ACC_SECTION_TITLE_ROW,
  ACC_TITLE_LINE_CONTROL,
  ACC_TITLE_LINE_ICON,
  ACC_TITLE_LINE_SLOT,
} from '../../ui/shared/calm/calm.ts';
import { ACC_SPACING_RAMP } from '../../ui/shared/calm/sectionGap.ts';

const ROOT = SRC;
const files = (dir: string | readonly string[]): string[] => sourcePaths(dir, { ext: /\.tsx$/, tests: true });
// Product files and the SDK's pattern owners (section frames moved into `sdk/patterns/` in the UI SDK program).
const SOURCES = [...files(PRODUCT_ROOTS), ...files(join(SRC, 'sdk/patterns')).filter((p) => !p.includes('__tests__'))].map((p) => ({
  file: relative(ROOT, p),
  src: readSource(p),
}));

function titledSections(): { file: string; tag: string }[] {
  const found: { file: string; tag: string }[] = [];
  for (const { file, src } of SOURCES) {
    for (const m of src.matchAll(/<(?:motion\.)?section\b/g)) {
      const at = m.index!;
      const end = src.indexOf('>\n', at);
      if (end < 0) continue;
      const tag = src.slice(at, end + 1);
      const next = src.slice(end, end + 480);
      if (/headline-small|ACC_SECTION_TITLE|<SectionTitleRow\b/.test(next)) found.push({ file, tag });
    }
  }
  return found;
}

const OVERHANG = /ACC_TITLE_LINE_CONTROL|ON_TITLE_LINE|-my-|-mt-\[|-mt-\d|ACC_META|NOTE_ON_HOVER/;

function definitionOf(name: string): string | null {
  for (const { src } of SOURCES) {
    const at = src.search(new RegExp(`export const ${name}\\b`));
    if (at < 0) continue;
    const next = src.indexOf('\nexport ', at + 1);
    return src.slice(at, next < 0 ? undefined : next);
  }
  return null;
}

function overhangs(jsx: string): boolean {
  if (OVERHANG.test(jsx)) return true;
  const components = [...jsx.matchAll(/<([A-Z]\w+)/g)].map((m) => m[1]);
  return components.length > 0 && components.every((c) => OVERHANG.test(definitionOf(c) ?? ''));
}

const PRE_PORT_SECTIONS = new Set<string>([]);

/** Title-line hosts that still pull their end slot with `-my-1.5` (`rules/section-gap.md`). */
const PENDING_TITLE_SLOTS: Record<string, string> = {};

const PRE_PORT_TITLE_ROWS = new Set<string>([]);

describe('section title -> body gap (`[section gap]`, C10 16px default)', () => {
  it('is one variable in the owner, baked at 16px (UI kit spacing l) along the UI kit ramp', () => {
    expect(ACC_SECTION_GAP_DEFAULT).toBe(16);
    expect(ACC_SECTION_GAP).toBe(`var(${ACC_SECTION_GAP_VAR},16px)`);
    expect(ACC_SECTION.split(' ')).toContain(`gap-[${ACC_SECTION_GAP}]`);
    expect(ACC_SECTION.split(' ').filter((c) => c.startsWith('gap-'))).toHaveLength(1);
    expect(ACC_SECTION_BODY).toBe(`pt-[${ACC_SECTION_GAP}]`);
    expect([...ACC_SPACING_RAMP]).toEqual([4, 8, 12, 16, 20, 24, 28]);
    expect(ACC_SPACING_RAMP).toContain(ACC_SECTION_GAP_DEFAULT);
  });

  it('every section that opens with a Headline S title takes the owner, never a gap of its own', () => {
    const sections = titledSections();
    expect(sections.length).toBeGreaterThanOrEqual(3);
    const drift = sections.filter(({ file, tag }) => {
      if (file === 'platform/shared/PageSection.tsx' && tag.includes('className="flex flex-col"')) return false;
      if (file === 'features/fleet/HomeGroups.tsx' && /\bflex-col\b/.test(tag) && !/\bgap-/.test(tag)) return false;
      // The section header pattern takes its level's look; its page level is `ACC_SECTION` (asserted below).
      if (file === 'sdk/patterns/section-header/SectionHeader.tsx' && tag.includes('LOOKS[level].section')) return false;
      if (PRE_PORT_SECTIONS.has(file)) return false;
      return !/\bACC_SECTION\b/.test(tag) || /\bgap-(?!x-|y-)/.test(tag);
    });
    expect(drift.map((d) => `${d.file}: ${d.tag.replace(/\s+/g, ' ').slice(0, 160)}`)).toEqual([]);
  });

  it('AdkSection and HomeGroup: a 24px title row (overhanging 36px controls), then the folding body one section gap under it', () => {
    const src = readSource(join(ROOT, 'platform/shared/PageSection.tsx'));
    const section = src.slice(src.indexOf('export const Section'));
    expect(section).toContain('min-h-6');
    expect(section).toContain('-my-1.5');
    expect(section).toContain('className={ACC_SECTION_BODY}');
    expect(section).not.toMatch(/\bpt-\d\b|min-h-9/);

    const homeGroups = readSource(join(ROOT, 'features/fleet/HomeGroups.tsx'));
    expect(homeGroups).toContain('min-h-6');
    expect(homeGroups).toContain('-my-1.5');
    expect(homeGroups).toContain('ACC_SECTION_BODY');
  });

  it('a control in a hand-built section title row takes no room either', () => {
    expect(ACC_SECTION_TITLE_ROW).toContain('items-baseline');
    const rows = SOURCES.filter(
      ({ file, src }) => !PRE_PORT_TITLE_ROWS.has(file) && !file.startsWith('sdk/patterns/') && src.includes('className={ACC_SECTION_TITLE_ROW}'),
    );
    // The section header pattern draws the row now (Key metrics moved onto it); hand-built rows are checked when found.
    expect(rows.length + Number(SECTION_HEADER.includes('ACC_SECTION_TITLE_ROW)}'))).toBeGreaterThanOrEqual(1);
    const bad = rows.filter(({ src }) => {
      const row = src.indexOf('className={ACC_SECTION_TITLE_ROW}');
      const titleEnd = src.indexOf('</h2>', row);
      const tail = src.slice(titleEnd + 5, src.indexOf('</div>', titleEnd));
      return /<[A-Za-z]/.test(tail) && !overhangs(tail);
    });
    expect(bad.map((b) => b.file)).toEqual([]);
  });

  it('the overhang owner for a 36px control on the title line keeps its words on the title baseline', () => {
    expect(ACC_TITLE_LINE_CONTROL).toBe('-mt-[5px] -mb-[7px]');
  });

  // `rules/section-gap.md`: a title line is 24px so controls do not grow the row height.
  it('every title-row owner is 24px, and a 36px icon run on it is centered and pulled 6px over and under', () => {
    expect(ACC_SECTION_TITLE_ROW.split(' ')).toContain('min-h-6');
    expect(ACC_TITLE_LINE_ICON).toBe('self-center -my-1.5');
    expect(SECTION_HEADER).toContain('className={cn(ROW_GROUP, ACC_SECTION_TITLE_ROW)}');
    // The pattern's page level is the page section owner: Headline S on the text axis, the one section gap.
    expect(SECTION_HEADER).toContain('page: { title: ACC_SECTION_TITLE, section: ACC_SECTION }');
    expect(SECTION_HEADER).toMatch(/section-header-run[^\n]*ACC_TITLE_LINE_SLOT/);
    const keyMetrics = readSource(join(ROOT, 'features/metrics/KeyMetricsSection.tsx'));
    expect(keyMetrics).toContain('<SectionTitleRow');
    expect(keyMetrics).not.toContain('ACC_SECTION_TITLE_ROW');
  });

  // The end slot itself is the 24px owner (`ACC_TITLE_LINE_SLOT`), so controls on a title line cannot grow the row.
  // Every host takes `ACC_TITLE_LINE_SLOT` or `SectionTitleRow`; `PENDING_TITLE_SLOTS` only shrinks.
  it("every title line's end slot is the 24px slot owner, so no control can grow the line", () => {
    expect(ACC_TITLE_LINE_SLOT.split(' ').sort()).toEqual(['flex', 'h-6', 'items-center', 'self-center']);
    const hosts = SOURCES.filter(
      ({ file, src }) =>
        !file.includes('__tests__') &&
        file !== 'sdk/patterns/section-header/SectionHeader.tsx' &&
        /data-home-group-title-row=""|'data-home-group-title-row': ''|data-table-section-title-row=""|data-section-title-row=""|className=\{ACC_SECTION_TITLE_ROW\}/.test(src),
    );
    expect(hosts.length).toBeGreaterThanOrEqual(2);
    const drift = hosts
      .filter(({ src }) => !src.includes('ACC_TITLE_LINE_SLOT') && !/<SectionTitleRow\b/.test(src))
      .map(({ file }) => file)
      .filter((file) => !(file in PENDING_TITLE_SLOTS));
    expect(drift).toEqual([]);
    // A pending host that moved onto the owner leaves the list.
    const moved = Object.keys(PENDING_TITLE_SLOTS).filter((file) => {
      const host = hosts.find((h) => h.file === file);
      return !host || host.src.includes('ACC_TITLE_LINE_SLOT') || /<SectionTitleRow\b/.test(host.src);
    });
    expect(moved).toEqual([]);
  });

});

const SECTION_HEADER = readSource(join(ROOT, 'sdk/patterns/section-header/SectionHeader.tsx'));
