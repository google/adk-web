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

// What the agent bridge reads from a page: every control inside an SDK mark (`data-sdk-part`, `data-sdk-pattern`), its
// name, state and the actions it takes now, and whether a person must approve a step on it. Reads the DOM only.

import { SDK_AGENT_DESTRUCTIVE_WORDS } from '../../../copy/sdkHistory.ts';
import { isCssHidden, isInertOrHidden } from '../kernel/dom.ts';
import { REDACTED, isAgentHidden, isSecretElement, nameOf, refOf, rowOf } from '../observe/registry.ts';

/** One control as an agent sees it: what `snapshot` lists and a step's `ref` names. */
export interface AgentComponent {
  /** What a step's `ref` takes. Stable while the control stays on the page. */
  ref: string;
  /** The control's part (`listbox-option`), else its role or tag. */
  component: string;
  /** The SDK pattern around it (`table`, `panel`), when there is one. */
  pattern?: string;
  /** Its accessible name. */
  label: string;
  /** Other text on its row, like the agent name beside a row's menu. */
  row?: string;
  selected?: boolean;
  checked?: boolean | 'mixed';
  expanded?: boolean;
  pressed?: boolean;
  /** A field's value; `"[redacted]"` for a private one. */
  value?: string;
  disabled?: boolean;
  /** The actions it takes now: `press`, `setValue`. None while disabled. */
  actions: string[];
  /** What a step on it does, when a person must approve that step first. */
  confirm?: string;
}

/** A control with its element, for the bridge itself. */
export interface Control extends AgentComponent {
  el: HTMLElement;
  destructive: boolean;
}

export interface ControlRules {
  /**
   * Whether a control is destructive, so a step on it waits for a person. Return `undefined` to keep the default: a
   * `data-agent-confirm` mark, a `data-sdk-destructive` mark, the kit's error ink (`bg-ui-error`, `text-ui-error`) or a
   * destructive word in its name. A `data-agent-confirm` mark always counts, whatever this returns.
   */
  destructive?: (control: AgentComponent, el: HTMLElement) => boolean | undefined;
  /** Words that mark a destructive control by name. Defaults to the copy file's list. */
  words?: readonly string[];
}

const MARKED = '[data-sdk-part], [data-sdk-pattern]';
const INTERACTIVE = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="treeitem"]',
  '[role="slider"]',
  '[role="combobox"]',
].join(', ');

/** Folds text for matching: lower case, accents off, words split on anything that isn't a letter or digit. */
export const wordsOf = (text: string): string =>
  ` ${text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

const bool = (value: string | null): boolean | undefined => (value === 'true' ? true : value === 'false' ? false : undefined);

const isField = (el: Element) =>
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  el.getAttribute('contenteditable') === 'true' ||
  (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'range', 'file'].includes(el.type));

const isDisabled = (el: Element) => (el as HTMLButtonElement).disabled === true || !!el.closest('[aria-disabled="true"], fieldset[disabled]');

/** Whether a person sees the control: not inert, hidden, `aria-hidden` or hidden by CSS. */
export const isShownControl = (el: Element): boolean => !isInertOrHidden(el) && !isCssHidden(el);

/** What `data-agent-confirm` on the control or around it says, when present (the mark wins every rule). */
export const confirmMarkOf = (el: Element): string | undefined => {
  const text = el.closest('[data-agent-confirm]')?.getAttribute('data-agent-confirm');
  return text == null ? undefined : text.trim().slice(0, 200);
};

const ERROR_INK = /(^|\s)(bg-ui-error|text-ui-error)(\s|$)/;

function isDestructive(component: AgentComponent, el: HTMLElement, rules: ControlRules): boolean {
  if (confirmMarkOf(el) !== undefined) return true;
  const decided = rules.destructive?.(component, el);
  if (decided !== undefined) return decided;
  if (el.closest('[data-sdk-destructive]')) return true;
  if (ERROR_INK.test(el.getAttribute('class') ?? '')) return true;
  const name = wordsOf(component.label);
  return (rules.words ?? SDK_AGENT_DESTRUCTIVE_WORDS).some((word) => name.includes(wordsOf(word)));
}

/** One control as the bridge reads it now. */
export function readControl(el: HTMLElement, rules: ControlRules = {}): Control {
  const component: AgentComponent = {
    ref: refOf(el),
    component: el.getAttribute('data-sdk-part') ?? el.getAttribute('role') ?? el.localName,
    label: nameOf(el),
    actions: [],
  };
  const pattern = el.closest('[data-sdk-pattern]')?.getAttribute('data-sdk-pattern');
  if (pattern) component.pattern = pattern;
  const row = rowOf(el);
  if (row) component.row = row;
  const selected = bool(el.getAttribute('aria-selected'));
  if (selected !== undefined) component.selected = selected;
  const ariaChecked = el.getAttribute('aria-checked');
  if (ariaChecked === 'mixed') component.checked = 'mixed';
  else if (ariaChecked !== null) component.checked = ariaChecked === 'true';
  else if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) component.checked = el.checked;
  const expanded = bool(el.getAttribute('aria-expanded'));
  if (expanded !== undefined) component.expanded = expanded;
  const pressed = bool(el.getAttribute('aria-pressed'));
  if (pressed !== undefined) component.pressed = pressed;
  const field = isField(el);
  if (field) {
    const raw = el.getAttribute('contenteditable') === 'true' ? (el.textContent ?? '') : (el as HTMLInputElement).value;
    component.value = isSecretElement(el) ? REDACTED : raw;
  } else if (el.getAttribute('role') === 'slider') {
    component.value = el.getAttribute('aria-valuetext') ?? el.getAttribute('aria-valuenow') ?? undefined;
  }
  const disabled = isDisabled(el);
  if (disabled) component.disabled = true;
  else component.actions = field ? ['setValue'] : ['press'];
  const destructive = isDestructive(component, el, rules);
  return { ...component, el, destructive };
}

/** Every control a person sees inside an SDK mark under `root`, outside `data-agent-hidden`, in page order. */
export function scanControls(root: ParentNode, rules: ControlRules = {}): Control[] {
  const found: Control[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(INTERACTIVE)) {
    if (!el.closest(MARKED) || isAgentHidden(el) || !isShownControl(el)) continue;
    found.push(readControl(el, rules));
  }
  return found;
}

/** The public view of a control: no element, no internal flags. */
export function publicOf(control: Control, confirm?: string): AgentComponent {
  const { el: _el, destructive: _destructive, ...rest } = control;
  void _el;
  void _destructive;
  return confirm ? { ...rest, confirm } : rest;
}
