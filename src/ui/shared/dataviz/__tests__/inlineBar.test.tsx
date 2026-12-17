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

// The subtle bar behind a name or number. It reads only the palette tokens, clamps its share, takes a
// status pop as a quiet tint, hides from assistive tech, and drops its ease under reduced motion.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InlineBar, inlineBarFill, inlineBarShare } from '../InlineBar.tsx';
import { VIZ_BAR, VIZ_POP } from '../viz.ts';

const fillOf = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-acc-inline-bar-fill]')!;

describe('InlineBar', () => {
  it('draws the share as a bar under its content, on the palette track, hidden from assistive tech', () => {
    const { container } = render(<InlineBar value={0.4}>support_agent</InlineBar>);
    expect(screen.getByText('support_agent')).toBeInTheDocument();
    const track = container.querySelector<HTMLElement>('[data-acc-inline-bar-track]')!;
    expect(track.getAttribute('aria-hidden')).toBe('true');
    expect(track.style.backgroundColor).toBe(VIZ_BAR.track);
    const fill = fillOf(container);
    expect(fill.style.width).toBe('40%');
    expect(fill.style.backgroundColor).toBe('var(--acc-bar)');
  });

  it('divides by max and clamps to 0..1', () => {
    expect(inlineBarShare(30, 120)).toBe(0.25);
    expect(inlineBarShare(2)).toBe(1);
    expect(inlineBarShare(-1)).toBe(0);
    expect(inlineBarShare(Number.NaN)).toBe(0);
    expect(inlineBarShare(5, 0)).toBe(0);
    const { container } = render(<InlineBar value={30} max={120}>30</InlineBar>);
    expect(fillOf(container).style.width).toBe('25%');
  });

  it('tints a toned bar with the palette pop, never a raw color', () => {
    expect(VIZ_POP).toEqual({ accent: 'var(--acc-pop)', good: 'var(--acc-pop-good)', warn: 'var(--acc-pop-warn)', bad: 'var(--acc-pop-bad)' });
    expect(VIZ_BAR).toEqual({ fill: 'var(--acc-bar)', track: 'var(--acc-bar-track)' });
    for (const tone of ['good', 'warn', 'bad', 'accent'] as const) {
      expect(inlineBarFill(tone)).toMatch(/^color-mix\(in srgb, var\(--acc-pop(-good|-warn|-bad)?\) \d+%, transparent\)$/);
    }
    expect(inlineBarFill('bad')).toContain('var(--acc-pop-bad)');
    expect(inlineBarFill('accent')).toContain('var(--acc-pop)');
    const { container } = render(<InlineBar value={0.9} tone="bad">9%</InlineBar>);
    expect(fillOf(container).dataset.tone).toBe('bad');
  });

  it('eases a width change and drops the ease under reduced motion', () => {
    const { container } = render(<InlineBar value={0.5} />);
    const cls = fillOf(container).className;
    expect(cls).toContain('transition-[width]');
    expect(cls).toContain('motion-reduce:transition-none');
  });
});
