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

// The WAI-ARIA tabs pattern: a named tablist of tabs with aria-selected, each active tab linked to a tabpanel that it
// labels, one Tab stop on the active tab, wrapping arrows, Home and End, and activation on focus or on Enter and Space.

import { isRTL } from '../../core/kernel/env.ts';
import { describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { arrowsFor, compositeRules, compositeShared, enter, findContainer, orientationOf, reachable, returnTo, tabStopsOf } from './toolbar.ts';

const shared = compositeShared;
const tabsOf = (list: HTMLElement) =>
  [...list.querySelectorAll<HTMLElement>('[role="tab"]')].filter((el) => el.closest('[role="tablist"]') === list && isShown(el));
const isSelected = (el: Element) => el.getAttribute('aria-selected') === 'true';
const keysOf = (context: RuleContext) => {
  const list = shared(context).container as HTMLElement;
  return arrowsFor(orientationOf(list, 'horizontal'), isRTL(list));
};

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A tablist is present',
    run(context) {
      if (!shared(context).container) context.fail('has no element with role tablist (APG tabs).', context.root);
    },
  },
  {
    id: 'items',
    title: 'Tabs have role tab and aria-selected, one selected at most',
    requires: ['present'],
    run(context) {
      const list = shared(context).container as HTMLElement;
      const tabs = shared(context).items();
      if (!tabs.length) return context.fail('owns no tab; a tablist holds elements with role tab (APG tabs).', list);
      for (const tab of tabs) {
        if (!['true', 'false'].includes(tab.getAttribute('aria-selected') ?? '')) {
          context.fail('a tab needs aria-selected "true" or "false" (APG tabs).', tab);
        }
      }
      const selected = tabs.filter(isSelected);
      if (selected.length > 1) context.fail(`${selected.length} tabs are selected; one tab is active (APG tabs).`, selected[1]);
      const strays = [...list.querySelectorAll<HTMLElement>('button, a[href], [tabindex]')].filter(
        (el) => el.closest('[role="tablist"]') === list && roleOf(el) !== 'tab' && !el.closest('[role="tab"]'),
      );
      for (const stray of strays) context.fail('a focusable element in the tablist without role tab (APG tabs).', stray);
    },
  },
  {
    id: 'panels',
    title: 'The active tab controls a tabpanel that it labels',
    requires: ['items'],
    run(context) {
      const { doc } = context;
      for (const tab of shared(context).items()) {
        const ids = (tab.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean);
        const panels = ids.map((id) => doc.getElementById(id)).filter((el): el is HTMLElement => !!el);
        if (isSelected(tab) && !panels.length) context.fail('the active tab names no tabpanel with aria-controls (APG tabs).', tab);
        for (const panel of panels) {
          if (roleOf(panel) !== 'tabpanel') {
            context.fail(`aria-controls points at ${describe(panel)}, which is not a tabpanel (APG tabs).`, tab);
          } else if (!tab.id || !(panel.getAttribute('aria-labelledby') ?? '').split(/\s+/).includes(tab.id)) {
            context.fail(`the tabpanel needs aria-labelledby with its tab id, ${describe(tab)} (APG tabs).`, panel);
          }
        }
      }
    },
  },
  {
    id: 'stop-on-active',
    title: 'The Tab stop is the active tab',
    requires: ['items'],
    run(context) {
      const tabs = shared(context).items();
      const active = tabs.find(isSelected);
      const stop = tabStopsOf(tabs)[0];
      if (active && stop && stop !== active && !isDisabled(active)) {
        context.fail(`Tab reaches ${describe(stop)}, but the active tab, ${describe(active)}, should hold the stop (APG tabs).`, stop);
      }
    },
  },
  ...compositeRules({ noun: 'tab', source: 'APG tabs', nameRequired: () => true, keys: keysOf, wraps: true, homeEnd: true }),
  {
    id: 'activation',
    title: 'A tab activates when it takes focus, or on Enter and Space',
    requires: ['arrow-keys'],
    async run(context) {
      if (context.options.activate === false) return context.skip('activation turned off by the caller');
      const start = await enter(context);
      const keys = keysOf(context);
      const list = reachable(shared(context).items());
      if (!start || list.length < 2) return context.skip('needs two tabs');
      for (const key of ['Enter', ' ']) {
        await context.press(keys.next);
        const tab = context.doc.activeElement as HTMLElement | null;
        if (!tab || !list.includes(tab) || isSelected(tab) || isDisabled(tab)) continue;
        await context.press(key);
        if (!isSelected(tab)) context.fail(`${key === ' ' ? 'Space' : key} should activate the focused tab (APG tabs).`, tab);
      }
      await returnTo(context, start, keys);
      if (!isSelected(start)) await context.press('Enter');
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'tabs',
  locate(context) {
    const list = findContainer(context, 'tablist');
    const state = shared(context);
    state.container = list;
    state.items = () => (list ? tabsOf(list) : []);
    return list;
  },
  rules,
};
