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

// What a screen reader hears during a pointer drag on each of the four product reorder sites that run on this engine
// (pickup, step and cancel stay as an accessibility gain). Each message says the
// name first, then the place: the pickup, each step, the drop ("<name> moved to n of N"), Escape, and a
// drop where the item started, which says it is back in its place and did not move.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ConnectedCards, type ConnectedCardItem } from '../../../patterns/connected-cards/ConnectedCards.tsx';
import { MetricGrid, type MetricGridItem } from '../../../patterns/metric-grid/MetricGrid.tsx';
import { PickOrderList, type PickOrderItem } from '../../../../platform/shared/PickOrderList.tsx';
import { HomeMetricsList, ONB_HOME_METRICS } from '../../../../features/onboarding/HomeMetricsList.tsx';
import { resetKeyMetricsForTests } from '../../../../platform/shared/keyMetricsStore.ts';
import { REORDER_HANDLE_ATTR, REORDER_ITEM_ATTR } from '../reorder.ts';
import { SDK_DEMO_CONNECTED_CARDS_LABEL } from '../../../../copy/sdkCards.ts';
import { ACC_AGENTS_COLS_DIALOG_LIST } from '../../../../copy.ts';

const pointer = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, isPrimary: true };
const flushFrames = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** Lays the items out on one axis, `step` px apart: jsdom has no layout. */
function layOut(axis: 'x' | 'y', step: number, size: { width: number; height: number }) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const item = this.closest(`[${REORDER_ITEM_ATTR}]`);
    if (!item?.parentElement) return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
    const i = [...item.parentElement.children].filter((child) => child.hasAttribute(REORDER_ITEM_ATTR)).indexOf(item);
    const left = axis === 'x' ? i * step : 0;
    const top = axis === 'y' ? i * step : 0;
    return { x: left, y: top, left, top, width: size.width, height: size.height, right: left + size.width, bottom: top + size.height, toJSON: () => ({}) } as DOMRect;
  });
}

/** Everything the live region says, in order. */
function listen(selector: string) {
  const said: string[] = [];
  const region = document.querySelector(selector)!;
  const observer = new MutationObserver(() => {
    const text = region.textContent ?? '';
    if (text) said.push(text);
  });
  observer.observe(region, { childList: true, characterData: true, subtree: true });
  return { said, stop: () => observer.disconnect() };
}

/** Drags the first item one slot on and back, through a drop, an Escape and a drop in place. */
async function drive(key: string, axis: 'x' | 'y', step: number, size: { width: number; height: number }, gripOf = (k: string) => `[${REORDER_HANDLE_ATTR}="${k}"]`) {
  const at = (slot: number, nudge = 0) => {
    const along = slot * step + (axis === 'x' ? size.width : size.height) / 2 + nudge;
    const across = (axis === 'x' ? size.height : size.width) / 2;
    return axis === 'x' ? { clientX: along, clientY: across } : { clientX: across, clientY: along };
  };
  const grip = () => document.querySelector<HTMLElement>(gripOf(key))!;
  const phases: Record<'drop' | 'cancel' | 'stay', string[]> = { drop: [], cancel: [], stay: [] };
  const run = async (phase: keyof typeof phases, end: () => void, to: number, from: number) => {
    const live = listen(region());
    fireEvent.pointerDown(grip(), { ...pointer, ...at(from) });
    fireEvent.pointerMove(document.body, { ...pointer, ...at(from, 10) });
    await flushFrames();
    if (to !== from) {
      fireEvent.pointerMove(document.body, { ...pointer, ...at(to) });
      await flushFrames();
    }
    end();
    await flushFrames();
    await flushFrames();
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 260)));
    live.stop();
    phases[phase] = live.said;
  };
  await run('drop', () => fireEvent.pointerUp(document.body, { ...pointer, ...at(1) }), 1, 0);
  await run('cancel', () => fireEvent.keyDown(window, { key: 'Escape' }), 0, 1);
  await run('stay', () => fireEvent.pointerUp(document.body, { ...pointer, ...at(1, 10) }), 1, 1);
  return phases;
}

let region: () => string;

/** The words every site says, from the item's name and the list's size. */
const expected = (name: string, total: number) => ({
  drop: [`${name} picked up, 1 of ${total}.`, `${name}, 2 of ${total}.`, `${name} moved to 2 of ${total}`],
  cancel: [`${name} picked up, 2 of ${total}.`, `${name}, 1 of ${total}.`, `${name} is back in its place, 2 of ${total}.`],
  stay: [`${name} picked up, 2 of ${total}.`, `${name} is back in its place, 2 of ${total}. It did not move.`],
});

beforeEach(() => {
  Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.className = '';
});

describe('reorder words on the product sites, name first', () => {
  it('Key metrics (metric-grid)', async () => {
    const ITEMS: MetricGridItem[] = [
      { id: 'tokens', label: 'Tokens this month' },
      { id: 'spend', label: 'Spend this month' },
      { id: 'active', label: 'Active deployments' },
    ];
    const Host: React.FC = () => {
      const [order, setOrder] = useState(ITEMS.map((item) => item.id));
      return (
        <MetricGrid
          items={order.map((id) => ITEMS.find((item) => item.id === id)!)}
          onReorder={setOrder}
          renderCell={(item, cell) => (
            <div className={cell.corners ?? 'rounded-card'}>
              {item.label}
              {cell.handle}
            </div>
          )}
          renderGhost={(item) => <div className="rounded-card">{item.label}</div>}
        />
      );
    };
    render(<ThemeProvider><Host /></ThemeProvider>);
    region = () => '[data-acc-status-live]';
    layOut('x', 304, { width: 300, height: 150 });
    expect(await drive('tokens', 'x', 304, { width: 300, height: 150 })).toEqual(expected('Tokens this month', 3));
  });

  it('Monitoring columns (connected-cards)', async () => {
    const ITEMS: ConnectedCardItem[] = [
      { id: 'a', label: 'Errors' },
      { id: 'b', label: 'Latency' },
      { id: 'c', label: 'Turns' },
    ];
    const Host: React.FC = () => {
      const [order, setOrder] = useState(ITEMS.map((item) => item.id));
      return (
        <ConnectedCards
          id="cols"
          label={SDK_DEMO_CONNECTED_CARDS_LABEL}
          items={order.map((id) => ITEMS.find((item) => item.id === id)!)}
          onReorder={setOrder}
          renderCard={(item, ctx) => (
            <div data-acc-col-head="">
              {item.label}
              {ctx.handle}
            </div>
          )}
        />
      );
    };
    render(<ThemeProvider><Host /></ThemeProvider>);
    region = () => '[data-acc-columns-live]';
    layOut('x', 404, { width: 400, height: 300 });
    expect(await drive('a', 'x', 404, { width: 400, height: 300 })).toEqual(expected('Errors', 3));
  });

  it('Edit key metrics dialog (PickOrderList)', async () => {
    const ITEMS: PickOrderItem[] = [
      { key: 'a', label: 'Alpha' },
      { key: 'b', label: 'Beta' },
      { key: 'c', label: 'Gamma' },
    ];
    const Host: React.FC = () => {
      const [order, setOrder] = useState(ITEMS.map((item) => item.key));
      return (
        <PickOrderList
          id="p"
          label={ACC_AGENTS_COLS_DIALOG_LIST}
          items={order.map((k) => ITEMS.find((item) => item.key === k)!)}
          picked={new Set(['a'])}
          onToggle={() => {}}
          onReorder={(keys) => setOrder(keys)}
        />
      );
    };
    render(<ThemeProvider><Host /></ThemeProvider>);
    region = () => '[data-pick-live]';
    layOut('y', 52, { width: 600, height: 48 });
    expect(await drive('a', 'y', 52, { width: 600, height: 48 }, (k) => `#p-move-${k}`)).toEqual(expected('Alpha', 3));
  });

  it('Onboarding home metrics (HomeMetricsList)', async () => {
    resetKeyMetricsForTests();
    render(<ThemeProvider><HomeMetricsList idPrefix="onb" reduce /></ThemeProvider>);
    region = () => '[data-onb-metrics-live]';
    layOut('y', 72, { width: 700, height: 68 });
    const first = ONB_HOME_METRICS[0];
    expect(await drive(first.id, 'y', 72, { width: 700, height: 68 }, (k) => `[data-onb-metrics-grip="${k}"]`)).toEqual(expected(first.title, ONB_HOME_METRICS.length));
  });
});
