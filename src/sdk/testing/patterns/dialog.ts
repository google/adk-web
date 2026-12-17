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

// The WAI-ARIA dialog (modal) pattern: an open dialog with a name, aria-modal, focus inside, the page behind inert,
// Tab and Shift+Tab wrapping inside, and Escape closing it with focus back on the trigger. `alertdialog.ts` reuses
// these rules and adds the description.

import { tabbables } from '../../core/kernel/dom.ts';
import { danglingReferences, describe, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface DialogShared {
  dialog: HTMLElement | null;
  trigger: HTMLElement | null;
}

const shared = (context: RuleContext) => context.shared as unknown as DialogShared;

// jsdom keeps `inert` as a property only when set by script; the SDK writes the attribute.
const isInert = (el: Element) => {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if ((node as HTMLElement).inert === true || node.hasAttribute('inert') || node.getAttribute('aria-hidden') === 'true') return true;
  }
  return false;
};

/** The text an `aria-labelledby` or `aria-describedby` list points at, or '' when it names nothing. */
export function referencedText(el: Element, attribute: 'aria-labelledby' | 'aria-describedby'): string {
  const doc = el.ownerDocument;
  return (el.getAttribute(attribute) ?? '')
    .split(/\s+/)
    .map((id) => (id ? doc.getElementById(id)?.textContent ?? '' : ''))
    .join(' ')
    .trim();
}

function findDialog(context: RuleContext, role: string): HTMLElement | null {
  const { root, doc } = context;
  const trigger = (context.options.trigger as HTMLElement | null | undefined) ?? null;
  const controlled = trigger?.getAttribute('aria-controls');
  const byTrigger = controlled ? doc.getElementById(controlled) : null;
  if (roleOf(byTrigger) === role && isShown(byTrigger)) return byTrigger;
  if (roleOf(root) === role && isShown(root)) return root as HTMLElement;
  const inside = [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find((el) => isShown(el));
  if (inside) return inside;
  return [...doc.querySelectorAll<HTMLElement>(`[role="${role}"]`)].filter((el) => isShown(el)).at(-1) ?? null;
}

function findTrigger(context: RuleContext, dialog: HTMLElement | null): HTMLElement | null {
  const given = context.options.trigger as HTMLElement | null | undefined;
  if (given) return given;
  if (!dialog?.id) return null;
  return context.doc.querySelector<HTMLElement>(`[aria-controls="${dialog.id}"]`);
}

/** The page behind a modal is inert: its trigger, or every element with content beside the dialog's container. */
function pageInert(dialog: HTMLElement, trigger: HTMLElement | null): boolean {
  if (trigger) return isInert(trigger);
  for (let node: HTMLElement = dialog; node.parentElement; node = node.parentElement) {
    const page = [...node.parentElement.children].filter(
      (el) => el !== node && !el.matches('script, style, template') && (!!el.textContent?.trim() || tabbables(el).length > 0),
    );
    if (page.length) return page.every((el) => isInert(el));
  }
  return false;
}

/** The rules every modal dialog pattern shares, for `role` (`dialog` or `alertdialog`). */
export function modalRules(role: 'dialog' | 'alertdialog'): PatternRule[] {
  const source = role === 'dialog' ? 'APG dialog (modal)' : 'APG alert dialog';
  return [
    {
      id: 'open',
      title: `An open ${role} is present`,
      run(context) {
        if (!shared(context).dialog) context.fail(`has no open element with role ${role}; open it before checking the pattern.`, context.root);
      },
    },
    {
      id: 'name',
      title: 'The dialog is named by its title (aria-labelledby) or aria-label',
      requires: ['open'],
      run(context) {
        const dialog = shared(context).dialog as HTMLElement;
        if (!referencedText(dialog, 'aria-labelledby') && !dialog.getAttribute('aria-label')?.trim()) {
          context.fail(`needs aria-labelledby pointing at its visible title, or aria-label (${source}).`, dialog);
        }
      },
    },
    {
      id: 'aria-modal',
      title: 'A modal dialog says so with aria-modal="true"',
      requires: ['open'],
      run(context) {
        const dialog = shared(context).dialog as HTMLElement;
        if (dialog.getAttribute('aria-modal') !== 'true' && !(dialog instanceof HTMLDialogElement)) {
          context.fail(`needs aria-modal="true", which tells screen readers the page behind it is inert (${source}).`, dialog);
        }
      },
    },
    {
      id: 'references',
      title: 'Every id reference resolves',
      requires: ['open'],
      run(context) {
        const { dialog, trigger } = shared(context);
        for (const scope of [dialog, trigger]) {
          if (!scope) continue;
          for (const { el, attribute, id } of danglingReferences(scope)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
        }
      },
    },
    {
      id: 'focus-inside',
      title: 'Opening moves focus into the dialog',
      requires: ['open'],
      run(context) {
        const dialog = shared(context).dialog as HTMLElement;
        if (!dialog.contains(context.doc.activeElement)) {
          context.fail(`is open, but focus is on ${describe(context.doc.activeElement)}; opening a dialog moves focus into it (${source}).`, dialog);
        }
      },
    },
    {
      id: 'page-inert',
      title: 'The page behind the dialog is inert',
      requires: ['open'],
      run(context) {
        const { dialog, trigger } = shared(context);
        if (dialog && !pageInert(dialog, trigger)) {
          context.fail(`the page behind the dialog is still usable; make it inert (or aria-hidden) while the dialog is open (${source}).`, trigger ?? dialog);
        }
      },
    },
    {
      id: 'tab-wraps',
      title: 'Tab and Shift+Tab move through the dialog and wrap at its ends',
      requires: ['focus-inside'],
      async run(context) {
        const dialog = shared(context).dialog as HTMLElement;
        const stops = tabbables(dialog).length;
        for (const key of ['Tab', 'Shift+Tab']) {
          const from = context.doc.activeElement;
          let moved = false;
          for (let press = 0; press <= stops; press++) {
            await context.press(key);
            if (!dialog.contains(context.doc.activeElement)) {
              return context.fail(`${key} moved focus out of the dialog, to ${describe(context.doc.activeElement)}; it wraps inside (${source}).`, dialog);
            }
            if (context.doc.activeElement !== from) moved = true;
          }
          if (!moved && stops > 1) context.fail(`${key} kept focus on ${describe(from)}; it moves through the dialog's ${stops} tab stops (${source}).`, dialog);
        }
      },
    },
    {
      id: 'escape-closes',
      title: 'Escape closes the dialog and returns focus to the trigger',
      requires: ['open'],
      async run(context) {
        const { dialog, trigger } = shared(context);
        if (!dialog) return;
        if (!dialog.contains(context.doc.activeElement)) {
          const first = tabbables(dialog)[0] ?? dialog;
          await context.step(() => first.focus());
        }
        await context.press('Escape');
        const again = (dialog.id && context.doc.getElementById(dialog.id)) || dialog;
        if (isShown(again)) return context.fail(`Escape should close the dialog; an exit may run, but its state must read closing (${source}).`, dialog);
        if (trigger && context.doc.activeElement !== trigger) {
          context.fail(`focus should return to the trigger when the dialog closes, but went to ${describe(context.doc.activeElement)} (${source}).`, trigger);
        }
        if (trigger && isInert(trigger)) context.fail('the trigger is still inert after the dialog closed.', trigger);
      },
    },
  ];
}

/** Finds the dialog and its trigger for `role`. */
export function locateModal(context: RuleContext, role: 'dialog' | 'alertdialog'): HTMLElement | null {
  const state = shared(context);
  state.dialog = findDialog(context, role);
  state.trigger = findTrigger(context, state.dialog);
  return state.dialog;
}

export const pattern: PatternDefinition = {
  name: 'dialog',
  locate: (context) => locateModal(context, 'dialog'),
  rules: modalRules('dialog'),
};
