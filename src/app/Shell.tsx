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
 * The global ADK chrome:
 * Column frame `[AccBreadcrumbBand] / [NavRail (agent level only) + content canvas]`.
 *
 * - Top-level pages (Homes, Extensions, Fleet entries, Pick pages): no left panel, no toggle in top bar; Search,
 *   Extensions (`widgets`, both modes), Builder|Manager switch, Settings, and Account sit in `AccTopBarEnd`.
 * - Agent-level pages (`accLevelFor === 'agent'`): left panel (240px open by default, 52px collapsed, remembered
 *   across sessions and agents) fades cleanly with the leaving/arriving view via `useAccShownPage()`, and
 *   collapses/expands via `#acc-nav-toggle` in the side panel's bottom-left corner on desktop (`[bottom-left panel
 *   toggle]`) or at the top bar's upper-left before the logo on `<640px` phones (opening `AccCompactNavSheet`, whose
 *   close toggle sits at the sheet's upper-left), while `#acc-bar-lockup` always navigates back to Home.
 */
import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { NavRail } from '../ui/navigation-rail/NavRail.tsx';
import { navRailMaxForViewport, resolveNavRailDisplay, useNavRailWidth } from '../ui/navigation-rail/navRailWidth.ts';
import { FollowProvider } from '../features/activity/FollowProvider.tsx';
import { ModeNav } from './ModeNav.tsx';
import {
  ACC_COMPACT_SHEET_ID,
  ACC_NAV_TOGGLE_ID,
  CompactNavSheet,
  useCompactSheet,
} from './CompactShell.tsx';
import { HeaderIconButton } from '../ui/shared/HeaderIconButton.tsx';
import {
  ARIA_COLLAPSE_SIDEBAR,
  ARIA_EXPAND_SIDEBAR,
} from '../copy.ts';
import { useBrand } from '../platform/brand/brand.tsx';
import { useAccShortcuts } from '../contexts/accShortcuts.ts';
import { ACC_SHORTCUTS } from '../sdk/core/platform/shortcuts.ts';
import {
  ACC_PANEL_DIVIDER_CLASS,
  ACC_SHELL_SURFACE_CLASS,
  ACC_SIDEBAR_NAV_CLASS,
  ACC_SIDEBAR_NAV_STYLE,
  ACC_SIDEBAR_PAGE_CLASS,
  panelTopInset,
} from '../ui/shared/shellGeometry.ts';
import { ACC_TOP_BAR_CLASS } from '../ui/shared/panelGeometry.ts';
import { ACC_EASE_GLIDE } from '../ui/shared/motion.ts';
import { ADK_VIEW_EXIT } from '../platform/core/motion.ts';
import { levelFor } from '../features/navigation/level.ts';
import { useShownPage } from '../platform/navigation/shownPage.ts';
import { useScopeMemory } from '../platform/navigation/scope.ts';
import { useUiState } from '../contexts/UiStateContext.tsx';
import { TopBarEnd } from './TopBarEnd.tsx';
import { AskHost } from '../features/ask/AskHost.tsx';
import { ModeOnboardingHost } from '../features/onboarding/ModeOnboardingHost.tsx';
import { useOnboardingSession } from '../platform/onboarding/onboardingSession.ts';
import { ExtensionsHost } from '../features/extensions/ExtensionsHost.tsx';
import { ExtensionRemovedToastHost } from '../features/extensions/extRemovedToast.tsx';
import { EvalRunOpener } from '../features/evals/dialogs/evalRunOpener.tsx';
import { useQuietSignIn } from '../platform/cloud/quietSignIn.ts';
import { ManageProjectsHost } from '../platform/cloud/ManageProjectsDialog.tsx';
import { BreadcrumbBand } from './shell/BreadcrumbBand.tsx';
import { ContractVersionBanner } from './shell/ContractVersionBanner.tsx';
import { useCompact } from '../ui/shared/viewport.ts';
import { SurfaceErrorBoundary } from '../platform/asyncState/SurfaceErrorBoundary.tsx';

const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

const ACC_PANEL_ARRIVE = { duration: 0.2, ease: ACC_EASE_GLIDE } as const;
const ACC_NAV_PANEL_ID = 'acc-nav-panel';
const ACC_PANEL_NAV_STYLE = { ...ACC_SIDEBAR_NAV_STYLE, paddingTop: 0 } as const;

export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FollowProvider>
    <ShellChrome>{children}</ShellChrome>
  </FollowProvider>
);

const ShellChrome: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useQuietSignIn();
  useScopeMemory(true);
  const {
    isNavExpanded: committedNavExpanded,
    setIsNavExpanded,
    clearAutoCollapseRestore,
  } = useUiState();
  const railState = useNavRailWidth();
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const onResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setViewportWidth(window.innerWidth);
      });
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);
  const maxNavWidth = navRailMaxForViewport(viewportWidth);
  const navDisplay = resolveNavRailDisplay(committedNavExpanded, railState, maxNavWidth);
  const isNavExpanded = navDisplay.expanded;
  const setNavExpanded = (next: boolean) => {
    clearAutoCollapseRestore();
    setIsNavExpanded(next);
    if (next) window.dispatchEvent(new CustomEvent('nav-manual-expand'));
  };
  const toggleNav = () => setNavExpanded(!committedNavExpanded);

  const brand = useBrand();
  const compact = useCompact();
  const sheet = useCompactSheet();
  const location = useLocation();
  const shown = useShownPage();
  const urlLevel = levelFor({ path: location.pathname, search: location.search });
  const shownLevel = shown
    ? levelFor({ path: shown.pathname, search: shown.search })
    : urlLevel;
  const panelShown = shownLevel === 'agent';
  const leaving = panelShown && urlLevel !== 'agent';
  const [panelAway, setPanelAway] = useState(false);
  if (!panelShown && !panelAway) setPanelAway(true);

  const reduce = !!useReducedMotion();
  const navRailWidth = !compact && panelShown ? navDisplay.width : 0;
  const fade = {
    initial: panelAway && !reduce ? { opacity: 0 } : false,
    animate: {
      opacity: leaving ? 0 : 1,
      transition: reduce ? { duration: 0 } : leaving ? ADK_VIEW_EXIT.transition : ACC_PANEL_ARRIVE,
    },
  } as const;

  const onboarding = useOnboardingSession(location);
  const showOnboardModal = onboarding.target !== null;

  useAccShortcuts([
    {
      keys: ACC_SHORTCUTS.toggleNav,
      when: () => panelShown,
      run: () => {
        if (compact) {
          if (sheet.open) sheet.close();
          else sheet.show();
        } else {
          toggleNav();
        }
      },
    },
  ]);

  const panelToggle = (
    collapsed: boolean,
    onToggle: () => void,
    controls: string,
    tooltipPlacement: 'bottom' | 'right' = 'right',
  ) => (
    <HeaderIconButton
      id={ACC_NAV_TOGGLE_ID}
      data-acc-nav-toggle={collapsed ? 'collapsed' : 'open'}
      icon={collapsed ? 'left_panel_open' : 'left_panel_close'}
      label={collapsed ? ARIA_EXPAND_SIDEBAR : ARIA_COLLAPSE_SIDEBAR}
      tooltipPlacement={tooltipPlacement}
      aria-expanded={!collapsed}
      aria-controls={controls}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    />
  );

  // Reserve the toggle slot while the sheet is open so the phone top bar never shifts behind the scrim.
  const compactBarToggle =
    compact && panelShown && !leaving ? (
      <div data-acc-compact-toggle="" className="flex shrink-0 items-center">
        {sheet.open ? (
          <span aria-hidden className="inline-block h-9 w-9 shrink-0" />
        ) : (
          panelToggle(true, sheet.show, ACC_COMPACT_SHEET_ID, 'bottom')
        )}
      </div>
    ) : null;

  const barStart = compactBarToggle;

  return (
    <>
      <div
        data-acc-frame=""
        data-acc-layout="modes"
        data-acc-compact={compact ? '' : undefined}
        inert={(compact && panelShown && sheet.open) || showOnboardModal || undefined}
        className={cn('flex h-screen w-full flex-col overflow-hidden', ACC_SHELL_SURFACE_CLASS)}
        style={compact ? { height: '100dvh' } : undefined}
      >
        <BreadcrumbBand start={barStart} end={<TopBarEnd />} />
        <ContractVersionBanner />
        <div
          data-acc-layout="sidebar"
          className={cn('flex min-h-0 w-full flex-1 overflow-hidden', ACC_SHELL_SURFACE_CLASS)}
          style={{ '--nav-rail-width': `${navRailWidth}px` } as React.CSSProperties}
        >
          {!compact && panelShown && (
            <motion.div
              id={ACC_NAV_PANEL_ID}
              data-acc-sidebar=""
              data-acc-sidebar-leaving={leaving || undefined}
              inert={leaving || undefined}
              {...fade}
              className="flex h-full shrink-0"
            >
              <NavRail
                isExpanded={committedNavExpanded}
                resizable
                maxWidth={maxNavWidth}
                resizeControlsId={ACC_NAV_PANEL_ID}
                onToggleExpand={toggleNav}
                onExpandedChange={setNavExpanded}
                style={{ ...ACC_PANEL_NAV_STYLE, paddingTop: panelTopInset(isNavExpanded) }}
                edgeOverlay={
                  <span
                    aria-hidden
                    data-acc-panel-divider=""
                    className={cn('pointer-events-none absolute inset-y-0 right-0 z-30 w-px', ACC_PANEL_DIVIDER_CLASS)}
                  />
                }
                navMode="chat"
                headerTitle={null}
                showHeader={false}
                headerBrand={brand}
                hideSearchButton
                searchExpandedOnly
                className="acc-touch-coarse z-[20000]"
                fixedFooter={
                  <div data-acc-panel-toggle-slot="" className="flex w-full items-center justify-start">
                    {panelToggle(!isNavExpanded, toggleNav, ACC_NAV_PANEL_ID)}
                  </div>
                }
                footer={null}
                variant="branded"
                pinnedTop={null}
                subHeader={null}
              >
                <ModeNav isNavExpanded={isNavExpanded} />
              </NavRail>
            </motion.div>
          )}
          <div className={cn('relative flex min-w-0 flex-1 flex-col overflow-hidden', ACC_SIDEBAR_PAGE_CLASS)}>
            <div data-acc-canvas="" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <SurfaceErrorBoundary id="acc-route" resetKey={location.pathname} nested>
                  {children}
                </SurfaceErrorBoundary>
              </div>
            </div>
          </div>
        </div>
      </div>
      {compact && panelShown && (
        <CompactNavSheet sheet={sheet}>
          <NavRail
            isExpanded
            onToggleExpand={sheet.close}
            style={ACC_PANEL_NAV_STYLE}
            navMode="chat"
            headerTitle={null}
            showHeader={false}
            headerBrand={brand}
            hideSearchButton
            searchExpandedOnly
            className={ACC_SIDEBAR_NAV_CLASS}
            fixedFooter={null}
            footer={null}
            variant="branded"
            pinnedTop={null}
            subHeader={
              <div
                data-acc-panel-toggle-slot=""
                className={cn('flex w-full items-center justify-start pr-2', ACC_TOP_BAR_CLASS)}
              >
                {panelToggle(false, sheet.close, ACC_COMPACT_SHEET_ID)}
              </div>
            }
          >
            <ModeNav isNavExpanded />
          </NavRail>
        </CompactNavSheet>
      )}
      <ExtensionsHost />
      {/* Toasts: the one host is in SnackbarProvider (main.tsx); these hand it the extension Undo and the eval run
          opener, which need this tree's contexts. */}
      <ExtensionRemovedToastHost />
      <EvalRunOpener />
      <ModeOnboardingHost />
      <AskHost />
      <ManageProjectsHost />
    </>
  );
};
