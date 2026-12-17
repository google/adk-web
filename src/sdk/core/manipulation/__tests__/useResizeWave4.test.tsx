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

// Fixes to `useResize` and `createResize`: a key or press the edge handled reaches
// React handlers above it as handled; `enterRestores: false` makes Enter go to the default
// every time, so the product edges drop their own Enter handler; a size outside the limits now shows inside them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { resetInputTracking } from '../../kernel/index.ts';
import { createStore } from '../../kernel/store.ts';
import { press } from '../../../testing/input.ts';
import { fire } from '../../drag/__tests__/dragHarness.ts';
import { useResize, type UseResizeOptions } from '../../../react/useResize.ts';
import { createResize } from '../resize.ts';

const run = (step: () => Promise<void>) => act(step);
// Test fixture, not product copy.
const LABEL = 'Resize the list';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const Edge: React.FC<{ options?: Partial<UseResizeOptions>; seen?: boolean[]; pressed?: boolean[] }> = ({ options, seen, pressed }) => {
  const edge = useResize({ label: LABEL, min: 100, max: 400, defaultSize: 200, ...options });
  return (
    <div
      onKeyDown={(event: ReactKeyboardEvent) => seen?.push(event.isDefaultPrevented())}
      onPointerDown={(event: ReactPointerEvent) => pressed?.push(event.isDefaultPrevented())}
    >
      <div {...edge.separatorProps()} />
    </div>
  );
};
const edge = () => screen.getByRole('separator');
const now = () => Number(edge().getAttribute('aria-valuenow'));
const keys = async (...names: string[]) => {
  edge().focus();
  const values: number[] = [];
  for (const name of names) {
    await press(document, name, run);
    values.push(now());
  }
  return values;
};

describe('B-04 (XF-10): a handled key or press reaches React handlers above the edge as handled', () => {
  it('a parent onKeyDown sees isDefaultPrevented() for a key the edge took, and not for one it left', async () => {
    const seen: boolean[] = [];
    render(<Edge seen={seen} />);
    await keys('ArrowRight', 'a', 'Enter');
    expect(seen).toEqual([true, false, true]);
  });

  it('a parent onPointerDown sees isDefaultPrevented() for a press the edge took', async () => {
    const pressed: boolean[] = [];
    render(<Edge pressed={pressed} />);
    await run(async () => void fire(edge(), 'pointerdown', { x: 10, y: 10 }));
    await run(async () => void fire(window, 'pointerup', { x: 10, y: 10 }));
    expect(pressed).toEqual([true]);
  });
});

describe('R3 7 and 8: enterRestores', () => {
  it('goes to the default and back by default (the window splitter)', async () => {
    render(<Edge />);
    expect(await keys('End', 'Enter', 'Enter')).toEqual([400, 200, 400]);
  });

  it('goes to the default every time with enterRestores: false, and still takes the key', async () => {
    const seen: boolean[] = [];
    render(<Edge options={{ enterRestores: false }} seen={seen} />);
    expect(await keys('End', 'Enter', 'Enter')).toEqual([400, 200, 200]);
    expect(seen).toEqual([true, true, true]);
  });

  it('keeps collapse and restore on Enter for a collapsible edge', async () => {
    render(<Edge options={{ enterRestores: false, collapsedSize: 0 }} />);
    expect(await keys('ArrowRight', 'Enter', 'Enter')).toEqual([216, 0, 216]);
  });

  it('the product edges use the option, not an Enter handler of their own', () => {
    const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
    const files = [
      'src/ui/shared/PanelResize.tsx',
      'src/ui/navigation-rail/NavRailResizeEdge.tsx',
      'src/ui/shared/canvas/CanvasResizeHandle.tsx',
      'src/features/traces/trajectory/useSplit.ts',
    ];
    const offenders = files.flatMap((file) => {
      const text = fs.readFileSync(path.join(UI, file), 'utf8');
      const found: string[] = [];
      if (/resetOnEnter/.test(text)) found.push('resetOnEnter');
      if (!/enterRestores:\s*false/.test(text)) found.push('no enterRestores: false');
      return found.map((what) => `${file}: ${what}`);
    });
    expect(offenders).toEqual([]);
  });
});

describe('a size outside the limits shows inside them', () => {
  it('reads a stored size past max as max, and keys step from there', () => {
    const store = createStore({ value: 500 });
    let limit = 400;
    const resize = createResize({ store, onDestroy: () => undefined }, { key: 'value', min: () => 100, max: () => limit });
    expect(resize.size()).toBe(400);
    expect(resize.separatorAttrs(store.get())['aria-valuenow']).toBe('400');
    const key = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true });
    resize.keydown(key);
    expect(resize.size()).toBe(384);
    // The stored size is kept while the limit holds it back: a wider limit shows it again.
    store.set({ value: 500 });
    limit = 600;
    expect(resize.size()).toBe(500);
  });
});
