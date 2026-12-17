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
 * Deleting a view's section from inside it: from its header, or from its Edit dialog.
 *
 * The view canvas builds the value (`useViewSectionDelete`) and provides it (`SectionDeleteProvider`) around its
 * sections. A control inside one section (its header's Delete, its Edit dialog's Delete) calls `useSectionDelete()`,
 * which reads the section in scope (`useSectionScope`) and returns `null` outside a view canvas, so a dialog that is
 * not a view section's (the traces table's columns) draws no Delete.
 *
 * The delete itself is the store's (`deleteViewSection`: an added section is removed, a spec section hidden). Here it
 * gets its one toast, "<section> deleted" with Undo, through the app's toast owner (`sdk/patterns/toast`). When the
 * toast leaves without Undo, the section's leftovers are forgotten (`forgetDeletedViewSection`).
 *
 * The movement (`sectionMotion.ts`): a section deleted from inside it (its header's or its Edit
 * dialog's Delete) leaves with the stack's exit movement, and the toast's Undo brings every deleted section back with
 * the enter movement. The view's Edit dialog's Save deletes at rest: the dialog covers the page while it changes.
 */
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ACC_VIEW_SECTION_UNDO, accSectionDeleteLabel, accSectionsDeletedToast } from '../../copy.ts';
import type { SectionEdit } from '../shared/SectionNameField.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { leaveSectionAtRest, requestSectionEnter, requestSectionExit } from './sectionMotion.ts';
import { useSectionScope } from './sectionScope.ts';
import { SECTION_TITLE_MAX, canDeleteViewSection, deleteViewSection, forgetDeletedViewSection, renameViewSection } from './viewStore.ts';
import type { ViewSectionSpec } from './viewTypes.ts';

/** The DOM id of the delete toast; its Undo is `<id>-action`. */
export const SECTION_DELETE_TOAST_ID = 'acc-section-delete-toast';

const CLOSING_LAYER = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"]';
const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

/**
 * Clears focus back to `document.body` after a section removal once React and any closing dialog or toast have
 * settled, so focus never lands in the "Add new section" text field (drawing a blinking text caret) or stays pinned on
 * a sibling section. Leaves focus alone when the person intentionally moved it elsewhere or a new dialog opened since.
 */
export function resetFocusAfterRemoval(): void {
  if (typeof document === 'undefined') return;
  const start = document.activeElement;
  const fromLayer = !!start?.closest(CLOSING_LAYER);
  const fromToast = !!start?.closest('[data-sdk-pattern="toast"]');
  const openDialogs = new Set(document.querySelectorAll(DIALOG));
  queueMicrotask(() => {
    setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) return;
      const dialog = active.closest(DIALOG);
      if (dialog && !openDialogs.has(dialog)) return;
      if (active.isConnected && active !== start && !fromLayer && !fromToast && !active.closest('[data-sdk-pattern="toast"]')) {
        return;
      }
      if (active instanceof HTMLElement) active.blur();
    }, 0);
  });
}

export interface SectionDeleteOptions {
  /**
   * After a delete: the deleted section, the shown section that followed it (or null when it was the last), and the
   * shown section that preceded it (or null when it was the first). Pointer deletes reset focus; keyboard deletes move
   * focus to the neighboring section's title (`nextId ?? prevId`), never to the add slot's field.
   */
  onDeleted?: (sectionId: string, nextId: string | null, prevId: string | null) => void;
  /** After the toast's Undo put the section back. */
  onRestored?: (sectionId: string) => void;
}

/** What the view canvas provides: its view, its shown sections, and the delete with its toast. */
export interface SectionDeleteValue {
  readonly viewId: string;
  /** The view's shown sections, in their order. */
  readonly shownIds: readonly string[];
  /** Whether the section may go: shown, and not the view's only shown section (`canDeleteViewSection`). */
  readonly canDelete: (sectionId: string) => boolean;
  /** Deletes the section and shows its toast with Undo. False when it may not go or names no section. */
  readonly deleteSection: (sectionId: string, label: string) => boolean;
  /** Renames the section (`renameViewSection` with the view's base): an empty name gives the default back. */
  readonly renameSection: (sectionId: string, name: string) => void;
}

/** What a control inside a section gets: whether Delete is off, and the delete named by the section's title. */
export interface SectionDeleteAction {
  /** True when the section cannot be deleted (e.g. the view's only shown section): hosts omit the Delete control. */
  readonly disabled: boolean;
  /** Deletes the section and shows "<label> deleted" with Undo. Does nothing while `disabled`. */
  readonly run: (label: string) => void;
}

/**
 * The one delete with its toast: deletes each section (`deleteViewSection`), then shows one toast, "<titles> deleted",
 * whose Undo puts every one back in its place (last deleted first). When the toast leaves without Undo, their leftovers
 * are forgotten. The canvas's hook runs it for one section (a header's or a section Edit dialog's Delete); the view's
 * Edit dialog runs it on Save for the rows the person deleted. Returns the ids it deleted (none when no id named a
 * section). `motion` is how the sections leave the stack: `'rest'` (the dialog's Save) or `'exit'` (a delete from
 * inside the section); the Undo always brings them back with the enter movement.
 */
export function deleteSectionsWithUndo(
  viewId: string,
  sections: readonly { readonly id: string; readonly label: string }[],
  base: readonly ViewSectionSpec[] | undefined,
  onRestored?: (sectionIds: readonly string[]) => void,
  motion: 'exit' | 'rest' = 'rest',
): string[] {
  const done: { id: string; label: string; undo: () => void }[] = [];
  for (const { id, label } of sections) {
    // Before the store changes, so the stack's next commit reads it.
    if (motion === 'exit') requestSectionExit(viewId, id);
    else leaveSectionAtRest(viewId, id);
    const undo = deleteViewSection(viewId, id, base);
    if (undo) done.push({ id, label, undo });
  }
  if (done.length === 0) return [];
  const ids = done.map((d) => d.id);
  toast.show(accSectionsDeletedToast(done.map((d) => d.label)), {
    id: SECTION_DELETE_TOAST_ID,
    action: {
      label: ACC_VIEW_SECTION_UNDO,
      onClick: () => {
        for (const d of [...done].reverse()) {
          requestSectionEnter(viewId, d.id);
          d.undo();
        }
        onRestored?.(ids);
      },
    },
    onClose: (reason) => {
      if (reason !== 'action') for (const id of ids) forgetDeletedViewSection(viewId, id, base);
    },
  });
  return ids;
}

const SectionDeleteContext = createContext<SectionDeleteValue | null>(null);

/** Provides the view's delete to its sections (the view canvas mounts it around the stack, the band and the add slot). */
export const SectionDeleteProvider: React.FC<{ value: SectionDeleteValue; children: React.ReactNode }> = ({ value, children }) => (
  <SectionDeleteContext.Provider value={value}>{children}</SectionDeleteContext.Provider>
);

/**
 * The provider's value for one view. `base` is the spec's sections for a view the store does not hold (a pinned
 * extension's tab), as `useViewSections` takes it; `shownIds` the view's shown sections in order.
 */
export function useViewSectionDelete(
  viewId: string,
  base: readonly ViewSectionSpec[] | undefined,
  shownIds: readonly string[],
  options?: SectionDeleteOptions,
): SectionDeleteValue {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });
  // The ids as one string, so a new array of the same ids keeps the value (and every consumer) as it is.
  const shownKey = shownIds.join('\n');
  return useMemo(() => {
    const shown = shownKey ? shownKey.split('\n') : [];
    const canDelete = (sectionId: string) => canDeleteViewSection(shown, sectionId);
    const deleteSection = (sectionId: string, label: string): boolean => {
      if (!canDelete(sectionId)) return false;
      const at = shown.indexOf(sectionId);
      const nextId = shown[at + 1] ?? null;
      const prevId = at > 0 ? (shown[at - 1] ?? null) : null;
      const deleted = deleteSectionsWithUndo(
        viewId,
        [{ id: sectionId, label }],
        base,
        () => optionsRef.current?.onRestored?.(sectionId),
        'exit',
      );
      if (deleted.length === 0) return false;
      optionsRef.current?.onDeleted?.(sectionId, nextId, prevId);
      return true;
    };
    const renameSection = (sectionId: string, name: string) => {
      renameViewSection(viewId, sectionId, name, base);
    };
    return { viewId, shownIds: shown, canDelete, deleteSection, renameSection };
  }, [viewId, base, shownKey]);
}

/**
 * The delete for the section around the caller (its header's action, its Edit dialog's title line), or null outside a
 * view canvas, for a section the canvas does not show (a preview), or for one of another view.
 */
export function useSectionDelete(): SectionDeleteAction | null {
  const scope = useSectionScope();
  const value = useContext(SectionDeleteContext);
  return useMemo(() => {
    if (!scope || !value || scope.viewId !== value.viewId || !value.shownIds.includes(scope.sectionId)) return null;
    const disabled = !value.canDelete(scope.sectionId);
    return {
      disabled,
      run: (label: string) => {
        if (!disabled) value.deleteSection(scope.sectionId, label);
      },
    };
  }, [scope, value]);
}

/**
 * Which body of a section draws the section's Edit dialog: a body whose dialog edits the section
 * (it calls `useSectionEdit()`) claims it, and the section frame draws an Edit of its own (the name alone,
 * `SectionNameDialog`) only while nothing claims it. One registry per section frame (`HomeGroup`), read by its Edit
 * button alone, so a claim renders nothing else.
 */
export interface SectionEditClaims {
  readonly claim: () => () => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly claimed: () => boolean;
}

export function createSectionEditClaims(): SectionEditClaims {
  let count = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    claim: () => {
      count += 1;
      if (count === 1) emit();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        count -= 1;
        if (count === 0) emit();
      };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    claimed: () => count > 0,
  };
}

const SectionEditClaimContext = createContext<SectionEditClaims | null>(null);

/** The section frame provides its claims around its body. */
export const SectionEditClaimProvider = SectionEditClaimContext.Provider;

/**
 * Whether a body of the section draws its Edit dialog now. It reads the claims when it renders and listens from a layout
 * effect, which runs before the body's claim (the title line comes first in the frame), so a claim re-renders it before
 * the browser paints: the frame's own Edit never shows for a frame beside the body's.
 */
export function useSectionEditClaimed(claims: SectionEditClaims): boolean {
  const [claimed, setClaimed] = useState(claims.claimed);
  useLayoutEffect(() => {
    const sync = () => setClaimed(claims.claimed());
    const off = claims.subscribe(sync);
    // A claim or a release between the render and this subscription would be missed: read the claims again now.
    sync();
    return off;
  }, [claims]);
  return claimed;
}

/**
 * The view section around the caller, as its Edit dialog edits it: its name and default name, its
 * rename and its delete. Null outside a view canvas, on a preview, or for a section the canvas does not show. `claim`
 * (default on): the caller's dialog is the section's Edit dialog, so the frame draws no Edit of its own.
 */
export function useSectionEdit({ claim = true }: { claim?: boolean } = {}): SectionEdit | null {
  const scope = useSectionScope();
  const value = useContext(SectionDeleteContext);
  const del = useSectionDelete();
  const claims = useContext(SectionEditClaimContext);
  const on = claim && del !== null;
  // Before paint, so the frame never draws its own Edit beside the body's.
  useLayoutEffect(() => (on && claims ? claims.claim() : undefined), [on, claims]);
  return useMemo(() => {
    if (!scope || !value || !del) return null;
    const name = scope.title ?? '';
    return {
      name,
      defaultName: scope.defaultTitle ?? name,
      maxLength: SECTION_TITLE_MAX,
      // An empty name gives the default name back: a copy's numbered name is stored as its title (`defaultIsTitle`).
      rename: (next: string) => value.renameSection(scope.sectionId, next === '' && scope.defaultIsTitle ? (scope.defaultTitle ?? '') : next),
      delete: { label: accSectionDeleteLabel(name), subject: name, disabled: del.disabled, run: () => del.run(name) },
    };
  }, [scope, value, del]);
}
