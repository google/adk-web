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

// Monitoring behaviors owned by `connected-cards`: the whole-card lift
// (`ghost="card"`), the freeform drag, the size glide, the card that lands itself on the
// drop spring at the release's speed (`landCard`), and the board form (`form="board"`). Driven with
// the input helpers of `sdk/testing`; jsdom has no layout, so each test lays the slots out itself.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { SDK_DEMO_CONNECTED_CARDS_LABEL } from '../../../../copy/sdkCards.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { drag, press, type StepRunner } from '../../../testing/input.ts';
import { dropOffset, DROP_MAX_S, DROP_MIN_S } from '../../../core/motion/dropSpring.ts';
import { ConnectedCards, type ConnectedCardItem } from '../ConnectedCards.tsx';
import { boardCornerClasses } from '../board.ts';
import { connectedCardsBoardTreatment, connectedCardsLiftTreatment } from '../treatment.ts';

/** The group's box on the page, and each slot's place in it: `index` on a row of 400px slots 4px apart. */
const GRID = { left: 300, top: 500 };
let widthAt: (key: string, index: number) => number = () => 400;
const slotOf = (el: Element) => (el instanceof HTMLElement && el.hasAttribute('data-acc-col') ? el : null);
const indexOf = (slot: Element) => [...slot.parentElement!.children].filter((c) => c.hasAttribute('data-acc-col')).indexOf(slot);
const boxOf = (slot: HTMLElement) => {
  const i = indexOf(slot);
  return { left: i * 404, top: 0, width: widthAt(slot.getAttribute('data-acc-col')!, i), height: 300 };
};
const rect = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;

const saved: [string, PropertyDescriptor | undefined][] = [];
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.hasAttribute('data-acc-columns')) return rect(GRID.left, GRID.top, 1212, 300);
    const slot = slotOf(this) ?? slotOf(this.parentElement ?? this);
    if (!slot) return rect(0, 0, 0, 0);
    const b = boxOf(slot);
    return rect(GRID.left + b.left, GRID.top + b.top, b.width, b.height);
  });
  const offsets: Record<string, (el: HTMLElement) => number> = {
    offsetLeft: (el) => (slotOf(el) ? boxOf(el).left : 0),
    offsetTop: () => 0,
    offsetWidth: (el) => {
      const slot = slotOf(el) ?? slotOf(el.parentElement ?? el);
      return slot ? boxOf(slot).width : 0;
    },
    offsetHeight: (el) => (slotOf(el) ?? slotOf(el.parentElement ?? el) ? 300 : 0),
  };
  for (const [k, get] of Object.entries(offsets)) {
    saved.push([k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return get(this); } });
  }
}

/** Every animation the page starts: the element, its keyframes and its options. */
const animations: { el: Element; frames: Keyframe[]; options: KeyframeAnimationOptions; anim: { cancel: () => void; onfinish: (() => void) | null } }[] = [];
function recordAnimations() {
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const anim = { id: options?.id ?? '', playState: 'running', cancel: vi.fn(), onfinish: null as (() => void) | null, addEventListener: vi.fn(), finished: Promise.resolve() };
      animations.push({ el: this, frames, options, anim });
      return anim;
    },
    getAnimations: () => [],
  });
}

const ITEMS: ConnectedCardItem[] = [
  { id: 'a', label: 'Requests', width: 'third' },
  { id: 'b', label: 'Errors', width: 'third' },
  { id: 'c', label: 'Latency', width: 'full' },
];

const Board: React.FC<{ items?: ConnectedCardItem[]; form?: 'columns' | 'board' }> = ({ items = ITEMS, form = 'board' }) => {
  const [order, setOrder] = useState(items.map((i) => i.id));
  return (
    <ThemeProvider>
      <ConnectedCards
        id="board"
        label={SDK_DEMO_CONNECTED_CARDS_LABEL}
        items={order.map((id) => items.find((i) => i.id === id)!)}
        onReorder={setOrder}
        form={form}
        frame="host"
        ghost="card"
        renderCard={(item, ctx) => (
          <section id={`card-${item.id}`} data-card={item.id} className={ctx.corners}>
            <h3 id={`card-${item.id}-title`}>{item.label}</h3>
            {ctx.handle}
          </section>
        )}
      />
    </ThemeProvider>
  );
};

const grip = (key: string) => document.getElementById(`board-${key}-move`)!;
const ghost = () => document.querySelector<HTMLElement>('[data-acc-columns-ghost]');
const actRun: StepRunner = (step) => act(step);

beforeEach(() => {
  animations.length = 0;
  widthAt = () => 400;
  layOut();
  recordAnimations();
  Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1512 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const [k, d] of saved.splice(0)) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else Reflect.deleteProperty(HTMLElement.prototype, k);
  }
  Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(Element.prototype, 'getAnimations');
  localStorage.clear();
  document.documentElement.className = '';
});

describe('connected-cards: the board form (`[monitoring board]`)', () => {
  it('lays the cards out as one wrapping row at their widths, a grip on every card, the rectangle’s corners', () => {
    const { container } = render(<Board />);
    const root = document.getElementById('board')!;
    expect(root.getAttribute('data-sdk-variant')).toBe('board');
    expect(root.style.gridTemplateColumns).toBe('');
    const report = checkTreatment(container, connectedCardsBoardTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect([...root.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-board-width'))).toEqual(['third', 'third', 'full']);
    expect(root.querySelectorAll('[data-acc-col-grip]')).toHaveLength(3);
    // The rows (two thirds widen to fill one row, then the full card) make one rectangle: only its four corners are
    // the card corner, by the order, under `lg` and from it.
    const corners = boardCornerClasses(['third', 'third', 'full']);
    ITEMS.forEach((item, i) => {
      for (const c of corners[i].split(' ')) expect(document.getElementById(`card-${item.id}`)!.className.split(/\s+/)).toContain(c);
    });
  });

  it('moves a full-width card with the keys, the corners following the new rows', async () => {
    render(<Board />);
    act(() => grip('c').focus());
    await press(document, 'Home', actRun);
    expect([...document.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'))).toEqual(['c', 'a', 'b']);
    // The cards glide with the card corner all round; the seams form again as they land.
    await act(() => new Promise<void>((r) => setTimeout(r, 250)));
    const corners = boardCornerClasses(['full', 'third', 'third']);
    expect(document.getElementById('card-c')!.className).toContain(corners[0].split(' ')[0]);
  });
});

describe('connected-cards: the card lift (`[card lift]`)', () => {
  it('lifts the whole card: a copy at its slot’s size on glow 1, no ids, free of the group', async () => {
    render(<Board />);
    const seen: { transform: string; width: string; height: string }[] = [];
    const run: StepRunner = async (step) => {
      await act(step);
      const g = ghost();
      if (g) seen.push({ transform: g.style.transform, width: g.style.width, height: g.style.height });
      if (g && seen.length === 1) {
        const report = checkTreatment(g, connectedCardsLiftTreatment);
        expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
        const copy = g.querySelector<HTMLElement>('[data-card="b"]')!;
        expect(copy.textContent).toContain('Errors');
        expect(g.querySelectorAll('[id]')).toHaveLength(0);
        expect(g.querySelectorAll('[data-sdk-reorder-handle], [data-sdk-part]')).toHaveLength(0);
        expect(copy.className).not.toMatch(/rounded-(?:ss|se|es|ee)-/);
      }
    };
    // Card B sits 404px in: grabbed at its grip, carried past the group's top and left edges.
    await drag(grip('b'), [{ x: 1080, y: 520 }, { x: 1070, y: 522 }, { x: 100, y: 60 }], {}, run);
    expect(seen[0]).toMatchObject({ width: '400px', height: '300px' });
    expect(seen[0].transform).toContain('translate3d(694px, 502px, 0)');
    // Free of the group: 200px left of the window's group edge and above it, the float stays under the pointer.
    expect(seen[1].transform).toContain('translate3d(-276px, 40px, 0)');
  });

  it('keeps the compact header ghost inside the group for columns (the default)', async () => {
    render(
      <ThemeProvider>
        <ConnectedCards
          id="cols"
          label={SDK_DEMO_CONNECTED_CARDS_LABEL}
          items={ITEMS.slice(0, 2)}
          onReorder={() => undefined}
          renderCard={(item, ctx) => (
            <div data-acc-col-head="">
              {item.label}
              {ctx.handle}
            </div>
          )}
        />
      </ThemeProvider>,
    );
    const xs: number[] = [];
    const run: StepRunner = async (step) => {
      await act(step);
      const g = ghost();
      if (g) xs.push(Number(/translate3d\((-?[\d.]+)px/.exec(g.style.transform)![1]));
    };
    await drag(document.getElementById('cols-b-move')!, [{ x: 1080, y: 520 }, { x: 1070, y: 522 }, { x: 100, y: 60 }], {}, run);
    expect(document.querySelector('[data-acc-columns-lift]')).toBeNull();
    expect(Math.min(...xs)).toBe(GRID.left);
  });
});

describe('connected-cards: the size glide and the landing (`[size glide]`, `landCard`)', () => {
  it('grows a card whose slot widened on the glide’s spring, laid out at every step, its slot holding the row', async () => {
    // A card on the first slot is 400 wide; on the second it is 800 (it fills a row there).
    widthAt = (_key, i) => (i === 1 ? 800 : 400);
    render(<Board items={ITEMS.slice(0, 2)} />);
    act(() => grip('a').focus());
    await press(document, 'ArrowRight', actRun);
    const card = document.getElementById('card-a')!;
    const resize = animations.find((a) => a.el === card && a.options.id === 'acc-columns-size')!;
    expect(resize).toBeTruthy();
    expect(resize.options).toMatchObject({ duration: 320, easing: 'linear' });
    expect(resize.frames[0]).toMatchObject({ width: '400px', height: '300px' });
    expect(resize.frames.at(-1)).toMatchObject({ width: '800px', height: '300px' });
    const widths = resize.frames.map((f) => parseFloat(String(f.width)));
    expect(widths.every((w, i) => i === 0 || w >= widths[i - 1])).toBe(true);
    const slot = card.parentElement!;
    expect(slot.style.height).toBe('300px');
    expect(card.style.flex).toMatch(/^(none|0 0 auto)$/);
    act(() => resize.anim.onfinish?.());
    expect(slot.style.height).toBe('');
    expect(card.style.flex).toBe('');
  });

  it('lands the dropped card itself on the drop spring, from the float’s place at the release’s speed', async () => {
    render(<Board items={ITEMS.slice(0, 2)} />);
    // A flick to the right that ends over card A's own slot: the order stays and the card lands home.
    await drag(grip('a'), [{ x: 400, y: 520 }, { x: 410, y: 522 }, { x: 430, y: 522 }, { x: 470, y: 522 }], {}, actRun);
    expect([...document.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'))).toEqual(['a', 'b']);
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    const card = document.getElementById('card-a')!;
    const flight = animations.find((a) => a.el === card && a.options.id === 'acc-columns-land')!;
    expect(flight).toBeTruthy();
    expect(ghost()).toBeNull();
    expect(card.style.position).toBe('fixed');
    const seconds = Number(flight.options.duration) / 1000;
    expect(seconds).toBeGreaterThanOrEqual(DROP_MIN_S);
    expect(seconds).toBeLessThanOrEqual(DROP_MAX_S);
    // From the float (70px right of the slot at x 300) to the slot, upright and unscaled at rest.
    expect(String(flight.frames[0].transform)).toContain('translate(370px, 502px)');
    expect(flight.frames.at(-1)).toMatchObject({ width: '400px', height: '300px', transform: 'translate(300px, 500px) rotate(0deg) scale(1)' });
    // The release's speed carries it on first: its second frame is farther right than a still release would put it.
    const x1 = Number(/translate\((-?[\d.]+)px/.exec(String(flight.frames[1].transform))![1]);
    const still = 300 + dropOffset((1 / (flight.frames.length - 1)) * seconds, 70, 0);
    expect(x1).toBeGreaterThan(still);
    // One card the whole way: nothing fades, the glow is a drop shadow that settles to none.
    expect(animations.flatMap((a) => a.frames).some((f) => 'opacity' in f)).toBe(false);
    expect(String(flight.frames[0].filter)).toContain('drop-shadow');
    // A new press on the landing card sets it in its slot first.
    await act(async () => {
      grip('a').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, pointerType: 'mouse', button: 0, clientX: 400, clientY: 520 }));
    });
    expect(card.style.position).toBe('');
    const slot = card.parentElement!;
    expect(slot.style.zIndex).toBe('');
    expect(slot.style.opacity).toBe('');
  });

  it('lands a canceled card home with no speed (Escape)', async () => {
    render(<Board items={ITEMS.slice(0, 2)} />);
    const run: StepRunner = async (step) => {
      await act(step);
    };
    const g = grip('a');
    await run(async () => {
      g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 676, clientY: 520 }));
    });
    await run(async () => {
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 760, clientY: 522 }));
    });
    await run(async () => {
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 900, clientY: 522 }));
    });
    await press(document, 'Escape', actRun);
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const card = document.getElementById('card-a')!;
    const flight = animations.find((a) => a.el === card && a.options.id === 'acc-columns-land')!;
    expect(flight).toBeTruthy();
    // Still, the spring starts at rest speed: its second frame sits where a still release puts it.
    const seconds = Number(flight.options.duration) / 1000;
    const x0 = Number(/translate\((-?[\d.]+)px/.exec(String(flight.frames[0].transform))![1]);
    const x1 = Number(/translate\((-?[\d.]+)px/.exec(String(flight.frames[1].transform))![1]);
    expect(x1).toBeCloseTo(300 + dropOffset((1 / (flight.frames.length - 1)) * seconds, x0 - 300, 0), 1);
  });
});
