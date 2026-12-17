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

// useReorder and useDrag in React (dom project): uncontrolled and controlled orders, cancel, presets, the glide in a
// layout effect, a pointer drag, StrictMode, unmount cleanup, and checkPattern('reorder') on the gallery demo.
import React, { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { demo as reorderDemo } from '../../gallery/demos/reorder.demo.tsx';
import { checkPattern } from '../../testing/checkPattern.ts';
import { formatReport } from '../../testing/engine.ts';
import { press } from '../../testing/input.ts';
import { useDrag, type UseDragOptions } from '../useDrag.ts';
import { useReorder, type UseReorderOptions } from '../useReorder.ts';

const run = (step: () => Promise<void>) => act(step);
const LABELS: Record<string, string> = { a: 'Alpha', b: 'Bravo', c: 'Charlie', d: 'Delta' };
let animate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  animate = vi.fn(() => ({ id: '', cancel: vi.fn(), addEventListener: (_type: string, listener: () => void) => queueMicrotask(listener) }));
  (Element.prototype as unknown as { animate: unknown }).animate = animate;
  (Element.prototype as unknown as { getAnimations: unknown }).getAnimations = () => [];
  // jsdom has no layout: an item's box follows its place among its siblings.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const index = this.parentElement ? [...this.parentElement.children].indexOf(this) : 0;
    const item = this.closest('li');
    const i = item?.parentElement ? [...item.parentElement.children].indexOf(item) : index;
    return { left: 0, top: i * 50, width: 200, height: 40, right: 200, bottom: i * 50 + 40, x: 0, y: i * 50, toJSON: () => ({}) } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

const List: React.FC<UseReorderOptions> = (options) => {
  const { order, itemProps, handleProps } = useReorder({ keyboard: 'direct', ...options });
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

describe('useReorder', () => {
  it('reorders an uncontrolled list with keys on the grip, keeps focus there, and glides before paint', async () => {
    const onValueChange = vi.fn();
    render(<List defaultValue={['a', 'b', 'c', 'd']} onValueChange={onValueChange} />);
    await act(async () => grip('Alpha').focus());
    await press(document, 'ArrowDown', run);
    expect(shown()).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta']);
    expect(onValueChange).toHaveBeenCalledWith(['b', 'a', 'c', 'd'], expect.objectContaining({ reason: 'keyboard-move', source: 'keyboard', key: 'a', from: 0, to: 1 }));
    expect(document.activeElement).toBe(grip('Alpha'));
    expect(animate.mock.calls.some(([, timing]) => (timing as KeyframeAnimationOptions).duration === 320)).toBe(true);
    expect(grip('Alpha').getAttribute('data-sdk-reorder-handle')).toBe('a');
  });

  it('lets onValueChange cancel an uncontrolled move', async () => {
    render(<List defaultValue={['a', 'b', 'c']} onValueChange={(_order, details) => details.cancel()} />);
    await act(async () => grip('Alpha').focus());
    await press(document, 'ArrowDown', run);
    expect(shown()).toEqual(['Alpha', 'Bravo', 'Charlie']);
  });

  it('follows a controlled value, and keeps the owner order when the owner refuses', async () => {
    const Controlled: React.FC<{ accept: boolean }> = ({ accept }) => {
      const [value, setValue] = useState(['a', 'b', 'c']);
      return <List value={value} onValueChange={(order) => accept && setValue(order)} />;
    };
    const { rerender } = render(<Controlled accept />);
    await act(async () => grip('Charlie').focus());
    await press(document, 'Home', run);
    expect(shown()).toEqual(['Charlie', 'Alpha', 'Bravo']);
    rerender(<Controlled accept={false} />);
    await act(async () => grip('Charlie').focus());
    await press(document, 'End', run);
    expect(shown()).toEqual(['Charlie', 'Alpha', 'Bravo']);
  });

  it('takes a preset: key metrics move with Up, Down, Left and Right', async () => {
    render(<List defaultValue={['a', 'b', 'c']} preset="keyMetrics" />);
    await act(async () => grip('Alpha').focus());
    await press(document, 'ArrowRight', run);
    await press(document, 'ArrowDown', run);
    expect(shown()).toEqual(['Bravo', 'Charlie', 'Alpha']);
  });

  it('drags with the pointer in StrictMode and commits once on release', async () => {
    const onValueChange = vi.fn();
    render(
      <StrictMode>
        <List defaultValue={['a', 'b', 'c', 'd']} onValueChange={onValueChange} />
      </StrictMode>,
    );
    const target = grip('Alpha');
    fireEvent.pointerDown(target, { clientX: 100, clientY: 20, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true });
    await act(async () => {
      fireEvent.pointerMove(document, { clientX: 100, clientY: 30, pointerId: 1, pointerType: 'mouse', buttons: 1 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      fireEvent.pointerMove(document, { clientX: 100, clientY: 125, pointerId: 1, pointerType: 'mouse', buttons: 1 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.querySelector('[data-drag-preview]')).not.toBeNull();
    expect(shown()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta']);
    await act(async () => {
      fireEvent.pointerUp(document, { clientX: 100, clientY: 125, pointerId: 1, pointerType: 'mouse' });
    });
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0][1]).toMatchObject({ reason: 'drag', source: 'mouse' });
  });

  it('removes the ghost and its listeners when unmounted mid-drag', async () => {
    const { unmount } = render(<List defaultValue={['a', 'b', 'c']} />);
    fireEvent.pointerDown(grip('Alpha'), { clientX: 100, clientY: 20, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true });
    await act(async () => {
      fireEvent.pointerMove(document, { clientX: 100, clientY: 90, pointerId: 1, pointerType: 'mouse', buttons: 1 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(document.querySelector('[data-drag-preview]')).not.toBeNull();
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('[data-drag-preview]')).toBeNull();
    expect(document.documentElement.style.cursor).toBe('');
  });

  it('skips FLIP glide on columns preset when async cards are inserted (changing the key set), while gliding true reorders', () => {
    const Board: React.FC<{ keys: readonly string[] }> = ({ keys }) => {
      const { order, itemProps } = useReorder({ value: keys, onValueChange: () => {}, preset: 'columns' });
      return (
        <div>
          {order.map((k, i) => (
            <div key={k} data-k={k} {...itemProps(k)} style={{ height: 100, transform: `translateY(${i * 100}px)` }}>
              {k}
            </div>
          ))}
        </div>
      );
    };
    const rectOf = (el: HTMLElement) => {
      const idx = [...(el.parentElement?.children ?? [])].indexOf(el);
      return new DOMRect(0, idx * 120, 300, 100);
    };
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      return this.hasAttribute('data-k') ? rectOf(this) : origRect.call(this);
    };
    try {
      const { rerender } = render(<Board keys={['summary:a', 'summary:b']} />);
      animate.mockClear();
      // Async turn cards prepended (set changed): must NOT fly summary cards across the board.
      rerender(<Board keys={['turns:1', 'turns:2', 'summary:a', 'summary:b']} />);
      expect(animate).not.toHaveBeenCalled();

      // Same set reordered: MUST still run FLIP glide.
      rerender(<Board keys={['turns:2', 'turns:1', 'summary:a', 'summary:b']} />);
      expect(animate).toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });
});

describe('useDrag', () => {
  const Handle: React.FC<UseDragOptions> = (options) => {
    const { dragProps, dragging } = useDrag(options);
    return (
      <button type="button" {...dragProps} data-dragging={dragging ? '' : undefined}>
        handle
      </button>
    );
  };

  it('follows a drag past ACC 6px, and ends it as canceled on Escape', async () => {
    const onMove = vi.fn();
    const onEnd = vi.fn();
    render(<Handle onMove={onMove} onEnd={onEnd} />);
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button, { clientX: 0, clientY: 0, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true });
    await act(async () => {
      fireEvent.pointerMove(document, { clientX: 4, clientY: 0, pointerId: 1, buttons: 1 });
    });
    expect(button.hasAttribute('data-dragging')).toBe(false);
    await act(async () => {
      fireEvent.pointerMove(document, { clientX: 20, clientY: 0, pointerId: 1, buttons: 1 });
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(button.hasAttribute('data-dragging')).toBe(true);
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ dx: 20 }));
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Escape' });
    });
    expect(onEnd).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ canceled: true, reason: 'escape-key' }));
    expect(button.hasAttribute('data-dragging')).toBe(false);
  });
});

describe('checkPattern("reorder")', () => {
  it('passes every rule on the gallery reorder demo', async () => {
    const Demo = reorderDemo.Component;
    render(<Demo />);
    const report = await checkPattern(document.body, 'reorder', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => [result.id, result.status])).toEqual([
      ['reorder/items', 'pass'],
      ['reorder/handle-role', 'pass'],
      ['reorder/handle-name', 'pass'],
      ['reorder/instructions', 'pass'],
      ['reorder/keys-move', 'pass'],
      ['reorder/announces', 'pass'],
      ['reorder/home-end', 'pass'],
      ['reorder/disabled-items', 'pass'],
      ['reorder/escape-cancels', 'skip'],
      ['reorder/focus-kept', 'pass'],
    ]);
  });

  it('fails a list whose grips have no names, no instructions and no keys', async () => {
    const Broken: React.FC = () => (
      <ul>
        {['a', 'b'].map((key) => (
          <li key={key} data-sdk-reorder-item={key}>
            {LABELS[key]}
            <span data-sdk-reorder-handle={key} />
          </li>
        ))}
      </ul>
    );
    render(<Broken />);
    const report = await checkPattern(document.body, 'reorder', { run });
    expect(report.failures.map((failure) => failure.id)).toEqual(['reorder/handle-role', 'reorder/handle-name', 'reorder/instructions']);
  });
});
