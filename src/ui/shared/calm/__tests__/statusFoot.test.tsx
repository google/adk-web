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

// A Key metrics card's foot: one link at the card's foot to the whole list its figure stands for.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ACC_CARD_DIVIDER_ABOVE } from '../../card.ts';
import { ACC_TEXT_ACTION } from '../../hoverInk.ts';
import { ACC_STATUS_CELL, ACC_STATUS_FOOT, ACC_STATUS_LI, ACC_STATUS_ROOM, StatusCard, StatusCards, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../../../platform/shared/calm/StatusGrid.tsx';

const link = (label: string) => (
  <a href="#all" className={ACC_TEXT_ACTION} data-test-foot="">
    {label}
  </a>
);
const footer = (n: number): Status['footer'] => ({
  label: 'Top agents',
  kind: 'list',
  rows: Array.from({ length: n }, (_, i) => ({ label: `agent_${i + 1}`, value: `${9 - i}`, agent: `agent_${i + 1}` })),
});
const status = (id: string, over: Partial<Status> = {}): Status => ({ id, title: `Title ${id}`, value: '11', footer: footer(3), ...over });
const wrap = (node: React.ReactNode) => (
  <MemoryRouter>
    <ThemeProvider>{node}</ThemeProvider>
  </MemoryRouter>
);
const draw = (statuses: Status[]) => render(wrap(<StatusCards statuses={statuses} />));
const card = (id: string) => document.getElementById(id)!;
const focusables = (el: Element) => [...el.querySelectorAll<HTMLElement>('a[href], button, [tabindex]:not([tabindex="-1"])')];
const dom = (el: Element) => el.outerHTML.replace(/_r_[0-9a-z]+_/g, 'ID');

describe('a Key metrics card’s foot', () => {
  it('renders last, inside the card, 16px under the footer’s rows on the text axis, in Body S, and takes focus', () => {
    draw([status('a', { foot: link('All 11 agents') })]);
    const a = card('a');
    const foot = a.querySelector<HTMLElement>('[data-acc-status-foot]')!;
    expect(foot).toBeTruthy();
    const room = a.querySelector(`[class="${ACC_STATUS_ROOM}"]`)!;
    const block = room.lastElementChild!;
    expect(block).toHaveAttribute('data-acc-status-footer');
    expect(block.firstElementChild!.lastElementChild).toBe(foot);
    expect(foot.previousElementSibling!.matches('[data-acc-footer-list], [data-acc-footer-bars]') || !!foot.previousElementSibling!.querySelector('ul')).toBe(true);
    expect(foot.className).toBe(`${ACC_STATUS_FOOT} mt-4`);
    expect(foot.getAttribute('style')).toBeNull();
    const anchor = foot.querySelector('a')!;
    expect(anchor.className).toBe(ACC_TEXT_ACTION);
    expect(anchor).toHaveTextContent('All 11 agents');
    const stops = focusables(a);
    expect(stops.at(-1)).toBe(anchor);
    expect(stops.filter((s) => s.hasAttribute('data-acc-footer-agent'))).toHaveLength(3);
    act(() => anchor.focus());
    expect(document.activeElement).toBe(anchor);
  });

  it('with no footer rows, sits under the footer’s line with the rows’ 12px, the line where a footer’s would be', () => {
    draw([status('a', { footer: undefined, foot: link('All 11 agents') })]);
    const block = card('a').querySelector('[data-acc-status-footer]')!;
    expect(block.className).toBe('flex flex-1 flex-col pt-4');
    const line = block.firstElementChild!;
    expect(line.className).toBe(`${ACC_CARD_DIVIDER_ABOVE} flex flex-1 flex-col justify-end pt-3`);
    expect(line.children).toHaveLength(1);
    expect(line.firstElementChild!.className).toBe(ACC_STATUS_FOOT);
    expect(card('a').querySelectorAll('[data-acc-footer-row]')).toHaveLength(0);
  });

  it('keeps the cards of a row on one height: every card with a footer and no foot holds the foot’s line empty, at the same place', () => {
    draw([status('a', { foot: link('All 11 agents') }), status('b'), status('c', { footer: footer(1) })]);
    for (const id of ['a', 'b', 'c']) {
      expect(card(id).parentElement!.className).toBe(ACC_STATUS_LI);
      expect(card(id).className).toContain(ACC_STATUS_CELL);
      const end = card(id).querySelector('[data-acc-status-footer] > div')!.lastElementChild!;
      expect(end.className).toBe(`${ACC_STATUS_FOOT} mt-4`);
      expect(end.matches(id === 'a' ? '[data-acc-status-foot]' : '[data-acc-status-foot-room]')).toBe(true);
    }
    const room = card('b').querySelector('[data-acc-status-foot-room]')!;
    expect(room).toHaveAttribute('aria-hidden', 'true');
    expect(room.childNodes).toHaveLength(0);
    expect(focusables(card('b')).some((s) => room.contains(s))).toBe(false);
  });

  it('leaves a group with no foot as it was: no foot, no empty line, the same DOM as statuses that never heard of a foot', () => {
    const plain = [status('a'), status('b', { footer: undefined, detail: 'of 4 cloud agents' }), status('c', { footer: footer(2) })];
    const { container, unmount } = draw(plain);
    const before = dom(container);
    expect(container.querySelectorAll('[data-acc-status-foot], [data-acc-status-foot-room]')).toHaveLength(0);
    const block = card('a').querySelector('[data-acc-status-footer]')!;
    expect(block.className).toBe('mt-auto pt-4');
    expect(block.firstElementChild!.className).toBe(`${ACC_CARD_DIVIDER_ABOVE} pt-3`);
    expect(block.firstElementChild!.children).toHaveLength(1);
    unmount();
    const again = draw(plain.map((s) => ({ ...s, foot: undefined })));
    expect(dom(again.container)).toBe(before);
  });

  it('draws the foot on the standalone card, after its rows; a card with a foot does not act, the foot is its action', () => {
    const onClick = vi.fn();
    render(<StatusCard status={status('s', { footer: undefined, onClick, actionLabel: 'Open', foot: link('All 3 agents') })} />);
    const s = card('s');
    expect(s.tagName).toBe('DIV');
    expect(s.querySelector('button')).toBeNull();
    const block = s.lastElementChild!;
    expect(block).toHaveAttribute('data-acc-status-footer');
    expect(block.className).toBe('flex flex-1 flex-col pt-3');
    expect(focusables(s).at(-1)).toHaveTextContent('All 3 agents');
    render(<StatusCard status={status('t', { footer: undefined, onClick, actionLabel: 'Open t' })} />);
    expect(card('t').tagName).toBe('BUTTON');
  });

  it('draws the foot on the ghost a drag lifts, inert: no tab stop or press inside the aria-hidden float', () => {
    render(wrap(<StatusCard status={status('g', { foot: link('All 11 agents') })} frame="cell" lifted />));
    const ghost = document.getElementById('g-ghost')!;
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    const foot = ghost.querySelector<HTMLElement>('[data-acc-status-foot]')!;
    expect(foot).toHaveTextContent('All 11 agents');
    expect(foot).toHaveAttribute('inert');
    render(wrap(<StatusCard status={status('h')} frame="cell" lifted footRoom />));
    expect(document.querySelector('#h-ghost [data-acc-status-foot-room]')).toBeTruthy();
  });
});

describe('a foot in the reordering grid', () => {
  const SLOT = 312;
  const indexOf = (el: Element) => [...(el.parentElement?.children ?? [])].indexOf(el);
  const offsets = {
    offsetLeft: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? indexOf(el) * SLOT : 0),
    offsetTop: () => 0,
    offsetWidth: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? 300 : 0),
    offsetHeight: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? 220 : 0),
  };
  const saved = Object.fromEntries(Object.keys(offsets).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]));
  const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
  beforeEach(() => {
    for (const [k, get] of Object.entries(offsets))
      Object.defineProperty(HTMLElement.prototype, k, {
        configurable: true,
        get() {
          return get(this as HTMLElement);
        },
      });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const li = this.closest('[data-acc-status-item]');
      const x = li && this === li ? indexOf(li) * SLOT : 0;
      return { x, y: 0, left: x, top: 0, width: li ? 300 : 0, height: li ? 220 : 0, right: x + (li ? 300 : 0), bottom: li ? 220 : 0, toJSON: () => ({}) } as DOMRect;
    });
    Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
  });
  afterEach(() => {
    for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    vi.restoreAllMocks();
    document.documentElement.classList.remove('cursor-grabbing');
  });
  const statuses = [status('k-a', { foot: link('All 11 agents') }), status('k-b'), status('k-c')];
  const drawGrid = (onReorder = vi.fn()) => render(wrap(<StatusGrid statuses={statuses} onReorder={onReorder} />));

  it('is the card’s last tab stop after its grip and footer links, and every other card keeps the foot’s line', () => {
    drawGrid();
    const stops = focusables(card('k-a'));
    expect(stops[0]).toHaveAttribute('data-acc-status-grip');
    expect(stops.at(-1)).toHaveTextContent('All 11 agents');
    expect(card('k-b').querySelector('[data-acc-status-foot-room]')).toBeTruthy();
    expect(card('k-c').querySelector('[data-acc-status-foot-room]')).toBeTruthy();
  });

  it('starts no drag from a press and 40px of travel on the foot; the grip still drags, and the ghost carries the foot', () => {
    const onReorder = vi.fn();
    drawGrid(onReorder);
    const anchor = card('k-a').querySelector<HTMLElement>('[data-test-foot]')!;
    fireEvent.pointerDown(anchor, { ...pointer, clientX: 40, clientY: 200 });
    fireEvent.pointerMove(window, { ...pointer, clientX: 80, clientY: 200 });
    fireEvent.pointerMove(anchor, { ...pointer, clientX: 400, clientY: 200 });
    fireEvent.pointerUp(window, { ...pointer, clientX: 400, clientY: 200 });
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    expect(document.querySelector('[data-acc-held]')).toBeNull();
    expect(onReorder).not.toHaveBeenCalled();
    const grip = document.getElementById('k-a-move')!;
    fireEvent.pointerDown(grip, { ...pointer, clientX: 280, clientY: 20 });
    fireEvent.pointerMove(grip, { ...pointer, clientX: 300, clientY: 20 });
    const ghost = document.querySelector<HTMLElement>('[data-acc-status-ghost]')!;
    expect(ghost).toBeTruthy();
    const foot = ghost.querySelector<HTMLElement>('[data-acc-status-foot]')!;
    expect(foot).toHaveTextContent('All 11 agents');
    expect(foot).toHaveAttribute('inert');
    fireEvent.keyDown(window, { key: 'Escape' });
  });
});
