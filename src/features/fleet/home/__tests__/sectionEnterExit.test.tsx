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

// A section that leaves or joins the stack (the vertical movement
// stays smooth and fluid): the behavior the person accepted, on the stack itself. jsdom has
// no layout, so each section stands by its place in the stack (200px apart, 160px tall), and `animate` records calls.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';
import { clearViewLayout } from '../../../../platform/views/viewLayoutStore.ts';
import {
  enterSectionAtRest,
  requestSectionEnter,
  requestSectionExit,
  resetSectionMotion,
} from '../../../../platform/views/sectionMotion.ts';
import { ACC_SECTION_ROOM } from '../../../../ui/shared/canvasMotion.ts';
import type { HomeGroupSpec } from '../../HomeGroups.tsx';
import { HomeGroupStack } from '../HomeGroupStack.tsx';
import { SECTION_ROOM_ANIMATION_ID, SECTION_ROOM_GHOST_ATTR, SECTION_ROOM_GROUND_ATTR } from '../sectionRoom.ts';

vi.mock('../managerHomeContext.tsx', () => ({ useManagerHomeData: () => ({}) }));
const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motion.reduce,
}));

const VIEW = 'room-test';
const Body: React.FC = () => <p>body</p>;
const ALL: readonly HomeGroupSpec[] = [
  { id: 'fleet', label: 'Fleet map', Body },
  { id: 'cost', label: 'Cost and usage', Body },
  { id: 'issues', label: 'Active issues', Body },
];
const without = (id: string) => ALL.filter((g) => g.id !== id);

interface Call {
  el: Element;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  /** What the call returned: its listeners, so a test can finish it. */
  listeners: Map<string, () => void>;
}
let calls: Call[] = [];

/** A section stands by its place among the stack's sections; a copy where it was put; everything else at 0. */
const rectOf = (el: HTMLElement): DOMRect => {
  const section = el.closest('[data-home-group]');
  const stack = section?.parentElement;
  if (section && stack?.hasAttribute('data-home-group-stack')) {
    const i = [...stack.querySelectorAll(':scope > section[data-home-group]')].indexOf(section);
    return new DOMRect(0, 100 + i * 200, 800, 160);
  }
  return new DOMRect(0, 100, 800, 0);
};

beforeEach(() => {
  localStorage.clear();
  resetHomeGroupStores();
  resetSectionMotion();
  motion.reduce = false;
  calls = [];
  (Element.prototype as unknown as { animate: unknown }).animate = vi.fn(function (
    this: Element,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
  ) {
    const listeners = new Map<string, () => void>();
    calls.push({ el: this, keyframes, options, listeners });
    // Never finishes on its own: the test reads the movement while it runs.
    return {
      id: options.id ?? '',
      cancel: vi.fn(),
      addEventListener: vi.fn((type: string, fn: () => void) => listeners.set(type, fn)),
      finished: new Promise(() => {}),
    };
  });
  (Element.prototype as unknown as { getAnimations: unknown }).getAnimations = () => [];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rectOf(this);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearViewLayout(VIEW);
  resetSectionMotion();
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

const tree = (groups: readonly HomeGroupSpec[]) => (
  <ThemeProvider>
    <MemoryRouter>
      <div data-view-canvas={VIEW}>
        <HomeGroupStack groups={groups} viewId={VIEW} />
      </div>
    </MemoryRouter>
  </ThemeProvider>
);

const sectionEl = (id: string) => document.querySelector<HTMLElement>(`[data-home-group-stack] > [data-home-group="${id}"]`);
const callsOn = (el: Element | null) => calls.filter((c) => c.el === el);
const transformOf = (k: Keyframe) => String(k.transform ?? '');

describe('[section enter exit] a section leaves or joins the stack in one movement', () => {
  it('first paint does not animate', () => {
    render(tree(ALL));
    expect(calls.filter((c) => c.options.id === SECTION_ROOM_ANIMATION_ID)).toEqual([]);
    expect(document.querySelector(`[${SECTION_ROOM_GHOST_ATTR}]`)).toBeNull();
  });

  it("a deleted section's copy closes and fades where it stood while the section under it glides up", () => {
    const view = render(tree(ALL));
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(tree(without('cost'))));
    const ghost = document.querySelector<HTMLElement>(`[data-home-group-stack] > [${SECTION_ROOM_GHOST_ATTR}="cost"]`);
    expect(ghost).not.toBeNull();
    expect(ghost!.getAttribute('aria-hidden')).toBe('true');
    expect(ghost!.inert).toBe(true);
    // The copy carries no id or hook a page query could find.
    expect(ghost!.querySelector('[id], [data-home-group]')).toBeNull();
    const [close] = callsOn(ghost);
    expect(close.keyframes.map((k) => k.opacity)).toEqual([1, 0]);
    expect(close.options.easing).toBe(ACC_SECTION_ROOM.easing);
    expect(close.options.duration).toBeGreaterThanOrEqual(ACC_SECTION_ROOM.minMs);
    expect(close.options.duration).toBeLessThanOrEqual(ACC_SECTION_ROOM.maxMs);
    // Active issues stood at 500 and stands at 300 now: it glides from 200px lower to its place, on the same clock.
    const [glide] = callsOn(sectionEl('issues'));
    expect(glide.keyframes.map(transformOf)).toEqual(['translateY(200px)', 'translateY(0px)']);
    expect(glide.options.duration).toBe(close.options.duration);
    // The section above stays where it is.
    expect(callsOn(sectionEl('fleet'))).toEqual([]);
    // Only `transform` and `opacity` move (the compositor runs them while React commits).
    for (const c of calls) for (const k of c.keyframes) expect(Object.keys(k).every((p) => p === 'transform' || p === 'opacity')).toBe(true);
  });

  // Code review M1: the copy keeps the card CSS's keys, so its content keeps its layout as it leaves.
  it("a leaving section's copy keeps the card styling keys and drops the hooks page code queries", () => {
    const TableBody: React.FC = () => (
      <div data-section-card="" data-section-card-canvas="">
        <div>
          <div data-acc-table-card="" data-testid="table" id="the-table">
            <div data-acc-table-foot="" data-acc-scrollx="" />
          </div>
        </div>
      </div>
    );
    const groups = ALL.map((g) => (g.id === 'cost' ? { ...g, Body: TableBody } : g));
    const view = render(tree(groups));
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(tree(groups.filter((g) => g.id !== 'cost'))));
    const ghost = document.querySelector<HTMLElement>(`[data-home-group-stack] > [${SECTION_ROOM_GHOST_ATTR}="cost"]`)!;
    expect(ghost).not.toBeNull();
    const card = ghost.querySelector('[data-section-card] > div > [data-acc-table-card]');
    expect(card).not.toBeNull();
    expect(ghost.querySelector('[data-section-card][data-section-card-canvas]')).not.toBeNull();
    expect(ghost.querySelector('[data-acc-table-foot][data-acc-scrollx]')).not.toBeNull();
    expect(ghost.hasAttribute('id')).toBe(false);
    expect(ghost.hasAttribute('data-home-group')).toBe(false);
    expect(ghost.querySelector('[id], [data-home-group], [data-testid]')).toBeNull();
  });

  it('a section that leaves with no request (a hidden one, the Edit dialog) leaves at rest', () => {
    const view = render(tree(ALL));
    act(() => view.rerender(tree(without('cost'))));
    expect(calls).toEqual([]);
    expect(document.querySelector(`[${SECTION_ROOM_GHOST_ATTR}]`)).toBeNull();
  });

  it("the Undo's section opens its room from its head and fades in while the section under it glides down", () => {
    const view = render(tree(without('cost')));
    requestSectionEnter(VIEW, 'cost');
    act(() => view.rerender(tree(ALL)));
    const cost = sectionEl('cost');
    const [open] = callsOn(cost);
    expect(open.keyframes.map((k) => k.opacity)).toEqual([0, 1]);
    // Its window starts closed: the box sits as far up as the content under it moved (200px), its content holds still.
    expect(open.keyframes.map(transformOf)).toEqual(['translateY(-200px)', 'translateY(0px)']);
    for (const child of [...cost!.children]) {
      expect(callsOn(child)[0].keyframes.map(transformOf)).toEqual(['translateY(200px)', 'translateY(0px)']);
    }
    expect(callsOn(sectionEl('issues'))[0].keyframes.map(transformOf)).toEqual(['translateY(-200px)', 'translateY(0px)']);
  });

  it('a section the adder lands at rest mounts with no movement, and so does a join with no request', () => {
    const view = render(tree(without('issues')));
    enterSectionAtRest(VIEW, 'issues');
    act(() => view.rerender(tree(ALL)));
    expect(calls).toEqual([]);
    act(() => view.rerender(tree(without('cost'))));
    act(() => view.rerender(tree(ALL)));
    expect(calls).toEqual([]);
  });

  it('a remount of the stack (the canvas swapping its states) plays nothing when nothing was asked', () => {
    const view = render(tree(ALL));
    view.unmount();
    render(tree(ALL));
    expect(calls).toEqual([]);
  });

  // Code review M2: an enter asked for a stack that left (the toast's Undo, then a tab change and back) never plays on
  // the next stack's progressive mount.
  it('a request for a stack that unmounted plays nothing when the next stack mounts the section late', () => {
    const counted = (n: number) => (
      <ThemeProvider>
        <MemoryRouter>
          <div data-view-canvas={VIEW}>
            <HomeGroupStack groups={ALL} viewId={VIEW} mountedCount={n} />
          </div>
        </MemoryRouter>
      </ThemeProvider>
    );
    const first = render(counted(2));
    requestSectionEnter(VIEW, 'issues');
    first.unmount();
    const second = render(counted(2));
    act(() => second.rerender(counted(3)));
    expect(document.querySelector('[data-home-group-stack] > [data-home-group="issues"]')).not.toBeNull();
    expect(calls.filter((c) => c.options.id === SECTION_ROOM_ANIMATION_ID)).toEqual([]);
  });

  // The section that stands on the band's ground (Builder's Agents) draws the ground as its first
  // child. Its window clips its content, never its ground: a stand-in shows the ground outside the window.
  const GROUNDED: readonly HomeGroupSpec[] = ALL.map((g) => (g.id === 'cost' ? { ...g, ground: 'test-ground' } : g));
  const standIn = () => document.querySelector<HTMLElement>(`[${SECTION_ROOM_GROUND_ATTR}="cost"]`);

  it('a section on the band’s ground leaves with its ground outside the window: a stand-in under every section fades out on the clock', () => {
    const view = render(tree(GROUNDED));
    expect(sectionEl('cost')!.firstElementChild?.id).toBe('test-ground');
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(tree(GROUNDED.filter((g) => g.id !== 'cost'))));
    const ghost = document.querySelector<HTMLElement>(`[${SECTION_ROOM_GHOST_ATTR}="cost"]`)!;
    expect(ghost).not.toBeNull();
    // The section's copy holds no ground: the window never cuts it to the section's box.
    expect(ghost.querySelector('[data-acc-wave-ground], .acc-wave-ground')).toBeNull();
    // The stand-in stands first in the stack, so every section paints over it; inert, hidden, with no id or hook.
    const ground = standIn()!;
    expect(ground).not.toBeNull();
    expect(ground.parentElement!.firstElementChild).toBe(ground);
    expect(ground.getAttribute('aria-hidden')).toBe('true');
    expect(ground.inert).toBe(true);
    expect(ground.hasAttribute('id') || ground.hasAttribute('data-home-agents-band') || ground.hasAttribute('data-acc-wave-ground')).toBe(false);
    expect(ground.classList.contains('acc-wave-ground')).toBe(true);
    // It fades out with the section's copy, on the same clock, and follows the section's head (what stood above it).
    const [fade] = callsOn(ground);
    const [close] = callsOn(ghost);
    expect(fade.keyframes.map((k) => k.opacity)).toEqual([1, 0]);
    expect(fade.options.duration).toBe(close.options.duration);
    expect(fade.options.easing).toBe(close.options.easing);
    expect(fade.keyframes.map(transformOf)).toEqual(['translateY(0px)', 'translateY(0px)']);
    // It goes with the copy.
    act(() => close.listeners.get('finish')?.());
    expect(standIn()).toBeNull();
  });

  it('a section on the band’s ground that comes back opens its window over its content, never its ground', () => {
    const view = render(tree(GROUNDED.filter((g) => g.id !== 'cost')));
    requestSectionEnter(VIEW, 'cost');
    act(() => view.rerender(tree(GROUNDED)));
    const cost = sectionEl('cost')!;
    const real = document.getElementById('test-ground')!;
    // The ground itself waits hidden; its stand-in shows it outside the window and fades in with the section.
    expect(real.style.visibility).toBe('hidden');
    const ground = standIn()!;
    expect(ground).not.toBeNull();
    expect(ground.parentElement!.firstElementChild).toBe(ground);
    const [fade] = callsOn(ground);
    expect(fade.keyframes.map((k) => k.opacity)).toEqual([0, 1]);
    const [open] = callsOn(cost);
    expect(fade.options.duration).toBe(open.options.duration);
    // The window clips the section's content; the ground is neither clipped by it nor moved against it.
    expect(callsOn(real)).toEqual([]);
    for (const child of [...cost.children].filter((c) => c !== real)) {
      expect(callsOn(child)[0].keyframes.map(transformOf)).toEqual(['translateY(200px)', 'translateY(0px)']);
    }
    // The frame the stand-in's fade ends, the ground shows again and the stand-in goes.
    act(() => fade.listeners.get('finish')?.());
    expect(real.style.visibility).toBe('');
    expect(standIn()).toBeNull();
  });

  // The page's end: a delete at the page's end holds the room on the canvas's foot and glides the
  // page down by what the scroll will fall at the hand-over. jsdom has no layout: the scroller's height is the page's
  // content (`content`) plus the room held on the canvas's foot, never less than the window (the page's `min-h-full`).
  const scrolled = (groups: readonly HomeGroupSpec[]) => (
    <ThemeProvider>
      <MemoryRouter>
        <div data-acc-zoom-scroller="" data-testid="scroller">
          <div data-testid="page">
            <div data-view-canvas={VIEW} data-testid="canvas">
              <HomeGroupStack groups={groups} viewId={VIEW} />
            </div>
          </div>
        </div>
      </MemoryRouter>
    </ThemeProvider>
  );
  /** The scroller after the first render: `content` is the page's height with no held room after the delete. */
  const page = (view: ReturnType<typeof render>, opts: { scrollTop: number; content: number; window?: number }) => {
    const sc = view.getByTestId('scroller');
    const canvas = view.getByTestId('canvas');
    const win = opts.window ?? 900;
    Object.defineProperty(sc, 'clientHeight', { configurable: true, get: () => win });
    Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => opts.scrollTop, set: () => {} });
    Object.defineProperty(sc, 'scrollHeight', {
      configurable: true,
      get: () => Math.max(win, opts.content + (Number.parseFloat(canvas.style.paddingBottom) || 0)),
    });
    return { canvas, glideOf: () => callsOn(view.getByTestId('page')).map((c) => c.keyframes.map(transformOf)) };
  };

  it('a delete at the end of a page that stays taller than the window glides the page by the room the scroll needs', () => {
    const view = render(scrolled(ALL));
    // The page ends 1300px tall with the window at 900: the scroll's end is 400, it stood at 600.
    const p = page(view, { scrollTop: 600, content: 1300 });
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(scrolled(without('cost'))));
    expect(p.canvas.style.paddingBottom).toBe('200px');
    expect(p.glideOf()).toEqual([['translateY(0px)', 'translateY(200px)']]);
  });

  it('a delete at the end of a page that ends shorter than the window glides the page only as far as the scroll falls', () => {
    const view = render(scrolled(ALL));
    // The page ends 700px tall in a 900px window: the scroll will rest at 0, 535px above where it stood. The foot holds
    // the window's 200px slack as well, so the scroll stays put until the hand-over; the page glides 535px, not 735px.
    const p = page(view, { scrollTop: 535, content: 700 });
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(scrolled(without('cost'))));
    expect(p.canvas.style.paddingBottom).toBe('735px');
    expect(p.glideOf()).toEqual([['translateY(0px)', 'translateY(535px)']]);
    // The glide ends: its foot and its transform go in the same frame.
    const glide = callsOn(view.getByTestId('page'))[0];
    act(() => glide.listeners.get('finish')?.());
    expect(p.canvas.style.paddingBottom).toBe('');
  });

  it('an Undo during a page-end delete releases the held foot and glides the page back from where it shows', () => {
    // The Undo's snapshot has nothing leaving, so it named no page; the stopped glide left
    // the foot holding its room under the add control and the page dropped the part of the glide it had played.
    const opts = { scrollTop: 535, content: 700 };
    const view = render(scrolled(ALL));
    const p = page(view, opts);
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(scrolled(without('cost'))));
    expect(p.canvas.style.paddingBottom).toBe('735px');
    // 120px of the 535px glide shows when the person presses Undo; the section comes back, so the page is as tall as it
    // was before the delete and the scroll needs no room.
    const pageEl = view.getByTestId('page');
    pageEl.style.transform = 'translateY(120px)';
    opts.content = 1435;
    requestSectionEnter(VIEW, 'cost');
    act(() => view.rerender(scrolled(ALL)));
    expect(p.canvas.style.paddingBottom).toBe('');
    expect(p.glideOf()).toEqual([
      ['translateY(0px)', 'translateY(535px)'],
      ['translateY(120px)', 'translateY(0px)'],
    ]);
  });

  it('a delete on a page that ends shorter than the window with the scroll at 0 holds no room and glides no page', () => {
    const view = render(scrolled(ALL));
    const p = page(view, { scrollTop: 0, content: 700 });
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(scrolled(without('cost'))));
    expect(p.canvas.style.paddingBottom).toBe('');
    expect(p.glideOf()).toEqual([]);
  });

  it('reduced motion: no travel and no copy; the Undo fades the section in where it stands', () => {
    motion.reduce = true;
    const view = render(tree(ALL));
    requestSectionExit(VIEW, 'cost');
    act(() => view.rerender(tree(without('cost'))));
    expect(document.querySelector(`[${SECTION_ROOM_GHOST_ATTR}]`)).toBeNull();
    expect(calls).toEqual([]);
    requestSectionEnter(VIEW, 'cost');
    act(() => view.rerender(tree(ALL)));
    expect(calls.map((c) => c.el)).toEqual([sectionEl('cost')]);
    expect(calls[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(calls[0].options.duration).toBe(ACC_SECTION_ROOM.fadeMs);
  });
});
