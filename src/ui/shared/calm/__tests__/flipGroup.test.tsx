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

// Guards the swap glide: when the order a group shows changes, a marked child
// glides from where its key was drawn to where it is drawn now, and a child whose words change with the order (a chip
// that now names the other run) fades in where it lands instead of crossing its neighbour.
import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlipGroup } from '../../../../platform/shared/calm/FlipGroup.tsx';

/** Compare's chip row in miniature: the baseline chip, a label, the other run's chip. */
const Row: React.FC<{ order: string[]; reduce?: boolean }> = ({ order, reduce = false }) => (
  <FlipGroup flipKey={order.join(',')} reduce={reduce}>
    <span id="base" data-acc-flip={order[0]} data-acc-flip-fade="" />
    <span id="label" data-acc-flip="label" />
    <span key={order[1]} data-acc-flip={order[1]} data-acc-flip-fade="" />
  </FlipGroup>
);

/** Each item as wide as its key says, laid out left to right. */
const WIDTH: Record<string, number> = { a: 100, b: 300, label: 50 };
const rect = (left: number, width: number) => ({ x: left, y: 0, left, top: 0, width, height: 36, right: left + width, bottom: 36, toJSON: () => ({}) }) as DOMRect;

let animate: ReturnType<typeof vi.fn>;
beforeEach(() => {
  animate = vi.fn(() => ({ onfinish: null, cancel: vi.fn() }));
  Object.assign(Element.prototype, { animate });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const key = (this as HTMLElement).dataset?.accFlip;
    if (!key) return rect(0, 0);
    const before = [...this.parentElement!.children].slice(0, [...this.parentElement!.children].indexOf(this));
    return rect(
      before.reduce((x, el) => x + WIDTH[(el as HTMLElement).dataset.accFlip ?? ''], 0),
      WIDTH[key],
    );
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'animate');
});

const framesOf = (el: Element) => (animate.mock.calls as unknown as [Keyframe[]][]).find((_, i) => (animate.mock.contexts as unknown[])[i] === el)?.[0];

describe('AccFlipGroup (`[swap glide]`)', () => {
  it('glides a label to its new place and fades in the chips that now name the other runs', () => {
    const { rerender } = render(<Row order={['a', 'b']} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<Row order={['b', 'a']} />);
    // The label sat after the 100px chip and now sits after the 300px one: it starts 200px back and travels.
    const label = framesOf(document.getElementById('label')!)!;
    expect(label[0].transform).toBe('translate(-200px, 0px)');
    expect(label.at(-1)!.transform).toBe('none');
    expect(label[0]).not.toHaveProperty('opacity');
    // The chips fade in where they land, in place.
    for (const chip of document.querySelectorAll('[data-acc-flip-fade]')) {
      const frames = framesOf(chip)!;
      expect(frames[0].opacity).toBe(0);
      expect(frames.at(-1)!.opacity).toBe(1);
      expect(frames[0]).not.toHaveProperty('transform');
    }
  });

  it('moves nothing when the order holds, or under reduced motion', () => {
    const { rerender } = render(<Row order={['a', 'b']} />);
    rerender(<Row order={['a', 'b']} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<Row order={['b', 'a']} reduce />);
    expect(animate).not.toHaveBeenCalled();
  });
});
