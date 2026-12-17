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
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../foundation/Button.tsx';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { PanelIconButton } from './PanelIconButton.tsx';
import { TAB_TOOLBAR_COMPACT_BELOW, useExpandedWidth } from './useElementWidth.ts';

/**
 * The tab toolbar's row: 44px, 12px sides (on the header's 12px edge, under the
 * collapse square), the one hairline that separates the expanded view's chrome from
 * the tab's content.
 */
const TAB_TOOLBAR_CLASS = 'flex h-11 shrink-0 items-center gap-3 border-b border-ui-on-surface-low px-3';
/** Context text in the toolbar: Body S muted, truncating. */
export const TAB_TOOLBAR_TEXT_CLASS = 'min-w-0 truncate body-small text-ui-on-surface-variant';
/** UI kit tonal is surface-dim in dark too; Button's dark surface-bright would vanish on the card. */
const TONAL_DARK_FIX = 'dark:enabled:!bg-ui-surface-dim';

interface TabToolbarProps {
  id: string;
  /** Left: the tab's context (status, version, name). Truncates first. */
  start?: React.ReactNode;
  /** Right: the tab's actions. Icon-only ones first, a labeled one at the end. */
  end?: React.ReactNode;
}

/**
 * The second bar of the expanded view, under the tabs: only the active tab's
 * own controls, context on the left and actions on the right.
 */
export const TabToolbar: React.FC<TabToolbarProps> = ({ id, start, end }) => (
  <div id={id} data-tab-toolbar="" className={TAB_TOOLBAR_CLASS}>
    <div className="flex min-w-0 flex-1 items-center gap-2">{start}</div>
    {end && <div className="flex shrink-0 items-center gap-2">{end}</div>}
  </div>
);

/** The toolbar is narrow: labeled actions (but the accent one) turn into icon buttons. */
export const useToolbarCompact = () => useExpandedWidth() < TAB_TOOLBAR_COMPACT_BELOW;

interface ToolbarActionProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'id'> {
  id: string;
  icon: string;
  label: string;
  /** `accent` is the tab's one commitment and keeps its label when narrow. */
  variant?: 'on-surface' | 'tonal' | 'accent';
  /** Show the glyph inside a labeled button too (Deploy). */
  showIcon?: boolean;
  compact?: boolean;
  /** Tooltip on the labeled form (the icon form always shows `label`). */
  tooltip?: React.ReactNode;
}

/**
 * One tab toolbar action: a 32px labeled button, or (narrow, not accent) a
 * 32px icon button with the label as its name and tooltip.
 */
export const ToolbarAction: React.FC<ToolbarActionProps> = ({
  id,
  icon,
  label,
  variant = 'on-surface',
  showIcon = false,
  compact = false,
  tooltip,
  className,
  ...rest
}) => {
  if (compact && variant !== 'accent') {
    return <PanelIconButton id={id} icon={icon} label={label} tooltip={tooltip} className={className} {...rest} />;
  }
  const button = (
    <Button
      id={id}
      type="button"
      variant={variant === 'tonal' ? 'tonal-kit' : variant}
      size="xsmall"
      icon={showIcon ? <Icon>{icon}</Icon> : undefined}
      className={cn('shrink-0', variant === 'tonal' && TONAL_DARK_FIX, className)}
      {...rest}
    >
      {label}
    </Button>
  );
  if (!tooltip) return button;
  // A disabled button fires no pointer events, so the tooltip hangs off a span.
  return (
    <Tooltip content={tooltip}>
      <span className="inline-flex">{button}</span>
    </Tooltip>
  );
};
