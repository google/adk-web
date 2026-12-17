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

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { PlaygroundPick } from '../fleet/StageAll.tsx';
import { NAV_COLLAPSE_BREAKPOINT_PX, useOptionalUiState } from '../../contexts/UiStateContext.tsx';
import { NAV_RAIL_DEFAULT_WIDTH, useNavRailWidth } from '../../ui/navigation-rail/navRailWidth.ts';
import { SettingsPanelSlot } from '../../ui/shared/SettingsPanel.tsx';
import { usePanelDisclosure, usePanelWidth } from '../../ui/shared/PanelResize.tsx';
import { ACC_CANVAS_MORPH, ACC_EASE_OUT_STRONG } from '../../ui/shared/canvasMotion.ts';
import { ACC_EASE_ENTER, ACC_ENTRANCE_MS, ACC_SLOT, composerItem, panelItem, slotDelay, stagger } from '../../ui/shared/motion.ts';
import { ACC_CANVAS_CARD_SLOT_CLASS, ACC_PANEL_AIR, panelReserve } from '../../ui/shared/panelGeometry.ts';
import { usePanelFloat } from '../../ui/shared/railLayout.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { CanvasResizeHandle } from '../../ui/shared/canvas/CanvasResizeHandle.tsx';
import { ItemEntryEnterContext, cn } from '../../ui/shared/conversation/threadParts.tsx';
import { useBreadcrumbSubview } from '../../ui/shared/tabs/breadcrumbSubview.ts';
import { useSessionFade, type SessionView, type Side } from './useSessionFade.ts';
import { cleanHubErrorMessage } from '../../platform/core/hubMappers.ts';
import {
  deploymentScopeResource,
  envFromDeploymentId,
  finalizeAgentIdentity,
  firstDeployedEnv,
  isChatUnavailable,
  runtimeTarget,
} from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { useActivityFeedState } from '../../hub/activityStore.ts';
import { getTargetCapability } from '../../hub/index.ts';
import { envKeyOf, envLabelOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import {
  buildGraph,
  canRenameSession,
  deleteSession,
  getSessionTrace,
  listArtifacts,
  ownsSessions,
  renameSession,
  sessionDisplayName,
} from '../traces/adkSessions.ts';
import { countGraph, deploymentName, duration } from '../../platform/core/format.ts';
import { formatSessionPromptTitle } from '../../platform/core/sessionTitle.ts';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { keys, useAppNavigate, useParams, useAppDeployments, useCloudStatus, useApp, useHubCapabilitiesVersion } from '../../platform/core/state.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { ADK_TRY_DEFAULT_USER, TryDeployedDialog } from '../deployments/TryDeployedDialog.tsx';
import { buildTraceRuns, buildTurns, canvasLinks, settledEvents } from '../traces/thread.ts';
import { Thread, ThreadLoadingSkeleton } from './Thread.tsx';
import { ReplayNotice, RunErrorMarker } from './Markers.tsx';
import { PlaygroundComposer } from './PlaygroundComposer.tsx';
import { compareEnvPromotion, envTierRoleOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import { canTalkToDeployment, isProdDeployment, rawEnvOf } from '../../platform/fleet/deploymentOptions.ts';
import { PlaygroundHeader } from './PlaygroundHeader.tsx';
import { PlaygroundPanel, ADK_PANEL_ID } from './PlaygroundPanel.tsx';
import { ChangeUserIdDialog, DeleteSessionDialog, RenameSessionDialog, ReplayRerunDialog } from './PlaygroundDialogs.tsx';
import { ArtifactDialog } from './ArtifactDialog.tsx';
import { artifactRefs, type AdkArtifactRef } from './adkArtifacts.ts';
import { Canvas } from './canvas/Canvas.tsx';
import type { ReplayStart } from './canvas/TraceTab.tsx';
import { planReplay } from './replayPlan.ts';
import { replayOffered, useReplayFork } from './useReplayFork.ts';
import type { PlaygroundCanvasTab } from './canvas/canvasTabs.ts';
import { canvasScope, useCanvasTabs } from './useCanvasTabs.ts';
import { ADK_CANVAS_MIN, ADK_CHAT_MIN, useChatWidth } from './useChatWidth.ts';
import { ADK_COLUMN_VAR, ADK_RESERVE_VAR, useColumnMotion } from './useColumnMotion.ts';
import { abandonSessionRun, sessionRunKey } from './sessionRuns.ts';
import { useConversation, type ConversationSource } from './useConversation.ts';
import { PlaygroundSplash } from './PlaygroundSplash.tsx';
import { useStarterPrompts } from './useStarterPrompts.ts';
import { isLiveModelError, liveAgentKey, readLiveAgents, saveLiveAgents, withLiveAgent } from './live/liveAgents.ts';
import { useAdkLiveSession } from './live/useAdkLiveSession.ts';
import { useRuntimeCapabilities } from '../../platform/shared/useRuntimeCapabilities.ts';
import { useDeployedTrace, type DeployedTrace } from './useDeployedTrace.ts';
import { useSessionList } from '../traces/useSessionLists.ts';
import { AdkOAuthContext, useAdkOAuth } from './oauth/useAdkOAuth.ts';
import { archetypesFor, composerAccessories, moduleCanvasTab, parentSessionFromState, setAppHasLocalRepo, playgroundRecordSlots, sampleSessionById, sampleSessions } from '../../archetypes/registry.ts';
import { sessionMenu } from './sessionMenu.ts';
import { SaveToDatasetDialog, suggestCaseIdSlug } from '../../platform/evals/SaveToDatasetDialog.tsx';
import { isEvalSessionId } from '../../platform/evals/evalSession.ts';
import { setLastPlaygroundEnv, setPlaygroundBusy } from '../../platform/playground/playgroundBusy.ts';
import { readStored, writeStored } from '../../platform/storage/webStorage.ts';
import { playgroundOpenSource, setPlaygroundTrackListener, track, type PlaygroundOpenSource, type PlaygroundTrackEvent } from '../../platform/playground/track.ts';

export { playgroundOpenSource, setPlaygroundTrackListener, track, type PlaygroundOpenSource, type PlaygroundTrackEvent };
import {
  ADK_PANEL_TRACE_STATUS_CLOUD,
  ADK_PANEL_TRACE_STATUS_UNAVAILABLE,
  ADK_PANEL_TRACE_STATUS_DELAYED,
  ADK_PANEL_TRACE_STATUS_PROCESSING,
  ADK_EVAL_SESSION_NEW,
  ADK_EVAL_SESSION_READ_ONLY,
  ADK_PLAYGROUND_CURRENT_SESSION,
  ADK_PLAYGROUND_TRY_DEPLOYMENT,
  ADK_PLAYGROUND_VIEW_DEPLOYMENTS,
  ADK_SESSION_EMPTY,
  ADK_TRY_USER_SIGN_IN_HELP,
  adkPanelEventsStatus,
  adkPanelGraphStatus,
  adkPanelTraceStatus,
  adkPlaygroundLocalRuntimeUnsupported,
  ADK_SUBAGENT_PILL,
} from '../../copy.ts';
import { RUNTIME_USER_ID, hubClientId, hubKeys, isRuntimeUnreachable, runtimeReachabilityQuery, staleFor } from '../../hub/index.ts';

/** The canvas' handle and the gutter beside it, in px; the column's limits live in `useAdkChatWidth`. */
const HANDLE = 16;
const GUTTER = 12;
/** Comfortable chat width beside the Session panel, and workspace width beside Canvas, for priority nav collapse. */
const ADK_CHAT_COMFORT = 520;
const ADK_CANVAS_COMFORT_WORKSPACE = ADK_CHAT_MIN + 2 * ACC_PANEL_AIR + ADK_CANVAS_MIN + HANDLE + GUTTER + 24;

/**
 * Playground's space-aware nav collapse threshold: Chat (Priority 1) > Right Panel/Canvas (Priority 2) > Left NavRail
 * (Priority 3). Raises the auto-collapse breakpoint above the shell default when the current rail width + right surface
 * would squeeze the conversation below comfortable width.
 */
export function playgroundNavCollapseBreakpoint({
  navWidth,
  panelOpen,
  canvasOpen,
  panelWidth,
  panelFloat,
}: {
  navWidth: number;
  panelOpen: boolean;
  canvasOpen: boolean;
  panelWidth: number;
  panelFloat: number;
}): number {
  if (panelOpen && canvasOpen) {
    return Math.max(NAV_COLLAPSE_BREAKPOINT_PX, navWidth + ADK_CANVAS_COMFORT_WORKSPACE);
  }
  if (panelOpen) {
    return Math.max(NAV_COLLAPSE_BREAKPOINT_PX, navWidth + panelReserve(panelWidth, panelFloat) + ADK_CHAT_COMFORT);
  }
  return Math.max(NAV_COLLAPSE_BREAKPOINT_PX, navWidth + 680);
}
/** The handle's grab area reaches 6px over the canvas card, so the card's visible edge drags too. */
const HANDLE_REACH = "after:absolute after:inset-y-0 after:left-full after:w-1.5 after:content-['']";

/**
 * The canvas fades in over the column's narrowing (300ms on the
 * enter curve), its handle once the column has mostly moved; leaving, both fade
 * fast so the panel coming back never sits under a half-gone canvas.
 */
const CANVAS_IN = { duration: 0.3, ease: ACC_EASE_ENTER };
const CANVAS_OUT = { duration: 0.15, ease: ACC_EASE_OUT_STRONG };
const HANDLE_IN = { duration: 0.2, delay: 0.3 };
/** The thread fades in on the page timeline's content slot; it's read, so it doesn't rise. */
const THREAD_IN = { duration: 0.3, delay: slotDelay(ACC_SLOT.content), ease: ACC_EASE_ENTER };
/**
 * Geometry from the root's custom properties (`useAdkColumnMotion`): the column's width, and the panel's
 * reservation on the header, the thread's scroll area and the chat box. The thread's text keeps 24px from
 * the edge, and the chat box its 24px inset, whatever the reservation does.
 */
const COLUMN = `var(${ADK_COLUMN_VAR})`;
const RESERVE = `var(${ADK_RESERVE_VAR}, 0px)`;
const COMPOSER_PAD = `max(24px, ${RESERVE})`;
/** The header stops at the panel's edge (`accHeaderReserve`). */
const HEADER_RESERVE = `max(0px, calc(${RESERVE} - ${ACC_PANEL_AIR}px))`;
const THREAD_INSET = 'pl-6 pr-[max(0px,calc(24px_-_var(--adk-reserve,0px)))]';

/** Leaving a deployed chat: the URL's cloud parameters go. */
const LOCAL = { try: null, tryUser: null, env: null };

const prodConfirmKey = (app: string, deploymentId: string) => `acc.playground.prodConfirmed.${app}.${deploymentId}`;

function isProdConfirmed(app: string, deploymentId: string): boolean {
  return readStored(prodConfirmKey(app, deploymentId), 'session') === '1';
}

function markProdConfirmed(app: string, deploymentId: string): void {
  writeStored(prodConfirmKey(app, deploymentId), '1', 'session');
}

/** The Session panel's Trace row for a deployed chat: its turns once telemetry has them, else where the read stands. */
export const deployedPanelStatus = (d: DeployedTrace): string | undefined => {
  if (d.status === 'waiting') return undefined;
  if (d.status === 'delayed') return ADK_PANEL_TRACE_STATUS_DELAYED;
  if (d.status === 'processing') return ADK_PANEL_TRACE_STATUS_PROCESSING;
  const turns = d.tree?.nodes.filter((n) => n.kind === 'turn') ?? [];
  const last = turns[turns.length - 1];
  const ms = last && last.startMs !== null && last.endMs !== null ? last.endMs - last.startMs : null;
  return turns.length && ms !== null ? adkPanelTraceStatus(turns.length, duration(ms)) : undefined;
};
/** Where a session opened from the panel or a picker runs (`adkCanvasScope`). */
const LOCAL_SOURCE = { kind: 'local' };

/**
 * AdkPlaygroundView — the `adk web` Playground: the page header (the agent and
 * session pickers) over the conversation, the chat box at the bottom, and on the right either the floating settings
 * panel (the dev UI's side tabs as sections) or the expanded canvas that
 * inspects the run (Trace, Event, Graph, Events tabs). Talks to the local `adk web`,
 * or to a deployment ("Try it").
 */
export const PlaygroundView: React.FC = () => {
  const app = useApp();
  const [params] = useSearchParams();
  const repo = params.get('repo')?.trim() ?? '';
  // One agent's page. With no agent in the URL, it asks for one (the picker on the page and the get-started commands).
  if (!app) return <PlaygroundPick />;
  return <AdkPlaygroundScoped key={repo ? `${app}\0${repo}` : app} />;
};

/** In the fleet but not served by the local agent server: no local repo to talk to. */
export const isCloudOnlyApp = (o: { appsLoading: boolean; app: string; apps: readonly string[] }): boolean =>
  !o.appsLoading && o.app !== '' && !o.apps.includes(o.app);

const AdkPlaygroundScoped: React.FC = () => {
  const hub = useHubClient();
  const reduceMotion = useReducedMotion();
  const client = useQueryClient();
  const navigate = useAppNavigate();
  const panelFloat = usePanelFloat();
  const compact = useCompact();
  const uiState = useOptionalUiState();
  const navRail = useNavRailWidth();
  const { app, userId, sessionId, update, params, apps, appsLoading } = useParams();
  const cloud = useCloudStatus();
  const { mine: deployments, isLoading: deploymentsPending } = useAppDeployments(app);

  const trackedOpenRef = useRef(false);
  useEffect(() => {
    if (trackedOpenRef.current) return;
    trackedOpenRef.current = true;
    track({ type: 'playground_open', source: playgroundOpenSource(params) });
  }, [params]);

  // Where the conversation runs: the local agent, `?try=<deployment>&tryUser=…`, or `?env=<env>` (non-local).
  const tryId = params.get('try');
  const envParam = params.get('env')?.trim() || '';
  const requestedEnv = !tryId && envParam && envParam.toLowerCase() !== 'local' ? envParam : '';
  const signedInAccount = cloud.data?.account?.trim() || null;
  const remoteHost = cloud.data?.host === 'remote';
  const remoteChatUser = cloud.data?.chatUserId?.trim() || '';
  const source = useMemo<ConversationSource>(() => {
    const find = (id: string) => deployments.find((d) => d.id === id);
    const rawTryUser = params.get('tryUser')?.trim() || '';
    const explicitTryUser = rawTryUser && rawTryUser !== RUNTIME_USER_ID ? rawTryUser : '';
    const effectiveTryUser = remoteHost ? remoteChatUser : (rawTryUser || userId);
    const displayUser = remoteHost ? (signedInAccount || remoteChatUser || null) : (explicitTryUser || signedInAccount);
    if (tryId) {
      const d = find(tryId);
      return {
        kind: 'try',
        deploymentId: tryId,
        deploymentName: d ? deploymentName(d) : tryId,
        userId: effectiveTryUser,
        displayUser,
      };
    }
    if (requestedEnv) {
      const wantKey = envKeyOf(requestedEnv);
      const d = deployments.find((x) => {
        const raw = x.env ?? x.labels?.env ?? (x.stage && x.stage !== 'Build' ? x.stage : '');
        return raw !== '' && (raw.toLowerCase() === requestedEnv.toLowerCase() || envKeyOf(raw) === wantKey);
      });
      return {
        kind: 'try',
        deploymentId: d ? d.id : `${app}-${requestedEnv}`,
        deploymentName: d ? deploymentName(d) : envLabelOf(requestedEnv),
        userId: effectiveTryUser,
        displayUser,
      };
    }
    return { kind: 'local' };
  }, [tryId, requestedEnv, params, userId, deployments, app, signedInAccount, remoteHost, remoteChatUser]);
  const local = source.kind === 'local';
  const repo = params.get('repo')?.trim() || undefined;
  const localRepo = local ? repo : undefined;

  // A cloud-only agent (in the fleet, not served by the local agent server) stays on local state with its
  // "Choose a deployment" banner (`#adk-cloud-choose`) until a deployment is picked or the user sends.
  const cloudOnlyApp = isCloudOnlyApp({ appsLoading, app, apps });
  const localAvailable = !cloudOnlyApp;
  useLayoutEffect(() => {
    setAppHasLocalRepo(app, localAvailable);
  }, [app, localAvailable]);
  const caps = useCapabilities({ params });
  const localSessionsAllowed = local && localAvailable && !caps.isRemote;

  // Resolve environment directly from the selected deployment or the agent's first deployed environment
  const firstEnvQuery = useQuery({
    queryKey: ['adk', 'first-deployed-env', app],
    queryFn: async () => (await firstDeployedEnv(hub, app)) ?? null,
    enabled: !!app && !localSessionsAllowed,
    staleTime: staleFor('detail'),
  });

  const tryDeployment = useMemo(
    () => (source.kind === 'try' ? deployments.find((x) => x.id === source.deploymentId) : undefined),
    [source, deployments],
  );
  const tryResource = tryDeployment ? deploymentScopeResource(tryDeployment, deployments) : undefined;
  const tryEnv = useMemo(() => {
    if (source.kind !== 'try') return undefined;
    return (
      tryDeployment?.env ||
      tryDeployment?.labels?.env ||
      (tryDeployment?.labels?.stage ? tryDeployment.labels.stage.toLowerCase() : undefined) ||
      requestedEnv ||
      firstEnvQuery.data ||
      envFromDeploymentId(app, source.deploymentId)
    );
  }, [source, tryDeployment, requestedEnv, firstEnvQuery.data, app]);

  // Verify deployed runtime reachability so a 502 on `/envs/<env>/runtime/list-apps` surfaces in the banner instead of failing silently.
  const deployedReachability = useQuery({
    ...runtimeReachabilityQuery(hub, runtimeTarget(hub, app, tryEnv, tryResource)),
    enabled: source.kind === 'try' && !!app && !!tryEnv && (!deploymentsPending || !!tryDeployment),
  });
  const deployedUnreachable =
    source.kind === 'try' && deployedReachability.isError && isRuntimeUnreachable(deployedReachability.error);
  const deployedProbeBlocked =
    source.kind === 'try' && (!tryEnv || deployedReachability.isPending || deployedUnreachable);
  const deployedError = deployedUnreachable
    ? cleanHubErrorMessage(deployedReachability.error instanceof Error ? deployedReachability.error.message : String(deployedReachability.error))
    : null;

  // Deployed Playground chats are ephemeral scratchpads; redirect inbound `?session=<id>` links to `/traces`.
  const inboundDeployedSession =
    Boolean(sessionId) &&
    !sampleSessionById(sessionId) &&
    (source.kind === 'try' || (!appsLoading && (!localAvailable || caps.isRemote)));
  const redirectEnv = useMemo(() => {
    if (tryEnv) return tryEnv;
    if (firstEnvQuery.data) return firstEnvQuery.data;
    if (source.kind === 'try') return envFromDeploymentId(app, source.deploymentId);
    return deployments[0] ? (deployments[0].labels?.env || envFromDeploymentId(app, deployments[0].id)) : undefined;
  }, [tryEnv, firstEnvQuery.data, source, app, deployments]);
  useEffect(() => {
    if (!inboundDeployedSession || deploymentsPending || firstEnvQuery.isLoading) return;
    navigate(
      ROUTES.DEV_TOOLS_ADK_TRACES,
      { app, session: sessionId, ...(redirectEnv ? { env: redirectEnv } : {}) },
      { replace: true },
    );
  }, [inboundDeployedSession, deploymentsPending, firstEnvQuery.isLoading, navigate, app, sessionId, redirectEnv]);

  const deployedEnv = useMemo(() => {
    if (source.kind === 'local') return null;
    const d = deployments.find((x) => x.id === source.deploymentId);
    const envId = d?.env || tryEnv || 'prod';
    const tier = envTierRoleOf({ env: envId, tier: d?.tier, stage: d?.stage }) ?? 'dev';
    return {
      id: envId,
      tier,
      gcpProjectId: d?.project || '',
      region: d?.region || '',
      target: d?.target || 'cloud_run',
      revision: null,
      state: d?.state === 'failed' ? ('failed' as const) : d?.state === 'updating' ? ('updating' as const) : ('ready' as const),
      deploymentId: d?.id,
    };
  }, [source, deployments, tryEnv]);
  const { runtimeInfo, pendingExhausted, sessionTrace, eventTrace, localTraces, localRuntimeSupported, language, infoPending } = useRuntimeCapabilities(app, tryEnv, localRepo);
  const localRuntimeBlocked = localSessionsAllowed && !localRuntimeSupported;
  const chatUnavailable = useQuery({
    queryKey: localRepo ? ['adk', 'chat-unavailable', app, localRepo] : ['adk', 'chat-unavailable', app],
    queryFn: () => isChatUnavailable(hub, app, localRepo),
    enabled: !!app && local && !infoPending && localRuntimeSupported,
    staleTime: staleFor('detail'),
  });

  // The right side: the settings panel, or the canvas in its spot. The canvas' tabs belong to the session, and its
  // Trace and Event tabs stay on one turn through `links` (kept current below, once the turns exist).
  const links = useRef(canvasLinks([], []));
  // A module's sample session the agent opens on (`playground.samples`), when no local session is picked.
  const openingSample = !localSessionsAllowed || !localRuntimeSupported || sessionId ? undefined : sampleSessions().find((s) => s.opensFor?.(app))?.id;
  const effectiveSessionId = openingSample ?? sessionId;
  // An eval trial's session (`?session=eval~<run>:<trajectory>`), drawn from its run bundle: read only.
  const evalSession = localSessionsAllowed && isEvalSessionId(effectiveSessionId);

  useEffect(() => {
    if (openingSample && localSessionsAllowed) update({ session: openingSample });
  }, [openingSample, localSessionsAllowed, update]);

  const [streaming, setStreaming] = useState(true);
  const onSessionCreated = useCallback(
    (id: string) => {
      if (localSessionsAllowed) update({ session: id });
    },
    [localSessionsAllowed, update],
  );
  const conversation = useConversation({
    app,
    userId,
    sessionId: effectiveSessionId,
    source,
    envId: tryEnv,
    resource: tryResource,
    repo: localRepo,
    streaming,
    persistSessions: localSessionsAllowed && localRuntimeSupported,
    onSessionCreated,
  });
  const { session, events, running } = conversation;
  // A tool's sign-in (`adk_request_credential`): the consent popup opens and the call is answered as adk web does it.
  const oauthUser = source.kind === 'local' ? userId : source.userId;
  const oauth = useAdkOAuth({
    events,
    running,
    respond: conversation.respond,
    finalize: (body) => finalizeAgentIdentity(hub, app, oauthUser, body, tryEnv, localRepo),
    enabled: !!session && !sampleSessionById(session.id) && !isEvalSessionId(session.id),
  });
  const sourceKey =
    source.kind === 'local'
      ? (localRepo ? `local:${localRepo}` : 'local')
      : `${source.kind}:${tryEnv ?? source.deploymentId}:${source.userId}`;
  const activeSessionId = localSessionsAllowed ? effectiveSessionId : (session?.id ?? '');
  // Cross-surface capability highlight (Thread <-> Graph, harness agents only); resets on app, source, or session switch.
  const highlightScope = `${app}|${sourceKey}|${activeSessionId}`;
  const [highlightState, setHighlightState] = useState<{ scope: string; id: string | null }>({
    scope: highlightScope,
    id: null,
  });
  const highlightedCapability = highlightState.scope === highlightScope ? highlightState.id : null;
  const toggleHighlightedCapability = useCallback(
    (id: string | null) => {
      setHighlightState((prev) => {
        const current = prev.scope === highlightScope ? prev.id : null;
        return { scope: highlightScope, id: id === null || current === id ? null : id };
      });
    },
    [highlightScope],
  );
  const setHighlightedCapability = useCallback(
    (id: string | null) => {
      setHighlightState({ scope: highlightScope, id });
    },
    [highlightScope],
  );
  const canvas = useCanvasTabs(canvasScope(source, app, activeSessionId, localRepo), links);
  const { adopt } = canvas;
  const prevAdoptedRef = useRef<{ sourceKey: string; id: string }>({ sourceKey, id: '' });
  useEffect(() => {
    const id = session?.id ?? '';
    if (prevAdoptedRef.current.sourceKey !== sourceKey) {
      prevAdoptedRef.current = { sourceKey, id: '' };
    }
    if (id && id !== prevAdoptedRef.current.id) {
      prevAdoptedRef.current = { sourceKey, id };
      adopt(canvasScope(source, app, id, localRepo), canvasScope(source, app, '', localRepo));
    } else if (!id) {
      prevAdoptedRef.current = { sourceKey, id: '' };
    }
  }, [session?.id, adopt, source, sourceKey, app, localRepo]);

  const liveUser = source.kind === 'local' ? userId : source.userId;
  const live = useAdkLiveSession({
    app,
    userId: liveUser,
    envId: tryEnv,
    repo: localRepo,
    sessionId: activeSessionId,
    ensureSession: conversation.ensureSession,
    onEvent: conversation.ingest,
    onEnd: () => {
      if (localSessionsAllowed) {
        // Settle on the stored local session, as a turn does; deployed traces come from telemetry.
        void conversation.refresh();
        void client.invalidateQueries({ queryKey: keys.sessions(app, liveUser, localRepo) });
      }
      void client.invalidateQueries({ queryKey: ['adk', 'trace', app] });
    },
  });
  const recordRevision = playgroundRecordSlots()[0]?.useRevision?.();
  const turns = useMemo(() => {
    void recordRevision;
    return buildTurns(events, running, app, tryEnv);
  }, [events, running, app, tryEnv, recordRevision]);

  // An agent on a Live model only answers over a live session: learned per environment from the runtime's refusal of
  // a turn, kept once learned (starting the session clears that refusal), and forgotten when a live session says the
  // model has no Live support.
  const liveKey = liveAgentKey(app, tryEnv);
  const [liveAgents, setLiveAgents] = useState(readLiveAgents);
  const liveRefused = isLiveModelError(conversation.error);
  const learned = withLiveAgent(liveAgents, liveKey, liveRefused || (!live.notLive && liveAgents.has(liveKey)));
  if (app && learned !== liveAgents) setLiveAgents(learned);
  useEffect(() => saveLiveAgents(liveAgents), [liveAgents]);
  const liveModel = liveRefused || liveAgents.has(liveKey);
  // Live chat is disabled only on targets whose hub capability explicitly declares `live_streaming: false`.
  useHubCapabilitiesVersion();
  const liveUnsupported = liveModel && !!deployedEnv && getTargetCapability(deployedEnv.target)?.live_streaming === false;
  const liveAgent = liveModel && !liveUnsupported;
  // The turn the runtime refused goes again as the first live turn.
  const refusedText = liveRefused ? [...turns].reverse().find((t) => t.user)?.user?.text : undefined;
  const ready = !conversation.loading && (!!conversation.loadError || (session?.id ?? '') === activeSessionId);
  const settled = useMemo(() => settledEvents(events), [events]);
  useLayoutEffect(() => {
    links.current = canvasLinks(turns, settled);
  }, [turns, settled]);

  // Server data for the header and the panel (session list is local-runtime only).
  // Defer per-session title reads until the session picker opens (or a subagent parent breadcrumb needs one),
  // and never re-fetch the active session whose title is already computed from `conversation`.
  const [sessionPickerOpen, setSessionPickerOpen] = useState(false);
  const firstPrompt = useMemo(() => turns.find((t) => t.user)?.user?.text, [turns]);
  const firstPromptTitle = useMemo(() => formatSessionPromptTitle(firstPrompt), [firstPrompt]);
  const activeSessionTitle = session
    ? (sessionDisplayName(session) ?? firstPromptTitle)
    : undefined;
  const knownSessionTitles = useMemo(
    () => (session && activeSessionTitle !== undefined ? new Map([[session.id, activeSessionTitle]]) : undefined),
    [session, activeSessionTitle],
  );
  const skipTitleIds = useMemo(
    () => (activeSessionId ? new Set([activeSessionId]) : undefined),
    [activeSessionId],
  );
  const liveSubagentParent = useMemo(() => parentSessionFromState(conversation.state), [conversation.state]);
  const priorityTitleIds = useMemo(
    () => (liveSubagentParent ? [liveSubagentParent.sessionId] : undefined),
    [liveSubagentParent],
  );
  const sessionList = useSessionList(app, userId, {
    enabled: localSessionsAllowed && !infoPending && localRuntimeSupported && !appsLoading,
    repo: localRepo,
    resolveTitles: sessionPickerOpen,
    knownTitles: knownSessionTitles,
    skipSessionIds: skipTitleIds,
    prioritySessionIds: priorityTitleIds,
  });
  const graph = useQuery({
    queryKey: tryResource
      ? [...hubKeys.agentGraph(app, tryEnv, localRepo), tryResource]
      : hubKeys.agentGraph(app, tryEnv, localRepo),
    queryFn: () => (tryResource ? buildGraph(hub, app, tryEnv, localRepo, tryResource) : buildGraph(hub, app, tryEnv, localRepo)),
    enabled: !!app && !deployedProbeBlocked,
    staleTime: staleFor('detail'),
  });
  const trace = useQuery({
    queryKey: tryEnv
      ? ['adk', 'trace', app, session?.id ?? null, tryEnv]
      : localRepo
        ? ['adk', 'trace', app, session?.id ?? null, localRepo]
        : ['adk', 'trace', app, session?.id ?? null],
    queryFn: () => getSessionTrace(hub, app, session!.id, tryEnv, localRepo),
    enabled: !!session && sessionTrace && !running,
    staleTime: staleFor('activity'),
  });
  const feedState = useActivityFeedState();
  const refreshedColdRuntime = useRef<string | null>(null);
  const hubInfoKey = hubKeys.info(hubClientId(hub));
  useEffect(() => {
    // When live SSE is connected, the hub pushes `info` invalidation as soon as a runtime boots or settles.
    if (feedState === 'live') return;
    // Re-read `/api/v1/info` once after an unstarted runtime answers (including an agent absent from
    // the initial `/info` snapshot before switching, or a slow deployed probe past its polling budget)
    // so `routes[]` replace the placeholder.
    const hubInfoLoaded = client.getQueryState(hubInfoKey)?.status === 'success';
    if ((!hubInfoLoaded && !runtimeInfo) || !localRuntimeSupported || runtimeInfo?.reachable || (runtimeInfo?.pending && !pendingExhausted) || (!session && !graph.isSuccess)) return;
    const key = `${app}|${tryEnv ?? ''}|${localRepo ?? ''}`;
    if (refreshedColdRuntime.current === key) return;
    refreshedColdRuntime.current = key;
    void client.invalidateQueries({ queryKey: hubInfoKey });
  }, [feedState, source.kind, localRuntimeSupported, runtimeInfo, pendingExhausted, session, graph.isSuccess, app, tryEnv, localRepo, client, hubInfoKey]);
  const artifacts = useQuery({
    queryKey: localRepo
      ? ['adk', 'artifacts', app, userId, session?.id ?? null, localRepo]
      : ['adk', 'artifacts', app, userId, session?.id ?? null],
    queryFn: () => listArtifacts(hub, app, userId, session!.id, undefined, localRepo),
    enabled: !!session && localSessionsAllowed && localRuntimeSupported && !running,
  });
  // Each saved version stays reachable: a name saved twice (two images as `image.jpg`) lists both.
  const artifactList = useMemo(() => artifactRefs(artifacts.data ?? [], events), [artifacts.data, events]);
  const runs = useMemo(() => buildTraceRuns(trace.data ?? []), [trace.data]);
  // Try it: the trace comes from the agent's telemetry by session id, never a live `/debug/trace`.
  const deployedTrace = useDeployedTrace({
    app,
    sessionId: session?.id ?? null,
    envId: tryEnv,
    events: settled,
    running,
    sendFailed: conversation.sendFailed,
    runError: conversation.error,
    enabled: source.kind === 'try',
  });
  const openInTraces = useCallback(() => {
    if (!session) return;
    navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app, session: session.id, ...(tryEnv ? { env: tryEnv } : {}) });
  }, [navigate, app, session, tryEnv]);
  const runMs = useMemo(() => {
    if (runs.length > 0) {
      return new Map(runs.flatMap((r) => (r.invocationId ? [[r.invocationId, r.totalMs] as const] : [])));
    }
    if (source.kind !== 'try' || !deployedTrace.tree) return new Map<string, number>();
    const map = new Map<string, number>();
    const traceTurns = deployedTrace.tree.nodes.filter((n) => n.kind === 'turn');
    for (let i = 0; i < traceTurns.length; i++) {
      const node = traceTurns[i];
      if (node.startMs === null || node.endMs === null || node.endMs < node.startMs) continue;
      const invId = node.invocationId ?? turns[i]?.invocationId;
      if (invId) map.set(invId, node.endMs - node.startMs);
    }
    return map;
  }, [runs, source.kind, deployedTrace.tree, turns]);
  // What the Event tab shows: the event the user inspected, else the turn of the run Graph and Trace show (the one
  // picked, else the latest), so a run picked or shown in one tab is the run in the others.
  const shownEventId = useMemo(() => {
    if (canvas.eventId) return canvas.eventId;
    const run = canvas.invocationId ?? runs.at(-1)?.invocationId ?? [...turns].reverse().find((t) => t.invocationId)?.invocationId;
    return run ? (canvasLinks(turns, settled).eventOf(run) ?? null) : null;
  }, [canvas.eventId, canvas.invocationId, runs, turns, settled]);
  const graphCounts = graph.data ? countGraph(graph.data.root_agent) : null;
  const rootAgent = graph.data?.root_agent.name;

  // The page's entrance: until it has settled, a panel that mounts enters on its timeline (otherwise the panel
  // landed at full opacity ~180ms before the chat box and starters began to enter).
  const [pageEntering, setPageEntering] = useState(!reduceMotion);
  useEffect(() => {
    if (!pageEntering) return;
    const timer = window.setTimeout(() => setPageEntering(false), ACC_ENTRANCE_MS);
    return () => window.clearTimeout(timer);
  }, [pageEntering]);
  // A phone opens on the conversation; the panel would cover it.
  const [panelOpen, setPanelOpen] = useState(!compact);
  const [panelSlide, setPanelSlide] = useState(true);
  const panelWidth = usePanelWidth();
  // Auto-hide the Session panel when the host cannot fit 320px beside 360px of chat without mutating `panelOpen`.
  const panelDisclosure = usePanelDisclosure(panelWidth.fits, panelOpen, setPanelOpen, {
    measured: panelWidth.hostWidth > 0,
  });
  // Another session brings its own tabs: the canvas and the panel trade places by fading, never sliding.
  const [prevSession, setPrevSession] = useState(activeSessionId);
  if (prevSession !== activeSessionId) {
    setPrevSession(activeSessionId);
    setPanelSlide(false);
  }

  // The canvas takes the panel's spot: the panel fades where it stands, it doesn't slide away.
  const toCanvas = useCallback(
    <A extends unknown[]>(show: (...args: A) => void) =>
      (...args: A) => {
        setPanelSlide(false);
        setPanelOpen(true);
        show(...args);
      },
    [setPanelSlide, setPanelOpen],
  );
  const openTab = useMemo(() => toCanvas(canvas.open), [toCanvas, canvas.open]);
  const urlTab = params.get('tab');
  useEffect(() => {
    if (urlTab && (urlTab === 'graph' || urlTab === 'trace' || urlTab === 'event' || urlTab === 'events' || !!moduleCanvasTab(urlTab))) {
      openTab(urlTab as PlaygroundCanvasTab);
    }
  }, [urlTab, openTab]);
  // Markers and the Event icon open an event on its default view; a message opens it on Request or Response.
  const inspect = useMemo(() => toCanvas(canvas.inspectEvent), [toCanvas, canvas.inspectEvent]);
  const viewTrace = useMemo(() => toCanvas(canvas.viewRun), [toCanvas, canvas.viewRun]);
  const { viewRun } = canvas;
  const viewGraph = useMemo(() => toCanvas((invocationId: string) => viewRun(invocationId, 'graph')), [toCanvas, viewRun]);
  // A ✕ on the panel or the canvas closes the right side; the header's toggle brings back the one that was there.
  const closeSide = () => {
    setPanelSlide(true);
    panelDisclosure.hide();
  };

  // The chat box.
  const [draft, setDraft] = useState('');
  // ACC does not follow a local repo's switch while a draft or active turn is here.
  const busy = draft.trim() !== '' || running || live.status !== 'idle';
  useEffect(() => {
    setPlaygroundBusy(busy);
    return () => setPlaygroundBusy(false);
  }, [busy]);
  useEffect(() => {
    if (!app) return;
    if (source.kind === 'try') {
      if (tryEnv) setLastPlaygroundEnv(app, tryEnv);
    } else if (localAvailable) {
      setLastPlaygroundEnv(app, 'local');
    }
  }, [app, source.kind, tryEnv, localAvailable]);
  const composerRef = useRef<{ focus: () => void }>(null);
  const [pendingProdPick, setPendingProdPick] = useState<{ deployment: Deployment; locked: boolean } | null>(null);
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const pendingSend = useRef<{ text: string; files: File[] } | null>(null);
  const usableDeployments = useMemo(() => deployments.filter(canTalkToDeployment), [deployments]);
  const safeCloudDeployment = useMemo(() => {
    const nonProd = usableDeployments.filter((d) => !isProdDeployment(d));
    if (nonProd.length === 0) return undefined;
    return [...nonProd].sort((a, b) =>
      compareEnvPromotion(
        { env: rawEnvOf(a), tier: a.tier, stage: a.stage, order: a.order },
        { env: rawEnvOf(b), tier: b.tier, stage: b.stage, order: b.order },
      ),
    )[0];
  }, [usableDeployments]);
  const fallbackProdDeployment = useMemo(
    () => usableDeployments.find((d) => isProdDeployment(d)) ?? usableDeployments[0],
    [usableDeployments],
  );
  const remoteSignInRequired =
    source.kind === 'try' && cloud.data?.host === 'remote' && !cloud.isPending && !cloud.data?.chatUserId;
  useEffect(() => {
    if (!(cloudOnlyApp || caps.isRemote) || !local || deploymentsPending || inboundDeployedSession) return;
    if (!safeCloudDeployment) return;
    const remoteUser = cloud.data?.host === 'remote' ? (cloud.data.chatUserId ?? '') : '';
    update({
      ...LOCAL,
      try: safeCloudDeployment.id,
      ...(remoteUser ? { tryUser: remoteUser } : {}),
      session: null,
      view: null,
    });
  }, [
    cloudOnlyApp,
    caps.isRemote,
    local,
    deploymentsPending,
    inboundDeployedSession,
    safeCloudDeployment,
    cloud.data?.host,
    cloud.data?.chatUserId,
    update,
  ]);

  const send = (text: string, files: File[] = []) => {
    if (deployedUnreachable || remoteSignInRequired) return;
    if (!text.trim() && files.length === 0) return;
    // A fork still being created is not this message's chat.
    replay.cancel();
    if ((cloudOnlyApp || caps.isRemote) && local) {
      if (!deploymentsPending && usableDeployments.length === 0) return;
      if (fallbackProdDeployment) {
        pendingSend.current = { text: text.trim(), files };
        setPendingProdPick({ deployment: fallbackProdDeployment, locked: usableDeployments.length <= 1 });
      }
      return;
    }
    setDraft('');
    canvas.followLatest();
    if (liveAgent) void live.sendText(text.trim());
    else void conversation.send(text.trim(), files);
  };
  const conversationSend = conversation.send;
  const { followLatest } = canvas;
  useEffect(() => {
    const pending = pendingSend.current;
    if (!pending || source.kind !== 'try') return;
    pendingSend.current = null;
    followLatest();
    void conversationSend(pending.text, pending.files);
  }, [source.kind, conversationSend, followLatest]);

  // "Replay from here": the fork (or re-run) lives in `useReplayFork`; leaving the chat ends it.
  const replay = useReplayFork(app, userId, conversation, localRepo);
  const stopRun = () => {
    replay.cancel(true);
    conversation.stop();
  };

  // Moving between agents and sessions. Each session keeps its canvas tabs and what they
  // inspect (`useAdkCanvasTabs`), so coming back reopens them; a new session starts on the panel.
  const leaveAgent = (keepReplay = false) => {
    if (!keepReplay) replay.cancel();
    live.abandon();
    conversation.reset();
    canvas.forgetDrafts();
  };

  // Header menus and dialogs.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [saveDatasetOpen, setSaveDatasetOpen] = useState(false);
  // The artifact open in its dialog, kept with its session so switching sessions closes it.
  const [openArtifact, setOpenArtifact] = useState<({ sessionId: string } & AdkArtifactRef) | null>(null);

  // A name the session was given (`adk web`'s rename) comes before its first message.
  const sessionLabel =
    sampleSessionById(sessionId)?.title ??
    sessionDisplayName(session) ??
    (firstPromptTitle || undefined) ??
    (session ? ADK_SESSION_EMPTY : ADK_PLAYGROUND_CURRENT_SESSION);
  const showStarters = events.length === 0 && !conversation.loading && !draft.trim();

  const panel = (
    <PlaygroundPanel
      app={app}
      envId={tryEnv}
      probeEnabled={!deployedProbeBlocked}
      onClose={closeSide}
      // Each value sits on its row's line; a row with nothing to say yet (no runs, no events) shows only its title.
      entries={{
        trace: source.kind === 'try'
          ? deployedPanelStatus(deployedTrace)
          : !sessionTrace
            ? (local ? ADK_PANEL_TRACE_STATUS_UNAVAILABLE : ADK_PANEL_TRACE_STATUS_CLOUD)
            : runs.length
              ? adkPanelTraceStatus(runs.length, duration(runs[runs.length - 1].totalMs))
              : undefined,
        graph: graphCounts ? adkPanelGraphStatus(graphCounts.agents, graphCounts.tools) : undefined,
        events: settled.length ? adkPanelEventsStatus(settled.length) : undefined,
      }}
      onOpenTab={openTab}
      session={session}
      userId={source.kind === 'local' ? userId : source.userId}
      onUserChange={(next) => {
        leaveAgent();
        update({ userId: next, session: null });
      }}
      streaming={streaming}
      onStreamingChange={setStreaming}
      state={conversation.state}
      artifacts={artifactList}
      onOpenArtifact={(ref) => session && setOpenArtifact({ sessionId: session.id, ...ref })}
    />
  );

  const sessionTitles = useMemo(
    () => new Map((sessionList ?? []).map((s) => [s.id, s.title])),
    [sessionList],
  );

  // A session switch is a view switch (`useAdkSessionFade`): the outgoing view fades out exactly as it was (its
  // thread, title, new-session heading and starters, and its panel when the page changes), while the next session
  // loads behind it. A new session's start and a session, or a session that opens on the other surface on the
  // right, are two different views: the right side keeps the outgoing view's surface and geometry (`fade.side`) until
  // everything has faded, then takes the incoming one's at once. It never slides, and the column never morphs.
  const liveSide: Side = !panelOpen ? 'none' : canvas.active !== null ? 'canvas' : 'panel';
  const fade = useSessionFade({
    sessionId: activeSessionId,
    shownId: session?.id ?? '',
    ready,
    content: { turns, events, state: conversation.state, label: sessionLabel, app, starters: showStarters, panel },
    view: { kind: activeSessionId ? 'session' : 'new', side: liveSide },
    firstIn: THREAD_IN,
    reduceMotion: !!reduceMotion,
  });
  const shown = fade.content;
  const sessionLoading = Boolean(activeSessionId) && !ready && (fade.phase !== 'out' || fade.waiting);
  const { prompts: starters } = useStarterPrompts(shown.app);
  const showSplash =
    shown.events.length === 0 &&
    !sessionLoading &&
    !conversation.loadError &&
    !conversation.error &&
    !live.error &&
    !deployedUnreachable &&
    !(local && chatUnavailable.data === true) &&
    !localRuntimeBlocked;
  const side = fade.side;
  const showCanvas = side === 'canvas' && !fade.viewOut && canvas.active !== null;
  const panelShown = side === 'panel' && panelDisclosure.shown;
  const layoutCanvas = side === 'canvas';

  // Workspace width, to size the conversation column beside the canvas. The root is state, not a ref, so everything
  // that watches it (this observer, the column's custom properties) follows the element it attaches to.
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [rootWidth, setRootWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  // Measured as it attaches (a commit-phase update, flushed before paint), then on every resize.
  const attachRoot = useCallback((el: HTMLDivElement | null) => {
    setRootEl(el);
    if (el) setRootWidth(el.getBoundingClientRect().width);
  }, []);
  useLayoutEffect(() => {
    if (!rootEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setRootWidth(entry.contentRect.width));
    ro.observe(rootEl);
    return () => ro.disconnect();
  }, [rootEl]);
  // The column beside the canvas (`useAdkChatWidth`); the canvas' handle sets it.
  const chat = useChatWidth(rootWidth, HANDLE + GUTTER);
  // Too narrow for the conversation beside a right-hand surface: the canvas and the settings panel open
  // over it as a sheet, and the column keeps its full width (never under 360px). The composer sits inside the column's
  // side air, so the column needs 2 × air more than its minimum (about 1090 px of window with the nav open).
  const canvasSheet = rootWidth > 0 && rootWidth < ADK_CHAT_MIN + 2 * ACC_PANEL_AIR + ADK_CANVAS_MIN + HANDLE + GUTTER;
  const panelOverlay = compact || !panelWidth.fits;
  const reserve = panelShown && !panelOverlay ? panelReserve(panelWidth.width, panelFloat) : 0;

  // Priority 1 (Chat) > Priority 2 (Right Panel/Canvas) > Priority 3 (Left NavRail).
  // Cap at NAV_RAIL_DEFAULT_WIDTH so widening the rail by hand never triggers an unexpected auto-collapse on release,
  // while narrowing the rail below 240px rewards the user with a lower collapse threshold.
  const desiredBp = playgroundNavCollapseBreakpoint({
    navWidth: Math.min(navRail.width, NAV_RAIL_DEFAULT_WIDTH),
    panelOpen,
    canvasOpen: canvas.active !== null,
    panelWidth: panelWidth.width,
    panelFloat,
  });
  const setNavCollapseBreakpoint = uiState?.setNavCollapseBreakpoint;
  useEffect(() => {
    if (!setNavCollapseBreakpoint || navRail.dragging) return;
    setNavCollapseBreakpoint(desiredBp);
  }, [setNavCollapseBreakpoint, desiredBp, navRail.dragging]);
  useEffect(() => {
    if (!setNavCollapseBreakpoint) return;
    return () => setNavCollapseBreakpoint(NAV_COLLAPSE_BREAKPOINT_PX);
  }, [setNavCollapseBreakpoint]);
  const chatWidth = chat.width;
  const canvasWidth = Math.max(0, rootWidth - chatWidth - HANDLE);
  const resize = { value: chatWidth, min: chat.min, max: chat.max, onChange: chat.setWidth };
  useColumnMotion({
    rootWidth,
    chatWidth,
    showCanvas: layoutCanvas && !canvasSheet,
    reserve,
    panelResizing: panelWidth.resizing,
    canvasResizing: dragging,
    layoutKey: fade.layoutKey,
    reduceMotion: !!reduceMotion,
    root: rootEl,
  });

  // The view a switch opens, so everything that leaves starts leaving on the click: a new session starts on the
  // panel, and a session reopens its canvas when its tabs were left showing.
  const nextView = (agent: string, id: string, hideSide = false): SessionView => ({
    kind: id ? 'session' : 'new',
    side: hideSide || !panelOpen ? 'none' : id && canvas.opensOnCanvas(canvasScope(LOCAL_SOURCE, agent, id, localRepo)) ? 'canvas' : 'panel',
  });
  // Session switches fade from the click (`useAdkSessionFade` `begin`); the reset and URL update follow.
  const newSession = (agent: string = app, then?: () => void, hideSide = false) => {
    // From the click, not when the fade ends: a run that ends in between must not send the next prompt.
    if (!then) replay.cancel();
    fade.begin(() => {
      leaveAgent(!!then);
      if (agent === app && source.kind === 'try') {
        update({ session: null, view: null });
      } else {
        update({ ...LOCAL, session: null, view: null });
      }
      if (hideSide) closeSide();
      then?.();
    }, nextView(agent, '', hideSide));
  };
  const [rerunAsk, setRerunAsk] = useState<ReplayStart | null>(null);
  // A URL-driven source switch (local ↔ `?try=`/`?env=`, or between deployments) closes stale overlays and cancels replay.
  const [lastSourceKey, setLastSourceKey] = useState(sourceKey);
  if (lastSourceKey !== sourceKey) {
    setLastSourceKey(sourceKey);
    setPendingProdPick(null);
    setUserDialogOpen(false);
    setDeleteOpen(false);
    setRenameOpen(false);
    setSaveDatasetOpen(false);
    setOpenArtifact(null);
    setRerunAsk(null);
  }
  const replayCancel = replay.cancel;
  useEffect(() => {
    if (source.kind === 'local') pendingSend.current = null;
    return () => replayCancel();
  }, [sourceKey, source.kind, replayCancel]);
  const startReplay = ({ invocationId, prompt }: ReplayStart, rerun = false) => {
    const events = settled;
    const state = conversation.state;
    const ticket = replay.reserve();
    // On a phone the canvas is a sheet over the chat: the new chat opens with the side closed.
    newSession(app, () => void replay.start({ events, state, invocationId, prompt, rerun }, ticket).then(() => requestAnimationFrame(() => composerRef.current?.focus())), compact);
  };
  const replayFrom = (request: ReplayStart) => {
    // An agent with its own session store cannot copy the turns before the step: asking first, since tools may run again.
    if (ownsSessions(app) && planReplay(settled, request.invocationId).history.length) setRerunAsk(request);
    else startReplay(request);
  };
  const openSession = (agent: string, id: string, options?: { push?: boolean }) => {
    if (agent === app && id === sessionId) return;
    replay.cancel();
    fade.begin(() => {
      if (agent !== app) leaveAgent();
      update({ ...LOCAL, session: id, view: null }, options);
    }, nextView(agent, id));
  };
  const renameCurrent = async (name: string) => {
    if (!session) return;
    await renameSession(hub, app, userId, session, name, undefined, localRepo);
    await conversation.refresh();
    void client.invalidateQueries({ queryKey: ['adk', 'session', app, userId, session.id] });
    void client.invalidateQueries({ queryKey: keys.sessions(app, userId, localRepo) });
  };
  const removeSession = async (agent: string, id: string) => {
    abandonSessionRun(client, sessionRunKey(localRepo ? `local:${localRepo}` : 'local', agent, userId, id));
    await deleteSession(hub, agent, userId, id, undefined, localRepo).catch(() => {});
    canvas.forget(canvasScope(source, agent, id, localRepo));
    void client.invalidateQueries({ queryKey: keys.sessions(agent, userId, localRepo) });
    if (agent === app && id === sessionId) newSession(agent);
  };

  // Controls archetype modules add to the chat box's trailing row (the harness's Permissions button); each one
  // decides for itself whether it shows for this app.
  const accessories = composerAccessories().map(({ id, Component }) => (
    <Component key={id} app={shown.app} envId={tryEnv} probeEnabled={!deployedProbeBlocked} />
  ));
  const compactOwner = archetypesFor(app, undefined, tryEnv).modules.find(
    (m) => m.playground?.canCompactSession?.(app, tryEnv) && m.playground.compactSession,
  );
  const handleCompact = useCallback(async () => {
    if (!session || !compactOwner?.playground?.compactSession) return;
    await compactOwner.playground.compactSession(hub, app, session.id, userId, tryEnv).catch(() => {});
    await conversation.refresh();
    void client.invalidateQueries({ queryKey: ['adk', 'session', app, userId, session.id] });
    void client.invalidateQueries({ queryKey: keys.sessions(app, userId, localRepo) });
  }, [hub, app, session, userId, tryEnv, localRepo, compactOwner, conversation, client]);

  const canResolvePause = playgroundRecordSlots().some(
    (slot) => slot.resolvePause && (slot.canResolvePause?.(shown.app, tryEnv) ?? true),
  );

  const handleResolvePause = useCallback(
    async (callId: string, decision: 'approve' | 'deny') => {
      const targetId = session?.id ?? sessionId;
      if (!targetId) {
        for (const slot of playgroundRecordSlots()) slot.clearPauseResolved?.(callId);
        return;
      }
      const runUser = source.kind === 'local' ? userId : source.userId;
      try {
        if (session) {
          await conversation.streamResume(async ({ onEvent, signal, streaming: streamTokens }) => {
            for (const slot of playgroundRecordSlots()) {
              if (slot.resolvePause) {
                await slot.resolvePause(hub, app, targetId, callId, decision, runUser, tryEnv, {
                  onEvent,
                  signal,
                  streaming: streamTokens,
                });
              }
            }
          });
          return;
        }
        for (const slot of playgroundRecordSlots()) {
          if (slot.resolvePause) await slot.resolvePause(hub, app, targetId, callId, decision, runUser, tryEnv);
        }
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        throw new Error(cleanHubErrorMessage(raw) || raw, { cause: err });
      }
      if (localSessionsAllowed) {
        await conversation.refresh();
        void client.invalidateQueries({ queryKey: ['adk', 'session', app, runUser, targetId] });
        void client.invalidateQueries({ queryKey: keys.sessions(app, runUser, localRepo) });
      }
    },
    [hub, app, session, sessionId, source, userId, tryEnv, localRepo, localSessionsAllowed, conversation, client],
  );

  const moreItems = sessionMenu({
    app,
    session,
    events,
    local: localSessionsAllowed,
    onDelete: () => setDeleteOpen(true),
    onRename: () => setRenameOpen(true),
    canRename: localSessionsAllowed && !!session && canRenameSession(app, session.id),
    onSaveToDataset: caps.canWrite && !caps.isRemote && Boolean(hub.addEvalDatasetCase) ? () => setSaveDatasetOpen(true) : undefined,
    canSaveToDataset: localSessionsAllowed && caps.canWrite && !caps.isRemote && turns.length > 0 && Boolean(hub.addEvalDatasetCase),
    onCompact: localSessionsAllowed && compactOwner ? () => void handleCompact() : undefined,
  });
  const canDeploy = caps.canWriteCloud;
  const deploy = canDeploy ? () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { deploy: '1' }) : undefined;

  const leaveTry = useCallback(() => update({ ...LOCAL, session: null }), [update]);
  const switchToDeployment = (id: string) => {
    const target = deployments.find((d) => d.id === id);
    if (target && isProdDeployment(target) && !isProdConfirmed(app, target.id)) {
      setPendingProdPick({ deployment: target, locked: true });
      return;
    }
    leaveAgent();
    const explicitTryUser = params.get('tryUser')?.trim() || '';
    const nextTryUser = cloud.data?.host === 'remote' ? (cloud.data.chatUserId ?? '') : explicitTryUser;
    update({
      ...LOCAL,
      try: id,
      ...(nextTryUser ? { tryUser: nextTryUser } : {}),
      session: null,
      view: null,
    });
  };
  const switchDisabled = running || live.status !== 'idle';
  const preferredUnsupportedDeployment = safeCloudDeployment ?? usableDeployments[0];

  // Spawned subagent session: register in the top-bar breadcrumb instead of drawing a second bar.
  const subagentParent = useMemo(() => parentSessionFromState(shown.state), [shown.state]);
  const subagentParentTitle = subagentParent ? sessionTitles.get(subagentParent.sessionId) : undefined;
  useBreadcrumbSubview(
    subagentParent
      ? {
          label: subagentParent.key ?? ADK_SUBAGENT_PILL,
          ...(subagentParentTitle
            ? { parents: [{ label: subagentParentTitle, onBack: () => openSession(app, subagentParent.sessionId) }] }
            : {}),
          onBack: () => openSession(app, subagentParent.sessionId),
        }
      : null,
  );

  const header = (
    <PlaygroundHeader
      source={source}
      sessionLabel={shown.label}
      sessions={sessionList}
      sessionId={session?.id ?? sessionId}
      onSessionChange={(id) => (id ? openSession(app, id) : newSession())}
      onSessionPickerOpenChange={setSessionPickerOpen}
      onNewSession={() => newSession()}
      canPickSession={localSessionsAllowed}
      subagentBadge={subagentParent ? ADK_SUBAGENT_PILL : undefined}
      onDeploy={deploy}
      canDeploy={canDeploy}
      moreItems={moreItems}
      panelToggle={{
        open: panelShown || showCanvas,
        onToggle: () => {
          setPanelSlide(true);
          if (panelShown || showCanvas) panelDisclosure.hide();
          else panelDisclosure.show();
        },
      }}
    />
  );

  const page = (
    <motion.div
      ref={attachRoot}
      data-streaming={running ? 'true' : 'false'}
      variants={stagger}
      initial={reduceMotion ? false : 'hidden'}
      animate="visible"
      className="relative grid h-full min-h-0 w-full overflow-hidden bg-ui-surface"
      style={{ gridTemplateColumns: 'auto auto minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)' }}
    >
      {/* In the conversation's column, narrowing with it. Beside the canvas it runs
          over the handle to the card's edge (Top bar rule 1a), and only its buttons take the pointer there. A switch
          to another view fades it with the page and moves its edge while it's hidden. */}
      <motion.div
        className="pointer-events-none relative z-20 min-w-0 [contain:inline-size] [&_button]:pointer-events-auto"
        style={{ gridRow: 1, gridColumn: 1, paddingRight: HEADER_RESERVE }}
        initial={false}
        animate={{ marginRight: layoutCanvas && !canvasSheet ? -HANDLE : 0, opacity: fade.frame.opacity }}
        transition={{ marginRight: reduceMotion || fade.viewIn ? { duration: 0 } : ACC_CANVAS_MORPH, opacity: fade.frame.transition }}
      >
        {header}
      </motion.div>

      {/* Its own entrance root on the page's timeline. */}
      <motion.section
        initial={reduceMotion ? false : 'hidden'}
        animate="visible"
        className="relative z-10 flex min-h-0 min-w-0 flex-col overflow-hidden"
        style={{ width: COLUMN, gridRow: 2, gridColumn: 1 }}
      >
        <div className="relative flex min-h-0 flex-1 flex-col">
          <motion.div
            className="relative flex min-h-0 flex-1 flex-col"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={fade.animate}
            onAnimationComplete={fade.onAnimationComplete}
            style={{ paddingRight: RESERVE }}
          >
            <ItemEntryEnterContext.Provider value={fade.rowsEnter}>
              <AdkOAuthContext.Provider value={oauth}>
              <Thread
                app={shown.app}
                envId={tryEnv}
                probeEnabled={!deployedProbeBlocked}
                events={shown.events}
                turns={shown.turns}
                rootAgent={rootAgent}
                selectedEventId={showCanvas ? (canvas.active === 'event' ? shownEventId : canvas.eventId) : null}
                onInspect={inspect}
                onOpenMessage={inspect}
                onViewGraph={viewGraph}
                onViewTrace={viewTrace}
                onRespond={evalSession ? undefined : conversation.respond}
                onResolvePause={canResolvePause && !evalSession ? handleResolvePause : undefined}
                highlightedCapability={highlightedCapability}
                onSelectCapability={toggleHighlightedCapability}
                sessionState={shown.state}
                sessionTitles={sessionTitles}
                onOpenSession={(id) => openSession(app, id, { push: true })}
                runMs={runMs}
                insetClassName={THREAD_INSET}
                header={showSplash ? <PlaygroundSplash /> : undefined}
                trailing={
                  <>
                    <RunErrorMarker
                      loadError={conversation.loadError}
                      error={live.error ?? conversation.error}
                      sendFailed={conversation.sendFailed}
                      onRetry={conversation.retry}
                    />
                    <ReplayNotice error={replay.error} unsent={replay.unsent} />
                  </>
                }
              />
              </AdkOAuthContext.Provider>
            </ItemEntryEnterContext.Provider>
          </motion.div>
          {sessionLoading && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ paddingRight: RESERVE }}>
              <ThreadLoadingSkeleton insetClassName={THREAD_INSET} />
            </div>
          )}
        </div>

        <motion.div variants={composerItem} data-composer className="shrink-0 pb-6 pl-6 pt-2" style={{ paddingRight: COMPOSER_PAD }}>
          {/* The chat box fades with the page when it changes views (its width changes while it's hidden) and
              stays otherwise; the new session's heading and starters fade with the thread (`introAnimate`). */}
          <motion.div initial={false} animate={fade.frame}>
            <PlaygroundComposer
              app={shown.app}
              disabled={deployedUnreachable || remoteSignInRequired}
              source={source}
              draft={draft}
              onDraftChange={setDraft}
              onSend={send}
              running={running}
              onStop={stopRun}
              starters={starters}
              showStarters={shown.starters}
              composerRef={composerRef}
              cloudOnly={cloudOnlyApp || caps.isRemote}
              offerLocal={localAvailable && localRuntimeSupported && !caps.isRemote}
              deployments={deployments}
              deploymentsPending={deploymentsPending}
              deployedError={deployedError ?? (remoteSignInRequired ? ADK_TRY_USER_SIGN_IN_HELP : null)}
              onRetryDeployed={deployedUnreachable ? () => void deployedReachability.refetch() : undefined}
              onChooseDeployment={
                usableDeployments.length > 0 && fallbackProdDeployment
                  ? () => setPendingProdPick({ deployment: fallbackProdDeployment, locked: usableDeployments.length <= 1 })
                  : undefined
              }
              onLeaveTry={
                localAvailable && localRuntimeSupported && !caps.isRemote
                  ? () => {
                      leaveAgent();
                      leaveTry();
                      requestAnimationFrame(() => composerRef.current?.focus());
                    }
                  : undefined
              }
              onSwitchDeployment={switchToDeployment}
              switchDisabled={switchDisabled}
              onEditUser={
                source.kind === 'try' && cloud.data?.host !== 'remote' ? () => setUserDialogOpen(true) : undefined
              }
              canDeploy={canDeploy}
              onDeploy={deploy}
              unavailable={local && chatUnavailable.data === true}
              localUnsupported={
                localRuntimeBlocked
                  ? {
                      text: adkPlaygroundLocalRuntimeUnsupported(language),
                      action: preferredUnsupportedDeployment ? ADK_PLAYGROUND_TRY_DEPLOYMENT : ADK_PLAYGROUND_VIEW_DEPLOYMENTS,
                      onAction: preferredUnsupportedDeployment
                        ? () => switchToDeployment(preferredUnsupportedDeployment.id)
                        : () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app }),
                    }
                  : undefined
              }
              readOnly={evalSession ? { text: ADK_EVAL_SESSION_READ_ONLY, action: ADK_EVAL_SESSION_NEW, onAction: () => newSession() } : undefined}
              live={
                liveAgent
                  ? {
                      status: live.status,
                      micOn: live.micOn,
                      micStarting: live.micStarting,
                      onStart: () => void (refusedText ? live.sendText(refusedText) : live.start()),
                      onStop: live.stop,
                      onToggleMic: () => void live.toggleMic(),
                      camera: {
                        on: live.cameraOn,
                        starting: live.cameraStarting,
                        stream: live.cameraStream,
                        onToggle: () => void live.toggleCamera(),
                      },
                      avatar: live.avatar,
                    }
                  : undefined
              }
              accessories={accessories.length > 0 ? accessories : undefined}
              liveUnsupported={liveUnsupported}
              introAnimate={fade.animate}
            />
          </motion.div>
        </motion.div>
      </motion.section>

      <AnimatePresence>
        {showCanvas && canvas.active && !canvasSheet && (
          // Above the canvas card, under the header's buttons: its grab area reaches over the card's edge.
          <motion.div
            key="adk-canvas-handle"
            className="z-[15] flex"
            style={{ gridRow: '1 / -1', gridColumn: 2 }}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1, transition: fade.viewIn ? fade.frame.transition : HANDLE_IN }}
            exit={{ opacity: 0, transition: CANVAS_OUT }}
          >
            <CanvasResizeHandle {...resize} onDragStateChange={setDragging} className={HANDLE_REACH} />
          </motion.div>
        )}
        {showCanvas && canvas.active && (
          // A fixed width, so it moves with the column's edge as the canvas opens instead of reflowing. A session that
          // opens on its canvas brings it in where it sits, with the page's fade: the column is already at its width.
          <motion.div
            key="adk-canvas"
            data-adk-canvas-sheet={canvasSheet ? '' : undefined}
            className={cn('flex min-h-0', canvasSheet ? 'absolute inset-0 z-30 bg-ui-surface pl-3' : 'z-10', ACC_CANVAS_CARD_SLOT_CLASS)}
            style={
              canvasSheet
                ? { gridRow: '1 / -1', gridColumn: '1 / -1' }
                : { width: canvasWidth, gridRow: '1 / -1', gridColumn: 3, pointerEvents: dragging ? 'none' : undefined }
            }
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1, transition: fade.viewIn ? fade.frame.transition : CANVAS_IN }}
            exit={{ opacity: 0, transition: CANVAS_OUT }}
          >
            <Canvas
              className="min-w-0 flex-1"
              canvas={canvas}
              eventId={shownEventId}
              active={canvas.active}
              onClose={(fromKeyboard) => {
                const tab = canvas.active;
                setPanelSlide(false);
                canvas.collapse();
                if (fromKeyboard && tab) {
                  const rowTab = tab === 'event' ? 'events' : tab;
                  requestAnimationFrame(() => document.getElementById(`${ADK_PANEL_ID}-${rowTab}`)?.focus());
                }
              }}
              app={app}
              sessionId={session?.id ?? null}
              userId={oauthUser}
              events={settled}
              local={local}
              sessionTrace={sessionTrace}
              eventTrace={eventTrace}
              localTraces={localTraces}
              envId={tryEnv}
              repo={localRepo}
              deployedTrace={source.kind === 'try' ? deployedTrace : undefined}
              onOpenInTraces={openInTraces}
              onReplay={replayOffered({ local: source.kind === 'local', cloudOnly: cloudOnlyApp, live: liveAgent, running }) ? replayFrom : undefined}
              // Live turns on screen mean the session id is only catching up: never cover them.
              loading={!ready && turns.length === 0}
              running={running}
              highlightedCapability={highlightedCapability}
              onSelectCapability={setHighlightedCapability}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Slides only when the user opens or closes it. A switch to another view fades it where it stands, frozen on
          what it showed and still mounted (its folded sections and scroll stay), then fades it back in or lets it go. */}
      <SettingsPanelSlot
        open={panelShown}
        slide={panelSlide && fade.phase === 'idle'}
        resize={panelWidth}
        onClose={closeSide}
        ariaLabelledBy={`${ADK_PANEL_ID}-title`}
        returnFocusTo={() => document.getElementById('adk-playground-header-panel')}
      >
        <motion.div className="flex min-h-0 flex-col" initial={false} animate={fade.frame}>
          {/* Its own presence: the slot's `initial={false}` would block this first entrance. */}
          <AnimatePresence>
            <motion.div key="panel" className="flex min-h-0 flex-col" variants={panelItem} initial={pageEntering ? 'hidden' : false} animate="visible">
              {fade.viewOut ? shown.panel : panel}
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </SettingsPanelSlot>

      <TryDeployedDialog
        open={pendingProdPick !== null}
        onClose={() => {
          pendingSend.current = null;
          setPendingProdPick(null);
        }}
        app={app}
        project={cloud.data?.project ?? ''}
        deployments={deployments}
        initialId={pendingProdPick?.deployment.id}
        initialUserId={params.get('tryUser')?.trim() || signedInAccount || ADK_TRY_DEFAULT_USER}
        lockedDeployment={Boolean(pendingProdPick?.locked)}
        cloudOnly={cloudOnlyApp || caps.isRemote}
        onStart={(d, user) => {
          if (isProdDeployment(d)) markProdConfirmed(app, d.id);
          setPendingProdPick(null);
          if (pendingSend.current) setDraft('');
          leaveAgent();
          update({ ...LOCAL, try: d.id, tryUser: user, session: null, view: null });
        }}
      />
      <ChangeUserIdDialog
        open={userDialogOpen}
        currentUserId={source.kind === 'try' ? (source.displayUser || source.userId) : (signedInAccount || ADK_TRY_DEFAULT_USER)}
        onClose={() => setUserDialogOpen(false)}
        onSave={(nextUser) => {
          leaveAgent();
          update({ tryUser: nextUser, session: null, view: null });
        }}
      />
      <ReplayRerunDialog
        open={rerunAsk !== null}
        onClose={() => setRerunAsk(null)}
        onConfirm={() => {
          const ask = rerunAsk;
          setRerunAsk(null);
          if (ask) startReplay(ask, true);
        }}
      />
      <RenameSessionDialog
        open={renameOpen}
        currentName={sessionLabel}
        onClose={() => setRenameOpen(false)}
        onRename={renameCurrent}
      />
      <SaveToDatasetDialog
        id="adk-playground-save-dataset"
        app={app}
        open={saveDatasetOpen}
        onClose={() => setSaveDatasetOpen(false)}
        sessionId={session?.id ?? sessionId}
        sessionData={
          session
            ? { ...session, events: settled, state: conversation.state }
            : { id: sessionId || 'playground', appName: app, userId, events: settled, state: conversation.state }
        }
        userId={userId}
        turnCount={turns.length}
        caseIdPlaceholder={suggestCaseIdSlug(turns.find((t) => t.user?.text?.trim())?.user?.text ?? '') || undefined}
        tags={['playground']}
      />
      <DeleteSessionDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => {
          setDeleteOpen(false);
          if (session) void removeSession(app, session.id);
        }}
      />
      <ArtifactDialog
        app={app}
        userId={userId}
        sessionId={session?.id ?? ''}
        repo={localRepo}
        name={openArtifact && openArtifact.sessionId === session?.id ? openArtifact.name : null}
        version={openArtifact && openArtifact.sessionId === session?.id ? openArtifact.version : undefined}
        onClose={() => setOpenArtifact(null)}
      />
    </motion.div>
  );

  return page;
};

export default PlaygroundView;
