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

// The WAI-ARIA radio group pattern: a named radiogroup of radios with aria-checked, one checked at most, one Tab stop on
// the checked radio, Space checks, and every arrow moves and checks (Down and the inline end forward), wrapping.

import { isRTL } from '../../core/kernel/env.ts';
import { describe, isDisabled, isShown } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { compositeRules, compositeShared, enter, findContainer, reachable, returnTo, tabStopsOf } from './toolbar.ts';

const shared = compositeShared;
const isNative = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'radio';
const radiosOf = (group: HTMLElement) =>
  [...group.querySelectorAll<HTMLElement>('[role="radio"], input[type="radio"]')].filter((el) => el.closest('[role="radiogroup"]') === group && isShown(el));
const isChecked = (el: Element) => (isNative(el) ? el.checked : el.getAttribute('aria-checked') === 'true');
const allNative = (context: RuleContext) => {
  const radios = shared(context).items();
  return radios.length > 0 && radios.every(isNative);
};
/** A synthetic key moves no native radio; a browser does. Arrow rules on native radios run in a real browser only. */
const syntheticOnly = (context: RuleContext) => allNative(context) && /jsdom/i.test(context.doc.defaultView?.navigator.userAgent ?? '');
const keysOf = (context: RuleContext) => {
  const rtl = isRTL(shared(context).container);
  return { next: 'ArrowDown', previous: 'ArrowUp', inlineNext: rtl ? 'ArrowLeft' : 'ArrowRight', inlinePrevious: rtl ? 'ArrowRight' : 'ArrowLeft' };
};
const readOnly = (context: RuleContext) => shared(context).container?.getAttribute('aria-readonly') === 'true';

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A radio group is present',
    run(context) {
      if (!shared(context).container) context.fail('has no element with role radiogroup (APG radio group).', context.root);
    },
  },
  {
    id: 'items',
    title: 'Radios have role radio and aria-checked, one checked at most',
    requires: ['present'],
    run(context) {
      const group = shared(context).container as HTMLElement;
      const radios = shared(context).items();
      if (!radios.length) return context.fail('owns no radio; a radiogroup holds elements with role radio (APG radio group).', group);
      for (const radio of radios) {
        if (!isNative(radio) && !['true', 'false'].includes(radio.getAttribute('aria-checked') ?? '')) {
          context.fail('a radio needs aria-checked "true" or "false" (APG radio group).', radio);
        }
      }
      const checked = radios.filter(isChecked);
      if (checked.length > 1) context.fail(`${checked.length} radios are checked; one is checked at most (APG radio group).`, checked[1]);
    },
  },
  {
    id: 'stop-on-checked',
    title: 'The Tab stop is the checked radio',
    requires: ['items'],
    run(context) {
      if (allNative(context)) return context.pass('native radios: the browser keeps one stop per name');
      const radios = shared(context).items();
      const checked = radios.find(isChecked);
      const stop = tabStopsOf(radios)[0];
      if (checked && stop && stop !== checked && !isDisabled(checked)) {
        context.fail(`Tab reaches ${describe(stop)}, but the checked radio, ${describe(checked)}, should hold the stop (APG radio group).`, stop);
      }
    },
  },
  ...compositeRules({
    noun: 'radio',
    source: 'APG radio group',
    nameRequired: () => true,
    keys: keysOf,
    wraps: true,
    homeEnd: false,
  }).map((rule) =>
    rule.id === 'one-tab-stop'
      ? { ...rule, run: (context: RuleContext) => (allNative(context) ? context.pass('native radios: the browser keeps one stop per name') : rule.run(context)) }
      : ['arrow-keys', 'wraps'].includes(rule.id)
        ? { ...rule, run: (context: RuleContext) => (syntheticOnly(context) ? context.skip('native radios move only in a real browser') : rule.run(context)) }
        : rule,
  ),
  {
    id: 'inline-arrows',
    title: 'Right and Left move too, swapped in right-to-left text',
    requires: ['arrow-keys'],
    async run(context) {
      if (syntheticOnly(context)) return context.skip('native radios move only in a real browser');
      const start = await enter(context);
      const list = reachable(shared(context).items());
      if (!start || list.length < 2) return context.skip('needs two radios');
      const keys = keysOf(context);
      const at = list.indexOf(start);
      await context.press(keys.inlineNext);
      const expected = list[(at + 1) % list.length];
      if (context.doc.activeElement !== expected) {
        context.fail(`${keys.inlineNext} from ${describe(start)} went to ${describe(context.doc.activeElement)}, not the next radio (APG radio group).`, start);
      }
      await context.press(keys.inlinePrevious);
      if (context.doc.activeElement !== start) context.fail(`${keys.inlinePrevious} did not return to ${describe(start)} (APG radio group).`, start);
    },
  },
  {
    id: 'arrows-check',
    title: 'An arrow checks the radio it moves to, unless the group is read-only',
    requires: ['arrow-keys'],
    async run(context) {
      if (syntheticOnly(context)) return context.skip('native radios move only in a real browser');
      const start = await enter(context);
      const list = reachable(shared(context).items());
      if (!start || list.length < 2) return context.skip('needs two radios');
      const keys = keysOf(context);
      const before = list.find(isChecked) ?? null;
      await context.press(keys.next);
      const radio = context.doc.activeElement as HTMLElement | null;
      if (radio && list.includes(radio) && !isDisabled(radio)) {
        if (readOnly(context) && isChecked(radio) && radio !== before) context.fail('an arrow checked a radio in a group with aria-readonly="true" (ARIA).', radio);
        if (!readOnly(context) && !isChecked(radio)) context.fail(`${keys.next} should check the radio it moves to (APG radio group).`, radio);
      }
      await returnTo(context, start, keys);
    },
  },
  {
    id: 'space-checks',
    title: 'Space checks the focused radio',
    requires: ['items'],
    async run(context) {
      if (readOnly(context)) return context.skip('a read-only group keeps its value');
      const start = await enter(context);
      if (!start) return context.skip('needs a radio that can take focus');
      if (isChecked(start) || isDisabled(start)) return context.pass('the focused radio is already checked');
      await context.press(' ');
      if (!isChecked(start)) context.fail('Space should check the focused radio (APG radio group).', start);
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'radio-group',
  locate(context) {
    const group = findContainer(context, 'radiogroup');
    const state = shared(context);
    state.container = group;
    state.items = () => (group ? radiosOf(group) : []);
    return group;
  },
  rules,
};
