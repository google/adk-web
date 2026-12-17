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
import { IconButton } from './IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { useRovingFocus, type UseRovingFocusResult } from '../../sdk/react/useRovingFocus.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * Density preset for an {@link ActionBar}.
 *
 *  - `desktop` — 32×32 custom icon button (the Small Icon Button overridden down
 *    from 36×36), 20px icons at weight 320, buttons flush (no gap).
 *  - `mobile`  — the 36×36 Small Icon Button used as-is, 24px "Light" (weight 300)
 *    icons, with a 12px column gap between buttons.
 *
 * Each cell is sized to match its button; inter-button spacing is controlled by
 * the preset's `gap` (column-gap on the row), not by extra room inside the cell.
 */
type ActionBarSize = 'desktop' | 'mobile';

/** Where each action's tooltip renders relative to its button. */
type ActionBarTooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

interface ActionBarAction {
    /** Unique id — also used as the React key. */
    id: string;
    /** Material Symbols Rounded ligature name (e.g. `thumb_up`). */
    icon: string;
    /** Accessible label for the icon-only button (also used as the tooltip text). */
    label: string;
    onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
}

interface ActionBarProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
    /** Primary actions, rendered left-to-right with no spacing between cells. */
    actions: ActionBarAction[];
    /**
     * Optional actions pinned to the trailing (right) edge, separated from the
     * primary actions by a flexible gap — e.g. text-to-speech on mobile.
     */
    trailingActions?: ActionBarAction[];
    /** Density preset. Defaults to `desktop`. */
    size?: ActionBarSize;
    /** Tooltip placement relative to each action button. Defaults to `bottom`. */
    tooltipPlacement?: ActionBarTooltipPlacement;
    /** Accessible name for the toolbar. */
    'aria-label'?: string;
}

const SIZE_CONFIG: Record<ActionBarSize, {
    /** Square cell that wraps each button (sized to match the button). */
    cell: string;
    /** Interactive icon button (the hover/focus target). */
    button: string;
    /** Tailwind column-gap class applied between buttons (e.g. `gap-x-3` = 12px). */
    gap: string;
    /** Icon font-size in px. <Icon> derives the stroke weight from it (20 → 320, 24 → 300). */
    iconPx: number;
}> = {
    // 32×32 button in a 32×32 cell (wrapper matches the button), 20px icons at weight 320.
    // The button base is the UI kit "Small" Icon Button (ui-small = 36×36);
    // `!w-8 !h-8` overrides this instance down to 32×32. No gap — buttons sit flush.
    desktop: { cell: 'w-8 h-8', button: '!w-8 !h-8', gap: '', iconPx: 20 },
    // The UI kit "Small" Icon Button (ui-small = 36×36) used as-is (no size override),
    // 24px "Light" (weight 300) icons, with a 12px column gap between buttons.
    mobile: { cell: 'w-9 h-9', button: '', gap: 'gap-x-3', iconPx: 24 },
};

/**
 * A roving item's ref as the kit Tooltip's child. The Tooltip calls its child's ref with null on unmount (and on
 * StrictMode's rehearsal) instead of running the cleanup the ref returned, which left an item joined twice. This runs
 * that cleanup on null (integrator request: let `useRovingFocus` do it).
 */
const tooltipChildRefs = new WeakMap<React.RefCallback<HTMLElement>, React.RefCallback<HTMLElement>>();
function tooltipChildRef(ref: React.RefCallback<HTMLElement>): React.RefCallback<HTMLElement> {
  let adapted = tooltipChildRefs.get(ref);
  if (!adapted) {
    let cleanup: (() => void) | undefined;
    adapted = (el) => {
      cleanup?.();
      cleanup = undefined;
      if (!el) return;
      const result = ref(el);
      if (typeof result === 'function') cleanup = result;
    };
    tooltipChildRefs.set(ref, adapted);
  }
  return adapted;
}

const ActionBarButton: React.FC<{
    action: ActionBarAction;
    cfg: (typeof SIZE_CONFIG)[ActionBarSize];
    placement: ActionBarTooltipPlacement;
    roving: UseRovingFocusResult;
}> = ({ action, cfg, placement, roving }) => {
    const item = roving.itemProps(action.id, { disabled: action.disabled });
    return (
    <div className={cn('flex flex-shrink-0 items-center justify-center', cfg.cell)}>
        {/* UI kit Tooltip — appears/disappears instantly (its ENTER/EXIT delays are 0). */}
        <Tooltip content={action.label} placement={placement}>
            {/* "Small" Icon Button (ui-small = 36×36); cfg.button optionally overrides the size
                (desktop → 32×32; mobile keeps the 36×36 default). */}
            <IconButton
                {...item}
                ref={tooltipChildRef(item.ref)}
                variant="on-surface"
                size="ui-small"
                aria-label={action.label}
                data-sdk-part="action-bar-action"
                onClick={action.onClick}
                disabled={action.disabled}
                className={cfg.button}
            >
                <Icon size={cfg.iconPx}>
                    {action.icon}
                </Icon>
            </IconButton>
        </Tooltip>
    </div>
    );
};

/**
 * A horizontal row of icon-only actions, used beneath chat responses and
 * generated content (good/bad feedback, regenerate, share, copy, more, etc.).
 *
 * Built on the UI kit {@link IconButton} `on-surface` variant, so every
 * button inherits the brand state layer (hover/focus/pressed scrim), the
 * external focus ring, and `--sys-color-on-surface` for both the icon and
 * its color. Two density presets are provided via {@link ActionBarSize}.
 *
 * Each action's `label` is surfaced both as the button's `aria-label` and as a
 * UI kit {@link Tooltip} on hover/focus. The shared Tooltip has zero enter/exit
 * delay, so tips appear and disappear instantly.
 *
 * A toolbar on the SDK's roving focus (`useRovingFocus`): the bar is one Tab stop
 * (the action focused last, else the first); Left and Right (swapped in
 * right-to-left text) walk every action, the trailing ones included, without
 * wrapping; Home and End go to the ends; disabled actions are skipped.
 *
 * @example
 * <ActionBar
 *   size="mobile"
 *   actions={[
 *     { id: 'up', icon: 'thumb_up', label: 'Good response' },
 *     { id: 'down', icon: 'thumb_down', label: 'Bad response' },
 *   ]}
 *   trailingActions={[{ id: 'tts', icon: 'tts', label: 'Read aloud' }]}
 * />
 */
export const ActionBar = React.forwardRef<HTMLDivElement, ActionBarProps>(({
    actions,
    trailingActions,
    size = 'desktop',
    tooltipPlacement = 'bottom',
    className,
    'aria-label': ariaLabel = 'Response actions',
    ...props
}, ref) => {
    const cfg = SIZE_CONFIG[size];
    const hasTrailing = !!trailingActions && trailingActions.length > 0;
    const roving = useRovingFocus({ orientation: 'horizontal', skipDisabled: true });

    return (
        <div
            ref={ref}
            role="toolbar"
            aria-label={ariaLabel}
            aria-orientation="horizontal"
            data-sdk-part="action-bar"
            className={cn('flex items-center', className)}
            {...props}
        >
            <div className={cn('flex items-center', cfg.gap)}>
                {actions.map(action => (
                    <ActionBarButton key={action.id} action={action} cfg={cfg} placement={tooltipPlacement} roving={roving} />
                ))}
            </div>
            {hasTrailing && (
                <div className={cn('ml-auto flex items-center', cfg.gap)}>
                    {trailingActions!.map(action => (
                        <ActionBarButton key={action.id} action={action} cfg={cfg} placement={tooltipPlacement} roving={roving} />
                    ))}
                </div>
            )}
        </div>
    );
});
ActionBar.displayName = 'ActionBar';

