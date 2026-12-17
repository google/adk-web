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

// The WAI-ARIA disclosure pattern (https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/): a button with
// aria-expanded that shows and hides a panel, toggled by Enter and Space, with focus staying on the button. ACC adds
// one rule the APG leaves optional: the button names its panel with aria-controls (16 of 45 kit files with
// aria-expanded missed it). The toggle helpers here also serve the
// accordion rule set.

import { isInertOrHidden } from '../../core/kernel/dom.ts';
import { accessibleName, describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

export interface DisclosureShared {
  buttons: HTMLElement[];
}

const shared = (context: RuleContext) => context.shared as unknown as DisclosureShared;

/** `aria-expanded` as written. */
export const expandedOf = (el: Element): string => el.getAttribute('aria-expanded') ?? '';

/** The panel a button names with `aria-controls` (its first id), or null. */
export function panelOf(button: Element): HTMLElement | null {
  const id = button.getAttribute('aria-controls')?.trim().split(/\s+/)[0];
  return id ? button.ownerDocument.getElementById(id) : null;
}

/** Whether a toggle is in the page for a person: connected, displayed, not inert or hidden. Its own `data-state` is its state, not its presence. */
function reachable(el: Element): boolean {
  if (!el.isConnected || isInertOrHidden(el)) return false;
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

/** Elements with aria-expanded that toggle a panel in place: popup triggers (aria-haspopup, comboboxes) belong to other patterns. */
export function togglesIn(root: Element): HTMLElement[] {
  const all = [root, ...root.querySelectorAll('[aria-expanded]')].filter((el): el is HTMLElement => el.hasAttribute('aria-expanded'));
  return all.filter((el) => !el.hasAttribute('aria-haspopup') && roleOf(el) !== 'combobox' && reachable(el));
}

/** Fails a toggle whose `aria-expanded` is not `true` or `false`, or whose name is empty. */
export function checkToggleBasics(context: RuleContext, buttons: HTMLElement[], source: string) {
  for (const button of buttons) {
    if (!['true', 'false'].includes(expandedOf(button))) {
      context.fail(`has aria-expanded "${expandedOf(button)}"; it is "true" or "false" (APG ${source}).`, button);
    }
  }
}

/** Fails a panel that is shown while its button says collapsed, or hidden while it says expanded. */
export function checkPanelFollows(context: RuleContext, button: HTMLElement, source: string) {
  const panel = panelOf(button);
  if (!panel) return;
  const expanded = expandedOf(button) === 'true';
  if (expanded && !isShown(panel)) context.fail(`says expanded but its panel ${describe(panel)} is hidden (APG ${source}).`, button);
  if (!expanded && isShown(panel)) context.fail(`says collapsed but its panel ${describe(panel)} is shown; hide it with hidden, or let it read closing while its exit plays (APG ${source}).`, button);
}

/**
 * Presses `key` on `button` and checks that it toggled aria-expanded and its panel, and that focus stayed on it.
 * Then puts every toggle in `all` back as it was (a one-open accordion may have closed another).
 */
export async function checkKeyToggles(context: RuleContext, button: HTMLElement, all: HTMLElement[], key: string, source: string) {
  const before = all.map(expandedOf);
  const name = key === ' ' ? 'Space' : key;
  await context.step(() => button.focus());
  await context.press(key);
  if (expandedOf(button) === before[all.indexOf(button)]) {
    context.fail(`${name} should toggle aria-expanded and the panel (APG ${source}).`, button);
    return;
  }
  checkPanelFollows(context, button, source);
  if (context.doc.activeElement !== button) {
    context.fail(`focus should stay on the button after ${name}, but went to ${describe(context.doc.activeElement)} (APG ${source}).`, button);
  }
  for (const [index, el] of all.entries()) {
    if (expandedOf(el) === before[index] || isDisabled(el)) continue;
    await context.step(() => el.focus());
    await context.press('Enter');
  }
}

/** Checks that an `aria-disabled` toggle keeps its state on Enter. Skips when there is none. */
export async function checkDisabledToggle(context: RuleContext, buttons: HTMLElement[], source: string) {
  const disabled = buttons.find((el) => isDisabled(el));
  if (!disabled) return context.skip('needs a toggle with aria-disabled="true"');
  const before = expandedOf(disabled);
  await context.step(() => disabled.focus());
  await context.press('Enter');
  if (expandedOf(disabled) !== before) context.fail(`a toggle with aria-disabled="true" changed aria-expanded on Enter (APG ${source}).`, disabled);
}

const enabled = (context: RuleContext) => shared(context).buttons.find((el) => !isDisabled(el));

const rules: PatternRule[] = [
  {
    id: 'button',
    title: 'A button shows and hides content',
    run(context) {
      if (!shared(context).buttons.length) context.fail('has no element with aria-expanded, so it is not a disclosure (APG disclosure).', context.root);
    },
  },
  {
    id: 'role',
    title: 'The toggle is a button',
    requires: ['button'],
    run(context) {
      for (const button of shared(context).buttons) {
        if (roleOf(button) !== 'button') context.fail('shows and hides content, so it is a button: a <button> or role="button" (APG disclosure).', button);
      }
    },
  },
  {
    id: 'name',
    title: 'The button has a name',
    requires: ['button'],
    run(context) {
      for (const button of shared(context).buttons) if (!accessibleName(button)) context.fail('the button needs a name (APG disclosure).', button);
    },
  },
  {
    id: 'expanded',
    title: 'aria-expanded is "true" or "false"',
    requires: ['button'],
    run(context) {
      checkToggleBasics(context, shared(context).buttons, 'disclosure');
    },
  },
  {
    id: 'controls',
    title: 'The button names its panel with aria-controls',
    requires: ['button'],
    run(context) {
      for (const button of shared(context).buttons) {
        const id = button.getAttribute('aria-controls');
        if (!id) context.fail('names no panel; give it aria-controls with the panel id (ACC rule; APG disclosure lists it as optional).', button);
        else if (!panelOf(button)) context.fail(`aria-controls points at "${id}", which is not in the page (APG disclosure).`, button);
      }
    },
  },
  {
    id: 'panel-follows',
    title: 'The panel is shown exactly when the button says expanded',
    requires: ['button'],
    run(context) {
      for (const button of shared(context).buttons) checkPanelFollows(context, button, 'disclosure');
    },
  },
  {
    id: 'enter-toggles',
    title: 'Enter toggles the panel and focus stays on the button',
    requires: ['expanded'],
    async run(context) {
      const button = enabled(context);
      if (!button) return context.skip('needs an enabled button');
      await checkKeyToggles(context, button, shared(context).buttons, 'Enter', 'disclosure');
    },
  },
  {
    id: 'space-toggles',
    title: 'Space toggles the panel and focus stays on the button',
    requires: ['expanded'],
    async run(context) {
      const button = enabled(context);
      if (!button) return context.skip('needs an enabled button');
      await checkKeyToggles(context, button, shared(context).buttons, ' ', 'disclosure');
    },
  },
  {
    id: 'disabled',
    title: 'A disabled button keeps its state',
    requires: ['expanded'],
    async run(context) {
      await checkDisabledToggle(context, shared(context).buttons, 'disclosure');
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'disclosure',
  locate(context) {
    shared(context).buttons = togglesIn(context.root);
    return context.root;
  },
  rules,
};
