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

const NATIVE_FOCUS = 'button, input:not([type="hidden"]), select, textarea, a[href], area[href], summary, iframe, [contenteditable=""], [contenteditable="true"]';

/** Whether an element takes focus without a `tabindex` (a button, a link, a field). */
export function isNativelyFocusable(el: Element): boolean {
  return el.matches(NATIVE_FOCUS);
}

/** Whether the browser turns Enter (and Space) on this element into a click by itself. */
export function isNativelyActivated(el: Element): boolean {
  if (el.matches('button, a[href], summary')) return true;
  if (el instanceof HTMLInputElement) return ['button', 'submit', 'reset', 'checkbox', 'radio', 'image'].includes(el.type);
  return false;
}

/** Whether an element or one of its ancestors is inert or hidden from assistive technology. */
export function isInertOrHidden(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if ((node as HTMLElement).inert === true || node.hasAttribute('inert')) return true;
    if (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden')) return true;
  }
  return false;
}

/**
 * Whether an element or one of its ancestors is inert or carries the `hidden` attribute, so the browser never focuses
 * it. Unlike `isInertOrHidden`, `aria-hidden` does not count: it hides an element from assistive technology only, and a
 * browser still moves focus to it with Tab (review wave2-popups-base F-07).
 */
export function isInertOrUnrendered(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if ((node as HTMLElement).inert === true || node.hasAttribute('inert') || node.hasAttribute('hidden')) return true;
  }
  return false;
}

/**
 * Whether CSS hides an element: `display: none` on it or an ancestor, or `visibility: hidden` (Tailwind `hidden`,
 * `invisible`). Uses `checkVisibility` where the engine has it; otherwise walks the computed styles (review XF-02).
 */
export function isCssHidden(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') return !check.call(el, { visibilityProperty: true });
  const view = el.ownerDocument.defaultView;
  if (!view) return false;
  if (view.getComputedStyle(el).visibility === 'hidden') return true;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (view.getComputedStyle(node).display === 'none') return true;
  }
  return false;
}

/**
 * Whether the browser lets an element take focus now: connected, enabled (a disabled `<fieldset>` disables its
 * controls), not inert, not under a `hidden` attribute and not hidden by CSS. A `<input type="hidden">` never takes
 * focus. `aria-hidden` does not stop focus in a browser, so it does not count here; ask `isInertOrHidden` when the
 * question is what assistive technology reads.
 */
export function canFocus(el: Element | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected || !(el instanceof HTMLElement)) return false;
  if ((el as HTMLButtonElement).disabled || el.matches(':disabled')) return false;
  if (!isNativelyFocusable(el) && !el.hasAttribute('tabindex')) return false;
  return !isInertOrUnrendered(el) && !isCssHidden(el);
}

/** The elements inside `root` that Tab reaches, in Tab order (positive `tabindex` first, then page order). */
export function tabbables(root: ParentNode): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>(`${NATIVE_FOCUS}, [tabindex]`)].filter(
    (el) => canFocus(el) && el.tabIndex >= 0,
  );
  const positive = all.filter((el) => el.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex);
  return [...positive, ...all.filter((el) => el.tabIndex === 0)];
}

/** Focuses an element without scrolling, and says whether it took focus. */
export function focusElement(el: HTMLElement): boolean {
  el.focus({ preventScroll: true });
  return el.ownerDocument.activeElement === el;
}

const KEYBOARDLESS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** Whether a key's target takes text (a field, a text area, a select, editable content), inside shadow roots too. */
export function isTypingTarget(target: EventTarget | null | undefined): boolean {
  let el = target as HTMLElement | null | undefined;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable || el.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !KEYBOARDLESS.has((el as HTMLInputElement).type);
}
