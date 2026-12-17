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

// The modal-in-place contract: when a modal shows up, the background page doesn't change, and the modal shows up on
// the page where it was initiated. A modal
// opens over the page where it was pressed: opening, using and closing it never changes that page. Take a snapshot of
// the page before the press, then read the faults while the modal is open and again after it closed. Browser-safe: no
// Node imports, no test framework, no React.

const WHY = '[modal in place] rule 1: a modal opens over the page that pressed it; the page behind does not change';

/** What must stay the same behind a modal: the address, the page's own element, its scroll boxes and its text. */
export interface PageSnapshot {
  href: string;
  page: Element;
  scroll: readonly { el: Element; top: number; left: number }[];
  text: string;
}

const scrollBoxes = (page: Element) => [page, ...page.querySelectorAll('*')].filter((el) => el.scrollTop !== 0 || el.scrollLeft !== 0);

/** Takes the snapshot of `page` (the element of the page behind, such as `[data-acc-route]`) before the modal opens. */
export function snapshotPage(page: Element): PageSnapshot {
  const win = page.ownerDocument.defaultView;
  return {
    href: win?.location.href ?? '',
    page,
    scroll: scrollBoxes(page).map((el) => ({ el, top: el.scrollTop, left: el.scrollLeft })),
    text: page.textContent ?? '',
  };
}

/**
 * The ways the page behind changed since `snapshot`: the address moved (a route hosts the modal), the page element left
 * the document (the page was replaced), a scroll box moved, or its text changed. Pass `{ text: false }` when the page
 * may show the result of a commit after the modal closed (Create may go on to the new item's page: check before it).
 */
export function modalInPlaceFaults(snapshot: PageSnapshot, options: { text?: boolean } = {}): string[] {
  const faults: string[] = [];
  const win = snapshot.page.ownerDocument.defaultView;
  if ((win?.location.href ?? '') !== snapshot.href) faults.push(`${WHY}: the address changed (${snapshot.href} to ${win?.location.href})`);
  if (!snapshot.page.isConnected) faults.push(`${WHY}: the page element left the document`);
  for (const { el, top, left } of snapshot.scroll)
    if (el.scrollTop !== top || el.scrollLeft !== left) faults.push(`${WHY}: a scroll box moved (${top},${left} to ${el.scrollTop},${el.scrollLeft})`);
  if (options.text !== false && snapshot.page.isConnected && (snapshot.page.textContent ?? '') !== snapshot.text) faults.push(`${WHY}: the page's text changed`);
  return faults;
}
