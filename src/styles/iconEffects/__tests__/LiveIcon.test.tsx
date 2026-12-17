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

// `LiveIcon` forwards what `<Icon>` takes to the glyph, keeps extra layers out of layout and
// out of the accessibility tree, draws a glyph's designed selected art when it has some (`selectedArtFor`) and the
// font's form otherwise, and draws a plain `<Icon>` with `effect={false}`.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon, iconFillForm } from '../../Icons.tsx';
import { uninstallIconEffects } from '../iconEffectPlayer.ts';
import { selectedArtFor } from '../iconSelectedArt.ts';
import { selectedTellingOf } from '../iconEffects.ts';
import { LiveIcon, LiveMark } from '../LiveIcon.tsx';
import { ICON_STORIES } from '../stories/index.ts';

const mount = (el: React.ReactElement) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(el));
  return host;
};

afterEach(() => { uninstallIconEffects(); document.body.innerHTML = ''; });

describe('LiveIcon', () => {
  it('forwards className, size and filled to the glyph, which stays the first symbols span', () => {
    const host = mount(<LiveIcon className="text-[20px] text-ui-on-surface" filled>home</LiveIcon>);
    const glyph = host.querySelector('[class*="symbols"]') as HTMLSpanElement;
    expect(glyph.textContent).toBe('home');
    expect(glyph.className).toContain('text-[20px]');
    expect(glyph.className).toContain('text-ui-on-surface');
    expect(glyph.dataset.iconFilled).toBe('fill');
    expect(glyph.style.fontVariationSettings).toContain("'FILL' 1");
    expect(glyph.closest('[data-icon-fx-layer]')?.getAttribute('data-icon-fx-layer')).toBe('glyph');
    const sized = mount(<LiveIcon size={24} filled>forum</LiveIcon>).querySelector('[class*="symbols"]') as HTMLSpanElement;
    expect(sized.style.fontSize).toBe('24px');
    expect(sized.dataset.iconFilled).toBe(selectedArtFor('forum', 24) ? 'art' : iconFillForm('forum'));
  });

  it('draws the designed selected art under the glyph at rest, in the glyph layer, with no layout change', () => {
    const glyphs = ['forum', 'chat_bubble', 'search', 'monitoring', 'trending_up', 'attach_money'].filter((g) => selectedArtFor(g, 20));
    expect(glyphs.length).toBeGreaterThan(0);
    for (const g of glyphs) {
      const art = selectedArtFor(g, 20)!;
      const on = mount(<LiveIcon className="text-[20px] text-ui-on-surface" filled>{g}</LiveIcon>);
      const off = mount(<LiveIcon className="text-[20px] text-ui-on-surface">{g}</LiveIcon>);
      const glyph = on.querySelector('[class*="symbols"]') as HTMLSpanElement;
      const rest = off.querySelector('[class*="symbols"]') as HTMLSpanElement;
      // The hook says which form is drawn; the glyph keeps its rest axes (no FILL, no heavier stroke).
      expect(glyph.dataset.iconFilled, g).toBe('art');
      expect(glyph.style.fontVariationSettings, g).toBe(rest.style.fontVariationSettings);
      expect(glyph.style.scale, g).toBe(rest.style.scale);
      expect(glyph.style.visibility, g).toBe(art.outline === 'none' ? 'hidden' : '');
      // Same box: the glyph's classes are the rest glyph's plus `relative` (it paints over the art).
      expect(glyph.className.split(' ').filter((c) => c !== 'relative').join(' '), g).toBe(rest.className);
      // The art is the glyph layer's first child, an aria-hidden SVG over its whole (unscaled) box; a story's clip on the
      // layer clips both.
      const layer = on.querySelector('[data-icon-fx-layer=glyph]') as HTMLElement;
      const svg = layer.firstElementChild as SVGSVGElement;
      expect(svg.getAttribute('data-selected-art'), g).toBe(g);
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('class')).toContain('absolute');
      expect(svg.getAttribute('class')).toContain('inset-0');
      expect(layer.className.split(' ')).toContain('relative');
      expect(svg.nextElementSibling).toBe(glyph);
      expect(on.textContent, g).toBe(g);
    }
    // No art at a size over its limit, nor for a glyph without an entry: the font's form.
    const big = mount(<LiveIcon size={48} filled>forum</LiveIcon>);
    expect(big.querySelector('[data-selected-art]')).toBeNull();
    expect((big.querySelector('[class*="symbols"]') as HTMLElement).dataset.iconFilled).toBe(iconFillForm('forum'));
    const home = mount(<LiveIcon className="text-[20px]" filled>home</LiveIcon>);
    expect(home.querySelector('[data-selected-art]')).toBeNull();
    // Unselected: no art, no hook.
    const off = mount(<LiveIcon className="text-[20px]">forum</LiveIcon>);
    expect(off.querySelector('[data-selected-art]')).toBeNull();
    expect(off.querySelector('[data-icon-filled]')).toBeNull();
  });

  it('names its story and glyph for the player and for probes; no story, and a selected icon, hold still', () => {
    const live = mount(<LiveIcon>monitoring</LiveIcon>).querySelector('[data-icon-fx]') as HTMLElement;
    expect(live.getAttribute('data-icon-fx')).toBe('story');
    expect(live.getAttribute('data-icon-fx-glyph')).toBe('monitoring');
    expect(mount(<LiveIcon effect="none">monitoring</LiveIcon>).querySelector('[data-icon-fx]')!.getAttribute('data-icon-fx')).toBe('none');
    expect(mount(<LiveIcon>bookmark</LiveIcon>).querySelector('[data-icon-fx]')!.getAttribute('data-icon-fx')).toBe('none');
    // A panel glyph names its story exactly when its file exports one (the rest hold still until authored).
    for (const [g, s] of Object.entries(ICON_STORIES)) expect(mount(<LiveIcon>{g}</LiveIcon>).querySelector('[data-icon-fx]')!.getAttribute('data-icon-fx'), g).toBe(s ? 'story' : 'none');
    // A selected icon plays its story's selected telling, and says so (`data-icon-fx-selected`).
    const selMon = mount(<LiveIcon filled>monitoring</LiveIcon>).querySelector('[data-icon-fx]')!;
    expect(selMon.getAttribute('data-icon-fx')).toBe(ICON_STORIES.monitoring?.selected ? 'story' : 'none');
    expect(selMon.hasAttribute('data-icon-fx-selected')).toBe(!!ICON_STORIES.monitoring?.selected);
    expect(mount(<LiveIcon>monitoring</LiveIcon>).querySelector('[data-icon-fx]')!.hasAttribute('data-icon-fx-selected')).toBe(false);
    expect(mount(<LiveIcon filled>rocket_launch</LiveIcon>).querySelector('[data-icon-fx]')!.getAttribute('data-icon-fx')).toBe('story');
  });

  it('stacks the extras in one aria-hidden SVG over the glyph, hidden at rest, unclipped (the reach), adding no text; none without extras', () => {
    const host = mount(<button type="button" aria-label="Deployments"><LiveIcon className="text-[20px]">rocket_launch</LiveIcon></button>);
    const svg = host.querySelector('[data-icon-fx-layer=extras]') as SVGSVGElement;
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('viewBox')).toBe('0 0 100 100');
    expect(svg.getAttribute('class')).toContain('pointer-events-none');
    // It does not clip at its viewBox: an extra may paint up to the reach past the box. It adds no layout.
    expect(svg.getAttribute('class')).toContain('overflow-visible');
    expect(svg.getAttribute('class')).not.toContain('overflow-hidden');
    expect(svg.getAttribute('class')).toContain('absolute');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    const paths = [...svg.querySelectorAll('path')];
    expect(paths.length).toBe(ICON_STORIES.rocket_launch!.extras!.length);
    ICON_STORIES.rocket_launch!.extras!.forEach((x, i) => {
      const path = paths[i];
      expect(path.getAttribute('opacity')).toBe('0');
      expect(path.getAttribute('pathLength')).toBe('1');
      expect(path.getAttribute('stroke-dasharray')).toBe('1 2');
      // A stroke hides dashed out of view; a filled spark is not dashed and hides by its opacity alone.
      expect(path.getAttribute('stroke-dashoffset')).toBe(x.fill ? '0' : '1.001');
    });
    // No text: the button reads as the glyph's name once, as a plain <Icon> gives; no echo copy any more.
    expect(host.querySelector('button')!.textContent).toBe('rocket_launch');
    expect(host.querySelector('[data-icon-fx-layer=echo]')).toBeNull();
    expect(host.querySelectorAll('[class*="symbols"]').length).toBe(1);
    // At rest no layer carries a transform or an origin (a turn, the one transform a story may use, lives in its keyframes).
    const glyphLayer = host.querySelector('[data-icon-fx-layer=glyph]') as HTMLElement;
    expect(glyphLayer.style.transform).toBe('');
    expect(glyphLayer.style.transformOrigin).toBe('');
    expect(mount(<LiveIcon>monitoring</LiveIcon>).querySelector('[data-icon-fx-layer=extras]')).toBeNull();
    // A selected icon draws its selected telling's extras (covers included: hidden at rest, not dashed out of view).
    expect(mount(<LiveIcon filled>rocket_launch</LiveIcon>).querySelector('[data-icon-fx-layer=extras]')).not.toBeNull();
    for (const [g, s] of Object.entries(ICON_STORIES)) {
      const telling = s && selectedTellingOf(s);
      const svg = mount(<LiveIcon className="text-[20px]" filled>{g}</LiveIcon>).querySelector('[data-icon-fx-layer=extras]');
      expect(svg?.querySelectorAll('path').length ?? 0, g).toBe(telling?.extras?.length ?? 0);
      telling?.extras?.forEach((x, i) => {
        const path = svg!.querySelectorAll('path')[i];
        expect(path.getAttribute('opacity'), g).toBe('0');
        if (x.how === 'cover') expect(path.getAttribute('stroke-dashoffset'), g).toBe('0');
        if (x.cap) expect(path.getAttribute('stroke-linecap'), g).toBe(x.cap);
      });
    }
  });

  it('draws a plain <Icon> with effect={false}', () => {
    const plain = mount(<LiveIcon effect={false} className="text-[20px]" filled>home</LiveIcon>);
    const ref = mount(<Icon className="text-[20px]" filled>home</Icon>);
    expect(plain.innerHTML).toBe(ref.innerHTML);
    expect(plain.querySelector('[data-icon-fx]')).toBeNull();
  });

  it('wraps a non-glyph mark with the mark story: its ring is drawn, with no copy and no permanent layer', () => {
    const host = mount(<LiveMark className="size-5"><span data-testid="avatar">A</span></LiveMark>);
    const live = host.querySelector('[data-icon-fx]') as HTMLElement;
    expect(live.hasAttribute('data-icon-fx-mark')).toBe(true);
    expect(live.getAttribute('data-icon-fx')).toBe('story');
    const layer = live.querySelector('[data-icon-fx-layer=glyph]') as HTMLElement;
    expect(layer.querySelector('[data-testid=avatar]')).not.toBeNull();
    expect(live.querySelector('[data-icon-fx-layer=echo]')).toBeNull();
    expect(layer.style.willChange).toBe('');
    expect(mount(<LiveMark effect={false}><span>A</span></LiveMark>).querySelector('[data-icon-fx]')).toBeNull();
  });
});
