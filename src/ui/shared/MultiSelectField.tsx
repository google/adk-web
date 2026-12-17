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
 * The multi-pick sibling of `AccSelectField` (`shared/AccSettingsFields.tsx`): the same UI kit dropdown field
 * (`AccFieldButton`: the filled box, its label inside over the value, the 24px `arrow_drop_down`).
 * A multiple select (`useSelect`): the field is a combobox that pops a multiselectable listbox at the
 * field's width, drawn with the kit menu's surface and rows (`SelectPopup`), each row with its checkbox. A pick keeps the
 * popup open, so several rows can be checked in one visit; Escape or a press outside closes it, and focus stays on the
 * field throughout. Its first use is the extension modal's agents (select multiple agents, or
 * enable the extension for all agents).
 *
 *   - `all`: an optional leading row ("All agents") over a divider, for a pick that can stand for every option.
 *   - An option the pick can't take stays in the list as a disabled row, after the others, with the reason as its
 *     tooltip and its accessible description (`unavailable`).
 *   - `searchPlaceholder`: the kit menu's search box on top (`AccSelectField`'s), for a long list.
 *
 * What the value says and what a pick of `all` means belong to the caller; the field draws and reports.
 */
import React, { useState } from 'react';
import { SelectPopup } from '../menu/SelectPopup.tsx';
import { useSelect, type SelectOption } from '../../sdk/react/useSelect.ts';
import { FieldButton } from './SettingsFields.tsx';

export interface MultiOption {
  value: string;
  label: string;
  /** Checked in the popup. */
  selected: boolean;
  /** Why the pick can't take this option: the row stays, disabled, with this as its tooltip and description. */
  unavailable?: string | null;
}

interface AccMultiSelectFieldProps {
  id: string;
  /** Body S, muted, inside the box over the value. */
  label: string;
  /** What is picked, in words; null shows `placeholder` in muted ink. */
  value: string | null;
  placeholder: string;
  /** The leading row that stands for every option, over a divider. */
  all?: { label: string; selected: boolean; onChange: (selected: boolean) => void };
  options: readonly MultiOption[];
  onOptionChange: (value: string, selected: boolean) => void;
  /** A search box at the top of the popup (the UI kit menu's own); the query clears when the popup closes. */
  searchPlaceholder?: string;
  /** The ids of the lines that describe the field (its help line). */
  describedBy?: string;
  /** Main's extension settings grey the field out while a change saves; the popup stays shut. */
  disabled?: boolean;
  className?: string;
}

/** The value that stands for the `all` row in the select; its row id stays `<id>-option-all`. */
const ALL = 'all';

export const MultiSelectField: React.FC<AccMultiSelectFieldProps> = ({
  id,
  label,
  value,
  placeholder,
  all,
  options,
  onOptionChange,
  searchPlaceholder,
  describedBy,
  disabled = false,
  className,
}) => {
  const [query, setQuery] = useState('');
  const free = options.filter((o) => !o.unavailable);
  const held = options.filter((o) => o.unavailable);
  const rows: SelectOption[] = [
    ...(all ? [{ value: ALL, label: all.label, rowAttrs: { 'data-acc-option': ALL } }] : []),
    ...free.map((o, i) => ({ value: o.value, label: o.label, divider: !!all && i === 0, rowAttrs: { 'data-acc-option': o.value } })),
    ...held.map((o, i) => ({
      value: o.value,
      label: o.label,
      disabled: true,
      reason: o.unavailable!,
      divider: !!all && !free.length && i === 0,
      rowAttrs: { 'data-acc-option': o.value },
    })),
  ];
  const picked = [...(all?.selected ? [ALL] : []), ...free.filter((o) => o.selected).map((o) => o.value)];
  const search = searchPlaceholder ? { query, onQueryChange: setQuery } : undefined;
  const select = useSelect<string>({
    id,
    options: rows,
    multiple: true,
    value: picked,
    // One press toggles one row: report the row whose state changed.
    onValueChange: (next) => {
      const now = new Set(Array.isArray(next) ? next : []);
      if (all && now.has(ALL) !== all.selected) all.onChange(!all.selected);
      for (const o of free) if (now.has(o.value) !== o.selected) onOptionChange(o.value, !o.selected);
    },
    disabled,
    search,
    matchWidth: true,
    maxVisibleItems: search ? 8.5 : undefined,
  });

  return (
    <>
      <FieldButton
        {...(select.triggerProps({ 'aria-describedby': describedBy }) as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        id={id}
        label={label}
        value={value ?? placeholder}
        placeholder={value === null}
        open={select.open}
        disabled={disabled}
        className={className}
      />
      <SelectPopup select={select} id={id} label={label} labelledBy={`${id}-label`} options={rows} multiple search={search} searchPlaceholder={searchPlaceholder} />
    </>
  );
};
