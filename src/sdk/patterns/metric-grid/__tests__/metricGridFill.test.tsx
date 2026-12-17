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

// The metric-grid owner's group fill (no row with an empty slot, the corners
// of one rectangle, at 3, 4 and 5 cards, with and without a closing card) and tail moves (the closing card is one
// more piece of the order: its grip, the keys, a drag that lifts it whole, its place told to the host), driven with the
// SDK's input helpers. Plus the drag's timing the grid keeps (`physicsFrom: 'lift'`, `landing: 'next-frame'`).
import React, { useContext, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { StatusCluster, StatusTailGripContext } from '../../../../ui/shared/calm/StatusCluster.tsx';
import { SectionCard } from '../../../../ui/shared/calm/SectionCard.tsx';
import * as kitFill from '../../../../ui/shared/calm/groupFill.ts';
import { groupFillCorners, groupFillOf, groupFillRowOf, parseGroupFill } from '../../../core/groups/groupFill.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { drag, press, type StepRunner } from '../../../testing/input.ts';
import { ACC_GHOST_CARD_TITLE } from '../../../../copy/inlineSectionEdit.ts';
import { MetricGrid, metricGridFillOf, withTail, type MetricGridItem } from '../MetricGrid.tsx';
import { metricGridTreatment } from '../treatment.ts';

const ALL: MetricGridItem[] = [
  { id: 'a', label: 'Tokens' },
  { id: 'b', label: 'Spend' },
  { id: 'c', label: 'Deployments' },
  { id: 'd', label: 'Errors' },
  { id: 'e', label: 'Latency' },
];
const TAIL = 'chart';
const TAIL_LABEL = 'Spend by model';
const run: StepRunner = (step) => act(step);

/** A closing card as `StatusTailCard` draws one: the section card frame, its title, and the grip the grid hands it. */
const TailCard: React.FC = () => {
  const grip = useContext(StatusTailGripContext);
  return (
    <SectionCard id="tail-card">
      {TAIL_LABEL}
      {grip}
    </SectionCard>
  );
};

const Host: React.FC<{ count: number; tail: boolean; maxColumns?: 3 | 4; onReorder?: (ids: string[], at?: number) => void }> = ({
  count,
  tail,
  maxColumns = 3,
  onReorder,
}) => {
  const [ids, setIds] = useState(ALL.slice(0, count).map((item) => item.id));
  const [at, setAt] = useState<number | null>(null);
  return (
    <ThemeProvider>
      <StatusCluster count={ids.length} tailAt={at ?? undefined} hasTail={tail} maxColumns={maxColumns}>
        <MetricGrid
          tail={tail ? { id: TAIL, label: TAIL_LABEL, at, card: <TailCard /> } : undefined}
          items={ids.map((id) => ALL.find((item) => item.id === id)!)}
          maxColumns={maxColumns}
          onReorder={(next, place) => {
            onReorder?.(next, place);
            setIds(next);
            if (place !== undefined) setAt(place >= next.length ? null : place);
          }}
          renderCell={(item, cell) => (
            <div id={item.id} className={cell.corners ?? 'rounded-card'}>
              {item.label}
              {cell.handle}
            </div>
          )}
          renderGhost={(item) => <div className="rounded-card">{item.label}</div>}
        />
      </StatusCluster>
    </ThemeProvider>
  );
};

const root = () => document.querySelector<HTMLElement>('[data-sdk-pattern="metric-grid"]')!;
const pieces = () => [...root().children] as HTMLElement[];
const order = () => pieces().map((li) => li.getAttribute('data-sdk-reorder-item'));
const SLOT = 304;

beforeEach(() => {
  // jsdom has no layout: the pieces sit on one row, SLOT px apart, so a drag finds a slot by the pointer.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const li = this.closest('[data-sdk-reorder-item]');
    const x = li?.parentElement ? [...li.parentElement.children].indexOf(li) * SLOT : 0;
    const w = li ? 300 : 0;
    return { x, y: 0, left: x, top: 0, width: w, height: li ? 150 : 0, right: x + w, bottom: li ? 150 : 0, toJSON: () => ({}) } as DOMRect;
  });
  Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.className = '';
});

describe('metric-grid fills every row (`[group fill]`, A4)', () => {
  for (const count of [3, 4, 5])
    for (const tail of [false, true])
      it(`${count} cards${tail ? ' and a closing chart' : ''}: rows span the grid, four outer corners, the contract holds`, () => {
        render(<Host count={count} tail={tail} />);
        expect(checkTreatment(document.body, metricGridTreatment).failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
        const expected = groupFillOf(count, 3, tail);
        const word = parseGroupFill(root().getAttribute('data-sdk-fill')!)!;
        expect(word.rows).toEqual(expected.rows);
        // Each piece's corners are the filled group's by its place: only the rectangle's four are outer.
        const words = pieces().map((li) => li.getAttribute('data-sdk-corners'));
        const corners = groupFillCorners(expected).map((c) => ['ss', 'se', 'es', 'ee'].map((k) => (c[k as 'ss'] ? 'o' : 'i')).join(''));
        expect(words).toEqual(corners);
        expect(words.join('').split('').filter((c) => c === 'o')).toHaveLength(4);
        // The classes say the same: spans on the items, corners on the cards, the tail's corners from the cluster.
        const fill = metricGridFillOf(count, 3, tail);
        ALL.slice(0, count).forEach((item, i) => {
          for (const c of fill.cellSpan(i).split(' ')) expect(document.getElementById(item.id)!.closest('li')!.classList).toContain(c);
          expect(document.getElementById(item.id)!.className).toBe(fill.cellCorners(i));
        });
        if (tail) {
          const tailItem = root().querySelector('[data-acc-status-tail]')!;
          expect(tailItem).toBe(pieces()[count]);
          for (const c of fill.tailSpan.split(' ')) expect(tailItem.classList).toContain(c);
          for (const c of fill.tailCorners.split(' ')) expect(document.getElementById('tail-card')!.classList).toContain(c);
        }
      });

  it('keeps the kit’s fill names alive as the SDK core’s functions', () => {
    expect(kitFill.groupFillOf).toBe(groupFillOf);
    expect(kitFill.groupFillCorners).toBe(groupFillCorners);
    expect(kitFill.groupFillRowOf).toBe(groupFillRowOf);
    expect(withTail(['a', 'b', 'c'], TAIL, 1)).toEqual(['a', TAIL, 'b', 'c']);
    expect(withTail(['a', 'b'], TAIL, null)).toEqual(['a', 'b', TAIL]);
  });

  it('sizes columns from container width (>= 200px per tile, D-154) instead of viewport breakpoints', () => {
    type Observed = { callback: ResizeObserverCallback; disconnected: boolean };
    const observers: Observed[] = [];
    const originalObserver = globalThis.ResizeObserver;
    let width = 662;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    globalThis.ResizeObserver = class {
      entry: Observed;
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, disconnected: false };
        observers.push(this.entry);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        this.entry.disconnected = true;
      }
    } as unknown as typeof ResizeObserver;
    const resize = (next: number) =>
      act(() => {
        width = next;
        for (const o of observers) if (!o.disconnected) o.callback([], o as unknown as ResizeObserver);
      });
    try {
      // 662px (Agent Overview at 960px with 240px nav): 4 cards drop to 2x2 so each keeps >= 200px.
      render(<Host count={4} tail={false} maxColumns={4} />);
      expect(root().getAttribute('data-sdk-fill')).toBe('2:1,1|1,1');
      expect(root().className).toContain('grid-cols-2');
      expect(root().className).not.toContain('min-[900px]:');
      expect(document.getElementById('a')!.className).toBe('rounded-ss-card rounded-se-small rounded-es-small rounded-ee-small');
      expect(document.getElementById('b')!.className).toBe('rounded-ss-small rounded-se-card rounded-es-small rounded-ee-small');

      // 802px (Agent Overview at 1100px with 240px nav, under 4*200 + 3*4 = 812px): stays 2x2.
      resize(802);
      expect(root().getAttribute('data-sdk-fill')).toBe('2:1,1|1,1');

      // 854px (1440px at 125% zoom, or 990px collapsed nav): expands to 4 across.
      resize(854);
      expect(root().getAttribute('data-sdk-fill')).toBe('4:1,1,1,1');
      expect(root().className).toContain('grid-cols-4');
      expect(document.getElementById('d')!.className).toBe('rounded-ss-small rounded-se-card rounded-es-small rounded-ee-card');

      // 360px (narrow column): stacks to 1 column.
      resize(360);
      expect(root().getAttribute('data-sdk-fill')).toBe('1:1|1|1|1');
      expect(root().className).toContain('grid-cols-1');
    } finally {
      globalThis.ResizeObserver = originalObserver;
    }
  });

  it('syncs container-width tail corners to StatusCluster when narrowing from 3 to 2 columns', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(580);
    render(<Host count={4} tail maxColumns={3} />);
    // 580px fits two 200px tiles: 4 cards fill 2 + 2 and the tail takes a full-width row below.
    expect(root().getAttribute('data-sdk-fill')).toBe('2:1,1|1,1|2');
    expect(root().className).toContain('grid-cols-2');
    const tailItem = root().querySelector('[data-acc-status-tail]')!;
    expect(tailItem.classList).toContain('col-span-2');
    const tailCard = document.getElementById('tail-card')!;
    expect(tailCard.className).toContain('rounded-ss-small');
    expect(tailCard.className).toContain('rounded-se-small');
    expect(tailCard.className).toContain('rounded-es-card');
    expect(tailCard.className).toContain('rounded-ee-card');
  });
});

describe('metric-grid moves the closing card like a card (`[tail moves]`, A8)', () => {
  it('moves it with the keys on its grip, keeps the focus there, tells the host its place and says where it went', async () => {
    const onReorder = vi.fn();
    render(<Host count={4} tail onReorder={onReorder} />);
    const grip = document.getElementById(`${TAIL}-move`)!;
    expect(grip.getAttribute('aria-label') ?? grip.textContent).toBeTruthy();
    act(() => grip.focus());
    await press(document, 'Home', run);
    expect(onReorder).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd'], 0);
    expect(order()).toEqual([TAIL, 'a', 'b', 'c', 'd']);
    expect(parseGroupFill(root().getAttribute('data-sdk-fill')!)!.rows).toEqual(groupFillOf(4, 3, true, 0).rows);
    expect(document.activeElement).toBe(document.getElementById(`${TAIL}-move`));
    expect(document.querySelector('[data-acc-status-live]')!.textContent).toBe(`${TAIL_LABEL} moved to 1 of 5`);
    await press(document, 'ArrowRight', run);
    await press(document, 'ArrowRight', run);
    expect(onReorder).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd'], 2);
    await press(document, 'End', run);
    expect(onReorder).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd'], 4);
  });

  it('drags it by its grip: it lifts whole (a copy of its card on glow 1), lands first, and the host keeps its place', async () => {
    const onReorder = vi.fn();
    render(<Host count={3} tail onReorder={onReorder} />);
    const lifts: Element[] = [];
    const watch = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof Element && n.matches('[data-acc-status-lift="card"]')) lifts.push(n);
    });
    watch.observe(document.body, { childList: true });
    const grip = document.getElementById(`${TAIL}-move`)!;
    // From the tail's slot (the fourth) to the first, past the 6px slop.
    const y = 75;
    await drag(grip, [{ x: 3 * SLOT + 280, y }, { x: 3 * SLOT + 268, y }, { x: 2 * SLOT, y }, { x: SLOT, y }, { x: 20, y }], {}, run);
    watch.disconnect();
    expect(lifts).toHaveLength(1);
    expect(lifts[0].querySelector('#tail-card')).toBeNull();
    expect(onReorder).toHaveBeenLastCalledWith(['a', 'b', 'c'], 0);
    expect(order()).toEqual([TAIL, 'a', 'b', 'c']);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
  });

  it('refuses a touch drag of the closing card, as of every card', async () => {
    const onReorder = vi.fn();
    render(<Host count={3} tail onReorder={onReorder} />);
    const grip = document.getElementById(`${TAIL}-move`)!;
    await drag(grip, [{ x: 3 * SLOT + 280, y: 75 }, { x: 20, y: 75 }], { type: 'touch' }, run);
    expect(onReorder).not.toHaveBeenCalled();
  });
});

describe('metric-grid keeps the grid’s drag timing', () => {
  it('starts the landing glide on the frame after the release, after the corners begin to morph', async () => {
    const calls: string[] = [];
    const fake = () => {
      const listeners: (() => void)[] = [];
      return {
        id: '',
        cancel: vi.fn(),
        finished: Promise.resolve(),
        addEventListener: (_type: string, fn: () => void) => listeners.push(fn),
        playState: 'finished',
      } as unknown as Animation;
    };
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value: function (this: Element, frames: Keyframe[]) {
        const keys = Object.keys(frames[0] ?? {});
        if (this.matches('[data-acc-status-ghost]') && keys.includes('transform')) calls.push('glide');
        else if (this.closest('[data-acc-status-ghost]') && keys.includes('borderStartStartRadius')) calls.push('corners');
        return fake();
      },
    });
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
    try {
      render(<Host count={3} tail={false} />);
      const grip = document.getElementById('a-move')!;
      await drag(grip, [{ x: 280, y: 20 }, { x: 292, y: 20 }, { x: SLOT + 40, y: 20 }], {}, run);
      // The lift's morph, then the landing's corners (from the render that shows the drop), then the glide a frame on.
      expect(calls.filter((c) => c !== 'corners').length).toBe(1);
      expect(calls.lastIndexOf('corners')).toBeLessThan(calls.indexOf('glide'));
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate;
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });
});

describe('metric-grid inline edit preserves original layout and places ghost card on row below', () => {
  it('keeps data-sdk-fill and card spans identical when renderGhostCell turns on for 3, 4, and 5 cards', () => {
    for (const count of [3, 4, 5]) {
      const renderGrid = (editing: boolean) => (
        <ThemeProvider>
          <MetricGrid
            items={ALL.slice(0, count)}
            maxColumns={4}
            editing={editing}
            onReorder={() => {}}
            renderGhostCell={
              editing
                ? ({ corners }) => (
                    <button type="button" data-section-ghost-card="" className={corners}>
                      {ACC_GHOST_CARD_TITLE}
                    </button>
                  )
                : undefined
            }
            renderCell={(item, cell) => (
              <div id={item.id} className={cell.corners ?? 'rounded-card'} data-col-span={cell.colSpan}>
                {item.label}
              </div>
            )}
            renderGhost={(item) => <div className="rounded-card">{item.label}</div>}
          />
        </ThemeProvider>
      );

      const { rerender, unmount } = render(renderGrid(false));
      const restFill = root().getAttribute('data-sdk-fill');
      const restClasses = pieces().map((li) => li.className);
      expect(document.querySelector('[data-section-ghost-row]')).toBeNull();

      rerender(renderGrid(true));
      // Original card layout stays identical; ghost card lives on its own full-width row below <ul>.
      expect(root().getAttribute('data-sdk-fill')).toBe(restFill);
      expect(pieces().map((li) => li.className)).toEqual(restClasses);
      expect(pieces()).toHaveLength(count);
      const ghostRow = document.querySelector('[data-section-ghost-row]')!;
      expect(ghostRow).toBeTruthy();
      expect(root().contains(ghostRow)).toBe(false);
      const ghostBtn = ghostRow.querySelector('[data-section-ghost-card]')!;
      expect(ghostBtn.className).toContain('rounded-ss-small');
      expect(ghostBtn.className).toContain('rounded-se-small');
      expect(ghostBtn.className).toContain('rounded-es-card');
      expect(ghostBtn.className).toContain('rounded-ee-card');
      // Last row's bottom outer corners connect seamlessly to the ghost row below.
      const lastCardCorners = pieces()[count - 1]!.getAttribute('data-sdk-corners')!;
      expect(lastCardCorners.slice(2)).toBe('ii');
      unmount();
    }
  });

  it('hands card removal solely to GridReflowMotion without competing useReorder FLIP animations', () => {
    const animIds: string[] = [];
    const rectOf = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const origRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const li = this.closest<HTMLElement>('[data-acc-status-item]');
      const ul = this.closest<HTMLElement>('[data-acc-status-grid]');
      if (li && ul) {
        const items = [...ul.querySelectorAll<HTMLElement>(':scope > [data-acc-status-item]')];
        const idx = items.indexOf(li);
        const w = items.length === 2 ? 574 : 380;
        return rectOf(idx * (w + 4), 0, w, 160);
      }
      if (this.hasAttribute('data-acc-status-grid') || this.hasAttribute('data-grid-height-shell')) {
        return rectOf(0, 0, 1200, 160);
      }
      return origRect.call(this);
    };
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value: function (_frames: Keyframe[], opts?: KeyframeAnimationOptions) {
        animIds.push(opts?.id ?? '');
        return {
          id: opts?.id ?? '',
          cancel() {},
          addEventListener() {},
        } as unknown as Animation;
      },
    });
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [],
    });

    try {
      const renderItems = (list: readonly MetricGridItem[]) => (
        <ThemeProvider>
          <MetricGrid
            items={list}
            maxColumns={4}
            onReorder={() => {}}
            renderCell={(item, cell) => (
              <div id={item.id} className={cell.corners ?? 'rounded-card'}>
                {item.label}
              </div>
            )}
            renderGhost={(item) => <div className="rounded-card">{item.label}</div>}
          />
        </ThemeProvider>
      );

      const { rerender, unmount } = render(renderItems(ALL.slice(0, 3)));

      // Remove b: a widens in place (dx=0), c shifts left and widens.
      rerender(renderItems([ALL[0]!, ALL[2]!]));

      expect(animIds).not.toContain('sdk-drag-glide');
      expect(animIds).toContain('acc-grid-reflow-size');
      const aLi = document.querySelector<HTMLElement>('[data-acc-status-item="a"]')!;
      expect(aLi.style.zIndex).toBe('2');
      unmount();
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      delete (Element.prototype as { animate?: unknown }).animate;
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });
});
