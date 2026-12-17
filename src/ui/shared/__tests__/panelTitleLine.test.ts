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
 * Every column's first row starts 24px under the canvas top, UI kit spacing xxl (it replaced
 * the 30px that centering on Display M's line gave): the agent
 * panel's first row, the page header that stands in for a title (Playground, Inspect) and `AdkPage`'s title. The
 * panel's top inset is derived from that top, the row's height and the first group's gap, so a change to any of them
 * breaks this test instead of the alignment. Browser numbers at 1512x910: rows start at y = 77, open and collapsed.
 *
 * The 32px first rows center on the first-row line, 40px down, and the other first rows of the canvas take it too: the
 * page header's 36px controls, the floating settings panel's title and the canvas card's tabs (y = 93).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACC_FIRST_ROW_LINE,
  ACC_FIRST_ROW_TOP,
  ACC_PANEL_FIRST_GAP,
  ACC_PANEL_ROW_HEIGHT,
  panelTopInset,
} from '../shellGeometry.ts';
import { modeNavGap } from '../../../app/ModeNav.tsx';
import { ACC_SPACING_RAMP } from '../calm/sectionGap.ts';
import { ACC_PAGE_TITLE_TYPE_DEFAULT } from '../calm/titleType.ts';
import {
  ACC_FLOAT_HEADER_CENTER,
  ACC_PAGE_HEADER_CENTER,
  ACC_PAGE_HEADER_CLASS,
  ACC_PAGE_HEADER_HEIGHT,
  ACC_PAGE_HEADER_INSET,
  ACC_PAGE_TITLE_LINE,
  ACC_PANEL_FLOAT_Y,
  ACC_SETTINGS_PANEL_HEADER_HEIGHT,
  ACC_TITLE_HEADER_CLASS,
  ACC_TOP_BAR_CONTROL,
  ACC_TOP_BAR_HEIGHT,
} from '../panelGeometry.ts';
import { ACC_SETTINGS_PANEL_HEADER_CLASS } from '../SettingsPanel.tsx';
import { CANVAS_CARD_HEADER_CLASS, CANVAS_HEADER_ROW_CLASS } from '../canvas/canvasHeader.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => fs.readFileSync(path.resolve(here, rel), 'utf8');
const shell = read('../../../app/Shell.tsx');
const page = read('../../../platform/shared/PageFrame.tsx');
const row = read('../../navigation-rail/NavRailListItem.tsx');
/** Tailwind's spacing scale: `pt-2.5` is 10px. */
const ptPx = (cls: string) => Number(cls.replace(/^pt-/, '')) * 4;

describe('agent panel: the first row starts 24px down, with the page title', () => {
  it('puts the first row 24px down, open and collapsed, so it stays put when the panel toggles', () => {
    expect(panelTopInset(true)).toBe(16);
    expect(panelTopInset(false)).toBe(14);
    expect(panelTopInset(true) + ACC_PANEL_FIRST_GAP.open).toBe(ACC_FIRST_ROW_TOP);
    expect(panelTopInset(false) + ACC_PANEL_FIRST_GAP.collapsed).toBe(ACC_FIRST_ROW_TOP);
  });

  it('takes the top from the UI kit spacing ramp (xxl), and the row centers on the first-row line', () => {
    expect(ACC_FIRST_ROW_TOP).toBe(24);
    expect(ACC_SPACING_RAMP).toContain(ACC_FIRST_ROW_TOP);
    const rowCenter = panelTopInset(true) + ACC_PANEL_FIRST_GAP.open + ACC_PANEL_ROW_HEIGHT / 2;
    expect(rowCenter).toBe(ACC_FIRST_ROW_LINE);
    expect(ACC_FIRST_ROW_LINE).toBe(40);
  });

  it('reads its inputs from the owners: the first group gap, the row height and the page padding', () => {
    expect(ptPx(modeNavGap(true, true))).toBe(ACC_PANEL_FIRST_GAP.open);
    expect(ptPx(modeNavGap(true, false))).toBe(ACC_PANEL_FIRST_GAP.collapsed);
    expect(row).toContain(`'h-[${ACC_PANEL_ROW_HEIGHT}px]'`);
    // `AdkPage`'s title starts at its `py-6`: the same 24px as the panel's first row.
    expect(page).toMatch(/max-w-\[1200px\] flex-col gap-6 px-6 py-6/);
    expect(ptPx('pt-6')).toBe(ACC_FIRST_ROW_TOP);
  });

  it('applies the inset to the desktop panel only; the phone sheet keeps its own top', () => {
    expect(shell).toContain('style={{ ...ACC_PANEL_NAV_STYLE, paddingTop: panelTopInset(isNavExpanded) }}');
    expect(shell.match(/panelTopInset\(/g)).toHaveLength(1);
  });
});

/**
 * An unprefixed Tailwind spacing class's px (`pt-6` is 24px, `h-14` 56px, `h-[52px]` 52px); responsive variants don't
 * count. A missing class is `fallback` when one is given.
 */
const twPx = (classes: string, prop: string, fallback?: number): number => {
  const m = classes.match(new RegExp(`(?:^|\\s)${prop}-(?:(\\d+(?:\\.\\d+)?)|\\[(\\d+)px\\])(?=\\s|$)`));
  if (!m && fallback !== undefined) return fallback;
  if (!m) throw new Error(`no ${prop}-* in "${classes}"`);
  return m[2] !== undefined ? Number(m[2]) : Number(m[1]) * 4;
};

describe('the canvas first row: every column starts 24px down or centers on the first-row line (`[first row 24]`)', () => {
  it('the page header (Playground, Inspect) starts its 32px title row 24px down; its 36px controls center on the line', () => {
    const pt = twPx(ACC_PAGE_HEADER_CLASS, 'pt');
    const h = twPx(ACC_PAGE_HEADER_CLASS, 'h');
    expect(pt).toBe(ACC_PAGE_HEADER_INSET);
    expect(pt).toBe(ACC_FIRST_ROW_TOP);
    expect(ACC_SPACING_RAMP).toContain(pt);
    expect(h).toBe(ACC_PAGE_HEADER_HEIGHT);
    expect(h - pt).toBe(ACC_PANEL_ROW_HEIGHT);
    expect(ACC_PAGE_HEADER_CLASS).toMatch(/(?:^|\s)h-14(?=\s|$)/);
    // `items-center` centers a 36px control in the 32px row: on the line, 2px past the row at each end.
    expect(pt + (h - pt) / 2).toBe(ACC_PAGE_HEADER_CENTER);
    expect(ACC_PAGE_HEADER_CENTER).toBe(ACC_FIRST_ROW_LINE);
    expect(ACC_FIRST_ROW_LINE - ACC_TOP_BAR_CONTROL / 2).toBe(ACC_FIRST_ROW_TOP - 2);
    // Below sm the agent panel is a sheet: the row keeps its old 12px.
    expect(ACC_PAGE_HEADER_CLASS).toContain('max-sm:pt-3');
    expect(read('../PageHeader.tsx')).toContain('ACC_PAGE_HEADER_CLASS,');
  });

  it("a header that holds a Headline L page title (Inspect) takes AdkPage's title row: title 24px down, actions on its line", () => {
    expect(ACC_PAGE_TITLE_TYPE_DEFAULT).toBe('headline-large');
    expect(ACC_PAGE_TITLE_LINE).toBe(36);
    expect(twPx(ACC_TITLE_HEADER_CLASS, 'pt')).toBe(ACC_FIRST_ROW_TOP);
    const minH = Number(ACC_TITLE_HEADER_CLASS.match(/(?:^|\s)min-h-\[(\d+)px\](?=\s|$)/)?.[1]);
    expect(minH).toBe(ACC_FIRST_ROW_TOP + ACC_PAGE_TITLE_LINE);
    const inspector = read('../../../features/inspector/InspectorView.tsx');
    expect(inspector).toContain('ACC_TITLE_HEADER_CLASS,');
    expect(inspector).not.toContain('ACC_PAGE_HEADER_CLASS');
  });

  it('the floating settings panel centers its title and ✕ 24px under its top, which floats 16px down; its body keeps its place', () => {
    // The card floats 16px under the top bar's line (UI kit spacing l).
    expect(ACC_PANEL_FLOAT_Y).toBe(16);
    expect(ACC_SPACING_RAMP).toContain(ACC_PANEL_FLOAT_Y);
    expect(ACC_PANEL_FLOAT_Y + ACC_FLOAT_HEADER_CENTER).toBe(ACC_FIRST_ROW_LINE);
    const h = twPx(ACC_SETTINGS_PANEL_HEADER_CLASS, 'h');
    const pt = twPx(ACC_SETTINGS_PANEL_HEADER_CLASS, 'pt', 0);
    const pb = twPx(ACC_SETTINGS_PANEL_HEADER_CLASS, 'pb', 0);
    expect(h).toBe(ACC_SETTINGS_PANEL_HEADER_HEIGHT);
    expect(ACC_SETTINGS_PANEL_HEADER_CLASS).toContain('items-center');
    expect(pt + (h - pt - pb) / 2).toBe(ACC_FLOAT_HEADER_CENTER);
    // The body starts where it did with the 12px float and the 56px header: 28px under the first-row line.
    expect(ACC_PANEL_FLOAT_Y + h).toBe(ACC_FIRST_ROW_LINE + 28);
    const panel = read('../SettingsPanel.tsx');
    expect(panel.match(/ACC_SETTINGS_PANEL_HEADER_CLASS\)?}>/g)).toHaveLength(2);
    expect(panel).not.toMatch(/<header className="[^"]*\bh-14\b/);
  });

  it('the canvas card centers its 52px band\'s row 24px under its top; full screen keeps the band on the top bar line', () => {
    expect(CANVAS_HEADER_ROW_CLASS).toContain(`h-[${ACC_TOP_BAR_HEIGHT}px]`);
    // Border-box: the 4px under the row stays inside the 52px band, so the card's row centers 24px down.
    expect(CANVAS_CARD_HEADER_CLASS).not.toMatch(/(?:^|\s)box-content(?=\s|$)/);
    expect(twPx(CANVAS_CARD_HEADER_CLASS, 'pt', 0)).toBe(0);
    expect((ACC_TOP_BAR_HEIGHT - twPx(CANVAS_CARD_HEADER_CLASS, 'pb')) / 2).toBe(ACC_FLOAT_HEADER_CENTER);
    expect(read('../../../features/playground/canvas/Canvas.tsx')).toContain(
      'cn(CANVAS_HEADER_ROW_CLASS, !fullscreen && CANVAS_CARD_HEADER_CLASS)',
    );
  });
});
