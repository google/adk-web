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
 * Per-section inline editing context (`HomeGroup` and staged newly added section previews in `AddSectionSlot`).
 *
 * A section frame (`HomeGroup`) or staged preview wraps its header and body in `SectionInlineEditProvider`. Section
 * bodies (`KeyMetricsSection`, `ManagerDomainCardsSection`, `AnalyticsBoardSection`) call `useSyncSectionInlineEdit`
 * while mounted to register their `onCancel`, `onSave`, and `onExit` callbacks with the frame's inline edit controls
 * without creating cross-feature dependencies or re-render loops.
 */
import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';

export interface SectionInlineEditActions {
  /** Reverts edits made during the current inline edit session when Cancel or Escape is triggered. */
  readonly onCancel?: () => void;
  /** Finalizes any body draft state when Save is triggered. */
  readonly onSave?: () => void;
  /** Clears transient inline edit UI (modals, resize) whenever inline editing exits. */
  readonly onExit?: () => void;
}

export interface SectionInlineEditValue {
  readonly editing: boolean;
  readonly setEditing: (next: boolean) => void;
  readonly toggleEditing: () => void;
  readonly registerBody: (actions: SectionInlineEditActions) => () => void;
  readonly bodyActions: SectionInlineEditActions | null;
  /** True when rendered inside an unconfirmed newly added section preview in `AddSectionSlot`. */
  readonly staged?: boolean;
}

const SectionInlineEditContext = createContext<SectionInlineEditValue | null>(null);

export interface SectionInlineEditProviderProps {
  /** Controlled editing flag. When omitted, editing state is managed internally. */
  readonly editing?: boolean;
  /** Initial editing flag when uncontrolled (defaults to `true` when `staged`, else `false`). */
  readonly defaultEditing?: boolean;
  /** Notified whenever inline editing enters or exits via `setEditing` / `toggleEditing`. */
  readonly onEditingChange?: (next: boolean) => void;
  /** True when rendered inside an unconfirmed newly added section preview in `AddSectionSlot`. */
  readonly staged?: boolean;
  readonly children: React.ReactNode;
}

/**
 * Provides inline section editing state (`editing`, `setEditing`, `toggleEditing`, `staged`) and the body-action
 * registry (`registerBody`, `bodyActions`) for one section frame (`HomeGroup`) or staged preview (`AddSectionSlot`).
 */
export const SectionInlineEditProvider: React.FC<SectionInlineEditProviderProps> = ({
  editing: controlledEditing,
  defaultEditing,
  onEditingChange,
  staged,
  children,
}) => {
  const isControlled = controlledEditing !== undefined;
  const [uncontrolledEditing, setUncontrolledEditing] = useState<boolean>(
    () => defaultEditing ?? Boolean(staged),
  );
  const editing = isControlled ? controlledEditing : uncontrolledEditing;

  const entryRef = useRef<{ token: symbol; actions: SectionInlineEditActions } | null>(null);
  const [bodyActions, setBodyActions] = useState<SectionInlineEditActions | null>(null);

  const editingRef = useRef(editing);
  const onEditingChangeRef = useRef(onEditingChange);

  useLayoutEffect(() => {
    onEditingChangeRef.current = onEditingChange;
  });

  useLayoutEffect(() => {
    const prev = editingRef.current;
    editingRef.current = editing;
    // Notify the registered body if a controlled parent exited editing directly.
    if (prev && !editing) {
      entryRef.current?.actions.onExit?.();
    }
  }, [editing]);

  const setEditing = useCallback(
    (next: boolean) => {
      const prev = editingRef.current;
      if (prev === next) return;
      editingRef.current = next;
      if (!isControlled) setUncontrolledEditing(next);
      onEditingChangeRef.current?.(next);
      if (prev && !next) {
        entryRef.current?.actions.onExit?.();
      }
    },
    [isControlled],
  );

  const toggleEditing = useCallback(() => {
    setEditing(!editingRef.current);
  }, [setEditing]);

  const registerBody = useCallback((actions: SectionInlineEditActions): (() => void) => {
    const token = Symbol('section-inline-edit-body');
    entryRef.current = { token, actions };
    setBodyActions(actions);
    return () => {
      if (entryRef.current?.token === token) {
        entryRef.current = null;
        setBodyActions(null);
      }
    };
  }, []);

  const value = useMemo<SectionInlineEditValue>(
    () => ({
      editing,
      setEditing,
      toggleEditing,
      registerBody,
      bodyActions,
      ...(staged !== undefined ? { staged } : {}),
    }),
    [editing, setEditing, toggleEditing, registerBody, bodyActions, staged],
  );

  return <SectionInlineEditContext.Provider value={value}>{children}</SectionInlineEditContext.Provider>;
};

/** The enclosing section's inline edit state, or null outside `HomeGroup` / staged preview. */
export const useSectionInlineEdit = (): SectionInlineEditValue | null => useContext(SectionInlineEditContext);

/**
 * Registers a section body's inline edit actions (`onCancel`, `onSave`, `onExit`) with its enclosing
 * `SectionInlineEditProvider` while mounted. Safe to call with fresh inline object literals on every render: callback
 * invocations always read the latest closures without triggering re-registration loops.
 */
export function useSyncSectionInlineEdit(actions: SectionInlineEditActions | null): void {
  const ctx = useContext(SectionInlineEditContext);
  const registerBody = ctx?.registerBody;
  const actionsRef = useRef<SectionInlineEditActions | null>(actions);

  useLayoutEffect(() => {
    actionsRef.current = actions;
  });

  const active = actions !== null;
  const hasCancel = Boolean(actions?.onCancel);
  const hasSave = Boolean(actions?.onSave);
  const hasExit = Boolean(actions?.onExit);

  useLayoutEffect(() => {
    if (!registerBody || !active) return undefined;
    const stable: SectionInlineEditActions = {
      ...(hasCancel ? { onCancel: () => actionsRef.current?.onCancel?.() } : {}),
      ...(hasSave ? { onSave: () => actionsRef.current?.onSave?.() } : {}),
      ...(hasExit ? { onExit: () => actionsRef.current?.onExit?.() } : {}),
    };
    return registerBody(stable);
  }, [registerBody, active, hasCancel, hasSave, hasExit]);
}
