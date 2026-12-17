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

// A wide table's scroller draws a thumb that is hidden at rest and shows while it scrolls; one that fits draws none.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ScrollX } from '../PageFrame.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const widths = (scroll: number, client: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scroll);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(client);
};

describe('AdkScrollX', () => {
  it('hides the thumb at rest when the table is wider than its box', () => {
    widths(900, 390);
    render(<ScrollX><table /></ScrollX>);

    const thumb = document.querySelector('[data-scroll-thumb]');
    expect(thumb).toBeTruthy();
    expect(thumb!.className).toContain('opacity-0');
    expect(thumb!.className).not.toContain('opacity-40');
    // An overflowing table exposes a right-edge fade overlay sized to the 8px gutter outside a card without masking.
    const scroller = document.querySelector<HTMLElement>('[data-scroll-edges="right"]');
    expect(scroller).toBeTruthy();
    expect(scroller!.style.maskImage).toBe('');
    const fade = document.querySelector<HTMLElement>('[data-scroll-fade="right"]');
    expect(fade).toBeTruthy();
    expect(fade!.className).toContain('w-2');
    expect(fade!.className).not.toContain('w-5');
  });

  it('sizes the overflow fade overlay to the 20px card gutter inside a SectionCard', () => {
    widths(900, 390);
    render(
      <SectionCard>
        <ScrollX>
          <table />
        </ScrollX>
      </SectionCard>,
    );

    const fade = document.querySelector<HTMLElement>('[data-scroll-fade="right"]');
    expect(fade).toBeTruthy();
    expect(fade!.className).toContain('w-5');
  });

  it('shows no thumb when the table fits', () => {
    widths(390, 390);
    render(<ScrollX><table /></ScrollX>);

    expect(document.querySelector('[data-scroll-thumb]')).toBeNull();
    expect(document.querySelector('[data-scroll-edges]')).toBeNull();
    expect(document.querySelector('[data-scroll-fade]')).toBeNull();
  });
});
