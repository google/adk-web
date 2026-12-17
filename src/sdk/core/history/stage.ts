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

// Trying changes on the page and taking them back: an agent's suggestion shown on the real controls while a person
// looks at it, then kept or reverted. The values go on through the agent bridge like any agent step, so a destructive
// control still waits for a person, and `revert` puts back what each control had.

import type { Agent, AgentComponent } from '../agent/agent.ts';
import { wordsOf } from '../agent/controls.ts';
import { elementOf } from '../observe/observe.ts';
import { REDACTED, refOf } from '../observe/registry.ts';

/** One value to put on a control: its ref or label, the key (`value` by default, or a toggle's state) and the value. */
export interface StagedChange {
  ref: string;
  key?: 'value' | 'selected' | 'checked' | 'pressed' | 'expanded';
  value: unknown;
}

/** A change that went on, with the value it replaced. */
export interface AppliedChange {
  ref: string;
  label: string;
  key: NonNullable<StagedChange['key']>;
  before: unknown;
  value: unknown;
  /** For a choice in a single-select group (an option, tab or radio): the one that was chosen before, which revert presses. */
  restoreRef?: string;
}

export interface Staged {
  /** The changes that went on, in order. */
  applied: readonly AppliedChange[];
  /** The changes that did not, with why. */
  skipped: readonly (StagedChange & { error: string })[];
  /** Puts back what each control had, last first, and resolves with the ones it could not (a private value). Runs once. */
  revert(): Promise<AppliedChange[]>;
  /** Keeps the changes: `revert` does nothing after. */
  keep(): void;
  /** `staged` until `keep` or `revert`. */
  status(): 'staged' | 'kept' | 'reverted';
}

const ONE_OF = '[role="listbox"]:not([aria-multiselectable="true"]), [role="tablist"], [role="radiogroup"], [role="menu"], [role="menubar"]';
const CHOSEN = '[aria-selected="true"], [aria-checked="true"]';

// The control chosen now in the single-select group around a choice, which pressing another one replaces.
function chosenBefore(ref: string): string | undefined {
  const el = elementOf(ref);
  const group = el?.closest(ONE_OF);
  if (!el || !group) return undefined;
  const role = el.getAttribute('role');
  if (role !== 'option' && role !== 'tab' && role !== 'radio' && role !== 'menuitemradio') return undefined;
  const chosen = [...group.querySelectorAll(CHOSEN)].find((node) => node !== el && node.getAttribute('role') === role);
  return chosen ? refOf(chosen) : undefined;
}

const stateOf = (component: AgentComponent | undefined, key: NonNullable<StagedChange['key']>) =>
  component ? (component as unknown as Record<string, unknown>)[key] : undefined;

/**
 * Puts values on the page's controls through the agent bridge, as the agent, and returns how to keep or take them
 * back. `value` goes on with `setValue`; a toggle key (`selected`, `checked`, `pressed`, `expanded`) with a press when
 * the control's state differs. Changes that can't run are skipped, with why.
 *
 * ```ts
 * const staged = await stageChanges(agent, [{ ref: 'Display name', value: 'Billing agent' }, { ref: 'Team', key: 'selected', value: true }]);
 * // a person looks, then:
 * await staged.revert(); // or staged.keep()
 * ```
 */
export async function stageChanges(agent: Agent, changes: readonly StagedChange[]): Promise<Staged> {
  const find = (ref: string): AgentComponent | undefined => {
    const shown = agent.snapshot();
    const needle = wordsOf(ref);
    return shown.find((c) => c.ref === ref) ?? shown.find((c) => wordsOf(c.label) === needle);
  };
  const applied: AppliedChange[] = [];
  const skipped: (StagedChange & { error: string })[] = [];
  for (const change of changes) {
    const key = change.key ?? 'value';
    const component = find(change.ref);
    if (!component) {
      skipped.push({ ...change, error: `No control is named "${change.ref}".` });
      continue;
    }
    const before = stateOf(component, key);
    if (key === 'value') {
      if (!component.actions.includes('setValue')) {
        skipped.push({ ...change, error: `${component.label} takes no value.` });
        continue;
      }
      const result = await agent.act({ steps: [{ ref: component.ref, action: 'setValue', args: [change.value] }] });
      if (!result.ok) skipped.push({ ...change, error: result.error ?? 'Failed.' });
      else applied.push({ ref: component.ref, label: component.label, key, before, value: change.value });
      continue;
    }
    if (before === change.value) continue;
    if (!component.actions.includes('press')) {
      skipped.push({ ...change, error: `${component.label} can't be pressed now.` });
      continue;
    }
    const restoreRef = chosenBefore(component.ref);
    const result = await agent.act({ steps: [{ ref: component.ref, action: 'press' }] });
    if (!result.ok) skipped.push({ ...change, error: result.error ?? 'Failed.' });
    else applied.push({ ref: component.ref, label: component.label, key, before, value: change.value, ...(restoreRef ? { restoreRef } : {}) });
  }

  let status: 'staged' | 'kept' | 'reverted' = 'staged';
  return {
    applied,
    skipped,
    status: () => status,
    keep() {
      if (status === 'staged') status = 'kept';
    },
    async revert() {
      if (status !== 'staged') return [];
      status = 'reverted';
      const failed: AppliedChange[] = [];
      for (const change of [...applied].reverse()) {
        // A private value's before reads "[redacted]", which would land in the field.
        if (change.before === REDACTED) {
          failed.push(change);
          continue;
        }
        if (change.key === 'value') {
          const result = await agent.act({ steps: [{ ref: change.ref, action: 'setValue', args: [change.before ?? ''] }] });
          if (!result.ok) failed.push(change);
          continue;
        }
        const now = stateOf(find(change.ref), change.key);
        if (now === change.before || (now === undefined && !change.before)) continue;
        // In a single-select group, pressing the chosen one again changes nothing: press the one chosen before.
        const result = await agent.act({ steps: [{ ref: change.restoreRef ?? change.ref, action: 'press' }] });
        if (!result.ok) failed.push(change);
      }
      return failed;
    },
  };
}
