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

// The WAI-ARIA accordion pattern (https://www.w3.org/WAI/ARIA/apg/patterns/accordion/): header buttons, each the only
// element inside a heading, with aria-expanded and aria-controls naming the panel; a region panel is labelled by its
// header; Enter and Space toggle, focus stays on the header; a header whose panel can't collapse is aria-disabled.

import { accessibleName, describe, isDisabled, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';
import { checkDisabledToggle, checkKeyToggles, checkPanelFollows, checkToggleBasics, expandedOf, panelOf, togglesIn } from './disclosure.ts';

interface AccordionShared {
  headers: HTMLElement[];
}

const shared = (context: RuleContext) => context.shared as unknown as AccordionShared;

const headingOf = (el: Element) => el.closest('h1, h2, h3, h4, h5, h6, [role="heading"]');

/** A collapsed enabled header (Enter can always expand it), else any enabled header. */
const target = (context: RuleContext) => {
  const headers = shared(context).headers;
  return headers.find((el) => expandedOf(el) === 'false' && !isDisabled(el)) ?? headers.find((el) => !isDisabled(el));
};

const rules: PatternRule[] = [
  {
    id: 'headers',
    title: 'Header buttons show and hide panels',
    run(context) {
      if (!shared(context).headers.length) context.fail('has no header button with aria-expanded, so it is not an accordion (APG accordion).', context.root);
    },
  },
  {
    id: 'in-heading',
    title: 'Each header button is the only element inside a heading',
    requires: ['headers'],
    run(context) {
      for (const button of shared(context).headers) {
        const heading = headingOf(button);
        if (!heading || !context.root.contains(heading)) {
          context.fail('sits in no heading; wrap each header button in an h1 to h6, or role="heading" with aria-level (APG accordion).', button);
          continue;
        }
        if (heading.getAttribute('role') === 'heading' && !heading.hasAttribute('aria-level')) context.fail('is a heading without aria-level (APG accordion).', heading);
        const others = [...heading.querySelectorAll('button, a[href], input, select, textarea, [tabindex], [role="button"]')].filter((el) => el !== button && !button.contains(el));
        if (others.length) context.fail(`the header button should be the only element inside its heading; it also holds ${describe(others[0])} (APG accordion).`, heading);
      }
    },
  },
  {
    id: 'role',
    title: 'Each header is a button with a name',
    requires: ['headers'],
    run(context) {
      for (const button of shared(context).headers) {
        if (roleOf(button) !== 'button') context.fail('an accordion header is a button (APG accordion).', button);
        if (!accessibleName(button)) context.fail('the header button needs a name (APG accordion).', button);
      }
    },
  },
  {
    id: 'expanded',
    title: 'aria-expanded is "true" or "false"',
    requires: ['headers'],
    run(context) {
      checkToggleBasics(context, shared(context).headers, 'accordion');
    },
  },
  {
    id: 'controls',
    title: 'Each header names its panel with aria-controls',
    requires: ['headers'],
    run(context) {
      for (const button of shared(context).headers) {
        if (!panelOf(button)) context.fail('names no panel in the page; give it aria-controls with the panel id (APG accordion).', button);
      }
    },
  },
  {
    id: 'region-label',
    title: 'A region panel is labelled by its header',
    requires: ['controls'],
    run(context) {
      for (const button of shared(context).headers) {
        const panel = panelOf(button);
        if (!panel || roleOf(panel) !== 'region') continue;
        const labelledby = panel.getAttribute('aria-labelledby')?.split(/\s+/) ?? [];
        if (!button.id || !labelledby.includes(button.id)) context.fail('is a region that is not labelled by its header button; set aria-labelledby to the header id (APG accordion).', panel);
      }
    },
  },
  {
    id: 'panel-follows',
    title: 'Each panel is shown exactly when its header says expanded',
    requires: ['headers'],
    run(context) {
      for (const button of shared(context).headers) checkPanelFollows(context, button, 'accordion');
    },
  },
  {
    id: 'enter-toggles',
    title: 'Enter toggles a section and focus stays on its header',
    requires: ['expanded'],
    async run(context) {
      const button = target(context);
      if (!button) return context.skip('needs an enabled header');
      await checkKeyToggles(context, button, shared(context).headers, 'Enter', 'accordion');
    },
  },
  {
    id: 'space-toggles',
    title: 'Space toggles a section and focus stays on its header',
    requires: ['expanded'],
    async run(context) {
      const button = target(context);
      if (!button) return context.skip('needs an enabled header');
      await checkKeyToggles(context, button, shared(context).headers, ' ', 'accordion');
    },
  },
  {
    id: 'disabled-header',
    title: 'An aria-disabled header keeps its state',
    requires: ['expanded'],
    async run(context) {
      await checkDisabledToggle(context, shared(context).headers, 'accordion');
    },
  },
];

export const pattern: PatternDefinition = {
  name: 'accordion',
  locate(context) {
    shared(context).headers = togglesIn(context.root).filter((el) => el !== context.root);
    return context.root;
  },
  rules,
};
