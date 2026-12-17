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

// The WAI-ARIA tooltip pattern with WCAG 2.2 SC 1.4.13 (content on hover or focus): the trigger takes focus and
// keyboard focus opens the tooltip; it describes the trigger (aria-describedby); it holds no focusable content;
// Escape dismisses it with focus left on the trigger; a pointer can move onto it and rest there (hoverable); it stays
// while the pointer or focus does (persistent); and it goes once the pointer leaves for somewhere else. Start with
// the tooltip closed: the rules open it. `hovercard.ts` reuses the pointer helpers.
//
// ACC chose its tooltip canon over `hoverable`: a plain tip takes no
// pointer and leaves with the pointer, so `tooltip/hoverable` fails on `tooltipPreset` by design. Check ACC tooltips
// with `skip: ['tooltip/hoverable']`; a popup with the `hoverable: true` option passes it.

import { canFocus, tabbables } from '../../core/kernel/dom.ts';
import { hoverExclusivityFaults } from '../../core/popups/index.ts';
import { describe, roleOf } from '../aria.ts';
import { runDirect } from '../input.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface TooltipShared {
  trigger: HTMLElement | null;
  tip: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as TooltipShared;

/** Waits `ms` inside the caller's runner, so timers that re-render React run inside `act`. */
export async function pause(context: RuleContext, ms: number): Promise<void> {
  const run = context.options.run ?? runDirect;
  await run(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  await context.settle();
}

/** Marks the next focus as the keyboard's, as a Tab would, without moving anything. */
export function markKeyboard(doc: Document): void {
  doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
}

/** Dispatches a mouse pointer event at a point, the way a real pointer's enter, leave and move arrive. */
export function pointerAt(target: EventTarget, type: string, point: { x: number; y: number }, related: EventTarget | null = null): void {
  const doc = target instanceof Node ? (target.ownerDocument ?? (target as Document)) : document;
  const view = doc.defaultView;
  const Ctor = (view?.PointerEvent ?? view?.MouseEvent ?? MouseEvent) as typeof MouseEvent;
  const bubbles = type !== 'pointerenter' && type !== 'pointerleave' && type !== 'mouseenter' && type !== 'mouseleave';
  const event = new Ctor(type, { bubbles, cancelable: true, clientX: point.x, clientY: point.y, relatedTarget: related as Element | null });
  if (!('pointerType' in event) || !(event as PointerEvent).pointerType) Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  target.dispatchEvent(event);
}

const centre = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** The middle of the gap between two elements, where a pointer crossing from one to the other passes. */
export function gapPoint(from: Element, to: Element): { x: number; y: number } {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const x = b.left >= a.right ? (a.right + b.left) / 2 : a.left >= b.right ? (b.right + a.left) / 2 : (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
  const y = b.top >= a.bottom ? (a.bottom + b.top) / 2 : a.top >= b.bottom ? (b.bottom + a.top) / 2 : (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2;
  return { x, y };
}

/** Opens a hover popup with the pointer: it arrives on the trigger. */
export async function hoverOpen(context: RuleContext, trigger: HTMLElement): Promise<void> {
  const active = context.doc.activeElement as HTMLElement | null;
  if (active && active !== context.doc.body) await context.step(() => active.blur());
  const point = centre(trigger);
  await context.step(() => {
    pointerAt(trigger, 'pointerover', point);
    pointerAt(trigger, 'pointerenter', point);
    pointerAt(trigger, 'pointermove', point);
  });
}

/** Moves the pointer from the trigger, across the gap, onto the popup, and rests there past any grace. */
export async function crossOnto(context: RuleContext, trigger: HTMLElement, popup: HTMLElement): Promise<void> {
  const gap = gapPoint(trigger, popup);
  const body = context.doc.body;
  await context.step(() => {
    pointerAt(trigger, 'pointerout', gap, body);
    pointerAt(trigger, 'pointerleave', gap, body);
    pointerAt(body, 'pointermove', gap);
  });
  await pause(context, 40);
  const inside = centre(popup);
  await context.step(() => {
    pointerAt(popup, 'pointerover', inside, body);
    pointerAt(popup, 'pointerenter', inside, body);
    pointerAt(popup, 'pointermove', inside);
  });
  await pause(context, 300);
}

/** Moves the pointer off the popup to a point far from both. */
export async function leaveFar(context: RuleContext, popup: HTMLElement): Promise<void> {
  const body = context.doc.body;
  const r = popup.getBoundingClientRect();
  const far = { x: r.right + 400, y: r.bottom + 400 };
  await context.step(() => {
    pointerAt(popup, 'pointerout', far, body);
    pointerAt(popup, 'pointerleave', far, body);
    pointerAt(body, 'pointermove', far);
  });
  await pause(context, 400);
}

/**
 * Whether a popup is on screen for a sighted person: in the page, not in an exit, displayed and visible. Unlike
 * `isShown` it ignores `aria-hidden`, so a rule can report a popup that shows but is hidden from assistive technology.
 */
export function isPresent(el: Element | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  const state = el.getAttribute('data-state');
  if (state === 'closing' || state === 'closed') return false;
  if (el.closest('[inert]')) return false;
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

/** Whether a popup's computed style lets the pointer reach it (a real browser; jsdom computes `auto`). */
export const takesPointer = (el: Element) => el.ownerDocument.defaultView?.getComputedStyle(el).pointerEvents !== 'none';

const idsOf = (el: Element | null, attribute: string) => (el?.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);

function findTip(context: RuleContext): HTMLElement | null {
  const { trigger } = shared(context);
  for (const id of idsOf(trigger, 'aria-describedby')) {
    const el = context.doc.getElementById(id);
    if (el && roleOf(el) === 'tooltip' && isPresent(el)) return el;
  }
  return [...context.doc.querySelectorAll<HTMLElement>('[role="tooltip"]')].filter((el) => isPresent(el)).at(-1) ?? null;
}

async function focusOpen(context: RuleContext): Promise<HTMLElement | null> {
  const { trigger } = shared(context);
  if (!trigger) return null;
  if (context.doc.activeElement === trigger) await context.step(() => trigger.blur());
  markKeyboard(context.doc);
  await context.step(() => trigger.focus());
  const tip = findTip(context);
  shared(context).tip = tip;
  context.watch(tip);
  return tip;
}

const rules: PatternRule[] = [
  {
    id: 'trigger',
    title: 'The trigger is in the page and takes focus',
    run(context) {
      const { trigger } = shared(context);
      if (!trigger) return context.fail('no trigger found: pass options.trigger, or check from the element the tooltip describes.', context.root);
      if (!canFocus(trigger) || trigger.tabIndex < 0) context.fail('the trigger must take keyboard focus, so focus can open the tooltip (APG tooltip, WCAG 2.1.1).', trigger);
    },
  },
  {
    id: 'closed-at-rest',
    title: 'The tooltip is closed until hover or focus',
    requires: ['trigger'],
    run(context) {
      const tip = findTip(context);
      if (tip) context.fail('a tooltip already shows before any hover or focus; start the check with it closed.', tip);
    },
  },
  {
    id: 'focus-opens',
    title: 'Keyboard focus on the trigger opens the tooltip',
    requires: ['trigger'],
    async run(context) {
      const tip = await focusOpen(context);
      if (!tip) context.fail('keyboard focus on the trigger opened no element with role tooltip (APG tooltip).', shared(context).trigger);
    },
  },
  {
    id: 'describes',
    title: 'The trigger points aria-describedby at the tooltip',
    requires: ['focus-opens'],
    run(context) {
      const { trigger, tip } = shared(context);
      if (tip && !idsOf(trigger, 'aria-describedby').includes(tip.id)) {
        context.fail(`the trigger's aria-describedby must name the open tooltip ("${tip.id}") (APG tooltip).`, trigger);
      }
    },
  },
  {
    id: 'not-hidden',
    title: 'The open tooltip is exposed to assistive technology',
    requires: ['focus-opens'],
    run(context) {
      const { tip } = shared(context);
      if (!tip) return;
      for (let node: Element | null = tip; node; node = node.parentElement) {
        if (node.getAttribute('aria-hidden') === 'true') return context.fail('the open tooltip (or an ancestor) is aria-hidden, so its description reads nothing.', node);
      }
    },
  },
  {
    id: 'no-focusable-content',
    title: 'The tooltip holds no focusable content and takes no focus',
    requires: ['focus-opens'],
    run(context) {
      const { trigger, tip } = shared(context);
      if (!tip) return;
      const stops = tabbables(tip);
      if (stops.length) context.fail('a tooltip holds no focusable content; use a hover card or a popover for controls (APG tooltip).', stops[0]);
      if (context.doc.activeElement !== trigger) context.fail(`opening the tooltip moved focus to ${describe(context.doc.activeElement)}; focus stays on the trigger (APG tooltip).`, tip);
    },
  },
  {
    id: 'persistent',
    title: 'The tooltip stays while focus stays (WCAG 1.4.13 persistent)',
    requires: ['focus-opens'],
    async run(context) {
      await pause(context, 400);
      const tip = findTip(context);
      if (!tip) context.fail('the tooltip went away on its own while focus stayed on the trigger (WCAG 1.4.13 persistent).', shared(context).trigger);
    },
  },
  {
    id: 'escape-dismisses',
    title: 'Escape dismisses the tooltip and leaves focus on the trigger (WCAG 1.4.13 dismissable)',
    requires: ['focus-opens'],
    async run(context) {
      const { trigger } = shared(context);
      const tip = findTip(context) ?? (await focusOpen(context));
      if (!tip || !trigger) return;
      await context.press('Escape');
      if (isPresent(tip)) return context.fail('Escape should dismiss the tooltip without moving the pointer or focus (WCAG 1.4.13 dismissable).', tip);
      if (context.doc.activeElement !== trigger) context.fail(`Escape moved focus to ${describe(context.doc.activeElement)}; it stays on the trigger.`, trigger);
    },
  },
  {
    id: 'hover-opens',
    title: 'The pointer arriving on the trigger opens the tooltip',
    requires: ['trigger'],
    async run(context) {
      const { trigger } = shared(context);
      if (!trigger) return;
      await hoverOpen(context, trigger);
      const tip = findTip(context);
      shared(context).tip = tip;
      context.watch(tip);
      if (!tip) return context.fail('the pointer arriving on the trigger opened no tooltip (APG tooltip).', trigger);
      for (const fault of hoverExclusivityFaults(context.doc)) context.fail(fault, tip);
    },
  },
  {
    id: 'hoverable',
    title: 'The pointer can move onto the tooltip and rest there (WCAG 1.4.13 hoverable)',
    requires: ['hover-opens'],
    async run(context) {
      const { trigger, tip } = shared(context);
      if (!trigger || !tip) return;
      if (!takesPointer(tip)) return context.fail('the tooltip has pointer-events: none, so the pointer cannot rest on it (WCAG 1.4.13 hoverable).', tip);
      await crossOnto(context, trigger, tip);
      if (!isPresent(tip)) context.fail('the tooltip closed while the pointer crossed onto it; keep it while the pointer moves from the trigger to the tooltip (WCAG 1.4.13 hoverable).', tip);
    },
  },
  {
    id: 'leave-closes',
    title: 'Leaving for somewhere else closes it',
    requires: ['hover-opens'],
    async run(context) {
      const { trigger } = shared(context);
      const tip = findTip(context);
      if (!tip) {
        if (trigger) await hoverOpen(context, trigger);
      }
      const open = findTip(context);
      if (!open) return context.skip('no open tooltip to leave');
      await leaveFar(context, open);
      if (isPresent(open)) context.fail('the tooltip stayed after the pointer left the trigger and the tooltip for somewhere else.', open);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'tooltip',
  locate(context) {
    const state = shared(context);
    const given = (context.options.trigger as HTMLElement | null | undefined) ?? null;
    const root = context.root as HTMLElement;
    const selector = '[data-sdk-part$="-trigger"], [aria-describedby]';
    state.trigger = given ?? (root.matches(selector) ? root : (root.querySelector<HTMLElement>(selector) ?? root));
    state.tip = null;
    return null;
  },
  rules,
};
