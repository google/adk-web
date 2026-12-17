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
 * The top bar's breadcrumb (`AccBreadcrumbBand`): Back + trail (`Home / ...`) on every page
 * except Home (`accIsHome` with no subview, where it returns `null`). Reads `useAccShownPage` so leaving labels
 * stay steady during route exit fades.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHref, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { LiveIcon } from '../../styles/iconEffects/LiveIcon.tsx';
import { iconFxHostProps } from '../../styles/iconEffects/iconEffectPlayer.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { getViewById, useViews } from '../../platform/views/index.ts';
import { ACC_ROW_FOCUS } from '../../ui/shared/hoverInk.ts';
import { useApp, useAppNavigate } from '../../platform/core/state.ts';
import { useShownPage } from '../../platform/navigation/shownPage.ts';
import {
  breadcrumbTrail,
  cameFromName,
  type Crumb,
  type CrumbId,
  type CrumbTarget,
} from '../../features/navigation/breadcrumbTrail.ts';
import { cameFromStack, useCameFrom, useHistoryIndex } from '../../platform/navigation/cameFrom.ts';
import { ACC_BREADCRUMB_BACK_ID, useBreadcrumbSubviewOf } from '../../ui/shared/tabs/breadcrumbSubview.ts';
import { pathOf, plainClick, samePage } from '../../platform/navigation/crumbHref.ts';
import { ACC_BAR_LOCKUP_ID } from './BarStart.tsx';
import { FollowControls } from '../../features/activity/FollowControls.tsx';
import { ROUTES } from '../../routes.ts';
import { isExtensionsHostMounted, openAccExtensions } from '../../platform/extensions/drawerStore.ts';
import { extensionIdOfPath, useExtensionPageNameOf } from '../../platform/extensions/extensionPageName.ts';
import { ACC_CRUMB_NAV, BUTTON_BACK, accCrumbBack } from '../../copy.ts';

const RING = ACC_ROW_FOCUS;
const CRUMB = 'flex h-9 min-w-0 items-center px-1 body-small-emphasized text-ui-on-surface';
const CRUMB_LINK = 'cursor-pointer';
const SHRINKS: ReadonlySet<CrumbId> = new Set(['agent', 'subpage', 'subview']);
const CRUMB_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
const CRUMB_OUT_MS = 160;
const CRUMB_IN_MS = 220;
// A page's name keeps its width so it reads whole beside truncated items; on a phone it gives way like the rest.
const crumbFlex = (id: CrumbId) =>
  SHRINKS.has(id) ? 'min-w-0 shrink' : id === 'page' ? 'shrink-0 max-sm:min-w-0 max-sm:shrink' : 'shrink-0';
// A phone shows the last crumb only, so that one gives way whatever it names.
const PHONE_CRUMB = 'max-sm:[&:not(:last-child)]:hidden max-sm:[&:last-child]:min-w-0 max-sm:[&:last-child]:shrink';
type AccBackMode = 'page' | 'history' | 'parent';

/**
 * Slides only the changed breadcrumb label vertically inside a clipped mask while smoothly gliding the container width
 * so siblings (`|`, Search box) track the new label cleanly. Keeps the live text node single and semantic for screen
 * readers and tests; guards initial mount so first paint arrives settled.
 */
const CrumbSlideText: React.FC<{
  readonly label: string;
  readonly slideOnChange?: boolean;
  readonly trailMountedRef?: React.RefObject<boolean>;
}> = ({ label, slideOnChange = true, trailMountedRef }) => {
  const reduceMotion = !!useReducedMotion();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const prevRef = useRef<{ label: string; width: number; mounted: boolean }>({
    label,
    width: 0,
    mounted: false,
  });
  const animsRef = useRef<Animation[]>([]);
  const ghostRef = useRef<HTMLSpanElement | null>(null);

  const cleanupMotion = () => {
    for (const anim of animsRef.current) {
      try {
        anim.cancel();
      } catch {
        // Already finished.
      }
    }
    animsRef.current = [];
    if (ghostRef.current) {
      ghostRef.current.remove();
      ghostRef.current = null;
    }
    if (wrapRef.current) {
      wrapRef.current.style.width = '';
      delete wrapRef.current.dataset.accCrumbSliding;
    }
  };

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const text = textRef.current;
    const prev = prevRef.current;
    const changed = prev.mounted && prev.label !== label;
    const entering = !prev.mounted && Boolean(trailMountedRef?.current);

    if ((changed && slideOnChange) || (entering && slideOnChange)) {
      cleanupMotion();
    }

    const targetWidth = Math.ceil(wrap?.getBoundingClientRect().width ?? 0);

    if ((changed && slideOnChange) || (entering && slideOnChange)) {
      if (!reduceMotion && wrap && text && typeof text.animate === 'function') {
        const oldWidth = prev.width;
        wrap.dataset.accCrumbSliding = 'true';

        if (changed && oldWidth > 0 && targetWidth > 0 && Math.abs(oldWidth - targetWidth) >= 1) {
          const widthAnim = wrap.animate(
            [{ width: `${oldWidth}px` }, { width: `${targetWidth}px` }],
            { duration: CRUMB_IN_MS, easing: CRUMB_EASE },
          );
          animsRef.current.push(widthAnim);
        }

        if (changed && oldWidth > 0) {
          const ghost = document.createElement('span');
          ghost.setAttribute('aria-hidden', 'true');
          ghost.dataset.accCrumbGhost = '';
          ghost.textContent = prev.label;
          ghost.className = 'pointer-events-none absolute start-0 top-1 whitespace-nowrap';
          wrap.appendChild(ghost);
          ghostRef.current = ghost;
          const outAnim = ghost.animate(
            [
              { transform: 'translateY(0px)', opacity: 1, filter: 'blur(0px)' },
              { transform: 'translateY(-10px)', opacity: 0, filter: 'blur(1.5px)' },
            ],
            { duration: CRUMB_OUT_MS, easing: CRUMB_EASE, fill: 'forwards' },
          );
          outAnim.onfinish = () => {
            if (ghostRef.current === ghost) {
              ghost.remove();
              ghostRef.current = null;
            }
          };
          animsRef.current.push(outAnim);
        }

        const inAnim = text.animate(
          [
            { transform: 'translateY(10px)', opacity: 0, filter: 'blur(1.5px)' },
            { transform: 'translateY(0px)', opacity: 1, filter: 'blur(0px)' },
          ],
          {
            duration: CRUMB_IN_MS,
            delay: changed ? 25 : 0,
            easing: CRUMB_EASE,
            fill: 'backwards',
          },
        );
        inAnim.onfinish = () => {
          if (wrapRef.current) delete wrapRef.current.dataset.accCrumbSliding;
        };
        animsRef.current.push(inAnim);
      }
    }

    prevRef.current = {
      label,
      width: targetWidth,
      mounted: true,
    };
  }, [label, slideOnChange, trailMountedRef, reduceMotion]);

  useEffect(() => cleanupMotion, []);

  return (
    <span ref={wrapRef} className="relative -my-1 inline-flex min-w-0 overflow-hidden py-1">
      <span ref={textRef} className="min-w-0 truncate">
        {label}
      </span>
    </span>
  );
};

const CrumbLink: React.FC<{
  crumb: Crumb;
  to: CrumbTarget;
  cornerStyle: React.CSSProperties;
  trailMountedRef: React.RefObject<boolean>;
  onGo: (to: CrumbTarget, focus: CrumbId | null) => void;
}> = ({ crumb, to, cornerStyle, trailMountedRef, onGo }) => {
  const [params] = useSearchParams();
  const href = useHref(pathOf(params, to, useApp()));
  return (
    <a
      id={`acc-crumb-${crumb.id}`}
      href={href}
      aria-label={crumb.name === crumb.label ? undefined : crumb.name}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        onGo(to, e.detail === 0 ? crumb.id : null);
      }}
      style={cornerStyle}
      className={cn(CRUMB, CRUMB_LINK, RING, SHRINKS.has(crumb.id) && 'max-w-[216px]')}
    >
      <CrumbSlideText label={crumb.label} slideOnChange={crumb.id !== 'home'} trailMountedRef={trailMountedRef} />
    </a>
  );
};

export const AgentBreadcrumb: React.FC<{
  cornerStyle: React.CSSProperties;
}> = ({ cornerStyle }) => {
  const location = useLocation();
  const [params] = useSearchParams();
  const app = useApp();
  const shown = useShownPage();
  const sub = useBreadcrumbSubviewOf();
  const path = shown ? shown.pathname : location.pathname;
  const search = shown ? shown.search : location.search;
  const subview = sub?.label ?? null;
  const subviewParents = useMemo(() => sub?.parents?.map((p) => p.label), [sub?.parents]);
  // On an extension's details page, the name it shows (it hands it over itself): the trail's leaf and its title agree.
  const extensionLabel = useExtensionPageNameOf(extensionIdOfPath(path));
  const views = useViews();
  const viewParam = new URLSearchParams(search).get('view');
  const resolvedView = useMemo(
    () => (viewParam ? views.find((v) => v.id === viewParam) ?? getViewById(viewParam) ?? null : null),
    [views, viewParam],
  );
  const crumbs = useMemo(
    () =>
      breadcrumbTrail({
        path,
        search,
        subview,
        subviewParents,
        extensionLabel,
        activeView: resolvedView,
      }),
    [path, search, subview, subviewParents, extensionLabel, resolvedView],
  );
  const home = crumbs.length === 0 || (crumbs.length === 1 && crumbs[0].id === 'home');
  const navigate = useAppNavigate();
  const routerNavigate = useNavigate();
  const historyIndex = useHistoryIndex();
  const record = useCameFrom(location.key);
  const settled = !shown || (shown.pathname === location.pathname && shown.search === location.search);

  const pending = useRef<{ focus: CrumbId | 'current'; from: string; key: string } | null>(null);
  const pressed = (focus: CrumbId | 'current' | null) => {
    pending.current = focus ? { focus, from: `${path}${search}`, key: location.key } : null;
  };
  const parentIndex = crumbs.length - 2;
  const hasSubview = Boolean(sub && crumbs[crumbs.length - 1]?.id === 'subview');
  const backViaPage = hasSubview ? sub!.onBack : null;
  const firstSubpageIndex = crumbs.findIndex((c) => c.id === 'subpage');
  const go = (index: number, to: CrumbTarget, focus: CrumbId | null) => {
    pressed(focus);
    if (backViaPage && index === parentIndex) {
      backViaPage();
      return;
    }
    if (hasSubview && firstSubpageIndex >= 0 && crumbs[index]?.id === 'subpage') {
      const parentStep = sub?.parents?.[index - firstSubpageIndex];
      if (parentStep) {
        parentStep.onBack();
        return;
      }
    }
    if (to.route === ROUTES.DEV_TOOLS_ADK_EXTENSIONS && isExtensionsHostMounted()) {
      openAccExtensions({ agent: null });
      return;
    }
    navigate(to.route, to.query);
  };

  useEffect(() => {
    const press = pending.current;
    if (!press) return;
    if (press.from === `${path}${search}`) {
      if (settled && press.key !== location.key) pending.current = null;
      return;
    }
    pending.current = null;
    const last = crumbs[crumbs.length - 1];
    if (document.activeElement && document.activeElement !== document.body) return;
    if (home && last?.id === 'home') {
      if (press.focus === 'current' || press.focus === 'home') {
        document.getElementById(ACC_BAR_LOCKUP_ID)?.focus({ preventScroll: true });
      }
      return;
    }
    if (!last || (press.focus !== 'current' && last.id !== press.focus)) return;
    document.getElementById(`acc-crumb-${last.id}`)?.focus({ preventScroll: true });
  }, [crumbs, home, path, search, settled, location.key]);

  const parent = parentIndex >= 0 ? crumbs[parentIndex] : null;
  const back = parent?.to ? { to: parent.to, id: parent.id } : null;
  const canStepBack = historyIndex !== null && historyIndex > 0;
  const fromPanel = !!record?.panel;
  const inPlace = !!backViaPage && cameFromStack(record, subview).length > 0;
  const backMode: AccBackMode = inPlace ? 'page' : canStepBack && !fromPanel ? 'history' : 'parent';
  // A sub-view opened from the list of its own page steps back to that list. That list is what the trail's first
  // page-level crumb names, so Back says it when that crumb is the sub-view's parent. A deeper step (`subviewParents`)
  // is not covered: its parent is an intermediate step, not the list Back goes to.
  const firstPageCrumbIndex = crumbs.findIndex((c) => c.id === 'page' || c.id === 'subpage');
  const fromOwnList = hasSubview && !!record?.from && record.from.path === path && !record.from.subview && firstPageCrumbIndex === parentIndex;
  const cameFrom =
    backMode === 'history' && record?.from
      ? fromOwnList && parent
        ? parent.name
        : cameFromName({ from: { ...record.from, path: record.from.path }, path })
      : null;
  // Going up, Back names the crumb it goes to, so the button and the trail never call one page two names.
  const backName =
    backMode === 'history'
      ? cameFrom
        ? accCrumbBack(cameFrom)
        : BUTTON_BACK
      : parent
        ? accCrumbBack(parent.name)
        : BUTTON_BACK;

  const [said, setSaid] = useState({ mode: backMode, name: backName });
  if (settled && (said.mode !== backMode || said.name !== backName)) setSaid({ mode: backMode, name: backName });
  const says = settled ? { mode: backMode, name: backName } : said;

  const stepping = useRef<string | null>(null);
  useEffect(() => {
    stepping.current = null;
  }, [location.key]);

  const stepBack = () => {
    stepping.current = location.key;
    routerNavigate(-1);
  };

  const goBack = (fromKeys: boolean) => {
    if (!back || stepping.current === location.key) return;
    if (settled ? backMode === 'history' : canStepBack && !fromPanel) {
      pressed(fromKeys ? 'current' : null);
      stepBack();
    } else if (settled) {
      pressed(fromKeys ? back.id : null);
      const up = pathOf(params, back.to, app);
      if (backViaPage) backViaPage();
      else if (canStepBack && samePage(record?.from, up)) stepBack();
      else if (back.to.route === ROUTES.DEV_TOOLS_ADK_EXTENSIONS && isExtensionsHostMounted()) {
        openAccExtensions({ agent: null });
      } else routerNavigate(up, { replace: true });
    }
  };

  const trailMountedRef = useRef(false);
  useEffect(() => {
    trailMountedRef.current = !home;
  }, [home]);

  if (home) return null;

  return (
    <nav aria-label={ACC_CRUMB_NAV} id="acc-breadcrumb" data-acc-breadcrumb="" className="flex h-9 min-w-0 items-center">
      {back && (
        <HeaderIconButton
          id={ACC_BREADCRUMB_BACK_ID}
          data-acc-bar-icon=""
          data-acc-back={says.mode}
          {...iconFxHostProps}
          icon={<LiveIcon className="text-ui-on-surface">arrow_back</LiveIcon>}
          label={says.name}
          onClick={(e) => goBack(e.detail === 0)}
        />
      )}
      <ol className="flex min-w-0 items-center">
        {crumbs.map((crumb, i) => (
          <li
            key={crumb.id === 'subpage' ? `${crumb.id}-${i}` : crumb.id}
            data-acc-crumb={crumb.id}
            // A phone shows the last crumb only: Back and the lockup already go up and Home.
            className={cn('flex items-center', PHONE_CRUMB, crumbFlex(crumb.id))}
          >
            {i > 0 && (
              <span aria-hidden className="select-none body-small text-ui-on-surface-variant max-sm:hidden">
                /
              </span>
            )}
            {crumb.to ? (
              <CrumbLink
                crumb={crumb}
                to={crumb.to}
                cornerStyle={cornerStyle}
                trailMountedRef={trailMountedRef}
                onGo={(to, focus) => go(i, to, focus)}
              />
            ) : (
              <span
                id={`acc-crumb-${crumb.id}`}
                aria-current="page"
                aria-label={crumb.name === crumb.label ? undefined : crumb.name}
                tabIndex={-1}
                style={cornerStyle}
                className={cn(CRUMB, RING, SHRINKS.has(crumb.id) && 'max-w-[216px]')}
              >
                <CrumbSlideText label={crumb.label} slideOnChange={crumb.id !== 'home'} trailMountedRef={trailMountedRef} />
              </span>
            )}
          </li>
        ))}
      </ol>
      <FollowControls />
    </nav>
  );
};
