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
 * A view section's name, edited in its Edit dialog: the dialog's title is the name's text field, in
 * place. `PickOrderDialog` draws it as its title when its host passes `section` (a section's own Edit dialog) and
 * `SectionNameDialog` (the same owner) draws it alone for a section whose body has no Edit dialog.
 *
 * At rest the field is the title: the title's own type (Headline S, from the heading) on the dialog's text axis, with no
 * box, and right after the words a small muted `edit` glyph (the icon ramp's small step) that says it can be edited. Hover
 * shows the state layer over the words and the glyph; with focus inside it takes the in-place editing look
 * (`INLINE_TITLE_FIELD_BOX`). A press on the words or on the glyph puts the caret in the field (the box is its label).
 * The field is as wide as its words (`field-sizing: content`), and the empty field shows the default name as its
 * placeholder, the name an empty field gives back.
 *
 * The name is part of the dialog's draft (`useSectionNameDraft`): Save stores it with the dialog's other changes; Cancel,
 * Escape and the scrim drop it. Enter in it does what Enter does in the dialog's fields (the form's Save), never while an
 * input method composes (`isComposing`).
 */
import React, { useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { INLINE_TITLE_FIELD_BOX } from './InlineEditableTitle.tsx';
import { ACC_SECTION_NAME_FIELD } from '../../copy.ts';

/** The view section an Edit dialog edits: its name now and by default, its rename, and its delete. */
export interface SectionEdit {
  /** The section's name as the view shows it now: the field's first value. */
  readonly name: string;
  /** The name it shows without the person's name: what an empty field and Reset to default give back. */
  readonly defaultName: string;
  /** The longest name the store keeps. */
  readonly maxLength: number;
  /** Stores a new name; an empty name gives the default back. Save runs it, and only when the name changed. */
  readonly rename: (name: string) => void;
  /** The inline delete at the footer's start. */
  readonly delete: SectionEditDelete;
}

export interface SectionEditDelete {
  /** The action's name and tooltip: `accSectionDeleteLabel(<section name>)`. */
  readonly label: string;
  /** The section's name, for Confirm's name and the announcement ("Confirm delete Agents"). */
  readonly subject: string;
  /** True when the section cannot be deleted (e.g. the view's only shown section): hosts omit the Delete control. */
  readonly disabled: boolean;
  readonly run: () => void;
}

export interface SectionNameDraft {
  readonly value: string;
  readonly set: (value: string) => void;
  /** The name Save would store differs from the section's name now. */
  readonly changed: boolean;
  /** The name Save would store is the default name. */
  readonly atDefault: boolean;
  /** Puts the default name in the draft (Reset to default). */
  readonly reset: () => void;
  /** Stores the draft's name when it changed: an empty draft, or the default name, takes the person's name off. */
  readonly commit: () => void;
}

/** The name a draft stands for: trimmed, cut at the store's limit, the default name when empty. */
const effectiveName = (value: string, edit: SectionEdit): string => value.trim().slice(0, edit.maxLength).trim() || edit.defaultName;

/** The dialog's draft of the name. Null without a section (a dialog outside a view canvas). The host keys the dialog per opening. */
export function useSectionNameDraft(edit: SectionEdit | null | undefined): SectionNameDraft | null {
  const [value, set] = useState(edit?.name ?? '');
  if (!edit) return null;
  const name = effectiveName(value, edit);
  const atDefault = name === edit.defaultName;
  const changed = name !== edit.name;
  return {
    value,
    set,
    changed,
    atDefault,
    reset: () => set(edit.defaultName),
    commit: () => {
      if (changed) edit.rename(atDefault ? '' : name);
    },
  };
}

export interface EditableDialogTitle {
  readonly value: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly allowEmpty?: boolean;
  readonly onCommit: (next: string) => void;
}

export interface EditableTitleDraft {
  readonly value: string;
  readonly set: (value: string) => void;
  readonly changed: boolean;
  readonly invalid: boolean;
  readonly commit: () => void;
}

/** Local draft state for an inline-editable dialog title (`PickOrderDialog` `editableTitle`). */
export function useEditableTitleDraft(edit: EditableDialogTitle | null | undefined): EditableTitleDraft | null {
  const [value, set] = useState(edit?.value ?? '');
  if (!edit) return null;
  const maxLength = edit.maxLength ?? 60;
  const trimmed = value.trim().slice(0, maxLength).trim();
  const invalid = !edit.allowEmpty && trimmed.length === 0;
  const changed = !invalid && trimmed !== edit.value;
  return {
    value,
    set,
    changed,
    invalid,
    commit: () => {
      if (changed) edit.onCommit(trimmed);
    },
  };
}

/** The field itself: no box of its own (the label draws it), the heading's type, as wide as its words. */
const NAME_INPUT =
  'min-w-0 bg-transparent p-0 text-inherit caret-ui-on-surface outline-none [field-sizing:content] placeholder:text-ui-on-surface-variant';

const preventComposingEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  // An input method's Enter confirms its candidate: the form must not save.
  if (e.key === 'Enter' && isComposing(e)) e.preventDefault();
};

const InlineTitleBox: React.FC<{
  hideIcon?: boolean;
  dataAttr: Record<string, string>;
  children: React.ReactNode;
}> = ({ hideIcon = false, dataAttr, children }) => (
  <label className={cn(INLINE_TITLE_FIELD_BOX, 'flex min-w-0 items-center', !hideIcon && 'gap-1')} {...dataAttr}>
    {children}
    {!hideIcon && (
      <Icon aria-hidden size={16} className="shrink-0 text-ui-on-surface-variant" data-section-name-glyph="">
        edit
      </Icon>
    )}
  </label>
);

/** The section's name as an inline-editable title (see the file comment). `id` is the field's DOM id. */
export const SectionNameField: React.FC<{
  id: string;
  draft: SectionNameDraft;
  /** The default name: the empty field's placeholder. */
  placeholder: string;
  maxLength: number;
  /** Hide the trailing muted `edit` glyph (e.g. in section preview state where "Preview" stands beside the title). */
  hideIcon?: boolean;
}> = ({ id, draft, placeholder, maxLength, hideIcon = false }) => (
  <InlineTitleBox hideIcon={hideIcon} dataAttr={{ 'data-section-name-field': '' }}>
    <input
      id={id}
      type="text"
      aria-label={ACC_SECTION_NAME_FIELD}
      value={draft.value}
      placeholder={placeholder}
      maxLength={maxLength}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => draft.set(e.target.value)}
      onKeyDown={preventComposingEnter}
      className={NAME_INPUT}
    />
  </InlineTitleBox>
);

/** Inline-editable dialog title sharing `SectionNameField`'s box and muted `edit` glyph without section reset rules. */
export const EditableTitleField: React.FC<{
  id: string;
  draft: EditableTitleDraft;
  ariaLabel: string;
  placeholder?: string;
  maxLength: number;
}> = ({ id, draft, ariaLabel, placeholder, maxLength }) => (
  <InlineTitleBox dataAttr={{ 'data-editable-title-field': '' }}>
    <input
      id={id}
      type="text"
      aria-label={ariaLabel}
      value={draft.value}
      placeholder={placeholder}
      maxLength={maxLength}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => draft.set(e.target.value)}
      onKeyDown={preventComposingEnter}
      className={NAME_INPUT}
    />
  </InlineTitleBox>
);
