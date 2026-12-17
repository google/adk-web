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

// Keyboard shortcuts as assistive technology reads them: every `aria-keyshortcuts` value well formed, each shortcut
// on one control only, the control named and shown, and a visible hint that names the same keys. Sources: WAI-ARIA
// 1.2 `aria-keyshortcuts`, and the APG "Developing a Keyboard Interface" section on keyboard shortcuts.

import { ariaKeyshortcuts } from '../../core/platform/shortcuts.ts';
import { accessibleName, isShown } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS']);

interface ShortcutShared {
  elements: HTMLElement[];
}

const shared = (context: RuleContext) => context.shared as unknown as ShortcutShared;
const valueOf = (el: Element) => (el.getAttribute('aria-keyshortcuts') ?? '').trim();
const alternatives = (el: Element) => valueOf(el).split(/\s+/).filter(Boolean);

/** A shortcut's keys in a fixed order, so `Shift+Control+K` and `Control+Shift+K` count as one. */
const canonical = (shortcut: string) => {
  const keys = shortcut.split('+');
  const key = keys.filter((k) => !MODIFIERS.has(k)).join('+');
  const modifiers = keys.filter((k) => MODIFIERS.has(k)).sort();
  return [...modifiers, key].join('+').toLowerCase();
};

/** Why a shortcut is malformed, or null: modifiers first, then exactly one key, no literal plus or space. */
function problemOf(shortcut: string): string | null {
  const keys = shortcut.split('+');
  if (keys.some((key) => key === '')) return `"${shortcut}" has an empty key; write the plus key as "Plus"`;
  const nonModifiers = keys.filter((key) => !MODIFIERS.has(key));
  if (nonModifiers.length !== 1) return `"${shortcut}" needs exactly one non-modifier key, found ${nonModifiers.length}`;
  if (MODIFIERS.has(keys[keys.length - 1]!)) return `"${shortcut}" must end with its non-modifier key`;
  return null;
}

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'Some control declares its shortcut',
    run(context) {
      if (!shared(context).elements.length) context.fail('no element carries aria-keyshortcuts (WAI-ARIA 1.2 aria-keyshortcuts).', context.root);
    },
  },
  {
    id: 'syntax',
    title: 'Each value lists shortcuts of modifiers then one key, split by spaces',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).elements) {
        const problem = alternatives(el).map(problemOf).find(Boolean);
        if (problem) context.fail(`${problem} (WAI-ARIA 1.2 aria-keyshortcuts).`, el);
      }
    },
  },
  {
    id: 'named',
    title: 'A control with a shortcut has a name and is shown',
    requires: ['present'],
    run(context) {
      for (const el of shared(context).elements) {
        if (!accessibleName(el)) context.fail('a control with aria-keyshortcuts needs an accessible name (WAI-ARIA 1.2).', el);
        if (!isShown(el)) context.fail('aria-keyshortcuts sits on a hidden element; put it on the control that runs the action (APG keyboard shortcuts).', el);
      }
    },
  },
  {
    id: 'unique',
    title: 'Each shortcut belongs to one control',
    requires: ['present'],
    run(context) {
      const seen = new Map<string, HTMLElement>();
      for (const el of shared(context).elements) {
        for (const shortcut of alternatives(el).filter((one) => !problemOf(one))) {
          const key = canonical(shortcut);
          const owner = seen.get(key);
          if (owner && owner !== el) context.fail(`"${shortcut}" is also declared on another control; one shortcut runs one action (APG keyboard shortcuts).`, el);
          else seen.set(key, el);
        }
      }
    },
  },
  {
    id: 'hint-agrees',
    title: 'A visible hint names the same keys as aria-keyshortcuts',
    requires: ['syntax'],
    run(context) {
      let checked = 0;
      for (const el of shared(context).elements) {
        const hint = el.querySelector<HTMLElement>('[data-keys]');
        const keys = hint?.getAttribute('data-keys');
        if (!keys) continue;
        checked++;
        const apple = /[⌘⌥⌃⇧]/.test(hint?.textContent ?? '') || valueOf(el).includes('Meta');
        if (ariaKeyshortcuts(keys, apple) !== valueOf(el)) {
          context.fail(`the hint shows "${keys}" but aria-keyshortcuts says "${valueOf(el)}" (APG keyboard shortcuts).`, el);
        }
      }
      if (!checked) context.skip('no hint with data-keys to compare');
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'keyshortcuts',
  locate(context) {
    const scope = context.root;
    const elements = [...scope.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')];
    if (scope instanceof HTMLElement && scope.hasAttribute('aria-keyshortcuts')) elements.unshift(scope);
    shared(context).elements = elements;
    return null;
  },
  rules,
};
