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
 * The product's page shortcuts, on the SDK's `bindShortcuts` (`src/sdk/core/platform/shortcuts.ts`) with one rule for
 * every site:
 *
 * - A shortcut never fires while an input method composes (the SDK's guard).
 * - A shortcut never fires in a text field (input, textarea, select, contenteditable). A Command or Control chord is
 *   the exception the SDK allows; a site that wants it says so with `allowInInput: true`.
 * - A shortcut never fires while a modal is open (`[aria-modal="true"]`), unless it says so with `underModal: true`
 *   (the command bar toggle, which closes its own modal bar).
 * - A held key fires once, a key another handler already took (`preventDefault`) is left alone, and a matched key is
 *   marked handled.
 *
 * Keys come from `ACC_SHORTCUTS` and guard selectors from `ACC_SHORTCUT_SKIP`, so the sites cannot drift apart again.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { isCssHidden, isInertOrUnrendered } from '../sdk/core/kernel/dom.ts';
import { bindShortcuts, type BindShortcutsOptions, type ShortcutEntry } from '../sdk/core/platform/shortcuts.ts';

/**
 * What counts as an open modal: the kit Dialog, the Sheet, the command bar, the compact shell's drawer, and the mode
 * onboarding (`ModeOnboarding`, id `acc-mode-onboarding`), which holds focus and makes the frame inert without
 * `aria-modal`.
 */
const ACC_MODAL_OPEN = '[aria-modal="true"], #acc-mode-onboarding';

/**
 * Whether a modal is open now: an `ACC_MODAL_OPEN` element that a person sees. A modal that is hidden, inert, hidden
 * by CSS or playing its exit (`data-state="closing"`) holds no shortcut (review wave3-xfamily XH-14).
 */
function isAccModalOpen(doc: Document = document): boolean {
  for (const el of doc.querySelectorAll(ACC_MODAL_OPEN)) {
    if (el.closest('[data-state="closing"]') || isInertOrUnrendered(el) || isCssHidden(el)) continue;
    return true;
  }
  return false;
}

export interface AccShortcut extends ShortcutEntry {
  /** Fires while a modal is open. Defaults to false. */
  underModal?: boolean;
}

/** Binds shortcuts to `target` with the product's rule. Returns the cleanup. */
export function bindAccShortcuts(
  target: Window | Document | HTMLElement,
  entries: readonly AccShortcut[],
  options: BindShortcutsOptions = {},
): () => void {
  return bindShortcuts(
    target,
    entries.map(({ underModal, ...entry }) =>
      underModal
        ? entry
        : {
            ...entry,
            // A live check on each key, not a selector: a hidden or closing modal must not hold the page's keys.
            when: () => !isAccModalOpen(typeof document === 'undefined' ? undefined : document) && (entry.when ? entry.when() : true),
          },
    ),
    options,
  );
}

export interface UseAccShortcutsOptions {
  /** Binds only while true. Defaults to true. */
  enabled?: boolean;
  /**
   * Where the listener sits. `window` (default) hears every key the page lets bubble. `document` also runs after
   * React's own handlers, for a set that a `when` scopes to focus inside one region.
   */
  scope?: 'window' | 'document';
  capture?: boolean;
}

// What a binding reads once: the keys and every guard flag, so a change of any of them binds again (XH-14: the flags
// used to freeze at the first render unless the keys changed).
const keysText = (entry: AccShortcut) =>
  [
    typeof entry.keys === 'string' ? entry.keys : entry.keys.join(','),
    entry.allowInInput,
    entry.underModal,
    entry.skipInside,
    entry.skipWhilePresent,
    entry.repeat,
    entry.preventDefault,
  ].join('~');

/**
 * Binds a component's shortcuts while it is mounted. `run` and `when` always read the latest render, so they can use
 * props and state freely. The keys and guards of each entry are read when the set binds; a change of keys or of a guard
 * (`allowInInput`, `underModal`, `skipInside`, `skipWhilePresent`, `repeat`, `preventDefault`) binds again.
 */
export function useAccShortcuts(entries: readonly AccShortcut[], options: UseAccShortcutsOptions = {}): void {
  const { enabled = true, scope = 'window', capture = false } = options;
  const live = useRef(entries);
  useLayoutEffect(() => {
    live.current = entries;
  });
  const shape = entries.map(keysText).join('|');
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const bound = live.current.map(
      (entry, index): AccShortcut => ({
        ...entry,
        when: () => {
          const now = live.current[index];
          return Boolean(now) && (now!.when ? now!.when() : true);
        },
        run: (event) => live.current[index]?.run(event),
      }),
    );
    return bindAccShortcuts(scope === 'document' ? document : window, bound, { capture });
  }, [enabled, scope, capture, shape]);
}
