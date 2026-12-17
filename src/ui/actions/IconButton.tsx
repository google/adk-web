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

const iconButtonSizeStyles = {
    xxxsmall: {
        height: 'h-[20px]',
        width: { narrow: 'w-[16px]', default: 'w-[20px]', wide: 'w-[28px]' },
        iconSize: 'text-[14px]'
    },
    xxsmall: {
        height: 'h-[24px]',
        width: { narrow: 'w-[20px]', default: 'w-[24px]', wide: 'w-[32px]' },
        iconSize: 'text-[18px]'
    },
    xsmall: {
        height: 'h-[32px]',
        width: { narrow: 'w-[28px]', default: 'w-[32px]', wide: 'w-[40px]' },
        iconSize: 'text-[20px]'
    },
    small: {
        height: 'h-[40px]',
        width: { narrow: 'w-[32px]', default: 'w-[40px]', wide: 'w-[52px]' },
        iconSize: 'text-[24px]'
    },
    medium: {
        height: 'h-[56px]',
        width: { narrow: 'w-[48px]', default: 'w-[56px]', wide: 'w-[72px]' },
        iconSize: 'text-[24px]'
    },
    large: {
        height: 'h-[96px]',
        width: { narrow: 'w-[64px]', default: 'w-[96px]', wide: 'w-[128px]' },
        iconSize: 'text-[32px]'
    },
    xlarge: {
        height: 'h-[136px]',
        width: { narrow: 'w-[104px]', default: 'w-[136px]', wide: 'w-[184px]' },
        iconSize: 'text-[40px]'
    },
    // UI Kit sizes (Figma node 8189-9336)
    // Default = 48×48, Small = 36×36, XSmall = 24×24
    // Stroke weight is not set here: <Icon> derives it from the rendered icon
    // size via the UI kit ramp (28px → 260, 24px → 300, 16px → 330), so an
    // icon given its own size (e.g. ActionBar's 20px → 320) still gets the
    // right weight, and Google fallback glyphs keep their lighter offset.
    'ui-default': {
        height: 'h-[48px]',
        width: { narrow: 'w-[40px]', default: 'w-[48px]', wide: 'w-[60px]' },
        iconSize: 'text-[28px]'
    },
    'ui-small': {
        height: 'h-[36px]',
        width: { narrow: 'w-[28px]', default: 'w-[36px]', wide: 'w-[48px]' },
        iconSize: 'text-[24px]'
    },
    'ui-xsmall': {
        height: 'h-[24px]',
        width: { narrow: 'w-[20px]', default: 'w-[24px]', wide: 'w-[32px]' },
        iconSize: 'text-[16px]'
    },
    // The chat box's controls (composer-from-design-layer.md: "42px controls 11px from the box's edges"): 42px with
    // the 24px glyph. Use it through `ComposerIconButton` (src/ui/prompt/PromptActions.tsx), not at a call site.
    composer: {
        height: 'h-[42px]',
        width: { narrow: 'w-[36px]', default: 'w-[42px]', wide: 'w-[48px]' },
        iconSize: 'text-[24px]'
    }
};
export type IconButtonSize = keyof typeof iconButtonSizeStyles;
type IconButtonWidth = 'narrow' | 'default' | 'wide';

// UI kit variants use:
//  - A dedicated CSS class for the external focus ring (::before, 3px black stroke, inset -5px)
//  - Their own hover/pressed scrim via ::after in CSS (class: ui-state-layer)
//  - No button--state-layer (that uses currentColor which is wrong for these variants)
const KIT_VARIANTS = new Set([
    'tonal-kit',
    'accent',
    'bright',
    'on-surface',
    'translucent',
] as const);

// Variants that skip button--state-layer entirely (they manage hover themselves)
const CUSTOM_HOVER_VARIANTS = new Set([
    'workspace',
    'gemini-enterprise',
    'tonal-kit',
    'accent',
    'bright',
    'on-surface',
    'translucent',
] as const);

const iconButtonVariantStyles = {
    // ── Legacy variants, mapped onto UI kit color roles ────────────────────
    // UI kit icon buttons draw their glyph in On Surface (Storybook has no
    // muted icon-button ink), so the transparent variants use on-surface too.
    // Disabled glyphs use the 38% disabled-label token; standard / outlined /
    // standard-blue hover through button--state-layer (currentColor 8% / 12%).
    standard: {
        base: 'text-ui-on-surface',
        disabled: 'disabled:text-ui-state-disabled-label',
        selected: ''
    },
    filled: {
        base: 'bg-ui-accent text-ui-on-surface',
        disabled: 'disabled:bg-ui-state-disabled disabled:text-ui-state-disabled-label',
        selected: ''
    },
    tonal: {
        base: 'bg-ui-surface-dim text-ui-on-surface',
        disabled: 'disabled:bg-ui-state-disabled disabled:text-ui-state-disabled-label',
        selected: ''
    },
    outlined: {
        base: 'border border-ui-on-surface-low text-ui-on-surface',
        disabled: 'disabled:border-ui-on-surface-low disabled:text-ui-state-disabled-label',
        selected: ''
    },
    workspace: {
        base: 'text-ui-on-surface hover:bg-ui-state-hover active:bg-ui-state-pressed',
        disabled: 'disabled:text-ui-state-disabled-label',
        selected: ''
    },
    'standard-blue': {
        base: 'text-[color:var(--sys-color-accent-fixed)]',
        disabled: 'disabled:text-ui-state-disabled-label',
        selected: ''
    },
    'gemini-enterprise': {
        base: 'text-ui-on-surface hover:bg-ui-state-hover active:bg-ui-state-pressed',
        disabled: 'disabled:text-ui-state-disabled-label',
        selected: ''
    },

    // ── UI Kit variants (Figma node 8189-9336) ──────────────────
    //
    // Hover/pressed scrims are handled by `ui-state-layer` CSS class (::after
    // pseudo-element using black at 8% / 12% opacity), defined in index.css.
    //
    // Disabled: shell gets rgba(0,0,0,0.12) via disabled: classes; icon gets
    //           opacity-38 applied directly to children in the render function.
    //
    // Selected: accent-container fill (#DCF1FF light / #192967 dark) — only Tonal
    //           and On Surface have a selected state. On hover the fill deepens to
    //           `accent` so a selected button still reads a hover state (the 8%
    //           state-layer scrim alone is imperceptible over the tinted fill).

    // Tonal: --sys-color-surface-dim (#F2F0F0 light / #171717 dark)
    // Disabled: shell uses ui-state-disabled; icon uses 38% opacity (applied to children in render)
    'tonal-kit': {
        base: 'bg-ui-surface-dim text-ui-on-surface ui-state-layer',
        disabled: 'disabled:!bg-ui-state-disabled disabled:!text-ui-on-surface',
        selected: '!bg-ui-accent-container hover:!bg-ui-accent'
    },

    // Accent: --sys-color-accent (#9DD2FF light / #1F3B9B dark)
    accent: {
        base: 'bg-ui-accent text-ui-on-surface ui-state-layer',
        disabled: 'disabled:!bg-ui-state-disabled disabled:!text-ui-on-surface',
        selected: ''
    },

    // Bright — surface-bright base (white light / #1F1F1F dark) + backdrop-blur-[28px].
    bright: {
        base: 'bg-ui-surface-bright text-ui-on-surface backdrop-blur-[28px] ui-state-layer',
        disabled: 'disabled:!bg-ui-state-disabled disabled:!text-ui-on-surface',
        selected: ''
    },

    // On Surface — transparent at rest; scrim on hover/pressed via ui-state-layer.
    // It has no container, so disabled stays transparent: only the glyph dims (38%).
    'on-surface': {
        base: 'bg-transparent text-ui-on-surface ui-state-layer',
        disabled: 'disabled:!bg-transparent disabled:!text-ui-on-surface',
        selected: '!bg-ui-accent-container hover:!bg-ui-accent'
    },

    // Translucent — white at 60% opacity + backdrop-blur-[50px].
    // Figma: Fill Layer (bg #FFFFFF, opacity 0.6) + effect blur(50px).
    // Surface mixed to 60% gives the frosted tint; backdrop-blur-[50px] blurs content behind.
    translucent: {
        base: 'btn-translucent bg-[color-mix(in_srgb,var(--sys-color-surface)_60%,transparent)] text-ui-on-surface backdrop-blur-[50px] ui-state-layer',
        disabled: 'disabled:!bg-ui-state-disabled disabled:!text-ui-on-surface',
        selected: ''
    }
} as const;

type IconButtonVariant = keyof typeof iconButtonVariantStyles;

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    size?: IconButtonSize;
    variant?: IconButtonVariant;
    width?: IconButtonWidth;
    /** Legacy: adds the accent-container fill. For UI kit variants (tonal-kit / on-surface), use `selected` instead. */
    active?: boolean;
    /** For tonal-kit and on-surface variants: renders the selected `accent-container`
     *  fill, which deepens to `accent` on hover so the selected state still has a hover. */
    selected?: boolean;
    as?: React.ElementType;
    href?: string;
    target?: React.HTMLAttributeAnchorTarget;
    rel?: string;
}

/**
 * Normalizes size strings for lookup. Handles legacy hyphenated aliases like
 * 'x-small' → 'xsmall', while preserving intentionally-hyphenated UI kit
 * size keys like 'ui-default', 'ui-small', 'ui-xsmall'.
 */
const normalizeSize = (size: string): IconButtonSize => {
    // UI kit sizes are prefixed with 'ui-' — preserve them as-is
    if (size.startsWith('ui-')) return size as IconButtonSize;
    // Strip hyphens from legacy aliases (e.g. 'x-small' → 'xsmall')
    return size.replace(/-/g, '') as IconButtonSize;
};

export const IconButton = React.forwardRef<HTMLButtonElement | HTMLElement, IconButtonProps>(({
    children,
    className,
    size = 'small',
    variant = 'standard',
    width = 'default',
    active,
    selected,
    as = 'button',
    href,
    target,
    rel,
    ...props
}, ref) => {
    const isLink = Boolean(href) && !props.disabled;
    const Component = isLink && as === 'button' ? 'a' : as;
    const normalizedSize = normalizeSize(size);
    const sizeStyle = iconButtonSizeStyles[normalizedSize] || iconButtonSizeStyles.small;
    const widthClass = sizeStyle.width[width];
    const variantStyle = iconButtonVariantStyles[variant] || iconButtonVariantStyles.standard;
    const isKitVariant = KIT_VARIANTS.has(variant as any);
    const useStateLayer = !props.disabled
        && !className?.includes('no-state-layer')
        && !CUSTOM_HOVER_VARIANTS.has(variant as any);

    // UI kit disabled: icon children get 38% opacity
    const iconOpacity = (isKitVariant && props.disabled) ? 'opacity-[0.38]' : undefined;

    const sizedChildren = React.Children.map(children, child => {
        if (!React.isValidElement<{ className?: string }>(child)) {
            return child;
        }
        return React.cloneElement(child, {
            className: cn(child.props.className, sizeStyle.iconSize, iconOpacity),
        } as React.HTMLAttributes<HTMLElement>);
    });

    // Selected fill for UI kit variants that support it
    const selectedClass = (selected && isKitVariant)
        ? variantStyle.selected || ''
        : undefined;
    const isBareIconCta =
        !active &&
        !selected &&
        (variant === 'on-surface' ||
            variant === 'standard' ||
            variant === 'workspace' ||
            variant === 'gemini-enterprise' ||
            variant === 'standard-blue');

    const renderProps = isLink
        ? (() => {
            const { type: _type, disabled: _disabled, ...rest } = props;
            return {
                ...rest,
                href,
                target,
                rel: rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined),
            };
        })()
        : props;

    return (
        <Component
            ref={ref as any}
            data-icon-cta={isBareIconCta ? '' : undefined}
            {...renderProps}
            className={cn(
                'relative inline-flex items-center justify-center overflow-hidden no-underline',
                !className?.includes('rounded-') && 'rounded-full',
                'transition-[border-radius,background-color,color,opacity] duration-short3 ease-[cubic-bezier(0.23,1,0.32,1)] focus:outline-none',
                'disabled:pointer-events-none',
                useStateLayer && 'button--state-layer',
                // UI kit external focus ring (::before, 3px black stroke, inset -5px)
                isKitVariant && 'icon-button--kit-focus-ring',
                // Legacy active prop
                active && 'bg-ui-accent-container',
                // UI kit selected state override
                selectedClass,
                sizeStyle.height,
                widthClass,
                variantStyle.base,
                variantStyle.disabled,
                className
            )}
        >
            {sizedChildren}
        </Component>
    );
});
IconButton.displayName = 'IconButton';
