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

// Guards ../AGENTS.md "Folding and unfolding a section: content fades, never travels" (user call
// 2026-10-09). A fold may animate the container's height and the content's opacity; it may not
// move the content. A rise on entry plays back as a slide away from the closing edge on exit.
// Scans every source under src/components for:
//   - a motion state object (no nested braces) that sets `height: 0` / `height: 'auto'` and also
//     a vertical offset (`y`, `translateY`);
//   - a class string that collapses (`max-h-0`, `grid-rows-[0fr]`) and also translates on y.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UI_KIT_ROOTS, SRC } from '../../../test/sourceIndex.ts';
import { RETIRED_LOCAL_STORAGE_KEYS } from '../../platform/core/storageMigration.ts';

const ROOT = SRC;

const sources = (dir: string | readonly string[]): string[] => {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return /\.tsx?$/.test(single) ? [single] : [];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(single, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
};

const HEIGHT = /\bheight:\s*(0\b|'auto'|"auto")/;
const TRAVEL = /\b(y|translateY):\s*['"]?-?[1-9]/;
const CLASS_FOLD = /['"`][^'"`]*\b(max-h-0|grid-rows-\[0fr\])[^'"`]*['"`]/g;
const CLASS_TRAVEL = /(^|\s)-?translate-y-(?!0\b)/;

export const foldTravel = (source: string): string[] => {
  const hits: string[] = [];
  const line = (i: number) => source.slice(0, i).split('\n').length;
  for (const m of source.matchAll(/\{[^{}]{0,400}\}/g)) {
    if (HEIGHT.test(m[0]) && TRAVEL.test(m[0])) hits.push(`${line(m.index!)}: ${m[0].replace(/\s+/g, ' ')}`);
  }
  for (const m of source.matchAll(CLASS_FOLD)) {
    if (CLASS_TRAVEL.test(m[0])) hits.push(`${line(m.index!)}: ${m[0]}`);
  }
  return hits;
};

describe('folds fade their content and never move it', () => {
  it('catches a fold that rises or slides', () => {
    expect(foldTravel("exit={{ opacity: 0, y: -12, height: 0 }}")).toHaveLength(1);
    expect(foldTravel("const CLOSED = { height: 0, opacity: 0, y: 20 };")).toHaveLength(1);
    expect(foldTravel("'max-h-0 opacity-0 -translate-y-1 group-hover:max-h-5'")).toHaveLength(1);
    expect(foldTravel("exit={{ opacity: 0, height: 0 }}")).toHaveLength(0);
  });

  it('no component folds with vertical travel', () => {
    const files = sources(UI_KIT_ROOTS);
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.flatMap((f) =>
      foldTravel(fs.readFileSync(f, 'utf8')).map((hit) => `${path.relative(ROOT, f)}:${hit}`),
    );
    expect(offenders).toEqual([]);
  });

  it('every collapsible section owner animates container height via useAccReveal + AnimatePresence + AccDisclosureChevron', () => {
    const ccRoot = SRC;
    const owners = [
      'platform/shared/PageSection.tsx',
      'ui/shared/SettingsFields.tsx',
      'features/fleet/HomeGroups.tsx',
    ];
    for (const rel of owners) {
      const src = fs.readFileSync(path.join(ccRoot, rel), 'utf8');
      expect(src, `${rel}: useReveal`).toMatch(/\buseReveal\s*\(/);
      expect(src, `${rel}: AnimatePresence`).toMatch(/<AnimatePresence\b[^>]*\binitial=\{false\}/);
      expect(src, `${rel}: DisclosureChevron`).toMatch(/<DisclosureChevron\b/);
      expect(src, `${rel}: no static expand_more/expand_less swap`).not.toMatch(/['"]expand_(?:more|less)['"]/);
    }
    const homeGroups = fs.readFileSync(path.join(ccRoot, 'features/fleet/HomeGroups.tsx'), 'utf8');
    expect(homeGroups).toContain('ACC_SECTION_BODY');
    expect(homeGroups).toContain('HOME_GROUP_FOLD_REST');
  });

  it('every page scroller keeps the scrollbar gutter, so a fold moves the page only vertically', () => {
    // Folding a Home section (Agents included) must not shift the page sideways (`rules/fold-motion.md`). With classic scrollbars the
    // bar came or went as the page stopped or started overflowing, and the centered column jumped half its width.
    const calm = fs.readFileSync(path.join(SRC, 'ui/shared/calm/calm.ts'), 'utf8');
    expect(calm).toMatch(/export const ACC_PAGE_SCROLLER = '[^']*\[scrollbar-gutter:stable\][^']*';/);
    const scrollers = sources(SRC).flatMap((f) => {
      const src = fs.readFileSync(f, 'utf8');
      return [...src.matchAll(/<div\b[^>]*\bdata-acc-zoom-scroller\b[^>]*>/g)].map((m) => ({ file: path.relative(SRC, f), tag: m[0] }));
    });
    // Each page draws its scroller through the SDK owner `PageScroller` (sdk/patterns/page-scroller), whose one tag
    // carries the mark and the classes; a page that renders `<PageScroller>` passes no className (its props omit it).
    // So the owner is the only file that writes the mark on a div.
    expect(scrollers.map((s) => s.file)).toEqual(['sdk/patterns/page-scroller/PageScroller.tsx']);
    for (const { file, tag } of scrollers) expect(tag, file).toContain('className={ACC_PAGE_SCROLLER}');
    expect(fs.readFileSync(path.join(SRC, 'platform/shared/PageFrame.tsx'), 'utf8')).toMatch(/<PageScroller>/);
    expect(fs.readFileSync(path.join(SRC, 'features/home/UnifiedHome.tsx'), 'utf8')).toMatch(/<PageScroller\b/);
  });

  it('Manager Home section drag reorder auto-collapses all sections while dragging and re-expands on drop', () => {
    const ccRoot = SRC;
    const stackSrc = fs.readFileSync(path.join(ccRoot, 'features/fleet/home/HomeGroupStack.tsx'), 'utf8');
    const groupSrc = fs.readFileSync(path.join(ccRoot, 'features/fleet/HomeGroups.tsx'), 'utf8');
    expect(stackSrc).toMatch(/\bheld=\{/);
    expect(stackSrc).toContain('data-home-group-fade');
    expect(stackSrc).toContain('ACC_STATUS_CELL_LIFTED');
    expect(stackSrc).toMatch(/\bpinHeader\b/);
    expect(groupSrc).toMatch(/held\s*\?\s*\{\s*display:\s*['"]none['"]\s*\}/);
    expect(groupSrc).toContain('ACC_ACCORDION');

  });

  it('every view folds and reorders its sections through the one stack on the plain main canvas (`[home fold and reorder]`, 2026-12-09)', () => {
    // Requirements doc 2026-12-04 (R3.2a, R3.2b, R3.2e, R7d) + 2026-12-09 canvas unification: every view's content
    // (Builder, Manager, custom, pinned) sits directly on Home's `bg-ui-surface` main canvas below the underline view
    // tabs with no wave band or per-section ground special case.
    const canvas = fs.readFileSync(path.join(SRC, 'features/views/ViewCanvas.tsx'), 'utf8');
    expect(canvas).toMatch(/<HomeGroupStack\b[^>]*\bviewId=\{viewId\}[^>]*\brail\b/);
    const home = fs.readFileSync(path.join(SRC, 'features/home/UnifiedHome.tsx'), 'utf8');
    expect(home).toMatch(/<ViewCanvas\b/);
    expect(home).not.toMatch(/<WaveBand\b|acc-home-view-band/);
    // No second stack and no fixed Home copy beside the owner.
    expect(home).not.toMatch(/<HomeGroup\b/);
    for (const retired of ['features/home/GenerativeHome.tsx', 'features/views/ViewSectionStack.tsx', 'features/views/ComposableViewCanvas.tsx']) {
      expect(fs.existsSync(path.join(SRC, retired)), retired).toBe(false);
    }
    const stack = fs.readFileSync(path.join(SRC, 'features/fleet/home/HomeGroupStack.tsx'), 'utf8');
    expect(stack).toMatch(/onToggleFold=\{toggleFold\}/);
    // Home owns the single full-bleed wave band for every view; ViewCanvas attaches no nested ground to any section.
    expect(canvas).not.toMatch(/bandSectionOf|AGENTS_BAND_ID|BandHostContext|data-view-band-host|\bband=\{band\}/);
    expect(stack).not.toMatch(/HomeGroupBand|<WaveBand\b|BandHostContext|\bband=\{/);
    expect(stack).toMatch(/useViewFolded\(viewId\)/);
    expect(stack).toMatch(/useViewOrder\(viewId, defaultIds\)/);
    // Each view keeps its own layout; legacy `acc.managerHome.*` keys migrate once into `acc.views.layout.fleet.*`, and Builder Home's retired keys stay retired.
    const layout = fs.readFileSync(path.join(SRC, 'platform/views/viewLayoutStore.ts'), 'utf8');
    expect(layout).toMatch(/acc\.views\.layout\.\$\{viewId\}/);
    const migration = fs.readFileSync(path.join(SRC, 'platform/core/storageMigration.ts'), 'utf8');
    expect(migration).toContain("'acc.managerHome.order'");
    expect(migration).toContain("'acc.views.layout.fleet.order'");
    const stores = fs.readFileSync(path.join(SRC, 'platform/fleet/homeGroupStores.ts'), 'utf8');
    expect(`${stores}\n${layout}`).not.toMatch(/acc\.builderHome\./);
    expect(RETIRED_LOCAL_STORAGE_KEYS).toEqual(
      expect.arrayContaining(['acc.builderHome.order', 'acc.builderHome.folded', 'acc.builderHome.hidden']),
    );
  });
});
