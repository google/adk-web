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

// The WAI-ARIA menubar pattern: a named menubar of menu items with one Tab stop, ArrowLeft and ArrowRight across
// them (wrapping), Home and End, items that open a menu say so (aria-haspopup, aria-expanded), ArrowDown opens the
// menu with focus inside, and Escape closes it back to its item. Check the `menu` pattern on each menu too.

import { canFocus } from '../../core/kernel/dom.ts';
import { accessibleName, danglingReferences, describe, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface MenubarShared {
  bar: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as MenubarShared;
const ITEM_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio'];

const itemsOf = (bar: HTMLElement) =>
  [...bar.querySelectorAll<HTMLElement>(ITEM_ROLES.map((role) => `[role="${role}"]`).join(','))].filter(
    (el) => el.closest('[role="menubar"]') === bar && !el.parentElement?.closest('[role="menu"]') && isShown(el),
  );
const reachable = (bar: HTMLElement) => itemsOf(bar).filter((el) => canFocus(el));

async function focusFirst(context: RuleContext, bar: HTMLElement) {
  const list = reachable(bar);
  const active = context.doc.activeElement;
  if (list.some((el) => el === active)) return;
  const stop = list.find((el) => el.tabIndex >= 0) ?? list[0];
  if (stop) await context.step(() => stop.focus());
}

/** The open menu an item points at (aria-controls), else the last shown menu in the page. */
function menuOf(context: RuleContext, item: HTMLElement): HTMLElement | null {
  const controls = item.getAttribute('aria-controls');
  const byId = controls ? context.doc.getElementById(controls) : null;
  if (byId && roleOf(byId) === 'menu' && isShown(byId)) return byId;
  return [...context.doc.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => isShown(el)).at(-1) ?? null;
}

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A menubar is present',
    run(context) {
      if (!shared(context).bar) context.fail('has no element with role menubar.', context.root);
    },
  },
  {
    id: 'name',
    title: 'The menubar has a name',
    requires: ['present'],
    run(context) {
      const bar = shared(context).bar as HTMLElement;
      const named = bar.getAttribute('aria-label')?.trim() || (bar.hasAttribute('aria-labelledby') && accessibleName(bar));
      if (!named) context.fail('the menubar needs aria-label or aria-labelledby (APG menubar).', bar);
    },
  },
  {
    id: 'items',
    title: 'Its items have menu item roles',
    requires: ['present'],
    run(context) {
      const bar = shared(context).bar as HTMLElement;
      if (itemsOf(bar).length < 2) context.fail('a menubar holds at least two items with role menuitem (APG menubar).', bar);
      const strays = [...bar.querySelectorAll<HTMLElement>('button, a[href], [tabindex]')].filter(
        (el) => el.closest('[role="menubar"]') === bar && !el.closest('[role="menu"]') && !ITEM_ROLES.includes(roleOf(el)) && canFocus(el),
      );
      for (const stray of strays) context.fail('a focusable element in the menubar without a menu item role (APG menubar).', stray);
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['present'],
    run(context) {
      for (const { el, attribute, id } of danglingReferences(shared(context).bar as HTMLElement)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
    },
  },
  {
    id: 'one-tab-stop',
    title: 'The menubar has one Tab stop',
    requires: ['items'],
    run(context) {
      const stops = itemsOf(shared(context).bar as HTMLElement).filter((el) => canFocus(el) && el.tabIndex >= 0);
      if (stops.length !== 1) context.fail(`${stops.length} items are Tab stops; keep one and move with the arrows (APG menubar).`, stops[1] ?? shared(context).bar);
    },
  },
  {
    id: 'arrow-keys',
    title: 'ArrowRight and ArrowLeft move across the items and wrap',
    requires: ['items'],
    async run(context) {
      const bar = shared(context).bar as HTMLElement;
      await focusFirst(context, bar);
      const list = reachable(bar);
      const first = list[0] as HTMLElement;
      if (context.doc.activeElement !== first) await context.step(() => first.focus());
      await context.press('ArrowRight');
      if (context.doc.activeElement !== list[1]) return context.fail(`ArrowRight went to ${describe(context.doc.activeElement)}, not the next item (APG menubar).`, first);
      await context.press('ArrowLeft');
      if (context.doc.activeElement !== first) return context.fail(`ArrowLeft went to ${describe(context.doc.activeElement)}, not back to the first item (APG menubar).`, list[1]);
      await context.press('ArrowLeft');
      if (context.doc.activeElement !== list.at(-1)) context.fail(`ArrowLeft on the first item went to ${describe(context.doc.activeElement)}, not the last (APG menubar wraps).`, first);
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move to the first and last items',
    requires: ['items'],
    async run(context) {
      const bar = shared(context).bar as HTMLElement;
      await focusFirst(context, bar);
      const list = reachable(bar);
      await context.press('End');
      if (context.doc.activeElement !== list.at(-1)) context.fail(`End went to ${describe(context.doc.activeElement)}, not the last item (APG menubar).`, list.at(-1));
      await context.press('Home');
      if (context.doc.activeElement !== list[0]) context.fail(`Home went to ${describe(context.doc.activeElement)}, not the first item (APG menubar).`, list[0]);
    },
  },
  {
    id: 'haspopup',
    title: 'An item that opens a menu says so, and says it is closed',
    requires: ['items'],
    run(context) {
      const parents = itemsOf(shared(context).bar as HTMLElement).filter((el) => el.hasAttribute('aria-haspopup'));
      if (!parents.length) return context.skip('no item opens a menu');
      for (const item of parents) {
        if (!['menu', 'true'].includes(item.getAttribute('aria-haspopup') ?? '')) context.fail('aria-haspopup should be "menu" or "true" (APG menubar).', item);
        if (item.getAttribute('aria-expanded') !== 'false') context.fail('an item whose menu is closed needs aria-expanded="false" (APG menubar).', item);
      }
    },
  },
  {
    id: 'down-opens',
    title: 'ArrowDown on an item opens its menu with focus on the first row',
    requires: ['haspopup'],
    async run(context) {
      const bar = shared(context).bar as HTMLElement;
      const item = itemsOf(bar).find((el) => el.hasAttribute('aria-haspopup')) as HTMLElement;
      await context.step(() => item.focus());
      await context.press('ArrowDown');
      const menu = menuOf(context, item);
      context.watch(menu);
      if (!menu) return context.fail('ArrowDown on the item opened no menu (APG menubar).', item);
      if (!menu.contains(context.doc.activeElement)) context.fail(`the menu opened, but focus is on ${describe(context.doc.activeElement)}; it goes to the first row (APG menubar).`, menu);
      if (item.getAttribute('aria-expanded') !== 'true') context.fail('the item needs aria-expanded="true" while its menu is open (APG menubar).', item);
    },
  },
  {
    id: 'escape-closes',
    title: 'Escape closes the menu and returns focus to its item',
    requires: ['down-opens'],
    async run(context) {
      const bar = shared(context).bar as HTMLElement;
      const item = itemsOf(bar).find((el) => el.hasAttribute('aria-haspopup')) as HTMLElement;
      const menu = menuOf(context, item);
      if (!menu) return context.fail('no open menu to close.', item);
      await context.press('Escape');
      if (isShown(menu)) return context.fail('Escape should close the menu (APG menubar).', menu);
      if (context.doc.activeElement !== item) context.fail(`Escape should return focus to the item, but went to ${describe(context.doc.activeElement)} (APG menubar).`, item);
      if (item.getAttribute('aria-expanded') === 'true') context.fail('the item still says aria-expanded="true" after its menu closed (APG menubar).', item);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'menubar',
  locate(context) {
    const root = context.root as HTMLElement;
    const bar = roleOf(root) === 'menubar' ? root : root.querySelector<HTMLElement>('[role="menubar"]');
    shared(context).bar = bar;
    return null;
  },
  rules,
};
