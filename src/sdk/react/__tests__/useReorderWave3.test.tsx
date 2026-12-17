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

// useReorder review fixes: a
// controlled owner that refuses a drop hears no false drop and gets its order back with the cancel's words; and
// a render measures nothing into the engine and schedules no frame (the commit takes the measurement).
import React, { useInsertionEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { SDK_REORDER_MESSAGES } from '../../../copy/sdkDrag.ts';
import { press } from '../../testing/input.ts';
import { useReorder, type UseReorderOptions } from '../useReorder.ts';

const run = (step: () => Promise<void>) => act(step);
const LABELS: Record<string, string> = { a: 'Alpha', b: 'Bravo', c: 'Charlie' };
let animate: ReturnType<typeof vi.fn>;
let said: string[];

beforeEach(() => {
  said = [];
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

let phase: 'render' | 'commit' = 'commit';

const List: React.FC<UseReorderOptions> = (options) => {
  // eslint-disable-next-line react-hooks/globals -- the test marks the render phase to catch work scheduled in it
  phase = 'render';
  const { order, itemProps, handleProps } = useReorder({ announce: (text) => said.push(text), announceDelay: 0, ...options });
  // Insertion effects run after the render, before layout effects: the end of the render phase.
  useInsertionEffect(() => {
    phase = 'commit';
  });
  return (
    <ul>
      {order.map((key) => (
        <li key={key} {...itemProps(key)}>
          <span>{LABELS[key]}</span>
          <button type="button" aria-label={`Move ${LABELS[key]}`} {...handleProps(key)}>
            ::
          </button>
        </li>
      ))}
    </ul>
  );
};

const shown = () => screen.getAllByRole('listitem').map((li) => li.textContent?.replace('::', ''));
const grip = (label: string) => screen.getByRole('button', { name: `Move ${label}` });

describe('XF-05: a controlled owner that refuses a drop', () => {
  it('says no drop while the owner keeps its order, then puts it back with the cancel’s words', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<List value={['a', 'b', 'c']} keyboard="grab" settleTimeout={100} onValueChange={() => {}} />);
    await act(async () => grip('Alpha').focus());
    const key = (name: string) => act(async () => void grip('Alpha').dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
    await key(' ');
    await key('ArrowDown');
    said.length = 0;
    await key(' ');
    await act(async () => void vi.advanceTimersByTime(50));
    expect(said.join(' ')).not.toContain('moved to');
    expect(said.join(' ')).not.toContain('Dropped');
    await act(async () => void vi.advanceTimersByTime(60));
    expect(shown()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(said.at(-1)).toBe(SDK_REORDER_MESSAGES.cancel({ label: 'Alpha', count: 1, position: 1, total: 3 }));
  });

  it('puts the order back at once when the owner calls details.cancel()', async () => {
    render(<List value={['a', 'b', 'c']} keyboard="grab" onValueChange={(_order, details) => details.cancel()} />);
    await act(async () => grip('Alpha').focus());
    await press(document, ' ', run);
    await press(document, 'ArrowDown', run);
    said.length = 0;
    await press(document, ' ', run);
    expect(shown()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(said).toEqual([SDK_REORDER_MESSAGES.cancel({ label: 'Alpha', count: 1, position: 1, total: 3 })]);
  });

  it('says the drop once an accepting owner renders the new order', async () => {
    const Owner: React.FC = () => {
      const [value, setValue] = useState(['a', 'b', 'c']);
      return <List value={value} keyboard="grab" onValueChange={setValue} />;
    };
    render(<Owner />);
    await act(async () => grip('Alpha').focus());
    await press(document, ' ', run);
    await press(document, 'ArrowDown', run);
    said.length = 0;
    await press(document, ' ', run);
    expect(shown()).toEqual(['Bravo', 'Alpha', 'Charlie']);
    expect(said).toEqual([SDK_REORDER_MESSAGES.drop({ label: 'Alpha', count: 1, position: 2, total: 3 })]);
  });
});

describe('XF-15 part 1: a render schedules nothing', () => {
  it('a host reorder schedules no frame in render, and still glides in the commit', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const inRender: number[] = [];
    raf.mockImplementation((callback) => {
      if (phase === 'render') inRender.push(1);
      return window.setTimeout(() => callback(performance.now()), 16) as unknown as number;
    });
    const { rerender } = render(<List value={['a', 'b', 'c']} onValueChange={() => {}} />);
    animate.mockClear();
    await act(async () => void rerender(<List value={['c', 'a', 'b']} onValueChange={() => {}} />));
    expect(inRender).toEqual([]);
    expect(shown()).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(animate.mock.calls.some(([, timing]) => (timing as KeyframeAnimationOptions).duration === 320)).toBe(true);
  });
});

describe('XG-05 and XF-16: item refs tear down', () => {
  let refs: Record<string, React.RefCallback<HTMLElement>> = {};
  const Forwarded: React.FC<{ keys: string[]; user: React.RefObject<HTMLElement | null> }> = ({ keys, user }) => {
    const { order, itemProps } = useReorder({ value: keys, onValueChange: () => {}, keyboard: 'direct' });
    return (
      <ul>
        {order.map((key) => {
          const { ref, ...rest } = itemProps(key, key === 'a' ? { ref: user } : undefined);
          // eslint-disable-next-line react-hooks/immutability -- the test keeps each item's ref to call it as a forwarder would
          refs[key] = ref;
          return (
            <li key={key} {...rest} ref={ref}>
              {LABELS[key]}
            </li>
          );
        })}
      </ul>
    );
  };

  it('a forwarder that calls the ref with null detaches the item and the user ref', () => {
    refs = {};
    const user = React.createRef<HTMLElement>();
    render(<Forwarded keys={['a', 'b', 'c']} user={user} />);
    expect(user.current).toBe(screen.getByText('Alpha'));
    // The kit Tooltip forwards its child's ref and calls it with null instead of running the cleanup React gave it.
    act(() => void refs.a(null));
    expect(user.current).toBeNull();
    act(() => void refs.a(screen.getByText('Alpha')));
    expect(user.current).toBe(screen.getByText('Alpha'));
  });

  it('drops the entry of a key that left, so a key that comes back gets a fresh ref', async () => {
    refs = {};
    const user = React.createRef<HTMLElement>();
    const { rerender } = render(<Forwarded keys={['a', 'b', 'c']} user={user} />);
    const first = refs.a;
    rerender(<Forwarded keys={['b', 'c']} user={user} />);
    await act(async () => {
      await Promise.resolve();
    });
    rerender(<Forwarded keys={['a', 'b', 'c']} user={user} />);
    expect(refs.a).not.toBe(first);
    expect(user.current).toBe(screen.getByText('Alpha'));
  });
});

describe('XF-10: a parent hears what the grip did with a key', () => {
  it('a parent onKeyDown sees isDefaultPrevented() after a key move', async () => {
    const seen: boolean[] = [];
    render(
      <div onKeyDown={(event) => seen.push(event.isDefaultPrevented())}>
        <List defaultValue={['a', 'b', 'c']} keyboard="direct" />
      </div>,
    );
    await act(async () => grip('Alpha').focus());
    await press(document, 'ArrowDown', run);
    expect(seen).toEqual([true]);
  });
});
