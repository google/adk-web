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

// The WAI-ARIA switch pattern (https://www.w3.org/WAI/ARIA/apg/patterns/switch/): every switch in the root has a
// name and an on or off state, takes focus, and Space turns it on and off again. A disabled or read-only switch keeps
// its state. Native `<input type="checkbox" switch>` counts as a switch. The control helpers here are shared with
// the checkbox rule set (`checkbox.ts`).

import { canFocus } from '../../core/kernel/dom.ts';
import { labelOf } from '../../core/focus/typeahead.ts';
import { accessibleName, danglingReferences, isShown } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

export type ControlRole = 'switch' | 'checkbox';

/** The role of a control, native checkboxes and switches included (`aria.ts` reads only explicit roles for these). */
export function controlRoleOf(el: Element): string {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  if (el instanceof HTMLInputElement && el.type === 'checkbox') return el.hasAttribute('switch') ? 'switch' : 'checkbox';
  return '';
}

/** Every shown control with `role` in the root, the root itself included. */
export function controlsOf(root: Element, role: ControlRole): HTMLElement[] {
  const candidates = [root, ...root.querySelectorAll('[role], input[type="checkbox"]')];
  return candidates.filter((el): el is HTMLElement => el instanceof HTMLElement && controlRoleOf(el) === role && isShown(el));
}

const isNative = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'checkbox';

/** The state a screen reader reads: `aria-checked`, else a native checkbox's own `checked` and `indeterminate`. */
export function checkedOf(el: Element): string {
  const aria = el.getAttribute('aria-checked');
  if (aria !== null) return aria;
  if (isNative(el)) return el.indeterminate ? 'mixed' : String(el.checked);
  return '';
}

/** The accessible name, with a native control's `<label>` and `title` too. */
export function controlNameOf(el: Element): string {
  const named = accessibleName(el);
  if (named) return named;
  if (isNative(el)) {
    const labels = [...(el.labels ?? [])].map((label) => labelOf(label)).join(' ').trim();
    if (labels) return labels;
  }
  return el.getAttribute('title')?.trim() ?? '';
}

const isDisabledControl = (el: Element) => el.getAttribute('aria-disabled') === 'true' || (el as HTMLInputElement).disabled === true || !!el.closest('fieldset:disabled');
const isReadOnly = (el: Element) => el.getAttribute('aria-readonly') === 'true';

interface ControlShared {
  controls: HTMLElement[];
}
const sharedOf = (context: RuleContext) => context.shared as unknown as ControlShared;

/** Focuses a control, presses Space and reports the state before and after. */
async function pressSpace(context: RuleContext, el: HTMLElement): Promise<{ before: string; after: string }> {
  if (context.doc.activeElement !== el) await context.step(() => el.focus());
  const before = checkedOf(el);
  await context.press(' ');
  return { before, after: checkedOf(el) };
}

/** The rules every single-state control shares, worded for its pattern. */
export function controlRules(role: ControlRole, states: readonly string[], cycle: number): PatternRule[] {
  const source = `(APG ${role})`;
  const enabled = (context: RuleContext) => sharedOf(context).controls.filter((el) => !isDisabledControl(el) && !isReadOnly(el));
  return [
    {
      id: 'present',
      title: `The root holds a ${role}`,
      run(context) {
        if (!sharedOf(context).controls.length) context.fail(`has no element with role ${role}, so it isn't a ${role} ${source}.`, context.root);
      },
    },
    {
      id: 'name',
      title: `Every ${role} has a name`,
      requires: ['present'],
      run(context) {
        for (const el of sharedOf(context).controls) {
          if (!controlNameOf(el)) context.fail(`a ${role} needs a name: a <label>, aria-labelledby or aria-label ${source}.`, el);
        }
      },
    },
    {
      id: 'state',
      title: `Every ${role} has a valid state`,
      requires: ['present'],
      run(context) {
        for (const el of sharedOf(context).controls) {
          const state = checkedOf(el);
          if (!states.includes(state)) context.fail(`aria-checked is "${state}"; a ${role} is ${states.map((s) => `"${s}"`).join(' or ')} ${source}.`, el);
        }
      },
    },
    {
      id: 'references',
      title: 'Every id reference resolves',
      requires: ['present'],
      run(context) {
        for (const el of sharedOf(context).controls) {
          for (const { attribute, id } of danglingReferences(el)) context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
        }
      },
    },
    {
      id: 'focusable',
      title: `Every enabled ${role} takes focus`,
      requires: ['present'],
      run(context) {
        for (const el of sharedOf(context).controls) {
          if (!isDisabledControl(el) && !canFocus(el)) context.fail(`a ${role} is reached with Tab: use a native control or tabindex="0" ${source}.`, el);
        }
      },
    },
    {
      id: 'space-toggles',
      title: `Space changes the state, and again changes it back`,
      requires: ['present', 'state', 'focusable'],
      async run(context) {
        const targets = enabled(context);
        if (!targets.length) return context.skip(`every ${role} is disabled or read-only.`);
        for (const el of targets) {
          const { before, after } = await pressSpace(context, el);
          if (after === before) {
            context.fail(`Space should change aria-checked from "${before}" ${source}.`, el);
            continue;
          }
          for (let presses = 1; presses < cycle && checkedOf(el) !== before; presses++) await context.press(' ');
          // A mixed checkbox may or may not come back to mixed; the APG leaves that to the page.
          if (checkedOf(el) !== before && before !== 'mixed') context.fail(`Space again should change aria-checked back to "${before}" ${source}.`, el);
        }
      },
    },
    {
      id: 'disabled-stays',
      title: `A disabled ${role} keeps its state`,
      requires: ['present'],
      async run(context) {
        const disabled = sharedOf(context).controls.filter((el) => isDisabledControl(el));
        if (!disabled.length) return context.skip(`no disabled ${role}.`);
        if (context.options.activate === false) return context.skip('activate: false leaves controls unpressed.');
        for (const el of disabled) {
          const before = checkedOf(el);
          await context.step(() => el.click());
          if (canFocus(el)) await pressSpace(context, el);
          if (checkedOf(el) !== before) context.fail(`a disabled ${role} changed from "${before}" to "${checkedOf(el)}" (ARIA: aria-disabled).`, el);
        }
      },
    },
    {
      id: 'readonly-stays',
      title: `A read-only ${role} keeps its state`,
      requires: ['present'],
      async run(context) {
        const readOnly = sharedOf(context).controls.filter((el) => isReadOnly(el) && !isDisabledControl(el));
        if (!readOnly.length) return context.skip(`no read-only ${role}.`);
        for (const el of readOnly) {
          const { before, after } = await pressSpace(context, el);
          if (after !== before) context.fail(`Space changed a read-only ${role} from "${before}" to "${after}" (ARIA: aria-readonly).`, el);
        }
      },
    },
  ];
}

/** Locates the controls of `role` for the rules. Single controls open nothing, so there is no element to watch. */
export const locateControls =
  (role: ControlRole) =>
  (context: RuleContext): Element | null => {
    sharedOf(context).controls = controlsOf(context.root, role);
    return null;
  };

export const pattern: PatternDefinition = {
  name: 'switch',
  locate: locateControls('switch'),
  rules: controlRules('switch', ['true', 'false'], 2),
};
