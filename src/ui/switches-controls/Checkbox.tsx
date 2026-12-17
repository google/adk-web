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

import React, { useRef, useEffect, useImperativeHandle } from 'react';
import { Icon } from '../../styles/Icons.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'checked' | 'type' | 'size'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  /**
   * `'m'` (default) is the stock UI kit checkbox: a 24px box in a 40px target, for forms and dialogs.
   * `'s'` is the table-row density: a 20px box with a 4px corner in a 36px target, so the box still sits 8px inside
   * its target (the same `-ml-2` pull-back puts the box on the content edge).
   */
  size?: 'm' | 's';
}

/**
 * A Material Design Checkbox component.
 * It's recommended to pair this with a <label> for accessibility.
 */
export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(({
  checked,
  onChange,
  indeterminate = false,
  disabled = false,
  className,
  id,
  size = 'm',
  ...props
}, ref) => {
  const localRef = useRef<HTMLInputElement>(null);

  // Allow parent to access the input element ref
  useImperativeHandle(ref, () => localRef.current!, []);

  // The native input's `indeterminate` property must be set via JavaScript
  useEffect(() => {
    if (localRef.current) {
      localRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  const small = size === 's';

  return (
    // `data-acc-checkbox`: on a touch screen below lg the target grows to 44px (the responsive block in `index.css`).
    <div data-acc-checkbox="" className={cn(
      "relative inline-flex items-center justify-center rounded-full",
      small ? "w-[36px] h-[36px]" : "w-[40px] h-[40px]",
      className,
      // State layer classes moved to the container. The ripple color for unchecked
      // now correctly matches the border color.
      !disabled && "button--state-layer",
      !disabled && (checked || indeterminate) ? "text-ui-on-surface" : "text-ui-on-surface-variant"
    )}>
      <input
        type="checkbox"
        id={id}
        ref={localRef}
        checked={checked && !indeterminate}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="absolute w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
        aria-checked={indeterminate ? 'mixed' : checked}
        {...props}
      />
      {/* Visual Box: Renders the checkmark and box. It has pointer-events-none so clicks pass through. */}
      <div className={cn(
        "border flex items-center justify-center transition-colors duration-100 ease-[cubic-bezier(0.23,1,0.32,1)] pointer-events-none relative",
        small ? "w-[20px] h-[20px] rounded-extra-small" : "w-[24px] h-[24px] rounded-small",
        // Disabled States
        disabled && (checked || indeterminate) && "bg-ui-state-disabled-label border-transparent",
        disabled && !(checked || indeterminate) && "border-ui-state-disabled-label",
        // Enabled States
        !disabled && (checked || indeterminate) && "bg-ui-on-surface border-ui-on-surface-low",
        !disabled && !(checked || indeterminate) && "border-ui-on-surface-variant",
      )}>
        {(checked || indeterminate) && (
          <Icon
            font={!indeterminate ? "primary" : undefined}
            size={small ? 20 : 24}
            className="absolute text-ui-surface"
          >
            {indeterminate ? 'remove' : 'check_small'}
          </Icon>
        )}
      </div>
    </div>
  );
});
Checkbox.displayName = "Checkbox";
