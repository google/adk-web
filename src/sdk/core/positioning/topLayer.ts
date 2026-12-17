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

/**
 * Whether the browser has the top layer that `popover` and modal `<dialog>` use (`showPopover` on elements). False
 * where there is no DOM (a server, a node test), so callers fall back to a portal into the body. Read at call time,
 * never at import time.
 */
export function supportsTopLayer(): boolean {
  if (typeof HTMLElement === 'undefined') return false;
  return typeof (HTMLElement.prototype as { showPopover?: unknown }).showPopover === 'function';
}

const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector);
  } catch {
    // An engine that doesn't know the pseudo-class has no top layer for it.
    return false;
  }
};

/**
 * Whether an element shows in the top layer now: an open popover or a modal dialog. A top-layer element is placed
 * against the viewport even inside a transformed ancestor, so `position` skips its containing-block correction.
 */
export function isInTopLayer(el: Element | null | undefined): boolean {
  if (!el) return false;
  return matches(el, ':popover-open') || matches(el, ':modal');
}
