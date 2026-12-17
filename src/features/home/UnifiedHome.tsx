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
 * Home (`/`), the one Home shell: the logo and title and the agent search on the main canvas surface
 * (`bg-ui-surface`), followed directly on the same canvas surface by the centered underline view tabs (Fleet overview,
 * All agents, custom views, pinned extensions), a thin 1px hairline divider (`DIVIDER_BELOW`) under them, and the open
 * view's sections (`ViewCanvas`). Key metrics lives inside Fleet overview; Needs attention is sidelined under
 * `src/_internal/attention/`.
 *
 * The open tab is the URL: bare `/` is Fleet overview (`id: 'fleet'`), any other tab `/?view=<id>`; an id that
 * names no tab (an analytical template, a deleted view, an unpinned extension) shows Fleet overview and replaces the
 * address, and `?view=fleet` (or legacy `?view=manager`) becomes bare `/` (Fleet overview has one address), while
 * legacy `?view=builder` redirects to `?view=agents` keeping all query params. A pinned extension's address
 * (`?view=ext-<id>`) is not stale while the extension catalog still loads: the page shows the tab's pending state,
 * then the tab once its pin resolves, or Fleet overview once the catalog settles without it. A tab switch keeps the
 * hero, the search, and the tabs in place on the plain canvas and crossfades the sections under the tab divider
 * (`motion-transitions.md`, tab switches); the scroll position stays. The search mounts on every state, the empty
 * workspace included, so Cmd+K never needs the lightbox here.
 *
 * Each view keeps its own environment (`useViewEnv`), and the open view's is the
 * address's `?env=`: an address that carries `?env=` sets the open view's environment (a link, Back), one without it
 * gets the open view's stored environment written in, and a tab change writes the next view's own (`ViewTabs`).
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { stagger } from '../../ui/shared/motion.ts';
import { ADK_VIEW_EXIT, ADK_VIEW_SHOWN } from '../../platform/core/motion.ts';
import { ACC_HERO_GAP, HomeHero } from '../../platform/brand/HomeHero.tsx';
import { DIVIDER_BELOW } from '../../ui/foundation/Divider.tsx';
import { ErrorState } from '../../platform/shared/ErrorState.tsx';
import { SectionSkeleton } from '../../platform/shared/PageSection.tsx';
import { subTabPanelProps } from '../../platform/shared/SubTabs.tsx';
import { PageScroller } from '../../sdk/patterns/page-scroller/PageScroller.tsx';
import { PageHeaderColumn } from '../../sdk/patterns/page-header/PageHeader.tsx';
import { prefetchViewCardsSources } from '../../platform/datasources/index.ts';
import { HomeAgentSearch } from '../ask/index.ts';
import { usePinnedViewsPending } from '../extensions/index.ts';
import {
  AGENTS_VIEW_ID,
  FLEET_VIEW_ID,
  VIEW_ENV_ALL,
  ViewEnvParamOwner,
  getViewEnv,
  isPinnedViewId,
  setViewEnv,
  viewEnvKeyOf,
  viewTakesEnv,
} from '../../platform/views/index.ts';
import {
  HomeTickRailHost,
  VIEW_TABS_ID,
  ViewCanvas,
  ViewTabs,
  useViewTabs,
  viewTabOf,
  withViewEnvParam,
} from '../views/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { invalidateDomains } from '../../platform/query/domainInvalidation.ts';
import { useAppNavigate, useCloudStatus } from '../../platform/core/state.ts';
import { isLocalAuthFailure, localAuthExplanation } from '../../platform/cloud/useCloudAccount.tsx';
import { hasVisibleFleetRows } from '../../platform/fleet/fleetFacts.ts';
import { useHomeScrollMemory } from '../../platform/fleet/homeScrollMemory.ts';
import { cloudAccessNotes, useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { requestAgentsListRefresh } from '../../hub/index.ts';
import {
  ACC_EXT_PINNED_TAB_LOADING,
  ACC_ONB_PRODUCT,
  ADK_HOME_LOADING_MORE,
  ADK_HOME_LOADING_MORE_FAILED,
} from '../../copy.ts';

const ID = 'adk-home';

/**
 * The tab row: sits directly on the main canvas (`bg-ui-surface`) with no wave
 * band or separate background, connected directly to the view content below it, with three tracks so the underline tab
 * strip (the tabs and the + after them, one group) sits centered on the search field's axis, and the open view's scope
 * facts (the Fleet overview tab's team scope name) end the third track without pushing the strip off center. A view's
 * environment is in its tab's menu, never on the row. The middle track takes the
 * strip's width before the outer two share the rest; when the strip and the controls do not fit side by side (a phone,
 * many tabs), the first track gives its room first and the strip scrolls sideways (`SubTabs`). One 36px line with a
 * thin 1px hairline across the column (`DIVIDER_BELOW`) directly under the tabs, under the open tab's 2px ink bar,
 * separating the tabs from the content below (`mt-8` above, `pb-8` below: symmetric 32px rhythm on the main canvas).
 */
const TAB_ROW = `${DIVIDER_BELOW} grid min-h-9 min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)_1fr] items-center`;

export const UnifiedHome: React.FC = () => {
  const reduce = !!useReducedMotion();
  const navigate = useAppNavigate();
  const { key: locationKey, pathname, search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const viewParam = params.get('view');
  const legacyAgentsAlias = viewParam === 'builder';
  const canonicalViewParam =
    viewParam === 'builder' ? AGENTS_VIEW_ID : viewParam === 'manager' ? FLEET_VIEW_ID : viewParam;
  const tabs = useViewTabs();
  // A pinned tab's address waits for the extension catalog before it counts as stale (code review #2).
  const pinsPending = usePinnedViewsPending();
  const pinPending =
    pinsPending && isPinnedViewId(canonicalViewParam) && !tabs.some((v) => v.id === canonicalViewParam);
  const current = pinPending ? undefined : viewTabOf(tabs, canonicalViewParam);

  // The page's first tab plays the page entrance; every tab opened after it crossfades in at rest (no replay). A pinned
  // tab that resolves after its pending state is still the first tab.
  const [firstTab, setFirstTab] = useState(() => current?.id);
  const [switched, setSwitched] = useState(false);
  if (firstTab === undefined && current) setFirstTab(current.id);
  if (!switched && firstTab !== undefined && current && current.id !== firstTab) setSwitched(true);

  // An address that names no tab opens the default tab (Fleet overview), and the address says so; the default tab's
  // own id (and legacy `?view=manager`) becomes bare `/`. Legacy `?view=builder` redirects to `?view=agents`
  // preserving all query params. A link to the default tab by its id keeps its `?env=`, `?team=`, and `?focus=`;
  // a stale view's address does not hand its query params to the default tab.
  const stale =
    Boolean(viewParam) &&
    !pinPending &&
    !legacyAgentsAlias &&
    (current?.id !== canonicalViewParam || canonicalViewParam === tabs[0]?.id);
  const defaultById = stale && canonicalViewParam === tabs[0]?.id;
  const defaultEnv = defaultById ? params.get('env') : null;
  const defaultTeam = defaultById ? params.get('team') : null;
  const defaultFocus = defaultById ? params.get('focus') : null;
  useEffect(() => {
    if (!stale) return;
    const extra: Record<string, string> = { view: '' };
    if (defaultEnv) extra.env = defaultEnv;
    if (defaultTeam) extra.team = defaultTeam;
    if (defaultFocus) extra.focus = defaultFocus;
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, extra, { replace: true });
  }, [stale, defaultEnv, defaultTeam, defaultFocus, navigate]);

  // The open view's environment and `?env=` stay one value. On arriving at a view, the address wins when it names an
  // environment (a link, a reload), else the view's stored one is written in. While the view stays open, every change of
  // `?env=` (a pick, Back, a link) is the view's new environment; no `?env=` is all. A view that cannot narrow (a
  // pinned extension's module alone) keeps no environment and no `?env=`. The store follows the address before paint,
  // so a link whose `?env=` differs from the stored one never paints a frame of the sections
  // in the stored environment. The address follows the store in a passive effect: on a first mount the router only
  // hears a navigation once its own layout effect has subscribed, which runs after this component's.
  const urlEnv = params.get('env');
  const syncedView = useRef<string | null>(null);
  const pendingEnvParam = useRef<string | null>(null);
  const [, setSearchParams] = useSearchParams();
  useLayoutEffect(() => {
    if (!current || stale) return;
    const fromUrl = urlEnv ? viewEnvKeyOf(urlEnv) : null;
    if (!viewTakesEnv(current)) {
      syncedView.current = current.id;
      if (fromUrl !== null) pendingEnvParam.current = VIEW_ENV_ALL;
      return;
    }
    const stored = getViewEnv(current);
    if (syncedView.current !== current.id) {
      syncedView.current = current.id;
      if (fromUrl === null) {
        if (stored !== VIEW_ENV_ALL) pendingEnvParam.current = stored;
      } else if (fromUrl !== stored) {
        setViewEnv(current, fromUrl);
      }
      return;
    }
    if ((fromUrl ?? VIEW_ENV_ALL) !== stored) setViewEnv(current, fromUrl ?? VIEW_ENV_ALL);
  }, [current, stale, urlEnv]);
  useEffect(() => {
    const env = pendingEnvParam.current;
    if (env === null) return;
    pendingEnvParam.current = null;
    setSearchParams((prev) => withViewEnvParam(prev, env), { replace: true });
  }, [current, stale, urlEnv, setSearchParams]);
  useEffect(() => {
    if (!legacyAgentsAlias) return;
    setSearchParams(
      (prev) => {
        if (prev.get('view') !== 'builder') return prev;
        const next = new URLSearchParams(prev);
        next.set('view', AGENTS_VIEW_ID);
        return next;
      },
      { replace: true },
    );
  }, [legacyAgentsAlias, setSearchParams]);

  const queryClient = useQueryClient();
  const hubClient = useHubClient();
  // Every agent, the unregistered ones once their slower read is in: its 403 notes join the access notes.
  const hub = useHubAgents();
  const cloudStatus = useCloudStatus();
  const accessNotes = useMemo(() => {
    const notes = cloudAccessNotes(hub.data?.notes);
    const status = cloudStatus.data;
    const localAuthFailed =
      isLocalAuthFailure(status) &&
      (status?.credentialSource === 'adc_invalid' ||
        status?.credentialSource === 'adc_not_user' ||
        Boolean(status?.project));
    if (localAuthFailed && status && !notes.some((n) => /application-default login|not signed in/i.test(n))) {
      notes.unshift(localAuthExplanation(status));
    }
    return notes;
  }, [hub.data?.notes, cloudStatus.data]);

  const isLoading = !hub.data && !hub.error;
  const loadingMore = hub.extensionsPending || hub.unlistedPending;
  const extensionsFailed = Boolean(hub.extensionsError);
  const hasAgents = hasVisibleFleetRows(hub.data?.rows ?? []);
  const { refetch: refetchHub } = hub;
  const { refetch: refetchCloud } = cloudStatus;
  const retryHub = useCallback(() => {
    requestAgentsListRefresh(hubClient);
    void invalidateDomains(queryClient, hubClient, ['fleet'], { local: true });
    void refetchHub();
    void refetchCloud();
  }, [hubClient, queryClient, refetchHub, refetchCloud]);

  const scrollPath = canonicalViewParam && canonicalViewParam !== tabs[0]?.id ? `${pathname}?view=${canonicalViewParam}` : pathname;
  const anchorRef = useRef<HTMLDivElement>(null);
  useHomeScrollMemory(anchorRef, {
    path: scrollPath,
    key: locationKey,
    ready: !isLoading,
    focus: Boolean(params.get('focus')),
  });

  // Custom views' board data warms while the browser is idle, so opening their tab draws at once.
  const customViews = useMemo(() => tabs.filter((v) => v.category === 'custom'), [tabs]);
  useEffect(() => {
    if (isLoading || !hasAgents || customViews.length === 0) return undefined;
    const warm = () => {
      for (const view of customViews) {
        const cards = view.sections.flatMap((s) => (s.type === 'board' ? s.cards : []));
        if (cards.length > 0) prefetchViewCardsSources(cards, view.scope.range, queryClient, hubClient);
      }
    };
    const win =
      typeof window !== 'undefined'
        ? (window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            cancelIdleCallback?: (id: number) => void;
          })
        : undefined;
    if (win?.requestIdleCallback) {
      const handle = win.requestIdleCallback(warm, { timeout: 1500 });
      return () => win.cancelIdleCallback?.(handle);
    }
    const timer = globalThis.setTimeout(warm, 400);
    return () => globalThis.clearTimeout(timer);
  }, [isLoading, hasAgents, customViews, queryClient, hubClient]);

  // The end of the tab row: the open view puts its scope facts there (the Fleet overview tab's team scope name).
  const [rowEnd, setRowEnd] = useState<HTMLDivElement | null>(null);
  // When the underline strip cannot center (the first track gave all its room: a phone, many tabs), it starts 8px
  // before the column, so the first tab's label sits on the section titles' 4px text axis. Read from
  // the grid's first track, with a few px of hysteresis so the shift itself never flips it back.
  const [tabRow, setTabRow] = useState<HTMLDivElement | null>(null);
  const [stripAtStart, setStripAtStart] = useState(false);
  useLayoutEffect(() => {
    if (!tabRow) return undefined;
    const read = () => {
      const first = parseFloat(getComputedStyle(tabRow).gridTemplateColumns.split(' ')[0] ?? '');
      if (!Number.isFinite(first)) return;
      setStripAtStart((was) => (was ? first < 5 : first < 1));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(tabRow);
    const strip = tabRow.querySelector('[data-home-tab-strip]');
    if (strip) observer.observe(strip);
    return () => observer.disconnect();
  }, [tabRow]);
  return (
    <motion.div
      id={ID}
      variants={stagger}
      initial={reduce ? false : 'hidden'}
      animate="visible"
      className="relative flex h-full w-full flex-col overflow-hidden bg-ui-surface"
    >
      <PageScroller id={`${ID}-canvas`}>
        <div ref={anchorRef} className="flex min-h-full w-full flex-col">
          {/* Vertical hero: centered mark, title, and search pill on the main canvas surface (`bg-ui-surface`). */}
          <div id={`${ID}-hero`} data-home-hero="" className="mx-auto w-full max-w-[1200px] px-6 pt-6">
            <PageHeaderColumn
              title={ACC_ONB_PRODUCT}
              hero={{
                content: <HomeHero name={ACC_ONB_PRODUCT} />,
                gapClass: ACC_HERO_GAP,
                id: `${ID}-title`,
                aside: (loadingMore || extensionsFailed) && !isLoading && (
                  <>
                    {loadingMore && (
                      <span id={`${ID}-loading-more`} role="status" aria-label={ADK_HOME_LOADING_MORE} className="sr-only">
                        {ADK_HOME_LOADING_MORE}
                      </span>
                    )}
                    {extensionsFailed && (
                      <span id={`${ID}-loading-more-failed`} role="status" aria-label={ADK_HOME_LOADING_MORE_FAILED} className="body-small text-ui-on-surface-variant">
                        {ADK_HOME_LOADING_MORE_FAILED}
                      </span>
                    )}
                  </>
                ),
              }}
              end={null}
            />
            <HomeAgentSearch id="acc-home-agent-search" className="mt-4" />
            {!isLoading && accessNotes.length > 0 && (
              <div id={`${ID}-access-notes`} className="mx-auto mt-6 flex w-full max-w-[680px] flex-col gap-3">
                <ErrorState id="acc-home-access-error" message={accessNotes.join(' ')} onRetry={retryHub} scope="inline" nested />
              </div>
            )}
          </div>
          {/* The head of the view directly on the main canvas (`bg-ui-surface`, no wave band):
              symmetric 32px (`mt-8` above, `pb-8` below) around the centered underline tab strip, open view's scope
              facts at the row's end, and thin 1px hairline across the column (`DIVIDER_BELOW`). The tabs stay steady
              while tab content crossfades below. */}
          <div className="mx-auto mt-8 w-full max-w-[1200px] px-6 pb-8">
            <div id={`${ID}-tab-row`} ref={setTabRow} data-home-tab-row="" className={TAB_ROW}>
              <div
                data-home-tab-strip=""
                data-strip-start={stripAtStart ? '' : undefined}
                className="col-start-2 row-start-1 min-w-0 data-[strip-start]:-ms-2"
              >
                <ViewTabs tabs={tabs} current={current} />
              </div>
              <div ref={setRowEnd} data-home-tab-row-end="" className="col-start-3 row-start-1 flex items-center justify-self-end ps-4 empty:hidden" />
            </div>
          </div>
          <div {...subTabPanelProps(VIEW_TABS_ID, tabs, current ? { key: current.id } : undefined)} className="flex w-full flex-1 flex-col">
            {pinPending && (
              // The pinned tab's pending state: its section's skeleton while the catalog says whether the pin exists.
              <div id={`${ID}-tab-pending`} role="status" aria-label={ACC_EXT_PINNED_TAB_LOADING} className="mx-auto w-full max-w-[1200px] px-6 pb-8">
                <span className="sr-only">{ACC_EXT_PINNED_TAB_LOADING}</span>
                <div aria-hidden className="acc-loading-wait">
                  <SectionSkeleton id={`${ID}-tab-pending-section`} />
                </div>
              </div>
            )}
            <HomeTickRailHost>
              <AnimatePresence mode="wait" initial={false}>
                {current && (
                  <motion.div
                    key={current.id}
                    className="flex w-full flex-1 flex-col"
                    initial={reduce ? false : ADK_VIEW_EXIT}
                    animate={ADK_VIEW_SHOWN}
                    exit={reduce ? undefined : ADK_VIEW_EXIT}
                  >
                    {/* After a tab switch the sections start at rest: a tab switch crossfades, it never replays the entrance. */}
                    <motion.div variants={stagger} initial={switched ? false : undefined} animate="visible" className="flex w-full flex-1 flex-col">
                      {/* The canvas's `?env=` is the open view's environment: no control inside reads it as its own filter (H1). */}
                      <ViewEnvParamOwner value>
                        <ViewCanvas view={current} rowEndHost={rowEnd} />
                      </ViewEnvParamOwner>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </HomeTickRailHost>
          </div>
        </div>
      </PageScroller>
    </motion.div>
  );
};
