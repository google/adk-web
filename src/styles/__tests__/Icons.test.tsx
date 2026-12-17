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

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { describe, it, expect } from 'vitest';
import { createRoot } from 'react-dom/client';
import { SEARCH_ICON_GEOMETRY } from '../customIcons.tsx';
import {
  Icon,
  FILLED_STROKE_WEIGHT_BOOST,
  FILL_OPT_OUT_GLYPHS,
  GOOGLE_FALLBACK_WEIGHT_OFFSET,
  GOOGLE_OPTICAL_BALANCE,
  GOOGLE_STROKE_ONLY_GLYPHS,
  ICON_ALIASES,
  UI_OPTICAL_BALANCE,
  iconFillForm,
  resolveIconName,
  uiIconWeight,
  resolveIconPx,
} from '../Icons.tsx';

const render = (el: React.ReactElement): HTMLSpanElement => {
  const host = document.createElement('div');
  act(() => createRoot(host).render(el));
  return host.querySelector('span') as HTMLSpanElement;
};

describe('uiIconWeight', () => {
  it('follows the UI kit ramp and interpolates between steps', () => {
    expect(uiIconWeight(16)).toBe(330);
    expect(uiIconWeight(20)).toBe(320);
    expect(uiIconWeight(24)).toBe(300);
    expect(uiIconWeight(28)).toBe(260);
    expect(uiIconWeight(32)).toBe(240);
    expect(uiIconWeight(18)).toBe(325);
  });

  it('matches the icon optical size ramp (size -> wght)', () => {
    expect([14, 16, 18, 20, 24, 28, 32].map(uiIconWeight)).toEqual([330, 330, 325, 320, 300, 260, 240]);
  });

  it('clamps outside the ramp', () => {
    expect(uiIconWeight(12)).toBe(330);
    expect(uiIconWeight(48)).toBe(240);
  });
});

describe('resolveIconPx', () => {
  it('reads size props, inline font size and text classes', () => {
    expect(resolveIconPx(28)).toBe(28);
    expect(resolveIconPx('large')).toBe(32);
    expect(resolveIconPx(undefined, undefined, { fontSize: '18px' })).toBe(18);
    expect(resolveIconPx(undefined, 'shrink-0 text-[16px] text-ui-on-surface')).toBe(16);
    expect(resolveIconPx(undefined, 'text-2xl')).toBe(24);
    expect(resolveIconPx(undefined, 'text-ui-on-surface-variant')).toBe(20);
  });
});

describe('Icon aliases and unified font', () => {
  it('renders every icon in Material Symbols Rounded and maps legacy names cleanly', () => {
    expect(resolveIconName('plus')).toBe('add_2');
    expect(resolveIconName('side_nav')).toBe('side_navigation');
    expect(resolveIconName('side_nav_collapse')).toBe('left_panel_close');
    expect(resolveIconName('side_nav_expand')).toBe('left_panel_open');
    expect(resolveIconName('screen_share_landscape')).toBe('present_to_all');
    expect(resolveIconName('drive_pdf')).toBe('picture_as_pdf');
    expect(resolveIconName('compliance')).toBe('policy');
    expect(Object.keys(ICON_ALIASES).length).toBeGreaterThanOrEqual(7);

    const span = render(<Icon size={20}>side_nav_collapse</Icon>);
    expect(span.textContent).toBe('left_panel_close');
    expect(span.style.fontFamily).toContain('Material Symbols Rounded');
    expect(span.className).toContain('material-symbols-rounded');
  });
});

describe('Icon weight', () => {
  it('uses the ramp weight for Material Symbols Rounded glyphs', () => {
    const span = render(<Icon className="text-[24px]">code</Icon>);
    expect(span.style.fontVariationSettings).toContain("'wght' 300");
    const rocket = render(<Icon size={20}>rocket_launch</Icon>);
    expect(rocket.style.fontVariationSettings).toContain(`'wght' ${320 + GOOGLE_FALLBACK_WEIGHT_OFFSET}`);
  });

  it('floors optical size at 20', () => {
    expect(render(<Icon size={16}>search</Icon>).style.fontVariationSettings).toContain("'opsz' 20");
    expect(render(<Icon className="text-[18px]">search</Icon>).style.fontVariationSettings).toContain("'opsz' 20");
    // 20px and up leave opsz to font-optical-sizing: auto (= the size).
    expect(render(<Icon size={20}>search</Icon>).style.fontVariationSettings).not.toContain('opsz');
    expect(render(<Icon size={24}>search</Icon>).style.fontVariationSettings).not.toContain('opsz');
  });

  it('balances glyphs that read lighter than edit_square, keeping the stroke', () => {
    // Projects panel / page header: side_navigation and search beside edit_square.
    const toggle = render(<Icon size={20}>side_navigation</Icon>);
    expect(toggle.style.scale).toBe(String(UI_OPTICAL_BALANCE.side_navigation.scale));
    expect(toggle.style.fontVariationSettings).toContain(`'wght' ${320 + UI_OPTICAL_BALANCE.side_navigation.weight}`);
    expect(render(<Icon size={20}>left_panel_open</Icon>).style.scale).toBe(toggle.style.scale);
    expect(render(<Icon size={20}>side_nav</Icon>).style.scale).toBe(toggle.style.scale);
    expect(render(<Icon size={20}>arrow_back</Icon>).style.scale).toBe(String(UI_OPTICAL_BALANCE.arrow_back.scale));
    expect(render(<Icon size={20}>arrow_back</Icon>).style.fontVariationSettings).toContain(
      `'wght' ${320 + UI_OPTICAL_BALANCE.arrow_back.weight}`,
    );
    expect(render(<Icon size={20}>search</Icon>).style.scale).toBe('');
    expect(render(<Icon size={20}>search</Icon>).dataset.iconSvg).toBe('search');
    expect(render(<Icon size={20}>settings</Icon>).dataset.iconSvg).toBe('settings');
    expect(render(<Icon size={20}>edit</Icon>).dataset.iconSvg).toBe('edit');
    expect(render(<Icon size={20}>search</Icon>).textContent).toBe('search');
    expect(render(<Icon size={20}>settings</Icon>).textContent).toBe('settings');
    expect(render(<Icon size={20}>edit</Icon>).textContent).toBe('edit');
    expect(render(<Icon size={20}>edit</Icon>).style.scale).toBe('');
    expect(render(<Icon size={20}>check</Icon>).style.scale).toBe(String(UI_OPTICAL_BALANCE.check.scale));
    expect(render(<Icon size={20}>check</Icon>).style.fontVariationSettings).toContain(
      `'wght' ${320 + UI_OPTICAL_BALANCE.check.weight}`,
    );
    expect(render(<Icon size={20}>close</Icon>).style.scale).toBe(String(UI_OPTICAL_BALANCE.close.scale));
    expect(render(<Icon size={20}>close</Icon>).style.fontVariationSettings).toContain(
      `'wght' ${320 + UI_OPTICAL_BALANCE.close.weight}`,
    );
    expect(render(<Icon size={20}>playlist_add</Icon>).dataset.iconSvg).toBe('playlist_add');
    expect(render(<Icon size={20}>playlist_add</Icon>).textContent).toBe('playlist_add');
    expect(render(<Icon size={20}>playlist_add</Icon>).style.scale).toBe('');
    expect(render(<Icon size={20}>send</Icon>).style.scale).toBe(String(UI_OPTICAL_BALANCE.send.scale));
    expect(render(<Icon size={20}>send</Icon>).style.fontVariationSettings).toContain(
      `'wght' ${320 + UI_OPTICAL_BALANCE.send.weight}`,
    );
    const edit = render(<Icon size={20}>edit_square</Icon>);
    expect(edit.style.scale).toBe('');
    expect(edit.style.fontVariationSettings).toContain("'wght' 320");
    // Evaluate (`fact_check`) and cardinal arrows stay optically balanced with neighbors.
    const factCheck = render(<Icon size={20}>fact_check</Icon>);
    expect(factCheck.style.scale).toBe(String(UI_OPTICAL_BALANCE.fact_check.scale));
    expect(factCheck.style.fontVariationSettings).toContain(`'wght' ${320 + UI_OPTICAL_BALANCE.fact_check.weight}`);
    for (const arrow of ['arrow_back', 'arrow_forward', 'arrow_upward', 'arrow_downward']) {
      expect(render(<Icon size={20}>{arrow}</Icon>).style.scale, arrow).toBe(String(UI_OPTICAL_BALANCE.arrow_back.scale));
    }
    // Scaled stroke ~= edit_square's: scale * (1 + weight * 0.004 / 1.15) stays within 5% across both tables.
    for (const [name, { scale, weight }] of Object.entries(UI_OPTICAL_BALANCE)) {
      expect(Math.abs(scale * (1 + (weight * 0.004) / 1.15) - 1), name).toBeLessThan(0.05);
    }
    for (const [name, { scale, weight = 0 }] of Object.entries(GOOGLE_OPTICAL_BALANCE)) {
      expect(Math.abs(scale * (1 + (weight * 0.004) / 1.15) - 1), name).toBeLessThan(0.05);
    }
  });

  it('lets a caller override the weight', () => {
    const span = render(<Icon style={{ fontVariationSettings: "'wght' 500" }}>rocket_launch</Icon>);
    expect(span.style.fontVariationSettings).toContain("'wght' 500");
  });

  it('draws playlist_add as a clean-room SVG following the optical stroke ramp', () => {
    const at20 = render(<Icon size={20}>playlist_add</Icon>);
    const svg20 = at20.querySelector('svg')!;
    expect(svg20.getAttribute('viewBox')).toBe('0 0 100 100');
    expect(svg20.getAttribute('stroke')).toBe('currentColor');
    expect(svg20.getAttribute('stroke-width')).toBe('6.4');

    const at16 = render(<Icon size={16}>playlist_add</Icon>);
    expect(at16.querySelector('svg')!.getAttribute('stroke-width')).toBe('7.2');

    const filled = render(<Icon size={20} filled>playlist_add</Icon>);
    expect(Number(filled.querySelector('svg')!.getAttribute('stroke-width'))).toBeGreaterThan(6.4);
  });

  it('draws search as a centered clean-room SVG sized to match sibling ~13px 20px icons', () => {
    const { cx, cy, r, halfStroke20, handleEnd } = SEARCH_ICON_GEOMETRY;
    const minInk = cx - r - halfStroke20;
    const maxInk = handleEnd + halfStroke20;
    const inkSpan = maxInk - minInk;
    expect(cx).toBe(cy);
    // Centered at 50 and spanning ~66.4 units (~13.3px at 20px), matching edit (13.0px) and playlist_add (12.7px).
    expect((minInk + maxInk) / 2).toBeCloseTo(50, 1);
    expect(inkSpan).toBeGreaterThanOrEqual(63);
    expect(inkSpan).toBeLessThanOrEqual(68);
  });
});

// The selected form, which the lifecycle ring
// draws on a finished stage's glyph and a done step's check. Filled = finished.
describe('Icon filled', () => {
  const html = (el: React.ReactElement) => render(el).outerHTML;

  it('draws the filled form (FILL 1) of a glyph that has one, at its balanced resting weight', () => {
    const home = render(<Icon className="text-[20px]" filled>home</Icon>);
    expect(home.style.fontVariationSettings).toBe(`'wght' ${320 + UI_OPTICAL_BALANCE.home.weight}, 'FILL' 1`);
    expect(home.dataset.iconFilled).toBe('fill');
    const rocket = render(<Icon className="text-[20px]" filled>rocket_launch</Icon>);
    expect(rocket.style.fontVariationSettings).toBe(`'wght' ${320 + GOOGLE_FALLBACK_WEIGHT_OFFSET}, 'FILL' 1`);
    expect(rocket.dataset.iconFilled).toBe('fill');
    const forum = render(<Icon className="text-[20px]" filled>forum</Icon>);
    expect(forum.style.fontVariationSettings).toBe(`'wght' ${320 + UI_OPTICAL_BALANCE.forum.weight}, 'FILL' 1`);
    expect(forum.dataset.iconFilled).toBe('fill');
  });

  it('draws a heavier stroke, with no FILL, for a glyph without a filled form', () => {
    // Stroke-only Material Symbols Rounded glyphs: `monitoring`, `trending_up`, `autorenew`, `attach_money`, `terminal`.
    const monitoring = render(<Icon className="text-[20px]" filled>monitoring</Icon>);
    expect(monitoring.style.fontVariationSettings).toBe(
      `'wght' ${320 + (GOOGLE_OPTICAL_BALANCE.monitoring.weight ?? 0) + FILLED_STROKE_WEIGHT_BOOST}`,
    );
    expect(monitoring.dataset.iconFilled).toBe('stroke');
    const terminal = render(<Icon className="text-[20px]" filled>terminal</Icon>);
    expect(terminal.style.fontVariationSettings).toBe(
      `'wght' ${320 + UI_OPTICAL_BALANCE.terminal.weight + FILLED_STROKE_WEIGHT_BOOST}`,
    );
    expect(terminal.dataset.iconFilled).toBe('stroke');
    // The heavier stroke follows the size ramp: 16px rests at 330 and keeps its opsz floor.
    expect(render(<Icon size={16} filled>attach_money</Icon>).style.fontVariationSettings).toBe(`'wght' ${330 + FILLED_STROKE_WEIGHT_BOOST}, 'opsz' 20`);
  });

  it('draws search as the heavier stroke: a lens is see-through, its filled form loses the meaning', () => {
    expect([...FILL_OPT_OUT_GLYPHS]).toEqual(['search']);
    expect(iconFillForm('search')).toBe('stroke');
    expect(iconFillForm('search', 'google')).toBe('stroke');
    const search = render(<Icon className="text-[20px]" filled>search</Icon>);
    expect(search.dataset.iconFilled).toBe('stroke');
    expect(search.style.fontVariationSettings).not.toContain('FILL');
  });

  it('knows which form each lifecycle ring glyph takes', () => {
    // The stage glyphs (Build, Evaluate, Ship fill; Operate's and Improve's take the heavier stroke) and the step marks.
    expect(['build', 'fact_check', 'rocket_launch', 'check_circle'].filter((g) => iconFillForm(g) !== 'fill')).toEqual([]);
    expect(['monitoring', 'autorenew'].filter((g) => iconFillForm(g) !== 'stroke')).toEqual([]);
    expect(GOOGLE_STROKE_ONLY_GLYPHS.has('monitoring')).toBe(true);
    expect(GOOGLE_STROKE_ONLY_GLYPHS.has('trending_up')).toBe(true);
    expect(GOOGLE_STROKE_ONLY_GLYPHS.has('autorenew')).toBe(true);
    expect(GOOGLE_STROKE_ONLY_GLYPHS.has('attach_money')).toBe(true);
    expect(GOOGLE_STROKE_ONLY_GLYPHS.has('terminal')).toBe(true);
  });

  it("lets a caller's axis still win", () => {
    const span = render(<Icon className="text-[20px]" filled style={{ fontVariationSettings: "'FILL' 0, 'wght' 400" }}>home</Icon>);
    expect(span.style.fontVariationSettings).toBe("'wght' 400, 'FILL' 0");
    const stroke = render(<Icon className="text-[20px]" filled style={{ fontVariationSettings: "'wght' 450" }}>monitoring</Icon>);
    expect(stroke.style.fontVariationSettings).toBe("'wght' 450");
  });

  it('renders exactly what it did without `filled`', () => {
    for (const g of ['home', 'forum', 'monitoring', 'widgets', 'settings']) {
      expect(html(<Icon className="text-[20px] filled-icon" filled={false}>{g}</Icon>)).toBe(html(<Icon className="text-[20px] filled-icon">{g}</Icon>));
    }
    const home = render(<Icon className="text-[20px]">home</Icon>);
    expect(home.hasAttribute('data-icon-filled')).toBe(false);
    expect(home.style.fontVariationSettings).toBe(`'wght' ${320 + UI_OPTICAL_BALANCE.home.weight}`);
  });
});
