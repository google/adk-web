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

// Guards the mark that draws itself (a loading animation in the icon engine; an inline interactive vector mascot): at
// rest it is the decorative ADK vector mascot in one layer; asked to draw at mount, the layer plays the
// story once, as the icon engine plays its stories (linear, `fill: 'none'`, so nothing stays on the element), from the
// first paint, and stops when it unmounts. The outer layer never carries an opacity, a filter or a transform.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BrandMarkDrawn } from '../BrandMarkDrawn.tsx';
import { ACC_BRAND_MARK_CLOCK_MS, brandMarkDrawKeyframes } from '../brandMarkStory.ts';

// jsdom has no Web Animations API: the tests supply it on the outer span.
const cancel = vi.fn();
const animate = vi.fn((..._args: unknown[]) => ({ cancel }));
const spanProto = HTMLSpanElement.prototype as unknown as { animate?: unknown };

beforeEach(() => {
  spanProto.animate = animate;
});
afterEach(() => {
  cleanup();
  delete spanProto.animate;
  animate.mockClear();
  cancel.mockClear();
});

const layerOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-mark]')!;

describe('the mark that draws itself', () => {
  it('is the decorative vector mascot in one layer at rest: its size, its classes, decorative, no story', () => {
    const { container } = render(<BrandMarkDrawn size={72} className="block max-w-none" draws={false} data-mark="" />);
    const layer = layerOf(container);
    expect(container.firstElementChild).toBe(layer);
    expect(layer.tagName).toBe('SPAN');
    expect(layer.className).toBe('block');
    expect(layer.children.length).toBe(1);
    const svg = layer.querySelector('svg[data-acc-brand-mascot]')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 32 32');
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['72', '72']);
    expect(svg.getAttribute('class')).toContain('block max-w-none');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(animate).not.toHaveBeenCalled();
    expect(layer.getAttribute('style')).toBeNull();
  });

  it('plays the story once on its layer as it mounts: the clip alone, linear, nothing left behind', () => {
    const { container } = render(<BrandMarkDrawn size={54} draws data-mark="" />);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.instances[0]).toBe(layerOf(container));
    const [keyframes, options] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions];
    expect(keyframes).toBe(brandMarkDrawKeyframes());
    expect(options).toEqual({ duration: ACC_BRAND_MARK_CLOCK_MS, easing: 'linear', fill: 'none' });
    // The layer itself is never styled: no opacity, filter or transform to move, fade or blur the mark.
    expect(layerOf(container).getAttribute('style')).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('stops with its mark: a story is cancelled on unmount', () => {
    const drawn = render(<BrandMarkDrawn size={54} draws data-mark="" />);
    drawn.unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('reads `draws` at mount alone: a later change, a new size or a new class starts no story', () => {
    const { container, rerender } = render(<BrandMarkDrawn size={54} draws={false} data-mark="" />);
    rerender(<BrandMarkDrawn size={96} className="block" draws data-mark="" />);
    expect(animate).not.toHaveBeenCalled();
    expect(container.querySelector('svg[data-acc-brand-mascot]')!.getAttribute('width')).toBe('96');
  });

  it('is simply there where the browser has no Web Animations API', () => {
    delete spanProto.animate;
    const { container } = render(<BrandMarkDrawn size={54} draws data-mark="" />);
    expect(container.querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
    expect(layerOf(container).getAttribute('style')).toBeNull();
  });
});
