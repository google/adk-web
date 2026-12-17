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

// Guards connected columns: cards that are columns of one subject sit 4px apart,
// the card corner on the group's outline and UI kit small where two meet, with a grip that reorders them by pointer or
// keys, and a person's order kept per page.
import React from 'react';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ConnectedColumns, useColumnOrder, type ColumnItem } from '../../../../platform/shared/calm/ConnectedColumns.tsx';
import { ACC_GROUP_GAP, groupCornerClass } from '../statusGroup.ts';
import { LIFT_MS } from '../../../../platform/shared/calm/StatusGrid.tsx';
import { ACC_SPRING_MS } from '../../motion.ts';
import { ACC_CONNECTED_COLUMNS_LABEL } from '../../../../copy.ts';

const items: ColumnItem[] = [
  { id: 'a', label: 'Run A' },
  { id: 'b', label: 'Run B' },
];

const renderColumns = (props: Partial<React.ComponentProps<typeof ConnectedColumns>> = {}) => {
  const onReorder = vi.fn();
  const utils = render(
    <ThemeProvider>
      <ConnectedColumns
        id="cols"
        label={ACC_CONNECTED_COLUMNS_LABEL}
        items={items}
        onReorder={onReorder}
        renderCard={(item, ctx) => (
          <div data-acc-col-head="" data-card={item.id}>
            {item.label}
            {ctx.handle}
          </div>
        )}
        {...props}
      />
    </ThemeProvider>,
  );
  return { ...utils, onReorder };
};

afterEach(() => localStorage.clear());

describe('AccConnectedColumns (`[connected columns]`)', () => {
  it('joins the cards 4px apart, the card corner on the outline and the small corner at the seam', () => {
    renderColumns();
    const group = document.getElementById('cols')!;
    expect(group.getAttribute('role')).toBe('list');
    expect(group.className.split(/\s+/)).toContain(ACC_GROUP_GAP);
    const cards = [...document.querySelectorAll<HTMLElement>('[data-acc-col-card]')];
    expect(cards).toHaveLength(2);
    cards.forEach((card, i) => {
      for (const c of groupCornerClass(i, 2, { columns: 2 }).split(' ')) expect(card.className.split(/\s+/)).toContain(c);
    });
    // The first card rounds its start corners and meets the second with small ones; the second mirrors it.
    expect(cards[0].className).toContain('rounded-ss-card');
    expect(cards[0].className).toContain('rounded-se-small');
    expect(cards[1].className).toContain('rounded-ss-small');
    expect(cards[1].className).toContain('rounded-ee-card');
  });

  it('gives each card a named grip that the arrow keys move, and says where it went', () => {
    const { onReorder } = renderColumns();
    const grip = document.getElementById('cols-a-move')!;
    expect(grip.getAttribute('aria-label')).toBe('Move Run A');
    expect(grip.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    expect(onReorder).toHaveBeenCalledWith(['b', 'a']);
    expect(document.querySelector('[data-acc-columns-live]')?.textContent).toBe('Run A moved to 2 of 2');
    fireEvent.keyDown(document.getElementById('cols-b-move')!, { key: 'Home' });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'a']);
  });

  it('keeps the lifted ghost over the group and above the nav: past the group’s edge the pointer runs on alone', () => {
    // The group spans x 300 to 1452 and B starts at 878. A grip at the end of B's header dragged far left would carry the
    // column-wide ghost off the window and under the nav (Compare).
    const rect = (left: number, width: number) => ({ x: left, y: 500, left, top: 500, width, height: 400, right: left + width, bottom: 900, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if ((this as HTMLElement).id === 'cols') return rect(300, 1152);
      const col = this.closest('[data-acc-col]');
      return col && this === col ? rect(col.getAttribute('data-acc-col') === 'a' ? 300 : 878, 574) : rect(0, 0);
    });
    Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
    const width = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1512 });
    try {
      renderColumns();
      const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
      const ghostX = () => Number(/translate3d\((-?[\d.]+)px/.exec(document.querySelector<HTMLElement>('[data-acc-columns-ghost]')!.style.transform)![1]);
      fireEvent.pointerDown(document.getElementById('cols-b-move')!, { ...pointer, clientX: 1400, clientY: 520 });
      fireEvent.pointerMove(document.body, { ...pointer, clientX: 1390, clientY: 522 });
      // Inside the group the ghost keeps the grab's offset.
      expect(ghostX()).toBe(868);
      expect(document.querySelector('[data-acc-columns-ghost]')!.className).toContain('z-[30100]');
      fireEvent.pointerMove(document.body, { ...pointer, clientX: 476, clientY: 557 });
      expect(ghostX()).toBe(300);
      fireEvent.pointerUp(document.body, { ...pointer, clientX: 476, clientY: 557 });
    } finally {
      if (width) Object.defineProperty(window, 'innerWidth', width);
      else Reflect.deleteProperty(window, 'innerWidth');
      vi.restoreAllMocks();
    }
  });

  it('lifts the whole card with `ghost="card"`, the Key metrics’ way (`[card lift]`): its size, a copy, no ids, free of the group', () => {
    // The group at x 300, y 500; card B 574 x 400 laid out 578px in: the float takes its size and starts on its own top
    // edge (as laid out, offsets), not its header's.
    const rect = (left: number, width: number) => ({ x: left, y: 500, left, top: 500, width, height: 400, right: left + width, bottom: 900, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (this as HTMLElement).id === 'cols' ? rect(300, 1152) : rect(0, 0);
    });
    const slotOf = (el: HTMLElement) => (el.hasAttribute('data-acc-col') ? el.getAttribute('data-acc-col') : null);
    const offsets = {
      offsetLeft: (el: HTMLElement) => (slotOf(el) === 'b' ? 578 : 0),
      offsetTop: () => 0,
      offsetWidth: (el: HTMLElement) => (slotOf(el) ? 574 : 0),
      offsetHeight: (el: HTMLElement) => (slotOf(el) ? 400 : 0),
    };
    const saved = Object.keys(offsets).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)] as const);
    for (const [k, get] of Object.entries(offsets)) {
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return get(this); } });
    }
    Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
    const width = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1512 });
    try {
      renderColumns({
        ghost: 'card',
        frame: 'host',
        renderCard: (item, ctx) => (
          <section id={`card-${item.id}`} data-card={item.id} className={ctx.corners}>
            <h3 id={`card-${item.id}-title`}>{item.label}</h3>
            {ctx.handle}
          </section>
        ),
      });
      const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
      fireEvent.pointerDown(document.getElementById('cols-b-move')!, { ...pointer, clientX: 1400, clientY: 520 });
      fireEvent.pointerMove(document.body, { ...pointer, clientX: 1390, clientY: 522 });
      const ghost = document.querySelector<HTMLElement>('[data-acc-columns-ghost]')!;
      expect(ghost.getAttribute('data-acc-columns-lift')).toBe('card');
      expect(ghost.style.width).toBe('574px');
      expect(ghost.style.height).toBe('400px');
      expect(ghost.style.transform).toContain('translate3d(868px, 502px, 0)');
      expect(ghost.hasAttribute('inert')).toBe(true);
      // The float is the card itself, copied at the lift: its words, none of its ids, none of its place's corners.
      const copy = ghost.querySelector<HTMLElement>('[data-card="b"]')!;
      expect(copy.textContent).toContain('Run B');
      expect(ghost.querySelectorAll('[id]')).toHaveLength(0);
      expect(copy.className).not.toMatch(/rounded-(?:ss|se|es|ee)-/);
      expect(document.querySelectorAll('#card-b')).toHaveLength(1);
      // Free of the group: dragged far left and up, past the group's edges, the float stays under the pointer.
      fireEvent.pointerMove(document.body, { ...pointer, clientX: 200, clientY: 100 });
      expect(ghost.style.transform).toContain('translate3d(-322px, 80px, 0)');
      fireEvent.pointerUp(document.body, { ...pointer, clientX: 200, clientY: 100 });
    } finally {
      for (const [k, d] of saved) {
        if (d) Object.defineProperty(HTMLElement.prototype, k, d);
        else Reflect.deleteProperty(HTMLElement.prototype, k);
      }
      if (width) Object.defineProperty(window, 'innerWidth', width);
      else Reflect.deleteProperty(window, 'innerWidth');
      vi.restoreAllMocks();
    }
  });

  it('lands a card lifted whole by itself (`[size glide]`): from the float’s place and size into its slot, nothing fading', () => {
    // When it snaps after a drag, the change from full width to the smaller width is smooth. Card B, 574 x 400, is
    // held 10px left of its place; on the drop its slot fills the row (1152 wide). The card itself takes over from the
    // float at the float's place and size, laid out wider at every step, with no copy fading through it.
    const rect = (left: number, width: number) => ({ x: left, y: 500, left, top: 500, width, height: 400, right: left + width, bottom: 900, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (this as HTMLElement).id === 'cols' ? rect(300, 1152) : rect(0, 0);
    });
    const size = { w: 574 };
    const sized = (el: HTMLElement) => el.hasAttribute('data-acc-col') || el.hasAttribute('data-card');
    const offsets = {
      offsetLeft: (el: HTMLElement) => (el.getAttribute('data-acc-col') === 'b' ? 578 : 0),
      offsetTop: () => 0,
      offsetWidth: (el: HTMLElement) => (sized(el) ? size.w : 0),
      offsetHeight: (el: HTMLElement) => (sized(el) ? 400 : 0),
    };
    const saved = Object.keys(offsets).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)] as const);
    for (const [k, get] of Object.entries(offsets)) {
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { return get(this); } });
    }
    const animations: { el: Element; frames: Keyframe[]; anim: { cancel: () => void; onfinish: (() => void) | null } }[] = [];
    const animate = vi.fn(function (this: Element, frames: Keyframe[]) {
      const anim = { cancel: vi.fn(), onfinish: null as (() => void) | null, finished: Promise.resolve() };
      animations.push({ el: this, frames, anim });
      return anim;
    });
    Object.assign(Element.prototype, { animate, setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    try {
      renderColumns({
        ghost: 'card',
        frame: 'host',
        renderCard: (item, ctx) => (
          <section id={`card-${item.id}`} data-card={item.id} className={ctx.corners}>
            <h3>{item.label}</h3>
            {ctx.handle}
          </section>
        ),
      });
      const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
      fireEvent.pointerDown(document.getElementById('cols-b-move')!, { ...pointer, clientX: 1400, clientY: 520 });
      fireEvent.pointerMove(document.body, { ...pointer, clientX: 1390, clientY: 522 });
      const ghost = document.querySelector<HTMLElement>('[data-acc-columns-ghost]')!;
      expect(ghost.style.transform).toContain('translate3d(868px, 502px, 0)');
      // Let go there: the card's slot now fills its row.
      size.w = 1152;
      const queued = frames.length;
      fireEvent.pointerUp(document.body, { ...pointer, clientX: 1390, clientY: 522 });
      act(() => frames.slice(queued).forEach((cb) => cb(performance.now())));
      const card = document.getElementById('card-b')!;
      const flight = animations.find((a) => a.el === card)!;
      // The float goes in the frame the card shows: one card the whole way, flying free of the page's clipping.
      expect(document.querySelector('[data-acc-columns-ghost]')).toBeNull();
      expect(card.style.position).toBe('fixed');
      expect(flight.frames[0]).toMatchObject({ width: '574px', height: '400px' });
      expect(String(flight.frames[0].transform)).toContain('translate(868px, 502px)');
      expect(flight.frames.at(-1)).toMatchObject({ width: '1152px', height: '400px', transform: 'translate(878px, 500px) rotate(0deg) scale(1)' });
      // The width is laid out at every step on the spring, never stretched, and nothing fades.
      const widths = flight.frames.map((f) => parseFloat(String(f.width)));
      expect(widths.every((w, i) => i === 0 || w >= widths[i - 1])).toBe(true);
      expect(animations.flatMap((a) => a.frames).some((f) => 'opacity' in f)).toBe(false);
      // Landed, the card is back in its slot's flow with nothing left over.
      act(() => flight.anim.onfinish?.());
      expect(card.style.position).toBe('');
      const slot = document.querySelector<HTMLElement>('[data-acc-col="b"]')!;
      expect(slot.style.zIndex).toBe('');
      expect(slot.style.height).toBe('');
      expect(slot.style.opacity).toBe('');
    } finally {
      for (const [k, d] of saved) {
        if (d) Object.defineProperty(HTMLElement.prototype, k, d);
        else Reflect.deleteProperty(HTMLElement.prototype, k);
      }
      vi.restoreAllMocks();
      Reflect.deleteProperty(Element.prototype, 'animate');
    }
  });

  it('glides the cards when the host reorders them, the card corner all round on the way (`[swap glide]`)', () => {
    // Swap, the baseline menu or Back reorder from outside: the owner reads the places before React moves the cards.
    vi.useFakeTimers();
    const animate = vi.fn(() => ({ onfinish: null, cancel: vi.fn() }));
    Object.assign(Element.prototype, { animate });
    const rect = (left: number) => ({ x: left, y: 500, left, top: 500, width: 574, height: 400, right: left + 574, bottom: 900, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const col = this.closest('[data-acc-col]');
      if (!col || this !== col) return rect(0);
      return rect([...col.parentElement!.children].indexOf(col) === 0 ? 300 : 878);
    });
    try {
      const props = { id: 'cols', label: ACC_CONNECTED_COLUMNS_LABEL, onReorder: () => undefined, renderCard: (item: ColumnItem) => <div data-acc-col-head="">{item.label}</div> };
      const { rerender } = render(
        <ThemeProvider>
          <ConnectedColumns {...props} items={items} />
        </ThemeProvider>,
      );
      expect(animate).not.toHaveBeenCalled();
      rerender(
        <ThemeProvider>
          <ConnectedColumns {...props} items={[items[1], items[0]]} />
        </ThemeProvider>,
      );
      // Each card starts where it was drawn and travels to its new place; the one taking the first place passes over.
      const from = (id: string) => {
        const el = document.querySelector<HTMLElement>(`[data-acc-col="${id}"]`)!;
        const call = (animate.mock.calls as unknown as [Keyframe[]][]).find((_, i) => (animate.mock.contexts as unknown[])[i] === el)!;
        return { first: call[0][0].transform, z: Number(el.style.zIndex) };
      };
      expect(from('a').first).toBe('translate(-578px, 0px)');
      expect(from('b').first).toBe('translate(578px, 0px)');
      expect(from('b').z).toBeGreaterThan(from('a').z);
      const group = document.getElementById('cols')!;
      const cards = () => [...document.querySelectorAll<HTMLElement>('[data-acc-col-card]')];
      expect(group.hasAttribute('data-acc-gliding')).toBe(true);
      cards().forEach((card) => expect(card.className).not.toMatch(/rounded-(ss|se|es|ee)-/));
      // The seams form again as the cards land: the 150ms morph ends with the 320ms glide.
      act(() => {
        vi.advanceTimersByTime(ACC_SPRING_MS - LIFT_MS);
      });
      expect(group.hasAttribute('data-acc-gliding')).toBe(false);
      expect(cards()[0].className).toContain('rounded-se-small');
      expect(cards()[1].className).toContain('rounded-ss-small');
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      Reflect.deleteProperty(Element.prototype, 'animate');
    }
  });

  it('draws no grip for a card alone, whose corners are all the card corner', () => {
    renderColumns({ items: [items[0]] });
    expect(document.getElementById('cols-a-move')).toBeNull();
    const cards = document.querySelectorAll<HTMLElement>('[data-acc-col-card]');
    expect(cards[0].className).toContain('rounded-ss-card');
    expect(cards[0].className).toContain('rounded-ee-card');
  });

  it('lets a host draw its own card with the corners, and sets the grip in the card corner', () => {
    render(
      <ThemeProvider>
        <ConnectedColumns
          id="host"
          label={ACC_CONNECTED_COLUMNS_LABEL}
          items={items}
          onReorder={() => undefined}
          frame="host"
          handlePlacement="corner"
          renderCard={(item, ctx) => <section data-host-card={item.id} className={ctx.corners} />}
        />
      </ThemeProvider>,
    );
    expect(document.querySelectorAll('[data-acc-col-card]')).toHaveLength(0);
    expect(document.querySelector('[data-host-card="a"]')!.className).toContain('rounded-se-small');
    const grip = document.getElementById('host-b-move')!;
    expect(grip.closest('[data-acc-col="b"]')).toBeTruthy();
    expect(grip.closest('section')).toBeNull();
  });

  it('joins a full-width lead card over the columns by the same seam, and keeps it in place (`[lead card]`)', () => {
    renderColumns({ lead: ({ corners }) => <section data-lead-card="" className={corners} /> });
    const group = document.querySelector<HTMLElement>('[data-acc-columns-group]')!;
    expect(group.className.split(/\s+/)).toContain(ACC_GROUP_GAP);
    // The lead comes first, outside the list: it has no grip and is never a drop slot.
    expect(group.firstElementChild!.hasAttribute('data-acc-columns-lead')).toBe(true);
    expect(group.lastElementChild!.id).toBe('cols');
    const lead = document.querySelector<HTMLElement>('[data-lead-card]')!;
    expect(lead.closest('[role="list"]')).toBeNull();
    expect(lead.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-ss-card', 'rounded-se-card', 'rounded-es-small', 'rounded-ee-small']));
    expect(document.querySelectorAll('[data-acc-col-grip]')).toHaveLength(2);
    // The first row meets it with small corners; the outline's bottom keeps the card corner.
    const cards = [...document.querySelectorAll<HTMLElement>('[data-acc-col-card]')];
    expect(cards[0].className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-ss-small', 'rounded-se-small', 'rounded-es-card']));
    expect(cards[1].className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-ss-small', 'rounded-se-small', 'rounded-ee-card']));

    // While a column is held, the lead shows the card corner all round with the rest; the seams form again on release.
    Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
    fireEvent.pointerDown(document.getElementById('cols-a-move')!, { ...pointer, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 40, clientY: 30 });
    expect(lead.className).not.toMatch(/rounded-(ss|se|es|ee)-/);
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 40, clientY: 30 });
    expect(lead.className).toContain('rounded-es-small');
  });

  it('shares its rows with the cards when asked, so a row sits on one line in every card', () => {
    renderColumns({ rows: 5 });
    const group = document.getElementById('cols')!;
    expect(group.style.gridTemplateRows).toBe('repeat(5, auto)');
    const card = document.querySelector<HTMLElement>('[data-acc-col-card]')!;
    expect(card.className).toContain('[grid-template-rows:subgrid]');
  });

  it('keeps a person’s order per page, puts a new card where the page lists it, and keeps a hidden card’s place', () => {
    localStorage.setItem('acc.columns.page', JSON.stringify(['c', 'a', 'gone']));
    const { result, rerender } = renderHook(({ ids }) => useColumnOrder('page', ids), { initialProps: { ids: ['a', 'b', 'c'] } });
    expect(result.current[0]).toEqual(['c', 'a', 'b']);
    act(() => result.current[1](['a', 'c', 'b']));
    expect(result.current[0]).toEqual(['a', 'c', 'b']);
    expect(JSON.parse(localStorage.getItem('acc.columns.page')!)).toEqual(['a', 'c', 'b', 'gone']);
    rerender({ ids: ['a', 'b'] });
    expect(result.current[0]).toEqual(['a', 'b']);
  });
});
