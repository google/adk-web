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

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

type SwitchSize = 'xsmall' | 'small' | 'medium';

export interface SwitchProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  icon?: React.ReactNode;
  offIcon?: React.ReactNode;
  /** @deprecated use size="small" instead */
  compact?: boolean;
  size?: SwitchSize;
  partial?: boolean;
  variant?: 'default' | 'suspended';
  /**
   * Draws the switch without being a control: a hidden `span` with no role,
   * focus or click. For a row that is itself the control (a `menuitemcheckbox`
   * carrying `aria-checked`), where a real switch would nest a button in a button.
   * Use `SwitchIndicator`.
   */
  indicator?: boolean;
}

const sizeStyles = {
  medium: {
    track: 'w-[52px] h-[32px]',
    thumbUnchecked: 'w-[16px] h-[16px]',
    thumbChecked: 'w-[24px] h-[24px]',
    stateLayer: 'w-[40px] h-[40px]',
    translate: 'translate-x-[20px]',
    stateLayerLeft: -4,
    icon: 'text-[16px]'
  },
  small: {
    track: 'w-[32px] h-[20px]',
    thumbUnchecked: 'w-[12px] h-[12px]',
    thumbChecked: 'w-[16px] h-[16px]',
    stateLayer: 'w-[28px] h-[28px]',
    translate: 'translate-x-[12px]',
    stateLayerLeft: -4,
    icon: 'text-[10px]'
  },
  xsmall: {
    track: 'w-[28px] h-[16px]',
    thumbUnchecked: 'w-[8px] h-[8px]',
    thumbChecked: 'w-[12px] h-[12px]',
    stateLayer: 'w-[24px] h-[24px]',
    translate: 'translate-x-[11px]',
    stateLayerLeft: -4,
    icon: 'text-[10px]'
  }
};

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(({
  checked,
  onCheckedChange,
  icon,
  offIcon,
  disabled = false,
  compact = false,
  size = 'medium',
  partial = false,
  variant = 'default',
  indicator = false,
  className,
  ...props
}, ref) => {

  const effectiveSize = compact ? 'small' : size;
  const styles = sizeStyles[effectiveSize] || sizeStyles.medium;

  const [isMounted, setIsMounted] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setIsMounted(true);
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  const trackClasses = cn(
    styles.track, 'rounded-full border-2 box-border ease-[cubic-bezier(0.23,1,0.32,1)]',
    isMounted && 'transition-colors duration-150',
    disabled
      ? (checked
          ? 'bg-[color-mix(in_srgb,var(--sys-color-on-surface)_12%,transparent)] border-transparent'
          : 'bg-transparent border-on-surface-12')
      : (checked
        ? (variant === 'suspended'
            ? 'bg-[var(--sys-color-accent-container)] border-transparent'
            : 'bg-[var(--sys-color-accent-fixed)] border-transparent')
        : 'bg-[var(--sys-color-surface-dim)] border-[var(--sys-color-on-surface-variant)]')
  );

  const hasOffIcon = Boolean(offIcon);
  const isThumbLarge = checked || hasOffIcon;

  const thumbClasses = cn(
    'flex items-center justify-center rounded-full ease-[cubic-bezier(0.23,1,0.32,1)]',
    isMounted && 'transition-all duration-150',
    isThumbLarge ? styles.thumbChecked : styles.thumbUnchecked,
    disabled
      ? (checked ? 'bg-[var(--sys-color-white)]' : 'bg-[var(--sys-color-state-disabled)]')
      : (checked 
          ? 'bg-[var(--sys-color-white)]'
          : 'bg-[var(--sys-color-on-surface-variant)]')
  );

  const activeIcon = checked ? icon : offIcon;

  const iconClasses = cn(
    isMounted && 'transition-opacity duration-100',
    'flex items-center justify-center',
    activeIcon ? 'opacity-100' : 'opacity-0',
    disabled 
      ? (checked ? 'text-[var(--sys-color-state-disabled)]' : 'text-[var(--sys-color-surface)]')
      : (checked ? 'text-[var(--sys-color-black)]' : 'text-[var(--sys-color-surface)]')
  );

  const SizedIcon = activeIcon && React.isValidElement<{ className?: string }>(activeIcon)
    ? React.cloneElement(activeIcon, { className: cn(activeIcon.props.className, styles.icon) })
    : null;

  const visuals = (
    <>
      {/* Track */}
      <div className={trackClasses} />

      {/* Thumb and state layer container */}
      <div className={cn(
          'absolute top-1/2 -translate-y-1/2 rounded-full flex items-center justify-center',
          styles.stateLayer,
          isMounted && 'transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
          'transform',
        checked ? styles.translate : 'translate-x-0',
          !disabled && !indicator && 'button--state-layer',
          !disabled && (checked ? 'text-primary' : 'text-on-surface-variant')
      )} style={{ left: `${styles.stateLayerLeft}px` }}>
        <div className={thumbClasses}>
          {activeIcon && (
            <div className={iconClasses}>
              {SizedIcon}
            </div>
          )}
        </div>
      </div>
    </>
  );

  if (indicator) {
    return (
      <span
        aria-hidden="true"
        data-switch-indicator=""
        className={cn(
          'pointer-events-none relative block p-0 shrink-0',
          isMounted && 'transition-opacity duration-150',
          styles.track, 'rounded-full',
          partial && 'opacity-60',
          className
        )}
      >
        {visuals}
      </span>
    );
  }

  return (
    <button
      ref={ref}
      role="switch"
      type="button"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onCheckedChange(!checked);
      }}
      className={cn(
        'relative p-0 shrink-0 focus:outline-none',
        "max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:-inset-y-1 max-sm:before:content-['']",
        isMounted && 'transition-opacity duration-150',
        styles.track, 'rounded-full',
        'disabled:cursor-not-allowed',
        partial && 'opacity-60',
        className
      )}
      {...props}
    >
      {visuals}
    </button>
  );
});

Switch.displayName = 'Switch';

const noop = () => {};

/** A switch's look only, for a row that is itself the control (see `indicator`). */
export const SwitchIndicator: React.FC<Pick<SwitchProps, 'checked' | 'size' | 'disabled' | 'partial' | 'variant' | 'className'>> = (
  props,
) => <Switch {...props} onCheckedChange={noop} indicator />;
