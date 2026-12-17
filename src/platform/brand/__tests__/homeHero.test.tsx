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

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { motion } from 'framer-motion';
import { ACC_ONB_PRODUCT } from '../../../copy.ts';
import { ACC_LATE_ANIMATE, ACC_LATE_INITIAL } from '../../../ui/shared/motion.ts';
import { HomeHero } from '../HomeHero.tsx';
import { ACC_BRAND_MARK_CLOCK_MS, brandMarkDrawKeyframes } from '../brandMarkStory.ts';

const drawMark = vi.fn((..._args: unknown[]) => ({ cancel: () => {} }));
const spanProto = HTMLSpanElement.prototype as unknown as { animate?: unknown };
beforeEach(() => {
  spanProto.animate = drawMark;
});

const motionPref = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motionPref.reduce,
}));

afterEach(() => {
  cleanup();
  motionPref.reduce = false;
  delete spanProto.animate;
  drawMark.mockClear();
});

const hero = (initial: 'hidden' | typeof ACC_LATE_INITIAL | false = 'hidden') =>
  render(
    <motion.h1 initial={initial} animate={initial === ACC_LATE_INITIAL ? ACC_LATE_ANIMATE : 'visible'} className="flex flex-col items-center">
      <HomeHero name={ACC_ONB_PRODUCT} />
    </motion.h1>,
  );
const markOf = () => document.querySelector<HTMLElement>('[data-acc-hero-mark]')!;
const wordsOf = () => [...document.querySelectorAll<HTMLElement>('[data-acc-hero-name] .inline-block')];

describe('AccHomeHero', () => {
  it('puts the mascot mark first over the name and gives the heading its name once', () => {
    hero();
    const h1 = screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT });
    const mark = h1.querySelector('[data-acc-hero-mark]')!;
    expect(h1.firstElementChild).toBe(mark);
    const mascot = mark.querySelector('svg[data-acc-brand-mascot]')!;
    expect(mascot.getAttribute('aria-hidden')).toBe('true');
    const classes = (mascot.getAttribute('class') ?? '').split(' ');
    expect(classes).toContain('size-[112px]');
    const words = h1.querySelector('[data-acc-hero-name]')!;
    expect(words.getAttribute('aria-hidden')).toBe('true');
    expect([...words.querySelectorAll('.inline-block')].map((w) => w.textContent)).toEqual(['Agent', 'Command', 'Center']);
    expect(words.className).toContain('max-sm:flex-wrap');
  });

  it('starts every word blurred and transparent, then ends them sharp', async () => {
    hero();
    const words = wordsOf();
    expect(words).toHaveLength(3);
    for (const el of words) {
      expect(el.style.opacity).toBe('0');
      expect(el.style.filter).toMatch(/blur\(\dpx\)/);
    }
    await vi.waitFor(
      () => {
        for (const el of words) {
          expect(el.style.opacity).toBe('1');
          expect(el.style.filter).toBe('blur(0px)');
        }
      },
      { timeout: 3000 },
    );
  });

  it('draws the mark in place as the page enters without opacity, filter, or transform', async () => {
    hero();
    const mark = markOf();
    expect(drawMark).toHaveBeenCalledTimes(1);
    expect(drawMark.mock.instances[0]).toBe(mark);
    expect(drawMark.mock.calls[0]).toEqual([brandMarkDrawKeyframes(), { duration: ACC_BRAND_MARK_CLOCK_MS, easing: 'linear', fill: 'none' }]);
    expect(mark.getAttribute('style')).toBeNull();
    await vi.waitFor(() => expect(wordsOf()[2].style.opacity).toBe('1'), { timeout: 3000 });
    expect(mark.getAttribute('style')).toBeNull();
    expect(drawMark).toHaveBeenCalledTimes(1);
  });

  it('arrives at rest when the page arrives settled or late without drawing', () => {
    hero(false);
    for (const el of wordsOf()) {
      expect(el.style.opacity).toBe('1');
      expect(el.style.filter).toBe('blur(0px)');
    }
    expect(markOf().querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
    expect(markOf().getAttribute('style')).toBeNull();
    expect(drawMark).not.toHaveBeenCalled();

    cleanup();
    hero(ACC_LATE_INITIAL);
    expect(markOf().querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
    expect(drawMark).not.toHaveBeenCalled();
  });

  it('draws the mascot mark and plain label at rest under reduced motion', () => {
    motionPref.reduce = true;
    hero();
    const h1 = screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT });
    expect(h1.querySelector('[data-acc-hero-name]')).toBeNull();
    expect(h1.firstElementChild).toBe(markOf());
    expect(h1.querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
    expect(h1.textContent).toBe(ACC_ONB_PRODUCT);
    expect(drawMark).not.toHaveBeenCalled();
    expect(markOf().getAttribute('style')).toBeNull();
  });
});
