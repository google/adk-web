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

// The WAI-ARIA checkbox pattern (https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/): every checkbox in the root has
// a name and a state ("true", "false" or "mixed"), takes focus, and Space changes it (a mixed checkbox may take three
// presses to come back). A native checkbox's `aria-checked` must agree with its own state, and a group of
// checkboxes has a name. Shares its control rules with `switch.ts`.

import { labelOf } from '../../core/focus/typeahead.ts';
import type { PatternDefinition, PatternRule } from '../engine.ts';
import { controlRules, controlsOf, locateControls } from './switch.ts';

const GROUP_SELECTOR = '[role="group"], fieldset';

/** A group's own name: `aria-labelledby` text or `aria-label`, never the text of the checkboxes inside it. */
function groupNameOf(group: Element): string {
  const ids = group.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
  const labelled = ids
    .map((id) => group.ownerDocument.getElementById(id))
    .filter((node): node is HTMLElement => !!node)
    .map((node) => labelOf(node))
    .join(' ')
    .trim();
  return labelled || group.getAttribute('aria-label')?.trim() || '';
}

const nativeAgrees: PatternRule = {
  id: 'native-state',
  title: "A native checkbox's aria-checked agrees with its own state",
  requires: ['present'],
  run(context) {
    for (const el of controlsOf(context.root, 'checkbox')) {
      if (!(el instanceof HTMLInputElement) || !el.hasAttribute('aria-checked')) continue;
      const own = el.indeterminate ? 'mixed' : String(el.checked);
      const aria = el.getAttribute('aria-checked');
      if (aria !== own) {
        context.fail(`aria-checked="${aria}" disagrees with the checkbox's own state "${own}"; set indeterminate instead, or drop aria-checked (ARIA in HTML).`, el);
      }
    }
  },
};

const groupName: PatternRule = {
  id: 'group-name',
  title: 'A group of checkboxes has a name',
  requires: ['present'],
  run(context) {
    const boxes = controlsOf(context.root, 'checkbox');
    const groups = new Set(boxes.map((box) => box.closest(GROUP_SELECTOR)).filter((group): group is Element => !!group));
    if (!groups.size) return context.skip('no role="group" or fieldset around the checkboxes.');
    for (const group of groups) {
      const legend = group.localName === 'fieldset' ? group.querySelector(':scope > legend')?.textContent?.trim() : '';
      if (!groupNameOf(group) && !legend) {
        context.fail('a group of checkboxes needs aria-labelledby (its visible label), aria-label or a <legend> (APG checkbox).', group);
      }
    }
  },
};

export const pattern: PatternDefinition = {
  name: 'checkbox',
  locate: locateControls('checkbox'),
  rules: [...controlRules('checkbox', ['true', 'false', 'mixed'], 3), nativeAgrees, groupName],
};
