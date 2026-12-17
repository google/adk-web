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
 * One view's sections on Home: every view, default, custom or a
 * pinned extension's, renders here, through the section registry and the one stack (`HomeGroupStack`), so every
 * section folds, drags by its grip and keys, shows its own Edit and Delete on hover, and has a tick on the magnetic rail.
 * The view ends with the add slot (`AddSectionSlot`: "Add new section", its inline list and preview).
 *
 * Ported from the three Homes it replaces:
 * - The unified Home's states (`UnifiedHome.tsx`): the hub read's error when no agent shows, the empty workspace (with
 *   an unread extension's error in its place), and the sections, which draw their own skeletons while the read runs.
 * - Manager Home's states (`FleetPage.tsx`), for a view with Manager sections: the loading skeleton, the read error, the
 *   environment and team filters' empty states, the cloud-connect state, an unread extension, the read-error line, and
 *   the team scope's name (Manager tab only, at the end of the tab row).
 * - Manager Home's progressive mount (two sections at once, then one per transition) and `?focus=<section>` (shows a
 *   hidden section, unfolds it, scrolls to it, focuses its title, then drops the parameter).
 *
 * Every view reads its own environment (`useViewEnv`, picked in its tab's menu) and hands it to its sections' scopes (`ViewSectionScopes env`). A view narrowed to an
 * environment with no agents shows the filtered empty state, whose action shows all environments again.
 *
 * Builder's own Agents section stands on the wave band's ground, as a section of the one stack: the canvas hands it to the stack
 * with the view's other sections, in the view's order, flagged with the ground's id (`HomeGroupSpec.ground`). It draws
 * the ground (the wiggly edge and the tonal fill, full bleed, from its wave down to the page's foot, under every section
 * after it and under the add slot), has no Move grip, and moves aside when another section passes it. The add slot
 * always follows the stack, the page's last element, so a section added on Builder stands where its preview stood,
 * under the page's last section. The canvas is the ground's size container and clips it at the page's foot
 * (`.acc-wave-ground-canvas`). Any other Agents section, in Builder or another view, is a plain section of the stack.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, startTransition } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import type { AgentRow, HubUnread } from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { invalidateDomains } from '../../platform/query/domainInvalidation.ts';
import { ACC_ENTRANCE_MS } from '../../ui/shared/motion.ts';
import { ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';
import { AsyncSurface, SurfaceErrorBoundary, useAsyncView, type AsyncSource } from '../../platform/asyncState/index.ts';
import { ROUTES } from '../../routes.ts';
import { useAppNavigate, useCloudStatus } from '../../platform/core/state.ts';
import { openProjectPicker } from '../../platform/cloud/projectPickerStore.ts';
import { ExtensionReadError } from '../../platform/extensions/ExtensionReadError.tsx';
import { agentGroupsOf } from '../../platform/fleet/allAgentsModel.ts';
import { hasVisibleFleetRows, isAgentRow } from '../../platform/fleet/fleetFacts.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { useScopePick } from '../../platform/navigation/scope.ts';
import { ErrorState, SectionSkeleton, CommandRow } from '../../platform/shared/PageFrame.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { fill } from '../../platform/shared/evalFormat.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { isFocusFromKeyboard, trackInput } from '../../sdk/core/kernel/inputSource.ts';
import { focusAfterRemoval } from '../../sdk/patterns/toast/removeForUndo.ts';
import { ADD_SLOT_PAGE_FOOT } from '../../ui/shared/addSlot.ts';
import {
  CustomModuleProvider,
  SectionDeleteProvider,
  noteSectionStore,
  pinnedExtensionIdOf,
  rememberSectionStore,
  resetFocusAfterRemoval,
  setViewFolded,
  setViewHidden,
  useViewHidden,
  useViewOrder,
  useViewSectionDelete,
  useViewSections,
  useViewsVersion,
  VIEW_ENV_ALL,
  scopeWithEnv,
  useViewEnv,
  viewReadsEnv,
  type CustomModuleHost,
  type ViewSectionSpec,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { ExtensionDetailsView } from '../extensions/index.ts';
import {
  AllAgentsTable,
  FleetMapSkeleton,
  HOME_GROUP_EAGER,
  HOME_GROUP_FOOT,
  HomeGroupStack,
  HomeTickRail,
  ManagerHomeSlot,
  homeFocusTarget,
  homeGroupId,
  homeGroupTitleId,
  markHomeRailJump,
  type HomeGroupSpec,
  type HomeRailStop,
  type ManagerHomeData,
} from '../fleet/index.ts';
import { KeyMetricsSkeleton } from '../metrics/index.ts';
import {
  ACC_BUILD_HOME_EMPTY_BODY,
  ACC_FLEET_CONNECT_CLOUD_ACTION,
  ACC_FLEET_CONNECT_CLOUD_BODY,
  ACC_FLEET_CONNECT_CLOUD_TITLE,
  ACC_FLEET_VIEW_LOCAL_AGENTS,
  ACC_FLEET_ZERO_BOTH_BODY,
  ACC_FLEET_ENV_CLEAR,
  ACC_FLEET_ENV_EMPTY_BODY,
  ACC_FLEET_ENV_EMPTY_TITLE,
  ACC_HOME_EMPTY_TITLE,
  ACC_HV2_EMPTY_COMMAND,
  ACC_KM_TITLE,
  ACC_MGR_TEAM_CLEAR,
  ACC_MGR_TEAM_EMPTY_BODY,
  ACC_MGR_TEAM_EMPTY_TITLE,
  ADK_FLEET_HUB_ERROR,
  ADK_FLEET_MAP_TITLE,
  ADK_HOME_LOADING,
  accFleetConnectCloudLocalBody,
} from '../../copy.ts';
import { AddSectionSlot } from './AddSectionSlot.tsx';
import { CardConfigModal } from './CardConfigModal.tsx';
import { CustomModuleLeaf } from './CustomModuleLeaf.tsx';
import { filterRowsByScope, useManagerScopeData, useViewAgentGroups } from './OperationalBlock.tsx';
import { ManagerDataWarmContext, ViewSectionScopes, keepSectionBodies, sectionGroupOf, sectionNeedsManagerData } from './sectionRegistry.tsx';
import { useSetViewEnv } from './useViewTabs.ts';

/** The DOM id of a view's sections; Manager's states keep Manager Home's ids (`acc-fleet-*`). */
const HOME_ID = 'adk-home';
const MANAGER_ID = 'acc-fleet';

const CUSTOM_MODULE_HOST: CustomModuleHost = {
  Leaf: CustomModuleLeaf,
  CardModal: CardConfigModal,
};
const NO_HELD: ReadonlySet<string> = new Set();
const NO_ROWS: readonly AgentRow[] = [];
const NO_UNREAD: readonly HubUnread[] = [];
const NO_FIXED_STOPS: readonly string[] = [];

export interface ViewCanvasProps {
  view: ViewSpec;
  /** Where the view's tab-row facts go (the Manager tab's team scope name): the end of the tab row, which Home owns. */
  rowEndHost?: HTMLElement | null;
}

export const ViewCanvas: React.FC<ViewCanvasProps> = ({ view, rowEndHost = null }) => {
  const pinnedExtensionId = pinnedExtensionIdOf(view);
  const sections = useViewSections(view.id, pinnedExtensionId ? view.sections : undefined);
  const pinnedSectionId = `acc-view-${view.id}-section`;
  const pinnedPlannedStops = useMemo<readonly HomeRailStop[]>(
    () => (pinnedExtensionId ? [{ id: pinnedSectionId, label: view.name }] : []),
    [pinnedExtensionId, pinnedSectionId, view.name],
  );
  // A pinned extension tab renders the extension's details content directly: no homepage summary module, no section stack, and no Add new section
  // footer, while keeping the same `ADD_SLOT_PAGE_FOOT` (`pb-28`, 112px) bottom padding and Home's right-edge
  // magnetic tick rail (`HomeTickRail`) tracking the sections inside the open view/sub-tab (falling back to the tab or
  // extension name when the open tab has no titled sections).
  if (pinnedExtensionId) {
    return (
      <div
        id={`acc-view-${view.id}-canvas`}
        data-view-canvas={view.id}
        data-pinned-extension-view={pinnedExtensionId}
        className="group/canvas flex w-full flex-1 flex-col"
      >
        <Column id={`acc-view-${view.id}-details`} slot>
          <section
            id={pinnedSectionId}
            data-home-rail-section={view.name}
            aria-label={view.name}
            className="flex min-w-0 flex-col focus:outline-none"
          >
            <SurfaceErrorBoundary id={`acc-pinned-ext-${pinnedExtensionId}`} resetKey={pinnedExtensionId}>
              <ExtensionDetailsView id={pinnedExtensionId} table={AllAgentsTable} />
            </SurfaceErrorBoundary>
          </section>
        </Column>
        <HomeTickRail fixed={NO_FIXED_STOPS} planned={pinnedPlannedStops} />
      </div>
    );
  }
  return (
    <CustomModuleProvider value={CUSTOM_MODULE_HOST}>
      <div
        id={`acc-view-${view.id}-canvas`}
        data-view-canvas={view.id}
        className="group/canvas flex w-full flex-1 flex-col"
      >
        <ViewStates key={view.id} view={view} sections={sections} rowEndHost={rowEndHost} />
      </div>
    </CustomModuleProvider>
  );
};

/**
 * The column every view's content sits in: 1200px, on the 24px page inset, 40px between blocks, and its foot: under the
 * add slot, the page's last element (on Builder on the ground of its Agents), the foot that keeps the slot clear of a
 * toast at the page's end (`ADD_SLOT_PAGE_FOOT`); under a state gate (no slot), 32px.
 */
const Column: React.FC<{ id?: string; slot: boolean; children: React.ReactNode }> = ({ id, slot, children }) => (
  <div id={id} data-home-layout="view" className={cn('mx-auto w-full max-w-[1200px] px-6', slot ? ADD_SLOT_PAGE_FOOT : 'pb-8', ACC_SECTIONS)}>
    {children}
  </div>
);

/**
 * The Manager Home data, mounted beside the view's tree (never above it) and handed up before paint. It renders nothing:
 * the canvas puts the data in scope through `ManagerHomeSlot`, a provider that is always in place, so the data arriving
 * (a view's first Manager section added) or going out of use (its Undo) changes values and mounts nothing again.
 */
const ManagerDataSource = React.memo(function ManagerDataSource({
  env,
  onData,
}: {
  env: string;
  onData: (data: ManagerHomeData | null) => void;
}) {
  // Memoized on its props: it renders on its own reads only, never because the canvas did (the data it hands up does).
  const data = useManagerScopeData(env);
  useLayoutEffect(() => onData(data), [data, onData]);
  useLayoutEffect(() => () => onData(null), [onData]);
  return null;
});

const PENDING_SOURCE: AsyncSource<boolean, Error> = { data: undefined, isPending: true, error: null };

/**
 * A view's states, then its sections, in one tree for every view: Manager Home's states
 * while the view shows a Manager section, else the unified Home's. The sections'
 * tree is the same element tree in both, so adding a view's first Manager section, or its Undo, re-renders the page
 * instead of mounting it again (it froze the main thread for 0.8 to 1.9s before a Builder add's glide), and the states
 * follow the sections: after that Undo, the view shows its own states again.
 *
 * The Manager Home data (`ManagerDataSource`) mounts when the view shows a Manager section, or earlier when the add
 * control asks for it (`ManagerDataWarmContext`: a Manager option is lit), and then stays for the canvas's life: the add
 * pays for no data scope, and an Undo and a second add pay for none either.
 */
const ViewStates: React.FC<{ view: ViewSpec; sections: readonly ViewSectionSpec[]; rowEndHost: HTMLElement | null }> = ({
  view,
  sections,
  rowEndHost,
}) => {
  const queryClient = useQueryClient();
  const hubClient = useHubClient();
  const needsManager = sections.some(sectionNeedsManagerData);
  const [managerWanted, setManagerWanted] = useState(needsManager);
  if (needsManager && !managerWanted) setManagerWanted(true);
  const warmManager = useCallback(() => setManagerWanted(true), []);
  const [managerData, setManagerData] = useState<ManagerHomeData | null>(null);
  // The Manager sections wait for the data, in place, for the one render before it is handed up.
  const managerReady = managerData !== null;
  const held = useMemo(
    () => (needsManager && !managerReady ? new Set(sections.filter(sectionNeedsManagerData).map((s) => s.id)) : NO_HELD),
    [needsManager, managerReady, sections],
  );

  // The unified Home's inputs.
  const hub = useHubAgents({ includeUnlisted: false });
  const cloudStatus = useCloudStatus();
  const navigate = useAppNavigate();
  const rows = hub.data?.rows;
  const isLoading = !hub.data && !hub.error;
  const hasAgents = hasVisibleFleetRows(rows ?? []);
  const storedEnv = useViewEnv(view);
  const setViewEnv = useSetViewEnv();
  const { refetch: refetchHub } = hub;
  const { refetch: refetchCloud } = cloudStatus;
  const retry = useCallback(() => {
    void invalidateDomains(queryClient, hubClient, ['fleet'], { local: true });
    void refetchHub();
    void refetchCloud();
  }, [hubClient, queryClient, refetchHub, refetchCloud]);

  // Manager Home's inputs, read from its data while the view shows a Manager section.
  const managerShown = needsManager && managerReady ? managerData : null;
  const { pickTeam } = useScopePick();
  const caps = useCapabilities();
  const mScope = managerShown?.scope;
  const allRows = mScope?.allRows ?? NO_ROWS;
  const localAgentCount = useMemo(
    () => new Set(allRows.filter((r) => r.target === 'local' && isAgentRow(r)).map((r) => r.agent)).size,
    [allRows],
  );
  const team = mScope?.team;
  const mHub = mScope?.hub;
  const hasCloudRows = allRows.some((r) => r.target !== 'local');
  const mHasAgents = Boolean(managerShown && (managerShown.agentGroups.length > 0 || managerShown.scope.scopedRows.some(isAgentRow)));
  const isTeamFiltered = Boolean(team && allRows.some(isAgentRow));
  const isEnvFiltered = Boolean(hasCloudRows && mScope?.envFilter && !mHasAgents);
  const waitingCloudStatus = Boolean(mHub?.data && allRows.length > 0 && !hasCloudRows && !caps.isRemote && cloudStatus.isPending);
  const needsCloudConnect = Boolean(
    mHub?.data && allRows.length > 0 && !hasCloudRows && !caps.isRemote && !cloudStatus.data?.connected,
  );
  const mRefetch = mHub?.refetch;
  const retryHub = useCallback(() => {
    void mRefetch?.();
  }, [mRefetch]);
  const managerSource = useMemo<AsyncSource<boolean, Error>>(
    () =>
      mHub
        ? {
            data: mHub.data && !waitingCloudStatus ? (needsCloudConnect ? false : mHasAgents) : undefined,
            isPending: (!mHub.data && !mHub.error) || waitingCloudStatus,
            isFetching: mHub.isFetching,
            streaming: mHub.extensionsPending,
            error: mHub.error,
            partialError: mHub.extensionsError,
            unread: mHub.unread,
            retry: retryHub,
            filtered: isTeamFiltered || isEnvFiltered,
            isEmpty: (ready) => !ready,
          }
        : PENDING_SOURCE,
    [mHub, waitingCloudStatus, needsCloudConnect, mHasAgents, retryHub, isTeamFiltered, isEnvFiltered],
  );
  const resetKey = `${team?.id ?? 'all'}:${mScope?.envFilter ?? 'all'}`;
  const managerView = useAsyncView(managerSource, resetKey);

  const env = managerShown ? storedEnv : viewReadsEnv(sections) ? storedEnv : VIEW_ENV_ALL;
  // The view's environment holds none of the agents: the filtered empty state, never sections with nothing in them.
  const envEmpty =
    env !== VIEW_ENV_ALL && hasAgents && !hasVisibleFleetRows(filterRowsByScope(rows ?? [], scopeWithEnv(view.scope, env)));

  // The Manager tab's team scope name sits at the end of the tab row, the view's title row. Its environment is in its
  // tab's menu, like every view's, so no picker sits there.
  const scopeLabel = mScope?.scopeLabel;
  const rowEnd =
    view.id === 'fleet' && rowEndHost && scopeLabel
      ? createPortal(
          <div data-view-row-end={view.id} className="flex items-center gap-2">
            <span className="body-medium text-ui-on-surface">{scopeLabel}</span>
          </div>,
          rowEndHost,
        )
      : null;

  let gate: React.ReactNode = null;
  if (managerShown) {
    if (managerView.kind !== 'ready') {
      gate = (
        <AsyncSurface
          id={MANAGER_ID}
          view={managerView}
          loading={{
            id: `${MANAGER_ID}-loading`,
            shape: 'cards',
            label: ADK_HOME_LOADING,
            nested: true,
            // The groups it opens with, under their titles: Key metrics, then Fleet map.
            skeleton: (
              <>
                <KeyMetricsSkeleton
                  id={`${MANAGER_ID}-kpis-skeleton`}
                  title={ACC_KM_TITLE}
                  count={4}
                  maxColumns={4}
                  footerRows={0}
                />
                <SectionSkeleton id={`${MANAGER_ID}-map-skeleton`} title={ADK_FLEET_MAP_TITLE}>
                  <FleetMapSkeleton />
                </SectionSkeleton>
              </>
            ),
          }}
          error={(err, again) => (
            <ErrorState
              id={`${MANAGER_ID}-error`}
              message={fill(ADK_FLEET_HUB_ERROR, { message: err instanceof Error ? err.message : String(err) })}
              onRetry={again}
            />
          )}
          unread={(unread, again) => (
            <ExtensionReadError id="acc-manager-attention-unread" unread={unread} onRetry={again ?? retryHub} />
          )}
          empty={(reason) => {
            if (reason === 'filtered') {
              if (isEnvFiltered) {
                return {
                  id: `${MANAGER_ID}-env-empty`,
                  scene: 'search',
                  scope: 'page',
                  title: ACC_FLEET_ENV_EMPTY_TITLE,
                  body: ACC_FLEET_ENV_EMPTY_BODY,
                  action: { label: ACC_FLEET_ENV_CLEAR, onClick: () => setViewEnv(view, VIEW_ENV_ALL, true) },
                };
              }
              return {
                id: `${MANAGER_ID}-team-empty`,
                scene: 'search',
                scope: 'page',
                title: ACC_MGR_TEAM_EMPTY_TITLE,
                body: ACC_MGR_TEAM_EMPTY_BODY,
                action: { label: ACC_MGR_TEAM_CLEAR, onClick: () => pickTeam('') },
              };
            }
            if (needsCloudConnect) {
              return {
                id: 'acc-fleet-connect-cloud',
                scene: 'connect',
                scope: 'page',
                title: ACC_FLEET_CONNECT_CLOUD_TITLE,
                body: localAgentCount > 0 ? accFleetConnectCloudLocalBody(localAgentCount) : ACC_FLEET_CONNECT_CLOUD_BODY,
                slot: (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <Button
                      id="acc-fleet-connect-cloud-action"
                      variant="accent"
                      size="ui-small"
                      onClick={() => openProjectPicker()}
                    >
                      {ACC_FLEET_CONNECT_CLOUD_ACTION}
                    </Button>
                    <Button
                      id="acc-fleet-view-local-agents"
                      variant="tonal-kit"
                      size="ui-small"
                      className="!bg-ui-on-surface-low"
                      onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { view: 'agents' })}
                    >
                      {ACC_FLEET_VIEW_LOCAL_AGENTS}
                    </Button>
                  </div>
                ),
              };
            }
            if (!caps.isRemote && !cloudStatus.isPending && !cloudStatus.data?.connected) {
              return {
                id: `${MANAGER_ID}-empty`,
                scene: 'agents',
                scope: 'page',
                title: ACC_HOME_EMPTY_TITLE,
                body: ACC_FLEET_ZERO_BOTH_BODY,
                slot: (
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <Button
                      id="acc-fleet-empty-connect-cloud"
                      variant="accent"
                      size="ui-small"
                      onClick={() => openProjectPicker()}
                    >
                      {ACC_FLEET_CONNECT_CLOUD_ACTION}
                    </Button>
                    <CommandRow
                      id={`${MANAGER_ID}-empty-command`}
                      command={ACC_HV2_EMPTY_COMMAND}
                      className="w-fit max-w-[min(100%,580px)]"
                    />
                  </div>
                ),
              };
            }
            return {
              id: `${MANAGER_ID}-empty`,
              scene: 'agents',
              scope: 'page',
              title: ACC_HOME_EMPTY_TITLE,
              body: ACC_BUILD_HOME_EMPTY_BODY,
              command: ACC_HV2_EMPTY_COMMAND,
            };
          }}
        >
          {() => null}
        </AsyncSurface>
      );
    }
  } else if (!isLoading && hub.error && !hasAgents) {
    gate = <ErrorState id="acc-home-error" message={hub.error.message} onRetry={retry} scope="inline" />;
  } else if (!isLoading && !hub.error && !hasAgents) {
    gate =
      hub.unread.length > 0 ? (
        <ExtensionReadError id="acc-home-attention-unread" unread={hub.unread} onRetry={retry} />
      ) : (
        <AsyncSurface
          id={HOME_ID}
          view={{ kind: 'empty', reason: 'no-data' }}
          loading={{ label: ADK_HOME_LOADING }}
          empty={{
            id: 'acc-build-home-empty',
            scene: 'agents',
            scope: 'page',
            title: ACC_HOME_EMPTY_TITLE,
            body: ACC_BUILD_HOME_EMPTY_BODY,
            command: ACC_HV2_EMPTY_COMMAND,
          }}
        >
          {() => null}
        </AsyncSurface>
      );
  } else if (envEmpty) {
    gate = (
      <AsyncSurface
        id={`${HOME_ID}-env`}
        view={{ kind: 'empty', reason: 'filtered' }}
        loading={{ label: ADK_HOME_LOADING }}
        empty={{
          id: `${HOME_ID}-env-empty`,
          scene: 'search',
          scope: 'page',
          title: ACC_FLEET_ENV_EMPTY_TITLE,
          body: ACC_FLEET_ENV_EMPTY_BODY,
          action: { label: ACC_FLEET_ENV_CLEAR, onClick: () => setViewEnv(view, VIEW_ENV_ALL, true) },
        }}
      >
        {() => null}
      </AsyncSurface>
    );
  }

  const unread = managerShown && managerView.kind === 'ready' ? managerView.unread : NO_UNREAD;
  const readErrorMessage = managerShown?.readErrorMessage ?? null;
  const ready = managerShown ? mHasAgents : !isLoading;
  return (
    <ManagerDataWarmContext.Provider value={warmManager}>
      {managerWanted && <ManagerDataSource env={storedEnv} onData={setManagerData} />}
      <Column id={managerShown ? MANAGER_ID : `${HOME_ID}-sections`} slot={!gate}>
        {rowEnd}
        {gate ?? (
          <SurfaceErrorBoundary id={managerShown ? MANAGER_ID : HOME_ID} resetKey={managerShown ? resetKey : undefined} onRetry={managerShown ? retryHub : retry}>
            <ManagerHomeSlot value={managerData} scopesMetrics={Boolean(managerShown)}>
              <div className={cn(ACC_SECTIONS, HOME_GROUP_FOOT)} data-home-groups="">
                {unread.length > 0 && (
                  <ExtensionReadError id="acc-manager-attention-unread" unread={unread} onRetry={retryHub} scope="inline" />
                )}
                {readErrorMessage && managerShown && (
                  <ErrorState
                    id={`${MANAGER_ID}-read-error`}
                    scope="inline"
                    message={readErrorMessage}
                    onRetry={managerShown.retryReadErrors}
                  />
                )}
                <ViewSectionScopes view={view} sections={sections} env={env} managerProvided={managerWanted} managerReady={managerReady}>
                  <ViewSections view={view} sections={sections} held={held} env={env} ready={ready} />
                </ViewSectionScopes>
              </div>
            </ManagerHomeSlot>
          </SurfaceErrorBoundary>
        )}
      </Column>
    </ManagerDataWarmContext.Provider>
  );
};

/**
 * The sections each mounted view stack has mounted, per view. A state gate that replaces the canvas's tree (Manager's
 * empty or Connect cloud state while a view shows a Manager section, `ViewStates`, then its Undo) mounts the stack anew
 * while the old one is still mounted (a new tree renders before the old one's cleanup); an add or its Undo re-renders
 * one tree. The new stack starts from the old one's sections then; without that it mounts them progressively again,
 * and its last sections (the page's end) draw last, so the page shrinks under the person for some frames and the
 * scroll jumps (word 8 integration).
 */
const liveStacks = new Map<string, { current: ReadonlySet<string> }>();

/**
 * The view's sections in the one stack, with the rail and the add slot. Inside the view's data scopes, so Needs attention
 * joins once the view's queue is on and then stays, its calm empty state when nothing waits, and Agents counts
 * its agents.
 */
const ViewSections: React.FC<{
  view: ViewSpec;
  sections: readonly ViewSectionSpec[];
  /** Sections the canvas holds back for one render, until their data is in scope (`ViewStates`). */
  held: ReadonlySet<string>;
  env: string;
  ready: boolean;
}> = ({ view, sections, held, env, ready }) => {
  const viewId = view.id;
  const reduce = !!useReducedMotion();
  const [params, setParams] = useSearchParams();
  // Which sections join or leave the stack with a movement: one the store gained since the
  // last commit (an add) enters, one it dropped (the Undo of an add) leaves, unless the adder or the delete said
  // otherwise. The view's own spec (a default view's code, a pinned extension's catalog) arrives and goes at rest.
  const storeIds = useMemo(() => sections.map((s) => s.id), [sections]);
  const specIds = useMemo(
    () => new Set(view.category === 'custom' ? [] : view.sections.map((s) => s.id)),
    [view.category, view.sections],
  );
  noteSectionStore(viewId, storeIds, specIds);
  useEffect(() => rememberSectionStore(viewId, storeIds), [viewId, storeIds]);
  // The Agents title counts what its table lists: the view's agents in the view's environment.
  const scope = useMemo(() => scopeWithEnv(view.scope, env), [view.scope, env]);
  const { byAgent } = useViewAgentGroups(scope);
  // Every row the Agents table lists, unregistered included: the table's own grouping.
  const agentsCount = useMemo(() => agentGroupsOf(byAgent).length, [byAgent]);

  const shownSections = useMemo(
    () => sections.filter((s) => !held.has(s.id)),
    [sections, held],
  );
  // A pinned tab's spec is not in the store: its sections are the base of their default names.
  const specBase = view.category === 'extension' ? view.sections : undefined;
  // A copy's default name counts the view's other names and its pending deletes' (`defaultViewSectionTitle`), which can
  // change while the sections stay the same objects (a delete's Undo window ends): read again on every store change.
  const namesVersion = useViewsVersion();
  const groups = useMemo<readonly HomeGroupSpec[]>(
    () => {
      void namesVersion;
      return shownSections.map((s) => sectionGroupOf(s, { viewId, agentsCount, base: specBase }));
    },
    [shownSections, viewId, agentsCount, specBase, namesVersion],
  );
  // The registry's cache forgets the bodies of sections the view no longer holds, after the commit (code review M2).
  useEffect(() => keepSectionBodies(viewId, sections.map((s) => s.id)), [viewId, sections]);
  const ids = useMemo(() => groups.map((g) => g.id), [groups]);
  const order = useViewOrder(viewId, ids);
  const hidden = useViewHidden(viewId);
  // The order to mount and focus in: the stack's shown sections, in the view's order.
  const visibleIds = useMemo(() => {
    const shown = order.filter((id) => !hidden.has(id));
    return shown.length > 0 ? shown : order.slice(0, 1);
  }, [order, hidden]);

  // `?focus=<section>`: a section of this view, or on the Manager tab one of Manager Home's aliases (`homeFocus.ts`).
  const focus = params.get('focus');
  const focusTarget = focus && ids.includes(focus) ? focus : viewId === 'fleet' ? homeFocusTarget(focus) : null;
  const focusIdx = focusTarget ? visibleIds.indexOf(focusTarget) : -1;

  // Progressive mount: the first sections at once, then one more per transition, the focused section's included. A
  // section once mounted stays mounted when another joins before it (Needs attention arriving with its first item).
  const [mountedIds, setMountedIds] = useState<ReadonlySet<string>>(() => {
    const swapped = liveStacks.get(viewId)?.current;
    return new Set([...visibleIds.slice(0, HOME_GROUP_EAGER), ...(swapped ? visibleIds.filter((id) => swapped.has(id)) : [])]);
  });
  // The focused section and those above it mount at once, and stay mounted after `?focus=` drops. They keep a state of
  // their own: React rebases a pending transition (the progressive mount above) from the hook's base state, which drops
  // an update made during render, so in `mountedIds` they unmounted again as the parameter dropped, focused title and all.
  const [focusMountedIds, setFocusMountedIds] = useState<ReadonlySet<string>>(
    () => new Set(visibleIds.slice(0, focusIdx + 1)),
  );
  const focusPrefix = focusIdx >= 0 ? visibleIds.slice(0, focusIdx + 1) : [];
  if (focusPrefix.some((id) => !focusMountedIds.has(id))) {
    setFocusMountedIds(new Set([...focusMountedIds, ...focusPrefix]));
  }
  const isMounted = (id: string) => mountedIds.has(id) || focusMountedIds.has(id);
  const mountedNow = useRef<ReadonlySet<string>>(mountedIds);
  useEffect(() => {
    mountedNow.current = new Set([...mountedIds, ...focusMountedIds]);
  });
  useEffect(() => {
    const entry = mountedNow;
    liveStacks.set(viewId, entry);
    return () => {
      if (liveStacks.get(viewId) === entry) liveStacks.delete(viewId);
    };
  }, [viewId]);
  const lastMounted = visibleIds.reduce((last, id, i) => (isMounted(id) ? i : last), -1);
  const mountedCount = Math.min(visibleIds.length, Math.max(lastMounted + 1, focusIdx + 1, 1));
  const nextToMount = visibleIds.find((id) => !isMounted(id));
  useEffect(() => {
    if (!nextToMount) return;
    startTransition(() => setMountedIds((prev) => new Set([...prev, nextToMount])));
  }, [nextToMount]);
  const focusMounted = focusIdx >= 0 && mountedCount > focusIdx;

  const [mountedAt] = useState(() => performance.now());
  const live = useRef({ hidden });
  useEffect(() => {
    live.current = { hidden };
  });
  useEffect(() => {
    if (!focusTarget || !ready) return undefined;
    if (live.current.hidden.has(focusTarget)) {
      setViewHidden(viewId, focusTarget, false);
      return undefined;
    }
    if (!focusMounted) return undefined;
    setViewFolded(viewId, focusTarget, false);
    const delayMs = reduce ? 0 : Math.max(0, ACC_ENTRANCE_MS - (performance.now() - mountedAt));
    let rafId = 0;
    let cancelled = false;
    const attempt = () => {
      if (cancelled) return;
      const box = document.getElementById(homeGroupId(focusTarget));
      if (!box) {
        rafId = window.requestAnimationFrame(attempt);
        return;
      }
      const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth';
      const scroller = box.closest('[data-acc-zoom-scroller]');
      const off = () =>
        scroller
          ? box.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top -
            (parseFloat(getComputedStyle(box).scrollMarginTop) || 0)
          : 0;
      if (scroller && behavior === 'smooth' && Math.abs(off()) > 2) {
        const check = () => {
          if (Math.abs(off()) > 2) box.scrollIntoView({ behavior: 'auto', block: 'start' });
        };
        scroller.addEventListener('scrollend', check, { once: true });
        window.setTimeout(() => scroller.removeEventListener('scrollend', check), 2000);
      }
      markHomeRailJump(homeGroupId(focusTarget));
      box.scrollIntoView?.({ behavior, block: 'start' });
      document.getElementById(homeGroupTitleId(focusTarget))?.focus({ preventScroll: true });
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('focus');
          return next;
        },
        { replace: true },
      );
    };
    const timerId = window.setTimeout(attempt, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [focusTarget, ready, focusMounted, hidden, mountedAt, reduce, setParams, viewId]);

  // The add slot ends the page, after the stack, on every view, at the bottom where the add control is rather
  // than at the top: on Builder it
  // stands on the ground of its Agents, so its host is positioned, painting over that ground.
  const slot = useMemo(
    () => (
      <div className="relative">
        <AddSectionSlot view={view} />
      </div>
    ),
    [view],
  );

  // Delete on a section's header or Edit dialog. Pointer deletes reset focus cleanly to `document.body`; keyboard deletes move
  // focus through `focusAfterRemoval` to the neighboring section's title (`nextId ?? prevId`), never to the add slot's
  // text input. After the toast's Undo, focus goes to the restored section's title.
  useEffect(() => trackInput(), []);
  const deleteBase = view.category === 'extension' ? view.sections : undefined;
  const onDeleted = useCallback((_sectionId: string, nextId: string | null, prevId: string | null) => {
    if (!isFocusFromKeyboard()) {
      resetFocusAfterRemoval();
      return;
    }
    const neighborId = nextId ?? prevId;
    if (neighborId) focusAfterRemoval(() => document.getElementById(homeGroupTitleId(neighborId)));
    else resetFocusAfterRemoval();
  }, []);
  const onRestored = useCallback((sectionId: string) => {
    focusAfterRemoval(() => document.getElementById(homeGroupTitleId(sectionId)));
  }, []);
  const sectionDelete = useViewSectionDelete(viewId, deleteBase, visibleIds, { onDeleted, onRestored });

  return (
    <SectionDeleteProvider value={sectionDelete}>
      <HomeGroupStack viewId={viewId} groups={groups} mountedCount={mountedCount} delayBase={0} rail />
      {slot}
    </SectionDeleteProvider>
  );
};
