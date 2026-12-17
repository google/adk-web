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

// Review findings against the resize edge: a
// controlled edge commits, saves and says the size it moved to (not the one before), and a snap point off the
// precision grid never traps the arrow keys; options changed after mount apply (a new storage key, precision,
// messages) and the hook's actions keep their identity.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import { createMemoryStorage } from '../../preferences/storage.ts';
import { drag } from '../../../testing/input.ts';
import { createResize } from '../resize.ts';
import { useResize, type UseResizeOptions, type UseResizeResult } from '../../../react/useResize.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const key = (target: Element, name: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe('XG-08: a snap point off the grid', () => {
  it('steps past a snap point that rounds to the size it stops at', () => {
    const store = createStore({ size: 330 });
    const edge = document.createElement('div');
    const resize = createResize({ store, onDestroy: () => {} }, { key: 'size', min: () => 0, max: () => 1000, step: () => 16, snap: () => [1000 / 3] });
    const sizes: number[] = [];
    for (let i = 0; i < 3; i++) {
      resize.keydown(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }), edge);
      sizes.push(store.get().size);
    }
    expect(sizes).toEqual([333, 349, 365]);
    const back: number[] = [];
    for (let i = 0; i < 3; i++) {
      resize.keydown(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }), edge);
      back.push(store.get().size);
    }
    // Back down, the step stops on the snap point once, then goes on.
    expect(back).toEqual([349, 333, 317]);
  });
});

describe('XG-08: a controlled edge commits the size it moved to', () => {
  it('commits, saves and says the new size on a key, Enter and a reset', async () => {
    const commits: number[] = [];
    const storage = createMemoryStorage('panel');
    const Host: React.FC = () => {
      const [size, setSize] = useState(240);
      const r = useResize({ label: 'Panel', min: 200, max: 480, defaultSize: 280, collapsedSize: 0, value: size, onValueChange: setSize, onValueCommit: (next) => commits.push(next), storage });
      return <div data-testid="edge" {...r.separatorProps()} />;
    };
    render(<Host />);
    const edge = screen.getByTestId('edge');
    await act(async () => void key(edge, 'ArrowRight'));
    expect(commits).toEqual([256]);
    expect(storage.get()).toBe('256');
    // Enter collapses, then restores the size before the collapse.
    await act(async () => void key(edge, 'Enter'));
    expect(commits).toEqual([256, 0]);
    expect(storage.get()).toBe('0');
    await act(async () => void key(edge, 'Enter'));
    expect(commits).toEqual([256, 0, 256]);
    // A double-click resets to the default, which clears the saved size and says the new one.
    await act(async () => void edge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })));
    expect(commits).toEqual([256, 0, 256, 280]);
    expect(storage.get()).toBeNull();
    const said = [...document.querySelectorAll('[data-sdk-announcer]')].map((region) => region.textContent).join(' ');
    expect(said).toContain('280');
    expect(said).not.toContain('256 ');
  });
});

describe('XG-08: a controlled drag commits where it let go', () => {
  it('a one-frame drag commits the size it wrote, not the size before', async () => {
    const commits: number[] = [];
    const Host: React.FC = () => {
      const [size, setSize] = useState(240);
      const r = useResize({ label: 'Panel', min: 200, max: 480, value: size, onValueChange: setSize, onValueCommit: (next) => commits.push(next) });
      return <div data-testid="edge" {...r.separatorProps()} />;
    };
    render(<Host />);
    const edge = screen.getByTestId('edge');
    Object.assign(edge, { setPointerCapture: () => {}, releasePointerCapture: () => {}, hasPointerCapture: () => false });
    await drag(edge, [{ x: 10, y: 10 }, { x: 50, y: 10 }], {}, (step) => act(step));
    expect(commits).toEqual([280]);
  });
});

describe('XG-14: useResize options and actions', () => {
  let result: UseResizeResult | undefined;
  const Edge: React.FC<Partial<UseResizeOptions>> = (options) => {
    result = useResize({ label: 'Panel', min: 0, max: 1000, defaultSize: 300, ...options });
    return <div data-testid="edge" {...result.separatorProps()} />;
  };

  it('a new storage key saves there and reads it', async () => {
    const first = createMemoryStorage('a');
    const second = createMemoryStorage('b');
    const { rerender } = render(<Edge storage={first} />);
    rerender(<Edge storage={second} />);
    await act(async () => void key(screen.getByTestId('edge'), 'ArrowRight'));
    expect(second.get()).toBe('316');
    expect(first.get()).toBeNull();
    // The new storage's own changes reach the edge too.
    await act(async () => second.set('500'));
    expect(result!.size).toBe(500);
    await act(async () => first.set('700'));
    expect(result!.size).toBe(500);
  });

  it('precision and messages changed after mount apply', async () => {
    const say = vi.fn(() => 'reset now');
    const { rerender } = render(<Edge precision={1} />);
    rerender(<Edge precision={10} messages={{ reset: say }} />);
    await act(async () => result!.setSize(333));
    expect(result!.size).toBe(330);
    await act(async () => result!.reset());
    expect(say).toHaveBeenCalled();
  });

  it('setSize, reset and toggle keep their identity across renders', async () => {
    const { rerender } = render(<Edge />);
    const first = result!;
    await act(async () => first.setSize(400));
    rerender(<Edge />);
    expect(result!.setSize).toBe(first.setSize);
    expect(result!.reset).toBe(first.reset);
    expect(result!.toggle).toBe(first.toggle);
  });
});
