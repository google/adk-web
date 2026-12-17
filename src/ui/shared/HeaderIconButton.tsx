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
import { IconButton, type IconButtonProps } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

export interface HeaderIconButtonProps
  extends Omit<IconButtonProps, 'children' | 'variant' | 'size' | 'selected' | 'id'> {
  /** Unique DOM id (e.g. `adk-header-settings`). */
  id: string;
  /**
   * Material Symbols Rounded ligature, e.g. `tune` or `sync_alt`, or a custom SVG glyph that
   * draws in `currentColor` and takes `size`.
   * A custom glyph gets the button's glyph size and ink, like a ligature.
   */
  icon: string | React.ReactElement<{ size?: number }>;
  /** Accessible name; also the tooltip text unless `tooltip` is given. */
  label: string;
  tooltip?: React.ReactNode;
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right';
  /** Pressed look (12% state layer), e.g. while its menu is open. Suppresses the tooltip. */
  pressed?: boolean;
  /** Mirror the glyph (e.g. a rail glyph used for a right-hand panel). */
  mirrored?: boolean;
  /**
   * `action` (default): the shared spec below. `panel`: the canvas header only:
   * a 32px button with an 18px glyph in full ink.
   * `toolbar`: an icon among labeled text buttons (the fleet tables' search beside their filter
   * buttons): the action button and ink with an
   * 18px glyph, whose ink sits on the labels' cap height.
   */
  size?: 'action' | 'panel' | 'toolbar';
  /**
   * `quiet` (default): no container at rest, the glyph in primary `on-surface` ink.
   * `tonal`: the UI kit tonal icon button, a filled circle with the glyph in primary ink, one step more pronounced,
   * for the one action a row leads to (the Extensions catalog's Install).
   */
  tone?: 'quiet' | 'tonal';
  /**
   * Why the action cannot run now ("A view keeps at least one section"). Set: the button is `aria-disabled` (it keeps
   * its place in the tab order and its focus), paints the disabled ink with no state layer, shows this line as its
   * tooltip, and a press does nothing. Unset (default): the button acts.
   */
  disabledReason?: string;
  /**
   * `action` (default): the 36px icon button above. `inline`: an icon action that follows a label as one unit with it
   * (a view tab's More, `MoreMenu look="inline"` in `SubTabs trailingAt="label"`): no circle, fill or state layer of its
   * own, since its host lights the pair; a 20px by 36px target with the glyph at its center and an invisible 36px reach
   * from its start; muted ink at rest, full ink on hover, keyboard focus, while pressed and while its popup is open; the
   * keyboard ring a 12px by 28px capsule around the glyph. Tooltip, `disabledReason` and the touch reach stay the
   * owner's.
   */
  look?: 'action' | 'inline';
}

/**
 * Every icon-only action control across headers, section bars, panels, cards, tables, and toolbars:
 * a 36px on-surface button with a 20px glyph in primary ink (`text-ui-on-surface`).
 */
export const ACC_ACTION_BUTTON_SIZE = 'ui-small' as const;
export const ACC_ACTION_GLYPH = 20;
/** Primary ink (`on-surface`) in every enabled state; hover and press paint the neutral `ui-state-layer`. */
export const ACC_ACTION_INK = 'text-ui-on-surface';
/** The canvas header (`size="panel"`): 32px button, 18px glyph, full ink. */
const ACC_PANEL_ACTION_GLYPH = 18;
export const ACC_PANEL_ACTION_INK = 'text-ui-on-surface';
/**
 * `size="toolbar"`: the action button and ink with an 18px glyph. Beside Body M labels a 20px
 * `search` measured a 15px ink box against their 11.6px caps; at 18px it measures 13px.
 */
const ACC_TOOLBAR_ACTION_GLYPH = 18;
/** `disabledReason`: the disabled ink, the plain cursor and no state layer, while the button keeps focus and its tooltip. */
const ACTION_DISABLED = 'aria-disabled:cursor-default aria-disabled:text-ui-state-disabled-label aria-disabled:after:!opacity-0';
/**
 * `look="inline"`: a 20px by 36px target with no state layer, the glyph centered in it, and an invisible 36px reach from
 * its start (`after:`); ink and the ring carry its states (150ms), the host's state layer its hover. The keyboard ring
 * is a 12px by 28px capsule around the glyph (`before:`), so it clears the label it follows by the same 2.5px it clears
 * the glyph by.
 */
export const ACC_INLINE_ACTION =
  "relative flex h-9 w-5 shrink-0 items-center justify-center rounded-full text-ui-on-surface-variant transition-colors duration-short3 ease-standard hover:text-ui-on-surface aria-expanded:text-ui-on-surface aria-pressed:text-ui-on-surface focus:outline-none focus-visible:text-ui-on-surface motion-reduce:transition-none before:pointer-events-none before:absolute before:inset-1 before:rounded-full before:content-[''] focus-visible:before:outline focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-ui-on-surface after:absolute after:inset-y-0 after:start-0 after:w-9 after:content-['']";
/** `look="inline"` with `disabledReason`: the disabled ink in every state. */
const INLINE_DISABLED = 'aria-disabled:cursor-default aria-disabled:!text-ui-state-disabled-label';

/**
 * A standalone header or section action icon: no fill, border or tonal container at rest —
 * only the UI kit hover/press state layer — with a primary-ink 20px glyph
 * (`ACC_ACTION_*`) and a tooltip. Use it for every top-right control on pages and sections
 * (page-specific actions passed to `AccPageHeader.actions` included) so the
 * row stays uniform.
 */
export const HeaderIconButton: React.FC<HeaderIconButtonProps> = ({
  id,
  icon,
  label,
  tooltip,
  tooltipPlacement,
  pressed = false,
  mirrored = false,
  size = 'action',
  tone = 'quiet',
  disabledReason,
  look = 'action',
  className,
  onClick,
  ...buttonProps
}) => {
  const panel = size === 'panel';
  const tonal = tone === 'tonal';
  const glyph = panel ? ACC_PANEL_ACTION_GLYPH : size === 'toolbar' ? ACC_TOOLBAR_ACTION_GLYPH : ACC_ACTION_GLYPH;
  if (look === 'inline') {
    // The kit `IconButton` always draws its circle, state layer and 36px box, so the inline look is the owner's own
    // button; everything else (name, tooltip, `disabledReason`, `pressed`, the glyph) is shared with the action look.
    // It is never a link: the kit's link props (`href`, `target`, `rel`) belong to the action look alone.
    const { width: _width, active: _active, as: _as, href: _href, target: _target, rel: _rel, ...inlineProps } = buttonProps;
    return (
      <Tooltip content={disabledReason ?? tooltip ?? label} placement={tooltipPlacement} disabled={pressed}>
        <button
          {...inlineProps}
          id={id}
          type="button"
          aria-label={label}
          aria-disabled={disabledReason ? true : buttonProps['aria-disabled']}
          onClick={disabledReason ? undefined : onClick}
          className={cn(ACC_INLINE_ACTION, pressed && '!text-ui-on-surface', disabledReason && INLINE_DISABLED, 'acc-touch-coarse', className)}
        >
          {typeof icon === 'string' ? (
            <Icon size={ACC_ACTION_GLYPH} style={mirrored ? { transform: 'scaleX(-1)' } : undefined}>
              {icon}
            </Icon>
          ) : (
            <span className="flex" style={mirrored ? { transform: 'scaleX(-1)' } : undefined}>
              {React.cloneElement(icon, { size: ACC_ACTION_GLYPH })}
            </span>
          )}
        </button>
      </Tooltip>
    );
  }
  const isLink = Boolean(buttonProps.href) && !buttonProps.disabled;
  return (
    <Tooltip content={disabledReason ?? tooltip ?? label} placement={tooltipPlacement} disabled={pressed}>
      <IconButton
        {...buttonProps}
        id={id}
        type={isLink ? undefined : 'button'}
        aria-disabled={disabledReason ? true : buttonProps['aria-disabled']}
        onClick={disabledReason ? undefined : onClick}
        variant={tonal ? 'tonal-kit' : 'on-surface'}
        size={panel ? 'xsmall' : ACC_ACTION_BUTTON_SIZE}
        aria-label={label}
        className={cn('shrink-0', panel || tonal ? ACC_PANEL_ACTION_INK : ACC_ACTION_INK, pressed && 'bg-ui-state-pressed', disabledReason && ACTION_DISABLED, 'acc-touch-coarse', className)}
      >
        {typeof icon === 'string' ? (
          <Icon size={glyph} style={mirrored ? { transform: 'scaleX(-1)' } : undefined}>
            {icon}
          </Icon>
        ) : (
          <span className="flex" style={mirrored ? { transform: 'scaleX(-1)' } : undefined}>
            {React.cloneElement(icon, { size: glyph })}
          </span>
        )}
      </IconButton>
    </Tooltip>
  );
};
