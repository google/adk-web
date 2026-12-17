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

// `<SelectedIcon>` draws the outlined glyph over its art in the box of a plain
// `<Icon>`, adds no text and nothing to the accessibility tree, and falls back to `<Icon filled>` where there is no art.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon } from '../../Icons.tsx';
import { SELECTED_ART } from '../iconSelectedArt.ts';
import { SelectedArt, SelectedIcon } from '../SelectedArt.tsx';

const mount = (el: React.ReactElement) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(el));
  return host;
};

/** Every text node under `el`, joined. */
const textOf = (el: Element) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n.textContent ?? '');
  return out.join('');
};

afterEach(() => { document.body.innerHTML = ''; });

describe('SelectedIcon', () => {
  it('draws the art under the outlined glyph at its rest weight, with no text but the ligature', () => {
    const host = mount(<SelectedIcon className="text-[20px] text-ui-on-surface">forum</SelectedIcon>);
    const box = host.firstElementChild as HTMLElement;
    expect(box.dataset.selectedIcon).toBe('forum');
    expect(box.getAttribute('aria-hidden')).toBe('true');
    const [svg, glyph] = [...box.children] as [SVGElement, HTMLElement];
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('class')).toContain('pointer-events-none');
    // The art adds no text node; the only text is the glyph's ligature.
    expect(textOf(svg)).toBe('');
    expect(textOf(box)).toBe('forum');
    // The glyph is the outlined form, at the rest weight (no FILL, no heavier stroke).
    expect(glyph.dataset.iconFilled).toBeUndefined();
    const plain = mount(<Icon className="text-[20px]">forum</Icon>).firstElementChild as HTMLElement;
    expect(glyph.style.fontVariationSettings).toBe(plain.style.fontVariationSettings);
    expect(glyph.style.fontSize).toBe('20px');
    // Every painted path is in currentColor.
    for (const p of svg.querySelectorAll('g > path')) expect([p.getAttribute('fill'), p.getAttribute('stroke')]).toContain('currentColor');
  });

  it('lays out as a plain <Icon>: the same classes on its box, the art absolutely placed', () => {
    const host = mount(<SelectedIcon className="text-[20px] shrink-0">search</SelectedIcon>);
    const box = host.firstElementChild as HTMLElement;
    for (const c of ['flex', 'items-center', 'justify-center', 'leading-none', 'align-middle', 'select-none', 'shrink-0', 'text-[20px]']) expect(box.classList.contains(c), c).toBe(true);
    expect(box.querySelector('svg')!.getAttribute('class')).toContain('absolute inset-0');
  });

  it('knocks out detail through a mask in its own svg', () => {
    const host = mount(<SelectedIcon className="text-[20px]">chat_bubble</SelectedIcon>);
    const mask = host.querySelector('mask')!;
    expect(mask).not.toBeNull();
    expect(host.querySelector('g')!.getAttribute('mask')).toBe(`url(#${mask.id})`);
    expect(mask.querySelectorAll('path')).toHaveLength(SELECTED_ART.chat_bubble.cuts!.length);
  });

  it('hides the glyph, still holding its box, when the art draws it whole', () => {
    const host = mount(<SelectedIcon className="text-[20px]">attach_money</SelectedIcon>);
    const glyph = host.querySelector('[data-selected-icon] > span') as HTMLElement;
    expect(glyph.style.visibility).toBe('hidden');
    expect(SELECTED_ART.attach_money.outline).toBe('none');
  });

  it('falls back to <Icon filled> for a glyph with no art, and above the art\'s size', () => {
    const home = mount(<SelectedIcon className="text-[20px]">home</SelectedIcon>).firstElementChild as HTMLElement;
    expect(home.dataset.iconFilled).toBe('fill');
    expect(home.querySelector('svg')).toBeNull();
    const big = mount(<SelectedIcon className="text-[24px]">monitoring</SelectedIcon>).firstElementChild as HTMLElement;
    expect(big.dataset.iconFilled).toBe('stroke');
    const forced = mount(<SelectedIcon className="text-[20px]" art={null}>forum</SelectedIcon>).firstElementChild as HTMLElement;
    expect(forced.dataset.iconFilled).toBe('fill');
    const forcedStroke = mount(<SelectedIcon className="text-[20px]" art={null}>monitoring</SelectedIcon>).firstElementChild as HTMLElement;
    expect(forcedStroke.dataset.iconFilled).toBe('stroke');
  });
});

describe('SelectedArt', () => {
  it('draws the art layer alone, filling its parent, and nothing for a glyph with no art', () => {
    const host = mount(<span className="relative"><SelectedArt glyph="monitoring" /><SelectedArt glyph="home" /></span>);
    const svgs = host.querySelectorAll('svg');
    expect(svgs).toHaveLength(1);
    expect(svgs[0].dataset.selectedArt).toBe('monitoring');
    expect(svgs[0].getAttribute('viewBox')).toBe('0 0 100 100');
    expect(textOf(host)).toBe('');
    expect(mount(<SelectedArt glyph="monitoring" px={24} />).querySelector('svg')).toBeNull();
  });
});
