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

// The WAI-ARIA listbox pattern (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/), checked on a rendered listbox.

import { canFocus } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { foldLabel, labelOf } from '../../core/focus/typeahead.ts';
import { accessibleName, danglingReferences, describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

type FocusModel = 'roving' | 'activedescendant';

interface ListboxShared {
  listbox: HTMLElement | null;
  /** A combobox that controls this listbox: it owns the keys and the Tab stop. */
  owner: HTMLElement | null;
  model: FocusModel;
}

const shared = (context: RuleContext) => context.shared as unknown as ListboxShared;

function findListbox(context: RuleContext): HTMLElement | null {
  const { root } = context;
  if (roleOf(root) === 'listbox' && isShown(root)) return root as HTMLElement;
  return [...root.querySelectorAll<HTMLElement>('[role="listbox"]')].find((el) => isShown(el)) ?? null;
}

const optionsOf = (listbox: HTMLElement) =>
  [...listbox.querySelectorAll<HTMLElement>('[role="option"]')].filter((el) => el.closest('[role="listbox"]') === listbox && isShown(el));
const isSelected = (el: Element) => el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-checked') === 'true';
const isMultiple = (listbox: Element) => listbox.getAttribute('aria-multiselectable') === 'true';
const firstChar = (el: HTMLElement) => [...foldLabel(labelOf(el))][0] ?? '';

/** Whether an option is the set's first or last, reading aria-posinset and aria-setsize for a virtual list. */
function atEdge(listbox: HTMLElement, option: HTMLElement | null, edge: 'first' | 'last'): boolean {
  if (!option) return false;
  const position = Number(option.getAttribute('aria-posinset'));
  const size = Number(option.getAttribute('aria-setsize'));
  if (position > 0 && size > 0) return edge === 'first' ? position === 1 : position === size;
  const options = optionsOf(listbox);
  const enabled = options.filter((el) => !isDisabled(el));
  return edge === 'first' ? option === options[0] || option === enabled[0] : option === options.at(-1) || option === enabled.at(-1);
}

/** The element that holds DOM focus for the listbox: the option with the stop, or the listbox (activedescendant). */
function stopOf(context: RuleContext): HTMLElement | null {
  const { listbox, model } = shared(context);
  if (!listbox) return null;
  if (model === 'activedescendant') return listbox;
  return optionsOf(listbox).find((el) => el.tabIndex >= 0 && canFocus(el)) ?? optionsOf(listbox).find((el) => canFocus(el)) ?? null;
}

/** The option that is current: the focused one (roving), or the one aria-activedescendant names. */
function currentOf(context: RuleContext): HTMLElement | null {
  const { listbox, model, owner } = shared(context);
  if (!listbox) return null;
  if (model === 'activedescendant') {
    const id = (owner ?? listbox).getAttribute('aria-activedescendant');
    return id ? context.doc.getElementById(id) : null;
  }
  const active = context.doc.activeElement;
  return optionsOf(listbox).find((el) => el === active || el.contains(active)) ?? null;
}

/** Puts focus on the listbox's stop and, when nothing is current yet, makes the first option current. */
async function enter(context: RuleContext) {
  const stop = stopOf(context);
  if (!stop) return;
  if (context.doc.activeElement !== stop && !stop.contains(context.doc.activeElement)) await context.step(() => stop.focus());
  if (!currentOf(context)) await context.press(arrowsOf(context).next);
}

function arrowsOf(context: RuleContext) {
  const listbox = shared(context).listbox as HTMLElement;
  const horizontal = listbox.getAttribute('aria-orientation') === 'horizontal';
  if (!horizontal) return { next: 'ArrowDown', previous: 'ArrowUp' };
  return isRTL(listbox) ? { next: 'ArrowLeft', previous: 'ArrowRight' } : { next: 'ArrowRight', previous: 'ArrowLeft' };
}

const skipForCombobox = (context: RuleContext) => {
  if (!shared(context).owner) return false;
  context.skip('a combobox owns this listbox\u2019s keys; check it with checkPattern(root, "combobox")');
  return true;
};

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A listbox is present',
    run(context) {
      if (!shared(context).listbox) context.fail('has no shown element with role listbox (APG listbox).', context.root);
    },
  },
  {
    id: 'name',
    title: 'The listbox has a name',
    requires: ['present'],
    run(context) {
      const { listbox } = shared(context);
      if (listbox && !accessibleName(listbox)) context.fail('the listbox needs aria-labelledby or aria-label (APG listbox).', listbox);
    },
  },
  {
    id: 'options',
    title: 'Options have role option and say whether they are selected',
    requires: ['present'],
    run(context) {
      const listbox = shared(context).listbox as HTMLElement;
      const options = optionsOf(listbox);
      if (!options.length) return context.fail('owns no option; a listbox\u2019s items have role option (APG listbox).', listbox);
      const multiple = isMultiple(listbox);
      for (const option of options) {
        const selected = option.getAttribute('aria-selected');
        const checked = multiple ? option.getAttribute('aria-checked') : null;
        if (!['true', 'false'].includes(selected ?? '') && !['true', 'false'].includes(checked ?? '')) {
          context.fail('an option needs aria-selected="true" or "false" (APG listbox).', option);
        }
      }
      const strays = [...listbox.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex]')].filter(
        (el) => el.closest('[role="listbox"]') === listbox && roleOf(el) !== 'option' && canFocus(el) && !el.closest('[role="option"]'),
      );
      for (const stray of strays) context.fail('a focusable element inside the listbox that is not an option (APG listbox).', stray);
    },
  },
  {
    id: 'multiselectable',
    title: 'Several selected options need aria-multiselectable',
    requires: ['present'],
    run(context) {
      const listbox = shared(context).listbox as HTMLElement;
      const selected = optionsOf(listbox).filter(isSelected);
      if (selected.length > 1 && !isMultiple(listbox)) {
        context.fail(`${selected.length} options are selected without aria-multiselectable="true" (APG listbox).`, listbox);
      }
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['present'],
    run(context) {
      const { listbox, owner } = shared(context);
      for (const scope of [listbox, owner]) {
        if (!scope) continue;
        for (const { el, attribute, id } of danglingReferences(scope)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'focus-model',
    title: 'One focus model: roving tabindex on the options, or aria-activedescendant on the element with focus',
    requires: ['present'],
    run(context) {
      const { listbox, model, owner } = shared(context);
      if (!listbox) return;
      const tabbableOptions = optionsOf(listbox).filter((el) => el.tabIndex >= 0 && canFocus(el));
      const keyHolder = owner ?? listbox;
      if (model === 'activedescendant') {
        if (tabbableOptions.length) context.fail('options are Tab stops while aria-activedescendant manages focus; use one model (APG listbox).', tabbableOptions[0]);
        const id = keyHolder.getAttribute('aria-activedescendant');
        const target = id ? context.doc.getElementById(id) : null;
        if (id && (!target || !listbox.contains(target) || roleOf(target) !== 'option' || !isShown(target))) {
          context.fail(`aria-activedescendant names ${describe(target)}, not a shown option of this listbox (APG listbox).`, keyHolder);
        }
        return context.pass('focus model: aria-activedescendant', keyHolder);
      }
      if (listbox.tabIndex >= 0 && tabbableOptions.length) context.fail('both the listbox and an option are Tab stops; use one model (APG listbox).', listbox);
      context.pass('focus model: roving tabindex', listbox);
    },
  },
  {
    id: 'one-tab-stop',
    title: 'The listbox is one Tab stop (none when a combobox owns it)',
    requires: ['options'],
    run(context) {
      const { listbox, owner } = shared(context);
      if (!listbox) return;
      const stops = [listbox, ...optionsOf(listbox)].filter((el) => el.tabIndex >= 0 && canFocus(el));
      if (owner) {
        if (stops.length) context.fail('a combobox\u2019s listbox takes no Tab stop: focus stays on the combobox (APG combobox).', stops[0]);
        return;
      }
      if (stops.length === 0) context.fail('the listbox has no Tab stop; give the selected (or first) option tabindex="0", or the listbox with aria-activedescendant (APG listbox).', listbox);
      if (stops.length > 1) context.fail(`${stops.length} Tab stops; give the other options tabindex="-1" and move with the arrows (APG listbox).`, stops[1]);
    },
  },
  {
    id: 'arrow-keys',
    title: 'The arrow keys move the current option',
    requires: ['one-tab-stop'],
    async run(context) {
      if (skipForCombobox(context)) return;
      const listbox = shared(context).listbox as HTMLElement;
      if (optionsOf(listbox).length < 2) return context.skip('needs two options');
      await enter(context);
      const start = currentOf(context);
      if (!start) return context.fail(`${arrowsOf(context).next} made no option current (APG listbox).`, listbox);
      const { next, previous } = arrowsOf(context);
      await context.press(next);
      const after = currentOf(context);
      if (!after || after === start) {
        // At the last option without wrapping, the next key keeps it.
        if (!atEdge(listbox, start, 'last')) return context.fail(`${next} from ${describe(start)} kept ${describe(after)} current (APG listbox).`, start);
      }
      await context.press(previous);
      if (after && after !== start && currentOf(context) !== start) {
        context.fail(`${previous} went to ${describe(currentOf(context))}, not back to ${describe(start)} (APG listbox).`, after);
      }
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move to the first and last options',
    requires: ['arrow-keys'],
    async run(context) {
      if (skipForCombobox(context)) return;
      const listbox = shared(context).listbox as HTMLElement;
      await enter(context);
      await context.press('End');
      const last = currentOf(context);
      if (!atEdge(listbox, last, 'last')) context.fail(`End went to ${describe(last)}, not the last option (APG listbox).`, listbox);
      await context.press('Home');
      const first = currentOf(context);
      if (!atEdge(listbox, first, 'first')) context.fail(`Home went to ${describe(first)}, not the first option (APG listbox).`, listbox);
    },
  },
  {
    id: 'typeahead',
    title: 'Typing a character moves to the next option that starts with it',
    requires: ['arrow-keys'],
    async run(context) {
      if (skipForCombobox(context)) return;
      const listbox = shared(context).listbox as HTMLElement;
      await enter(context);
      const list = optionsOf(listbox).filter((el) => !isDisabled(el));
      const from = currentOf(context);
      const start = from ? list.indexOf(from) : -1;
      const target = list.find((el) => el !== from && firstChar(el) && firstChar(el) !== (from ? firstChar(from) : ''));
      if (!from || !target) return context.skip('needs two options whose labels start with different letters');
      const char = firstChar(target);
      let expected: HTMLElement | undefined;
      for (let step = 1; step <= list.length; step++) {
        const candidate = list[(start + step) % list.length];
        if (candidate && firstChar(candidate) === char) {
          expected = candidate;
          break;
        }
      }
      // Let a query from an earlier rule time out.
      await new Promise((resolve) => setTimeout(resolve, 600));
      await context.press(char);
      if (currentOf(context) !== expected) context.fail(`typing "${char}" went to ${describe(currentOf(context))}, not ${describe(expected)} (APG listbox typeahead).`, from);
      await new Promise((resolve) => setTimeout(resolve, 600));
    },
  },
  {
    id: 'space-selects',
    title: 'Space selects the current option, or toggles it in a multi-select listbox',
    requires: ['arrow-keys'],
    async run(context) {
      if (skipForCombobox(context)) return;
      const listbox = shared(context).listbox as HTMLElement;
      if (listbox.getAttribute('aria-readonly') === 'true') return context.skip('the listbox is read only');
      await enter(context);
      const multiple = isMultiple(listbox);
      const before = optionsOf(listbox).filter(isSelected)[0] ?? null;
      let option = currentOf(context);
      if (option && (isSelected(option) || isDisabled(option))) {
        await context.press(arrowsOf(context).next);
        option = currentOf(context);
      }
      if (!option) return context.skip('no current option');
      if (isSelected(option)) return context.pass('selection follows focus', option);
      if (isDisabled(option)) return context.skip('needs an enabled option that is not selected');
      await context.press(' ');
      if (!isSelected(option)) return context.fail('Space should select the current option (APG listbox).', option);
      if (multiple) {
        await context.press(' ');
        if (isSelected(option)) context.fail('Space should toggle an option off again in a multi-select listbox (APG listbox).', option);
        return;
      }
      // Put the selection back.
      if (before && before !== option && canFocus(before) && shared(context).model === 'roving') {
        await context.step(() => before.focus());
        await context.press(' ');
      }
    },
  },
  {
    id: 'disabled-options',
    title: 'Disabled options say so and cannot be selected',
    requires: ['options'],
    async run(context) {
      if (skipForCombobox(context)) return;
      const listbox = shared(context).listbox as HTMLElement;
      const disabled = optionsOf(listbox).filter((el) => isDisabled(el));
      if (!disabled.length) return context.pass('no disabled options to check');
      const option = disabled[0] as HTMLElement;
      if (option.getAttribute('aria-disabled') !== 'true') context.fail('a disabled option needs aria-disabled="true" (APG listbox).', option);
      if (shared(context).model !== 'roving' || !canFocus(option)) return context.pass('disabled options are skipped', option);
      await context.step(() => option.focus());
      await context.press(' ');
      if (isSelected(option)) context.fail('Space selected a disabled option (APG listbox).', option);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'listbox',
  locate(context) {
    const state = shared(context);
    state.listbox = findListbox(context);
    const id = state.listbox?.id;
    const owner = id ? context.doc.querySelector<HTMLElement>(`[role="combobox"][aria-controls~="${id}"]`) : null;
    state.owner = owner;
    const usesActive = !!state.listbox && (state.listbox.hasAttribute('aria-activedescendant') || !!owner || (state.listbox.tabIndex >= 0 && !optionsOf(state.listbox).some((el) => el.tabIndex >= 0)));
    state.model = usesActive ? 'activedescendant' : 'roving';
    return state.listbox;
  },
  rules,
};
