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

import React, { useContext } from 'react';
import { cn } from '../../../lib/utils.ts';
import { useStableId } from '../../../sdk/react/useStableId.ts';
import { ChipGroupContext } from './chipGroupContext.ts';

/**
 * Chip — a compact entity / mention chip.
 *
 * A pill that pairs an optional leading visual (app logo, avatar, agent icon,
 * file/skill glyph) with a text label. Used inline to represent a connected
 * app, person, agent, skill, or file (see the Chips demo).
 *
 * Styling:
 *   - resting fill: `surface` prop (default `bg-ui-surface-dim`)
 *   - hover: `bg-ui-state-hover` (`--sys-color-state-hover`),
 *     applied as a state layer over the resting fill
 *   - label: `body-medium` / `text-ui-on-surface`
 *   - shape: full pill (`rounded-full`)
 *
 * All colors use semantic system tokens, so light and dark modes adapt automatically.
 *
 * Inside a `ChipGroup` an interactive chip joins the group's one Tab stop (the
 * SDK's roving focus); alone it is its own Tab stop, as before.
 */
interface ChipProps extends Omit<React.HTMLAttributes<HTMLElement>, 'children'> {
  /** Text label shown in the chip. */
  label: string;
  /**
   * Optional leading visual (icon / avatar / logo). Whatever you pass is
   * centered inside a fixed 16×16 wrapper, so it can be any size up to 16px.
   */
  leading?: React.ReactNode;
  /**
   * When true (default) the chip is a focusable button with hover + focus
   * states. Set false for a static, inline display chip.
   */
  interactive?: boolean;
  /**
   * Padding on the leading (start) side of the pill. Defaults to `'md'` (4px)
   * for icon/logo leading visuals (or no leading). Use `'sm'` (2px) when the
   * leading visual fills its own bounds (e.g. an avatar) so it sits balanced
   * in the pill. The trailing side is always 4px.
   */
  startInset?: 'sm' | 'md';
  /**
   * Container fill token. Defaults to `'surface-dim'`
   * (`--sys-color-surface-dim`). Use `'on-surface-low'`
   * (`--sys-color-on-surface-low`) when the chip sits on a surface that needs
   * the translucent on-surface fill instead.
   */
  surface?: 'surface-dim' | 'on-surface-low';
  /** The chip's element (React 19 passes `ref` as a prop); a group composes it with its own. */
  ref?: React.Ref<HTMLElement>;
}

// Trailing padding is a constant 8px (`pr-2`) and the leading→label gap is a
// constant 4px (`gap-1`); the leading padding (`startInset`) and the container
// fill (`surface`) are set via the lookups below. Height hugs the content — the
// `body-medium` label's 20px line-height makes the chip 20px.
const baseClasses =
  'group relative inline-flex items-center gap-1 overflow-hidden rounded-full pr-2 align-middle';

const startInsetClasses: Record<NonNullable<ChipProps['startInset']>, string> = {
  sm: 'pl-0.5', // 2px — avatars and other visuals that fill their bounds
  md: 'pl-1', //   4px — icons/logos with internal padding, or no leading
};

const surfaceClasses: Record<NonNullable<ChipProps['surface']>, string> = {
  'surface-dim': 'bg-ui-surface-dim', // --sys-color-surface-dim (default)
  'on-surface-low': 'bg-ui-on-surface-low', // --sys-color-on-surface-low
};

export const Chip: React.FC<ChipProps> = ({
  label,
  leading,
  interactive = true,
  startInset = 'md',
  surface = 'surface-dim',
  className,
  ...rest
}) => {
  const group = useContext(ChipGroupContext);
  const key = useStableId(undefined, 'chip');
  const inner = (
    <>
      {/* Hover state layer: --sys-color-state-hover over the resting fill. */}
      {interactive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-ui-state-hover opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-active:bg-ui-state-pressed group-active:opacity-100"
        />
      )}
      {leading != null && (
        <span className="relative z-[1] flex h-4 w-4 shrink-0 items-center justify-center">
          {leading}
        </span>
      )}
      <span className="body-medium relative z-[1] whitespace-nowrap text-ui-on-surface">
        {label}
      </span>
    </>
  );

  if (interactive) {
    // In a group, the chip takes the group's tab stop, keys and ref; the caller's own props and handlers still apply.
    const ariaDisabled = rest['aria-disabled'];
    const own = (group
      ? { ...group.itemProps(key, { disabled: ariaDisabled === true || ariaDisabled === 'true' }, rest as Record<string, unknown>), 'data-sdk-part': 'chip-group-chip' }
      : rest) as React.ComponentPropsWithRef<'button'>;
    return (
      <button
        type="button"
        className={cn(
          baseClasses,
          surfaceClasses[surface],
          startInsetClasses[startInset],
          'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sys-color-accent-fixed)]',
          className,
        )}
        {...own}
      >
        {inner}
      </button>
    );
  }

  return (
    <span
      className={cn(baseClasses, surfaceClasses[surface], startInsetClasses[startInset], className)}
      {...(rest as React.HTMLAttributes<HTMLSpanElement>)}
    >
      {inner}
    </span>
  );
};

