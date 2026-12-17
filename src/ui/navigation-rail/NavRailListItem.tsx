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

import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';

import { Switch, SwitchProps } from '../switches-controls/Switch.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { LiveIcon } from '../../styles/iconEffects/LiveIcon.tsx';
import { iconFxHostProps } from '../../styles/iconEffects/iconEffectPlayer.ts';
import { smoothCornersFor } from '../../styles/cornerSmoothing.ts';
import { IconButton } from '../actions/IconButton.tsx';
import { Menu } from '../menu/Menu.tsx';
import { MenuListItem, MenuList } from '../menu/MenuListItem.tsx';
import { NavRailContext, navRailRevealClasses, NAV_RAIL_TRAILING_FADE_IN_CLASS } from './navRailContext.ts';

import { GRingIcon } from '../../styles/icons/g-ring.tsx';
import { NavComboButton } from './NavComboButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { RenameDialog } from '../overlays/dialogs/RenameDialog.tsx';
import { DeleteConfirmDialog } from '../overlays/dialogs/DeleteConfirmDialog.tsx';
import { BUTTON_DELETE, MENU_PIN_TO_NAVIGATION, MENU_UNPIN, MENU_RENAME, MENU_ADD_TO_PROJECT, TOOLTIP_NOTIFICATIONS, TOOLTIP_SETTINGS_HELP, DIALOG_DELETE_CHAT_TITLE, DIALOG_DELETE_CHAT_BODY, DIALOG_RENAME_CHAT_TITLE, DIALOG_RENAME_CHAT_FIELD_LABEL, TOOLTIP_COLLAPSE, TOOLTIP_EXPAND, PLACEHOLDER_SEARCH, TOOLTIP_SWITCH_MODE } from '../../copy.ts';
import { useStableId } from '../../sdk/react/useStableId.ts';
import type { RovingItemMeta, UseRovingFocusResult } from '../../sdk/react/useRovingFocus.ts';

// A reusable red unread dot for the notifications bell. Shared by every bell
// render in this file so the indicator stays visually identical. Mirrors the
// UI-library "Bell button" (Notifications demo): a 6×6 red dot
// (--sys-color-error) pinned to the bell glyph's top-right corner. It MUST
// be rendered as a SIBLING OUTSIDE the IconButton (which is `overflow-hidden`
// for its ripple/state layer, and would otherwise clip the dot), inside a
// wrapping `relative` container — see each bell render site.

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

// Lets a nested popout flyout close its entire ancestor chain. Each expandable
// item owns its own `localExpanded` state, so clicking a deeply-nested leaf
// (e.g. Foundation → Buttons → Button) used to close only the immediate parent
// popout, leaving ancestor flyouts open. Every expandable item provides a
// `closeChain` that closes itself and then calls its own parent's `closeChain`,
// cascading the close all the way up the rail.
const NavFlyoutContext = React.createContext<{ closeChain: () => void }>({
  closeChain: () => {},
});

/**
 * The rail body's arrow-key group (the SDK's roving focus), which `NavRail` provides around its rows. A row joins it by
 * itself and takes its ArrowUp, ArrowDown, Home and End from it; every row stays its own Tab stop. A flyout resets it to
 * null, so a popout's rows stay the popout menu's own.
 */
export interface NavRailRowGroup {
  itemProps: UseRovingFocusResult['itemProps'];
}
export const NavRailRowGroupContext = React.createContext<NavRailRowGroup | null>(null);

/** The attribute that names a row's key in its group, so the rail can find a row's element (is it shown?). */
export const NAV_ROW_KEY_ATTR = 'data-nav-row-key';
/** The attribute on the rail's list of rows (the element that holds the group). */
export const NAV_ROW_LIST_ATTR = 'data-nav-row-list';

interface NavRailListItemSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  size?: SwitchProps['size'];
  disabled?: boolean;
}

interface NavRailListItemProps extends React.HTMLAttributes<HTMLElement> {
  headline: React.ReactNode;
  tooltip?: string;
  overline?: React.ReactNode;
  supportingText?: React.ReactNode;
  leadingContent?: React.ReactNode;
  /**
   * The leading content draws past its slot on purpose (an agent's mark: a stadium wider than the 20px glyph slot,
   * centred on it so the label keeps its x). The slot then doesn't clip it; the row's own pill still does.
   * @default false
   */
  leadingOverhang?: boolean;
  trailingContent?: React.ReactNode;
  disabled?: boolean;
  /**
   * Renders the row with the same greyed-out appearance as `disabled` (dimmed
   * leading icon + `state.disabled-label` text) WITHOUT removing interactivity:
   * the row stays clickable, focusable, and selectable. Use for items that are
   * turned off but still need to be openable (e.g. a disabled skill the user
   * must select to re-enable). `disabled` still takes precedence for the
   * non-interactive, hard-off state.
   * @default false
   */
  dimmed?: boolean;
  variant?: 'section' | 'list-item' | 'header' | 'profile' | 'expandable' | 'combo';
  selected?: boolean;
  notification?: boolean;
  shortcut?: string;
  pinned?: boolean;
  more?: boolean;
  inboxCount?: number;
  /**
   * The style variant for the selected state.
   * 'tonal' uses secondary container colors.
   * 'workspace' uses primary container colors.
   * 'project' uses project-specific preview colors (peach background).
   * @default 'tonal'
   */
  selectedStyle?: 'tonal' | 'workspace' | 'project' | 'gemini-enterprise';
  /**
   * If true, the selected item will have fully rounded corners,
   * creating a "pill" shape. This is typically used for navigation items.
   * @default false
   */
  selectedRounded?: boolean;
  /**
   * Provides a Switch as the trailing element.
   * This is a convenience prop and will override `trailingContent`.
   */
  trailingSwitch?: NavRailListItemSwitchProps;
  /**
   * Renders the nav item in a collapsed state (icon only).
   * Only applies to 'nav' and 'nav-compact' variants.
   * @default false
   */
  navCollapsed?: boolean;
  paddingRight?: string;
  /** If true, text content will not be truncated with an ellipsis. */
  disableTruncation?: boolean;
  headlineClassName?: string;
  supportingTextClassName?: string;
  supportingTextMaxLines?: number;
  /**
   * Renders the row tall enough to show `supportingText` as a real second
   * line beneath the headline, instead of clipping it to the default
   * single-line row height. Only affects rows that also pass
   * `supportingText`; has no effect otherwise.
   * @default false
   */
  twoLine?: boolean;
  sequenceNumber?: number;
  customSelectedBgColor?: string;
  /** Explicit text/icon color to use when the item is selected (overrides on-surface token). */
  customSelectedTextColor?: string;
  noSelectedBg?: boolean;
  onPinClick?: (e: React.MouseEvent<HTMLElement>) => void;
  onMoreClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /**
   * When the row delegates its overflow menu to a parent (via `onMoreClick`
   * instead of the built-in menu), the parent owns the open/closed state. Set
   * this to `true` while that external menu is open so the row suppresses its
   * own headline tooltip (which would otherwise float over the menu).
   */
  menuOpen?: boolean;
  /**
   * Fired only after the user confirms a new name in the rename dialog that the
   * "Rename" menu item opens (list-item variant). Receives the trimmed new name.
   */
  onRename?: (newName: string) => void;
  /** Title for the rename dialog. @default DIALOG_RENAME_CHAT_TITLE */
  renameDialogTitle?: React.ReactNode;
  /** Accessible label for the rename text field. @default DIALOG_RENAME_CHAT_FIELD_LABEL */
  renameFieldLabel?: string;
  /**
   * Fired only after the user confirms deletion in the confirmation dialog
   * that the "Delete" menu item opens (list-item variant).
   */
  onDelete?: (e: React.MouseEvent<HTMLElement>) => void;
  /** Title for the delete confirmation dialog. @default DIALOG_DELETE_CHAT_TITLE */
  deleteDialogTitle?: React.ReactNode;
  /** Body copy for the delete confirmation dialog. @default DIALOG_DELETE_CHAT_BODY */
  deleteDialogBody?: React.ReactNode;
  onPinChange?: (pinned: boolean) => void;
  /**
   * When false, a pinned (`pinned`) list-item does NOT render the always-visible
   * resting pin glyph; instead it behaves like an unpinned row — clean at rest,
   * revealing the overflow (⋮) menu on hover. The menu still reflects the pinned
   * state (showing "Unpin"). Use this where the section itself already conveys
   * "pinned" (e.g. a dedicated Pinned section) so each row stays uncluttered.
   * @default true
   */
  showPinIndicator?: boolean;
  /**
   * Called when the user picks a project from the "Add to project" flyout.
   * Receives the selected project's id.
   */
  onAddToProject?: (projectId: string) => void;
  /**
   * Projects to display in the "Add to project" flyout. Each entry needs at
   * minimum an `id` and `title`; `emoji` is optional decoration.
   */
  projects?: Array<{ id: string; title: string; emoji?: string }>;
  onSettingsClick?: (e: React.MouseEvent<HTMLElement>) => void;
  onNotificationsClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /**
   * Glyph for the notifications button (defaults to `notifications`). The
   * ADK rail footer (Figma 1900:168071) draws that slot as `pest_control`.
   */
  notificationsIcon?: string;
  /** Accessible name and tooltip of that button (defaults to "Notifications"); the ADK footer's `pest_control` names itself. */
  notificationsLabel?: string;
  /**
   * Draw the red unread dot on the notifications button (default true). The
   * ADK rail footer turns it off: its `pest_control` button isn't a bell.
   */
  showNotificationsDot?: boolean;
  /**
   * Footer search action. When supplied, a search button renders as the FIRST
   * trailing icon (before notifications), matching the Figma footer order
   * search → notifications → settings.
   */
  onSearchClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /**
   * Footer Work/Developer mode switch. When supplied, a `work` button renders
   * immediately BEFORE notifications, matching the Figma footer order
   * work → notifications → settings (node 709:34907).
   */
  onModeSwitchClick?: (e: React.MouseEvent<HTMLElement>) => void;
  /**
   * Glyph for the mode-switch button. Mirrors the ACTIVE mode rather than being
   * fixed to `work`, so the footer itself tells you which mode you're in —
   * `work` in Work mode, `code_blocks` in Developer mode (the same two glyphs
   * the menu rows use).
   */
  modeSwitchIcon?: string;
  showGRing?: boolean;
  isExpanded?: boolean;
  onExpandToggle?: () => void;
  /**
   * Optional trailing control for the expandable `section` header, pinned to the
   * far right of the header row (e.g. a filter button). Rendered as a sibling of
   * the toggle button — not nested — so it can be independently clickable without
   * producing a <button> inside a <button>.
   */
  sectionAction?: React.ReactNode;
  children?: React.ReactNode;
  onSecondaryClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  secondaryIcon?: string;
  customBgColor?: string;
  badge?: React.ReactNode;
  /** If true, the expand chevron is hidden until the user hovers over the item. */
  hideChevronUntilHover?: boolean;
  /**
   * Controls how the `expandable` variant reveals its children.
   * - 'popout' (default): children appear in a hover-triggered popout flyout to
   *   the right of the row (the classic collapsed-rail flyover).
   * - 'inline': children expand vertically in place, nested 16px beneath the
   *   parent row, toggled by the `isExpanded` prop (an accordion). No popout.
   * @default 'popout'
   */
  expandMode?: 'popout' | 'inline';
};

/**
 * A Material Design List Item component.
 * https://m3.material.io/components/lists/overview
 */
export const NavRailListItem = React.forwardRef<HTMLElement, NavRailListItemProps>(
  ({
    headline,
    overline: _overline,
    supportingText,
    leadingContent,
    leadingOverhang = false,
    trailingContent,
    disabled = false,
    dimmed = false,
    variant = 'section',
    selected = false,
    selectedStyle = 'gemini-enterprise',
    selectedRounded: _selectedRounded = false,
    trailingSwitch,
    navCollapsed = false,
    paddingRight: _paddingRight,
    tooltip,
    disableTruncation: _disableTruncation = false,
    headlineClassName,
    supportingTextClassName,
    supportingTextMaxLines: _supportingTextMaxLines,
    twoLine = false,
    sequenceNumber: _sequenceNumber,
    className,
    onClick,
    customSelectedBgColor,
    customSelectedTextColor,
    noSelectedBg,
    notification,
    shortcut,
    pinned,
    more,
    inboxCount,
    onPinClick,
    onMoreClick,
    menuOpen: externalMenuOpen = false,
    onRename,
    renameDialogTitle = DIALOG_RENAME_CHAT_TITLE,
    renameFieldLabel = DIALOG_RENAME_CHAT_FIELD_LABEL,
    onDelete,
    deleteDialogTitle = DIALOG_DELETE_CHAT_TITLE,
    deleteDialogBody = DIALOG_DELETE_CHAT_BODY,
    onPinChange,
    showPinIndicator = true,
    onAddToProject,
    projects = [],
    onSettingsClick,
    onNotificationsClick,
    notificationsIcon = 'notifications',
    notificationsLabel = TOOLTIP_NOTIFICATIONS,
    showNotificationsDot: _showNotificationsDot = true,
    onSearchClick,
    onModeSwitchClick,
    modeSwitchIcon = 'work',
    onDoubleClick,
    showGRing,
    isExpanded = false,
    onExpandToggle,
    sectionAction,
    children,
    onSecondaryClick,
    secondaryIcon,
    customBgColor,
    badge,
    hideChevronUntilHover = false,
    expandMode = 'popout',
    ...props
  }, ref) => {
    // The row's own pin: the menu's Pin / Unpin flips it, and it follows the `pinned` prop whenever the prop changes.
    const [isPinned, setIsPinned] = useState(pinned);
    const [pinnedProp, setPinnedProp] = useState(pinned);
    if (pinnedProp !== pinned) {
      setPinnedProp(pinned);
      setIsPinned(pinned);
    }
    // Whether the resting pin glyph is actually shown. Pinned items can opt out
    // of the glyph (see `showPinIndicator`) while still being "pinned" for menu
    // purposes (the overflow menu keeps showing "Unpin").
    const pinVisible = isPinned && showPinIndicator;
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    // The overflow (⋮) menu can be driven EITHER by this component's own
    // internal state (`isMenuOpen`, used when no parent controls it) OR by a
    // parent that owns the menu and passes `menuOpen`. The ⋮ must stay visible
    // (and thus remain a valid, positioned anchor) whenever EITHER is open —
    // otherwise, when the row loses :hover as the menu opens, the ⋮ collapses to
    // opacity-0, the parent menu loses its anchor, and it reflows to (0,0).
    const menuIsOpen = isMenuOpen || externalMenuOpen;
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    // Once the item is clicked, its notification dot is dismissed for good — it
    // stays hidden moving forward, even after the item is no longer selected.
    // Reset only when the parent clears `notification`, so a future notification
    // can surface the dot again.
    const [notificationDismissed, setNotificationDismissed] = useState(false);
    if (!notification && notificationDismissed) setNotificationDismissed(false);
    const headlineString = typeof headline === 'string' ? headline : '';
    const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
    // The More button, which the overflow menu opens at. Held in state (set by the button's ref) so the menu reads
    // its anchor from a render value, not from a ref.
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    // The rename field state, focus handling, and submit logic now live inside
    // the shared RenameDialog component (overlays/dialogs/RenameDialog.tsx).
    const openRenameDialog = () => {
      setIsMenuOpen(false);
      setIsRenameDialogOpen(true);
    };

    const [isHovered, setIsHovered] = useState(false);
    const [, setTooltipPos] = useState<{ top: number; left: number } | null>(null);
    const [isActionHovered, setIsActionHovered] = useState(false);
    const textRef = useRef<HTMLSpanElement>(null);
    const labelContainerRef = useRef<HTMLDivElement>(null);
    const [isTruncated, setIsTruncated] = useState(false);
    const [isNormallyTruncated, setIsNormallyTruncated] = useState(false);

    const [localExpanded, setLocalExpanded] = useState(false);
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const popoutTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const isPopoutOpen = localExpanded;

    // Parent popout (if this item is rendered inside another item's flyout).
    const parentFlyout = React.useContext(NavFlyoutContext);
    // The rail body's roving group, when the row sits in a NavRail's list.
    const rowGroup = React.useContext(NavRailRowGroupContext);
    const rowKey = useStableId(undefined, 'nav-row');

    // Close this item's own flyout, then ask every ancestor flyout to close too.
    const closeFlyoutChain = React.useCallback(() => {
        if (popoutTimeoutRef.current) {
            clearTimeout(popoutTimeoutRef.current);
            popoutTimeoutRef.current = null;
        }
        setLocalExpanded(false);
        parentFlyout.closeChain();
    }, [parentFlyout]);

    const handlePopoutEnter = () => {
        if (popoutTimeoutRef.current) {
            clearTimeout(popoutTimeoutRef.current);
            popoutTimeoutRef.current = null;
        }
        setLocalExpanded(true);
    };

    const handlePopoutLeave = () => {
        popoutTimeoutRef.current = setTimeout(() => {
            setLocalExpanded(false);
        }, 150);
    };

    useEffect(() => {
      const checkTruncation = () => {
        if (!textRef.current) return;
        const el = textRef.current;
        const currentTruncated = el.scrollWidth > el.clientWidth;
        setIsTruncated(currentTruncated);

        let pr = 0;
        if (labelContainerRef.current) {
          pr = parseFloat(getComputedStyle(labelContainerRef.current).paddingRight) || 0;
        }
        setIsNormallyTruncated(el.scrollWidth > el.clientWidth + pr);
      };
      const id = requestAnimationFrame(checkTruncation);
      const observer = new ResizeObserver(checkTruncation);
      if (textRef.current) observer.observe(textRef.current);
      return () => {
        cancelAnimationFrame(id);
        observer.disconnect();
      };
    }, [headline, isHovered, menuIsOpen, isPinned]);

    const navContext = React.useContext(NavRailContext);
    const effectiveNavCollapsed = navCollapsed !== undefined ? navCollapsed : !(navContext.isExpanded ?? true);

    const localRef = React.useRef<HTMLElement>(null);

    // Stable, so a rail's roving group can take it as the row's own ref.
    const setCombinedRef = React.useCallback((node: HTMLElement | null) => {
      (localRef as React.MutableRefObject<HTMLElement | null>).current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        (ref as React.MutableRefObject<HTMLElement | null>).current = node;
      }
    }, [ref]);

    // The popout submenu (expandable variant) is anchored to the OUTER wrapper
    // div below — NOT the row itself. The row is wrapped in <Tooltip>, which
    // clones its child and REPLACES the ref (Tooltip.tsx), so a ref on the row
    // never reaches us. The wrapper div is ours and shares the row's top/left,
    // so anchoring to it positions the flyout correctly.
    const setPopoutAnchorRef = React.useCallback((node: HTMLDivElement | null) => {
      setAnchorEl((prev) => (prev === node ? prev : node));
    }, []);

    React.useEffect(() => {
      if (!isHovered || !effectiveNavCollapsed || !tooltip) return;

      const handleMouseMove = (e: MouseEvent) => {
        const element = localRef.current;
        if (!element) return;

        const rect = element.getBoundingClientRect();
        const buffer = 4;
        const isOutside = 
          e.clientX < rect.left - buffer ||
          e.clientX > rect.right + buffer ||
          e.clientY < rect.top - buffer ||
          e.clientY > rect.bottom + buffer;

        if (isOutside) {
          setIsHovered(false);
          setTooltipPos(null);
        }
      };

      window.addEventListener('mousemove', handleMouseMove);
      return () => {
        window.removeEventListener('mousemove', handleMouseMove);
      };
    }, [isHovered, effectiveNavCollapsed, tooltip]);

    const handleMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
        setIsHovered(true);
        if (effectiveNavCollapsed && tooltip) {
            const rect = e.currentTarget.getBoundingClientRect();
            setTooltipPos({
                top: rect.top + rect.height / 2,
                left: rect.right + 4
            });
        }
        // Inline (accordion) mode has no popout, so skip the hover-open machinery.
        if (variant === 'expandable' && expandMode !== 'inline') {
            handlePopoutEnter();
        }
        props.onMouseEnter?.(e);
    };

    const handleMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
        setIsHovered(false);
        setTooltipPos(null);
        if (variant === 'expandable' && expandMode !== 'inline') {
            handlePopoutLeave();
        }
        props.onMouseLeave?.(e);
    };

    const hasTrailingSwitch = !!trailingSwitch;
    let finalTrailingContent = trailingContent;

    if (hasTrailingSwitch) {
        finalTrailingContent = (
            <Switch
                checked={trailingSwitch.checked}
                onCheckedChange={trailingSwitch.onCheckedChange}
                size={trailingSwitch.size || 'small'}
                disabled={disabled || trailingSwitch.disabled}
            />
        );
    } else if (!finalTrailingContent && notification && !notificationDismissed) {
        // The notification indicator renders as a static accent dot in the
        // trailing slot (far right), aligned with the in-progress DotPulse and
        // loading spinner — and covered by the more-menu on hover. This matches
        // the "Done" variation in the Nav rail list item demo. Once the item is
        // clicked the dot is dismissed for good (see handleItemClick), since
        // clicking the chat acknowledges the completed action.
        finalTrailingContent = (
            <div
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--sys-color-accent-fixed)' }}
            />
        );
    }

    const handleItemClick = (e: React.MouseEvent<HTMLElement>) => {
        onClick?.(e);

        // Acknowledge the notification: clicking dismisses the blue dot for good.
        if (notification) setNotificationDismissed(true);

        if (hasTrailingSwitch && !trailingSwitch.disabled) {
            if ((e.target as HTMLElement).closest('[role="switch"]')) {
                return;
            }
            trailingSwitch.onCheckedChange(!trailingSwitch.checked);
        }

        // The popout opens on HOVER. A click navigates (via onClick above) to
        // the page, so the flyout should dismiss. Closing the whole chain ensures
        // a deeply-nested leaf (Foundation → Buttons → Button) dismisses ALL
        // ancestor flyouts, not just the immediate parent popout. Since the
        // pointer is already inside, no new mouseenter fires, so it stays closed
        // until the user leaves and hovers again.
        closeFlyoutChain();
    };

    const isInteractive = !disabled && (
      variant === 'expandable' ||
      variant === 'list-item' ||
      variant === 'profile' ||
      variant === 'combo' ||
      !!onClick ||
      hasTrailingSwitch ||
      (variant === 'section' && !!leadingContent)
    );
    // In a rail's list the row joins the group for its arrow keys, Home and End; its Tab stop stays its own.
    const rowMeta: RovingItemMeta = { disabled, preferred: selected };
    const groupProps = rowGroup && isInteractive ? rowGroup.itemProps(rowKey, rowMeta) : null;
    const rovingRef = groupProps?.ref;
    // The row's element goes to the group and to the row's own ref. The kit Tooltip calls its child's ref with null on
    // unmount (and on StrictMode's rehearsal) rather than running the cleanup the group's ref returns, so the cleanup
    // is kept here and run on null; without it a row joined twice (integrator request: let `useRovingFocus` do it).
    const rovingCleanupRef = useRef<(() => void) | undefined>(undefined);
    const rowRef = React.useCallback(
      (node: HTMLElement | null) => {
        rovingCleanupRef.current?.();
        rovingCleanupRef.current = undefined;
        setCombinedRef(node);
        if (!node || !rovingRef) return;
        const cleanup = rovingRef(node);
        if (typeof cleanup === 'function') rovingCleanupRef.current = cleanup;
      },
      [rovingRef, setCombinedRef],
    );
    // Use a div (with role="button") instead of <button> when there are interactive
    // trailing children (IconButtons), to avoid invalid nested <button> in <button> HTML.
    const hasInteractiveTrailing = !!(more || onMoreClick || onPinClick || onSettingsClick || variant === 'expandable' || onSecondaryClick);
    const Component = isInteractive
      ? hasInteractiveTrailing ? 'div' : 'button'
      : ('li' as React.ElementType);

    const isListItem = variant === 'list-item';
    // When a list-item carries a trailing `badge` alongside the hover-revealed ⋮
    // overflow menu, the badge occupies the far-right trailing slot AT REST and
    // then YIELDS that slot to the ⋮ ON HOVER (the ⋮ appears in the badge's
    // place) — rather than both showing at once. This mirrors the "resting
    // indicator, actions on hover" pattern the in-progress / notification-dot
    // variations already use. The pinned-glyph case is excluded because it owns
    // its own pin→⋮ swap.
    const swapBadgeForMenu = isListItem && !pinVisible && !!badge;
    const isHeader = variant === 'header';
    const isSection = variant === 'section' && !leadingContent && !onClick;
    const isProfile = variant === 'profile';
    const isRegularButton = !isHeader && !isSection && !isProfile;

    // Rows are a fixed single-line height by default. When `twoLine` is set
    // and a `supportingText` is present, grow the row so the supporting line
    // doesn't get clipped by the fixed height + `overflow-hidden` below.
    const isTwoLineRow = twoLine && !!supportingText;
    const heightClass = isProfile ? 'h-[42px]' : isTwoLineRow ? 'h-[52px]' : 'h-[32px]';
    // The header's label. A row's label keeps one type in every state (below).
    const headerLabelClass = 'body-small font-bold';
    const paddingStyle = isHeader ? { paddingLeft: '8px', paddingRight: '8px' }
                         // Collapsed: 6px centers the 20px icon in the 32px button.
                         // Expanded: 8px L/R padding (canonical "Nav rail list item"
                         // value, matched by the UI Library demo). The collapsed
                         // ml-[2px] offsets the 2px difference (8px - 6px), so the icon
                         // stays at the same x in both states. The trailing slot has its
                         // own reserved space via labelPaddingClass (pr-[28px]/pr-[52px]).
                         : effectiveNavCollapsed ? { paddingLeft: '6px', paddingRight: '6px' }
                                                 : { paddingLeft: '8px', paddingRight: '8px' };

    const renderSizedIcon = (icon: React.ReactNode) => {
      if (!icon || !React.isValidElement<{ className?: string, style?: React.CSSProperties }>(icon)) return icon;
      
      // A leading glyph arrives here as a `LiveIcon` (`finalLeadingContent`), which forwards `className` to its `<Icon>`.
      const isMaterialIcon = icon.type === Icon || icon.type === LiveIcon;
      
      if (isMaterialIcon) {
          // Size only — <Icon> derives the stroke weight from the 20px size
          // (UI kit ramp: opsz 20 / wght 320), so no weight override here.
          return React.cloneElement(icon, {
              className: cn(icon.props.className, 'text-[20px]'),
          });
      } else if (typeof icon.type === 'string' && (icon.type === 'div' || icon.type === 'span')) {
        return icon;
      } else {
          const existingClasses = icon.props.className?.split(' ').filter(c => !c.startsWith('w-') && !c.startsWith('h-')) || [];
          return React.cloneElement(icon, { className: cn(...existingClasses, '!w-[20px]', '!h-[20px]') });
      }
    };

    let hasSelectedChild = false;
    const checkSelected = (node: React.ReactNode) => {
      if (Array.isArray(node)) {
        node.forEach(checkSelected);
      } else if (React.isValidElement(node)) {
        if ((node.props as any).selected) {
          hasSelectedChild = true;
        }
      }
    };
    checkSelected(children);

    const isItemSelected = selected || (effectiveNavCollapsed && hasSelectedChild);
    const showSelection = isItemSelected;

    let totalSubInboxCount = 0;
    React.Children.forEach(children, (child) => {
      if (React.isValidElement(child) && child.props && typeof (child.props as any).inboxCount === 'number') {
        totalSubInboxCount += (child.props as any).inboxCount;
      }
    });

    // A leading glyph is live: it plays its hover effect when the pointer
    // settles on the row (the row is the hover host, `iconFxHostProps` below), and a selected row draws its selected form
    // (`LiveIcon filled`): the font's fill for most glyphs, or designed art (`iconSelectedArt.ts`) under the glyph at rest
    // for six; no panel glyph uses the heavier-stroke fallback. The swap is instant: no transition.
    // Disabled or dimmed rows keep hover motion off (`effect="none"`), and a glyph naming `outline` keeps its outline.
    const isLeadingIcon = React.isValidElement<React.ComponentProps<typeof Icon>>(leadingContent) && leadingContent.type === Icon;
    const isLeadingLiveIcon = React.isValidElement<React.ComponentProps<typeof LiveIcon>>(leadingContent) && leadingContent.type === LiveIcon;
    const leadingIconProps = isLeadingIcon ? leadingContent.props : isLeadingLiveIcon ? leadingContent.props : null;
    const finalLeadingContent = leadingIconProps ? (
      <LiveIcon
        {...leadingIconProps}
        effect={disabled || dimmed ? 'none' : isLeadingLiveIcon ? leadingContent.props.effect : undefined}
        filled={showSelection && !String(leadingIconProps.children).includes('outline')}
      />
    ) : (
      leadingContent
    );

    const baseClasses = cn(
      'relative flex items-center overflow-hidden focus:outline-none group transition-[width,margin-left,padding-left,padding-right] duration-medium1 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
      (effectiveNavCollapsed && isRegularButton) ? 'w-[32px] h-[32px] ml-[2px]' : 'w-full text-left',
      isHeader ? 'rounded-none' : 'rounded-full',
      selectedStyle !== 'project' && 'button--kit-focus-ring',
      isInteractive && 'cursor-pointer'
    );
    
    // Colors
    // Default: bg = transparent, text & icon = on-surface
    // Hover: bg = state-hover (8%), text & icon = on-surface
    // Selected: bg = surface-dim, text & icon = on-surface

    const isProjectStyle = selectedStyle === 'project';
    const isKitStyle = !isProjectStyle;

    // Selection is the fill and the glyph's filled form, never the type (states are ink and
    // fill, never type): no weight class rides on `showSelection`.
    const colorClasses = isActionHovered
      ? cn(
          'text-ui-on-surface',
          showSelection ? (noSelectedBg ? '!bg-transparent' : '!bg-ui-surface-dim') : '!bg-transparent'
        )
      : showSelection
        ? cn(
            'text-ui-on-surface',
            !customSelectedBgColor && !noSelectedBg && 'bg-ui-surface-dim hover:!bg-ui-state-hover'
          )
        : cn(
            'text-ui-on-surface',
            // The `header` variant is a static, non-interactive section label —
            // it must not show a hover background pill.
            isHeader ? 'bg-transparent' : 'bg-transparent hover:bg-ui-state-hover'
          );

    const pseudoBgClasses = '';

    const iconColorClasses = 'text-ui-on-surface';

    // When a customSelectedTextColor is provided, scope --sys-color-on-surface
    // to that value so all children (body-small, text-ui-on-surface,
    // icons) pick it up automatically via CSS inheritance.
    const customPillOnSurfaceOverride: React.CSSProperties =
      showSelection && customSelectedBgColor && customSelectedTextColor && !isActionHovered
        ? ({ '--sys-color-on-surface': customSelectedTextColor } as React.CSSProperties)
        : {};

    // Right margin that stops the profile row's selected/hover pill before the
    // trailing action icons, so the pill never runs underneath them.
    //
    // This used to enumerate combinations of notifications + settings only, so
    // any THIRD button overflowed the reserved space and the pill collided with
    // it — visible as the Option 2 "Light Switch" work icon sitting inside the
    // selected pill. Counting the actions instead scales to however many are
    // rendered. Each button is 32px wide on a 40px pitch, plus a 4px tail:
    // 1 -> 44, 2 -> 84, 3 -> 124 (which is exactly the value the admin console
    // was already hardcoding for its own three).
    const trailingActionCount = [
      onSearchClick,
      onModeSwitchClick,
      onNotificationsClick,
      onSettingsClick,
    ].filter(Boolean).length;
    // Static class strings, not an interpolated `mr-[${n}px]` — Tailwind's JIT
    // only picks up classes it can see literally in the source.
    const TRAILING_MARGIN: Record<number, string> = {
      0: '',
      1: 'mr-[44px]',
      2: 'mr-[84px]',
      3: 'mr-[124px]',
      4: 'mr-[164px]',
    };
    const profileButtonMargin = !effectiveNavCollapsed
      ? TRAILING_MARGIN[trailingActionCount] ?? 'mr-[164px]'
      : '';

    // Expandable section header ("Header (expandable)"): a muted section label
    // with an expand/collapse caret to the right of the name. Collapsed shows
    // `chevron_right` (points right); expanded shows `expand_more` (points down)
    // and renders any children below, left-aligned with the header (no indent).
    // Text + caret default to on-surface-variant and brighten to on-surface on
    // hover; the whole header is the toggle target. Activated by pairing the
    // default `variant="section"` with an `onExpandToggle` handler.
    if (variant === 'section' && onExpandToggle && !effectiveNavCollapsed) {
      return (
        <div className={cn('relative flex flex-col w-full', className)}>
          <button
            ref={setCombinedRef as any}
            type="button"
            aria-expanded={isExpanded}
            disabled={disabled}
            onClick={(e) => { onClick?.(e as React.MouseEvent<HTMLElement>); onExpandToggle(); }}
            className={cn(
              // `relative` is required: button--kit-focus-ring renders an
              // absolutely-positioned ::before (the focus ring at inset:-5px).
              // Without a positioned host it resolves against a far ancestor and
              // balloons to cover the whole nav, poking 5px past the scroll
              // viewport edges — which surfaces a phantom scrollbar even when all
              // content fits (and breaks the focus ring's geometry).
              'group relative flex items-center gap-1 w-full text-left bg-transparent border-none cursor-pointer rounded-large',
              'text-ui-on-surface-variant hover:text-ui-on-surface transition-colors',
              'button--kit-focus-ring',
              // Reserve room on the right so a long headline never slides under
              // the pinned trailing action.
              Boolean(sectionAction) && 'pr-8',
              disabled && 'opacity-38 pointer-events-none'
            )}
            style={{ height: '32px', paddingLeft: '8px', paddingRight: '8px', ...props.style }}
          >
            {/* `.body-small` hard-codes color: on-surface, so it must be
                overridden with `!` (important) to honor the muted default +
                hover brighten. `group-hover` keys off the parent button. */}
            <span
              className={cn('body-small truncate !text-ui-on-surface-variant group-hover:!text-ui-on-surface transition-colors', headlineClassName)}
              style={{ fontFamily: '"Google Sans Flex", "Google Sans", sans-serif' }}
            >
              {headline}
            </span>
            {/* Chevron is hidden by default and only fades in on hover (or
                keyboard focus of the toggle button), keying off the parent
                button's `group` class. */}
            <Icon
              className="shrink-0 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
              style={{ fontSize: '20px' }}
            >
              {isExpanded ? 'expand_more' : 'chevron_right'}
            </Icon>
          </button>
          {/* Trailing action (e.g. a filter button), pinned to the right edge of
              the header row. A sibling of the toggle button — not nested — so it
              stays independently clickable. */}
          {sectionAction && (
            <div className="absolute right-1 top-0 h-[32px] flex items-center">
              {sectionAction}
            </div>
          )}
          {isExpanded && children != null && (
            <div className="flex flex-col w-full">
              {children}
            </div>
          )}
        </div>
      );
    }

    if (isProfile) {
      return (
        <li
          ref={setCombinedRef as any}
          className={cn(
            'relative flex text-left w-full focus:outline-none group',
            effectiveNavCollapsed ? 'flex-col-reverse items-start gap-1 h-auto' : 'items-center h-[40px]',
            className
          )}
          style={{ 
            ...props.style, 
            padding: effectiveNavCollapsed ? '0' : '0 4px 0 0'
          }}
          {...props}
        >
          <button
            {...iconFxHostProps}
            onClick={handleItemClick}
            onDoubleClick={onDoubleClick}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            className={cn(
              'relative flex items-center min-w-0 rounded-full focus:outline-none py-0 transition-none duration-0 cursor-pointer hover:bg-[var(--sys-color-state-hover)]',
              isKitStyle && 'button--kit-focus-ring',
              // Open, the button fills the 40px row, so its fill and target keep their height with no leading glyph
              // (the ADK footer's Cloud row).
              effectiveNavCollapsed ? 'w-10 h-10 justify-center shrink-0 p-0' : 'pl-0 pr-1 flex-1 self-stretch',
              !effectiveNavCollapsed && profileButtonMargin,
              selected ? (isKitStyle ? 'bg-ui-surface-dim text-ui-on-surface ui-state-layer' : (isProjectStyle ? 'text-ui-on-surface-variant' : 'bg-ui-surface-dim text-ui-on-surface')) : (isKitStyle ? 'bg-transparent text-ui-on-surface ui-state-layer' : (isProjectStyle ? 'bg-transparent text-ui-on-surface-variant' : 'bg-transparent text-ui-on-surface ui-state-layer')),
              isProjectStyle && 'active:bg-ui-state-pressed'
            )}
          >
            {finalLeadingContent && (
              <div className={cn(iconColorClasses, 'shrink-0 w-10 h-10 flex items-center justify-center relative')}>
                {showGRing && <GRingIcon className="absolute top-[4px] left-[4px] pointer-events-none" />}
                {finalLeadingContent}
              </div>
            )}
            <div className={cn(
              'flex flex-col items-start min-w-0 overflow-hidden',
              navRailRevealClasses(!effectiveNavCollapsed),
              effectiveNavCollapsed ? 'pointer-events-none absolute overflow-hidden w-0 h-0' : 'w-full flex-1 ml-1'
            )}>
              <div className={cn("body-medium text-ui-on-surface truncate w-full text-left", headlineClassName)}>{headline}</div>
              {supportingText && <div className="body-small text-ui-on-surface-variant truncate w-full text-left">{supportingText}</div>}
            </div>
          </button>

          {(onSettingsClick || onNotificationsClick || onSearchClick) && (
            <>
              {!effectiveNavCollapsed ? (
                <div
                  className={cn(
                    "absolute right-1 top-[2px] flex items-center gap-0.5",
                    "shrink-0",
                    "bg-transparent",
                    // Fade in (CSS animation) only once the rail is NEARLY fully
                    // expanded, animating into place as `right-1` moves out with
                    // the widening rail — so Settings/Notifications never overlap
                    // the avatar/label while the rail is still narrow. This branch
                    // mounts fresh on expand, so an animation (not a transition)
                    // is required; on collapse it unmounts and the icons vanish
                    // immediately.
                    NAV_RAIL_TRAILING_FADE_IN_CLASS
                  )}
                >
                  {/* Search sits FIRST, before notifications — the footer order
                      in the Option 2.2 design is search → notifications →
                      settings. Styling deliberately mirrors the two buttons
                      below so the trio reads as one group. */}
                  {onSearchClick && (
                    <Tooltip content={PLACEHOLDER_SEARCH} placement="bottom">
                      <IconButton
                        {...iconFxHostProps}
                        size={isProjectStyle ? "xsmall" : "ui-small"}
                        variant={isProjectStyle ? "standard" : "on-surface"}
                        className={cn(
                          isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                        )}
                        style={{ width: '32px', height: '32px' }}
                        aria-label={PLACEHOLDER_SEARCH}
                        onClick={(e) => { e.stopPropagation(); onSearchClick(e); }}
                      >
                        {isProjectStyle ? (
                          <LiveIcon>search</LiveIcon>
                        ) : (
                          <LiveIcon
                            style={{
                              textAlign: 'center',
                              fontSize: '20px',
                              fontStyle: 'normal',
                              lineHeight: 'normal',
                            }}
                          >
                            search
                          </LiveIcon>
                        )}
                      </IconButton>
                    </Tooltip>
                  )}
                  {/* Work/Developer mode switch — sits immediately before
                      notifications per the Option 2 "Light Switch" design
                      (node 709:34907: work → notifications → settings). Same
                      styling as its two neighbours so the trio reads as one
                      group. */}
                  {onModeSwitchClick && (
                    <Tooltip content={TOOLTIP_SWITCH_MODE} placement="bottom">
                      <IconButton
                        size={isProjectStyle ? "xsmall" : "ui-small"}
                        variant={isProjectStyle ? "standard" : "on-surface"}
                        className={cn(
                          isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                        )}
                        style={{ width: '32px', height: '32px' }}
                        aria-label={TOOLTIP_SWITCH_MODE}
                        data-mode-switch-trigger
                        onClick={(e) => { e.stopPropagation(); onModeSwitchClick(e); }}
                      >
                        {isProjectStyle ? (
                          <Icon>{modeSwitchIcon}</Icon>
                        ) : (
                          <Icon
                            style={{
                              textAlign: 'center',
                              fontSize: '20px',
                              fontStyle: 'normal',
                              lineHeight: 'normal',
                            }}
                          >
                            {modeSwitchIcon}
                          </Icon>
                        )}
                      </IconButton>
                    </Tooltip>
                  )}
                  {onNotificationsClick && (
                    <div className="relative w-max">
                      <Tooltip content={notificationsLabel} placement="bottom">
                        <IconButton 
                          size={isProjectStyle ? "xsmall" : "ui-small"} 
                          variant={isProjectStyle ? "standard" : "on-surface"} 
                          className={cn(
                            isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                          )}
                          style={{ width: '32px', height: '32px' }}
                          data-notifications-trigger
                          aria-label={notificationsLabel}
                          onClick={(e) => { e.stopPropagation(); onNotificationsClick(e); }}
                        >
                          {isProjectStyle ? (
                            <Icon>{notificationsIcon}</Icon>
                          ) : (
                            <Icon
                              style={{
                                textAlign: 'center',
                                fontSize: '20px',
                                fontStyle: 'normal',
                                lineHeight: '50px',
                              }}
                            >
                              {notificationsIcon}
                            </Icon>
                          )}
                        </IconButton>
                      </Tooltip>
                    </div>
                  )}
                  {onSettingsClick && (
                    <Tooltip content={TOOLTIP_SETTINGS_HELP} placement="bottom">
                      <IconButton 
                        {...iconFxHostProps}
                        size={isProjectStyle ? "xsmall" : "ui-small"} 
                        variant={isProjectStyle ? "standard" : "on-surface"} 
                        className={cn(
                          isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                        )}
                        style={{ width: '32px', height: '32px' }}
                        aria-label={TOOLTIP_SETTINGS_HELP}
                        onClick={(e) => { e.stopPropagation(); onSettingsClick(e); }}
                      >
                        {isProjectStyle ? (
                          <LiveIcon>settings</LiveIcon>
                        ) : (
                          <LiveIcon 
                            style={{ 
                              textAlign: 'center',
                              fontSize: '20px',
                              fontStyle: 'normal',
                              lineHeight: 'normal',
                            }}
                          >
                            settings
                          </LiveIcon>
                        )}
                      </IconButton>
                    </Tooltip>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1 mt-1 w-10">
                  {onNotificationsClick && (
                    <div className="relative shrink-0 bg-transparent w-max">
                      <Tooltip content={notificationsLabel} placement="right">
                        <IconButton 
                          size={isProjectStyle ? "xsmall" : "ui-small"} 
                          variant={isProjectStyle ? "standard" : "on-surface"} 
                          className={cn(
                            isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                          )}
                          style={{ width: '32px', height: '32px' }}
                          data-notifications-trigger
                          aria-label={notificationsLabel}
                          onClick={(e) => { e.stopPropagation(); onNotificationsClick(e); }}
                        >
                          {isProjectStyle ? (
                            <Icon>{notificationsIcon}</Icon>
                          ) : (
                            <Icon
                              style={{
                                textAlign: 'center',
                                fontSize: '20px',
                                fontStyle: 'normal',
                                lineHeight: '50px',
                              }}
                            >
                              {notificationsIcon}
                            </Icon>
                          )}
                        </IconButton>
                      </Tooltip>
                    </div>
                  )}
                  {onSettingsClick && (
                    <div className="shrink-0 bg-transparent">
                      <Tooltip content={TOOLTIP_SETTINGS_HELP} placement="right">
                        <IconButton 
                          {...iconFxHostProps}
                          size={isProjectStyle ? "xsmall" : "ui-small"} 
                          variant={isProjectStyle ? "standard" : "on-surface"} 
                          className={cn(
                            isProjectStyle ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" : "text-ui-on-surface flex items-center justify-center p-0"
                          )}
                          style={{ width: '32px', height: '32px' }}
                          aria-label={TOOLTIP_SETTINGS_HELP}
                        onClick={(e) => { e.stopPropagation(); onSettingsClick(e); }}
                        >
                          {isProjectStyle ? (
                            <LiveIcon>settings</LiveIcon>
                          ) : (
                            <LiveIcon 
                              style={{ 
                                textAlign: 'center',
                                fontSize: '20px',
                                fontStyle: 'normal',
                                lineHeight: 'normal',
                              }}
                            >
                              settings
                            </LiveIcon>
                          )}
                        </IconButton>
                      </Tooltip>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </li>
      );
    }

    const handleKeyDown = hasInteractiveTrailing
      ? (e: React.KeyboardEvent<HTMLElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleItemClick(e as unknown as React.MouseEvent<HTMLElement>);
          }
        }
      : undefined;

    // A list item can show a persistently-visible trailing indicator (the
    // in-progress DotPulse or the loading spinner) even when it isn't hovered,
    // pinned, or open. Reserve space for it so the truncated headline never runs
    // underneath it. When BOTH a persistent indicator AND the pin are visible
    // (a pinned, in-progress task), reserve the wider two-column slot.
     const hasPersistentTrailing = isListItem && !!finalTrailingContent;
     // For non-list-item rows (the default variant) with trailing content,
     // reserve space on hover so the timestamp doesn't overlap the label text.
     const hasHoverTrailing = !isListItem && !!finalTrailingContent;
     const labelPaddingClass = !isListItem
       ? (hasHoverTrailing ? 'group-hover:pr-[52px] transition-[padding] duration-150' : '')
         : (pinVisible && hasPersistentTrailing)
           ? 'pr-[52px]'
          : (menuIsOpen || pinVisible || hasPersistentTrailing || inboxCount !== undefined || badge)
            ? 'pr-[28px]'
            : 'group-hover:pr-[28px]';

    const mainContent = (
      <Component
        ref={rowRef as any}
        onClick={handleItemClick}
        onDoubleClick={onDoubleClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        // The row is its glyph's hover host: the live glyph plays when the pointer settles on the row
        // (`iconEffectPlayer.ts`).
        {...iconFxHostProps}
        data-nav-row={!isHeader ? '' : undefined}
        data-nav-selected={!isHeader && showSelection ? 'true' : undefined}
        {...(hasInteractiveTrailing
          ? { role: 'button', tabIndex: disabled ? -1 : 0, 'aria-disabled': disabled || undefined }
          : { disabled }
        )}
        {...(groupProps ? { [NAV_ROW_KEY_ATTR]: rowKey, 'data-sdk-part': 'nav-rail-row' } : null)}
        className={cn(
          baseClasses,
          heightClass,
          colorClasses,
          variant === 'expandable' && 'ExpandableSectionRow',
          (disabled || (effectiveNavCollapsed && (isListItem || isHeader))) && 'pointer-events-none',
          // Disabled/dimmed styling is applied per-element below: the label text,
          // leading icon, and trailing content all use the
          // `--sys-color-state-disabled-label` token (a solid 0.38-alpha grey).
          // We color each element with the token directly rather than dimming the
          // whole row: this project's Tailwind setup defines no `opacity-38`
          // utility (so it would be a no-op on the icon), and a blanket opacity
          // would also double-dim the token-colored label text.
          pseudoBgClasses,
          className
        )}
        style={{
          ...props.style, 
          ...paddingStyle,
          ...customPillOnSurfaceOverride,
          backgroundColor: (showSelection && customSelectedBgColor) ? customSelectedBgColor : undefined,
          // 16px on the 32px row: Figma keeps a radius of half the height round (a capsule).
          ...smoothCornersFor(16, 32),
        }}
        {...props}
        // After the caller's props, so a caller's `onKeyDown` joins the row's keys instead of replacing them:
        // the caller's handler first, then the row's own Enter and Space (a row with trailing controls), then
        // the group's arrows, Home and End; a key one of them takes stays theirs.
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
          (props.onKeyDown as React.KeyboardEventHandler<HTMLElement> | undefined)?.(e);
          if (!e.defaultPrevented) handleKeyDown?.(e);
          if (!e.defaultPrevented && groupProps) (groupProps.onKeyDown as React.KeyboardEventHandler<HTMLElement>)(e);
        }}
      >
        <div className="flex items-center w-full relative px-0 justify-start gap-2" style={{ zIndex: 2 }}>
          {finalLeadingContent && (
            <div className={cn(
              iconColorClasses,
              'shrink-0 flex items-center justify-start max-w-[40px]',
              (disabled || dimmed) && '!text-ui-state-disabled-label',
              // A live glyph is not clipped here: its story's extras may paint `ICON_FX_REACH` past the 20px box, and
              // the row's pill clips them. Every other mark (the avatar) clips at the slot.
              !(isSection && effectiveNavCollapsed) && !leadingOverhang && !leadingIconProps && 'overflow-hidden'
            )}>
              <span className="relative inline-flex items-center">
                {renderSizedIcon(finalLeadingContent)}
                {variant === 'expandable' && effectiveNavCollapsed && totalSubInboxCount > 0 && (
                  <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 min-h-[18px] px-1 bg-ui-accent rounded-full flex items-center justify-center min-w-[18px] z-10">
                    <span className="body-small text-ui-on-surface font-bold leading-none">{totalSubInboxCount}</span>
                  </div>
                )}
                {isSection && effectiveNavCollapsed && inboxCount !== undefined && (
                  <motion.div
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      type: "spring",
                      stiffness: 500,
                      damping: 30,
                      delay: 0.3
                    }}
                    className="w-[6px] h-[6px] bg-[color:var(--sys-color-accent-fixed)] rounded-full absolute top-0 right-0 -translate-y-1/2 translate-x-1/2"
                  />
                )}
              </span>
            </div>
          )}
          <div className={cn(
            'flex items-center justify-between min-w-0 overflow-hidden whitespace-nowrap',
            // Symmetric crossfade in both directions coordinated with the rail's 240ms glide.
            effectiveNavCollapsed
              ? 'w-full flex-1 opacity-0 transition-opacity ease-out duration-100 delay-0 pointer-events-none motion-reduce:transition-none'
              : 'w-full flex-1 opacity-100 transition-opacity ease-[cubic-bezier(0.23,1,0.32,1)] duration-150 delay-[40ms] motion-reduce:transition-none motion-reduce:delay-0'
          )}>
            <div 
              ref={labelContainerRef}
              className={cn(
              "flex-1 min-w-0 overflow-hidden",
              // Reserve room on the right so the headline truncates instead of
              // running under the trailing slot. Persistent padding whenever
              // something shows at rest (notification dot / in-progress pulse /
              // spinner via finalTrailingContent, inbox count, or a badge);
              // otherwise only reserve space on hover for the 3-dot menu. The
              // pinned + persistent-trailing case widens to pr-[52px].
              labelPaddingClass
            )}>
              <div className="flex flex-col items-stretch w-full min-w-0 overflow-hidden">
                <div 
                  className={cn(
                    'truncate w-full text-left', 
                    isProfile ? 'body-medium text-ui-on-surface' : 
                    isHeader ? headerLabelClass :
                    // One type whatever the state: selection is the fill and the filled glyph.
                    isKitStyle ? 'body-small' : 'body-small font-medium',
                    isHeader && 'text-ui-on-surface-variant',
                    // Disabled label text: --sys-color-state-disabled-label.
                    // `!` overrides the color hard-coded by the body-* type classes.
                    // `dimmed` reuses the same greyed text while staying clickable.
                    (disabled || dimmed) && '!text-ui-state-disabled-label',
                    headlineClassName
                  )}
                  style={
                    isProfile ? { fontVariationSettings: "'wdth' 92", fontFamily: '"Google Sans Flex", "Google Sans", sans-serif' } : 
                    !isHeader ? { fontFamily: '"Google Sans Flex", "Google Sans", sans-serif' } : 
                    undefined
                  }
                >
                  <span className="inline-flex items-center align-bottom max-w-full">
                    <span ref={textRef as any} className="truncate">{headline}</span>
                  </span>
                </div>
                {supportingText && (
                  <div 
                    className={cn('truncate w-full text-left', (isProfile || isKitStyle) ? 'body-small text-ui-on-surface-variant' : 'body-small text-ui-on-surface-variant', (disabled || dimmed) && '!text-ui-state-disabled-label', supportingTextClassName)}
                    style={isProfile ? { fontVariationSettings: "'wdth' 92", fontFamily: '"Google Sans Flex", "Google Sans", sans-serif' } : undefined}
                  >
                    {supportingText}
                  </div>
                )}
              </div>
            </div>
            {(finalTrailingContent || notification || shortcut || isPinned || more || onMoreClick || inboxCount !== undefined || variant === 'expandable' || onSecondaryClick || badge) && (
              <div className={cn(
                'ml-2 body-small font-medium shrink-0 flex items-center gap-2',
                // right-0 aligns the trailing slot (shortcut, badge, notification
                // dot, ⋮ overflow menu, pin, inbox count) flush with the row's
                // content box, so it respects the row's 8px right padding instead
                // of spilling into the scroll wrapper's pr-2 gutter. The dot and
                // the ⋮ that replaces it on hover move together, so they stay
                // aligned (see the 24px-box note below).
                !effectiveNavCollapsed && 'absolute right-0',
                // Trailing content FADES in (CSS animation) only once the rail is
                // NEARLY fully expanded — after the item label is revealed and the
                // right edge has moved out to make room — so wide trailing labels
                // (e.g. PREVIEW) never overlap the label. An animation (not a
                // transition) is required because the slot often mounts fresh on
                // expand (e.g. PREVIEW = trailingContent gated on isNavExpanded),
                // and a transition wouldn't animate on mount.
                !effectiveNavCollapsed && NAV_RAIL_TRAILING_FADE_IN_CLASS,
                // On collapse, disappear IMMEDIATELY (like the PREVIEW badge,
                // which unmounts). Non-gated trailing such as the inbox count
                // badge would otherwise lose its `absolute right-0` at t=0 and
                // jump in-flow next to the label, lingering as the rail narrows.
                // `hidden` removes it at once; on expand it re-displays and the
                // fade-in animation replays.
                effectiveNavCollapsed && 'hidden',
                (disabled || dimmed) && '!text-ui-state-disabled-label',
                iconColorClasses
              )}>
                {shortcut && <span className="text-ui-on-surface-variant opacity-0 group-hover:opacity-100">{shortcut}</span>}

                {/* Trailing order (left → right): badge slot → pin/⋮. The `badge`
                    slot renders BEFORE the pin so the pin stays flush at the far
                    right and the badge sits to its left. The badge slot itself
                    holds any status pills plus the shared "group" marker, ordered
                    by the consumer (status badges first, then group) — giving the
                    overall order Badge → Group → Pinned.
                    In the `swapBadgeForMenu` case the badge instead OWNS the
                    far-right slot at rest and is DISPLAY-hidden on hover (or while
                    the menu is open) so the ⋮ overflow menu below takes its place. */}
                {badge && (swapBadgeForMenu ? (
                  <span className={cn(
                    'inline-flex items-center shrink-0',
                    menuIsOpen ? 'hidden' : 'group-hover:hidden'
                  )}>
                    {badge}
                  </span>
                ) : badge)}

                {/* For PINNED list items, render the trailing content (e.g. the
                    in-progress DotPulse) to the LEFT of the pin so the pin stays
                    pinned to the far right. For UNPINNED rows the dot instead
                    rests inside the action slot below (far right, aligned with
                    the pin column). */}
                {variant === 'list-item' && pinVisible && (
                  React.isValidElement(finalTrailingContent) && finalTrailingContent.type === Icon ? (
                    // A bare glyph is not a control: the row is already a button, and a button inside it is invalid.
                    <span className="flex size-6 shrink-0 items-center justify-center text-ui-on-surface">
                      {finalTrailingContent}
                    </span>
                  ) : (
                    finalTrailingContent
                  )
                )}

                {variant === 'list-item' ? (
                  <>
                    {pinVisible ? (
                      <>
                        <IconButton 
                          size="ui-xsmall" 
                          variant="on-surface" 
                          onClick={(e) => { e.stopPropagation(); if (onMoreClick) { onMoreClick(e); } else { setIsMenuOpen(true); } }}
                          onMouseEnter={() => setIsActionHovered(true)}
                          onMouseLeave={() => setIsActionHovered(false)}
                          className={cn(
                            'transition-none duration-0 nav-action',
                            menuIsOpen ? 'hidden' : 'group-hover:hidden'
                          )}
                        >
                          <Icon 
                            font="primary"
                            style={{
                              color: 'var(--sys-color-on-surface)',
                              fontSize: '16px',
                            }}
                          >
                            push_pin
                          </Icon>
                        </IconButton>
                        <IconButton 
                          size="ui-xsmall" 
                          variant="on-surface" 
                          onClick={(e) => { e.stopPropagation(); if (onMoreClick) { onMoreClick(e); } else { setIsMenuOpen(true); } }}
                          onMouseEnter={() => setIsActionHovered(true)}
                          onMouseLeave={() => setIsActionHovered(false)}
                          className={cn(
                            'transition-none duration-0 nav-action',
                            menuIsOpen ? 'block' : 'hidden group-hover:block'
                          )}
                          ref={setMenuAnchor}
                        >
                          <Icon 
                            font="primary"
                            style={{
                              color: 'var(--sys-color-on-surface-variant)',
                              fontSize: '20px',
                            }}
                          >
                            more_vert
                          </Icon>
                        </IconButton>
                      </>
                    ) : (
                      <div className={cn(
                        'relative items-center justify-center',
                        // Badge-swap: the ⋮ block is DISPLAY-toggled — collapsed
                        // (0 width) at rest so the badge hugs the far right, then
                        // revealed on hover (or while the menu is open) in the
                        // badge's place. Otherwise it stays in-flow and cross-fades
                        // via opacity (dot→⋮, or a plain hover-revealed ⋮).
                        swapBadgeForMenu
                          ? (menuIsOpen ? 'flex' : 'hidden group-hover:flex')
                          : 'flex'
                      )}>
                        {/* In-progress DotPulse rests in the action slot (far
                            right, aligned with the pin column on pinned rows).
                            The 3-dot menu covers it on hover. */}
                        {finalTrailingContent && (
                          <span className={cn(
                            // Match the ui-xsmall IconButton box (24px) so the
                            // dot's center aligns exactly with the pin/menu glyph
                            // (a bare 20px box lands ~2px off).
                            'flex items-center justify-center w-6 h-6 transition-opacity duration-150',
                            menuIsOpen ? 'opacity-0' : 'opacity-100 group-hover:opacity-0'
                          )}>
                            {finalTrailingContent}
                          </span>
                        )}
                        <span className={cn(
                          'flex items-center justify-center transition-opacity duration-150',
                          Boolean(finalTrailingContent) && 'absolute inset-0',
                          // In the badge-swap case the parent block above is
                          // display-toggled, so the ⋮ itself is simply visible.
                          swapBadgeForMenu
                            ? 'opacity-100'
                            : (menuIsOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')
                        )}>
                          <IconButton 
                            size="ui-xsmall" 
                            variant="on-surface" 
                            onClick={(e) => { e.stopPropagation(); if (onMoreClick) { onMoreClick(e); } else { setIsMenuOpen(true); } }}
                            onMouseEnter={() => setIsActionHovered(true)}
                            onMouseLeave={() => setIsActionHovered(false)}
                            className="transition-none duration-0 nav-action"
                            ref={setMenuAnchor}
                          >
                            <Icon 
                              font="primary"
                              style={{
                                color: 'var(--sys-color-on-surface-variant)',
                                fontSize: '20px',
                              }}
                            >
                              more_vert
                            </Icon>
                          </IconButton>
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {!isPinned && (pinned || onPinClick) && (
                      <IconButton 
                        size="ui-xsmall" 
                        variant="on-surface" 
                        onClick={(e) => { e.stopPropagation(); onPinClick?.(e); }}
                        onMouseEnter={() => setIsActionHovered(true)}
                        onMouseLeave={() => setIsActionHovered(false)}
                        className={cn(
                          'transition-none duration-0 nav-action',
                          isListItem && !pinned && 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        <Icon 
                          font="primary"
                          style={{
                            color: 'var(--sys-color-on-surface)',
                            fontSize: '16px',
                          }}
                        >
                          push_pin
                        </Icon>
                      </IconButton>
                    )}
                    {!isPinned && (more || onMoreClick) && (
                      <IconButton 
                        size="ui-xsmall" 
                        variant="on-surface" 
                        onClick={(e) => { e.stopPropagation(); onMoreClick?.(e); }}
                        onMouseEnter={() => setIsActionHovered(true)}
                        onMouseLeave={() => setIsActionHovered(false)}
                        className={cn(
                          'transition-none duration-0 nav-action',
                          isListItem && (menuIsOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')
                        )}
                      >
                          <Icon 
                            font="primary"
                            style={{
                              color: 'var(--sys-color-on-surface-variant)',
                              fontSize: '20px',
                            }}
                          >
                            more_vert
                          </Icon>
                      </IconButton>
                    )}
                  </>
                )}
                
                
                
                {inboxCount !== undefined && (
                  <div className="h-5 px-1.5 bg-ui-on-surface-low rounded-full flex items-center justify-center min-w-[24px]">
                    <span className="body-small text-ui-on-surface font-semibold leading-none">{inboxCount}</span>
                  </div>
                )}
                {onSecondaryClick && (
                  <IconButton
                    size="ui-xsmall"
                    variant="on-surface"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSecondaryClick(e as any);
                    }}
                    onMouseEnter={() => setIsActionHovered(true)}
                    onMouseLeave={() => setIsActionHovered(false)}
                    className={cn(
                      iconColorClasses,
                      'nav-action',
                      effectiveNavCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                    )}
                  >
                    <Icon className="text-[16px]">{secondaryIcon || 'unfold_more'}</Icon>
                  </IconButton>
                )}
                {variant !== 'list-item' && (
                  React.isValidElement(finalTrailingContent) && finalTrailingContent.type === Icon ? (
                    // A bare glyph is not a control: the row is already a button, and a button inside it is invalid.
                    <span className="flex size-6 shrink-0 items-center justify-center text-ui-on-surface">
                      {finalTrailingContent}
                    </span>
                  ) : (
                    finalTrailingContent
                  )
                )}
                {variant === 'expandable' && totalSubInboxCount > 0 && !isExpanded && (
                  <motion.div
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1], delay: 0.06 }}
                    className="h-5 px-1.5 bg-ui-on-surface-low rounded-full flex items-center justify-center min-w-[24px]"
                  >
                    <span className="body-small text-ui-on-surface font-semibold leading-none">{totalSubInboxCount}</span>
                  </motion.div>
                )}
                {variant === 'expandable' && (
                   // The chevron is now an interactive toggle button — it is the
                   // ONLY way to collapse the nested items (a row-body click never
                   // collapses). Collapsed it shows a down caret (expand); expanded
                   // it rotates to an up caret ("Up" button) that hides the children
                   // while leaving the parent selected. stopPropagation keeps the
                   // row's select/expand handler from also firing.
                   <IconButton
                     size="ui-xsmall"
                     variant="on-surface"
                     aria-label={isExpanded ? TOOLTIP_COLLAPSE : TOOLTIP_EXPAND}
                     aria-expanded={isExpanded}
                     disabled={disabled}
                     onClick={(e) => { e.stopPropagation(); onExpandToggle?.(); }}
                     onMouseEnter={() => setIsActionHovered(true)}
                     onMouseLeave={() => setIsActionHovered(false)}
                     className={cn(
                       "shrink-0 nav-action transition-opacity duration-150",
                       hideChevronUntilHover && !isHovered ? "opacity-0" : "opacity-100"
                     )}
                   >
                     <Icon 
                       className="text-ui-on-surface-variant shrink-0 select-none transition-transform duration-200 ease-standard"
                       style={{ 
                       }}
                     >
                       {/* Inline (accordion) mode shows an up/down caret that flips
                           with the expanded state; popout mode keeps the right caret. */}
                       {expandMode === 'inline' ? (isExpanded ? 'expand_less' : 'expand_more') : 'chevron_right'}
                     </Icon>
                   </IconButton>
                 )}
              </div>
            )}
             {variant === 'list-item' && (
               <Menu
                 anchorEl={menuAnchor}
                 open={isMenuOpen}
                 onClose={() => setIsMenuOpen(false)}
                 anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
                 transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                  className="w-[196px]"
               >
                <MenuListItem
                  headline={isPinned ? MENU_UNPIN : MENU_PIN_TO_NAVIGATION}
                  leadingSymbol={isPinned ? "unpin" : "push_pin"}
                  onClick={() => {
                    const newPinned = !isPinned;
                    setIsPinned(newPinned);
                    onPinChange?.(newPinned);
                    setIsMenuOpen(false);
                  }}
                />
                 <MenuListItem
                   headline={MENU_RENAME}
                   leadingSymbol="edit"
                   onClick={openRenameDialog}
                 />
                  {onAddToProject && projects.length > 0 && (
                    <MenuListItem
                      headline={MENU_ADD_TO_PROJECT}
                      leadingSymbol="folder"
                     trailingIcon={<Icon className="text-ui-on-surface-variant" style={{ fontSize: 18 }}>chevron_right</Icon>}
                     // Hover-triggered flyout: the canonical MenuItem's built-in
                     // popout sub-menu opens on hover (mouseenter) and stays open
                     // while the pointer is over the flyout — no click required.
                     subMenuType="popout"
                     subMenuContent={
                       <div style={{ width: '200px', maxHeight: '480px', overflowY: 'auto' }}>
                         <MenuList>
                           {projects.slice(0, 10).map((project) => (
                             <MenuListItem
                               key={project.id}
                               headline={`${project.emoji ?? '📁'} ${project.title}`}
                               onClick={() => {
                                 setIsMenuOpen(false);
                                 onAddToProject(project.id);
                               }}
                             />
                           ))}
                         </MenuList>
                       </div>
                     }
                   />
                 )}
                 <MenuListItem
                   headline={BUTTON_DELETE}
                   leadingSymbol="delete"
                   onClick={() => {
                     setIsMenuOpen(false);
                     setIsDeleteDialogOpen(true);
                   }}
                 />
               </Menu>
             )}
            {variant === 'list-item' && (
              // The Rename/Delete dialogs are React descendants of the list-item
              // root (whose onClick selects/navigates to this item), but they
              // render through a portal. React synthetic events still bubble up
              // the *component* tree, so without stopping propagation here a click
              // on any dialog control (Rename / Delete / Cancel / the scrim) would
              // reach the root's onClick and auto-select this chat/task item. The
              // same portal-bubbling gotcha is already handled for keydown inside
              // RenameDialog. `display: contents` keeps this wrapper out of layout.
              <div className="contents" onClick={(e) => e.stopPropagation()}>
                <DeleteConfirmDialog
                  open={isDeleteDialogOpen}
                  onClose={() => setIsDeleteDialogOpen(false)}
                  onConfirm={(e) => onDelete?.(e)}
                  title={deleteDialogTitle}
                  body={deleteDialogBody}
                />
                <RenameDialog
                  open={isRenameDialogOpen}
                  onClose={() => setIsRenameDialogOpen(false)}
                  currentName={headlineString}
                  onRename={(newName) => onRename?.(newName)}
                  title={renameDialogTitle}
                  fieldLabel={renameFieldLabel}
                />
              </div>
            )}
          </div>
        </div>
      </Component>
    );

    const resolvedTooltip = tooltip || (typeof headline === 'string' ? headline : undefined);
    // Pinned list items (and in-progress/loading items showing a persistent
    // trailing indicator) permanently reserve trailing space, so their text can
    // be visibly truncated even when it would otherwise fit. In that case fall
    // back to the live `isTruncated` (reflects the current render, including the
    // reserved space) instead of `isNormallyTruncated` (which ignores the
    // reservation) so the full-text tooltip still appears on hover.
    const shouldShowTooltip = Boolean(resolvedTooltip) && !isMenuOpen && !externalMenuOpen && (
      effectiveNavCollapsed ||
      (!effectiveNavCollapsed && (isNormallyTruncated || ((isPinned || hasPersistentTrailing) && isTruncated)))
    );
    const wrappedContent = (
      <Tooltip 
        content={resolvedTooltip || ''} 
        placement="right" 
        disabled={!shouldShowTooltip}
      >
        {mainContent}
      </Tooltip>
    );

    if (variant === 'combo') {
      return (
        <NavComboButton
          isExpanded={!effectiveNavCollapsed}
          selected={selected}
          icon={leadingContent}
          label={typeof headline === 'string' ? headline : undefined}
          onClick={onClick as any}
          onSecondaryClick={onSecondaryClick}
          secondaryIcon={secondaryIcon}
          variant={selectedStyle === 'project' ? 'project' : 'default'}
          customSelectedBgColor={customSelectedBgColor}
          customBgColor={customBgColor}
          tooltip={tooltip}
        />
      );
    }

    if (variant === 'expandable') {
      // Inline (accordion) mode: children expand vertically in place, nested 16px
      // (pl-4) beneath the parent row and toggled by the `isExpanded` prop. There
      // is no hover popout, so the popout anchor + hover handlers are omitted.
      if (expandMode === 'inline') {
        return (
          <div className="p-0 flex flex-col w-full bg-transparent">
            {wrappedContent}
            {isExpanded && children != null && (
              <div className="flex flex-col w-full pl-4">
                {children}
              </div>
            )}
          </div>
        );
      }
      return (
        <div 
          ref={setPopoutAnchorRef}
          className="p-0 flex flex-col w-full bg-transparent"
          onMouseEnter={handlePopoutEnter}
          onMouseLeave={handlePopoutLeave}
        >
          {wrappedContent}
          {anchorEl && (
          <Menu
            anchorEl={anchorEl}
            open={isPopoutOpen}
            onClose={() => {
              setLocalExpanded(false);
            }}
            anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            onMouseEnter={handlePopoutEnter}
            onMouseLeave={handlePopoutLeave}
            hideBackdrop={true}
            // This popout opens on HOVER (see handleMouseEnter), so it must not
            // grab focus on open. Auto-focusing the first item paints the
            // keyboard `:focus-visible` ring (button--kit-focus-ring) on a
            // row the user never keyboard-focused — the stray black ring on the
            // first flyout item. Keyboard ArrowDown/Up still works from no
            // selection (Menu derives the index from document.activeElement).
            disableAutoFocus
            className="!w-[240px]"
          >
            <NavRailRowGroupContext.Provider value={null}>
            <NavFlyoutContext.Provider value={{ closeChain: closeFlyoutChain }}>
            {/* 0px inter-item gap to match the canonical UI-Library Menu (no
                container gap; MenuListItem supplies its own py-[1px]). Horizontal/
                vertical padding comes from the Menu component (py-2 px-2). */}
            <div className="flex flex-col" onClick={(e) => e.stopPropagation()}>
              {React.Children.map(children, (child) => {
                if (React.isValidElement(child)) {
                  const originalOnClick = (child.props as any).onClick;
                  const extraProps: any = {
                    onClick: (e: React.MouseEvent) => {
                      // Close this popout AND every ancestor flyout so a nested
                      // selection dismisses the whole chain. Nested expandable
                      // children manage their own closing via the provider above,
                      // but plain children (e.g. MenuListItem) rely on this.
                      closeFlyoutChain();
                      originalOnClick?.(e);
                    }
                  };
                  // NavRailListItem children need the expanded/uncollapsed hint
                  // so they render full-width inside the popout. MenuListItem
                  // children (the settings-menu component) don't take those props
                  // and would spread them onto the DOM — skip them there.
                  if (typeof child.type !== 'string' && child.type !== MenuListItem) {
                    extraProps.isExpanded = true;
                    extraProps.navCollapsed = false;
                  }
                  return React.cloneElement(child, extraProps);
                }
                return child;
              })}
            </div>
            </NavFlyoutContext.Provider>
            </NavRailRowGroupContext.Provider>
          </Menu>
          )}
        </div>
      );
    }

    return wrappedContent;
  }
);

NavRailListItem.displayName = 'NavRailListItem';
