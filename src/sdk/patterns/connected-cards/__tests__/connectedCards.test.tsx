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

// The connected-cards pattern (dom project): its treatment contract, seams and corners, a pointer drag (mouse lifts,
// touch keeps the order), every card and the lead on the card corner while held, keys with focus and the live region,
// the swap glide of a host reorder, the saved order (`acc.columns.<key>`), and the gallery demo.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { SDK_DEMO_CONNECTED_CARDS_LABEL } from '../../../../copy/sdkCards.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { demo } from '../../../gallery/demos/connectedCards.demo.tsx';
import { ConnectedCards, useConnectedCardsOrder, type ConnectedCardItem } from '../ConnectedCards.tsx';
import { connectedCardsTreatment } from '../treatment.ts';

const ITEMS: ConnectedCardItem[] = [
  { id: 'a', label: 'Run A' },
  { id: 'b', label: 'Run B' },
];

const Host: React.FC<{ onReorder?: (ids: string[]) => void; late?: boolean }> = ({ onReorder, late = false }) => {
  const [order, setOrder] = useState(['a', 'b']);
  return (
    <ThemeProvider>
      <ConnectedCards
        id="cols"
        label={SDK_DEMO_CONNECTED_CARDS_LABEL}
        items={order.map((id) => ITEMS.find((item) => item.id === id)!)}
        onReorder={(ids) => {
          onReorder?.(ids);
          // A host that keeps the order elsewhere (the URL) hands it back a few frames later.
          if (late) window.setTimeout(() => setOrder(ids), 120);
          else setOrder(ids);
        }}
        lead={({ corners }) => <div data-testid="lead" className={corners} />}
        renderCard={(item, ctx) => (
          <div data-acc-col-head="">
            {item.label}
            {ctx.handle}
          </div>
        )}
      />
    </ThemeProvider>
  );
};

const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
const order = () => [...document.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'));
const frames = () => [...document.querySelectorAll<HTMLElement>('[data-acc-col-card]')];

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const col = this.closest('[data-acc-col]');
    const i = col?.parentElement ? [...col.parentElement.children].indexOf(col) : 0;
    const left = col ? i * 404 : 0;
    const w = col ? 400 : 0;
    return { x: left, y: 0, left, top: 0, width: w, height: 300, right: left + w, bottom: 300, toJSON: () => ({}) } as DOMRect;
  });
  Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.className = '';
});

describe('connected-cards', () => {
  it('meets its treatment contract: a named list, 4px seams, the card corner on the outline and small at the seam', () => {
    const { container } = render(<Host />);
    const report = checkTreatment(container, connectedCardsTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(frames()[0].className).toContain('rounded-se-small');
    expect(frames()[1].className).toContain('rounded-ss-small');
  });

  it('lifts on a mouse drag with every card and the lead on the card corner, swaps by the pointer, and drops', async () => {
    const onReorder = vi.fn();
    render(<Host onReorder={onReorder} />);
    fireEvent.pointerDown(document.getElementById('cols-a-move')!, { ...pointer, clientX: 380, clientY: 20 });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 390, clientY: 20 });
    expect(document.querySelector('[data-acc-columns-ghost]')).not.toBeNull();
    expect(document.getElementById('cols')!.getAttribute('data-acc-held')).toBe('true');
    expect(document.querySelector('[data-testid="lead"]')!.className).not.toMatch(/rounded-(ss|se|es|ee)-/);
    frames().forEach((f) => expect(f.className).not.toMatch(/rounded-(ss|se|es|ee)-/));
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 560, clientY: 20 });
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(order()).toEqual(['b', 'a']);
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 560, clientY: 20 });
    expect(onReorder).toHaveBeenCalledWith(['b', 'a']);
    expect(document.querySelector('[data-acc-columns-live]')!.textContent).toBe('Run A moved to 2 of 2');
  });

  it('keeps the order on touch, and moves with the arrow keys keeping focus on the grip', () => {
    const onReorder = vi.fn();
    render(<Host onReorder={onReorder} />);
    fireEvent.pointerDown(document.getElementById('cols-a-move')!, { ...pointer, pointerType: 'touch', isPrimary: true, clientX: 380, clientY: 20 });
    fireEvent.pointerMove(document.body, { ...pointer, pointerType: 'touch', isPrimary: true, clientX: 560, clientY: 20 });
    expect(document.querySelector('[data-acc-columns-ghost]')).toBeNull();
    act(() => document.getElementById('cols-a-move')!.focus());
    fireEvent.keyDown(document.getElementById('cols-a-move')!, { key: 'ArrowRight' });
    expect(order()).toEqual(['b', 'a']);
    expect(document.activeElement).toBe(document.getElementById('cols-a-move'));
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  it('moves the cards at once on a key move while a late host catches up (the draft F1a lost)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      render(<Host late />);
      act(() => document.getElementById('cols-a-move')!.focus());
      fireEvent.keyDown(document.getElementById('cols-a-move')!, { key: 'ArrowRight' });
      // Before the host's value arrives, the cards already show the new order, with focus kept on the grip.
      expect(order()).toEqual(['b', 'a']);
      expect(document.activeElement).toBe(document.getElementById('cols-a-move'));
      await act(async () => vi.advanceTimersByTime(150));
      expect(order()).toEqual(['b', 'a']);
      // A second move goes on from the new order.
      fireEvent.keyDown(document.getElementById('cols-a-move')!, { key: 'ArrowLeft' });
      expect(order()).toEqual(['a', 'b']);
      await act(async () => vi.advanceTimersByTime(150));
      expect(order()).toEqual(['a', 'b']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a late host that keeps its own order win once the draft times out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const Refusing: React.FC = () => (
        <ThemeProvider>
          <ConnectedCards id="cols" label={SDK_DEMO_CONNECTED_CARDS_LABEL} items={ITEMS} onReorder={() => {}} renderCard={(item, ctx) => <div data-acc-col-head="">{item.label}{ctx.handle}</div>} />
        </ThemeProvider>
      );
      render(<Refusing />);
      act(() => document.getElementById('cols-a-move')!.focus());
      fireEvent.keyDown(document.getElementById('cols-a-move')!, { key: 'ArrowRight' });
      expect(order()).toEqual(['b', 'a']);
      await act(async () => vi.advanceTimersByTime(900));
      expect(order()).toEqual(['a', 'b']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a person’s order per page through createColumnOrder (acc.columns.<key>)', () => {
    localStorage.setItem('acc.columns.page', JSON.stringify(['c', 'a', 'gone']));
    const { result } = renderHook(({ ids }) => useConnectedCardsOrder('page', ids), { initialProps: { ids: ['a', 'b', 'c'] } });
    expect(result.current[0]).toEqual(['c', 'a', 'b']);
    act(() => result.current[1](['a', 'c', 'b']));
    expect(result.current[0]).toEqual(['a', 'c', 'b']);
    expect(JSON.parse(localStorage.getItem('acc.columns.page')!)).toEqual(['a', 'c', 'b', 'gone']);
  });

  it('follows a new key: the new page’s saved order, written under its own key (XG-14)', () => {
    localStorage.setItem('acc.columns.one', JSON.stringify(['b', 'a']));
    localStorage.setItem('acc.columns.two', JSON.stringify(['a', 'b']));
    const ids = ['a', 'b'];
    const { result, rerender } = renderHook(({ key }) => useConnectedCardsOrder(key, ids), { initialProps: { key: 'one' } });
    expect(result.current[0]).toEqual(['b', 'a']);
    rerender({ key: 'two' });
    expect(result.current[0]).toEqual(['a', 'b']);
    act(() => result.current[1](['b', 'a']));
    expect(JSON.parse(localStorage.getItem('acc.columns.two')!)).toEqual(['b', 'a']);
    // The first page's order is left as it was.
    expect(JSON.parse(localStorage.getItem('acc.columns.one')!)).toEqual(['b', 'a']);
  });

  it('renders the gallery demo with the pattern root', () => {
    const { container } = render(
      <ThemeProvider>
        <demo.Component />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-sdk-pattern="connected-cards"]')).not.toBeNull();
  });

  it('supports spacing="separate" with 16px ACC_CARD_GAP, full card corners, and reorderable={false}', () => {
    const { container } = render(
      <ThemeProvider>
        <ConnectedCards
          id="sep"
          label={SDK_DEMO_CONNECTED_CARDS_LABEL}
          spacing="separate"
          reorderable={false}
          items={ITEMS}
          onReorder={() => {}}
          renderCard={(item, ctx) => (
            <div data-acc-col-head="">
              {item.label}
              {ctx.handle}
            </div>
          )}
        />
      </ThemeProvider>,
    );
    const root = container.querySelector('#sep') as HTMLElement;
    expect(root.getAttribute('data-sdk-variant')).toBe('separate');
    expect(root.className).toContain('gap-[var(--acc-card-gap,16px)]');
    expect(root.querySelectorAll('[data-acc-col-grip]')).toHaveLength(0);
    frames().forEach((f) => {
      expect(f.className).toContain('rounded-card');
      expect(f.className).not.toMatch(/rounded-(?:ss|se|es|ee)-small/);
    });
  });
});
