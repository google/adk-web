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

import type { Attrs } from '../kernel/attrs.ts';

// Find in page for closed panels. A panel closed with `hidden="until-found"` stays out of view and out of the
// accessibility tree, but the browser's find can match its text, fire `beforematch` and reveal it.

/** A panel's `hidden`: absent when shown, `until-found` when closed and findable, else `''` (plain hidden). Pure. */
export function hiddenAttrs(shown: boolean, findable: boolean): Attrs {
  return { hidden: shown ? undefined : findable ? 'until-found' : '' };
}

/**
 * Whether find in page can reveal `hidden="until-found"` content in this browser (or in `doc`; `null` for none). False
 * on a server and before `<body>` exists.
 */
export function supportsHiddenUntilFound(doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  const body = doc?.body;
  return !!body && 'onbeforematch' in body;
}

export interface FindableOptions {
  /** Whether the panel is shown now (open, or closing while its exit plays). */
  shown: () => boolean;
  /** Whether a closed panel stays findable. */
  findable: () => boolean;
  /** Find in page matched text in the closed panel: open it here. */
  reveal: (event: Event) => void;
}

/** `bindFindable`'s cleanup, with `check()` to call when the panel's state changes. */
export type FindableBinding = (() => void) & { check(): void };

/**
 * Keeps a closed panel's `hidden` right: `until-found` while it is findable, plain `hidden` otherwise, and calls
 * `reveal` when find in page matches text in it. A framework that writes `hidden` as a boolean, and a find match the
 * owner refuses (the browser removes `hidden` either way), both get the right value back from a mutation observer.
 * Where find in page can't reveal content, the panel stays plainly hidden. Returns the cleanup with `check()`.
 */
export function bindFindable(el: HTMLElement, options: FindableOptions): FindableBinding {
  const capable = supportsHiddenUntilFound(el.ownerDocument);
  const keep = () => {
    if (options.shown()) return;
    const hidden = el.getAttribute('hidden');
    const want = capable && options.findable() ? 'until-found' : '';
    if (hidden !== want) el.setAttribute('hidden', want);
  };
  const onMatch = (event: Event) => {
    if (!options.shown()) options.reveal(event);
  };
  keep();
  const Observer = el.ownerDocument?.defaultView?.MutationObserver;
  const observer = Observer ? new Observer(keep) : null;
  observer?.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  el.addEventListener('beforematch', onMatch);
  const cleanup = () => {
    observer?.disconnect();
    el.removeEventListener('beforematch', onMatch);
  };
  return Object.assign(cleanup, { check: keep });
}
