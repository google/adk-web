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

// The WAI-ARIA combobox pattern (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/), checked on a rendered combobox.

import { canFocus } from '../../core/kernel/dom.ts';
import { accessibleName, danglingReferences, describe, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

const POPUP_ROLES = ['listbox', 'grid', 'tree', 'dialog'];

interface ComboboxShared {
  box: HTMLElement | null;
  popup: HTMLElement | null;
  wasOpen: boolean;
}

const shared = (context: RuleContext) => context.shared as unknown as ComboboxShared;
const expanded = (box: Element) => box.getAttribute('aria-expanded') === 'true';

function popupOf(context: RuleContext, box: HTMLElement): HTMLElement | null {
  for (const id of (box.getAttribute('aria-controls') ?? '').split(/\s+/)) {
    const el = id ? context.doc.getElementById(id) : null;
    if (el && POPUP_ROLES.includes(roleOf(el))) return el;
  }
  return null;
}

const optionsOf = (popup: HTMLElement) => [...popup.querySelectorAll<HTMLElement>('[role="option"]')].filter((el) => isShown(el));
const activeOf = (context: RuleContext) => {
  const id = shared(context).box?.getAttribute('aria-activedescendant');
  return id ? context.doc.getElementById(id) : null;
};

/** Fails when DOM focus left the combobox: the listbox popup is driven by aria-activedescendant. */
function stays(context: RuleContext, key: string): boolean {
  const { box } = shared(context);
  if (context.doc.activeElement === box) return true;
  context.fail(`${key} moved DOM focus to ${describe(context.doc.activeElement)}; it stays on the combobox, with aria-activedescendant naming the option (APG combobox).`, box);
  return false;
}

async function focusBox(context: RuleContext) {
  const { box } = shared(context);
  if (box && context.doc.activeElement !== box) await context.step(() => box.focus());
}

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'An element with role combobox is present',
    run(context) {
      if (!shared(context).box) context.fail('has no shown element with role combobox (APG combobox).', context.root);
    },
  },
  {
    id: 'name',
    title: 'The combobox has a name',
    requires: ['present'],
    run(context) {
      const { box } = shared(context);
      if (box && !accessibleName(box) && !(box.id && context.doc.querySelector(`label[for="${box.id}"]`))) {
        context.fail('the combobox needs a label, aria-labelledby or aria-label (APG combobox).', box);
      }
    },
  },
  {
    id: 'expanded-attr',
    title: 'The combobox says whether its popup is open',
    requires: ['present'],
    run(context) {
      const box = shared(context).box as HTMLElement;
      if (!['true', 'false'].includes(box.getAttribute('aria-expanded') ?? '')) {
        context.fail('needs aria-expanded="true" or "false" (APG combobox).', box);
      }
    },
  },
  {
    id: 'tab-stop',
    title: 'The combobox is a Tab stop',
    requires: ['present'],
    run(context) {
      const box = shared(context).box as HTMLElement;
      if (!canFocus(box) || box.tabIndex < 0) context.fail('is not a Tab stop; a combobox takes Tab (APG combobox).', box);
    },
  },
  {
    id: 'opens',
    title: 'ArrowDown opens the popup',
    requires: ['expanded-attr'],
    async run(context) {
      const box = shared(context).box as HTMLElement;
      await focusBox(context);
      if (!expanded(box)) await context.press('ArrowDown');
      if (!expanded(box)) context.fail('ArrowDown should open the popup, with aria-expanded="true" (APG combobox).', box);
    },
  },
  {
    id: 'popup',
    title: 'aria-controls names the open popup',
    requires: ['opens'],
    run(context) {
      const box = shared(context).box as HTMLElement;
      const popup = popupOf(context, box);
      shared(context).popup = popup;
      context.watch(popup);
      if (!popup || !isShown(popup)) return context.fail('is expanded, but aria-controls names no open listbox, grid, tree or dialog (APG combobox).', box);
      const kind = roleOf(popup);
      if (kind !== 'listbox' && box.getAttribute('aria-haspopup') !== kind) {
        context.fail(`controls a ${kind}, so it needs aria-haspopup="${kind}"; only a listbox popup goes without it (APG combobox).`, box);
      }
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['present'],
    run(context) {
      const { box, popup } = shared(context);
      for (const scope of [box, popup]) {
        if (!scope) continue;
        for (const { el, attribute, id } of danglingReferences(scope)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'focus-stays',
    title: 'DOM focus stays on the combobox while the arrows move the active option',
    requires: ['popup'],
    async run(context) {
      const { popup } = shared(context);
      if (!popup || roleOf(popup) !== 'listbox') return context.skip('applies to a listbox popup');
      await focusBox(context);
      await context.press('ArrowDown');
      if (!stays(context, 'ArrowDown')) return;
      await context.press('ArrowUp');
      stays(context, 'ArrowUp');
    },
  },
  {
    id: 'active-option',
    title: 'aria-activedescendant names the active option inside the popup',
    requires: ['focus-stays'],
    async run(context) {
      const popup = shared(context).popup as HTMLElement;
      if (!optionsOf(popup).length) return context.skip('the popup shows no option');
      if (!activeOf(context)) await context.press('ArrowDown');
      const active = activeOf(context);
      if (!active) return context.fail('ArrowDown should make an option active, named by aria-activedescendant (APG combobox).', shared(context).box);
      if (!popup.contains(active) || roleOf(active) !== 'option' || !isShown(active)) {
        context.fail(`aria-activedescendant names ${describe(active)}, not a shown option of the popup (APG combobox).`, shared(context).box);
      }
    },
  },
  {
    id: 'arrow-keys',
    title: 'ArrowDown and ArrowUp move the active option',
    requires: ['active-option'],
    async run(context) {
      const popup = shared(context).popup as HTMLElement;
      if (optionsOf(popup).length < 2) return context.skip('needs two options');
      const start = activeOf(context);
      await context.press('ArrowDown');
      const next = activeOf(context);
      if (next === start) return context.fail(`ArrowDown kept ${describe(start)} active (APG combobox).`, shared(context).box);
      await context.press('ArrowUp');
      if (activeOf(context) !== start) context.fail(`ArrowUp went to ${describe(activeOf(context))}, not back to ${describe(start)} (APG combobox).`, shared(context).box);
    },
  },
  {
    id: 'escape-closes',
    title: 'Escape closes the popup and focus stays on the combobox',
    requires: ['opens'],
    async run(context) {
      const box = shared(context).box as HTMLElement;
      await focusBox(context);
      await context.press('Escape');
      if (expanded(box)) return context.fail('Escape should close the popup (APG combobox).', box);
      if (context.doc.activeElement !== box) context.fail(`focus stays on the combobox when Escape closes the popup, but went to ${describe(context.doc.activeElement)} (APG combobox).`, box);
      const active = activeOf(context);
      if (active && !isShown(active)) context.fail('aria-activedescendant still names an option of the closed popup (APG combobox).', box);
      if (shared(context).wasOpen) await context.press('ArrowDown');
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'combobox',
  locate(context) {
    const state = shared(context);
    const { root } = context;
    state.box = roleOf(root) === 'combobox' ? (root as HTMLElement) : ([...root.querySelectorAll<HTMLElement>('[role="combobox"]')].find((el) => isShown(el)) ?? null);
    state.wasOpen = !!state.box && expanded(state.box);
    state.popup = state.box ? popupOf(context, state.box) : null;
    return state.popup;
  },
  rules,
};
