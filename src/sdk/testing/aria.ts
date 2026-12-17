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

// DOM reading helpers for the checks. Browser-safe: no Node imports, no test framework.

import { isInertOrHidden } from '../core/kernel/dom.ts';
import { labelOf } from '../core/focus/typeahead.ts';

/** The explicit role, else the implicit role of the few elements the checks meet. */
export function roleOf(el: Element | null | undefined): string {
  if (!el) return '';
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  if (el.localName === 'button') return 'button';
  if (el.localName === 'a' && el.hasAttribute('href')) return 'link';
  if (el.localName === 'dialog') return 'dialog';
  return '';
}

/**
 * Whether an element is open to a person: in the page, displayed, not hidden, inert or `aria-hidden`, and not in
 * an exit (`data-state="closing"` or `closed`). A menu animating out counts as closed.
 */
export function isShown(el: Element | null | undefined): boolean {
  if (!el || !el.isConnected) return false;
  const state = el.getAttribute('data-state');
  if (state === 'closing' || state === 'closed') return false;
  if (isInertOrHidden(el)) return false;
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

/** Whether an element is disabled: `aria-disabled="true"` or a disabled form control. */
export const isDisabled = (el: Element): boolean =>
  el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled === true;

/** A short description for a report: `<button#save "Save">`. */
export function describe(el: Element | null | undefined): string {
  if (!el) return 'nothing';
  if (el === el.ownerDocument.body) return 'the page body';
  const id = el.id ? `#${el.id}` : '';
  const role = el.getAttribute('role') ? ` role=${el.getAttribute('role')}` : '';
  const part = el.getAttribute('data-sdk-part') ? ` part=${el.getAttribute('data-sdk-part')}` : '';
  const label = labelOf(el).slice(0, 40);
  return `<${el.localName}${id}${role}${part}${label ? ` "${label}"` : ''}>`;
}

/** The accessible name, enough for the checks: `aria-labelledby` text, `aria-label`, then the text. */
export function accessibleName(el: Element): string {
  const doc = el.ownerDocument;
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby) {
    const text = labelledby
      .split(/\s+/)
      .map((id) => doc.getElementById(id))
      .filter((node): node is HTMLElement => !!node)
      .map((node) => labelOf(node))
      .join(' ')
      .trim();
    if (text) return text;
  }
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  return roleOf(el) === 'menu' || roleOf(el) === 'listbox' ? '' : labelOf(el);
}

const ID_REFS = ['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-activedescendant', 'aria-owns', 'aria-details', 'aria-errormessage', 'for'];

/** Id references inside `scope` (itself included) that name no element in the page. */
export function danglingReferences(scope: Element): { el: Element; attribute: string; id: string }[] {
  const doc = scope.ownerDocument;
  const out: { el: Element; attribute: string; id: string }[] = [];
  const nodes = [scope, ...scope.querySelectorAll('*')];
  for (const el of nodes) {
    for (const attribute of ID_REFS) {
      const value = el.getAttribute(attribute);
      if (!value) continue;
      for (const id of value.split(/\s+/)) if (id && !doc.getElementById(id)) out.push({ el, attribute, id });
    }
  }
  return out;
}
