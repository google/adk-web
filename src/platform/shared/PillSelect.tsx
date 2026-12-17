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

import React from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Select, SELECT_ALIGN_END, SELECT_ALIGN_START } from '../../sdk/patterns/select/Select.tsx';
import { ACC_QUIET_BUTTON } from '../../ui/shared/calm/calm.ts';
import { cn } from '../../lib/utils.ts';

/**
 * A pill that opens its options, in the inline search's frame (36px, hairline,
 * surface-bright): a 16px glyph, the value in Body M, a muted caret. For the
 * filter row's picks (deployment, time range). A select (`sdk/patterns/select`): the pill is a combobox that pops a
 * listbox, and keeps focus while the arrows move; the popup is the kit menu's surface and rows.
 */
export const PillSelect = <T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  icon,
  prefix,
  placeholder,
  displayLabel,
  ariaLabel,
  className,
  compact,
}: {
  id: string;
  /** The accessible name ("Deployment"). */
  label: string;
  /** Selected value, or `null` while showing `placeholder`. */
  value: T | null;
  /** `disabled`, `reason`, and `group` forward to the select's option (`SelectOption`). */
  options: readonly { value: T; label: string; supporting?: string; icon?: string; group?: string; disabled?: boolean; reason?: string }[];
  onChange: (value: T) => void;
  icon?: string;
  /** Optional muted label shown before the current value inside the trigger (e.g. "Score:"). */
  prefix?: string;
  /** Shown in muted ink when `value` is `null` (e.g. "Pick metric"). */
  placeholder?: string;
  /** Optional trigger text override when a value is selected (e.g. "by Model" while the menu option reads "Model"). */
  displayLabel?: string;
  /** Optional accessible name override for the trigger button. */
  ariaLabel?: string;
  className?: string;
  /** A header picker: the trigger shows only the label (the supporting words stay in its name and menu), opening right-aligned. */
  compact?: boolean;
}) => {
  const current = value === null ? undefined : options.find((o) => o.value === value);
  const shownText = current ? (displayLabel ?? current.label) : (placeholder ?? label);
  const computedName =
    ariaLabel ?? (current ? `${label}: ${[current.label, current.supporting].filter(Boolean).join(', ')}` : (placeholder ?? label));
  return (
    <Select
      id={id}
      label={label}
      value={value}
      options={options}
      onValueChange={onChange}
      placement={compact ? SELECT_ALIGN_END : SELECT_ALIGN_START}
      renderTrigger={(trigger) => {
        const open = trigger.open;
        return (
          <button
            {...trigger.props({
              'aria-label': computedName,
              className: cn(
                compact
                  ? cn(ACC_QUIET_BUTTON, 'max-w-[440px] shrink-0', open && 'after:bg-ui-state-pressed')
                  : cn(
                      'relative isolate flex h-9 min-w-0 max-w-[440px] shrink-0 items-center gap-2 rounded-full border bg-ui-surface-bright pl-3 pr-2 text-left',
                      // A picker highlights its whole pill with the state layer, painted over its fill and under its content;
                      // open keeps the full-ink hairline as its state.
                      "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:content-['']",
                      'after:transition-colors after:duration-short3 after:ease-standard hover:after:bg-ui-state-hover active:after:bg-ui-state-pressed',
                      open ? 'border-ui-on-surface' : 'border-ui-on-surface-low',
                      'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
                    ),
                className,
              ),
            })}
          >
            {(current?.icon || icon) && (
              <Icon size={16} aria-hidden className={cn('shrink-0 text-ui-on-surface-variant', compact && 'me-1.5')}>
                {current?.icon || icon!}
              </Icon>
            )}
            {prefix && <span className={cn('shrink-0 text-ui-on-surface-variant', compact ? 'me-1' : 'body-medium')}>{prefix}</span>}
            <span
              className={cn(
                'min-w-0 truncate',
                compact
                  ? cn('max-w-[200px]', !current && 'text-ui-on-surface-variant')
                  : cn('max-w-[200px] shrink-0 body-medium', current ? 'text-ui-on-surface' : 'text-ui-on-surface-variant'),
              )}
            >
              {shownText}
            </span>
            {!compact && current?.supporting && <span className="min-w-0 truncate body-small text-ui-on-surface-variant">{current.supporting}</span>}
            <Icon
              size={20}
              aria-hidden
              className={cn(
                'shrink-0 text-ui-on-surface-variant',
                !compact && 'transition-transform duration-medium2 ease-emphasized-decelerate',
                !compact && open && 'rotate-180',
              )}
            >
              arrow_drop_down
            </Icon>
          </button>
        );
      }}
    />
  );
};
