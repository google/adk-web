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
 * The select: one owner for every control that shows its current value and lets a person pick one (or several) of a
 * list. The behavior is a select-only combobox (`useSelect.ts`): the trigger is `role="combobox"` with
 * `aria-haspopup="listbox"` and keeps focus while the arrows move the highlight. The look is the kit menu's: the
 * menu surface (`MenuSurface`, its motion, 8px padding, the medium corner token, the float glow), the kit `MenuItem` rows and
 * the 20px `check` on the current value. The trigger is yours: `renderTrigger` spreads `trigger.props` on the kit
 * piece the screen already uses (the filled field, the quiet pill), so its look never changes.
 *
 * A control that runs actions (Rename, Delete, New session) is a menu, not a select: `MoreMenu` or the kit `Menu`.
 */
import React, { type ReactNode } from 'react';
import { sdkSelectCount, sdkSelectName } from '../../../copy/sdkSelect.ts';
import { SelectPopup } from './SelectPopup.tsx';
import { useSelect, type SelectOption, type UseSelectOptions } from './useSelect.ts';

export { SELECT_ALIGN_END, SELECT_ALIGN_START, useSelect } from './useSelect.ts';
export type { SelectController, SelectOption, SelectPlacement, UseSelectOptions } from './useSelect.ts';
export { SELECT_LIST, SELECT_SURFACE, SelectPopup, type SelectPopupProps } from './SelectPopup.tsx';

/** What `renderTrigger` gets. */
export interface SelectTrigger<T extends string = string> {
  /** Spread on the trigger `<button>`, with your own props merged in: `trigger.props({ className, 'aria-label' })`. */
  props(user?: Record<string, unknown>): Record<string, unknown>;
  open: boolean;
  /** The picked options, in the options' order. */
  selected: readonly SelectOption<T>[];
  /** The value in words: the picked option's label, or "N selected". Empty when nothing is picked. */
  valueText: string;
  /** `label: value`, the trigger's default accessible name. */
  name: string;
  disabled: boolean;
}

export interface SelectProps<T extends string = string> extends Omit<UseSelectOptions<T>, 'onValueChange' | 'value' | 'multiple'> {
  /** The control's label ("Time range"): with the value, the trigger's accessible name. */
  label: string;
  /** Draws the trigger: a `<button>` with `{...trigger.props()}`. */
  renderTrigger: (trigger: SelectTrigger<T>) => ReactNode;
  /** The id of a visible label outside the trigger (a form label): names the listbox. */
  labelledBy?: string;
  /** A form field name: the value goes in a hidden input (one per value for a multiple select). */
  name?: string;
  /** The selected row keeps no tonal fill; its check mark says it (the quiet header pickers). */
  hideSelectedBackground?: boolean;
  /** Lines of `supporting` text a row may wrap to (default one line). */
  supportingMaxLines?: number;
  /** `wide`: a popup at least 240px wide. */
  width?: 'auto' | 'wide';
  /** The search field's placeholder, with `search`. */
  searchPlaceholder?: string;
}

export interface SingleSelectProps<T extends string = string> extends SelectProps<T> {
  multiple?: false;
  value: T | null;
  onValueChange: (value: T) => void;
}

export interface MultipleSelectProps<T extends string = string> extends SelectProps<T> {
  multiple: true;
  value: readonly T[];
  onValueChange: (value: readonly T[]) => void;
}

/**
 * The select owner. Single: `value` and `onValueChange(value)`. Multiple: `multiple`, `value` an array and
 * `onValueChange(values)`. See `src/sdk/docs/patterns-select.md`.
 */
export function Select<T extends string = string>(props: SingleSelectProps<T> | MultipleSelectProps<T>) {
  const { label, renderTrigger, name } = props;
  const select = useSelect<T>({
    ...props,
    onValueChange: (next) => (props.onValueChange as (value: T | null | readonly T[]) => void)(next),
  });
  const multiple = !!props.multiple;
  const { values } = select;
  const selected = props.options.filter((option) => values.includes(option.value));
  const valueText = multiple ? (selected.length > 1 ? sdkSelectCount(selected.length) : (selected[0]?.label ?? '')) : (selected[0]?.label ?? '');
  const trigger: SelectTrigger<T> = {
    // Named `label: value` unless the trigger names itself from its own text (`aria-labelledby`, a filled field).
    props: (user = {}) => select.triggerProps('aria-labelledby' in user ? user : { 'aria-label': sdkSelectName(label, valueText), ...user }),
    open: select.open,
    selected,
    valueText,
    name: sdkSelectName(label, valueText),
    disabled: !!props.disabled,
  };
  return (
    <>
      {renderTrigger(trigger)}
      {name && (multiple ? values : values.slice(0, 1)).map((value) => <input key={value} type="hidden" name={name} value={value} />)}
      <SelectPopup
        select={select}
        id={props.id}
        label={label}
        options={props.options}
        multiple={multiple}
        search={props.search}
        searchPlaceholder={props.searchPlaceholder}
        labelledBy={props.labelledBy}
        hideSelectedBackground={props.hideSelectedBackground}
        supportingMaxLines={props.supportingMaxLines}
        width={props.width}
      />
    </>
  );
}
