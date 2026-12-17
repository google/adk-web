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

// Undo for a removal: the item comes back in its place, not at the end of the list. The toast's Undo action calls
// `restore` on the list as it is then, so rows added or removed since the removal keep their order too. Keyboard focus
// never falls to the page (review wave3-patterns P3-10, WCAG 2.4.3): after the removal it goes to `neighbor`'s control
// (else the list's empty state action), after Undo to the restored item's, through `focusAfterRemoval`.

import { canFocus, focusElement } from '../../core/kernel/dom.ts';
import { withFocusRestore } from '../../core/kernel/inputSource.ts';

export interface Removal<T> {
  /** The list without the item. */
  items: T[];
  /** The removed item. */
  item: T;
  /**
   * The item that stands where the removed one was: the one now at its index, else the one before it; null when the
   * list is empty. Its control takes focus after the removal (the list's empty state action when null).
   */
  neighbor: T | null;
  /** Puts the item back where it was in `current`: after the row it followed, else at its old index. */
  restore: (current: readonly T[]) => T[];
}

/** Removes the item with `key` and returns the shorter list and a `restore` for the toast's Undo; null when absent. */
export function removeForUndo<T>(items: readonly T[], keyOf: (item: T) => string, key: string): Removal<T> | null {
  const index = items.findIndex((entry) => keyOf(entry) === key);
  if (index < 0) return null;
  const item = items[index] as T;
  const before = index > 0 ? keyOf(items[index - 1] as T) : null;
  const after = index < items.length - 1 ? keyOf(items[index + 1] as T) : null;
  const rest = [...items.slice(0, index), ...items.slice(index + 1)];
  return {
    items: rest,
    item,
    neighbor: (rest[index] ?? rest[index - 1] ?? null) as T | null,
    restore(current) {
      if (current.some((entry) => keyOf(entry) === key)) return [...current];
      const next = [...current];
      const prev = before === null ? -1 : next.findIndex((entry) => keyOf(entry) === before);
      if (before === null) {
        next.unshift(item);
      } else if (prev >= 0) {
        next.splice(prev + 1, 0, item);
      } else {
        const follower = after === null ? -1 : next.findIndex((entry) => keyOf(entry) === after);
        next.splice(follower >= 0 ? follower : Math.min(index, next.length), 0, item);
      }
      return next;
    },
  };
}

/** How long `focusAfterRemoval` waits for its target to be drawn. */
const REMOVAL_FOCUS_WAIT_MS = 600;

/** A layer that hands focus back as it closes: a dialog (a confirm), a menu. */
const CLOSING_LAYER = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"]';
const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

/**
 * Moves focus to `find()` once the page has drawn the change: after a removal, the neighbor's control; after Undo, the
 * restored item's. Call it right after the state update, also inside a confirm dialog's `onConfirm` (no timer): the
 * focus the closing dialog, menu or toast hands back is not the person's choice, so it moves on from there. It
 * leaves focus alone when the person moved it on by then, or when a dialog that opened since
 * took it, and tries again each frame while the target is not drawn, for up to `REMOVAL_FOCUS_WAIT_MS`.
 */
export function focusAfterRemoval(find: () => HTMLElement | null | undefined): void {
  if (typeof document === 'undefined') return;
  const start = document.activeElement;
  // Called from a layer's control (a confirm button, a menu row): the layer gives focus back as it closes.
  const fromLayer = !!start?.closest(CLOSING_LAYER);
  const fromToast = !!start?.closest('[data-sdk-pattern="toast"]');
  // Dialogs open now (a parent dialog under the confirm): focus handed back into one of them is the return, not a new dialog.
  const openDialogs = new Set(document.querySelectorAll(DIALOG));
  const settledElsewhere = () => {
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected || active === start) return false;
    const dialog = active.closest(DIALOG);
    // A dialog the removal opened took focus: leave it there.
    if (dialog && !openDialogs.has(dialog)) return true;
    // Focus handed back by the closing layer or the toast is not the person's choice.
    return !fromLayer && !fromToast && !active.closest('[data-sdk-pattern="toast"]');
  };
  let since = 0;
  const attempt = () => {
    if (settledElsewhere()) return;
    const target = find();
    if (canFocus(target)) {
      withFocusRestore(() => focusElement(target));
      return;
    }
    // A restored item can draw some frames after its state is back (a view's added section mounts its body first, about
    // 90ms), so it keeps trying for a bounded time, not a fixed three frames; a focus the person moves ends it above.
    since ||= performance.now();
    if (performance.now() - since < REMOVAL_FOCUS_WAIT_MS) requestAnimationFrame(attempt);
  };
  queueMicrotask(() => setTimeout(attempt, 0));
}
