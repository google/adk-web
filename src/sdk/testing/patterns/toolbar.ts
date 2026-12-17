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

// The WAI-ARIA toolbar pattern: one Tab stop, arrows along its orientation, Home and End. This file also exports the
// composite helpers the tabs and radio group rule sets share (one roving group of items in a container).

import { canFocus } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { accessibleName, danglingReferences, describe, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { activated } from '../probes.ts';

/** What the composite rules share: the container, its items, and the keys that walk them. */
export interface CompositeShared {
  container: HTMLElement | null;
  items: () => HTMLElement[];
}

export const compositeShared = (context: RuleContext) => context.shared as unknown as CompositeShared;

/** The open container with `role` at or inside the root, else the last shown one in the page. */
export function findContainer(context: RuleContext, role: string): HTMLElement | null {
  const { root, doc } = context;
  if (roleOf(root) === role && isShown(root)) return root as HTMLElement;
  const inside = [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((el) => isShown(el));
  return inside ?? [...doc.querySelectorAll<HTMLElement>(`[role="${role}"]`)].filter((el) => isShown(el)).at(-1) ?? null;
}

/** Items that can take focus now, in page order. */
export const reachable = (items: HTMLElement[]) => items.filter((el) => canFocus(el) && isShown(el));
/** Items Tab reaches: reachable, with a tabindex of 0 or more. */
export const tabStopsOf = (items: HTMLElement[]) => reachable(items).filter((el) => el.tabIndex >= 0);

/** The index of the item holding focus (or containing it), or -1. */
export function activeIndex(context: RuleContext, list: HTMLElement[]): number {
  const active = context.doc.activeElement;
  return list.findIndex((el) => el === active || el.contains(active));
}

/** The arrow keys that walk a group along its orientation; horizontal ones swap in right-to-left text. */
export function arrowsFor(orientation: 'horizontal' | 'vertical', rtl: boolean) {
  if (orientation === 'vertical') return { next: 'ArrowDown', previous: 'ArrowUp' };
  return rtl ? { next: 'ArrowLeft', previous: 'ArrowRight' } : { next: 'ArrowRight', previous: 'ArrowLeft' };
}

export const orientationOf = (el: Element, fallback: 'horizontal' | 'vertical'): 'horizontal' | 'vertical' => {
  const value = el.getAttribute('aria-orientation');
  return value === 'vertical' || value === 'horizontal' ? value : fallback;
};

/** Puts focus on the group's Tab stop (else its first reachable item), the way Tab enters it. */
export async function enter(context: RuleContext): Promise<HTMLElement | null> {
  const list = reachable(compositeShared(context).items());
  const current = activeIndex(context, list);
  if (current !== -1) return list[current] ?? null;
  const start = tabStopsOf(list)[0] ?? list[0] ?? null;
  if (start) await context.step(() => start.focus());
  return start;
}

/** Walks back with `previous` (or forward with `next`) until focus is on `target`, so rules leave the group as found. */
export async function returnTo(context: RuleContext, target: HTMLElement | null, keys: { next: string; previous: string }) {
  if (!target) return;
  const list = reachable(compositeShared(context).items());
  for (let tries = 0; tries < list.length && context.doc.activeElement !== target; tries++) {
    const at = activeIndex(context, list);
    const goal = list.indexOf(target);
    await context.press(at > goal ? keys.previous : keys.next);
  }
}

/** The rules every one-stop composite shares, phrased with the pattern's noun and APG source. */
export function compositeRules(spec: {
  noun: string;
  source: string;
  /** Whether the container must have a name; toolbars need one only when the page has two. */
  nameRequired: (context: RuleContext) => boolean;
  keys: (context: RuleContext) => { next: string; previous: string };
  /** Whether moving past either end must wrap. */
  wraps: boolean;
  /** Whether Home and End must move to the ends. */
  homeEnd: boolean;
}): PatternRule[] {
  const container = (context: RuleContext) => compositeShared(context).container as HTMLElement;
  return [
    {
      id: 'name',
      title: `The ${spec.noun} group has a name when it needs one`,
      requires: ['present'],
      run(context) {
        const el = container(context);
        if (spec.nameRequired(context) && !accessibleName(el)) context.fail(`needs aria-label or aria-labelledby (${spec.source}).`, el);
      },
    },
    {
      id: 'references',
      title: 'Every id reference resolves',
      requires: ['present'],
      run(context) {
        for (const { el, attribute, id } of danglingReferences(container(context))) {
          context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
        }
      },
    },
    {
      id: 'one-tab-stop',
      title: `The group is one Tab stop`,
      requires: ['present', 'items'],
      run(context) {
        const items = compositeShared(context).items();
        const stops = tabStopsOf(items);
        if (stops.length > 1) {
          return context.fail(`${stops.length} ${spec.noun}s are Tab stops; give all but one tabindex="-1" and move with the arrows (${spec.source}).`, stops[1]);
        }
        if (!stops.length && reachable(items).length) context.fail(`no ${spec.noun} is a Tab stop, so Tab skips the group (${spec.source}).`, container(context));
      },
    },
    {
      id: 'arrow-keys',
      title: 'The arrows move between items along the orientation',
      requires: ['present', 'items'],
      async run(context) {
        const start = await enter(context);
        const list = reachable(compositeShared(context).items());
        if (!start || list.length < 2) return context.skip(`needs two ${spec.noun}s that can take focus`);
        const keys = spec.keys(context);
        const at = list.indexOf(start);
        const last = at === list.length - 1;
        await context.press(keys.next);
        const moved = context.doc.activeElement;
        const expected = last ? (spec.wraps ? [list[0]] : [list[at], list[0]]) : [list[at + 1]];
        if (!expected.includes(moved as HTMLElement)) {
          return context.fail(`${keys.next} from ${describe(start)} went to ${describe(moved)}, not the next ${spec.noun} (${spec.source}).`, start);
        }
        await context.press(keys.previous);
        if (context.doc.activeElement !== start && moved !== start) {
          context.fail(`${keys.previous} went to ${describe(context.doc.activeElement)}, not back to ${describe(start)} (${spec.source}).`, moved as Element);
        }
      },
    },
    {
      id: 'wraps',
      title: 'Moving past either end wraps',
      requires: ['arrow-keys'],
      async run(context) {
        if (!spec.wraps) return context.skip(`wrapping is optional for a ${spec.noun} group (${spec.source})`);
        const start = await enter(context);
        const list = reachable(compositeShared(context).items());
        if (!start || list.length < 2) return context.skip(`needs two ${spec.noun}s`);
        const keys = spec.keys(context);
        await returnTo(context, list.at(-1) ?? null, keys);
        await context.press(keys.next);
        if (context.doc.activeElement !== list[0]) {
          context.fail(`${keys.next} on the last ${spec.noun} went to ${describe(context.doc.activeElement)}, not the first (${spec.source}).`, list.at(-1));
        }
        await context.press(keys.previous);
        if (context.doc.activeElement !== list.at(-1)) {
          context.fail(`${keys.previous} on the first ${spec.noun} went to ${describe(context.doc.activeElement)}, not the last (${spec.source}).`, list[0]);
        }
        await returnTo(context, start, keys);
      },
    },
    {
      id: 'home-end',
      title: 'Home and End move to the first and last items',
      requires: ['arrow-keys'],
      async run(context) {
        if (!spec.homeEnd) return context.skip(`Home and End are not part of a ${spec.noun} group (${spec.source})`);
        const start = await enter(context);
        const list = reachable(compositeShared(context).items());
        if (!start || list.length < 2) return context.skip(`needs two ${spec.noun}s`);
        await context.press('End');
        if (context.doc.activeElement !== list.at(-1)) {
          context.fail(`End went to ${describe(context.doc.activeElement)}, not the last ${spec.noun} (${spec.source}; ACC requires Home and End on every one-stop group).`, list.at(-1));
        }
        await context.press('Home');
        if (context.doc.activeElement !== list[0]) {
          context.fail(`Home went to ${describe(context.doc.activeElement)}, not the first ${spec.noun} (${spec.source}).`, list[0]);
        }
        await returnTo(context, start, spec.keys(context));
      },
    },
  ];
}

const shared = compositeShared;
const controlsOf = (bar: HTMLElement) =>
  [...bar.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex], [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"]')].filter(
    (el) => el.closest('[role="toolbar"]') === bar && (el.getAttribute('aria-disabled') === 'true' || canFocus(el)),
  );
const isEditable = (el: Element) =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'submit', 'reset', 'image'].includes(el.type)) ||
  (el as HTMLElement).isContentEditable;

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A toolbar is present',
    run(context) {
      if (!shared(context).container) context.fail('has no element with role toolbar (APG toolbar).', context.root);
    },
  },
  {
    id: 'items',
    title: 'The toolbar holds controls',
    requires: ['present'],
    run(context) {
      const bar = shared(context).container as HTMLElement;
      const items = shared(context).items();
      if (!items.length) return context.fail('holds no control that can take focus (APG toolbar).', bar);
      // Arrows edit text in a field, so the toolbar's own arrows can't be driven past it.
      if (items.some(isEditable)) context.pass('a text field in the toolbar keeps Left and Right for its caret', items.find(isEditable));
    },
  },
  ...compositeRules({
    noun: 'control',
    source: 'APG toolbar',
    nameRequired: (context) => context.doc.querySelectorAll('[role="toolbar"]').length > 1,
    keys: (context) => {
      const bar = shared(context).container as HTMLElement;
      return arrowsFor(orientationOf(bar, 'horizontal'), isRTL(bar));
    },
    wraps: false,
    homeEnd: true,
  }),
  {
    id: 'enter-activates',
    title: 'Enter and Space on a control run it',
    requires: ['present', 'items'],
    async run(context) {
      if (context.options.activate === false) return context.skip('activation turned off by the caller');
      const candidates = reachable(shared(context).items()).filter(
        (el) => !isEditable(el) && el.getAttribute('aria-disabled') !== 'true' && !el.hasAttribute('aria-haspopup') && roleOf(el) !== 'menuitem',
      );
      // A toggle goes first: Enter and then Space put it back as it was.
      const item = candidates.find((el) => el.hasAttribute('aria-pressed')) ?? candidates[0];
      if (!item) return context.skip('needs an enabled control that opens no popup');
      const keys = item.hasAttribute('aria-pressed') ? ['Enter', ' '] : ['Enter'];
      for (const key of keys) {
        if (!item.isConnected) break;
        if (context.doc.activeElement !== item) await context.step(() => item.focus());
        const ran = await activated(item, () => context.press(key));
        if (!ran) {
          context.fail(`${key === ' ' ? 'Space' : key} on a toolbar control ran nothing: no click and no SDK press reached it, so its action never ran (APG toolbar).`, item);
          return;
        }
      }
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'toolbar',
  locate(context) {
    const bar = findContainer(context, 'toolbar');
    const state = shared(context);
    state.container = bar;
    state.items = () => (bar ? controlsOf(bar) : []);
    return bar;
  },
  rules: rules.map((rule) =>
    // Arrows can't be checked across a text field inside the toolbar.
    ['arrow-keys', 'wraps', 'home-end'].includes(rule.id)
      ? {
          ...rule,
          run(context) {
            if (shared(context).items().some(isEditable)) return context.skip('a text field in the toolbar owns the arrow keys');
            return rule.run(context);
          },
        }
      : rule,
  ),
};
