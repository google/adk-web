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

import React, { startTransition, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Outlet, Route, Routes, UNSAFE_LocationContext, UNSAFE_RouteContext, matchPath, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, PresenceContext, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { ROUTES, agentOfPath, stripAgent } from '../routes.ts';
import { RemountOnNavReselect } from '../ui/navigation-rail/RemountOnNavReselect.tsx';
import { ADK_VIEW_EXIT, ADK_VIEW_SHOWN, ADK_VIEW_VARIANTS } from '../platform/core/motion.ts';
import { ACC_EASE_GLIDE, ACC_FADE_S, ACC_RISE_S } from '../ui/shared/motion.ts';
import { getAccShownPage, setAccShownPage } from '../platform/navigation/shownPage.ts';
// Non-Home routes split into lazy chunks (`routeChunks.ts`) while `HomeView`
// stays eager and row hover/focus intent preloads destination chunks.
import {
  AgentOverviewPage,
  AgentPanelPage,
  CustomViewBuilderPage,
  DataSourcesPage,
  DatasetsView,
  DeploymentsView,
  EvalRunsView,
  ExtensionDetailsPage,
  ExtensionEntryPage,
  ExtensionsPage,
  FleetPage,
  InspectorView,
  ManagerHomeDetailPage,
  ModeOnboarding,
  MonitoringView,
  NewAgentPage,
  PlaygroundView,
  TracesRoute,
} from './routeChunks.ts';
import { HomeView } from '../features/home/HomeView.tsx';
import { NewViewPage } from '../features/views/index.ts';
import { AgentGate } from '../features/agent/AgentGate.tsx';
import { AllAgentsTable } from '../features/fleet/tables/AllAgentsTable.tsx';
import { openAccExtensions, useExtensionsHostMounted } from '../platform/extensions/drawerStore.ts';
import { useAgentTabState } from '../platform/extensions/agentTabRules.ts';
import { modulePages } from '../archetypes/registry.ts';
import { usePrefetchNavigation } from '../platform/prefetch/prefetch.ts';
import { deployTargetOf, useApp, useAppNavigate, useRowScope } from '../platform/core/state.ts';
import { useModeVisit } from '../platform/shared/mode.ts';
import { levelFor } from '../features/navigation/level.ts';
import { StageAll } from '../features/fleet/StageAll.tsx';
import { StageGuard } from '../features/navigation/NotForAgent.tsx';
import { CliStepDialog } from '../platform/lifecycle/CliStepDialog.tsx';
import { ADK_NAV_DEPLOYMENTS, ADK_NAV_TRACES } from '../copy.ts';

/**
 * The page's key: its route pattern (with or without an agent) and level, not the raw pathname, so switching agent on
 * one stage or a tab of a fleet keeps the page, as a query change always did.
 */
export const pageKeyOf = (loc: { pathname: string; search: string }, _mode?: unknown): string =>
  `${agentOfPath(loc.pathname) ? '/agents/:app' : ''}/${stripAgent(loc.pathname).split('/')[1] ?? ''}|${levelFor({ path: loc.pathname, search: loc.search })}`;

/** A route, as the path its `<Route>` takes. */
const relativeTo = (route: string): string => route.slice(ROUTES.DEV_TOOLS_ADK.length + 1);

/**
 * Smooth, unmistakable fade-out + vertical arrival when switching agents while keeping the same leaf page (such as
 * Playground, Evaluations, Datasets, or Traces), while the left rail stays anchored.
 */
const AGENT_SWITCH_VARIANTS = {
  hidden: { opacity: 0, transform: 'translateY(8px)', filter: 'blur(2px)' },
  visible: {
    opacity: 1,
    transform: 'translateY(0px)',
    filter: 'blur(0px)',
    transition: {
      opacity: { duration: ACC_FADE_S, ease: ACC_EASE_GLIDE },
      filter: { duration: ACC_FADE_S, ease: ACC_EASE_GLIDE },
      transform: { duration: ACC_RISE_S, ease: ACC_EASE_GLIDE },
    },
    transitionEnd: { transform: 'none', filter: 'none' },
  },
  exit: ADK_VIEW_EXIT,
};

const AgentSwitchFrame: React.FC<{ agentKey: string; app: string; children: React.ReactNode }> = ({
  agentKey,
  app,
  children,
}) => {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <SettleExitWithNavigation key={agentKey}>
        <motion.div
          data-acc-agent-view={app}
          variants={AGENT_SWITCH_VARIANTS}
          initial={reduceMotion ? false : 'hidden'}
          animate="visible"
          exit={reduceMotion ? undefined : 'exit'}
          className="flex h-full min-h-0 w-full flex-1 flex-col"
        >
          <KeepWhileLeaving>{children}</KeepWhileLeaving>
        </motion.div>
      </SettleExitWithNavigation>
    </AnimatePresence>
  );
};

const AgentGateOutlet: React.FC = () => {
  const app = useParams().app ?? '';
  const [params] = useSearchParams();
  const repo = params.get('repo') ?? '';
  const agentKey = repo ? `${app}\0${repo}` : app;
  return (
    <AgentGate app={app}>
      <AgentSwitchFrame agentKey={agentKey} app={app}>
        <Outlet />
      </AgentSwitchFrame>
    </AgentGate>
  );
};

/**
 * A page's fade-out settles in the same render as the navigation that follows it. The router
 * delivers each navigation in a transition, so a press of the page that is fading out can still be rendering when the
 * fade ends; framer then removed the page from its last committed state and mounted the page left. Here the fade's end
 * is itself a transition, so React renders it with any navigation still pending, and it reaches the presence after that
 * commit: a page present again keeps its place and fades back in; a page still leaving makes way for the latest page.
 */
const SettleExitWithNavigation: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const presence = useContext(PresenceContext);
  const ended = useRef<(string | number)[]>([]);
  const [settled, setSettled] = useState(0);
  const latest = useRef(presence);
  useLayoutEffect(() => {
    latest.current = presence;
  }, [presence]);
  const value = useMemo(
    () =>
      presence && {
        ...presence,
        onExitComplete: (id: string | number) => {
          ended.current.push(id);
          startTransition(() => setSettled((n) => n + 1));
        },
      },
    [presence],
  );
  useLayoutEffect(() => {
    if (!settled || !ended.current.length) return;
    const ids = ended.current.splice(0);
    queueMicrotask(() => {
      const now = latest.current;
      if (now && !now.isPresent) for (const id of ids) now.onExitComplete?.(id);
    });
  }, [settled]);
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
};

/**
 * The leaving view keeps the router state it last drew with while it goes, so the navigation's
 * own render does not re-draw the whole outgoing view before its exit starts.
 */
const KeepWhileLeaving: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const present = useIsPresent();
  const location = useContext(UNSAFE_LocationContext);
  const route = useContext(UNSAFE_RouteContext);
  const [kept, setKept] = useState({ location, route });
  if (present && (kept.location !== location || kept.route !== route)) setKept({ location, route });
  return (
    <UNSAFE_LocationContext.Provider value={present ? location : kept.location}>
      <UNSAFE_RouteContext.Provider value={present ? route : kept.route}>{children}</UNSAFE_RouteContext.Provider>
    </UNSAFE_LocationContext.Provider>
  );
};

/**
 * The ADK's pages (`/*`) and the switch between them. The
 * outgoing page fades out where it stands, then the incoming page mounts and
 * plays the shared top-to-bottom entrance (each page's own `accStagger`
 * timeline). Keyed on the route pattern (`pageKeyOf`), so a query change inside a page
 * (`?deployment=`, `?session=`) or another agent on the same stage never replays it. Reduced motion
 * swaps at once.
 *
 * It publishes the page on screen (`ia/accShownPage.ts`), which trails the URL by
 * the fade: the first page, a query change inside the page, and the next page
 * once the old one has faded out. Shell panels that come with a view (the Left
 * rail's agent panel) follow it, so they fade with their page and never slide.
 */
export const AppRoutes: React.FC = () => {
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  // A page switch drops the reads queued ahead of a click.
  usePrefetchNavigation();
  const app = useApp();
  const tabState = useAgentTabState(app, useRowScope());
  // A deep link to another mode's page opens in that mode for the visit.
  useModeVisit(location.pathname, location.search);
  const navigate = useAppNavigate();
  const extensionsHostMounted = useExtensionsHostMounted();
  // `/extensions` opens the drawer over the mode's landing (unless `?ext=<id>` deep-links straight to that
  // extension's details page); `/extensions/<extension>` is that extension's details page.
  const isExtensionsList = !!matchPath('/extensions', location.pathname);
  const extParam = isExtensionsList ? new URLSearchParams(location.search).get('ext')?.trim() ?? '' : '';
  const extensionsRedirect = extensionsHostMounted && isExtensionsList && !extParam;
  useLayoutEffect(() => {
    if (extensionsRedirect) openAccExtensions({ agent: null });
  }, [extensionsRedirect]);
  // Absolute, so they resolve the same from any nested route.
  const nonAdkFallback = deployTargetOf(tabState.fallbackRoute, new URLSearchParams(location.search), {}, app);
  const landing = <Navigate to={{ pathname: ROUTES.DEV_TOOLS_ADK_HOME, search: location.search }} replace />;
  // The latest location, for the moment the outgoing page has faded out.
  const latest = useRef(location);
  const presenting = useRef(false);
  useLayoutEffect(() => {
    latest.current = location;
    // The first page this presence shows appears at once; after that, the same page with a new query changes in
    // place. A new page waits for `onExitComplete`.
    const shown = getAccShownPage();
    if (!presenting.current || !shown || pageKeyOf(shown) === pageKeyOf(location)) {
      presenting.current = true;
      setAccShownPage(location);
    }
  }, [location]);
  useLayoutEffect(
    () => () => {
      presenting.current = false;
      setAccShownPage(null);
    },
    [],
  );
  if (isExtensionsList && extParam) {
    const query = new URLSearchParams(location.search);
    query.delete('ext');
    query.delete('browse');
    query.delete('tab');
    const search = query.toString();
    return (
      <Navigate
        to={{ pathname: `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(extParam)}`, search: search ? `?${search}` : '' }}
        replace
      />
    );
  }
  if (extensionsRedirect) {
    const query = new URLSearchParams(location.search);
    query.delete('browse');
    query.delete('tab');
    const search = query.toString();
    return <Navigate to={{ pathname: ROUTES.DEV_TOOLS_ADK_HOME, search: search ? `?${search}` : '' }} replace />;
  }
  // Home is one page whatever tab `?view=` opens (Builder, Manager, a custom view, a pinned extension): the tab is
  // the URL, and a tab switch stays on the page (`pageKeyOf` ignores the query), so only the sections crossfade.
  const home = <HomeView />;
  // The stage pages, shared by the all-agents and the one-agent routes.
  const stages = (
    <>
      <Route
        path="playground"
        element={
          // An extension's tab that replaces the Playground is where it goes; any other agent that has no
          // Playground is told so (`AccStageGuard`).
          tabState.playgroundReplacement ? (
            <Navigate to={nonAdkFallback} replace />
          ) : (
            <StageGuard stage="playground">
              <RemountOnNavReselect route={ROUTES.DEV_TOOLS_ADK_PLAYGROUND}>
                <PlaygroundView />
              </RemountOnNavReselect>
            </StageGuard>
          )
        }
      />
      {/* The Evaluate pages: Eval runs opens for any agent with eval data. */}
      <Route path="eval-runs" element={<StageGuard stage="eval-runs"><EvalRunsView /></StageGuard>} />
      <Route path="datasets" element={<StageGuard stage="datasets"><DatasetsView /></StageGuard>} />
      {/* NN20: with no agent these sections show All agents (`AccStageAll`), never a silent first agent. */}
      <Route
        path="deployments"
        element={
          <StageAll id="adk-deployments" title={ADK_NAV_DEPLOYMENTS} route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}>
            <StageGuard stage="deployments">
              <DeploymentsView />
            </StageGuard>
          </StageAll>
        }
      />
      <Route
        path="traces"
        element={
          <StageAll id="adk-traces" title={ADK_NAV_TRACES} route={ROUTES.DEV_TOOLS_ADK_TRACES}>
            <StageGuard stage="traces">
              <TracesRoute />
            </StageGuard>
          </StageAll>
        }
      />
      <Route path="monitoring" element={<StageGuard stage="monitoring"><MonitoringView /></StageGuard>} />
    </>
  );
  return (
    <>
      <AnimatePresence mode="wait" onExitComplete={() => setAccShownPage(latest.current)}>
        <SettleExitWithNavigation key={pageKeyOf(location)}>
          <motion.div
            custom={false}
            variants={ADK_VIEW_VARIANTS}
            initial={false}
            animate={ADK_VIEW_SHOWN}
            exit={reduceMotion ? undefined : 'exit'}
            data-acc-route=""
            className="flex h-full min-h-0 w-full flex-1 flex-col"
          >
            <KeepWhileLeaving>
              <React.Suspense fallback={null}>
                <Routes location={location}>
                  {/* A stage across all agents (no agent: its pick or All view), or for one agent under `agents/:app`. */}
                  {stages}
                  <Route path="inspector" element={<StageGuard stage="inspector"><InspectorView /></StageGuard>} />
                  {/* An extension's Builder or Manager entry, a top-level page; its pages are the `:page` segment. */}
                  <Route path="entry/:extension/:mode/:page?" element={<ExtensionEntryPage />} />
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_NEW_AGENT)} element={<NewAgentPage />} />
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_NEW_VIEW)} element={<NewViewPage />} />
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_VIEW_EDIT)} element={<CustomViewBuilderPage />} />
                  <Route index element={home} />
                  {/* One fleet's page: Home's view of a fleet group (`fleetGroupModel.ts`). */}
                  <Route path="groups/:target/:fleet/:page?" element={<HomeView />} />
                  <Route path="extensions" element={<ExtensionsPage />} />
                  <Route path="extensions/:extension" element={<ExtensionDetailsPage agentsTable={AllAgentsTable} />} />
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_SOURCES)} element={<DataSourcesPage />} />
                  {/* The onboarding wizard, reopened from the gear or `/welcome`; modal opens over the shell. */}
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_WELCOME)} element={<ModeOnboarding onDone={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' })} />} />
                  {/* Manager Home's old address: Fleet overview (bare `/`), keeping `env`, `team` and `focus`. */}
                  <Route path={relativeTo(ROUTES.DEV_TOOLS_ADK_FLEET)} element={<FleetPage />} />
                  <Route path={`${relativeTo(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL)}/:group/:detail`} element={<ManagerHomeDetailPage />} />
                  {/* One agent: the Inspector stays outside the gate; every other page opens only for an agent in the person's list. */}
                  <Route path="agents/:app">
                    <Route
                      path="inspector"
                      element={
                        <AgentSwitchFrame agentKey={app} app={app}>
                          <StageGuard stage="inspector">
                            <InspectorView key={app} />
                          </StageGuard>
                        </AgentSwitchFrame>
                      }
                    />
                    <Route element={<AgentGateOutlet />}>
                      <Route index element={<AgentOverviewPage />} />
                      {stages}
                      {/* An extension's page on the agent: a hook panel first, a manifest tab second (`AdkAgentPanelPage`). */}
                      <Route path="ext/:extension/:page" element={<AgentPanelPage />} />
                      {modulePages().map((p) => (
                        <Route key={p.id} path={p.path} element={<StageGuard stage={p.id} label={p.label} probe={p.probe}><p.Component /></StageGuard>} />
                      ))}
                    </Route>
                  </Route>
                  {/* An unknown page opens the mode's landing, not a blank page. */}
                  <Route path="*" element={landing} />
                </Routes>
              </React.Suspense>
            </KeepWhileLeaving>
          </motion.div>
        </SettleExitWithNavigation>
      </AnimatePresence>
      <CliStepDialog />
    </>
  );
};

