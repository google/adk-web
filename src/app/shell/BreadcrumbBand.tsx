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

/**
 * The global top bar:
 * optional `start` (phone agent-level nav toggle before the logo), `AccBarLockup` (scroll-revealed anchor on Home,
 * link to Home on every other page), on Home the compact agent search (`HomeBarSearch`, shown once the hero search
 * scrolls above the fold), Back + breadcrumb (`AccAgentBreadcrumb`), off Home a thin vertical divider and global Search
 * (`#acc-nav-search`; every Home tab holds the inline agent search instead), and at the end `end` (`AccTopBarEnd`).
 * Sample fleet lives exclusively under Settings (`AccSettingsMenu`), never as a top-bar chip.
 * Preserves `data-acc-tab-strip`, `data-acc-tab-strip-tabs`, and `data-acc-top-bar` for layout/test selectors, and
 * stays one 52px row on a `<640px` phone: the trail shows its last crumb, the mode switch moves
 * into Settings.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { smoothCornersFor } from '../../styles/cornerSmoothing.ts';
import { ACC_TAB_PILL_HEIGHT, useTabCornerPx } from '../../ui/shared/tabCorner.ts';
import { ACC_TOP_BAR_CLASS } from '../../ui/shared/panelGeometry.ts';
import { useCameFromRecorder } from '../../platform/navigation/cameFrom.ts';
import { isHome } from '../../features/navigation/level.ts';
import { useShownPage } from '../../platform/navigation/shownPage.ts';
import { AgentBreadcrumb } from './AgentBreadcrumb.tsx';
import { BarLockup, useHomeHeroPastFold } from './BarStart.tsx';
import { TopBarSearchButton, TopBarSearchDivider } from './TopBarSearch.tsx';
import { HomeBarSearch } from '../../features/ask/index.ts';
import { useBreadcrumbSubviewOf } from '../../ui/shared/tabs/breadcrumbSubview.ts';

const SWITCH_BAR_MS = 420;
const SWITCH_BAR_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/**
 * Calm, non-distracting 2px hairline sweep along the top bar's bottom border when switching agents or views.
 * Never runs on initial paint or on in-page filter/session query edits; respects `prefers-reduced-motion`.
 */
const ViewSwitchProgressBar: React.FC<{ readonly switchKey: string }> = ({ switchKey }) => {
  const reduceMotion = !!useReducedMotion();
  const barRef = useRef<HTMLSpanElement>(null);
  const prevKeyRef = useRef<string | null>(null);
  const animRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const prev = prevKeyRef.current;
    prevKeyRef.current = switchKey;
    if (prev === null || prev === switchKey) return;
    const bar = barRef.current;
    if (!bar) return;
    try {
      animRef.current?.cancel();
    } catch {
      // Already ended.
    }
    animRef.current = null;
    delete bar.dataset.accViewLoading;
    if (reduceMotion || typeof bar.animate !== 'function') return;
    bar.dataset.accViewLoading = 'true';
    const anim = bar.animate(
      [
        { transform: 'scaleX(0)', opacity: 0.45, offset: 0 },
        { transform: 'scaleX(0.72)', opacity: 0.55, offset: 0.48 },
        { transform: 'scaleX(1)', opacity: 0.45, offset: 0.82 },
        { transform: 'scaleX(1)', opacity: 0, offset: 1 },
      ],
      { duration: SWITCH_BAR_MS, easing: SWITCH_BAR_EASE, fill: 'none' },
    );
    const clearLoading = () => {
      if (animRef.current !== anim) return;
      animRef.current = null;
      if (barRef.current) delete barRef.current.dataset.accViewLoading;
    };
    anim.onfinish = clearLoading;
    anim.oncancel = clearLoading;
    animRef.current = anim;
  }, [switchKey, reduceMotion]);

  useEffect(
    () => () => {
      try {
        animRef.current?.cancel();
      } catch {
        // Already ended.
      }
      animRef.current = null;
    },
    [],
  );

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] overflow-hidden">
      <span
        ref={barRef}
        className="block h-full w-full origin-left rtl:origin-right bg-ui-on-surface opacity-0"
      />
    </div>
  );
};

export const BreadcrumbBand: React.FC<{
  start?: React.ReactNode;
  end: React.ReactNode;
}> = ({ start, end }) => {
  const location = useLocation();
  const urlPath = location.pathname;
  const shown = useShownPage();
  const subview = useBreadcrumbSubviewOf()?.label ?? null;
  const home = isHome({
    path: shown ? shown.pathname : urlPath,
    search: shown ? shown.search : location.search,
  });
  const homeOnly = home && !subview;
  const pastFold = useHomeHeroPastFold(home);
  const [homeLockupFocused, setHomeLockupFocused] = useState(false);
  const homeLockupShown = home && (pastFold || homeLockupFocused);

  useCameFromRecorder(subview);
  const tabCorner = useTabCornerPx();
  const cornerStyle = useMemo(() => smoothCornersFor(tabCorner, ACC_TAB_PILL_HEIGHT), [tabCorner]);
  const viewSwitchKey = `${urlPath}|${new URLSearchParams(location.search).get('view') ?? ''}`;

  return (
    <div
      data-acc-tab-strip=""
      data-acc-top-bar=""
      className="relative w-full shrink-0 border-b border-ui-on-surface-low"
    >
      <div
        className={cn(
          'flex w-full items-center gap-x-2 pl-2 pr-4 py-2 max-sm:gap-x-1 max-sm:px-1 max-sm:py-1',
          ACC_TOP_BAR_CLASS,
        )}
      >
        <div
          data-acc-tab-strip-tabs=""
          className="flex min-w-0 flex-1 items-center gap-1"
        >
          {start}
          <div
            data-acc-home-lockup-slot={homeOnly ? (homeLockupShown ? 'shown' : 'hidden') : undefined}
            className={cn(
              homeOnly ? 'flex shrink-0 items-center' : 'contents',
              homeOnly && !homeLockupShown && 'pointer-events-none',
            )}
          >
            <BarLockup
              home={home}
              cornerStyle={cornerStyle}
              pastFold={pastFold}
              onFocusChange={setHomeLockupFocused}
            />
          </div>
          {/* On Home, the compact agent search once the hero search scrolls away: Home's search in the bar,
              so no Search button there. */}
          {home && <HomeBarSearch home={home} />}
          <AgentBreadcrumb cornerStyle={cornerStyle} />
          {!homeOnly && <TopBarSearchDivider className="ms-1" />}
          {!homeOnly && <TopBarSearchButton />}
        </div>
        <div data-acc-band-end="" className="ms-auto flex shrink-0 items-center gap-2 ps-4 max-sm:ps-0">
          {end}
        </div>
      </div>
      <ViewSwitchProgressBar switchKey={viewSwitchKey} />
    </div>
  );
};
