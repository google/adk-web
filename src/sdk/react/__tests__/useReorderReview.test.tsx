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

// useReorder findings of the wave-1 reorder review (dom project): the audio prime reaches `feedback.prime` (R5), a
// controlled order the owner changes itself glides (R10), a key move keeps the grip focused through the render that
// moves its item (R18), a new user ref gets the element (R21), and object options merge over the preset's (R8).
import React, { useRef, useState, type Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Feedback } from '../../core/kernel/feedback.ts';
import { useReorder, type UseReorderOptions } from '../useReorder.ts';

const LABELS: Record<string, string> = { a: 'Alpha', b: 'Bravo', c: 'Charlie' };
let animate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  animate = vi.fn(() => ({ id: '', cancel: vi.fn(), addEventListener: (_type: string, listener: () => void) => queueMicrotask(listener) }));
  (Element.prototype as unknown as { animate: unknown }).animate = animate;
  (Element.prototype as unknown as { getAnimations: unknown }).getAnimations = () => [];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const item = this.closest('li');
    const i = item?.parentElement ? [...item.parentElement.children].indexOf(item) : 0;
    return { left: 0, top: i * 50, width: 200, height: 40, right: 200, bottom: i * 50 + 40, x: 0, y: i * 50, toJSON: () => ({}) } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

const List: React.FC<UseReorderOptions & { itemRef?: Ref<HTMLElement> }> = ({ itemRef, ...options }) => {
  const { order, itemProps, handleProps } = useReorder({ keyboard: 'direct', ...options });
  return (
    <ul>
      {order.map((key) => (
        <li key={key} {...itemProps(key, key === 'a' && itemRef ? { ref: itemRef } : undefined)}>
          <span>{LABELS[key]}</span>
          <button type="button" aria-label={`Move ${LABELS[key]}`} {...handleProps(key)}>
            ::
          </button>
        </li>
      ))}
    </ul>
  );
};

const grip = (label: string) => screen.getByRole('button', { name: `Move ${label}` });

describe('useReorder review fixes', () => {
  it('R5: a press primes the audio through feedback.prime', () => {
    const prime = vi.fn();
    const feedback: Feedback & { prime: () => void } = { cue: vi.fn(), reducedMotion: () => false, prime };
    render(<List defaultValue={['a', 'b', 'c']} preset="pickOrder" feedback={feedback} />);
    fireEvent.pointerDown(grip('Alpha'), { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 10, clientY: 10 });
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('R10: an order the controlled owner changes itself glides on the spring', () => {
    const Owner: React.FC = () => {
      const [order, setOrder] = useState(['a', 'b', 'c']);
      return (
        <>
          <button type="button" data-testid="swap" onClick={() => setOrder(['c', 'b', 'a'])} />
          <List value={order} onValueChange={setOrder} />
        </>
      );
    };
    render(<Owner />);
    animate.mockClear();
    fireEvent.click(screen.getByTestId('swap'));
    const glides = animate.mock.calls.filter(([, timing]) => (timing as KeyframeAnimationOptions).duration === 320);
    expect(glides.length).toBeGreaterThanOrEqual(2);
  });

  it('R18: an arrow key keeps focus on the grip through the render that moves its item, in the same commit', () => {
    const Owner: React.FC = () => {
      const [order, setOrder] = useState(['a', 'b', 'c']);
      return <List value={order} onValueChange={setOrder} />;
    };
    render(<Owner />);
    act(() => grip('Alpha').focus());
    fireEvent.keyDown(grip('Alpha'), { key: 'ArrowDown' });
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.replace('::', ''))).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(document.activeElement).toBe(grip('Alpha'));
  });

  it('R21: a new ref for the same item receives the element', () => {
    const Owner: React.FC<{ which: 0 | 1 }> = ({ which }) => {
      const first = useRef<HTMLElement | null>(null);
      const second = useRef<HTMLElement | null>(null);
      return (
        <>
          <List defaultValue={['a', 'b']} itemRef={which === 0 ? first : second} />
          <button type="button" data-testid="probe" onClick={() => ((document.body as unknown as { probe: unknown }).probe = { first: first.current, second: second.current })} />
        </>
      );
    };
    const { rerender } = render(<Owner which={0} />);
    rerender(<Owner which={1} />);
    fireEvent.click(screen.getByTestId('probe'));
    const probe = (document.body as unknown as { probe: { first: HTMLElement | null; second: HTMLElement | null } }).probe;
    expect(probe.second?.tagName).toBe('LI');
    expect(probe.first).toBeNull();
  });
});
