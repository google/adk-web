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

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';

/**
 * The editing look of an in-place title: 4px of room each side (`-mx-1 px-1`), so the words stay on their text axis,
 * small corners, surface-dim and a 1px ink outline. The title's input while it is edited.
 */
export const INLINE_TITLE_EDITING =
  '-mx-1 max-w-[calc(100%+0.5rem)] rounded-small bg-ui-surface-dim px-1 outline outline-1 -outline-offset-1 outline-ui-on-surface';
/**
 * An in-place title that is always a field (the custom module composer's title on its card): the resting title's look
 * (the same box, a state layer on hover, `duration-short3` on the standard curve), and with focus the editing look
 * above. The caller adds its type, its size and its own resting edge, if any.
 */
export const INLINE_TITLE_FIELD =
  '-mx-1 max-w-[calc(100%+0.5rem)] cursor-text rounded-small px-1 transition-colors duration-short3 ease-standard hover:bg-ui-state-hover focus:bg-ui-surface-dim focus:outline focus:outline-1 focus:-outline-offset-1 focus:outline-ui-on-surface motion-reduce:transition-none';

/**
 * `INLINE_TITLE_FIELD` on a box that holds the field and a glyph after it (a section's name, the title of its Edit dialog,
 * `SectionNameField`): the same 4px of room each side, the state layer on hover (not while it holds focus) and the
 * editing look while focus is inside. The field inside draws no box of its own.
 */
export const INLINE_TITLE_FIELD_BOX =
  '-mx-1 max-w-[calc(100%+0.5rem)] cursor-text rounded-small px-1 transition-colors duration-short3 ease-standard [&:not(:focus-within)]:hover:bg-ui-state-hover focus-within:bg-ui-surface-dim focus-within:outline focus-within:outline-1 focus-within:-outline-offset-1 focus-within:outline-ui-on-surface motion-reduce:transition-none';

export interface InlineEditableTitleProps {
  readonly id?: string;
  readonly value: string;
  readonly ariaLabel: string;
  readonly onCommit: (next: string) => void;
  readonly allowEmpty?: boolean;
  readonly className?: string;
  readonly inputClassName?: string;
}

export const InlineEditableTitle: React.FC<InlineEditableTitleProps> = ({
  id,
  value,
  ariaLabel,
  onCommit,
  allowEmpty = false,
  className,
  inputClassName,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const canceledRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  const startEdit = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    canceledRef.current = false;
    setDraft(value);
    setEditing(true);
  };

  const commit = () => {
    if (canceledRef.current) {
      canceledRef.current = false;
      setEditing(false);
      return;
    }
    const trimmed = draft.trim();
    setEditing(false);
    if (!allowEmpty && !trimmed) return;
    if (trimmed !== value) {
      onCommit(trimmed);
    }
  };

  const cancel = () => {
    canceledRef.current = true;
    setDraft(value);
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        id={id ? `${id}-input` : undefined}
        type="text"
        aria-label={ariaLabel}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (isComposing(e)) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        size={Math.max(8, draft.length + 1)}
        className={cn(INLINE_TITLE_EDITING, 'min-w-[80px] text-inherit', inputClassName)}
      />
    );
  }

  return (
    <span
      id={id}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onClick={startEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startEdit(e);
        }
      }}
      className={cn(
        ACC_FOCUS_RING,
        '-mx-1 inline-block max-w-[calc(100%+0.5rem)] cursor-text truncate rounded-small px-1 transition-colors duration-short3 ease-standard hover:bg-ui-state-hover',
        className,
      )}
    >
      {value}
    </span>
  );
};
