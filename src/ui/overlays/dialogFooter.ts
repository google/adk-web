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

// The dialog footer rule, read from a rendered dialog: what the source census in
// `dialogs/__tests__/dialogActions.test.ts` cannot see (actions built at run time, a variant a prop picks).

/** The kit variants a dialog footer may use, by role. */
const DISMISS = new Set(['on-surface']);
const CONFIRM = new Set(['tonal-dialog', 'tonal-kit', 'destructive']);

export interface FooterButton {
  variant: string | null;
  label: string;
  /** Whether it is the kit's 36px size (`ui-small`): its class in jsdom, its height in a browser. */
  small: boolean;
}

/**
 * The buttons of a dialog's footer (the last `<footer>` in the panel), in order. A section's inline delete at the footer's
 * start (its trash, and Confirm and Back out while armed) is that control's
 * own owner and rule, not one of the dialog's actions, so it is not read here; every other button is.
 */
export function footerButtons(panel: Element): FooterButton[] {
  const footer = [...panel.querySelectorAll('footer')].at(-1);
  if (!footer) return [];
  return [...footer.querySelectorAll<HTMLElement>('button, a[data-variant]')].filter((button) => !button.closest('[data-inline-delete]')).map((button) => {
    const height = button.getBoundingClientRect().height;
    return {
      variant: button.getAttribute('data-variant'),
      label: (button.textContent ?? '').trim(),
      small: height > 0 ? Math.round(height) === 36 : button.classList.contains('h-[36px]'),
    };
  });
}

/**
 * The words that open a confirm which destroys: its button takes the error fill. Read from the rendered
 * label, so a destructive confirm a developer turns tonal fails wherever it is built.
 */
export const DESTRUCTIVE_CONFIRM = /^(Delete|Remove|Revoke|Discard|Uninstall|Disconnect|Erase)\b/i;

/**
 * Why a rendered dialog footer breaks the rule, one line per fault; empty when it holds. Kit Buttons only, all 36px, a
 * text dismiss first and the confirm last (tonal, or the error fill when it destroys), a lone action tonal. A confirm
 * that destroys (an alert dialog's, or one labeled Delete, Remove, Revoke...) is filled with the error role.
 */
export function dialogFooterFaults(panel: Element): string[] {
  const buttons = footerButtons(panel);
  const faults: string[] = [];
  const confirm = buttons.at(-1);
  if (confirm && (buttons.length > 1 || confirm.variant !== 'on-surface')) {
    const destroys = DESTRUCTIVE_CONFIRM.test(confirm.label) || (panel.getAttribute('role') === 'alertdialog' && buttons.length > 1);
    if (destroys && confirm.variant !== 'destructive') faults.push(`"${confirm.label}" destroys but is not the destructive fill`);
  }
  buttons.forEach((b, i) => {
    if (!b.variant) faults.push(`"${b.label}" is not a kit Button`);
    else if (!DISMISS.has(b.variant) && !CONFIRM.has(b.variant)) faults.push(`"${b.label}" uses variant ${b.variant}`);
    if (!b.small) faults.push(`"${b.label}" is not 36px`);
    const last = i === buttons.length - 1;
    if (b.variant && CONFIRM.has(b.variant) && !last) faults.push(`"${b.label}" is a confirm before the end of the footer`);
    if (b.variant && DISMISS.has(b.variant) && last && buttons.length > 1) faults.push(`"${b.label}" is a dismiss at the end of the footer`);
  });
  if (buttons.length === 1 && buttons[0].variant && !CONFIRM.has(buttons[0].variant)) faults.push(`a lone "${buttons[0].label}" is not tonal`);
  return faults;
}
