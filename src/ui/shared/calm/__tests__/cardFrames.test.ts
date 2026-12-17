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

// Guards "One frame per weight for cards, hover cards and menus" (consistent corner radius and paddings for elements of
// similar visual weight). Every in-page card takes the
// card frame (UI kit large corners, 16px on every side). Every float takes UI kit medium corners with its content 16px
// in: a hover card through its 16px padding, a menu through its 8px frame and its rows' 8px inset; rows inside a float take
// the UI kit menu row's 8px. `cn` joins classes without merging them, so a call site never adds padding or corners to a
// frame: the two classes would race in the stylesheet. Frames of another kind are listed by file with their reason, so
// the lists only shrink.
//
// Legacy cards and floats not yet restyled are listed in `PRE_PORT_*` by file: restyling a file drops it from the list,
// and the test fails on any new file that misses the frame.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACC_CARD, ACC_CARD_BUTTON, ACC_CARD_EDGE, ACC_CARD_FILL, ACC_CARD_INSET_FILL, ACC_CARD_SURFACE } from '../../card.ts';
import { ACC_FLOAT_SURFACE } from '../../elevation.ts';
import { ACC_FLOAT_ROW_SHAPE, ACC_HOVER_CARD } from '../hoverCard.tsx';
import { ACC_STATUS_CARD, ACC_STATUS_CELL, ACC_STATUS_ROOM } from '../../../../platform/shared/calm/StatusCard.tsx';
import { PRODUCT_ROOTS, REPO, SRC } from '../../../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../../../test/internalConfig.ts';

/** The command-center folder. */
const ROOT = SRC;
/** `src/`: the shell and the nav draw floats too. */
// SRC imported from test/sourceIndex.ts
const HOVER_OWNER = 'ui/shared/calm/hoverCard.tsx';
/** Where the app chooses a float's frame: the ADK pages and their shared parts, the nav, the shell. */
const APP_DIRS = ['archetypes', 'features', 'platform', 'ui/shared', 'ui/navigation-rail', 'app'];

function sources(dir: string | readonly string[] = PRODUCT_ROOTS): string[] {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return [single];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(single, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const appSources = () => APP_DIRS.flatMap((d) => sources(path.join(SRC, d))).map((f) => path.relative(SRC, f).split(path.sep).join('/'));
const readSrc = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');
const classes = (cls: string) => cls.split(/\s+/).filter(Boolean);
/** Padding on every side at once: what a card's frame sets. Side paddings (`pt-16`, `px-6`) are a layout's own. */
const pads = (cls: string) => classes(cls).filter((c) => /^p-/.test(c));
const corners = (cls: string) => classes(cls).filter((c) => /^rounded(?:-|$)/.test(c) && !/^rounded-[tblr]{1,2}-/.test(c));

/** String literals in every `cn(…)` whose text matches `surface`, plus the plain class strings that hold it. */
function classStrings(src: string, surface: RegExp): string[] {
  const out: string[] = [];
  const literal = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g;
  for (let i = src.indexOf('cn('); i >= 0; i = src.indexOf('cn(', i + 3)) {
    let depth = 0;
    let end = i + 2;
    for (; end < src.length; end++) {
      if (src[end] === '(') depth++;
      else if (src[end] === ')' && --depth === 0) break;
    }
    const call = src.slice(i, end + 1);
    if (surface.test(call)) out.push(...(call.match(literal) ?? []).map((s) => s.slice(1, -1)));
  }
  for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
    const s = m[1] ?? m[2];
    if (surface.test(s)) out.push(s);
  }
  return out;
}

const TONAL = /ACC_CARD_SURFACE|bg-ui-surface-dim/;
const FLOAT = /ACC_FLOAT_SURFACE\b|ACC_ELEVATION\.overlay|ACC_LEVEL\.float|ACC_HOVER_CARD\b/;

/** Tonal surfaces of another weight that pad every side in a frame of their own, by file, with the reason. Only shrinks. */
const OTHER_WEIGHT: Record<string, string> = {
  // Controls, not cards: the UI kit filled field and the instruction box keep the field's 8px shape.
  'ui/shared/SettingsFields.tsx': 'field',
  'features/playground/PlaygroundPanel.tsx': 'field',
  // The Inspector's instruction box, moved to the panels' one owner.
  'ui/shared/panel/PanelTextBox.tsx': 'field',
  // A compact block nested in the case panel (a tool call's arguments), one weight under a card: 12px padding.
};

/**
 * Legacy tonal boxes that pad every side in a frame of their own. Drop a
 * file here when it restyles to `ACC_CARD`, `SectionCard` or `ACC_CARD_INSET_FILL` blocks of another weight. Only
 * shrinks.
 */
const PRE_PORT_TONAL: Record<string, string> = {
  'features/inspector/InspectorView.tsx': 'inspector',
};
const allPrePortTonal: Record<string, string> = {
  ...PRE_PORT_TONAL,
  ...internalAllowlist<Record<string, string>>('cardFrames', 'PRE_PORT_TONAL', {}),
};

/** Floats of the panel weight (UI kit large-max, 24px), by file. Only shrinks. */
const PANEL_FLOATS: Record<string, string> = {
  'features/ask/CommandBar.tsx': 'panel',
};

/** Floats in a corner of their own from before the port (the canvas settings popover's 20px). Only shrinks. */
const PRE_PORT_FLOATS: Record<string, string> = {
};

/** Prompt inputs keep the UI kit prompt input's pill, the one `!rounded-` the app sets on a UI kit component. */
const PROMPT_INPUTS: Record<string, string> = {
  'ui/shared/composer.ts': 'prompt input',
};

/** `!rounded-` overrides on a UI kit menu from before the port; the gear's and the add menu's lanes drop them. */
const PRE_PORT_OVERRIDES: Record<string, string> = {
  'features/playground/addMenu.tsx': 'playground',
  'app/SettingsMenu.tsx': 'gear',
};

describe('the card frame', () => {
  it('is the card corner token and 16px on every side, for the card anatomy and the status card alike', () => {
    for (const frame of [ACC_CARD, ACC_STATUS_CARD]) {
      expect(corners(frame)).toEqual(['rounded-card']);
      expect(pads(frame)).toEqual(['p-4']);
    }
  });

  it('frames each Key metrics status as its own card: the corners and the 16px, then an 8px room (`[kpi cards]`)', () => {
    expect(corners(ACC_STATUS_CELL)).toEqual(['rounded-card']);
    expect(pads(ACC_STATUS_CELL)).toEqual(['p-4']);
    // The room inside the frame, as `SectionCard`'s: the text sits 24px in, matching Home's section cards.
    expect(pads(ACC_STATUS_ROOM)).toEqual(['p-2']);
    expect(corners(ACC_STATUS_ROOM)).toEqual([]);
  });

  it('is the frame of every tonal card that pads its sides, except surfaces of another weight', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const f of sources().map(rel)) {
      if (f in OTHER_WEIGHT || f in allPrePortTonal) continue;
      for (const s of classStrings(read(f), TONAL)) {
        const c = corners(s);
        if (!pads(s).length || !c.length || c.includes('rounded-full')) continue;
        checked++;
        if (c.join() !== 'rounded-card' || pads(s).join() !== 'p-4') offenders.push(`${f}: ${s}`);
      }
    }
    // The population: at least the cards the ported frames draw outside this list (the case editor's blocks and such).
    expect(checked).toBeGreaterThanOrEqual(1);
    expect(offenders).toEqual([]);
    for (const f of Object.keys(OTHER_WEIGHT)) expect(fs.existsSync(path.join(ROOT, f)), `${f}: drop it from OTHER_WEIGHT`).toBe(true);
    // A file restyled (or gone) leaves the pre-port list, so it never hides a new offender.
    const hasInternal = fs.existsSync(path.join(ROOT, '_internal'));
    for (const f of Object.keys(allPrePortTonal)) {
      if (!hasInternal && f.startsWith('_internal/')) continue;
      const stale = !fs.existsSync(path.join(ROOT, f)) || !classStrings(read(f), TONAL).some((s) => pads(s).length && corners(s).length && !corners(s).includes('rounded-full') && (corners(s).join() !== 'rounded-card' || pads(s).join() !== 'p-4'));
      expect(stale, `${f}: drop it from PRE_PORT_TONAL`).toBe(false);
    }
  });
});

/**
 * The in-page card surface (`ACC_CARD_SURFACE`, or its hand-built spelling: surface-bright with the card edge ring) with
 * a corner of another step or side paddings beside the card corner. Tonal frames of
 * another weight, by file with the reason. Only shrinks.
 */
// Checks the frame in every spelling: the surface or the whole card constant (`ACC_CARD`, also inside a
// `cn(…)`), the hand-built edge with the surface in either order, and a frame drawn with the surface fill alone.
const CARD_SURFACE =
  /\bACC_CARD_SURFACE\b|\bACC_CARD\b(?!_)|bg-ui-surface-bright[^'"`]*ring-\[color:var\(--acc-card-edge\)\]|ring-\[color:var\(--acc-card-edge\)\][^'"`]*bg-ui-surface-bright|\bbg-ui-surface-bright\b(?=[^'"`]*\brounded-(?!full\b))|\brounded-(?!full\b)[\w[\]-]+\b(?=[^'"`]*\bbg-ui-surface-bright\b)/;
const CARD_SURFACE_OTHER_WEIGHT: Record<string, string> = {
  // The surface fill on objects of another weight: a code block, a chip, a panel.
  'ui/shared/GetCodeSnippet.tsx': 'code block',
  'platform/fleet/GoogleAccessControls.tsx': 'access chip (rounded-small pill)',
  'ui/shared/SettingsPanel.tsx': 'settings panel (panel weight)',
};
const allCardSurfaceOtherWeight: Record<string, string> = {
  ...CARD_SURFACE_OTHER_WEIGHT,
  ...internalAllowlist<Record<string, string>>('cardFrames', 'CARD_SURFACE_OTHER_WEIGHT', {}),
};
/**
 * Frames drawn with the surface fill alone and a corner of their own.
 * Remaining files wait here; the list only shrinks (a file restyled leaves it).
 */
const SURFACE_FILL_PENDING: Record<string, string> = {
  'features/activity/ActivityParts.tsx': 'activity list card: rounded-large p-4',
};
const allSurfaceFillPending: Record<string, string> = {
  ...SURFACE_FILL_PENDING,
  ...internalAllowlist<Record<string, string>>('cardFrames', 'SURFACE_FILL_PENDING', {}),
};
/** Side paddings, and an all-round padding other than the frame's 16px (`p-3`), beside the card corner. */
const sidePads = (cls: string) => classes(cls).filter((c) => /^(?:px|py|pt|pb|ps|pe)-/.test(c) || (/^p-/.test(c) && c !== 'p-4'));

/** Every class string that holds the card surface: plain literals and the literals of a `cn(…)` that names it. */
function cardSurfaceStrings(src: string): string[] {
  const out = classStrings(src, CARD_SURFACE).filter((s) => !/^\s*$/.test(s));
  const literal = /'[^'\n]*'|"[^"\n]*"|`[^`]*`/g;
  for (let i = src.indexOf('cn('); i >= 0; i = src.indexOf('cn(', i + 3)) {
    let depth = 0;
    let end = i + 2;
    for (; end < src.length; end++) {
      if (src[end] === '(') depth++;
      else if (src[end] === ')' && --depth === 0) break;
    }
    const call = src.slice(i, end + 1);
    // The whole call's classes at once: the surface and a corner can sit in different literals.
    if (CARD_SURFACE.test(call)) out.push((call.match(literal) ?? []).map((x) => x.slice(1, -1)).join(' '));
  }
  for (const m of src.matchAll(/`([^`]*)`|'([^'\n]*)'|"([^"\n]*)"/g)) {
    const text = m[1] ?? m[2] ?? m[3] ?? '';
    if (CARD_SURFACE.test(text)) out.push(text);
  }
  return out;
}

describe('the in-page card surface (guard G1)', () => {
  it('takes only the card corner, and no side paddings beside it, wherever it is drawn', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const f of sources().map(rel)) {
      if (f in allCardSurfaceOtherWeight || f in allPrePortTonal || f in OTHER_WEIGHT || f in allSurfaceFillPending) continue;
      for (const s of cardSurfaceStrings(read(f))) {
        // A layer that takes its host's corner (`rounded-[inherit]`) is no frame of its own.
        const c = corners(s).filter((x) => x !== 'rounded-full' && x !== 'rounded-[inherit]');
        if (!c.length && !sidePads(s).length) continue;
        checked++;
        if (c.some((x) => x !== 'rounded-card')) offenders.push(`${f}: corner ${c.join(' ')} in "${s}"`);
        else if (c.includes('rounded-card') && sidePads(s).length) offenders.push(`${f}: side padding ${sidePads(s).join(' ')} in "${s}"`);
      }
    }
    // The population: the traces histogram, the trajectory states, the card stack, the status cells and more.
    expect(checked).toBeGreaterThanOrEqual(5);
    expect(offenders).toEqual([]);
    const hasInternal = fs.existsSync(path.join(ROOT, '_internal'));
    for (const f of Object.keys(allCardSurfaceOtherWeight)) {
      if (!hasInternal && f.startsWith('_internal/')) continue;
      expect(fs.existsSync(path.join(ROOT, f)), `${f}: drop it from CARD_SURFACE_OTHER_WEIGHT`).toBe(true);
    }
    // A pending file that no longer draws the drift leaves the list, so it never hides a new offender.
    for (const f of Object.keys(allSurfaceFillPending)) {
      if (!hasInternal && f.startsWith('_internal/')) continue;
      const still = fs.existsSync(path.join(ROOT, f)) && cardSurfaceStrings(read(f)).some((s) => corners(s).some((x) => x !== 'rounded-full' && x !== 'rounded-card' && x !== 'rounded-[inherit]'));
      expect(still, `${f}: drop it from SURFACE_FILL_PENDING`).toBe(true);
    }
  });

  it('catches the drift it guards: a 16px corner, side paddings, and the hand-built edge', () => {
    const flag = (src: string) =>
      cardSurfaceStrings(src).some((s) => {
        const c = corners(s).filter((x) => x !== 'rounded-full');
        return c.some((x) => x !== 'rounded-card') || (c.includes('rounded-card') && sidePads(s).length > 0);
      });
    expect(flag("className={cn(ACC_CARD_SURFACE, 'flex flex-col gap-2 rounded-large px-4 pb-3 pt-3.5')}")).toBe(true);
    expect(flag("const CARD = 'flex flex-col rounded-large bg-ui-surface-bright ring-1 ring-inset ring-[color:var(--acc-card-edge)]';")).toBe(true);
    expect(flag("className={cn(ACC_CARD_SURFACE, 'rounded-card px-4 py-3')}")).toBe(true);
    expect(flag('const CARD = `${ACC_CARD_SURFACE} flex flex-col rounded-card`;')).toBe(false);
    expect(flag("className={ACC_CARD}")).toBe(false);
    // Additional spellings: ACC_CARD overrides, reversed edge order, and bare surface-bright frames.
    expect(flag("className={cn(ACC_CARD, 'rounded-large px-4 pb-3')}")).toBe(true);
    expect(flag("const CARD = 'ring-1 ring-inset ring-[color:var(--acc-card-edge)] bg-ui-surface-bright rounded-large';")).toBe(true);
    expect(flag("const CARD = 'bg-ui-surface-bright rounded-large p-3';")).toBe(true);
    expect(flag("className={cn(ACC_CARD_SURFACE, 'rounded-card p-3')}")).toBe(true);
    expect(flag("className={cn(ACC_CARD, 'flex-1')}")).toBe(false);
  });
});

describe('the float frame', () => {
  it('is UI kit medium corners on every menu and hover card: the UI kit menu draws it, the hover card frame too', () => {
    const menu = readSrc('ui/menu/Menu.tsx');
    expect(menu.match(/'px-2 rounded-medium'/g)).toHaveLength(2);
    expect(menu).not.toMatch(/px-2 rounded-large/);
    expect(corners(ACC_HOVER_CARD)).toEqual(['rounded-medium']);
    expect(pads(ACC_HOVER_CARD)).toEqual(['p-4']);
    expect(ACC_HOVER_CARD).toContain(ACC_FLOAT_SURFACE);
  });

  it('is never overridden on a UI kit component: no `!rounded-` in the app outside the prompt inputs', () => {
    const offenders = appSources()
      .filter((f) => !(f in PROMPT_INPUTS) && !(f in PRE_PORT_OVERRIDES))
      .flatMap((f) => (readSrc(f).match(/!rounded-[\w[\]-]+/g) ?? []).map((c) => `${f}: ${c}`));
    expect(offenders).toEqual([]);
  });

  it('is the corner of every float surface the app draws, except the panel-weight floats', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const f of appSources()) {
      if (f in PANEL_FLOATS || f in PRE_PORT_FLOATS) continue;
      for (const s of classStrings(readSrc(f), FLOAT)) {
        const c = corners(s);
        if (!c.length) continue;
        checked++;
        if (c.some((x) => x !== 'rounded-medium' && x !== 'rounded-full')) offenders.push(`${f}: ${s}`);
      }
    }
    // The population: at least the hover card frame and the status card's lifted ghost.
    expect(checked).toBeGreaterThanOrEqual(2);
    expect(offenders).toEqual([]);
  });

  it('gives rows inside a float the UI kit menu row’s 8px, never a page row’s 12px', () => {
    expect(ACC_FLOAT_ROW_SHAPE).toBe('rounded-small');
    // The menu row: the UI kit `small` token, 8px.
    expect(readSrc('ui/menu/MenuItem.tsx')).toMatch(/fullWidth \? 'rounded-none' : 'rounded-small'/);
  });

  it('is the surface of every hover card, the mini chart card and the map’s agent card included', () => {
    const hosts = sources()
      .map(rel)
      .filter((f) => /<HoverFloat\b/.test(read(f)));
    // The population: AccHoverCard's owner; each lane's hover cards join it as they port.
    expect(hosts).toContain(HOVER_OWNER);
    const offenders = hosts.filter((f) => f !== HOVER_OWNER && (/\bACC_FLOAT_SURFACE\b/.test(read(f)) || !/\bACC_HOVER_CARD\b/.test(read(f))));
    expect(offenders).toEqual([]);
  });
});

describe('every frame', () => {
  it('takes no padding or corners at a call site, and the old 12px top and bottom stay off float surfaces', () => {
    const overrides: string[] = [];
    const oldFrame: string[] = [];
    for (const f of sources().map(rel)) {
      const src = read(f);
      for (const m of src.matchAll(/cn\(\s*(ACC_CARD|ACC_STATUS_CARD|METRIC_CARD|ACC_HOVER_CARD)\s*,\s*'([^']*)'/g)) {
        if (pads(m[2]).length || corners(m[2]).length) overrides.push(`${f}: ${m[1]} + ${m[2]}`);
      }
      for (const line of src.split('\n')) if (/ACC_FLOAT_SURFACE|ACC_HOVER_CARD/.test(line) && /\bpy-3\b/.test(line)) oldFrame.push(f);
    }
    expect(overrides).toEqual([]);
    expect(oldFrame).toEqual([]);
  });
});

// ---- Merged from cardSurface.test.ts: surface-bright with inset hairline ring, never own border ----

const HAIRLINES: Record<string, number> = {
  'platform/shared/PillSelect.tsx': 1,
  'platform/shared/InlineSearch.tsx': 1,
  'platform/shared/HeaderSearch.tsx': 1,
  'features/inspector/graph/GraphTab.tsx': 1,
  'ui/shared/GetCodeSnippet.tsx': 1,
};
const allHairlines: Record<string, number> = {
  ...HAIRLINES,
  ...internalAllowlist<Record<string, number>>('cardFrames', 'HAIRLINES', {}),
};

const SURFACE_STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const surfaceTokens = (s: string) => s.slice(1, -1).split(/\s+/).filter(Boolean);
const isFullBorder = (t: string) => {
  const parts = t.split(':');
  return parts[parts.length - 1] === 'border' && !parts.slice(0, -1).some((v) => v === 'after' || v === 'before');
};
const isRounded = (t: string) => /^(?:[\w-]+:)*!?rounded(?:-|$)/.test(t);
const readNoComments = (file: string) =>
  fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

function cnCalls(src: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of src.matchAll(/\bcn\(/g)) {
    let depth = 1;
    let i = m.index! + m[0].length;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        const close = src.indexOf(ch, i + 1);
        i = close < 0 ? src.length : close + 1;
        continue;
      }
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      i++;
    }
    spans.push([m.index!, i]);
  }
  return spans;
}

function borderedBoxes(src: string): number {
  const calls = cnCalls(src);
  const seen = new Set<string>();
  for (const m of src.matchAll(SURFACE_STRING)) {
    if (!surfaceTokens(m[0]).some(isFullBorder)) continue;
    const call = calls.find(([start, end]) => m.index! > start && m.index! < end);
    const cls = call ? (src.slice(call[0], call[1]).match(SURFACE_STRING) ?? []).flatMap(surfaceTokens) : surfaceTokens(m[0]);
    if (!cls.some(isRounded) || cls.includes('border-transparent')) continue;
    seen.add(call ? `cn@${call[0]}` : `str@${m.index}`);
  }
  return seen.size;
}

describe('cards: surface-bright with one inside edge, never a border of their own', () => {
  it('draws the card surface as surface-bright with the inset hairline ring, no border and no shadow', () => {
    expect(ACC_CARD_EDGE.split(' ')).toEqual(['ring-1', 'ring-inset', 'ring-[color:var(--acc-card-edge)]']);
    const css = fs.readFileSync(path.join(REPO, 'index.css'), 'utf8');
    const decl = (selector: string) => css.match(new RegExp(`^${selector.replace('.', '\\.')} \\{\\s*--acc-card-edge: ([^;]+);`, 'm'))?.[1];
    expect(decl(':root')).toBe('color-mix(in srgb, var(--sys-color-on-surface-low) 75%, transparent)');
    expect(decl(':root.dark')).toBe('color-mix(in srgb, var(--sys-color-on-surface-low) 50%, transparent)');
    expect(ACC_CARD_SURFACE.split(' ')).toEqual(['bg-ui-surface-bright', ...ACC_CARD_EDGE.split(' ')]);
    expect(ACC_CARD_SURFACE).not.toMatch(/(^|\s)(border|shadow-)/);
    expect(ACC_CARD_FILL).toBe('var(--sys-color-surface-bright)');
    expect(ACC_CARD_INSET_FILL).toBe('bg-ui-surface-dim');
    expect(ACC_CARD_BUTTON.className.split(' ')).toEqual(expect.arrayContaining(['!bg-transparent', 'border', 'border-ui-on-surface-low']));
  });

  it('keeps hairlines to controls, marks and code blocks', () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(100);
    const found: Record<string, number> = {};
    let cards = 0;
    for (const file of files) {
      const src = readNoComments(file);
      const n = borderedBoxes(src);
      if (n) found[path.relative(ROOT, file)] = n;
      if (/\bACC_CARD(?:_SURFACE)?\b/.test(src)) cards++;
    }
    const unexpected = Object.entries(found).filter(([file, n]) => n > (allHairlines[file] ?? 0));
    expect(unexpected, 'a card draws a border: use ACC_CARD_SURFACE').toEqual([]);
    const hasInternal = fs.existsSync(path.join(ROOT, '_internal'));
    for (const [file, n] of Object.entries(allHairlines)) {
      if (!hasInternal && file.startsWith('_internal/')) continue;
      expect(found[file] ?? 0, `${file}: update HAIRLINES`).toBe(n);
    }
    expect(cards).toBeGreaterThanOrEqual(8);
  });
});
