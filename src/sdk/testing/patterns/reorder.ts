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

// A reorderable list or grid. WAI-ARIA has no sortable-list pattern, so the rules come from what applies: the APG
// button pattern for the grip, the APG keyboard guidance (focus stays on what moved), WCAG 2.1.1 (every drag has
// a keyboard path), WCAG 4.1.3 (status messages are announced) and WCAG 3.3.2 (instructions). Items carry
// `data-sdk-reorder-item` and their grips `data-sdk-reorder-handle` (createReorder's attribute getters).

import { canFocus } from '../../core/kernel/dom.ts';
import { labelOf } from '../../core/focus/typeahead.ts';
import { accessibleName, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

const ITEM = '[data-sdk-reorder-item]';
const HANDLE = '[data-sdk-reorder-handle]';

interface ReorderShared {
  list: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as ReorderShared;

const itemsOf = (list: Element) => [...list.querySelectorAll<HTMLElement>(ITEM)].filter((el) => isShown(el) && !el.closest('[data-drag-preview]'));
const keyOf = (el: Element) => el.getAttribute('data-sdk-reorder-item') ?? el.getAttribute('data-sdk-reorder-handle') ?? '';
const orderOf = (list: Element) => itemsOf(list).map(keyOf);
/** An item's grip: the handle inside it, or the item itself when it is the handle. */
const handleOf = (item: HTMLElement): HTMLElement | null => (item.matches(HANDLE) ? item : item.querySelector<HTMLElement>(HANDLE));
const handleFor = (list: Element, key: string) => {
  const item = itemsOf(list).find((el) => keyOf(el) === key);
  return item ? handleOf(item) : null;
};
const nameOf = (item: HTMLElement) => labelOf(item).trim() || accessibleName(item);

/** Waits past the coalesced move announcement (150ms) and the live region's refill. */
async function waitForAnnouncement(context: RuleContext) {
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 260));
  if (context.options.run) await context.options.run(wait);
  else await wait();
  await context.settle();
}

/** The first enabled handle that is not on the last item, focused. */
async function focusMovable(context: RuleContext): Promise<{ key: string; handle: HTMLElement } | null> {
  const list = shared(context).list;
  if (!list) return null;
  const items = itemsOf(list);
  for (const item of items.slice(0, -1)) {
    const handle = handleOf(item);
    if (!handle || isDisabled(handle) || !canFocus(handle)) continue;
    await context.step(() => handle.focus());
    return { key: keyOf(item), handle };
  }
  return null;
}

/** Presses a move key: at once on a grip, or after a Space pick-up on an item that needs one; drops after. */
async function moveWith(context: RuleContext, key: string, itemKey: string): Promise<boolean> {
  const list = shared(context).list as HTMLElement;
  const before = orderOf(list).join();
  await context.press(key);
  if (orderOf(list).join() !== before) return true;
  // A list whose items pick up with Space first.
  const handle = handleFor(list, itemKey);
  if (handle && context.doc.activeElement !== handle) await context.step(() => handle.focus());
  await context.press(' ');
  await context.press(key);
  await context.press(' ');
  return orderOf(list).join() !== before;
}

const rules: PatternRule[] = [
  {
    id: 'items',
    title: 'Reorderable items are present, each with one grip',
    run(context) {
      const list = shared(context).list;
      if (!list) return context.fail('found no item with data-sdk-reorder-item; spread createReorder.itemAttrs on each item.', context.root);
      const items = itemsOf(list);
      if (items.length < 2) return context.fail('needs two items or more to reorder.', list);
      for (const item of items) {
        const handles = item.matches(HANDLE) ? [item] : [...item.querySelectorAll(HANDLE)];
        if (handles.length !== 1) context.fail(`an item needs exactly one grip (data-sdk-reorder-handle), found ${handles.length}.`, item);
      }
    },
  },
  {
    id: 'handle-role',
    title: 'Each grip is a focusable button (or the focusable item itself)',
    requires: ['items'],
    run(context) {
      for (const item of itemsOf(shared(context).list as HTMLElement)) {
        const handle = handleOf(item) as HTMLElement;
        const focusable = canFocus(handle) && handle.tabIndex >= 0;
        if (!focusable && !isDisabled(handle)) context.fail('the grip must take focus with Tab or arrows (WCAG 2.1.1).', handle);
        if (handle !== item && roleOf(handle) !== 'button') context.fail('a grip inside an item is a button (APG button).', handle);
      }
    },
  },
  {
    id: 'handle-name',
    title: 'Each grip has a name that names its item',
    requires: ['items'],
    run(context) {
      const names = new Set<string>();
      for (const item of itemsOf(shared(context).list as HTMLElement)) {
        const handle = handleOf(item) as HTMLElement;
        const name = accessibleName(handle);
        if (!name) context.fail('the grip has no accessible name, like "Move Cost" (APG button).', handle);
        else if (names.has(name)) context.fail(`two grips share the name "${name}"; each names its item (APG button).`, handle);
        names.add(name);
      }
    },
  },
  {
    id: 'instructions',
    title: 'Each grip says how to move it',
    requires: ['items'],
    run(context) {
      for (const item of itemsOf(shared(context).list as HTMLElement)) {
        const handle = handleOf(item) as HTMLElement;
        const ids = handle.getAttribute('aria-describedby')?.split(/\s+/) ?? [];
        const text = ids.map((id) => context.doc.getElementById(id)?.textContent ?? '').join(' ').trim();
        if (!text) context.fail('the grip needs aria-describedby pointing at instructions, like "Drag, or press the arrow keys" (WCAG 3.3.2).', handle);
      }
    },
  },
  {
    id: 'keys-move',
    title: 'A key moves the item, and focus stays on its grip',
    requires: ['handle-role'],
    async run(context) {
      const list = shared(context).list as HTMLElement;
      const start = await focusMovable(context);
      if (!start) return context.fail('no enabled grip to move (WCAG 2.1.1).', list);
      const before = orderOf(list);
      const moved = (await moveWith(context, 'ArrowDown', start.key)) || (await moveWith(context, 'ArrowRight', start.key));
      if (!moved) return context.fail('ArrowDown or ArrowRight on a grip did not move its item; every drag needs a keyboard path (WCAG 2.1.1).', start.handle);
      const after = orderOf(list);
      if (after.indexOf(start.key) <= before.indexOf(start.key)) context.fail('the move key moved the item the wrong way.', start.handle);
      const handle = handleFor(list, start.key);
      if (!handle || context.doc.activeElement !== handle) context.fail('focus left the grip of the item that moved (APG keyboard interface).', handle ?? list);
      shared(context).list = list;
      (context.shared as Record<string, unknown>).moved = start.key;
    },
  },
  {
    id: 'announces',
    title: 'A move is announced with the item and its place',
    requires: ['keys-move'],
    async run(context) {
      const list = shared(context).list as HTMLElement;
      const key = (context.shared as Record<string, unknown>).moved as string;
      await waitForAnnouncement(context);
      const item = itemsOf(list).find((el) => keyOf(el) === key) as HTMLElement;
      const regions = [...context.doc.querySelectorAll('[aria-live], [role="status"], [role="alert"]')];
      const text = regions.map((region) => region.textContent ?? '').join(' ');
      const name = nameOf(item);
      const position = String(orderOf(list).indexOf(key) + 1);
      if (!text.includes(name) || !text.includes(position)) {
        context.fail(`no live region says "${name}" and its place ${position} after the move (WCAG 4.1.3).`, item);
      }
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move the item to the ends',
    requires: ['keys-move'],
    async run(context) {
      const list = shared(context).list as HTMLElement;
      const key = (context.shared as Record<string, unknown>).moved as string;
      const handle = handleFor(list, key);
      if (!handle) return context.fail('the moved item is gone.', list);
      if (context.doc.activeElement !== handle) await context.step(() => handle.focus());
      await moveWith(context, 'End', key);
      if (orderOf(list).at(-1) !== key) context.fail('End did not move the item last.', handleFor(list, key));
      await moveWith(context, 'Home', key);
      if (orderOf(list)[0] !== key) context.fail('Home did not move the item first.', handleFor(list, key));
    },
  },
  {
    id: 'disabled-items',
    title: 'A disabled grip moves nothing',
    requires: ['keys-move'],
    async run(context) {
      const list = shared(context).list as HTMLElement;
      const item = itemsOf(list).find((el) => {
        const handle = handleOf(el);
        return !!handle && isDisabled(handle) && canFocus(handle);
      });
      if (!item) return context.skip('no focusable disabled grip.');
      const handle = handleOf(item) as HTMLElement;
      const before = orderOf(list).join();
      await context.step(() => handle.focus());
      await context.press('ArrowDown');
      await context.press('ArrowUp');
      if (orderOf(list).join() !== before) context.fail('a grip with aria-disabled="true" moved its item.', handle);
    },
  },
  {
    id: 'escape-cancels',
    title: 'Escape puts a picked-up item back',
    requires: ['keys-move'],
    async run(context) {
      const list = shared(context).list as HTMLElement;
      const start = await focusMovable(context);
      if (!start) return context.skip('no enabled grip.');
      const before = orderOf(list).join();
      await context.press(' ');
      const held = start.handle.getAttribute('aria-pressed') === 'true' || start.handle.hasAttribute('data-held');
      if (!held) return context.skip('grips here move at once; Escape cancels a pointer drag only.');
      await context.press('ArrowDown');
      await context.press('Escape');
      if (orderOf(list).join() !== before) context.fail('Escape left the item where the keys moved it.', start.handle);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'reorder',
  locate(context) {
    const { root } = context;
    const first = root.matches(ITEM) ? root : root.querySelector(ITEM);
    shared(context).list = (first?.parentElement as HTMLElement | null) ?? null;
    return shared(context).list;
  },
  rules,
};
