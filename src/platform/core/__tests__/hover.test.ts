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

/**
 * Guard: hover highlights the container, never underlines. On the ADK pages whatever acts paints
 * the state layer over its whole row or item (`shared/accHoverInk.ts`); nothing underlines on hover or focus, the
 * text inside an interactive container keeps its ink, and a table row that acts keeps `DataTableRow`'s hover layer
 * while one that does nothing turns it off. The shared pieces outside `adk/` have their own guard
 * (`__tests__/accHover.test.ts`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ADK_ROOTS, REPO, SRC, UI_KIT_ROOTS, readSource, sourceFiles } from '../../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../../test/internalConfig.ts';

vi.setConfig({ testTimeout: 30_000 });

const ADK = SRC;

const sources = (dir: string | readonly string[]): string[] => {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return /\.tsx?$/.test(single) ? [single] : [];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(single, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
};

/** The source without comments, so a note that names a class doesn't count as a use. */
const read = (file: string) =>
  fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

/** An underline that a state turns on: `hover:underline`, `group-hover/ink:underline`, `focus-visible:underline`. */
const STATE_UNDERLINE = /[\w\-\]/)]:underline\b/g;
/** The retired hover-in-ink owners. */
const INK_OWNERS = /\b(?:ACC_INK_GROUP|ACC_INK_HOVER|ACC_TITLE_HOVER)\b/g;
/** Text that changes ink because its parent group is hovered: a second hover treatment inside an interactive container. */
const GROUP_INK = /\bgroup-hover(?:\/[\w-]+)?:!?text-ui-on-surface\b/g;
/**
 * A sortable table header is the one exception to the state layer: it has none, so ink is its cue,
 * and the header cell's hover turns its filter's funnel full ink, the label's and the sort arrow's. Every header icon, the fleet tables' funnel included, takes that ink from
 * the shared owner (`shared/table/accHeadIcons.ts`, counted by `__tests__/accHover.test.ts`), so no ADK file carries
 * one. Counted exactly, so a group ink change in a listed file, or an entry going stale, fails.
 */
const HEADER_INK: Readonly<Record<string, number>> = {};

/** Each `<DataTableRow ...>` opening tag, read with brace depth so an `onClick={() => …}` doesn't end it early. */
function rowTags(src: string): string[] {
  const tags: string[] = [];
  for (const m of src.matchAll(/<DataTableRow\b/g)) {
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

describe('ADK hover', () => {
  const files = sources(ADK_ROOTS);
  const rel = (file: string) => path.relative(ADK, file);

  it('never underlines on hover or focus', () => {
    expect(files.length).toBeGreaterThan(40);
    const found = files.flatMap((f) => {
      const n = read(f).match(STATE_UNDERLINE)?.length ?? 0;
      return n ? [`${rel(f)}: ${n}`] : [];
    });
    expect(found).toEqual([]);
  });

  it('uses no hover-in-ink owner and no group ink change inside an interactive container', () => {
    const found = files.flatMap((f) => {
      const src = read(f);
      const group = (src.match(GROUP_INK)?.length ?? 0) - (HEADER_INK[rel(f)] ?? 0);
      const n = (src.match(INK_OWNERS)?.length ?? 0) + Math.abs(group);
      return n ? [`${rel(f)}: ${n}`] : [];
    });
    expect(found).toEqual([]);
  });

  it('a table row that acts keeps its hover layer; one that does nothing turns it off', () => {
    const wrong: string[] = [];
    for (const file of files) {
      for (const tag of rowTags(read(file))) {
        const acts = /\bonClick=|\bonKeyDown=|\brole="(?:link|button)"/.test(tag);
        const off = /hoverLayer=\{false\}/.test(tag);
        if (acts === off) wrong.push(`${rel(file)}: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('draws row highlights in ACC_ROW_SHAPE, never a plain 12px radius beside a state layer', () => {
    const SHARED = path.join(SRC, 'ui/shared');
    // Legacy files outside scope; all other files must take ACC_ROW_SHAPE.
    const PRE_PORT_ROW_SHAPE = new Set([
      'platform/shared/SubTabs.tsx',
      'features/agent/overview/ring/RingStageBlocks.tsx',
    ]);
    const allPrePortRowShape = new Set([
      ...PRE_PORT_ROW_SHAPE,
      ...internalAllowlist<string[]>('hover', 'PRE_PORT_ROW_SHAPE', []),
    ]);
    const found = [...files, ...sources(SHARED)].flatMap((f) => {
      const relPath = path.relative(ADK, f).split(path.sep).join('/');
      if (allPrePortRowShape.has(relPath)) return [];
      return read(f)
        .split('\n')
        .filter((line) => /rounded-\[12px\]/.test(line) && /HOVER_LAYER|ROW_HOVER|STATE_LAYER|state-hover/.test(line))
        .map((line) => `${relPath}: ${line.trim().slice(0, 80)}`);
    });
    expect(found).toEqual([]);
  });

  it('a hand-built table row that acts takes the cell-painted highlight, not a square fill on the <tr>', () => {
    const found = files.flatMap((f) =>
      (read(f).match(/<tr\b[^>]*>/g) ?? [])
        .filter((tag) => /hover:bg-ui-state-hover|group-hover\/[\w-]+:bg-ui-state-hover|bg-ui-(?:surface-dim|accent-container)/.test(tag))
        .map((tag) => `${rel(f)}: ${tag.slice(0, 80)}`),
    );
    expect(found).toEqual([]);
  });
});

describe('shared UI hover (`ui/shared`)', () => {
  const sharedDir = path.join(SRC, 'ui/shared');
  const sharedFiles = sources(sharedDir);
  const relShared = (file: string) => path.relative(sharedDir, file);
  const SHARED_HEADER_INK: Readonly<Record<string, number>> = { [path.join('table', 'headIcons.ts')]: 1 };

  it('never underlines on hover or focus', () => {
    expect(sharedFiles.length).toBeGreaterThan(40);
    const found = sharedFiles.flatMap((f) => {
      const n = read(f).match(STATE_UNDERLINE)?.length ?? 0;
      return n ? [`${relShared(f)}: ${n}`] : [];
    });
    expect(found).toEqual([]);
  });

  it('uses no hover-in-ink owner and no group ink change inside an interactive container', () => {
    const found = sharedFiles.flatMap((f) => {
      const src = read(f);
      const group = (src.match(GROUP_INK)?.length ?? 0) - (SHARED_HEADER_INK[relShared(f)] ?? 0);
      const n = (src.match(INK_OWNERS)?.length ?? 0) + Math.abs(group);
      return n ? [`${relShared(f)}: ${n}`] : [];
    });
    expect(found).toEqual([]);
  });

  it('a table row that acts keeps its hover layer; one that does nothing turns it off', () => {
    const wrong: string[] = [];
    for (const file of sharedFiles) {
      for (const tag of rowTags(read(file))) {
        const acts = /\bonClick=|\bonKeyDown=|\brole="(?:link|button)"/.test(tag);
        const off = /hoverLayer=\{false\}/.test(tag);
        if (acts === off) wrong.push(`${relShared(file)}: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('state layer position', () => {
  const css = readSource(path.join(REPO, 'index.css'));
  const ruleBody = (selector: string): string | undefined => {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const bodies: string[] = [];
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].trim() === selector) bodies.push(m[2]);
    }
    expect(bodies.length, `rules with selector ${selector}`).toBeLessThanOrEqual(1);
    return bodies[0];
  };
  const OWNER = '.ui-state-layer:where(:not(.absolute):not(.fixed):not(.sticky))';
  const SELF_PLACED = ['src/features/inspector/graph/GraphTab.tsx'];

  it('the owner positions every element that takes the class (specificity stays one class)', () => {
    const body = ruleBody(OWNER);
    expect(body, `index.css needs a rule for ${OWNER}`).toBeDefined();
    expect(body).toMatch(/(^|[;\s])position:\s*relative\s*;?/);
  });

  it('keeps the ::after contract the owner relies on: absolute, inset 0', () => {
    const body = ruleBody('.ui-state-layer::after');
    expect(body).toBeDefined();
    expect(body).toMatch(/position:\s*absolute\s*;/);
    expect(body).toMatch(/inset:\s*0\s*;/);
  });

  it('only the frozen exceptions place themselves (absolute, fixed or sticky next to the class)', () => {
    const found = new Set<string>();
    const literal = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
    for (const file of sourceFiles(UI_KIT_ROOTS)) {
      if (!file.path.endsWith('.tsx')) continue;
      for (const m of file.text.matchAll(literal)) {
        const tokens = m[2].split(/\s+/);
        if (tokens.includes('ui-state-layer') && tokens.some((t) => ['absolute', 'fixed', 'sticky'].includes(t))) {
          found.add(file.path);
        }
      }
    }
    expect([...found].sort()).toEqual(SELF_PLACED);
  });
});

describe('trace view hover ink and text actions', () => {
  const DIR = path.join(SRC, 'features/traces/trajectory');
  const stripComments = (src: string) =>
    src.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str?: string) => str ?? '');
  const trajCode = (name: string) => stripComments(fs.readFileSync(path.join(DIR, name), 'utf8'));
  const trajFiles = fs.readdirSync(DIR).filter((n) => /\.tsx?$/.test(n));
  const RAW_PILL = /(['"`])(?:(?!\1).)*\brounded-full\b(?:(?!\1).)*\bhover:bg-ui-state-hover\b(?:(?!\1).)*\1/g;
  const rawPills = (src: string) => (src.match(RAW_PILL) ?? []).filter((s) => !/\bsize-\d/.test(s)).length;
  const RAW_PILL_LEFT: Record<string, number> = { 'TrajectoryDetail.tsx': 1, 'TrajectoryBand.tsx': 1, 'TrajectoryView.tsx': 3 };

  it('keeps every tab label in its ink on hover', () => {
    expect(trajCode('TrajectoryDetail.tsx')).not.toMatch(/hover:text-ui-on-surface\b/);
  });

  it('turns no other ink to full on hover outside the known row chevron', () => {
    const inked = trajFiles.filter((n) => /hover:text-ui-on-surface\b/.test(trajCode(n)));
    expect(inked.filter((n) => n !== 'TrajectoryTree.tsx')).toEqual([]);
  });

  it('draws the run and tree text actions with the shared owner', () => {
    expect(rawPills(trajCode('TrajectoryRun.tsx'))).toBe(0);
    expect(rawPills(trajCode('TrajectoryTree.tsx'))).toBe(0);
    expect(trajCode('TrajectoryRun.tsx').match(/\bACC_TEXT_ACTION(?:_SMALL)?\b/g)?.length).toBeGreaterThanOrEqual(6);
    expect(trajCode('TrajectoryTree.tsx')).toMatch(/className=\{ACC_TEXT_ACTION\}/);
    expect(trajCode('TrajectoryDetail.tsx')).toMatch(/ACC_TEXT_ACTION_SMALL, 'mb-1\.5'/);
  });

  it('adds no hand-built text pill anywhere in the trace view', () => {
    expect(rawPills("className='body-small h-7 rounded-full px-2 hover:bg-ui-state-hover'")).toBe(1);
    for (const n of trajFiles) expect(rawPills(trajCode(n)), n).toBeLessThanOrEqual(RAW_PILL_LEFT[n] ?? 0);
  });
});
