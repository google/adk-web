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

// Probes the rule sets share: did an activation reach the item (review wave1-core T2), and where should Tab go.

import { tabbables } from '../core/kernel/dom.ts';
import { SDK_PRESS_EVENT } from '../core/kernel/primitive.ts';

/**
 * Watches an element for activation while `fn` runs: a click on it (a native control, or Enter turned into a click)
 * or the SDK's press event (a non-native part activated by key). Returns whether either arrived. A rule that only
 * checks a side effect (a menu closed) passes a widget whose key swallows the action; this probe does not.
 */
export async function activated(el: HTMLElement, fn: () => Promise<void>): Promise<boolean> {
  let seen = false;
  const hear = () => {
    seen = true;
  };
  el.addEventListener('click', hear, true);
  el.addEventListener(SDK_PRESS_EVENT, hear);
  try {
    await fn();
  } finally {
    el.removeEventListener('click', hear, true);
    el.removeEventListener(SDK_PRESS_EVENT, hear);
  }
  return seen;
}

/** Whether an element is rendered: `checkVisibility` where the engine has it, else no `display: none` up the tree. */
function rendered(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: (options?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(el, { visibilityProperty: true });
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (view?.getComputedStyle?.(node).display === 'none') return false;
  }
  return true;
}

/**
 * The element Tab reaches after `anchor`, leaving out everything inside `skip` (a popup that closes on Tab), or null
 * when nothing follows. A browser moves on from the trigger once a menu returned focus there.
 */
export function tabStopAfter(doc: Document, anchor: Element, skip?: Element | null): HTMLElement | null {
  const order = tabbables(doc.body).filter((el) => rendered(el) && !(skip && skip.contains(el)));
  const at = order.indexOf(anchor as HTMLElement);
  if (at !== -1) return order[at + 1] ?? null;
  return order.find((el) => el !== anchor && (anchor.compareDocumentPosition(el) & 4) !== 0) ?? null;
}
