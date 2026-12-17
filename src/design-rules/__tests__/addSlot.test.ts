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

// Dashed means "not added yet" (`[add slot]`, `rules/add-slot.md`; the designer, 2026-12-05, round 4: "Improve the CTA
// treatment of 'Add new section'. Remove the dashed outline there." and "For the new sections being added to the preview,
// use a dashed outline of the card content. I don't like the opacity treatment."; amended 2026-12-07: "Make this button
// a borderless button."). The page's add control is a borderless on-surface pill button with no fill or edge at rest;
// the dialog's add control is a full-width tonal row with no edge; the dashed edge belongs to what previews a thing not
// added yet, from one owner: the class `PREVIEW_EDGES` in `ui/shared/addSlot.ts`, which the card owner's CSS
// (`ui/index.css`, `[preview edge]`) draws under.
// This guard fails a dashed edge around a box anywhere else: a Tailwind `border-dashed` with an all-sides border, an
// `outline-dashed`, or a CSS or inline `border`/`outline` declaration that is dashed on every side; a dashed or edged add
// control; a preview drawn at reduced opacity (the retired ghost); and a container around a preview, where a host draws one.
// It also pins the page's control centred in the column with its ink centred inside it (the designer, 2026-12-06, round
// 5: "Put the add a new section button center-lined on the bottom."), and the add in place on every view: no lands-above
// path is left ("When a section is added, the section should be added on the bottom, where the add new section button
// is, instead of putting on the top.").
//
// Not edges, so not caught: a dashed rule on one side (`border-t border-dashed`, `border-left: 1px dashed`), which
// charts draw as a reference line or a guide, and SVG `stroke-dasharray` in a chart or an illustration.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, sourceFiles } from '../../../test/sourceIndex.ts';
import * as slot from '../../ui/shared/addSlot.ts';
import * as header from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { ACC_CARD_EDGE } from '../../ui/shared/card.ts';

const OWNER = 'ui/shared/addSlot.ts';
/** The card owner's CSS, where the preview edge is drawn, inside its one tagged block, under the owner's class only. */
const CSS = 'index.css';
const BLOCK = { open: '/* [preview edge]', close: '/* [/preview edge] */' };
const FIX = `draw a dashed edge only through the owner (${OWNER}: PREVIEW_EDGES, drawn in ${CSS} [preview edge]); an add control and real content never take one (rules/add-slot.md)`;

/** The retired preview frame's exports (follow-up 5 of 2026-12-05: "Do not put a container"): gone from the owner. */
const RETIRED = ['ADD_SLOT_FRAME', 'ADD_SLOT_FRAME_ROW', 'ADD_SLOT_BLEED_FRAME', 'ADD_SLOT_BLEED_ROW'] as const;
/** The retired ghost (round 4, word 3: "I don't like the opacity treatment"): gone from the section header pattern. */
const RETIRED_GHOST = ['SECTION_GHOST', 'SECTION_GHOST_OPACITY'] as const;

/**
 * Dashed edges drawn before this guard, per file (a frozen baseline that may only shrink). The agent panel's available
 * connection (an extension the agent could connect, not connected yet) means "not there yet" too; it moves onto the
 * owner's edge, or drops its dashes, at its next change.
 */
const KNOWN: Record<string, number> = { 'platform/extensions/AgentPanelBlocks.tsx': 1 };

/** A Tailwind token that sets one side's border width (`border-t`, `border-l-[1.5px]`, `border-x-2`): a rule line. */
const ONE_SIDE = /(^|[\s'"`])border-(?:[trblxy]|s|e)(?:-[^\s'"`]*)?(?=$|[\s'"`])/;

/** The lines of a source text that draw a dashed edge around a box. */
export function dashedEdgeLines(text: string): number[] {
  const lines: number[] = [];
  text.split('\n').forEach((line, i) => {
    const tailwindBox = /(^|[\s'"`:])border-dashed(?=$|[\s'"`])/.test(line) && !ONE_SIDE.test(line);
    const tailwindOutline = /(^|[\s'"`:])outline-dashed(?=$|[\s'"`])/.test(line);
    // CSS (`border: 1px dashed`, `outline-style: dashed`) and inline styles (`borderStyle: 'dashed'`), all sides only.
    const cssBox = /(?:^|[\s{;'"`])(?:border|outline)(?:-style|Style)?\s*:\s*['"`]?[^;'"`]*\bdashed\b/.test(line);
    if (tailwindBox || tailwindOutline || cssBox) lines.push(i + 1);
  });
  return lines;
}

const files = sourceFiles(SRC, { ext: /\.(tsx?|css)$/, skipDirs: ['__tests__', 'node_modules'] });
const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');
const indexCss = fs.readFileSync(path.join(SRC, '..', CSS), 'utf8');
/** The tagged block's line range (1-based, inclusive) in index.css. */
const blockRange = (): [number, number] => {
  const lines = indexCss.split('\n');
  const from = lines.findIndex((l) => l.startsWith(BLOCK.open)) + 1;
  const to = lines.findIndex((l) => l.startsWith(BLOCK.close)) + 1;
  return [from, to];
};

describe('dashed means "not added yet": one owner, the preview edge (`[add slot]`)', () => {
  it('catches a dashed box and passes a dashed rule on one side', () => {
    expect(dashedEdgeLines('<div className="rounded-card border border-dashed border-ui-on-surface-low" />')).toEqual([1]);
    expect(dashedEdgeLines("cn('outline-1 outline-dashed outline-ui-on-surface-low')")).toEqual([1]);
    expect(dashedEdgeLines('.drop { border: 1px dashed var(--sys-color-on-surface-low); }')).toEqual([1]);
    expect(dashedEdgeLines("style={{ borderStyle: 'dashed' }}")).toEqual([1]);
    expect(dashedEdgeLines('<div className="absolute inset-x-0 h-0 border-t border-dashed border-ui-on-surface-low" />')).toEqual([]);
    expect(dashedEdgeLines('<i className="w-0 border-l-[1.5px] border-dashed" />')).toEqual([]);
    expect(dashedEdgeLines('.guide { border-left: 1px dashed currentColor; }')).toEqual([]);
    expect(dashedEdgeLines('<path strokeDasharray="4 4" />')).toEqual([]);
  });

  it('draws the preview edge in the card owner’s CSS, inside its one block, under the owner’s class only', () => {
    const [from, to] = blockRange();
    expect(from, 'the [preview edge] block exists in index.css').toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const dashed = dashedEdgeLines(indexCss);
    expect(dashed.length, 'the block draws the dashes').toBeGreaterThan(0);
    expect(dashed.filter((n) => n < from || n > to), FIX).toEqual([]);
    // Every rule in the block is scoped by the owner's class.
    const block = indexCss.split('\n').slice(from, to - 1).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...block.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).filter((sel) => !/^--|^syntax|^inherits/.test(sel));
    expect(selectors.length).toBeGreaterThan(0);
    for (const sel of selectors) for (const part of sel.split(/,\s*/)) expect(part, 'a rule outside the owner’s class').toMatch(new RegExp(`\\.${slot.PREVIEW_EDGES}\\b`));
    // A card is what the card edge marks: the block keys on that one class, so the two stay in step.
    const edgeToken = ACC_CARD_EDGE.split(/\s+/).find((t) => t.startsWith('ring-[color:'))!;
    expect(block).toContain(`[class~='${edgeToken}']`);
  });

  it('draws no dashed edge outside the owner’s block, past the known debt', () => {
    const sites = files
      .filter((f) => rel(f.abs) !== OWNER)
      .map((f) => [rel(f.abs), dashedEdgeLines(f.text)] as const)
      .filter(([file, lines]) => lines.length > (KNOWN[file] ?? 0))
      .map(([file, lines]) => `${file}:${lines.join(',')}`);
    expect(sites, FIX).toEqual([]);
  });

  it('lists no debt that is gone (the baseline only shrinks)', () => {
    const gone = Object.entries(KNOWN).filter(([file, n]) => {
      const f = files.find((x) => rel(x.abs) === file);
      return !f || dashedEdgeLines(f.text).length < n;
    });
    expect(gone.map(([file]) => file), 'lower or remove the entry in KNOWN').toEqual([]);
  });

  it('gives the dialog’s add control the kit’s tonal row: no edge or dashes, 12px corner, 48px, Body M, full ink (round 4, word 1)', () => {
    const cls = slot.ADD_SLOT.split(/\s+/);
    for (const t of ['rounded-medium', 'ui-state-layer', 'h-12', 'w-full', 'gap-2', 'body-medium', 'text-ui-on-surface', 'pl-3', 'pr-4']) expect(cls).toContain(t);
    expect(cls).not.toContain('justify-center');
    // One fill on the dialog's ground: `on-surface-low`. No ground re-points it.
    expect(cls.filter((t) => /^bg-/.test(t))).toEqual(['bg-ui-on-surface-low']);
    expect(indexCss).not.toMatch(/--acc-add-slot-fill/);
    // No edge, no dashes, no muted ink at rest.
    expect(cls.filter((t) => /(^|:)border(-|$)|dashed|outline-dashed/.test(t))).toEqual([]);
    expect(cls).not.toContain('text-ui-on-surface-variant');
    // One corner: the 12px step.
    expect(cls.filter((t) => /^rounded-/.test(t))).toEqual(['rounded-medium']);
    // One padding per side: classes are joined, not merged, so a second padding would race the first in the CSS order.
    expect(cls.filter((t) => /^p[lrsexy]?-/.test(t)).length).toBeLessThanOrEqual(2);
  });

  it('gives the page’s add control a centred borderless on-surface pill button with balanced hover padding (2026-12-07)', () => {
    const page = slot.ADD_SLOT_PAGE.split(/\s+/);
    for (const t of [
      'bg-transparent',
      'data-[add-section-open]:after:opacity-100',
      'ui-state-layer',
      'h-9',
      'justify-center',
      'gap-2',
      'rounded-full',
      'ps-4',
      'pe-5',
      'body-medium',
      'text-ui-on-surface',
    ]) {
      expect(page).toContain(t);
    }
    // Borderless at rest: transparent background, no fill wash, no border/dashes, no muted ink at rest.
    expect(page.filter((t) => /^bg-/.test(t))).toEqual(['bg-transparent']);
    expect(page.filter((t) => /(^|:)border(-|$)|dashed|outline-dashed/.test(t))).toEqual([]);
    expect(page).not.toContain('text-ui-on-surface-variant');
    expect(page.filter((t) => /^rounded-/.test(t))).toEqual(['rounded-full']);
    expect(page.filter((t) => /^p[lrsexy]?-/.test(t)).length).toBeLessThanOrEqual(2);
    // The field fills its label-sized grid track and expands via field-sizing: content up to the pill's cap.
    const field = slot.ADD_SLOT_PAGE_INPUT.split(/\s+/);
    expect(field).toEqual(
      expect.arrayContaining([
        'min-w-0',
        'w-full',
        'supports-[field-sizing:content]:w-auto',
        'supports-[field-sizing:content]:min-w-full',
        'supports-[field-sizing:content]:max-w-full',
        'supports-[field-sizing:content]:[field-sizing:content]',
      ]),
    );
    // On the page: hugs content, centred in the column, capped at 320px or the column width below 480px.
    expect(slot.ADD_SLOT_PAGE_WIDTH).toBe('mx-auto w-fit max-w-80 [@container(max-width:479.98px)]:max-w-full');
    expect(slot.ADD_SLOT_PAGE_LIST_WIDTH).toBe('w-80 max-w-[calc(100vw-1rem)]');
    expect(slot.ADD_SLOT_PAGE_HOST).toBe('[container-type:inline-size]');
    // The field's placeholder is the label in full ink at rest, muted once focus is inside.
    expect(slot.ADD_SLOT_INPUT.split(/\s+/)).toEqual(expect.arrayContaining(['body-medium', 'placeholder:text-current', 'focus:placeholder:text-ui-on-surface-variant']));
    // "Preview" has one style wherever it shows: Body S, muted ink, one line.
    expect(slot.ADD_SLOT_PREVIEW_WORD.split(/\s+/)).toEqual(expect.arrayContaining(['body-small', 'text-ui-on-surface-variant', 'whitespace-nowrap', 'shrink-0']));
  });

  it('draws no dashed edge in any export of the owner: the dashes live in the CSS under PREVIEW_EDGES alone', () => {
    const exports = (Object.entries(slot) as [string, unknown][]).filter((e): e is [string, string] => typeof e[1] === 'string');
    expect(exports.filter(([, cls]) => dashedEdgeLines(`'${cls}'`).length > 0).map(([name]) => name), FIX).toEqual([]);
    expect(slot.PREVIEW_EDGES).toBe('acc-preview-edges');
    for (const name of RETIRED) expect(Object.keys(slot), `${name} is retired`).not.toContain(name);
    for (const name of RETIRED_GHOST) expect(Object.keys(header), `${name} is retired`).not.toContain(name);
    const tailwind = fs.readFileSync(path.join(SRC, '..', 'tailwind.config.cjs'), 'utf8');
    expect(tailwind, 'the frame corner token is gone').not.toMatch(/'card-frame'/);
  });

  it('uses no retired frame or ghost export anywhere, and draws no preview at reduced opacity', () => {
    const users = files
      .filter((f) => [...RETIRED, ...RETIRED_GHOST].some((name) => new RegExp(`\\b${name}\\b`).test(f.text)))
      .map((f) => rel(f.abs));
    expect(users, 'a preview takes no frame and no ghost opacity (rules/add-slot.md rule 3)').toEqual([]);
    const registry = files.find((f) => rel(f.abs) === 'features/views/sectionRegistry.tsx')!;
    expect(registry.text).not.toMatch(/!?opacity-60\b|\bghost\b/);
  });

  it('draws no dashed edge, outline, fill, corner or shadow around the page preview (`AddSectionSlot`, rule 3)', () => {
    const host = files.find((f) => rel(f.abs) === 'features/views/AddSectionSlot.tsx')!;
    // The control takes the owner's class at the page's width alone, in every state; the preview host and its layers take
    // no box classes, and the preview is drawn as not added yet.
    expect(host.text).toMatch(/className=\{cn\(ADD_SLOT_PAGE, ADD_SLOT_PAGE_WIDTH\)\}/);
    expect(host.text).toMatch(/className=\{ADD_SLOT_PAGE_INPUT\}/);
    expect(host.text).toMatch(/\bADD_SLOT_PAGE_LIST_WIDTH\b/);
    expect(host.text).toMatch(/<SectionPreview notAdded\b/);
    expect(host.text).not.toMatch(/\bADD_SLOT_(FRAME|BLEED)/);
    const previewBlock = host.text.slice(host.text.indexOf('data-add-section-preview={'), host.text.indexOf('data-add-section-spacer'));
    expect(previewBlock.length).toBeGreaterThan(0);
    const classes = [...previewBlock.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)].map((m) => m[1] ?? m[2]);
    for (const cls of classes) expect(cls, 'no container around a preview').not.toMatch(/\b(border|outline|bg-|shadow|rounded)/);
  });

  it('adds in place on every view: no lands-above path is left in the slot or its canvas (round 5, word 4)', () => {
    const host = files.find((f) => rel(f.abs) === 'features/views/AddSectionSlot.tsx')!;
    const canvas = files.find((f) => rel(f.abs) === 'features/views/ViewCanvas.tsx')!;
    for (const name of ['landsAbove', 'LAND_SHARE', 'fadingAbove']) {
      expect(host.text, `${name} is gone from the slot`).not.toMatch(new RegExp(`\\b${name}\\b`));
      expect(canvas.text, `${name} is gone from the canvas`).not.toMatch(new RegExp(`\\b${name}\\b`));
    }
    // Every add takes the section in at rest where its preview stood (`[section enter exit]` rule 5).
    expect(host.text).toMatch(/\n\s*enterSectionAtRest\(viewId, stored\.id\);/);
  });

  it('ends the page under the control with the foot that keeps it clear of a toast (round 5 E5, rule 1)', () => {
    // The toast an add or a delete shows is centred, as the control is, and stands `bottom-6` over the window's foot.
    // Measured at 1440x900 and 390x844 it is 60px tall: the foot under the control leaves at least 16px between the
    // control's bottom and the toast's top at the page's end, and it is the smallest spacing step that does (7rem; 6rem
    // leaves 12px).
    const TOAST_HEIGHT = 60;
    const toast = files.find((f) => rel(f.abs) === 'sdk/patterns/toast/Toast.tsx')!;
    const offset = /const SURFACE_FRAME = 'fixed bottom-(\d+) /.exec(toast.text);
    expect(offset, 'the toast stands on a spacing step over the window foot').not.toBeNull();
    const toastFoot = Number(offset![1]) * 4;
    const px = (cls: string) => Number(/^pb-(\d+)$/.exec(cls)?.[1] ?? Number.NaN) * 4;
    expect(slot.ADD_SLOT_PAGE_FOOT).toBe('pb-28');
    expect(px(slot.ADD_SLOT_PAGE_FOOT) - toastFoot - TOAST_HEIGHT).toBeGreaterThanOrEqual(16);
    expect(px('pb-24') - toastFoot - TOAST_HEIGHT, 'the step below leaves less than 16px').toBeLessThan(16);
    // The view's column takes it whenever the control ends the page; a state gate (no control) keeps the 32px foot.
    const canvas = files.find((f) => rel(f.abs) === 'features/views/ViewCanvas.tsx')!;
    expect(canvas.text).toContain("slot ? ADD_SLOT_PAGE_FOOT : 'pb-8'");
  });
});
