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

// The Home section stack on the SDK reorder engine: the fifth reorder list
// is no longer a hand-built drag, so the engine's rules reach it. Each test drives the stack with the SDK input helpers.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { press } from '../../../../sdk/testing/input.ts';
import { getHomeGroupOrder, resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';
import type { HomeGroupSpec } from '../../HomeGroups.tsx';
import { HomeGroupStack } from '../HomeGroupStack.tsx';
import { clearViewLayout, getViewFolded, getViewOrder } from '../../../../platform/views/viewLayoutStore.ts';

vi.mock('../managerHomeContext.tsx', () => ({ useManagerHomeData: () => ({}) }));
// The paper sound needs an AudioContext; record what the stack asks to play instead.
const played = vi.hoisted(() => [] as string[]);
vi.mock('../../../../sdk/sound/gestureSound.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../sdk/sound/gestureSound.ts')>();
  return {
    ...real,
    playGestureSound: (_choice: string, phase: string, target = 'card') => {
      played.push(`${phase}:${target}`);
      return true;
    },
  };
});

const run = (step: () => Promise<void>) => act(step);
const EmptyBody: React.FC = () => <div data-testid="group-body" />;
const GROUPS: readonly HomeGroupSpec[] = [
  { id: 'fleet', label: 'Fleet map', Body: EmptyBody },
  { id: 'kpis', label: 'Key metrics', Body: EmptyBody },
  { id: 'cost', label: 'Cost and usage', Body: EmptyBody },
];
const IDS = GROUPS.map((group) => group.id);

/** jsdom has no layout: a section (and its header row) sits by its place in the stack, 40px tall, 60px apart. */
const placeOf = (el: Element): number => {
  const section = el.closest('[data-home-group]');
  const stack = section?.parentElement;
  return section && stack ? [...stack.querySelectorAll(':scope > [data-home-group]')].indexOf(section) : 0;
};

beforeEach(() => {
  localStorage.clear();
  resetHomeGroupStores();
  (Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({
    id: '',
    cancel: vi.fn(),
    finished: Promise.resolve(),
    addEventListener: (_type: string, listener: () => void) => queueMicrotask(listener),
  }));
  (Element.prototype as unknown as { getAnimations: unknown }).getAnimations = () => [];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.closest('[data-home-group]')) return new DOMRect(0, 0, 800, 400);
    const i = placeOf(this);
    return new DOMRect(0, i * 60, 800, 40);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetHomeGroupStores();
  played.length = 0;
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
  document.documentElement.classList.remove('cursor-grabbing');
});

const mount = (viewId?: string) =>
  render(
    <ThemeProvider>
      <MemoryRouter>
        <HomeGroupStack groups={GROUPS} viewId={viewId} />
      </MemoryRouter>
    </ThemeProvider>,
  );

const shown = () => [...document.querySelectorAll('[data-home-group-stack] > [data-home-group]')].map((el) => el.getAttribute('data-home-group'));
const gripOf = (id: string) => document.querySelector<HTMLElement>(`[data-home-group="${id}"] [data-home-group-grip]`)!;
const live = () => document.querySelector('[data-home-group-live]')?.textContent ?? '';

const firePointer = (target: EventTarget, type: string, x: number, y: number) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, isPrimary: true });
  target.dispatchEvent(event);
};
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe('HomeGroupStack per view (`viewId`, `[home fold and reorder]` 2026-12-04)', () => {
  afterEach(() => clearViewLayout('builder'));

  it('moves and folds in its own view only: Builder’s order and folds leave Manager’s alone', async () => {
    mount('builder');
    await act(async () => gripOf('fleet').focus());
    await press(document, 'ArrowDown', run);
    expect(shown()).toEqual(['kpis', 'fleet', 'cost']);
    expect(getViewOrder('builder', IDS)).toEqual(['kpis', 'fleet', 'cost']);
    expect(getHomeGroupOrder(IDS)).toEqual(IDS);
    fireEvent.click(document.querySelector('[data-home-group="cost"] [data-home-group-toggle]')!);
    expect([...getViewFolded('builder')]).toEqual(['cost']);
    expect([...getViewFolded('manager')]).toEqual([]);
  });
});

describe('HomeGroupStack on the SDK reorder engine (B-05)', () => {
  it('passes checkPattern("reorder"): items and grips carry the engine marks, keys move, focus stays, the move is read', async () => {
    mount();
    const report = await checkPattern(document.querySelector('[data-home-group-stack]')!, 'reorder', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.filter((result) => result.status === 'pass').map((result) => result.id)).toEqual(
      expect.arrayContaining(['reorder/items', 'reorder/handle-role', 'reorder/keys-move', 'reorder/announces', 'reorder/home-end']),
    );
  });

  it('moves a section with ArrowDown on its grip, saves the order, keeps focus on the grip and says where it went', async () => {
    mount();
    await act(async () => gripOf('fleet').focus());
    await press(document, 'ArrowDown', run);
    expect(shown()).toEqual(['kpis', 'fleet', 'cost']);
    expect(getHomeGroupOrder(IDS)).toEqual(['kpis', 'fleet', 'cost']);
    expect(document.activeElement).toBe(gripOf('fleet'));
    expect(live()).toBe('Fleet map moved to 2 of 3');
    await press(document, 'End', run);
    expect(shown()).toEqual(['kpis', 'cost', 'fleet']);
    expect(document.activeElement).toBe(gripOf('fleet'));
  });

  it('leaves the order alone for an arrow with Control or Alt (the engine rule: a chord is not a move)', async () => {
    mount();
    await act(async () => gripOf('fleet').focus());
    await press(document, 'Control+ArrowDown', run);
    await press(document, 'Alt+ArrowDown', run);
    expect(shown()).toEqual(IDS);
    expect(getHomeGroupOrder(IDS)).toEqual(IDS);
  });

  it('a pointer drag says the pickup, Escape puts the section back and says so, with trigger then rest and nothing saved', async () => {
    mount();
    const grip = gripOf('fleet');
    await run(async () => {
      firePointer(grip, 'pointerdown', 700, 20);
      firePointer(window, 'pointermove', 700, 30);
      await frame();
    });
    expect(document.querySelector('[data-home-group-stack]')?.hasAttribute('data-home-dragging')).toBe(true);
    expect(live()).toMatch(/Fleet map/);
    const pickup = live();
    await run(async () => {
      firePointer(window, 'pointermove', 700, 95);
      await frame();
    });
    expect(shown()).toEqual(['kpis', 'fleet', 'cost']);
    await press(document, 'Escape', run);
    await run(async () => {
      firePointer(window, 'pointerup', 700, 95);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(shown()).toEqual(IDS);
    expect(getHomeGroupOrder(IDS)).toEqual(IDS);
    expect(live()).not.toBe(pickup);
    expect(live()).toMatch(/Fleet map/);
    expect(played).toEqual(['trigger:section', 'nudge:section', 'rest:section']);
  });
});
