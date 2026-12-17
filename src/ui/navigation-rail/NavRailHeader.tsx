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

import React, { useState, useEffect, useRef } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { BrandSpark32 } from '../../styles/icons/BrandSpark32.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ARIA_COLLAPSE_SIDEBAR, ARIA_EXPAND_SIDEBAR, BRAND_DEFAULT_NAME, PLACEHOLDER_SEARCH } from '../../copy.ts';
import { duration } from '../../styles/motion-gm3.ts';

/** Whether the element shows its focus ring, i.e. the last input was the keyboard. */
const focusRingShown = (el: Element): boolean => {
    try {
        return el.matches(':focus-visible');
    } catch {
        return false;
    }
};

interface NavRailHeaderProps {
    isExpanded: boolean;
    onToggleExpand: () => void;
    /**
     * @deprecated No longer used. The collapsed-state Chat/Agent toggle was
     * removed (the app is now a single consolidated mode). Kept as an optional
     * prop so existing callers keep compiling; safe to drop when their call
     * sites are cleaned up.
     */
    selectedTab?: 'chat' | 'agent';
    /**
     * @deprecated No longer used — see `selectedTab`.
     */
    setSelectedTab?: (v: 'chat' | 'agent') => void;
    showBorder?: boolean;
    onSearchClick?: () => void;
    hideSearchButton?: boolean;
    /**
     * When true, the search button renders ONLY in the expanded header (next to
     * the collapse toggle) and is hidden in the collapsed rail. Used by the
     * consolidated nav, where "Search all" should disappear when collapsed.
     */
    searchExpandedOnly?: boolean;
    /**
     * Another product's mark and name in place of the spark and wordmark (the
     * ADK dev UI's rail, AdkNavContent.tsx). Collapsed, the header shows only the
     * expand toggle.
     */
    brand?: { mark: React.ReactNode; name: string };
    /** Expanded, the mark and name become a button that opens the product's landing (the ADK: `accIaLanding`). */
    onBrandClick?: () => void;
}

export const NavRailHeader: React.FC<NavRailHeaderProps> = ({
    isExpanded,
    onToggleExpand,
    showBorder = false,
    onSearchClick,
    hideSearchButton = true,
    searchExpandedOnly = false,
    brand,
    onBrandClick,
}) => {
    const [isHovered, setIsHovered] = useState(false);
    const [isExpandHovered, setIsExpandHovered] = useState(false);
    const [isExpandFocused, setIsExpandFocused] = useState(false);
    const markToggle = !!brand;
    // The expanded header's chrome (Search + collapse toggle) sits at the RIGHT
    // edge via justify-between. When expanding, the rail is still narrow at the
    // start of the width animation, so if the chrome rendered instantly it would
    // be crushed left on top of the spark/wordmark (the reported overlap). We
    // coordinate two things off `isExpanded`, both using the shared motion
    // tokens (motion-gm3) so they stay in lockstep with the rail's 300ms width
    // transition in NavRail.tsx:
    //   • `isRailAnimating` (true for the full width animation) disables the
    //     Search tooltip, so a synthetic mouseenter as the button slides under
    //     the cursor can't flash a tooltip mid-transition.
    //   • `chromeRevealed` gates the chrome's opacity: it stays hidden until the
    //     rail has widened enough to make room, then fades in — mirroring the
    //     label reveal in NavRail.tsx — so the buttons never overlap other icons.
    const [isRailAnimating, setIsRailAnimating] = useState(false);
    // Expanded and collapsed draw different toggle buttons, so a keyboard press would drop focus to the
    // page. Remember that the toggle had keyboard focus and hand it to the other state's toggle.
    // On the toggle's wrapper: Tooltip replaces its child's ref.
    const toggleRef = useRef<HTMLDivElement>(null);
    const refocusToggle = useRef(false);
    const handleToggle = () => {
        // Keyboard only: after a pointer click the moved focus would pop the other toggle's tooltip.
        refocusToggle.current = !!toggleRef.current?.querySelector('button:focus-visible');
        onToggleExpand();
    };
    const [chromeRevealed, setChromeRevealed] = useState(isExpanded);
    const isFirstRender = useRef(true);

    // As the rail expands or collapses: a hover on the toggle that was pressed does not carry over to the other
    // state's toggle, the tooltips go quiet for the width animation, and the chrome hides at once. When expanding,
    // the effect below fades it back in once the rail has opened up room; collapsing keeps it hidden (the expanded
    // header unmounts anyway). The first render has no width animation to coordinate with, so none of this runs.
    const [wasExpanded, setWasExpanded] = useState(isExpanded);
    if (wasExpanded !== isExpanded) {
        setWasExpanded(isExpanded);
        setIsHovered(false);
        setIsExpandHovered(false);
        setIsRailAnimating(true);
        setChromeRevealed(false);
    }

    useEffect(() => {
        if (refocusToggle.current) {
            refocusToggle.current = false;
            toggleRef.current?.querySelector('button')?.focus();
        }

        // Initial mount: nothing to time.
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }

        const animTimer = window.setTimeout(() => setIsRailAnimating(false), duration.medium2);

        // Fade the chrome back in a short delay into the width animation.
        let revealTimer: number | undefined;
        if (isExpanded) {
            revealTimer = window.setTimeout(() => setChromeRevealed(true), duration.short3);
        }

        return () => {
            window.clearTimeout(animTimer);
            if (revealTimer !== undefined) window.clearTimeout(revealTimer);
        };
    }, [isExpanded]);

    const borderStyle = showBorder ? {
        border: '1px solid var(--sys-color-on-surface-low)',
    } : {};

    // The mark and name: the product's own `brand` when one is passed, else the default emblem and wordmark.
    const wordmark = BRAND_DEFAULT_NAME;
    const wordmarkStyle: React.CSSProperties = {
        color: 'var(--sys-color-on-surface)',
        fontFamily: '"Google Sans Flex", sans-serif',
        fontSize: '17px',
        fontStyle: 'normal',
        fontWeight: 470,
        lineHeight: 'var(--Line-height-Headline-S, 24px)',
        letterSpacing: '-0.5px',
    };
    // The default geometric emblem beside the wordmark.
    const sparkVariant = 'multicolor';
    // A product's brand takes a nav row's anatomy (AGENTS.md "Visual: surfaces, content canvas, brand"): the mark
    // centered in the rows' 20px glyph slot (it may draw larger than the slot), then the name 8px on, on the rows'
    // label axis, in Body M emphasized, the agent level's title role, so it clears the collapse toggle by 12px+.
    const brandMark = brand ? (
        <>
            <span aria-hidden className="flex min-w-5 shrink-0 items-center justify-center">{brand.mark}</span>
            <span className="body-medium-emphasized select-none truncate">{brand.name}</span>
        </>
    ) : (
        <>
            <BrandSpark32 variant={sparkVariant} style={{ width: '24px', height: '24px' }} className="shrink-0" />
            <span className="select-none truncate" style={wordmarkStyle}>{wordmark}</span>
        </>
    );
    // The brand's slot starts on the rows' glyph slot (16px in); the default emblem keeps its 14px.
    const brandInset = brand ? 'pl-1.5 pr-1' : 'px-1';

    if (isExpanded) {
        return (
          <>
            <div 
                className="transition-all duration-150 w-full pt-0 pb-0 shrink-0 overflow-hidden"
                style={{
                    display: 'flex',
                    width: '100%',
                    // 36px everywhere: exactly the 36px toggle, so with the rail's
                    // 8px top inset the toggle's centre sits 26px down — the
                    // UI kit top bar line (desktop toolbar `h-13 py-2`) that
                    // page headers share. Don't grow it: every top-row control
                    // in the app keys off this line.
                    height: '36px',
                    paddingTop: 0,
                    paddingBottom: 0,
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    ...borderStyle
                }}
            >
                {/* pr-[2px] matches the takeover header (NavRail's headerContent) so the
                    collapse icon sits at the SAME x in the main nav and the project/
                    Customize takeovers — it never shifts when switching between them. */}
                <div className="flex items-center justify-between w-full pl-[6px] pr-[2px] h-full shrink-0 flex-nowrap overflow-hidden">
                    {/* The product's mark and name. */}
                    {onBrandClick ? (
                        // Already full ink, so no hover fill (Hover rule 1); the focus ring keeps its shape.
                        <button
                            type="button"
                            onClick={onBrandClick}
                            data-acc-brand=""
                            className={`flex items-center gap-2 min-w-0 -ml-1 ${brandInset} py-1 rounded-full bg-transparent border-none cursor-pointer outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface`}
                        >
                            {brandMark}
                        </button>
                    ) : (
                        <div data-acc-brand="" className={`flex items-center gap-2 min-w-0 -ml-1 ${brandInset} py-1`}>{brandMark}</div>
                    )}
                    <div className={`relative shrink-0 flex items-center gap-1 transition-opacity ease-out duration-150 ${chromeRevealed ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                        {onSearchClick && !hideSearchButton && (
                            <div className="relative shrink-0 translate-x-[4px]">
                                <Tooltip content={PLACEHOLDER_SEARCH} placement="bottom" disabled={isRailAnimating}>
                                    <IconButton
                                        size="ui-small"
                                        variant="on-surface"
                                        className="text-ui-on-surface"
                                        onClick={onSearchClick}
                                        aria-label={PLACEHOLDER_SEARCH}
                                    >
                                        <Icon 
                                            style={{
                                                textAlign: 'center',
                                                fontSize: '20px',
                                                fontStyle: 'normal',
                                                lineHeight: 'normal',
                                            }}
                                        >
                                            search
                                        </Icon>
                                    </IconButton>
                                </Tooltip>
                            </div>
                        )}
                        <div ref={toggleRef} className="relative shrink-0">
                            <Tooltip content={ARIA_COLLAPSE_SIDEBAR} placement="right" disabled={isRailAnimating}>
                                <IconButton
                                    size="ui-small"
                                    variant="on-surface"
                                    className="text-ui-on-surface"
                                    onMouseEnter={() => setIsHovered(true)}
                                    onMouseLeave={() => setIsHovered(false)}
                                    onClick={handleToggle}
                                    aria-label={ARIA_COLLAPSE_SIDEBAR}
                                >
                                    <Icon 
                                        aria-hidden
                                        style={{
                                            textAlign: 'center',
                                            fontSize: '20px',
                                            fontStyle: 'normal',
                                            lineHeight: 'normal',
                                        }}
                                    >
                                        {isHovered ? 'left_panel_close' : 'side_navigation'}
                                    </Icon>
                                </IconButton>
                            </Tooltip>
                        </div>
                    </div>
                </div>
            </div>
          </>
        );
    }

    // Collapsed rail: honor `searchExpandedOnly` — the consolidated nav wants
    // the search entry point only while expanded.
    const showSearch = onSearchClick && !hideSearchButton && !searchExpandedOnly;
    return (
        <div 
            className="flex flex-col pt-0 pb-0 transition-none items-center"
            style={{
                width: '36px',
                paddingTop: 0,
                paddingBottom: 0,
                // Gap between the collapsed header entries (logo → search, when a
                // search button is shown). The Chat/Agent toggle that used to sit
                // below has been removed.
                rowGap: '12px',
                columnGap: '12px',
                ...borderStyle
            }}
        >
            {/* The expand toggle holds the spot the logo held, always visible (a toggle that vanished
                once used left no visible way back). Its glyph matches the open header's toggle. In the mode nav
                the mark is the toggle: the product mark at rest, the expand
                glyph on hover and keyboard focus. Its children take no pointer, so a swap mid-press keeps the click. */}
            <div ref={toggleRef} className="relative shrink-0 flex items-center justify-center h-[36px]">
                <Tooltip content={ARIA_EXPAND_SIDEBAR} placement="right">
                    <IconButton
                        size="ui-small"
                        variant="on-surface"
                        className="text-ui-on-surface shrink-0"
                        data-nav-toggle={markToggle ? 'mark' : 'glyph'}
                        onMouseEnter={() => setIsExpandHovered(true)}
                        onMouseLeave={() => setIsExpandHovered(false)}
                        onFocus={(e: React.FocusEvent<HTMLElement>) => setIsExpandFocused(focusRingShown(e.currentTarget))}
                        onBlur={() => setIsExpandFocused(false)}
                        onClick={handleToggle}
                        aria-label={ARIA_EXPAND_SIDEBAR}
                    >
                        {/* A wide logo is held to the 24px square here: the toggle button is 36px. */}
                        {markToggle && brand && !isExpandHovered && !isExpandFocused ? (
                            <span aria-hidden data-nav-toggle-mark="" className="pointer-events-none flex items-center justify-center [&>img]:w-6">
                                {brand.mark}
                            </span>
                        ) : (
                            <Icon aria-hidden className="pointer-events-none" style={{ fontSize: '20px' }}>
                                {isExpandHovered || (markToggle && isExpandFocused) ? 'left_panel_open' : 'side_navigation'}
                            </Icon>
                        )}
                    </IconButton>
                </Tooltip>
            </div>

            {showSearch && (
                <div className="relative shrink-0">
                    <Tooltip content={PLACEHOLDER_SEARCH} placement="right" disabled={isRailAnimating}>
                        <IconButton
                            size="ui-small"
                            variant="on-surface"
                            className="text-ui-on-surface"
                            onClick={onSearchClick}
                            aria-label={PLACEHOLDER_SEARCH}
                        >
                            <Icon 
                                style={{
                                    fontSize: '20px',
                                }}
                            >
                                search
                            </Icon>
                        </IconButton>
                    </Tooltip>
                </div>
            )}
            {/* Chat/Agent mode toggle removed — the app is now a single
                consolidated mode (the expanded-state segmented button was
                already removed for the same reason). Removing the collapsed
                toggle also keeps the nav items at the SAME vertical position
                whether the rail is expanded or collapsed. */}
        </div>
    );
};
