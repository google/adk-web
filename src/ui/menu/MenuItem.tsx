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

import React, { useState, useRef, useContext, useId, useEffect, useCallback } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Switch } from '../switches-controls/Switch.tsx';
import { Checkbox } from '../switches-controls/Checkbox.tsx';
import { Button } from '../foundation/Button.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { StatusBadge as Badge, BadgeVariant } from '../foundation/StatusBadge.tsx';
import { LinearProgress } from '../progress-indicators/LinearProgress.tsx';
import { SkeletonBone } from '../feedback/Skeleton.tsx';
import { motion, AnimatePresence } from 'framer-motion';
import { Menu } from './Menu.tsx';
import { MenuItemRoleContext, MenuNavigationContext, useMenuLayout } from './MenuContext.tsx';
import { isComposing, isRTL } from '../../sdk/core/kernel/index.ts';
import { useStableId } from '../../sdk/react/index.ts';
import { BackpackSearchContext, type SearchItemGroup } from '../panels/backpackSectionContext.tsx';
import { createKeyCounter } from '../shared/listKey.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

const MenuListContext = React.createContext<{
    expandedId: string | null;
    setExpandedId: (id: string | null) => void;
} | null>(null);

export const MenuList: React.FC<{children: React.ReactNode, className?: string}> = ({children, className}) => {
    const [expandedId, setExpandedId] = React.useState<string | null>(null);
    return (
        <MenuListContext.Provider value={{expandedId, setExpandedId}}>
            <div className={cn("flex flex-col", className)}>{children}</div>
        </MenuListContext.Provider>
    );
};

interface MenuItemProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'headline'> {
  id?: string;
  headline: React.ReactNode;
  supportingText?: React.ReactNode;
  /**
   * Controls how the description (`supportingText`) handles overflow.
   *
   * - **omitted (default)** → single line, truncated with an ellipsis
   *   (the long-standing default — every existing usage is unchanged).
   * - **a number `N`** → wraps and clamps to `N` lines, then ellipsis
   *   (e.g. `2` or `3`).
   * - **`'none'`** → wraps fully, never truncates (grows to any height).
   */
  supportingTextMaxLines?: number | 'none';
  searchLabel?: string;
  leadingContent?: React.ReactNode;
  trailingContent?: React.ReactNode;
  active?: boolean;
  selected?: boolean;
  /**
   * When `true`, suppresses the tonal `surface-dim` background that a
   * `selected` row normally gets, so a selected row's background matches
   * an unselected one. Selection is still conveyed by other cues (e.g. the
   * leading/headline color change, or a trailing checkmark). Used by
   * single-select menus where a full inline highlight isn't the desired
   * affordance. Defaults to `false`
   * (existing tonal-highlight behavior is unchanged).
   */
  hideSelectedBackground?: boolean;
  variant?: 'default' | 'header';
  forcedState?: 'hover' | 'pressed' | 'focus' | 'active';
  
  // Selection
  selectionType?: 'single' | 'multi';

  // Popouts & Navigation
  subMenuContent?: React.ReactNode;
  subMenuType?: 'back' | 'popout';
  hideSearchInSubMenu?: boolean;

  // Expanding items
  subItems?: React.ReactNode;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  collapsible?: boolean;
  hideCollapsibleChevron?: boolean;
  disableExpandedBackground?: boolean;

  // Controls & Badges
  trailingSwitch?: boolean;
  trailingSwitchChecked?: boolean;
  trailingSwitchPartial?: boolean;
  onTrailingSwitchChange?: (checked: boolean) => void;
  trailingSwitchSize?: 'small' | 'xsmall';
  trailingButtonLabel?: string;
  onTrailingButtonClick?: (e: React.MouseEvent) => void;
  trailingIconButtons?: { icon: React.ReactNode; onClick?: (e: React.MouseEvent) => void; active?: boolean; tooltip?: React.ReactNode; className?: string; component?: 'toggle' | 'icon' }[];
  trailingText?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  trailingBadgeLabel?: React.ReactNode;
  badgePosition?: 'trailing' | 'title';
  fallbackBadgeOnTruncate?: boolean;

  // Leading presets
  leadingSymbol?: string;
  leadingIconContainerClassName?: string;
  disableLeadingContentStyling?: boolean;
  /**
   * Override the gap between the leading slot (icon or symbol) and the
   * headline/supportingText column. Defaults to `gap-3` (12px). Use e.g.
   * `gap-2` (8px) for rows whose label sits closer to its icon.
   */
  contentGapClassName?: string;

  fullWidth?: boolean;
  loadingProgress?: number;
  highlighted?: boolean;
  searchGroup?: SearchItemGroup;

  /**
   * Skeleton loading state. When true, the item renders skeleton bones
   * (`SkeletonBone`, the glint inside each) in place of the leading icon / headline / supportingText while preserving
   * the EXACT same layout and height as a populated row — so a list can swap
   * between loading and loaded without any height jump. The row is inert
   * (non-interactive) while loading.
   *
   * `loadingIndex` staggers the bones' glint and widths across rows
   * so a column of skeletons looks natural rather than uniform.
   */
  loading?: boolean;
  loadingIndex?: number;
}

/**
 * The canonical UI kit Menu Item component.
 * Acts as a complete replacement for both older MenuItems and MenuListItem.
 */
export const MenuItem = React.forwardRef<HTMLButtonElement, MenuItemProps>(
  ({
    id,
    headline,
    supportingText,
    supportingTextMaxLines,
    leadingContent,
    trailingContent,
    active = false,
    selected = false,
    hideSelectedBackground = false,
    variant = 'default',
    disabled = false,
    forcedState,
    selectionType,
    subMenuContent,
    subMenuType = 'back',
    hideSearchInSubMenu,
    subItems,
    expanded,
    defaultExpanded = false,
    onExpandedChange,
    collapsible = true,
    hideCollapsibleChevron = false,
    disableExpandedBackground: _disableExpandedBackground = false,
    trailingSwitch = false,
    trailingSwitchChecked,
    trailingSwitchPartial,
    onTrailingSwitchChange,
    trailingSwitchSize,
    trailingButtonLabel,
    onTrailingButtonClick,
    trailingIconButtons,
    trailingText,
    trailingIcon,
    trailingBadgeLabel,
    badgePosition = 'trailing',
    fallbackBadgeOnTruncate = false,
    leadingSymbol,
    leadingIconContainerClassName,
    disableLeadingContentStyling,
    contentGapClassName,
    fullWidth = false,
    loadingProgress,
    highlighted,
    searchGroup,
    // Read by the parent Menu's search filter only; kept off the DOM button.
    searchLabel: _searchLabel,
    loading = false,
    loadingIndex = 0,
    className,
    onClick,
    onKeyDown,
    ...props
  }, ref) => {
    const fallbackId = useId();
    // Inside a floating menu a row carries a menu item role (`MenuItemRoleContext`); its popout gets an id to point at.
    const inMenu = useContext(MenuItemRoleContext);
    const submenuId = useStableId(undefined, 'menu-sub');
    const itemId = id || fallbackId;
    const menuListContext = useContext(MenuListContext);
    const backpackSearchContext = useContext(BackpackSearchContext);
    const menuNavigationContext = useContext(MenuNavigationContext);
    const layoutContext = useMenuLayout();

    React.useEffect(() => {
      if (backpackSearchContext) {
        backpackSearchContext.registerItem({
          id: itemId,
          headline: typeof headline === 'string' ? headline : '',
          supportingText: typeof supportingText === 'string' ? supportingText : '',
          onClick: onClick as any,
          leadingContent: leadingContent,
          className: className,
          searchGroup: searchGroup,
        });
        return () => backpackSearchContext.unregisterItem(itemId);
      }
    }, [backpackSearchContext, itemId, headline, supportingText, onClick, leadingContent, className, searchGroup]);

    const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
    let isExpanded = internalExpanded;
    if (expanded !== undefined) {
        isExpanded = expanded;
    } else if (menuListContext) {
        isExpanded = menuListContext.expandedId === itemId;
    }

    const toggleExpandedState = () => {
        const nextState = !isExpanded;
        if (onExpandedChange) {
            onExpandedChange(nextState);
        } else if (menuListContext) {
            menuListContext.setExpandedId(nextState ? itemId : null);
        } else {
            setInternalExpanded(nextState);
        }
    };

    const titleRef = useRef<HTMLDivElement>(null);
    const [isTitleTruncated, setIsTitleTruncated] = useState(false);

    // Single effect owns `isTitleTruncated`. It re-runs whenever the content,
    // sync mode, item id, OR the external `resetCounter` changes. On each run it
    // re-measures from scratch (resetting to the measured truth) instead of a
    // separate effect that synchronously pushes `false` into state — which would
    // trip react-hooks/set-state-in-effect.
    React.useEffect(() => {
      const shouldCheck = fallbackBadgeOnTruncate || layoutContext?.syncTruncation;
      if (shouldCheck && titleRef.current) {
        const checkTruncation = () => {
          const isTruncated = titleRef.current!.scrollWidth > titleRef.current!.clientWidth;
          // setState lives inside this nested callback (not the effect body),
          // and only fires on a real measurement.
          setIsTitleTruncated(isTruncated);
          if (layoutContext?.syncTruncation) {
            layoutContext.reportTruncation(itemId, isTruncated);
          }
        };
        checkTruncation();
        const observer = new ResizeObserver(checkTruncation);
        observer.observe(titleRef.current);
        return () => {
          observer.disconnect();
          if (layoutContext?.syncTruncation) {
            layoutContext.reportTruncation(itemId, false);
          }
        };
      }
    }, [fallbackBadgeOnTruncate, headline, layoutContext?.syncTruncation, layoutContext?.reportTruncation, layoutContext?.resetCounter, itemId]);

    const shouldMoveBadgeToTrailing = 
      (fallbackBadgeOnTruncate && isTitleTruncated) || 
      (layoutContext?.syncTruncation && layoutContext?.isAnyItemTruncated);
    const renderTrailingBadge = (badgePosition === 'trailing' || shouldMoveBadgeToTrailing) && !!trailingBadgeLabel;
    const isStackedBadgeAndText = !!(renderTrailingBadge && trailingText);
    // A badge rendered inline with the title must stay adjacent to the title
    // text, so in that case the title stays content-sized. Otherwise the title
    // grows to fill the row (`flex-1`) so it only ellipsizes at the container
    // edge — without it, a content-sized `truncate` flex item clips a few px
    // early due to subpixel rounding even when there's plenty of room.
    const hasTitleBadge = badgePosition === 'title' && !shouldMoveBadgeToTrailing && !!trailingBadgeLabel;

    const [isPopoutOpen, setIsPopoutOpen] = useState(false);
    // A popout the pointer opened (a rest on its row) takes no focus: focus stays where the person is, in the parent's
    // rows or its search field. One the keyboard opened (ArrowRight, Enter, Space) focuses its first row (review XF-08).
    const [popoutByPointer, setPopoutByPointer] = useState(false);
    // The row's DOM id: the caller's, else a stable one, so the search highlight names this row and no other.
    const rowId = useStableId(id, 'menu-item');
    // Popout submenus open on hover and close on a short DELAY, so the pointer
    // can cross the gap from this row to the popout without it vanishing. The
    // popout's own hover cancels the pending close (see below).
    const popoutCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const openPopout = useCallback(() => {
      if (popoutCloseTimer.current) { clearTimeout(popoutCloseTimer.current); popoutCloseTimer.current = null; }
      setIsPopoutOpen(true);
    }, []);
    const scheduleClosePopout = useCallback(() => {
      if (popoutCloseTimer.current) clearTimeout(popoutCloseTimer.current);
      popoutCloseTimer.current = setTimeout(() => setIsPopoutOpen(false), 220);
    }, []);
    useEffect(() => () => { if (popoutCloseTimer.current) clearTimeout(popoutCloseTimer.current); }, []);
    const internalRef = useRef<HTMLButtonElement>(null);
    // Mirror the anchor node into state so the popout submenu can be anchored
    // without reading `ref.current` during render (react-hooks/refs).
    const [anchorNode, setAnchorNode] = useState<HTMLButtonElement | null>(null);

    const setCombinedRef = React.useCallback((node: HTMLButtonElement | null) => {
      (internalRef as any).current = node;
      setAnchorNode((prev) => (prev === node ? prev : node));
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as any).current = node;
    }, [ref]);

    const isInteractive = !disabled;
    const isSelected = active || forcedState === 'active' || selected;

    // NOTE: this early return MUST stay below every hook call above so the
    // Rules of Hooks are respected (hooks must run in the same order on every
    // render, regardless of `variant`).
    // The UI kit menu's group label (Storybook Menu "Label"): Body S at the rows' weight, on-surface-variant, 6px 8px,
    // not focusable. `id` lets a `role="group"` around its rows name itself with it (`aria-labelledby`).
    if (variant === 'header') {
      return (
        <div
          id={id}
          className={cn(
            'flex items-center text-left select-none px-2 py-1.5 gap-2 box-border',
            'body-small text-ui-on-surface-variant',
            className
          )}
          style={props.style}
        >
          {headline}
        </div>
      );
    }

    // ── Skeleton loading state ──────────────────────────────────────────────
    // When `loading`, swap leading icon / headline / supportingText for shimmer
    // placeholders. The placeholders are sized to the SAME line boxes as real
    // content (20px leading slot, 17px body-small line height) so the row's
    // height is identical to a populated row — the list never jumps on swap.
    // The row is rendered inert (no click, no hover) while loading.
    const effLoading = loading;
    const effLeadingContent = effLoading
      ? (
        <SkeletonBone shape="circle" width={20} delay={loadingIndex * 100} />
      )
      : leadingContent;
    // NOTE: the headline lives inside a `truncate min-w-0` flex cell that
    // collapses to 0 width with no intrinsic content, which would zero-out a
    // percentage-width bar. So the headline wrapper takes `w-full` and the bar
    // uses an explicit pixel width to stay visible.
    const effHeadline = effLoading
      ? (
        <div className="h-[17px] w-full flex items-center" aria-hidden="true">
          <SkeletonBone width={150 - loadingIndex * 18} height={11} delay={loadingIndex * 100 + 50} />
        </div>
      )
      : headline;
    const effSupportingText = effLoading
      ? (
        <div className="h-[17px] w-full flex items-center" aria-hidden="true">
          <SkeletonBone width={`${90 - loadingIndex * 6}%`} height={10} delay={loadingIndex * 100 + 100} />
        </div>
      )
      : supportingText;
    const effDisabled = effLoading ? true : disabled;

    // Description (supportingText) overflow behavior:
    // - undefined: single line, truncated (default, unchanged for all callers)
    // - 'none': wrap fully, never truncate (row grows to any height)
    // - number N: wrap and clamp to N lines via static line-clamp-N lookup
    const lineClampMap: Record<number, string> = {
      1: 'line-clamp-1',
      2: 'line-clamp-2',
      3: 'line-clamp-3',
      4: 'line-clamp-4',
      5: 'line-clamp-5',
      6: 'line-clamp-6',
    };
    const supportingTextOverflowClass =
      supportingTextMaxLines === undefined
        ? 'truncate'
        : supportingTextMaxLines === 'none'
          ? 'whitespace-normal break-words'
          : `${lineClampMap[supportingTextMaxLines] ?? 'line-clamp-6'} whitespace-normal break-words overflow-hidden`;
    // When the description wraps, top-align the leading icon so it sits next to
    // the FIRST line of text rather than being vertically centered against a
    // tall multi-line block. Single-line (default) rows stay center-aligned.
    const isMultilineSupporting = supportingTextMaxLines !== undefined;

    const baseClasses = cn(
      // `group/menuitem` lets trailing affordances (e.g. a hover-only 3-dot
      // action button) reveal on row hover via `group-hover/menuitem:*`.
      'group/menuitem flex items-center text-left transition-none duration-0 relative select-none w-full min-h-[36px] py-2 px-2 gap-2 focus:outline-none outline-none border-0 box-border',
      fullWidth ? 'rounded-none' : 'rounded-small',
      'body-small text-ui-on-surface'
    );

    let backgroundStyle: React.CSSProperties = {};
    let contentOpacity = 1;

    if (disabled) {
      backgroundStyle = { backgroundColor: 'transparent' };
      contentOpacity = 0.38;
    } else if (forcedState === 'hover') {
      backgroundStyle = { backgroundColor: 'var(--sys-color-state-hover)' };
    } else if (forcedState === 'pressed') {
      backgroundStyle = { backgroundColor: 'var(--sys-color-state-pressed)' };
    } else if (forcedState === 'focus') {
      backgroundStyle = { backgroundColor: 'var(--sys-color-state-focus)' };
    } else if (forcedState === 'active') {
      backgroundStyle = { backgroundColor: 'var(--sys-color-surface-dim)' };
    }

    const interactiveClasses = (!effDisabled && !forcedState && isInteractive)
      ? cn(
          'cursor-pointer',
          // Hover uses the PARENT wrapper's `group-hover` (not `hover:` on this
          // button) so the 1px top/bottom padding on that wrapper (see the
          // `<div className="group ... py-[1px] ...">` below) is part of the
          // hover hit-area. Two adjacent rows' 1px paddings meet with zero gap
          // between their hover boxes, eliminating the mouse deadzone that a
          // button-only `hover:` would leave in that space — while the visible
          // highlight itself stays inset 1px top/bottom (unchanged look).
          'group-hover:bg-[var(--sys-color-state-hover)]',
          'active:bg-[var(--sys-color-state-pressed)]',
          // Keyboard focus reuses the hover background instead of a hard
          // outline/ring — same affordance as mouse hover, no black box.
          'focus-visible:bg-[var(--sys-color-state-hover)] focus-visible:outline-none'
        )
      : '';

    const selectedClasses = (!effDisabled && !forcedState)
      ? (isSelected && !hideSelectedBackground ? 'bg-[var(--sys-color-surface-dim)]' : 'bg-transparent')
      : '';

    const isPopout = !!subMenuContent && subMenuType === 'popout';
    // The row's menu semantics (APG menu): its role and checked state, and a popout it opens. A caller's own `role`,
    // `aria-checked` or `aria-haspopup` wins (they spread after these).
    const checkableRole = selectionType === 'single'
      ? 'menuitemradio'
      : selectionType === 'multi' || trailingSwitch ? 'menuitemcheckbox' : null;
    const checkedState: boolean | 'mixed' | undefined = !checkableRole
      ? undefined
      : selectionType ? selected : trailingSwitchPartial ? 'mixed' : !!trailingSwitchChecked;
    const menuAttrs: React.ButtonHTMLAttributes<HTMLButtonElement> = inMenu
      ? {
          role: checkableRole ?? 'menuitem',
          'aria-checked': checkedState,
          'aria-haspopup': isPopout ? 'menu' : undefined,
          'aria-expanded': isPopout ? isPopoutOpen : subItems && collapsible ? isExpanded : undefined,
          'aria-controls': isPopout && isPopoutOpen ? submenuId : undefined,
        }
      : {};
    // ArrowRight (ArrowLeft right to left) opens a popout from the keyboard, as Enter and Space do.
    const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || !isPopout || effDisabled || isComposing(e)) return;
      if (e.key !== (isRTL(e.currentTarget) ? 'ArrowLeft' : 'ArrowRight')) return;
      e.preventDefault();
      e.stopPropagation();
      setPopoutByPointer(false);
      openPopout();
    };
    const closePopoutNow = () => {
      if (popoutCloseTimer.current) { clearTimeout(popoutCloseTimer.current); popoutCloseTimer.current = null; }
      setIsPopoutOpen(false);
    };

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (effDisabled) return;
      // No hover on touch: a popout row pushes its submenu in place (or opens the popout) on tap.
      const tapPopout = subMenuContent && subMenuType === 'popout' && window.matchMedia?.('(hover: none) and (max-width: 639px)').matches;
      if (tapPopout && !menuNavigationContext) {
          openPopout();
      } else if (isPopout && !tapPopout && e.detail === 0) {
          // Enter or Space (a click with no pointer) opens the popout; the popout menu moves focus to its first row.
          setPopoutByPointer(false);
          openPopout();
          if (onClick) onClick(e);
      } else if (subMenuContent && (subMenuType !== 'popout' || tapPopout) && menuNavigationContext) {
          // The popout submenus have no back row of their own, so give the pushed page one.
          const page = tapPopout ? (
            <>
              <MenuItem headline={headline} leadingSymbol="arrow_back" onClick={menuNavigationContext.popMenu} className="text-primary" />
              {subMenuContent}
            </>
          ) : subMenuContent;
          menuNavigationContext.pushMenu(page, { hideSearch: hideSearchInSubMenu });
          if (onClick) onClick(e);
      } else if (subItems && collapsible) {
          toggleExpandedState();
          if (onClick) onClick(e);
      } else if (onClick) {
          onClick(e);
      } else if (trailingSwitch && onTrailingSwitchChange) {
          onTrailingSwitchChange(!trailingSwitchChecked);
      }
    };

    return (
      // No horizontal padding here: the Menu container owns the standard 8px
      // left/right padding (`px-2`). Adding padding here too would push each row
      // pill to 12px from the menu edge instead of the intended 8px.
      //
      // `group` wrapper: this row's hover hit-area is the WRAPPER's box, not
      // the button's — the button reacts via `group-hover:` (see
      // `interactiveClasses` above) instead of its own `hover:`. That alone
      // would make adjacent wrappers' padding boxes exactly TOUCH (no gap),
      // which is enough in theory, but leaves zero margin for sub-pixel
      // layout rounding in a real browser (different zoom levels/DPI can
      // round two abutting boxes to a hairline apart, reintroducing a dead
      // zone). So instead of just touching, each row's hit-area OVERLAPS the
      // previous row's by 1px:
      //   `-mt-px`   pulls this wrapper's box 1px up, into the previous row's
      //              old empty bottom padding — true geometric overlap, not
      //              just an adjoining edge.
      //   `pt-0.5`   (2px) top padding — 1px more than before — pushes the
      //              button back down by the same 1px, so its RENDERED
      //              position is pixel-identical to plain `py-[1px]`.
      //   `pb-px`    (1px) bottom padding, unchanged.
      // Net vertical space this row consumes is unchanged (-1 + 2 + 1 = 2,
      // same as the old `py-[1px]` = 1 + 1), so there's no layout shift and
      // the visible 1px-inset gap between rows is unchanged — only the
      // (invisible) hover hit-area is now deliberately overlapping instead
      // of merely adjacent, which is what actually guarantees no dead zone.
      <div className="group -mt-px pt-0.5 pb-px px-0">
        <button
          id={rowId}
          ref={setCombinedRef}
          disabled={effDisabled}
          aria-hidden={effLoading ? 'true' : undefined}
          className={cn(baseClasses, selectedClasses, interactiveClasses, highlighted && 'bg-primary-8', className)}
          style={{ ...backgroundStyle, ...props.style }}
          {...menuAttrs}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          onMouseEnter={(e) => {
            if (subMenuContent && subMenuType === 'popout') {
              if (!isPopoutOpen) setPopoutByPointer(true);
              openPopout();
            }
            props.onMouseEnter?.(e);
          }}
          onMouseLeave={(e) => {
            if (subMenuContent && subMenuType === 'popout') {
              scheduleClosePopout();
            }
            props.onMouseLeave?.(e);
          }}
          data-ge-menu-item="true"
          // Lets the parent Menu put initial focus on the CURRENT value when it
          // opens, rather than always on the first row (see Menu's open-focus
          // effect). Without it a select-style menu shows two highlighted rows:
          // the real selection, plus a focus highlight stuck on row one.
          data-selected={selected ? 'true' : undefined}
          data-submenu-back={subMenuContent && subMenuType !== 'popout' ? 'true' : undefined}
          data-submenu-popout={subMenuContent && subMenuType === 'popout' ? 'true' : undefined}
          data-has-subitems={subItems && collapsible ? 'true' : undefined}
          {...props}
        >
          {forcedState === 'focus' && (
            <div
              className="absolute inset-0 rounded-small pointer-events-none"
              style={{ border: '3px solid var(--sys-color-on-surface)', zIndex: 1 }}
            />
          )}

          <div className={cn("flex w-full relative min-w-0", contentGapClassName ?? 'gap-3', isMultilineSupporting ? "items-start" : "items-center")} style={{ opacity: contentOpacity, zIndex: 0 }}>
            {(effLeadingContent || leadingSymbol) && (
              <div className={cn("flex items-center justify-center shrink-0 w-5 h-5 relative overflow-hidden", isMultilineSupporting && "mt-[2px]", leadingIconContainerClassName)}>
                {effLoading ? (
                  effLeadingContent
                ) : leadingContent ? (
                  React.isValidElement<{ size?: number; className?: string; style?: React.CSSProperties }>(leadingContent) && !disableLeadingContentStyling
                    ? React.cloneElement(leadingContent, {
                        size: 20,
                        className: cn(leadingContent.props.className, 'text-[20px]'),
                        // "Icon M" (20px): the Icon component applies the size ramp's weight and optical size; no call-site
                        // `wght` or `opsz`.
                        style: {
                          ...leadingContent.props.style,
                          maxWidth: '20px',
                          maxHeight: '20px',
                        }
                      })
                    : leadingContent
                ) : leadingSymbol ? (
                  // "Icon M" (20px); the Icon component sets its weight from the ramp.
                  <Icon className="text-[20px]" style={{ maxWidth: '20px', maxHeight: '20px' }}>{leadingSymbol}</Icon>
                ) : null}
              </div>
            )}

            <div className="flex-1 flex flex-col min-w-0 text-left">
              <div className="flex items-center gap-[6px] min-w-0">
                <div ref={titleRef} className={cn("truncate font-normal", !hasTitleBadge && "flex-1 min-w-0")}>
                  {effHeadline}
                </div>
                {hasTitleBadge && (
                  <Badge variant={typeof trailingBadgeLabel === 'string' ? (trailingBadgeLabel.toLowerCase().replace(' ', '-') as BadgeVariant) : 'status'} label={trailingBadgeLabel} />
                )}
              </div>
              {effSupportingText && (
                <span className={cn('body-small text-ui-on-surface-variant font-normal', supportingTextOverflowClass)}>
                  {effSupportingText}
                </span>
              )}
              {typeof loadingProgress === 'number' && (
                <div className="h-4 flex items-center w-full overflow-hidden text-left">
                  <LinearProgress value={loadingProgress} />
                </div>
              )}
            </div>

            {(trailingContent || trailingSwitch || trailingButtonLabel || trailingIconButtons || trailingText || trailingIcon || subMenuContent || trailingBadgeLabel || (subItems && collapsible && !hideCollapsibleChevron) || (selectionType === 'single' && selected) || selectionType === 'multi') && (
              <div className="shrink-0 flex items-center justify-center gap-2 text-ui-on-surface-variant">
                {trailingContent}

                {isStackedBadgeAndText ? (
                  <div className="flex flex-col items-end justify-center gap-[2px]">
                    <Badge variant={typeof trailingBadgeLabel === 'string' ? (trailingBadgeLabel.toLowerCase().replace(' ', '-') as BadgeVariant) : 'status'} label={trailingBadgeLabel} />
                    <span className="body-small text-ui-on-surface-variant">{trailingText}</span>
                  </div>
                ) : (
                  renderTrailingBadge && (
                    <Badge variant={typeof trailingBadgeLabel === 'string' ? (trailingBadgeLabel.toLowerCase().replace(' ', '-') as BadgeVariant) : 'status'} label={trailingBadgeLabel} />
                  )
                )}

                {trailingIconButtons && trailingIconButtons.length > 0 && !(isExpanded && subItems) && (
                  <div className="-my-2 flex items-center gap-1">
                    {(() => {
                      const keyOf = createKeyCounter();
                      return trailingIconButtons.map((btn) => {
                        const btnKey = keyOf(
                          typeof btn.icon === 'string'
                            ? btn.icon
                            : typeof btn.tooltip === 'string'
                              ? btn.tooltip
                              : (btn.component ?? 'btn'),
                        );
                        let buttonNode;
                        if (btn.component === 'toggle') {
                            buttonNode = (
                                <IconButton
                                    key={btnKey}
                                    variant="tonal-kit"
                                    size="ui-small"
                                    selected={btn.active}
                                    className={btn.className}
                                    onClick={(e) => btn.onClick?.(e)}
                                    aria-pressed={btn.active}
                                >
                                    {typeof btn.icon === 'string' ? <Icon>{btn.icon}</Icon> : btn.icon}
                                </IconButton>
                            );
                        } else {
                            buttonNode = (
                                <IconButton 
                                    key={btnKey} 
                                    size="xsmall" 
                                    variant="workspace"
                                    active={btn.active}
                                    className={btn.className}
                                    onClick={(e) => btn.onClick?.(e)}
                                >
                                    {typeof btn.icon === 'string' ? <Icon className={btn.active ? "filled-icon" : undefined}>{btn.icon}</Icon> : btn.icon}
                                </IconButton>
                            );
                        }
                        return btn.tooltip ? <Tooltip key={btnKey} content={btn.tooltip}>{buttonNode}</Tooltip> : buttonNode;
                      });
                    })()}
                  </div>
                )}

                {!isStackedBadgeAndText && trailingText && (
                  <span className="body-small text-ui-on-surface-variant">{trailingText}</span>
                )}

                {trailingSwitch && !(isExpanded && subItems) && (
                  <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-center">
                    <Switch
                      size={trailingSwitchSize || "small"}
                      checked={trailingSwitchChecked ?? false}
                      onCheckedChange={(next) => onTrailingSwitchChange?.(next)}
                      partial={trailingSwitchPartial}
                    />
                  </div>
                )}

                {/* A ligature name renders through Icon; a ready element renders as given. */}
                {trailingIcon && (typeof trailingIcon === 'string' ? (
                  <Icon className="text-xl">{trailingIcon}</Icon>
                ) : trailingIcon)}

                {selectionType === 'single' && selected && (
                  <Icon className="text-[20px] text-ui-on-surface">check</Icon>
                )}

                {selectionType === 'multi' && (
                  // In a menu the row is the `menuitemcheckbox` that carries the state, so the drawn box is inert:
                  // no second Tab stop, no second checkbox for assistive technology.
                  <div className="flex items-center justify-center pointer-events-none" inert={inMenu || undefined}>
                    <Checkbox checked={selected} onChange={() => {}} className="!w-auto !h-auto" />
                  </div>
                )}

                {subMenuContent && !trailingIcon && (
                  <Icon className="text-xl">chevron_right</Icon>
                )}

                {subItems && collapsible && !hideCollapsibleChevron && (
                  <Icon className={cn("text-xl transition-none duration-0", isExpanded && "rotate-180")}>
                    arrow_drop_down
                  </Icon>
                )}

                {trailingButtonLabel && (
                  <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-center -my-2">
                    <Button variant="text" size="xsmall" onClick={onTrailingButtonClick}>
                      {trailingButtonLabel}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </button>

        <AnimatePresence initial={false}>
          {isExpanded && subItems && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0 }}
              className="overflow-hidden"
            >
              <div className="pb-1 mb-1" onClick={(e) => e.stopPropagation()}>
                {subItems}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {subMenuContent && subMenuType === 'popout' && anchorNode && (
          <Menu
            id={submenuId}
            anchorEl={anchorNode}
            open={isPopoutOpen}
            // Escape reaches this popout first (it is the topmost layer); focus goes back to its row.
            onClose={closePopoutNow}
            anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            hideBackdrop={true}
            disableAutoFocus={popoutByPointer}
            // ArrowLeft (ArrowRight right to left) closes the popout and returns to its row.
            onKeyDown={(e) => {
              if (isComposing(e) || e.key !== (isRTL(e.currentTarget) ? 'ArrowRight' : 'ArrowLeft')) return;
              e.preventDefault();
              e.stopPropagation();
              closePopoutNow();
            }}
          >
            <div
              onMouseEnter={openPopout}
              onMouseLeave={scheduleClosePopout}
            >
              {subMenuContent}
            </div>
          </Menu>
        )}
      </div>
    );
  }
);

MenuItem.displayName = 'MenuItem';
