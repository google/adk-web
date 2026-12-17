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

// ── UI Kit variants (Figma node 8189-9122) ──────────────────────
// Plus the two destructive tones App builder's dialogs use (a dialog's destructive action is red).
// `tonal-dialog` is the tonal on a dialog's surface-bright panel: surface-dim in both themes (`tonal-kit` turns
// surface-bright in dark, the panel's own fill). A kit-layer dialog cannot import the product's `ADK_TONAL_ON_DIALOG`.
const KIT_VARIANTS = new Set([
  'accent', 'tonal-kit', 'tonal-dialog', 'bright', 'on-surface', 'translucent', 'destructive', 'on-surface-destructive',
] as const);

type KitVariant =
  | 'accent' | 'tonal-kit' | 'tonal-dialog' | 'bright' | 'on-surface' | 'translucent' | 'destructive' | 'on-surface-destructive';

// When selected=true, tonal-kit and on-surface render the accent-container
// fill (--sys-color-accent-container), deepening to accent on hover so the
// selected state still reads a hover. Mirrors the IconButton selected treatment.
const kitSelectedStyles: Partial<Record<KitVariant, string>> = {
  'tonal-kit': '!bg-ui-accent-container hover:!bg-ui-accent',
  'on-surface':     '!bg-ui-accent-container hover:!bg-ui-accent',
};

// --- Button Size Variants ---
const sizeStyles = {
  xxsmall: {
    container: 'h-[24px]',
    label: 'body-small',
    iconSize: 'text-[18px]',
    iconContainerSize: 'w-[18px] h-[18px]',
    padding: 'px-3',
    gap: 'gap-1'
  },
  xsmall: {
    container: 'h-[32px]',
    label: 'body-medium',
    iconSize: 'text-[20px]',
    iconContainerSize: 'w-[20px] h-[20px]',
    padding: 'px-3',
    gap: 'gap-1'
  },
  small: {
    container: 'h-[40px]',
    label: 'body-medium',
    iconSize: 'text-[20px]',
    iconContainerSize: 'w-[20px] h-[20px]',
    padding: 'px-4',
    gap: 'gap-2'
  },
  medium: {
    container: 'h-[56px]',
    label: 'body-large',
    iconSize: 'text-2xl',
    iconContainerSize: 'w-6 h-6',
    padding: 'px-6',
    gap: 'gap-2'
  },
  large: {
    container: 'h-[96px]',
    label: 'headline-small',
    iconSize: 'text-[32px]',
    iconContainerSize: 'w-[32px] h-[32px]',
    padding: 'px-12',
    gap: 'gap-3'
  },
  xlarge: {
    container: 'h-[136px]',
    label: 'headline-large',
    iconSize: 'text-[40px]',
    iconContainerSize: 'w-[40px] h-[40px]',
    padding: 'px-16',
    gap: 'gap-4'
  },
  // ── UI Kit sizes (Figma node 8189-9122) ──────────────────────
  'ui-default': {
    container: 'h-[48px]',
    label: 'body-medium',
    iconSize: 'text-[20px]',
    iconContainerSize: 'w-[20px] h-[20px]',
    padding: 'px-4',
    gap: 'gap-2'
  },
  'ui-small': {
    container: 'h-[36px]',
    label: 'body-medium',
    iconSize: 'text-[20px]',
    iconContainerSize: 'w-[20px] h-[20px]',
    padding: 'px-3',
    gap: 'gap-2'
  },
  'ui-xsmall': {
    container: 'h-[24px]',
    label: 'body-small',
    iconSize: 'text-[18px]',
    iconContainerSize: 'w-[18px] h-[18px]',
    padding: 'px-2',
    gap: 'gap-1.5'
  },
};

// Base styles applied to all buttons
const baseStyles = 'relative inline-flex items-center justify-center no-underline transition-[border-radius,box-shadow,background-color,color] focus:outline-none disabled:pointer-events-none overflow-hidden';

// Styles for each variant, including colors, shadows, and disabled states
const variantStyles = {
  // ── Legacy / M3 variants ───────────────────────────────────────────────────
  // Focus ring via Tailwind ring-* utilities
  elevated:           'bg-surface-container-low text-primary shadow-elevation-1 disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  filled:             'bg-primary text-on-primary shadow-none hover:shadow-sm disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'filled-secondary': 'bg-secondary text-on-secondary shadow-none hover:shadow-sm disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  tonal:              'bg-secondary-container text-on-secondary-container shadow-none hover:shadow-sm disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  outlined:           'border border-outline-variant text-primary shadow-none disabled:border-outline-variant disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  text:               'text-primary shadow-none disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'gm2-raised':       'bg-surface text-primary shadow-elevation-1 hover:shadow-elevation-2 disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'gm2-filled':       'bg-primary text-on-primary shadow-elevation-1 hover:shadow-elevation-2 disabled:shadow-none disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'gm2-outlined':     'border border-outline text-primary shadow-none disabled:border-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'gm2-text':         'text-primary shadow-none disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'on-white':         'bg-surface-container-high text-on-surface shadow-none hover:bg-surface-container-highest disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'on-surface-lighter': 'bg-surface-container-low text-on-surface shadow-none hover:bg-surface disabled:bg-on-surface-12 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'outlined-dark':    'border border-outline-variant text-on-surface shadow-none disabled:border-outline-variant disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  workspace:          'text-primary shadow-none hover:bg-on-secondary-8 disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  'gemini-enterprise':'text-primary shadow-none disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  // Alias used internally by ButtonGroup — maps to text style
  'standard':         'text-primary shadow-none disabled:text-on-surface-38 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:ring-primary',
  // ── UI Kit variants (Figma node 8189-9122) ───────────────────
  // Focus ring handled via button--kit-focus-ring CSS class (::before pseudo-element).
  // State layer via ui-state-layer (already in variantStyles string).
  'accent':         'bg-ui-accent text-ui-on-surface ui-state-layer disabled:!bg-ui-state-disabled disabled:!text-ui-state-disabled-label',
  'tonal-kit': 'bg-ui-surface-dim dark:bg-ui-surface-bright text-ui-on-surface ui-state-layer disabled:!bg-ui-state-disabled disabled:!text-ui-state-disabled-label',
  // A dialog's tonal confirm or lone action: surface-dim in light and dark, the same as `tonal-kit` with
  // `ADK_TONAL_ON_DIALOG`.
  'tonal-dialog': 'bg-ui-surface-dim text-ui-on-surface ui-state-layer disabled:!bg-ui-state-disabled disabled:!text-ui-state-disabled-label',
  'bright':         'bg-ui-surface-bright text-ui-on-surface backdrop-blur-[28px] ui-state-layer disabled:!bg-ui-state-disabled disabled:!text-ui-state-disabled-label',
  'on-surface':     'bg-transparent text-ui-on-surface ui-state-layer disabled:!text-ui-state-disabled-label',
  'translucent':    'btn-translucent bg-[color-mix(in_srgb,var(--sys-color-surface)_60%,transparent)] text-ui-on-surface backdrop-blur-[50px] ui-state-layer disabled:!text-[color-mix(in_srgb,var(--sys-color-on-surface)_38%,transparent)]',
  // A dialog's destructive confirm (Delete, Discard): the UI kit error fill with a surface-bright label.
  'destructive':    'bg-ui-error text-ui-surface-bright ui-state-layer disabled:!bg-ui-state-disabled disabled:!text-ui-state-disabled-label',
  // A destructive action that is not the dialog's confirm (Disconnect beside Save): error ink on no fill.
  'on-surface-destructive': 'bg-transparent text-ui-error ui-state-layer disabled:!text-ui-state-disabled-label',
};

type ButtonSize = keyof typeof sizeStyles;
type ButtonVariant = keyof typeof variantStyles;

// UI kit icon-aware padding, scaled per size (Figma: the icon side is one step
// tighter than the text side). leading icon → pl = icon side / pr = text side;
// trailing icon → pl = text side / pr = icon side. Falls back to the Default
// (12/16) values for any non-kit size paired with a UI kit variant.
const kitIconPadding: Partial<Record<ButtonSize, { leading: string; trailing: string }>> = {
  'ui-default': { leading: 'pl-3 pr-4', trailing: 'pl-4 pr-3' }, // icon 12 / text 16
  'ui-small':   { leading: 'pl-2 pr-3', trailing: 'pl-3 pr-2' }, // icon 8  / text 12
  'ui-xsmall':  { leading: 'pl-1 pr-2', trailing: 'pl-2 pr-1' }, // icon 4  / text 8
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant: ButtonVariant;
  icon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  size?: ButtonSize;
  /** Only meaningful for 'tonal-kit' and 'on-surface' UI kit variants */
  selected?: boolean;
  /** When set and enabled, renders an `<a>` styled as the button so links support middle-click and URL preview. */
  href?: string;
  target?: React.HTMLAttributeAnchorTarget;
  rel?: string;
}

export const Button = React.forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(({
  variant = 'gemini-enterprise',
  icon,
  trailingIcon,
  size = 'small',
  selected = false,
  children,
  className,
  href,
  target,
  rel,
  ...props
}, ref) => {
  const styles = sizeStyles[size];
  const isGm2 = variant.startsWith('gm2-');
  const isKitVariant = KIT_VARIANTS.has(variant as KitVariant);

  const sizedIcon = icon && React.isValidElement<{ className?: string }>(icon)
    ? React.cloneElement(icon, { className: cn(icon.props.className, styles.iconSize) })
    : null;

  const sizedTrailingIcon = trailingIcon && React.isValidElement<{ className?: string }>(trailingIcon)
    ? React.cloneElement(trailingIcon, { className: cn(trailingIcon.props.className, styles.iconSize) })
    : trailingIcon;

  // UI kit variants use asymmetric padding when icons are present (Figma spec):
  // the icon side is one step tighter than the text side, scaled per size via
  // kitIconPadding. Label-only buttons use the uniform per-size styles.padding.
  const iconPad = kitIconPadding[size];
  const kitPadding = isKitVariant
    ? sizedIcon
      ? (iconPad?.leading ?? 'pl-3 pr-4')
      : trailingIcon
        ? (iconPad?.trailing ?? 'pl-4 pr-3')
        : styles.padding
    : null;

  const isLink = Boolean(href) && !props.disabled;
  const classes = cn(
    baseStyles,
    variantStyles[variant],
    styles.container,
    kitPadding ?? styles.padding,
    styles.gap,
    // State layer: UI kit variants use ui-state-layer (declared in variantStyles above).
    // Legacy variants get button--state-layer, except on-surface-lighter and workspace.
    !isKitVariant && !props.disabled && variant !== 'on-surface-lighter' && variant !== 'workspace' && 'button--state-layer',
    // Focus ring: UI kit uses ::before pseudo-element class; legacy uses ring-* in variantStyles.
    isKitVariant && 'button--kit-focus-ring',
    // Border radius + easing
    isGm2 ? 'rounded-extra-small ease-[cubic-bezier(0.23,1,0.32,1)] duration-short3' : 'rounded-full ease-[cubic-bezier(0.23,1,0.32,1)] duration-short3',
    // Selected state (tonal-kit and on-surface only)
    isKitVariant && selected && kitSelectedStyles[variant as KitVariant],
    className
  );
  const content = (
    <>
      {sizedIcon && (
        <span className={cn('inline-flex items-center justify-center', styles.iconContainerSize)} style={{ color: 'inherit' }}>
          {sizedIcon}
        </span>
      )}
      {children && (
        <span className={cn('truncate', styles.label, isGm2 && 'uppercase')} style={{ color: 'inherit' }}>
          {children}
        </span>
      )}
      {trailingIcon && (
        <span className={cn('inline-flex items-center justify-center', styles.iconContainerSize)} style={{ color: 'inherit' }}>
          {sizedTrailingIcon}
        </span>
      )}
    </>
  );

  if (isLink) {
    const { type: _type, disabled: _disabled, ...anchorProps } = props;
    const resolvedRel = rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined);
    return (
      <a
        ref={ref as React.Ref<HTMLAnchorElement>}
        href={href}
        target={target}
        rel={resolvedRel}
        className={classes}
        // The kit variant, for owners that read a rendered footer (the dialog's initial focus, its footer audit).
        data-variant={isKitVariant ? variant : undefined}
        {...(anchorProps as unknown as React.AnchorHTMLAttributes<HTMLAnchorElement>)}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      ref={ref as React.Ref<HTMLButtonElement>}
      className={classes}
      // The kit variant, for owners that read a rendered footer (the dialog's initial focus, its footer audit).
      data-variant={isKitVariant ? variant : undefined}
      {...props}
    >
      {content}
    </button>
  );
});
Button.displayName = 'Button';
