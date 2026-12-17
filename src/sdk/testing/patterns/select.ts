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

// The select-only combobox (APG combobox, "Select-Only Combobox" example,
// https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/): a value picker whose trigger is a
// `combobox` that pops a `listbox` and keeps DOM focus while the arrows move the active option. Checked on the trigger
// (or a container holding one), closed. Rules that commit a value run only with `activate` (the default): they pick
// another option and then put the first value back.
//
// A select with a search field (`search` on `Select`, `SettingsSelectField`, `FormSelectField`) is checked by the same
// call: its trigger is a button that pops a listbox, and the combobox is the search field in the popup (APG combobox
// with list autocomplete). Enter opens it and focus moves to the field; letters, Space, Home and End stay in the field
// (`text-keys`); the arrows move the active option; Enter picks; Escape closes with focus back on the trigger. The
// select-only keys (`home-end`, `typeahead`) are left out for it, and `text-keys` is left out for a select-only one.

import { canFocus } from '../../core/kernel/dom.ts';
import { accessibleName, danglingReferences, describe, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface SelectShared {
  box: HTMLElement | null;
  start: string | null;
  /** The trigger is a button that opens a search field in the popup, not a combobox. */
  searchable: boolean;
}

const shared = (context: RuleContext) => context.shared as unknown as SelectShared;
const box = (context: RuleContext) => shared(context).box as HTMLElement;
const expanded = (el: Element) => el.getAttribute('aria-expanded') === 'true';
const searchable = (context: RuleContext) => shared(context).searchable;

/** The search field of an open searchable select: the popup's combobox whose `aria-controls` names the trigger's listbox. */
function searchOf(context: RuleContext): HTMLElement | null {
  const ids = (box(context).getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean);
  const fields = [...context.doc.querySelectorAll<HTMLElement>('input[role="combobox"], [role="combobox"]')].filter((el) => el !== box(context) && isShown(el));
  return fields.find((el) => (el.getAttribute('aria-controls') ?? '').split(/\s+/).some((id) => ids.includes(id))) ?? null;
}

/** The element the keys go to: the search field while a searchable select is open, else the trigger. */
const keyBox = (context: RuleContext): HTMLElement => (searchable(context) && expanded(box(context)) && searchOf(context)) || box(context);

function listOf(context: RuleContext): HTMLElement | null {
  for (const id of (keyBox(context).getAttribute('aria-controls') ?? '').split(/\s+/)) {
    const el = id ? context.doc.getElementById(id) : null;
    if (el && roleOf(el) === 'listbox') return el;
  }
  return null;
}

const optionsOf = (list: HTMLElement | null) => (list ? [...list.querySelectorAll<HTMLElement>('[role="option"]')].filter((el) => isShown(el)) : []);
const isDisabledOption = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true;
const activeOf = (context: RuleContext) => {
  const id = keyBox(context).getAttribute('aria-activedescendant');
  return id ? context.doc.getElementById(id) : null;
};
const selectedOf = (context: RuleContext) => optionsOf(listOf(context)).filter((el) => el.getAttribute('aria-selected') === 'true');
const nameOf = (el: Element | null) => (el ? accessibleName(el) || (el.textContent ?? '').trim() : '');

async function focusBox(context: RuleContext) {
  const el = keyBox(context);
  if (context.doc.activeElement !== el) await context.step(() => el.focus());
}

async function openBox(context: RuleContext, key = 'ArrowDown') {
  await focusBox(context);
  if (!expanded(box(context))) await context.press(key);
}

async function closeBox(context: RuleContext) {
  await focusBox(context);
  if (expanded(box(context))) await context.press('Escape');
}

/** Fails when DOM focus left the trigger (the search field, while a searchable select is open). */
function stays(context: RuleContext, key: string): boolean {
  if (context.doc.activeElement === keyBox(context)) return true;
  context.fail(`${key} moved DOM focus to ${describe(context.doc.activeElement)}; it stays on the combobox, with aria-activedescendant naming the option (APG select-only combobox).`, box(context));
  return false;
}

/** Sends one key to the focused element, as `press` does, and says whether a handler prevented its keydown. */
async function prevented(context: RuleContext, key: string): Promise<boolean> {
  const target = context.doc.activeElement as HTMLElement;
  const KeyboardEventCtor = context.doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  const init: KeyboardEventInit = { key, code: key === ' ' ? 'Space' : key.length === 1 ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, composed: true };
  const down = new KeyboardEventCtor('keydown', init);
  await context.step(() => target.dispatchEvent(down));
  await context.step(() => target.dispatchEvent(new KeyboardEventCtor('keyup', init)));
  return down.defaultPrevented;
}

/** Moves the active option to `target` with the arrows (a search field keeps Home and End). */
async function arrowTo(context: RuleContext, target: Element | null, steps: number) {
  for (let step = 0; step < steps && activeOf(context) !== target; step++) await context.press('ArrowDown');
  for (let step = 0; step < steps * 2 && activeOf(context) !== target; step++) await context.press('ArrowUp');
}

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A combobox that pops a listbox is present',
    run(context) {
      const el = shared(context).box;
      if (!el) return context.fail('has no shown element with role combobox, or button with aria-haspopup="listbox" (APG select-only combobox).', context.root);
      if (el.getAttribute('aria-haspopup') !== 'listbox') context.fail(`has aria-haspopup="${el.getAttribute('aria-haspopup') ?? ''}"; a select pops a listbox (aria-haspopup="listbox").`, el);
    },
  },
  {
    id: 'name',
    title: 'The combobox has a name',
    requires: ['present'],
    run(context) {
      if (!accessibleName(box(context))) context.fail('the combobox needs aria-labelledby (a visible label) or aria-label (APG combobox).', box(context));
    },
  },
  {
    id: 'closed-state',
    title: 'Closed, the combobox says so and points at nothing that is gone',
    requires: ['present'],
    run(context) {
      const el = box(context);
      if (el.getAttribute('aria-expanded') !== 'false') context.fail(`needs aria-expanded="false" while closed, has "${el.getAttribute('aria-expanded') ?? ''}".`, el);
      for (const { attribute, id } of danglingReferences(el)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
    },
  },
  {
    id: 'tab-stop',
    title: 'The combobox is one Tab stop',
    requires: ['present'],
    run(context) {
      const el = box(context);
      if (!canFocus(el) || el.tabIndex < 0) context.fail('is not a Tab stop; a select takes Tab (APG combobox).', el);
    },
  },
  {
    id: 'opens',
    title: 'ArrowDown opens the listbox on the selected option (Enter, into the search field, with a search field)',
    requires: ['closed-state'],
    async run(context) {
      const search = searchable(context);
      const key = search ? 'Enter' : 'ArrowDown';
      await openBox(context, key);
      const el = box(context);
      if (!expanded(el)) return context.fail(`${key} should open the listbox, with aria-expanded="true" (APG select-only combobox).`, el);
      if (search) {
        const field = searchOf(context);
        if (!field) return context.fail('is open, but no search field with role combobox and aria-controls naming the listbox is shown; a button that pops a listbox opens a search field, else the trigger is a combobox (APG combobox).', el);
        if (context.doc.activeElement !== field) return context.fail(`Enter opened the popup with focus on ${describe(context.doc.activeElement)}; it moves to the search field (APG combobox with list autocomplete).`, el);
        if (!accessibleName(field)) context.fail('the search field needs a name (aria-label or a label).', field);
      }
      const list = listOf(context);
      context.watch(list);
      if (!list || !isShown(list)) return context.fail('is expanded, but aria-controls names no shown listbox (APG combobox).', el);
      if (!accessibleName(list)) context.fail('the listbox needs a name: aria-labelledby the label or the combobox (APG listbox).', list);
      const active = activeOf(context);
      const selected = selectedOf(context)[0];
      if (selected && active !== selected) context.fail(`opened with ${describe(active)} active; it opens on the selected option, ${describe(selected)} (APG select-only combobox).`, el);
      shared(context).start = selected?.id ?? null;
    },
  },
  {
    id: 'options',
    title: 'Options say whether they are selected',
    requires: ['opens'],
    run(context) {
      const list = listOf(context) as HTMLElement;
      const options = optionsOf(list);
      if (!options.length) return context.fail('owns no option (APG listbox).', list);
      const stray = [...list.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')].filter((el) => isShown(el) && el.tabIndex >= 0);
      if (stray.length) context.fail(`${describe(stray[0])} is a Tab stop inside the listbox; the combobox keeps the one Tab stop.`, stray[0]);
      for (const option of options) {
        if (!['true', 'false'].includes(option.getAttribute('aria-selected') ?? '')) context.fail(`${describe(option)} has no aria-selected (APG listbox).`, option);
      }
      const multiple = list.getAttribute('aria-multiselectable') === 'true';
      const selected = selectedOf(context);
      if (!multiple && selected.length > 1) context.fail(`${selected.length} options are selected without aria-multiselectable="true" (APG listbox).`, list);
    },
  },
  {
    id: 'focus-stays',
    title: 'DOM focus stays on the combobox while the arrows move the active option',
    requires: ['opens'],
    async run(context) {
      await context.press('ArrowDown');
      if (!stays(context, 'ArrowDown')) return;
      await context.press('ArrowUp');
      stays(context, 'ArrowUp');
    },
  },
  {
    id: 'arrow-keys',
    title: 'ArrowDown and ArrowUp move the active option and skip disabled ones',
    requires: ['focus-stays'],
    async run(context) {
      const list = listOf(context) as HTMLElement;
      const options = optionsOf(list);
      const enabled = options.filter((el) => !isDisabledOption(el));
      if (enabled.length < 2) return context.skip('needs two enabled options');
      const start = activeOf(context);
      await context.press('ArrowDown');
      const next = activeOf(context);
      if (!next || next === start) return context.fail(`ArrowDown kept ${describe(start)} active (APG select-only combobox).`, box(context));
      for (let step = 0; step < options.length; step++) {
        const active = activeOf(context);
        if (active && isDisabledOption(active)) return context.fail(`ArrowDown landed on ${describe(active)}, a disabled option; the arrows skip it.`, box(context));
        await context.press('ArrowDown');
      }
      const back = activeOf(context);
      await context.press('ArrowUp');
      if (activeOf(context) === back) context.fail(`ArrowUp kept ${describe(back)} active (APG select-only combobox).`, box(context));
    },
  },
  {
    id: 'home-end',
    title: 'Home and End move to the first and last enabled option',
    requires: ['focus-stays'],
    async run(context) {
      if (searchable(context)) return context.skip('a search field keeps Home and End (text-keys)');
      const enabled = optionsOf(listOf(context)).filter((el) => !isDisabledOption(el));
      if (enabled.length < 2) return context.skip('needs two enabled options');
      await context.press('End');
      if (activeOf(context) !== enabled[enabled.length - 1]) context.fail(`End made ${describe(activeOf(context))} active, not the last enabled option (APG).`, box(context));
      await context.press('Home');
      if (activeOf(context) !== enabled[0]) context.fail(`Home made ${describe(activeOf(context))} active, not the first enabled option (APG).`, box(context));
    },
  },
  {
    id: 'typeahead',
    title: 'Typing a letter moves to the next option that starts with it',
    requires: ['focus-stays'],
    async run(context) {
      if (searchable(context)) return context.skip('a search field takes the letters (text-keys)');
      const enabled = optionsOf(listOf(context)).filter((el) => !isDisabledOption(el));
      const firstLetter = (el: Element) => nameOf(el).charAt(0).toLowerCase();
      const current = activeOf(context);
      const target = enabled.find((el) => el !== current && /[a-z0-9]/.test(firstLetter(el)) && enabled.filter((other) => firstLetter(other) === firstLetter(el)).length === 1);
      if (!target) return context.skip('no option with a unique first letter');
      await context.press(firstLetter(target));
      if (activeOf(context) !== target) context.fail(`typing "${firstLetter(target)}" made ${describe(activeOf(context))} active, not ${describe(target)} (APG: type-ahead).`, box(context));
    },
  },
  {
    id: 'text-keys',
    title: 'With a search field, letters, Space, Home and End stay in the field',
    requires: ['focus-stays'],
    async run(context) {
      if (!searchable(context)) return context.skip('a select-only combobox has no search field');
      const field = keyBox(context);
      const active = activeOf(context);
      const picked = selectedOf(context).map((el) => el.id).join(' ');
      for (const key of ['a', ' ', 'Home', 'End']) {
        const name = key === ' ' ? 'Space' : key;
        if (await prevented(context, key)) context.fail(`${name} was prevented in the search field; letters, Space, Home and End type and move the caret there (APG combobox).`, field);
        if (!expanded(box(context))) return context.fail(`${name} in the search field closed the popup.`, field);
        if (context.doc.activeElement !== field) return context.fail(`${name} moved focus out of the search field to ${describe(context.doc.activeElement)}.`, field);
        if (activeOf(context) !== active) context.fail(`${name} in the search field moved the active option to ${describe(activeOf(context))}; only the arrows move it.`, field);
      }
      if (selectedOf(context).map((el) => el.id).join(' ') !== picked) context.fail('a text key in the search field changed the selected option.', field);
    },
  },
  {
    id: 'escape-closes',
    title: 'Escape closes the listbox, keeps the value, and focus stays on the combobox',
    requires: ['opens'],
    async run(context) {
      const before = selectedOf(context).map((el) => el.id).join(' ');
      await focusBox(context);
      await context.press('ArrowDown');
      await context.press('Escape');
      const el = box(context);
      if (expanded(el)) return context.fail('Escape should close the listbox (APG select-only combobox).', el);
      if (context.doc.activeElement !== el) context.fail(`focus stays on the combobox after Escape, but went to ${describe(context.doc.activeElement)}.`, el);
      if (el.getAttribute('aria-activedescendant')) context.fail('aria-activedescendant still names an option of the closed listbox.', el);
      await openBox(context);
      const after = selectedOf(context).map((option) => option.id).join(' ');
      if (after !== before) context.fail('Escape changed the selected option; it closes without a pick.', el);
      await closeBox(context);
    },
  },
  {
    id: 'enter-commits',
    title: 'Enter picks the active option, closes, and focus stays on the combobox',
    requires: ['opens'],
    async run(context) {
      if (context.options.activate === false) return context.skip('activate is off');
      await openBox(context);
      const list = listOf(context);
      if (list?.getAttribute('aria-multiselectable') === 'true') {
        await closeBox(context);
        return context.skip('a multiple select keeps its listbox open on a pick');
      }
      const enabled = optionsOf(list).filter((el) => !isDisabledOption(el));
      const start = selectedOf(context)[0] ?? null;
      const target = enabled.find((el) => el !== start);
      if (!target) {
        await closeBox(context);
        return context.skip('needs a second enabled option');
      }
      if (searchable(context)) await arrowTo(context, target, enabled.length + 1);
      else {
        await context.press('Home');
        while (activeOf(context) !== target && activeOf(context) !== enabled[enabled.length - 1]) await context.press('ArrowDown');
      }
      const targetId = target.id;
      await context.press('Enter');
      const el = box(context);
      if (expanded(el)) return context.fail('Enter should close the listbox after the pick (APG select-only combobox).', el);
      if (context.doc.activeElement !== el) context.fail(`focus stays on the combobox after a pick, but went to ${describe(context.doc.activeElement)}.`, el);
      await openBox(context);
      const picked = selectedOf(context)[0];
      if (picked?.id !== targetId) context.fail(`Enter on ${targetId} left ${describe(picked)} selected.`, el);
      // Put the first value back.
      if (start && picked?.id !== start.id) {
        const original = context.doc.getElementById(start.id);
        if (searchable(context)) await arrowTo(context, original, enabled.length + 1);
        else {
          await context.press('Home');
          for (let step = 0; step < enabled.length && activeOf(context) !== original; step++) await context.press('ArrowDown');
        }
        await context.press('Enter');
      } else await closeBox(context);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'select',
  locate(context) {
    const state = shared(context);
    const { root } = context;
    const isSelect = (el: Element) => roleOf(el) === 'combobox' && el.getAttribute('aria-haspopup') === 'listbox';
    // A searchable select's trigger: a button that pops a listbox, with no combobox role of its own.
    const isSearchTrigger = (el: Element) => el.tagName === 'BUTTON' && !el.hasAttribute('role') && el.getAttribute('aria-haspopup') === 'listbox';
    const find = (match: (el: Element) => boolean, selector: string) =>
      match(root) ? (root as HTMLElement) : ([...root.querySelectorAll<HTMLElement>(selector)].find((el) => isShown(el) && match(el)) ?? null);
    state.box = find(isSelect, '[role="combobox"][aria-haspopup="listbox"]');
    state.searchable = false;
    if (!state.box) {
      state.box = find(isSearchTrigger, 'button[aria-haspopup="listbox"]');
      state.searchable = !!state.box;
    }
    state.start = null;
    return null;
  },
  rules,
};
