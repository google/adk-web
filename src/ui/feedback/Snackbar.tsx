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
import { Button } from '../foundation/Button.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { ACC_ACTION_GLYPH } from '../shared/HeaderIconButton.tsx';
import { BUTTON_DISMISS } from '../../copy.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface SnackbarSurfaceProps {
  /** The message. Rendered as Body M in the on-surface color. */
  message: React.ReactNode;
  /** Optional text action — renders a Small (ui-small) tonal button. */
  actionLabel?: string;
  onActionClick?: () => void;
  /** Optional icon action — renders a Small (ui-small) tonal icon button. */
  actionIcon?: string;
  /** The icon action's accessible name, also its tooltip. */
  actionIconLabel?: string;
  onActionIconClick?: () => void;
  /** Show the trailing close (dismiss) icon button. */
  showDismiss?: boolean;
  onDismiss?: () => void;
  /** Two-line layout (80px tall) instead of the single-line 60px layout. */
  twoLine?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Ids and data attributes for the box, the message and the text action (the toast pattern stamps its parts here). */
  slotAttrs?: SnackbarSlotAttrs;
}

type SlotAttrs = { id?: string } & { [name: `data-${string}`]: string | undefined };
/** Attributes the toast pattern puts on the surface's parts. */
export interface SnackbarSlotAttrs {
  root?: SlotAttrs;
  message?: SlotAttrs;
  action?: SlotAttrs;
}

/**
 * SnackbarSurface — the visual snackbar box: the surface look of the toast pattern. Render this directly when
 * you need a static, inline snackbar (e.g. the UI Library demo gallery);
 * show a real toast through the toast pattern (`toast.show`, `src/sdk/patterns/toast/`), which draws this box.
 * The box is not a live region: the toast host announces each message once, through the SDK announcer.
 *
 * UI kit spec: `surface-bright` container, the level-1 float shadow (`shadow-ui-1`: 4% light, 28% dark),
 * `rounded-large` (16px), Body M text in `on-surface`, Small buttons.
 * Single-line snackbars are 60px tall; two-line snackbars are 80px tall.
 * Tokens carry both light + dark values, so it themes automatically.
 */
export const SnackbarSurface = React.forwardRef<HTMLDivElement, SnackbarSurfaceProps>(({
  message,
  actionLabel,
  onActionClick,
  actionIcon,
  actionIconLabel,
  onActionIconClick,
  showDismiss = false,
  onDismiss,
  twoLine = false,
  className,
  style,
  slotAttrs,
}, ref) => {
  const hasControls = Boolean(
    (actionLabel && onActionClick) || (actionIcon && onActionIconClick) || showDismiss
  );

  return (
    <div
      {...slotAttrs?.root}
      ref={ref}
      className={cn(
        // column-gap: 8px between the message and the trailing controls.
        'w-full flex items-center justify-between gap-x-2',
        'bg-ui-surface-bright text-ui-on-surface rounded-large shadow-ui-1',
        // Container padding (top, right, bottom, left). Heights are box-border,
        // so the fixed 60/80px and the padding coexist.
        twoLine
          ? 'min-h-[80px] py-4 pr-4 pl-5'  // 16, 16, 16, 20
          : 'h-[60px] py-3 pr-4 pl-5',      // 12, 16, 12, 20
        className
      )}
      style={style}
    >
      <div
        {...slotAttrs?.message}
        className={cn(
          'body-medium flex-1 text-ui-on-surface',
          !twoLine && 'truncate'
        )}
      >
        {message}
      </div>
      {hasControls && (
        <div className="flex items-center flex-shrink-0 gap-2">
          {actionLabel && onActionClick && (
            <Button {...slotAttrs?.action} variant="tonal-kit" size="ui-small" onClick={onActionClick}>
              {actionLabel}
            </Button>
          )}
          {/* Icon-only, so each names itself in the kit tooltip. */}
          {actionIcon && onActionIconClick && (
            <Tooltip content={actionIconLabel} disabled={!actionIconLabel}>
              <IconButton variant="tonal-kit" size="ui-small" onClick={onActionIconClick} aria-label={actionIconLabel}>
                <Icon size={ACC_ACTION_GLYPH}>{actionIcon}</Icon>
              </IconButton>
            </Tooltip>
          )}
          {showDismiss && (
            <Tooltip content={BUTTON_DISMISS}>
              <IconButton
                variant="tonal-kit"
                size="ui-small"
                onClick={onDismiss}
                aria-label={BUTTON_DISMISS}
              >
                <Icon size={ACC_ACTION_GLYPH}>close</Icon>
              </IconButton>
            </Tooltip>
          )}
        </div>
      )}
    </div>
  );
});
SnackbarSurface.displayName = 'SnackbarSurface';
