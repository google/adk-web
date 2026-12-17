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

// Where Tab leaves a layer: a focus trap (`trapFocus`) and a float that keeps Tab in step with its trigger
// (`createPopup`) act only at their two edges, and between them Tab is the browser's own. Two kinds of control make
// "the last stop" differ from "the last tabbable element":
// - a radio group is one stop: Tab from any of its radios leaves the group, and Tab into it lands on the checked radio
//   (else the first, or the last for Shift+Tab);
// - a date or time field has inner parts (month, day, year) that the browser walks with Tab before it leaves the field,
//   and a page cannot see which part has focus. At an edge, such a field keeps the key: a focusable stand-in sits just
//   past it for that one key, and only when focus lands on the stand-in did Tab leave the field.

import { tabbables } from '../kernel/dom.ts';

const PARTED = 'input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], input[type="week"]';

/** Whether a control has inner parts the browser walks with Tab (a date, time, month or week field). */
export const hasInnerParts = (el: Element | null | undefined): boolean => !!el && el.matches(PARTED);

const isRadio = (el: Element): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'radio';

/** Whether two radios are one group: the same name in the same form (or, with no form, the same root). */
function sameGroup(a: Element, b: Element): boolean {
  if (a === b) return true;
  if (!isRadio(a) || !isRadio(b) || !a.name || a.name !== b.name || a.form !== b.form) return false;
  return a.form !== null || a.getRootNode() === b.getRootNode();
}

const GUARD = 'data-sdk-tab-guard';

/**
 * The Tab stops in `root`, without a stand-in an earlier key left past a field: a held Tab (key repeat, no keyup
 * between) must not read the old stand-in as a stop after the field (review wave4-xfamily XJ-11).
 */
const stopsOf = (root: ParentNode): HTMLElement[] => tabbables(root).filter((el) => !el.hasAttribute(GUARD));

/**
 * The stop Tab reaches after `from` in `root`, in the browser's own order (a radio group entered on its checked
 * radio); null when `from` is the last stop or not in `root`.
 */
export function stopAfter(root: ParentNode, from: Element): HTMLElement | null {
  const stops = stopsOf(root);
  const at = stops.indexOf(from as HTMLElement);
  if (at === -1) return null;
  const next = stops.slice(at + 1).find((stop) => !sameGroup(stop, from));
  if (!next || !isRadio(next)) return next ?? null;
  return stops.find((stop) => sameGroup(stop, next) && (stop as HTMLInputElement).checked) ?? next;
}

/**
 * Whether Tab (or Shift+Tab with `backward`) from `active` leaves `root` in the browser's own order: no stop after it
 * (before it) in `root` but the other radios of its own group, which the browser skips.
 */
export function atTabEdge(root: ParentNode, active: Element, backward: boolean): boolean {
  const stops = stopsOf(root);
  const at = stops.indexOf(active as HTMLElement);
  if (at === -1) return false;
  const rest = backward ? stops.slice(0, at) : stops.slice(at + 1);
  return rest.every((stop) => sameGroup(stop, active));
}

/**
 * The control Tab enters `root` on: forward, the first stop; backward, the last. A radio group is entered on its
 * checked radio, else on its first radio forward and its last backward, as the browser does.
 */
export function entryStop(root: ParentNode, backward: boolean): HTMLElement | null {
  const stops = stopsOf(root);
  const edge = backward ? stops.at(-1) : stops[0];
  if (!edge || !isRadio(edge)) return edge ?? null;
  const group = stops.filter((stop) => sameGroup(stop, edge));
  return group.find((radio) => (radio as HTMLInputElement).checked) ?? (backward ? (group.at(-1) ?? edge) : (group[0] ?? edge));
}

/** The stand-in a key put past a field, removed by the next key or once focus reaches it. */
let pending: (() => void) | null = null;

/**
 * Lets the browser take one Tab from a field with inner parts at a layer's edge. A focusable, invisible stand-in sits
 * just past the field (before it for Shift+Tab) for this key only: when focus lands on it, the field's last (first)
 * part was left, and `onLeave` runs; when the browser only moved to the field's next part, the stand-in goes with the
 * key's keyup (or the next key). Call it from the Tab keydown, without `preventDefault`.
 */
export function letFieldTakeTab(field: HTMLElement, backward: boolean, onLeave: () => void): void {
  pending?.();
  const doc = field.ownerDocument;
  const guard = doc.createElement('span');
  guard.tabIndex = 0;
  guard.setAttribute(GUARD, '');
  guard.setAttribute('aria-hidden', 'true');
  // Fixed and out of sight: focusing it never scrolls the page or the float.
  guard.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  const remove = () => {
    if (pending === remove) pending = null;
    guard.removeEventListener('focus', reached);
    doc.removeEventListener('keyup', remove, true);
    doc.removeEventListener('keydown', remove, true);
    guard.remove();
  };
  const reached = () => {
    // Leave first, while focus still counts as inside the layer, then take the stand-in away.
    onLeave();
    remove();
  };
  guard.addEventListener('focus', reached);
  if (backward) field.before(guard);
  else field.after(guard);
  pending = remove;
  // The browser moves focus between this keydown and its keyup; a later keydown means this key is done too.
  doc.addEventListener('keyup', remove, true);
  queueMicrotask(() => doc.addEventListener('keydown', remove, true));
}
