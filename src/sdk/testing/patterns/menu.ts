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

// The WAI-ARIA menu button pattern: an open menu, its trigger, items, keys, closing and focus return. The exemplar
// rule set: every other pattern file follows its shape (locate, then small rules with ids, each with its APG source).

import { canFocus, tabbables } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { foldLabel, labelOf } from '../../core/focus/typeahead.ts';
import { accessibleName, danglingReferences, describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { activated, tabStopAfter } from '../probes.ts';

const ITEM_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio'];

interface MenuShared {
  menu: HTMLElement | null;
  trigger: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as MenuShared;

function findMenu(context: RuleContext): HTMLElement | null {
  const { root, doc } = context;
  const trigger = shared(context).trigger ?? (context.options.trigger as HTMLElement | null | undefined) ?? null;
  const controlled = trigger?.getAttribute('aria-controls');
  const byTrigger = controlled ? doc.getElementById(controlled) : null;
  if (roleOf(byTrigger) === 'menu' && isShown(byTrigger)) return byTrigger;
  if (roleOf(root) === 'menu' && isShown(root)) return root as HTMLElement;
  const inside = [...root.querySelectorAll<HTMLElement>('[role="menu"]')].find((el) => isShown(el));
  if (inside) return inside;
  return [...doc.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => isShown(el)).at(-1) ?? null;
}

function findTrigger(context: RuleContext, menu: HTMLElement | null): HTMLElement | null {
  const given = context.options.trigger as HTMLElement | null | undefined;
  if (given) return given;
  const { root, doc } = context;
  if (menu?.id) {
    const byControls = doc.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`);
    if (byControls) return byControls;
  }
  const labelledby = menu?.getAttribute('aria-labelledby');
  const byLabel = labelledby ? doc.getElementById(labelledby.split(/\s+/)[0] ?? '') : null;
  if (byLabel?.hasAttribute('aria-haspopup')) return byLabel;
  return root.matches('[aria-haspopup]') ? (root as HTMLElement) : root.querySelector<HTMLElement>('[aria-haspopup]');
}

const itemsOf = (menu: HTMLElement) =>
  [...menu.querySelectorAll<HTMLElement>(ITEM_ROLES.map((role) => `[role="${role}"]`).join(','))].filter(
    (el) => el.closest('[role="menu"]') === menu && isShown(el),
  );
const reachable = (menu: HTMLElement) => itemsOf(menu).filter((el) => canFocus(el));
const activeIn = (context: RuleContext, list: HTMLElement[]) => {
  const active = context.doc.activeElement;
  return list.findIndex((el) => el === active || el.contains(active));
};
const firstChar = (el: HTMLElement) => [...foldLabel(labelOf(el))][0] ?? '';
/** A search field above a menu that controls it (a combobox with aria-controls) holds the menu's focus (APG combobox). */
const ownsMenu = (active: Element | null, menu: HTMLElement) =>
  !!active && roleOf(active) === 'combobox' && !!menu.id && (active.getAttribute('aria-controls') ?? '').split(/\s+/).includes(menu.id);

/** Puts focus on an item of the open menu, so key rules start inside it. */
async function focusInside(context: RuleContext, menu: HTMLElement) {
  const list = reachable(menu);
  if (activeIn(context, list) !== -1) return;
  const first = list[0];
  if (first) await context.step(() => first.focus());
}

/** The longest CSS transition or animation on an element, in milliseconds (0 in jsdom). */
function longestMotionMs(el: Element): number {
  const style = el.ownerDocument.defaultView?.getComputedStyle?.(el);
  if (!style) return 0;
  const times = (value: string) => value.split(',').map((part) => (part.trim().endsWith('ms') ? parseFloat(part) : parseFloat(part) * 1000) || 0);
  const pairs = (durations: string, delays: string) => {
    const d = times(durations);
    const l = times(delays);
    return Math.max(0, ...d.map((duration, i) => duration + (l[i % l.length] ?? 0)));
  };
  return Math.max(pairs(style.transitionDuration, style.transitionDelay), pairs(style.animationDuration, style.animationDelay));
}

/** Waits for a closing exit to end: the element leaves the page or stops reading `closing`. Returns whether it ended. */
async function exitEnds(context: RuleContext, el: HTMLElement): Promise<boolean> {
  const limit = Date.now() + longestMotionMs(el) + 100;
  for (;;) {
    if (!el.isConnected || el.getAttribute('data-state') !== 'closing') return true;
    if (Date.now() > limit) return false;
    await context.settle();
  }
}

/** The submenu an item opened: the menu its aria-controls names, else the newest shown menu that is not `parent`. */
function submenuOf(context: RuleContext, item: HTMLElement, parent: HTMLElement): HTMLElement | null {
  const id = item.getAttribute('aria-controls');
  const named = id ? context.doc.getElementById(id) : null;
  if (named && roleOf(named) === 'menu' && isShown(named)) return named;
  return [...context.doc.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => el !== parent && !el.contains(parent) && isShown(el)).at(-1) ?? null;
}

/** Opens the menu again from its trigger with Enter, as the APG menu button allows. */
async function reopen(context: RuleContext): Promise<HTMLElement | null> {
  const { trigger } = shared(context);
  if (!trigger) return null;
  if (context.doc.activeElement !== trigger) await context.step(() => trigger.focus());
  await context.press('Enter');
  const menu = findMenu(context);
  shared(context).menu = menu;
  context.watch(menu);
  if (!menu) context.fail('Enter on the trigger should open the menu again (APG menu button).', trigger);
  return menu;
}

const rules: PatternRule[] = [
  {
    id: 'open',
    title: 'An open menu is present',
    run(context) {
      if (!shared(context).menu) context.fail('has no open menu; open it before checking the menu pattern.', context.root);
    },
  },
  {
    id: 'trigger-wiring',
    title: 'The trigger says it opens a menu and that it is expanded',
    requires: ['open'],
    run(context) {
      const { menu, trigger } = shared(context);
      if (!trigger) return context.fail('no trigger found: give it aria-controls with the menu id, or pass options.trigger (APG menu button).', menu);
      if (!['menu', 'true'].includes(trigger.getAttribute('aria-haspopup') ?? '')) {
        context.fail('the trigger needs aria-haspopup="menu" or "true" (APG menu button).', trigger);
      }
      if (trigger.getAttribute('aria-expanded') !== 'true') context.fail('the trigger needs aria-expanded="true" while the menu is open (APG menu button).', trigger);
      const controls = trigger.getAttribute('aria-controls');
      if (controls && menu && controls !== menu.id) context.fail(`aria-controls points at "${controls}", not the open menu (APG menu button).`, trigger);
    },
  },
  {
    id: 'name',
    title: 'The menu has a name',
    requires: ['open'],
    run(context) {
      const { menu } = shared(context);
      if (menu && !accessibleName(menu)) context.fail('the menu needs aria-labelledby (its trigger) or aria-label (APG menu).', menu);
    },
  },
  {
    id: 'items',
    title: 'Items have menu item roles and their states',
    requires: ['open'],
    run(context) {
      const menu = shared(context).menu as HTMLElement;
      const items = itemsOf(menu);
      if (!items.length) return context.fail('owns no menuitem; items have role menuitem, menuitemcheckbox or menuitemradio (APG menu).', menu);
      for (const item of items) {
        const role = roleOf(item);
        const allowed = role === 'menuitemcheckbox' ? ['true', 'false', 'mixed'] : ['true', 'false'];
        if (role !== 'menuitem' && !allowed.includes(item.getAttribute('aria-checked') ?? '')) {
          context.fail(`a ${role} needs aria-checked (APG menu).`, item);
        }
      }
      // Fields count too (review XF-03): a search field is not an allowed child of role="menu"; it sits above the menu
      // and controls it.
      const strays = [...menu.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [contenteditable=""], [contenteditable="true"], [tabindex]')].filter(
        (el) => el.closest('[role="menu"]') === menu && !ITEM_ROLES.includes(roleOf(el)) && canFocus(el) && !el.closest('[data-sdk-own-escape]'),
      );
      for (const stray of strays) {
        const field = stray.matches('input, select, textarea, [contenteditable=""], [contenteditable="true"]');
        context.fail(
          field
            ? `a ${roleOf(stray) || stray.localName} field inside role="menu"; a menu owns only menu items and groups, so put the field above the menu and let it control the menu (APG menu, ARIA required owned elements).`
            : 'a focusable element inside the menu without a menu item role (APG menu).',
          stray,
        );
      }
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['open'],
    run(context) {
      const { menu, trigger } = shared(context);
      for (const scope of [menu, trigger]) {
        if (!scope) continue;
        for (const { el, attribute, id } of danglingReferences(scope)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'focus-inside',
    title: 'Opening moves focus into the menu',
    requires: ['open'],
    run(context) {
      const menu = shared(context).menu as HTMLElement;
      const active = context.doc.activeElement;
      if (!menu.contains(active) && !menu.hasAttribute('aria-activedescendant') && !ownsMenu(active, menu)) {
        context.fail(`is open, but focus is on ${describe(active)}; opening a menu moves focus into it (APG menu button).`, menu);
      }
    },
  },
  {
    id: 'one-tab-stop',
    title: 'The menu has at most one Tab stop',
    requires: ['open'],
    run(context) {
      const menu = shared(context).menu as HTMLElement;
      // Every Tab stop inside the menu counts, a field included, not only the items (review XF-03).
      const stops = tabbables(menu);
      if (stops.length > 1) context.fail(`${stops.length} elements inside the menu are Tab stops; give the items tabindex="-1" and move focus with the arrows (APG menu).`, stops[1]);
    },
  },
  {
    id: 'arrow-keys',
    title: 'ArrowDown and ArrowUp move between items',
    requires: ['open', 'items'],
    async run(context) {
      const menu = shared(context).menu as HTMLElement;
      await focusInside(context, menu);
      const list = reachable(menu);
      if (list.length < 2) return context.skip('needs two items that can take focus');
      const start = activeIn(context, list);
      const expectedNext = start === list.length - 1 ? [list[start], list[0]] : [list[start + 1]];
      await context.press('ArrowDown');
      const afterDown = context.doc.activeElement;
      if (!expectedNext.includes(afterDown as HTMLElement)) {
        return context.fail(`ArrowDown from ${describe(list[start])} went to ${describe(afterDown)}, not the next item (APG menu).`, list[start]);
      }
      await context.press('ArrowUp');
      if (afterDown !== list[start] && context.doc.activeElement !== list[start]) {
        context.fail(`ArrowUp went to ${describe(context.doc.activeElement)}, not back to ${describe(list[start])} (APG menu).`, afterDown as Element);
      }
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move to the first and last items',
    requires: ['open', 'items'],
    async run(context) {
      const menu = shared(context).menu as HTMLElement;
      await focusInside(context, menu);
      const list = reachable(menu);
      if (list.length < 2) return context.skip('needs two items that can take focus');
      await context.press('End');
      if (context.doc.activeElement !== list.at(-1)) context.fail(`End went to ${describe(context.doc.activeElement)}, not the last item (APG menu).`, list.at(-1));
      await context.press('Home');
      if (context.doc.activeElement !== list[0]) context.fail(`Home went to ${describe(context.doc.activeElement)}, not the first item (APG menu).`, list[0]);
    },
  },
  {
    id: 'typeahead',
    title: 'Typing a character moves to the next item that starts with it',
    requires: ['open', 'items'],
    async run(context) {
      const menu = shared(context).menu as HTMLElement;
      await focusInside(context, menu);
      const list = reachable(menu);
      const start = activeIn(context, list);
      const from = list[start];
      const target = list.find((el) => el !== from && firstChar(el) && firstChar(el) !== (from ? firstChar(from) : ''));
      if (!from || !target) return context.skip('needs two items whose labels start with different letters');
      const char = firstChar(target);
      let expected: HTMLElement | undefined;
      for (let step = 1; step <= list.length; step++) {
        const candidate = list[(start + step) % list.length];
        if (candidate && firstChar(candidate) === char) {
          expected = candidate;
          break;
        }
      }
      await context.press(char);
      if (context.doc.activeElement !== expected) {
        context.fail(`typing "${char}" went to ${describe(context.doc.activeElement)}, not ${describe(expected)} (APG menu typeahead).`, from);
      }
    },
  },
  {
    id: 'disabled-items',
    title: 'Disabled items are skipped, or take focus and do nothing',
    requires: ['open', 'items'],
    async run(context) {
      const menu = shared(context).menu as HTMLElement;
      const disabled = itemsOf(menu).filter((el) => isDisabled(el));
      if (!disabled.length) return context.pass('no disabled items to check');
      const item = disabled[0] as HTMLElement;
      if (!canFocus(item)) return context.pass('disabled items are skipped', item);
      if (item.getAttribute('aria-disabled') !== 'true') context.fail('a disabled item that takes focus needs aria-disabled="true" (APG menu).', item);
      await context.step(() => item.focus());
      await context.press('Enter');
      const now = findMenu(context);
      if (!now) return context.fail('Enter on a disabled item closed the menu; a disabled item does nothing (APG menu).', item);
      shared(context).menu = now;
      context.watch(now);
      await focusInside(context, now);
    },
  },
  {
    id: 'submenu',
    title: 'ArrowRight opens a submenu at its first item; ArrowLeft closes it back to its item',
    requires: ['open', 'items'],
    async run(context) {
      const menu = shared(context).menu as HTMLElement;
      const parentItem = reachable(menu).find((el) => ['menu', 'true'].includes(el.getAttribute('aria-haspopup') ?? '') && !isDisabled(el));
      if (!parentItem) return context.pass('no item opens a submenu');
      const rtl = isRTL(parentItem);
      const [openKey, closeKey] = rtl ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
      await context.step(() => parentItem.focus());
      await context.press(openKey);
      const sub = submenuOf(context, parentItem, menu);
      if (!sub) return context.fail(`${openKey} on an item with aria-haspopup opened no submenu (APG menu).`, parentItem);
      if (parentItem.getAttribute('aria-expanded') !== 'true') context.fail('the item that opened a submenu needs aria-expanded="true" (APG menu).', parentItem);
      const first = reachable(sub)[0];
      if (!first) return context.fail('the submenu has no item that can take focus (APG menu).', sub);
      if (context.doc.activeElement !== first) {
        context.fail(`${openKey} should move focus to the submenu's first item, but focus is on ${describe(context.doc.activeElement)} (APG menu).`, sub);
      }
      if (!sub.contains(context.doc.activeElement)) await context.step(() => first.focus());
      await context.press(closeKey);
      if (isShown(sub) && sub.isConnected) context.fail(`${closeKey} in a submenu should close it (APG menu).`, sub);
      if (context.doc.activeElement !== parentItem) {
        context.fail(`${closeKey} should return focus to the item that opened the submenu, but went to ${describe(context.doc.activeElement)} (APG menu).`, parentItem);
      }
      if (!isShown(menu)) {
        const now = findMenu(context);
        shared(context).menu = now;
        context.watch(now);
        context.fail(`${closeKey} in a submenu closed the parent menu too; only the submenu closes (APG menu).`, menu);
      }
      if (parentItem.getAttribute('aria-expanded') === 'true') context.fail('the item still has aria-expanded="true" after its submenu closed (APG menu).', parentItem);
    },
  },
  {
    id: 'escape-closes',
    title: 'Escape closes the menu and returns focus to the trigger',
    requires: ['open'],
    async run(context) {
      const { menu, trigger } = shared(context);
      if (!menu) return;
      await focusInside(context, menu);
      await context.press('Escape');
      const again = (menu.id && context.doc.getElementById(menu.id)) || menu;
      if (isShown(again)) return context.fail('Escape should close the menu; an exit animation may run, but its state must read closing (APG menu button).', menu);
      if (!trigger) return context.fail('no trigger to return focus to (APG menu button).', menu);
      if (context.doc.activeElement !== trigger) {
        context.fail(`focus should return to the trigger when Escape closes the menu, but went to ${describe(context.doc.activeElement)} (APG menu button).`, trigger);
      }
      if (trigger.getAttribute('aria-expanded') === 'true') context.fail('the trigger still has aria-expanded="true" after the menu closed (APG menu button).', trigger);
      if (!(await exitEnds(context, again as HTMLElement))) {
        context.fail('the menu still reads closing after its exit should have ended; a stuck exit leaves an inert element in the page (APG menu button).', again);
      }
    },
  },
  {
    id: 'tab-closes',
    title: 'Tab closes the menu and moves focus on',
    requires: ['escape-closes'],
    async run(context) {
      const menu = await reopen(context);
      if (!menu) return;
      if (!menu.contains(context.doc.activeElement) && !ownsMenu(context.doc.activeElement, menu)) {
        context.fail('opening with Enter should move focus into the menu (APG menu button).', menu);
      }
      await focusInside(context, menu);
      const { trigger } = shared(context);
      // Where Tab should land: the Tab stop after the trigger, the menu's contents left out (review wave1-menu M4).
      const expected = trigger ? tabStopAfter(context.doc, trigger, menu) : null;
      await context.press('Tab');
      if (isShown(menu)) return context.fail('Tab should close the menu (APG menu).', menu);
      const active = context.doc.activeElement;
      if (menu.contains(active)) return context.fail('focus stayed inside the closed menu after Tab (APG menu).', menu);
      const onPage = !active || active === context.doc.body || active === context.doc.documentElement;
      if (onPage && expected) {
        return context.fail(`Tab closed the menu but dropped focus to the page; it should move on to ${describe(expected)}, the Tab stop after the trigger (APG menu).`, menu);
      }
      if (expected && active !== expected) {
        context.fail(`Tab moved focus to ${describe(active)}; it should move on to ${describe(expected)}, the Tab stop after the trigger (APG menu).`, active as Element);
      }
    },
  },
  {
    id: 'enter-activates',
    title: 'Enter on an item activates it, closes the menu and returns focus',
    requires: ['escape-closes'],
    async run(context) {
      if (context.options.activate === false) return context.skip('activation turned off by the caller');
      const menu = await reopen(context);
      if (!menu) return;
      const item = reachable(menu).find((el) => roleOf(el) === 'menuitem' && !el.hasAttribute('aria-haspopup') && !isDisabled(el));
      if (!item) return context.skip('needs an enabled menuitem without a submenu');
      await context.step(() => item.focus());
      const ran = await activated(item, () => context.press('Enter'));
      if (!ran) context.fail('Enter closed nothing into an action: the item got no click and no SDK press, so its action never ran (APG menu).', item);
      if (isShown(menu)) return context.fail('Enter should activate the item and close the menu (APG menu).', item);
      const { trigger } = shared(context);
      if (trigger && context.doc.activeElement !== trigger) {
        context.fail(`focus should return to the trigger after an item's Enter, but went to ${describe(context.doc.activeElement)} (APG menu button).`, trigger);
      }
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'menu',
  locate(context) {
    const state = shared(context);
    state.trigger = (context.options.trigger as HTMLElement | null | undefined) ?? null;
    state.menu = findMenu(context);
    state.trigger = findTrigger(context, state.menu);
    return state.menu;
  },
  rules,
};
