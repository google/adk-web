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

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../styles/Icons.tsx';

import { Scrollbar, type ScrollbarRef } from '../foundation/Scrollbar.tsx';
import { NavRailListItem, NavRailRowGroupContext, NAV_ROW_KEY_ATTR, NAV_ROW_LIST_ATTR } from './NavRailListItem.tsx';
import { useRovingFocus } from '../../sdk/react/useRovingFocus.ts';
import { isCssHidden, isInertOrHidden } from '../../sdk/core/kernel/dom.ts';
import { NavRailHeader } from './NavRailHeader.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { NavRailResizeEdge } from './NavRailResizeEdge.tsx';
import { NAV_RAIL_COLLAPSED_WIDTH, NAV_RAIL_DEFAULT_WIDTH, resolveNavRailDisplay, useNavRailWidth } from './navRailWidth.ts';
import { registerNavRailFooterSlot } from './navRailFooterSlot.ts';
import { NavRailContext, navRailRevealClasses } from './navRailContext.ts';

import { IconButton, type IconButtonSize } from '../actions/IconButton.tsx';
import { BrandSpark32 } from '../../styles/icons/BrandSpark32.tsx';
import { PLACEHOLDER_SEARCH, ARIA_COLLAPSE_SIDEBAR, TOOLTIP_CLOSE_SIDEBAR, TOOLTIP_OPEN_SIDEBAR } from '../../copy.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

// --- NavRailItem ---
interface NavRailItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  trailingIconHover?: React.ReactNode; // New prop for hover state
  leadingIconHover?: React.ReactNode; // New prop for hover state leading icon
  selected?: boolean;
  selectedStyle?: 'tonal' | 'workspace' | 'gemini-enterprise';
  isExpanded?: boolean; // Injected by NavRail
  itemExpanded?: boolean; // Whether the expandable item is expanded
  isHighlighted?: boolean;
  headlineClassName?: string;
  customSelectedBgColor?: string;
  customSelectedTextColor?: string;
  tooltip?: string;
  navCollapsed?: boolean;
  shortcut?: string;
  variant?: 'section' | 'list-item' | 'header' | 'profile' | 'expandable' | 'combo';
  onSecondaryClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  secondaryIcon?: string;
  customBgColor?: string;
  onExpandToggle?: () => void;
  inboxCount?: number;
  children?: React.ReactNode;
}

const NavRailItem = React.forwardRef<HTMLButtonElement, NavRailItemProps>(
  ({ label, icon, badge, trailingIcon, trailingIconHover: _trailingIconHover, leadingIconHover: _leadingIconHover, selected = false, selectedStyle, disabled = false, isExpanded, itemExpanded, isHighlighted = false, className, onClick, customSelectedBgColor, customSelectedTextColor, tooltip, navCollapsed, shortcut, variant, headlineClassName, onSecondaryClick, secondaryIcon, customBgColor, onExpandToggle, inboxCount, children, ...props }, ref) => {
    const context = React.useContext(NavRailContext);
    const resolvedStyle = selectedStyle || context.selectedStyle || 'tonal';
    
    const trailingContent = badge || trailingIcon ? (
        <div className="flex items-center gap-1">
            {badge}
            {trailingIcon}
        </div>
    ) : null;

    const handleClick = React.useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onClick?.(e);
    }, [onClick]);

    const effectiveIsExpanded = isExpanded !== undefined ? isExpanded : (context.isExpanded || false);
    const resolvedNavCollapsed = navCollapsed !== undefined ? navCollapsed : !effectiveIsExpanded;

    return (
      <NavRailListItem
        ref={ref as React.ForwardedRef<HTMLButtonElement>}
        variant={variant || "section"}
        headline={label}
        headlineClassName={headlineClassName}
        leadingContent={icon}
        trailingContent={trailingContent}
        selected={selected}
        selectedStyle={resolvedStyle}
        disabled={disabled}
        navCollapsed={resolvedNavCollapsed}
        customSelectedBgColor={customSelectedBgColor}
        customSelectedTextColor={customSelectedTextColor}
        tooltip={tooltip}
        shortcut={shortcut}
        className={cn(
            className, 
            isHighlighted && 'ring-2 ring-[color:var(--sys-color-accent-fixed)] ring-inset'
        )}
        onClick={handleClick}
        onSecondaryClick={onSecondaryClick}
        secondaryIcon={secondaryIcon}
        customBgColor={customBgColor}
        onExpandToggle={onExpandToggle}
        inboxCount={inboxCount}
        isExpanded={itemExpanded}
        {...props}
      >
        {children}
      </NavRailListItem>
    );
  }
);
NavRailItem.displayName = 'NavRailItem';

// --- NavRailSectionLabel ---
interface NavRailSectionLabelProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
  isExpanded?: boolean; // Injected by NavRail
  actions?: React.ReactNode;
  variant?: 'default' | 'header';
}

const NavRailSectionLabel: React.FC<NavRailSectionLabelProps> = ({ children, isExpanded, actions, className, onClick, variant = 'default', ...props }) => {
  const context = React.useContext(NavRailContext);
  const effectiveIsExpanded = isExpanded !== undefined ? isExpanded : (context.isExpanded || false);

  const Component = (onClick ? 'button' : 'div') as React.ElementType;
  const labelClass = variant === 'header' ? 'body-small font-bold' : 'body-small-emphasized';
  
  return (
    <div className="h-[40px] flex items-center w-full mt-3">
        <Component 
            className={cn(
                "nav-rail-section-label flex items-center justify-between w-full h-full text-left rounded-large-increased px-3 relative overflow-hidden",
                navRailRevealClasses(effectiveIsExpanded),
                !effectiveIsExpanded && "pointer-events-none",
                onClick ? "button--state-layer cursor-pointer" : "cursor-default", 
                className
            )}
            onClick={(e: React.MouseEvent<HTMLElement>) => {
                e.stopPropagation();
                onClick?.(e);
            }}
            {...props}
        >
            <span className={cn(labelClass, "text-ui-on-surface-variant")}>{children}</span>
            {actions && <div className="text-ui-on-surface-variant">{actions}</div>}
        </Component>
    </div>
  );
};
NavRailSectionLabel.displayName = 'NavRailSectionLabel';

// --- NavRail ---
interface NavRailProps extends React.HTMLAttributes<HTMLElement> {
    isExpanded: boolean;
    headerTitle: React.ReactNode;
    onToggleExpand: () => void;
    /** Optional explicit setter for expanded state (used by drag-to-collapse / keyboard collapse). */
    onExpandedChange?: (expanded: boolean) => void;
    children: React.ReactNode;
    fab?: React.ReactNode;
    footer?: React.ReactNode;
    fixedFooter?: React.ReactNode;
    headerActions?: React.ReactNode;
    onHeaderTitleClick?: () => void;
    /**
     * Optional callback for a back button. 
     * If provided, the menu icon is replaced with a back arrow, 
     * and this callback is invoked when clicked.
     */
    onBack?: () => void;
    /**
     * Optional variant for the left nav.
     * 'branded' shows the default geometric emblem in the collapsed state.
     */
    variant?: 'default' | 'branded';
    /**
     * Optional callback for when the logo is clicked.
     * In expanded state, this will trigger instead of collapsing/expanding.
     */
    onLogoClick?: () => void;
    /**
     * Optional custom logo element to replace the default geometric emblem (`BrandSpark32`).
     * Only used when variant is 'branded'.
     */
    logo?: React.ReactNode;
    /**
     * Optional custom icon name for the collapse button.
     * Defaults to 'left_panel_close'.
     */
    collapseIcon?: string;
    /**
     * If true, hides the header icon (logo/back button).
     */
    hideHeaderIcon?: boolean;
    /**
     * Optional class name for the header container.
     */
    headerClassName?: string;
    /**
     * Optional size for the collapse button.
     * Defaults to 'xsmall'.
     */
    collapseIconSize?: IconButtonSize;
    /**
     * Optional class name for the collapse button container.
     */
    collapseButtonClassName?: string;
    selectedStyle?: 'tonal' | 'workspace' | 'project';
    /**
     * Optional content rendered between the header and the scrollable body.
     * Useful for mode switchers or filters that should stay fixed above the scroll area.
     */
    subHeader?: React.ReactNode;
    /**
     * Optional content pinned directly above the scrollable body. Unlike
     * `children`, this stays fixed and does NOT scroll with the nav list.
     * Used for the "New task" / "New chat" entry point so it remains visible
     * while the rest of the rail scrolls.
     */
    pinnedTop?: React.ReactNode;
    /**
     * Current navigation mode ('chat' or 'agent').
     */
    navMode?: 'chat' | 'agent';
    /**
     * Callback when the navigation mode changes.
     */
    onNavModeChange?: (mode: 'chat' | 'agent') => void;
    /**
     * Optional callback when the search button is clicked.
     */
    onSearchClick?: () => void;
    /**
     * If true, hides the built-in search button in both the expanded header
     * and the collapsed rail. Defaults to false so all existing consumers keep
     * showing the search button. Used by the UI library shell, which provides
     * its own search affordance.
     */
    hideSearchButton?: boolean;
    /**
     * If true, the built-in search button shows ONLY in the expanded header and
     * is hidden in the collapsed rail. Forwarded to NavRailHeader.
     */
    searchExpandedOnly?: boolean;
    /**
     * If false, hides the built-in header.
     */
    showHeader?: boolean;
    /** Forwarded to NavRailHeader: another product's mark and name (the ADK rail). */
    headerBrand?: { mark: React.ReactNode; name: string };
    /**
     * Optional custom search input or button.
     */
    search?: React.ReactNode;
    /**
     * Optional overlay rendered as an absolutely-positioned child of the rail's
     * `<nav>` (which is `position: relative`). Use it for edge chrome that must
     * span the full rail height — e.g. an animated right-edge divider — without
     * being clipped by the scroll body. Position it yourself (e.g.
     * `absolute inset-y-0 right-0`).
     */
    edgeOverlay?: React.ReactNode;
    /**
     * If true, the rail can be dragged wider/narrower from its right edge
     * (including dragging below the minimum to collapse to 52px, or dragging
     * the collapsed rail outward to expand). The width is shared across every
     * resizable rail and persisted (see `navRailWidth.ts`).
     */
    resizable?: boolean;
    /** Optional element id passed to the resize separator's `aria-controls` (defaults to the rail's `id`). */
    resizeControlsId?: string;
    /** Optional viewport-aware upper width bound when resizable. */
    maxWidth?: number;
}

export const NavRail: React.ForwardRefExoticComponent<NavRailProps & React.RefAttributes<HTMLElement>> = React.forwardRef((props, ref) => {
  const {
    isExpanded,
    headerTitle,
    onToggleExpand,
    onExpandedChange,
    fab,
    footer,
    fixedFooter,
    showHeader = true,
    headerBrand,
    children,
    className,
    headerActions,
    onHeaderTitleClick,
    onLogoClick,
    search,
    onBack,
    variant = 'default',
    logo,
    collapseIcon = 'side_navigation',
    hideHeaderIcon = false,
    headerClassName,
    collapseIconSize: _collapseIconSize = 'xsmall',
    collapseButtonClassName,
    selectedStyle,
    subHeader,
    pinnedTop,
    navMode,
    onNavModeChange,
    onSearchClick,
    hideSearchButton = true,
    searchExpandedOnly = false,
    edgeOverlay,
    resizable = false,
    resizeControlsId,
    maxWidth,
    ...restProps
  } = props;
    const railWidth = useNavRailWidth();
    const display = resizable
        ? resolveNavRailDisplay(isExpanded, railWidth, maxWidth)
        : { expanded: isExpanded, width: isExpanded ? NAV_RAIL_DEFAULT_WIDTH : NAV_RAIL_COLLAPSED_WIDTH };
    const visualExpanded = display.expanded;
    const customWidth = resizable && visualExpanded;
    const handleExpandedChange = useCallback(
        (next: boolean) => {
            if (onExpandedChange) onExpandedChange(next);
            else if (next !== isExpanded) onToggleExpand();
        },
        [onExpandedChange, isExpanded, onToggleExpand],
    );
    // The rows in the rail's list are links in a navigation landmark, not a composite widget: each row is its own Tab
    // stop, as it always was, and the SDK's roving focus adds ArrowUp and ArrowDown over the shown, enabled rows, and
    // Home and End to the ends. Each row joins by itself through
    // `NavRailRowGroupContext`.
    const rowBodyRef = useRef<HTMLDivElement>(null);
    const rowElement = (key: string) =>
        rowBodyRef.current?.querySelector<HTMLElement>(`[${NAV_ROW_KEY_ATTR}="${CSS.escape(key)}"]`) ?? null;
    const rowGroup = useRovingFocus({
        orientation: 'vertical',
        skipDisabled: true,
        // A row under a collapsed group or a closed rail section is not shown, so the arrows pass it: `display: none`
        // and `visibility: hidden` both count.
        focusable: (item) => {
            const el = rowElement(item.key);
            return !!el && !isInertOrHidden(el) && !isCssHidden(el);
        },
        // Focus moves without scrolling; the list scrolls just far enough to show the row.
        onMove: (move) => rowElement(move.key)?.scrollIntoView?.({ block: 'nearest' }),
    });
    // `itemProps` reads only the group's own state, so the first one serves every render, and the value never changes:
    // a move of the arrows, a hover or a width drag of the rail re-renders no row. The rows take no Tab stop from the
    // group, so a row's menu opening, a first paint before the refs attach, or focus leaving the list changes nothing
    // in the Tab order.
    const [rowItemProps] = useState(() => rowGroup.itemProps);
    const rowGroupValue = useMemo(() => ({ itemProps: rowItemProps }), [rowItemProps]);
    const [isMenuHovered, setIsMenuHovered] = React.useState(false);
    const [isNavHovered, setIsNavHovered] = React.useState(false);
    const [isCollapseBtnHovered, setIsCollapseBtnHovered] = React.useState(false);
    const collapseBtnRef = useRef<HTMLButtonElement>(null);
    // Tooltip rects live in state (not refs) so they can be read during render
    // without tripping react-hooks/refs.
    const [collapseTooltipRect, setCollapseTooltipRect] = React.useState<DOMRect | null>(null);

    const LogoTag = (visualExpanded && !onLogoClick ? 'div' : 'button') as React.ElementType;
    const logoElement = !hideHeaderIcon && (
        variant === 'branded' && !onBack ? (
            <>
            <Tooltip content={TOOLTIP_OPEN_SIDEBAR} placement="right" disabled={visualExpanded}>
            <LogoTag 
                onClick={(e: React.MouseEvent) => {
                    e.stopPropagation();
                    if (visualExpanded && isMenuHovered) {
                        onToggleExpand();
                    } else if (visualExpanded && onLogoClick) {
                        onLogoClick();
                    } else {
                        onToggleExpand();
                    }
                }} 
                className={cn(
                    "p-0 bg-transparent border-none cursor-pointer flex items-center justify-center rounded-full flex-shrink-0 relative",
                    'hover:bg-ui-state-hover active:bg-ui-state-pressed',
                    // Collapsed: match the collapsed icon items' box (32px + ml-[2px])
                    // so the spark's center lines up with the icons below it.
                    !visualExpanded && 'ml-[2px]'
                )}
                // Expanded: hug the 24px spark (no extra button width) so the spark +
                // wordmark align with the global NavRailHeader layout. Collapsed: 32px
                // box matching the icon items below.
                style={visualExpanded ? { width: '24px', height: '24px' } : { width: '32px', height: '32px' }}
                aria-label={!visualExpanded ? "Expand navigation" : undefined}
                onMouseEnter={() => setIsMenuHovered(true)}
                onMouseLeave={() => setIsMenuHovered(false)}
            >
                <div className={cn(
                    "absolute inset-0 flex items-center justify-center",
                    (!visualExpanded && isMenuHovered) ? "opacity-0" : "opacity-100"
                )}>
                    <div style={{ width: '24px', height: '24px' }} className="flex items-center justify-center flex-shrink-0">
                        {logo || <BrandSpark32 variant="multicolor" style={{ width: '24px', height: '24px' }} />}
                    </div>
                </div>
                <div 
                    className={cn(
                        "absolute inset-0 flex items-center justify-center",
                        (!visualExpanded && isMenuHovered) ? "opacity-100" : "opacity-0"
                    )}
                >
                    <Icon 
                        rounded 
                        className="text-[24px] text-ui-on-surface"
                    >
                        left_panel_open
                    </Icon>
                </div>
            </LogoTag>
            </Tooltip>
            </>
        ) : (
            <IconButton
                variant={selectedStyle === 'project' ? 'standard' : 'standard-blue'}
                onClick={(e) => {
                    e.stopPropagation();
                    if (onBack) onBack();
                    else if (visualExpanded && onLogoClick) onLogoClick();
                    else onToggleExpand();
                }}
                onMouseEnter={() => setIsMenuHovered(true)}
                onMouseLeave={() => setIsMenuHovered(false)}
                aria-label={onBack ? "Go back" : (visualExpanded ? "Collapse navigation" : "Expand navigation")}
                style={!onBack && !visualExpanded ? { cursor: 'pointer' } : undefined}
            >
                <Icon rounded>{onBack ? 'arrow_back' : 'menu'}</Icon>
            </IconButton>
        )
    );

    // The Search button's box, measured when the pointer enters it: the tooltip shows while it is set.
    const [searchTooltipRect, setSearchTooltipRect] = useState<DOMRect | null>(null);
    const searchBtnRef = useRef<HTMLButtonElement>(null);

    const handleSearchMouseEnter = (e: React.MouseEvent<HTMLButtonElement>) => {
        setSearchTooltipRect(e.currentTarget.getBoundingClientRect());
    };

    const handleSearchMouseLeave = () => {
        setSearchTooltipRect(null);
    };

    // The collapsed Search button unmounts when the rail expands, with no mouseleave: drop its tooltip as the rail
    // collapses again.
    const [wasExpanded, setWasExpanded] = useState(visualExpanded);
    if (wasExpanded !== visualExpanded) {
        setWasExpanded(visualExpanded);
        if (!visualExpanded) setSearchTooltipRect(null);
    }

    const collapseButton = (
        <div className="relative flex items-center">
            <IconButton
                ref={collapseBtnRef}
                onClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
                onMouseEnter={(e) => {
                    setCollapseTooltipRect(e.currentTarget.getBoundingClientRect());
                    setIsCollapseBtnHovered(true);
                }}
                onMouseLeave={() => setIsCollapseBtnHovered(false)}
                aria-label={ARIA_COLLAPSE_SIDEBAR}
                size={selectedStyle === 'project' ? "xsmall" : "ui-small"}
                variant={selectedStyle === 'project' ? "standard" : "on-surface"}
                className={cn(
                    "flex-shrink-0",
                    selectedStyle === 'project' 
                        ? "text-ui-on-surface no-state-layer bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed" 
                        : "text-ui-on-surface",
                    collapseButtonClassName
                )}
                style={selectedStyle === 'project' ? { width: '36px', height: '36px' } : undefined}
            >
                <Icon 
                    style={{
                        textAlign: 'center',
                        fontSize: '20px',
                        fontStyle: 'normal',
                        lineHeight: 'normal',
                    }}
                >
                    {isCollapseBtnHovered ? 'left_panel_close' : collapseIcon}
                </Icon>
            </IconButton>
            {isCollapseBtnHovered && collapseTooltipRect && createPortal(
                <div
                    className="fixed z-[30000] bg-ui-tooltip-surface text-ui-tooltip-on-surface flex items-center justify-center rounded-extra-small pointer-events-none"
                    style={{
                        top: collapseTooltipRect.top + collapseTooltipRect.height / 2,
                        left: collapseTooltipRect.right + 4,
                        transform: 'translateY(-50%)',
                        height: '24px',
                        padding: '4px 8px',
                        boxSizing: 'border-box',
                        zIndex: 30000
                    }}
                >
                    <span className="body-small whitespace-nowrap">
                        {TOOLTIP_CLOSE_SIDEBAR}
                    </span>
                </div>,
                document.body
            )}
        </div>
    );

    const searchButton = (
        <div className="relative flex items-center">
            <button
                ref={searchBtnRef}
                onClick={(e) => { e.stopPropagation(); onSearchClick?.(); }}
                onMouseEnter={handleSearchMouseEnter}
                onMouseLeave={handleSearchMouseLeave}
                aria-label={PLACEHOLDER_SEARCH}
                className={cn(
                    "flex items-center justify-center rounded-full transition-none duration-0 flex-shrink-0",
                    "hover:bg-ui-state-hover active:bg-ui-state-pressed"
                )}
                style={{ width: '42px', height: '42px' }}
            >
                <Icon rounded className="text-[20px] leading-none text-ui-on-surface" style={{ fontSize: '20px', width: '20px', height: '20px' }}>
                    search
                </Icon>
            </button>
            {searchTooltipRect && createPortal(
                <div
                    className="fixed z-[30000] bg-ui-tooltip-surface text-ui-tooltip-on-surface flex items-center justify-center rounded-extra-small pointer-events-none"
                    style={!visualExpanded ? {
                        top: searchTooltipRect.top + searchTooltipRect.height / 2,
                        left: searchTooltipRect.right + 4,
                        transform: 'translateY(-50%)',
                        height: '24px',
                        padding: '4px 8px',
                        boxSizing: 'border-box'
                    } : {
                        top: searchTooltipRect.bottom + 4,
                        left: searchTooltipRect.left + searchTooltipRect.width / 2,
                        transform: 'translateX(-50%)',
                        height: '24px',
                        padding: '4px 8px',
                        boxSizing: 'border-box',
                        zIndex: 30000
                    }}
                >
                    <span className="body-small whitespace-nowrap">
                        {PLACEHOLDER_SEARCH}
                    </span>
                </div>,
                document.body
            )}
        </div>
    );

    const headerContent = (
        <div className={cn(
            "flex items-center justify-between w-full relative z-10",
            // Project: h-9 (36px) matches the global NavRailHeader so the spark +
            // wordmark sit at the same vertical position when switching modes (paired
            // with the project nav's paddingTop: 8px → controls centred 26px down,
            // the top bar line). Other branded usages keep 66px.
            selectedStyle === 'project' ? 'h-9' : 'h-[66px]',
            // Expanded: pl-[6px] matches the global (NavRailHeader) header so the
            // emblem + wordmark sit at the same x in both modes.
            // pr-[2px] (vs the footer profile's settings icon at right-1 in a pr-2
            // footer) center-aligns the 36px collapse button with the 32px settings
            // icon, so the right-edge action icons line up top-to-bottom.
            // Collapsed: drop the left padding so the spark aligns with the
            // collapsed icon items below (which sit at nav pl-2 + item ml-[2px]).
            visualExpanded ? 'pl-[6px] pr-[2px]' : 'pl-0 pr-[6px]',
            headerClassName
        )}>
            <div className={cn("flex items-center flex-1 min-w-0")}>
                {logoElement}
                {headerTitle && (
                    onHeaderTitleClick ? (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onHeaderTitleClick();
                            }}
                            disabled={!visualExpanded}
                            className={cn(
                                "headline-small text-ui-on-surface-variant truncate text-left p-0 bg-transparent border-none",
                                navRailRevealClasses(visualExpanded),
                                visualExpanded ? "ml-1 flex-1" : "w-0 pointer-events-none",
                                "cursor-pointer"
                            )}
                            tabIndex={visualExpanded ? 0 : -1}
                            aria-hidden={!visualExpanded}
                        >
                            {headerTitle}
                        </button>
                    ) : (
                        <div
                            className={cn(
                                "truncate text-left p-0",
                                navRailRevealClasses(visualExpanded),
                                // ml-2 (8px) matches the global NavRailHeader's gap-2 between
                                // the emblem and the wordmark.
                                visualExpanded ? cn("flex-1", !hideHeaderIcon && "ml-2") : "w-0 pointer-events-none"
                            )}
                            aria-hidden={!visualExpanded}
                        >
                            {headerTitle}
                        </div>
                    )
                )}
            </div>
            <div className={cn(
                "flex items-center gap-1",
                navRailRevealClasses(visualExpanded),
                !visualExpanded && 'pointer-events-none'
            )}>
              {headerTitle && headerActions}
              {/* Search rendered with the SAME markup as the global NavRailHeader
                  (36px IconButton, text-ui-on-surface, translate-x-[4px]) and
                  BEFORE the collapse button, so the search + collapse icons sit
                  at the exact same position + color in every sidenav state. */}
              {visualExpanded && onSearchClick && !hideSearchButton && (
                <div className="relative shrink-0 translate-x-[4px]">
                  <IconButton
                    size="ui-small"
                    variant="on-surface"
                    className="text-ui-on-surface"
                    onClick={(e) => { e.stopPropagation(); onSearchClick?.(); }}
                    aria-label={PLACEHOLDER_SEARCH}
                  >
                    <Icon style={{ textAlign: 'center', fontSize: '20px', fontStyle: 'normal', lineHeight: 'normal' }}>
                      search
                    </Icon>
                  </IconButton>
                </div>
              )}
              {visualExpanded && selectedStyle === 'project' && (
                <div className="relative shrink-0">
                  <Tooltip content={TOOLTIP_CLOSE_SIDEBAR} placement="right">
                    <IconButton
                      size="ui-small"
                      variant="on-surface"
                      className="text-ui-on-surface"
                      onClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
                      onMouseEnter={() => setIsCollapseBtnHovered(true)}
                      onMouseLeave={() => setIsCollapseBtnHovered(false)}
                      aria-label={TOOLTIP_CLOSE_SIDEBAR}
                    >
                      <Icon style={{ textAlign: 'center', fontSize: '20px', lineHeight: 'normal' }}>
                        {isCollapseBtnHovered ? 'left_panel_close' : 'side_navigation'}
                      </Icon>
                    </IconButton>
                  </Tooltip>
                </div>
              )}
              {visualExpanded && selectedStyle !== 'project' && isNavHovered && collapseButton}
            </div>
        </div>
    );

    
    const processNavChildren = useCallback(
        (nodes: React.ReactNode) =>
            React.Children.toArray(nodes).map((child) => {
                if (React.isValidElement(child)) {
                    // Check if the child is one of the target components
                    if (
                        (child.type as any).displayName === NavRailItem.displayName ||
                        (child.type as any).displayName === NavRailSectionLabel.displayName
                    ) {
                        return React.cloneElement(child, { isExpanded: visualExpanded } as any);
                    }
                }
                return child;
            }),
        [visualExpanded],
    );

    const childrenWithProps = useMemo(() => processNavChildren(children), [processNavChildren, children]);
    const fixedFooterWithProps = useMemo(() => processNavChildren(fixedFooter), [processNavChildren, fixedFooter]);
    const pinnedTopWithProps = useMemo(() => processNavChildren(pinnedTop), [processNavChildren, pinnedTop]);
    const navRailContextValue = useMemo(
        () => ({ selectedStyle, isExpanded: visualExpanded }),
        [selectedStyle, visualExpanded],
    );

    // Track whether the scrollable nav body has content hidden below the fold.
    // We only show the bottom gradient fade when there's actually more to scroll to;
    // otherwise the fade would dim the last visible item for no reason.
    const scrollbarRef = useRef<ScrollbarRef>(null);
    const scrollContentRef = useRef<HTMLDivElement | null>(null);
    const [hasOverflowBelow, setHasOverflowBelow] = useState(false);

    const updateOverflowState = useCallback(() => {
        const el = scrollbarRef.current?.element ?? null;
        scrollContentRef.current = el;
        if (!el) {
            setHasOverflowBelow(false);
            return;
        }
        const { scrollTop, scrollHeight, clientHeight } = el;
        // 1px tolerance for sub-pixel rounding.
        const overflowBelow = scrollHeight - clientHeight - scrollTop > 1;
        setHasOverflowBelow(prev => prev === overflowBelow ? prev : overflowBelow);
    }, []);

    useEffect(() => {
        // Initial measurement + observe size changes of the scroll viewport and its
        // children (so expanding a nav group re-evaluates the fade).
        updateOverflowState();
        const el = scrollbarRef.current?.element;
        if (!el) return;

        const ro = new ResizeObserver(() => updateOverflowState());
        ro.observe(el);
        Array.from(el.children).forEach(child => ro.observe(child as Element));
        // Also observe one level deeper since our scroll content wraps the items.
        const inner = el.firstElementChild;
        if (inner) {
            Array.from(inner.children).forEach(child => ro.observe(child as Element));
        }
        return () => ro.disconnect();
    }, [updateOverflowState, childrenWithProps]);

    const handleNavScroll = useCallback(() => {
        updateOverflowState();
    }, [updateOverflowState]);

    return (
        <NavRailContext.Provider value={navRailContextValue}>
        <nav
            ref={ref}
            onMouseEnter={() => setIsNavHovered(true)}
            onMouseLeave={() => setIsNavHovered(false)}
            className={cn(
                'nav-rail-preload-exempt flex-shrink-0 h-full flex flex-col items-start gap-0 pt-0 pb-0 pl-2 pr-0 overflow-visible z-[100] relative duration-medium1 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
                // Drop the width transition mid-drag so the rail tracks the pointer.
                resizable && railWidth.dragging ? 'transition-[background-color]' : 'transition-[width,background-color]',
                !visualExpanded && 'cursor-pointer',
                visualExpanded ? 'w-[240px] bg-ui-nav-rail-surface' : 'w-[52px] bg-transparent',
                className
            )}
            {...restProps}
            style={{
                ...restProps.style,
                ...(resizable ? { width: display.width } : null),
                background: visualExpanded ? (restProps.style?.background || restProps.style?.backgroundColor || 'var(--sys-color-nav-rail-surface)') : 'transparent',
                '--nav-bg-color': visualExpanded ? (restProps.style?.background || restProps.style?.backgroundColor || 'var(--sys-color-nav-rail-surface)') : 'transparent'
            } as React.CSSProperties}
            onClick={(e) => {
                const target = e.target as HTMLElement;
                // Ignore clicks on interactive elements and the resize separator
                if (target.closest('button, a, input, select, textarea, [role="button"], [role="separator"]')) {
                    return;
                }
                // Ignore clicks on non-interactive labels
                if (target.closest('.nav-rail-section-label')) {
                    return;
                }
                
                if (!isExpanded) {
                    onToggleExpand();
                }
            }}
        >
            {showHeader && (
                navMode ? (
                    // Collapsed uses the SAME 8px bottom gap (mb-2/pb-2) as expanded
                    // so the nav body — and therefore every item + icon — starts at
                    // the identical y whether the rail is expanded or collapsed. (The
                    // collapsed Chat/Agent toggle that used to add height here was
                    // removed along with the app's move to a single consolidated mode.)
                    <div className={cn('shrink-0', visualExpanded ? (customWidth ? 'w-[calc(100%-8px)] h-9 mb-2' : 'w-[224px] h-9 mb-2') : 'w-full pb-2')}>
                        <NavRailHeader
                            isExpanded={visualExpanded}
                            onToggleExpand={onToggleExpand}
                            selectedTab={navMode}
                            setSelectedTab={(v) => onNavModeChange?.(v)}
                            onSearchClick={onSearchClick}
                            hideSearchButton={hideSearchButton}
                            searchExpandedOnly={searchExpandedOnly}
                            brand={headerBrand}
                            onBrandClick={onLogoClick}
                        />
                    </div>
                ) : (
                    // Match the navMode header's bottom gap (mb-2 expanded / pb-2
                    // collapsed) so the nav BODY starts at the same y in the takeover
                    // rails as in the global nav — otherwise the items jump when
                    // drilling into a project/Customize.
                    <div className={cn('w-full pr-2', visualExpanded ? 'mb-2' : 'pb-2')}>
                        {headerContent}
                    </div>
                )
            )}
            {!visualExpanded && !navMode && !hideSearchButton && !searchExpandedOnly && (
                <div className="pb-[12px] relative z-10 flex-shrink-0 flex justify-center w-full pr-2">
                    {searchButton}
                </div>
            )}
            {subHeader && (
                <div className="pb-[12px] relative z-10 flex-shrink-0 w-full">
                    {subHeader}
                </div>
            )}
            {fab && (
                <div className={cn(
                    "pb-[12px] flex relative z-10 w-full pr-2",
                    visualExpanded ? 'justify-start' : 'justify-center'
                )}>
                    {React.isValidElement<{ expanded: boolean }>(fab)
                        ? React.cloneElement(fab, { expanded: visualExpanded })
                        : fab
                    }
                </div>
            )}
             {search && (
                <div className="pb-[12px] relative z-10 w-full pr-2">
                    {search}
                </div>
            )}
             <Scrollbar 
                ref={scrollbarRef}
                onScroll={handleNavScroll}
                // The scrollbar fades away when the user isn't interacting with
                // the nav rail: `revealOnHover` shows the thumb while the pointer
                // is over the rail OR while scrolling, then fades it ~1.5s after
                // the pointer leaves and scrolling stops.
                revealOnHover
                // Suppress a near-miss scrollbar: when the content overflows by
                // only a few pixels (e.g. collapsing Recents leaves it a hair
                // taller than the viewport), don't show the thumb. 8px stays within
                // the list's 12px bottom padding, so no real row is ever hidden.
                overflowTolerance={8}
                className="flex-1 min-h-0 relative z-10 w-full"
                style={fixedFooter && hasOverflowBelow ? {
                  maskImage: 'linear-gradient(to bottom, black calc(100% - 42px), transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to bottom, black calc(100% - 42px), transparent 100%)'
                } : undefined}
              >
                {/* `min-h-full`: the list is at least the scroller's height (index.css keeps it from shrinking), and the
                    child that holds a `data-nav-fill` element grows into it, so a host can push its last group to the
                    rail's bottom with `mt-auto` while the list is short. Nothing changes for a host without one (the ADK
                    panel's Extensions moved to the fixed footer). */}
                <div ref={rowBodyRef} data-sdk-part="nav-rail-rows" {...{ [NAV_ROW_LIST_ATTR]: '' }} className="flex flex-col pb-[12px] w-full gap-0 pr-2 min-h-full [&>*:has([data-nav-fill])]:grow">
                    <NavRailRowGroupContext.Provider value={rowGroupValue}>
                    {pinnedTop && (
                        <div className="sticky top-0 z-20 bg-[var(--nav-bg-color)]">
                            {pinnedTopWithProps}
                        </div>
                    )}
                    {childrenWithProps}
                    </NavRailRowGroupContext.Provider>
                </div>
            </Scrollbar>

            {/* Page chrome docked at the rail's foot (navRailFooterSlot.ts); collapses away while empty.
                Keyed on the rail state so a toggle hands the page a fresh slot to re-lay itself out in. */}
            <div
                key={visualExpanded ? 'expanded' : 'collapsed'}
                ref={registerNavRailFooterSlot}
                data-nav-rail-footer-slot={visualExpanded ? 'expanded' : 'collapsed'}
                className={cn(
                    'relative z-10 w-full flex-shrink-0 pr-2 py-[12px] empty:hidden',
                    !visualExpanded && 'flex justify-center',
                )}
            />

            {fixedFooter && (
                <div className="flex flex-col flex-shrink-0 relative z-10 pt-2 pb-2 w-full gap-0 pr-2">
                    {fixedFooterWithProps}
                </div>
            )}
            
             {footer && (
                <div className={cn(
                    "flex-shrink-0 pt-[12px] pr-2 transition-opacity duration-short4 ease-out motion-reduce:transition-none",
                    visualExpanded ? 'opacity-100' : 'opacity-0 h-0 pointer-events-none'
                )}>
                    {footer}
                </div>
            )}
            {edgeOverlay}
            {resizable && <NavRailResizeEdge isExpanded={isExpanded} onExpandedChange={handleExpandedChange} controlsId={resizeControlsId ?? restProps.id} maxWidth={maxWidth} />}
        </nav>
        </NavRailContext.Provider>
    );
});
NavRail.displayName = 'NavRail';
