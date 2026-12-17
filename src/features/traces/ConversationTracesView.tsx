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
 * Two-Stage Conversation Traces coordinator: resolves environments, loads local
 * and deployed trace lists, preserves list scroll position across Stage 1 <-> Stage 2
 * transitions, and delegates rendering to `ConversationTraceDetail` or `ConversationTracesList`.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { TRACES_LIST_HUB_TRUNCATED } from '../../copy.ts';
import {
  agentEnvironments,
  deploymentEnvironments,
  noneTraceEnvironments,
  type AgentEnvironmentBinding,
} from '../../hub/fixtureEnvironments.ts';
import { isFixtureTransport, staleFor } from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { useCloudStatus, useParams } from '../../platform/core/state.ts';
import { resolveAgentTabState } from '../../platform/extensions/agentTabRules.ts';
import { useDeclaredHooks } from '../../platform/extensions/declaredHooks.ts';
import { useExtensions } from '../../platform/extensions/index.ts';
import { useFleet } from '../../platform/fleet/fleetModel.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { buildStageFactsFromRows, stageApplies } from '../../platform/navigation/rowApplies.ts';
import { getLastPlaygroundEnv } from '../../platform/playground/playgroundBusy.ts';
import type { TraceListRow } from './data/traceList.ts';
import { defaultTraceSourceContext, traceSourceFor, TraceSourceError } from './data/traceSource.ts';
import { hubSearchOf } from './data/hubTraceSource.ts';
import { seededTraceSessions } from './tracesSeed.ts';
import {
  buildTelemetrySql,
  mergeConversationTraces,
  referenceClockOf,
  telemetrySourceOf,
} from './tracesWaterfallModel.ts';
import { useTraceSessions } from './useTraceSessions.ts';
import { useConversationTraceFilters, wireTraceQueryOf } from './useConversationTraceFilters.ts';
import { ConversationTraceDetail } from './ConversationTraceDetail.tsx';
import { ConversationTracesList } from './ConversationTracesList.tsx';
import {
  ATIF_PARAM,
  latestRowStartMs,
  LEGACY_TRACE_PARAM,
  LOCAL_TIER_ENV,
  localTierPollMs,
  parseAtifParam,
  SESSION_PARAM,
  TRACE_PARAM,
  type BuildViewLogsLink,
  type TraceEnvOption,
} from './tracesViewParams.ts';

function anchoredNow(anchor: { key: string; now: number }, key: string, reset: boolean): number {
  if (reset || anchor.key !== key) {
    anchor.key = key;
    anchor.now = Date.now();
  }
  return anchor.now;
}

export interface ConversationTracesViewProps {
  app: string;
  linkedEnv: string;
  seeded: boolean;
  formatEnvOptions: (envs: readonly AgentEnvironmentBinding[], hasLocal: boolean) => TraceEnvOption[];
  buildViewLogsLink: BuildViewLogsLink;
}

export const ConversationTracesView: React.FC<ConversationTracesViewProps> = ({
  app,
  linkedEnv,
  seeded,
  formatEnvOptions,
  buildViewLogsLink,
}) => {
  const hub = useHubClient();
  const { userId } = useParams();
  const [params, setParams] = useSearchParams();
  const cloudStatus = useCloudStatus();
  const extensions = useExtensions();
  const { hooks } = useDeclaredHooks();
  const { agents, isLoading: fleetLoading } = useFleet({ app, includeMetrics: false });

  const agent = agents.find((a) => a.app === app);
  const samples = __ACC_DEMO__ && isFixtureTransport(hub);
  const hubAgents = useHubAgents({ unlistedIfMissing: !samples ? app : '' });
  const hubRows = hubAgents.data?.rows;
  const envs = useMemo(() => {
    if (samples && app) return agentEnvironments(agent ?? { app, deployments: [], deployedRevision: null });
    const base = deploymentEnvironments(agent?.deployments ?? []);
    const extras = noneTraceEnvironments(hubRows ?? [], app).filter((e) => !base.some((b) => b.id === e.id));
    return extras.length ? [...base, ...extras] : base;
  }, [samples, app, agent, hubRows]);

  // Local `adk web` sessions
  const data = useTraceSessions(app, userId, { cloudDetails: false });
  const hasLocal = data.source === 'local' || (!samples && Boolean(agent?.local));
  const envOptions = useMemo(() => formatEnvOptions(envs, hasLocal), [formatEnvOptions, envs, hasLocal]);

  const lastEnv = linkedEnv ? '' : (getLastPlaygroundEnv(app) ?? '');
  const preferred =
    (linkedEnv === 'local' && hasLocal ? 'local' : envs.find((e) => e.id === linkedEnv)?.id) ??
    (lastEnv === 'local' && hasLocal ? 'local' : envs.find((e) => e.id === lastEnv)?.id) ??
    (hasLocal && (data.source === 'local' || envs.length === 0) ? 'local' : undefined) ??
    envs.find((e) => e.tier === 'prod')?.id ??
    envs[0]?.id ??
    '';
  const [envId, setEnvId] = useState(preferred);
  const [seenPreferred, setSeenPreferred] = useState(preferred);
  if (preferred !== seenPreferred) {
    setSeenPreferred(preferred);
    setEnvId(preferred);
  }
  const activeEnvId = envOptions.some((o) => o.value === envId) ? envId : (envOptions[0]?.value ?? '');
  const env =
    activeEnvId === 'local' ? undefined : (envs.find((e) => e.id === activeEnvId) ?? (hasLocal ? undefined : envs[0]));
  const envKey = env ? `${app}:${env.id}` : '';

  // Stage detection from URL search params
  const sessionParam = params.get(SESSION_PARAM);
  const traceParam = params.get(TRACE_PARAM) ?? params.get(LEGACY_TRACE_PARAM);
  const atifRef = useMemo(() => parseAtifParam(params.get(ATIF_PARAM)), [params]);
  const isDetailStage = Boolean(sessionParam || traceParam || atifRef);

  const listScroll = useRef(0);
  const wasDetail = useRef(isDetailStage);
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]');
    if (!wasDetail.current && isDetailStage && el) listScroll.current = el.scrollTop;
    if (el && (isDetailStage || wasDetail.current)) el.scrollTop = isDetailStage ? 0 : listScroll.current;
    wasDetail.current = isDetailStage;
  }, [isDetailStage]);

  const [attempt, setAttempt] = useState(0);
  const [provisioned, setProvisioned] = useState<Record<string, boolean>>({});
  const [sqlOpen, setSqlOpen] = useState(false);
  const [bqDialogOpen, setBqDialogOpen] = useState(false);
  const [mountNow] = useState(() => Date.now());
  // Bounds from epoch 0 key the picked window, not the clock; refs keep `since` fixed across pagination pages.
  const wireQuery = useMemo(() => wireTraceQueryOf(params, 0), [params]);
  const windowAnchorKey = `${app}|${env?.id ?? ''}|${activeEnvId}|${wireQuery.since}|${wireQuery.until ?? ''}|${attempt}`;
  const wireAnchorRef = useRef({ key: '', now: 0 });
  const localAnchorRef = useRef({ key: '', now: 0 });
  const [debouncedQuery, setDebouncedQuery] = useState(() => wireQuery.query.trim());
  useEffect(() => {
    const trimmed = wireQuery.query.trim();
    const id = setTimeout(() => setDebouncedQuery(trimmed), trimmed ? 250 : 0);
    return () => clearTimeout(id);
  }, [wireQuery.query]);

  const [knownSourceByEnv, setKnownSourceByEnv] = useState<Record<string, string>>({});
  const knownSource = envKey ? knownSourceByEnv[envKey] : undefined;
  // Only BigQuery executes `--search`; skip server search once a read named another source.
  const hubSearch = hubSearchOf(debouncedQuery);
  const wireSearch = hubSearch && (!knownSource || knownSource === 'bigquery') ? hubSearch : undefined;

  // Deployed traces list via HubClient.listTraces (no session DB reads for deployed environments)
  const wireListEnabled = !samples && Boolean(app) && Boolean(env) && env?.reconcile !== 'denied';
  const wireListQuery = useInfiniteQuery({
    queryKey: [
      'adk',
      'traces',
      'wire-list',
      app,
      env?.id ?? '',
      wireQuery.since,
      wireQuery.until ?? '',
      wireSearch ?? '',
      attempt,
    ] as const,
    queryFn: ({ pageParam }) => {
      const { since, until } = wireTraceQueryOf(params, anchoredNow(wireAnchorRef.current, windowAnchorKey, !pageParam));
      return traceSourceFor(hub, defaultTraceSourceContext(app, {}, extensions)).listTraces(app, {
        env: env!.id,
        since,
        ...(until ? { until } : {}),
        ...(wireSearch ? { search: wireSearch } : {}),
        ...(pageParam ? { page_token: pageParam } : {}),
      });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_page_token || undefined,
    // Keep previous rows on range/search changes for the same agent+env so the table and search box stay mounted.
    placeholderData: (previous, previousQuery) =>
      previousQuery && previousQuery.queryKey[3] === app && previousQuery.queryKey[4] === (env?.id ?? '')
        ? previous
        : undefined,
    enabled: wireListEnabled,
    staleTime: staleFor('catalog'),
    retry: false,
  });

  const observedSource = !wireListQuery.isPlaceholderData ? wireListQuery.data?.pages[0]?.source : undefined;
  if (envKey && observedSource && knownSourceByEnv[envKey] !== observedSource) {
    setKnownSourceByEnv((prev) => ({ ...prev, [envKey]: observedSource }));
  }

  // A local agent's runs on disk, through the hub's `env=local` tier. A hub that refuses it (the team instance),
  // lacks it, or answers with another tier leaves `localTierPages` null, and the runtime's sessions are the list as before.
  const localTierQuery = useInfiniteQuery({
    queryKey: ['adk', 'traces', 'local-tier', app, wireQuery.since, wireQuery.until ?? ''] as const,
    queryFn: ({ pageParam }) => {
      const localAnchorKey = `${app}|local|${wireQuery.since}|${wireQuery.until ?? ''}`;
      const { since, until } = wireTraceQueryOf(params, anchoredNow(localAnchorRef.current, localAnchorKey, !pageParam));
      return traceSourceFor(hub, defaultTraceSourceContext(app, {}, extensions)).listTraces(app, {
        env: LOCAL_TIER_ENV,
        since,
        ...(until ? { until } : {}),
        ...(pageParam ? { page_token: pageParam } : {}),
      });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.next_page_token || undefined,
    placeholderData: (previous, previousQuery) =>
      previousQuery && previousQuery.queryKey[3] === app ? previous : undefined,
    enabled: !samples && Boolean(app) && activeEnvId === 'local',
    staleTime: staleFor('live'),
    refetchOnWindowFocus: (q) => (localTierPollMs(q.state.data?.pages[0]?.source, isDetailStage) !== false ? 'always' : false),
    // Only a tier that answered is polled, and not behind an open run: a refusal or another tier asks once.
    refetchInterval: (q) => localTierPollMs(q.state.data?.pages[0]?.source, isDetailStage),
    retry: false,
  });
  // The cached local answer outlives a switch to a deployed environment: it counts only while local is the one shown.
  const localTierPages =
    activeEnvId === 'local' && localTierQuery.data?.pages[0]?.source === LOCAL_TIER_ENV
      ? localTierQuery.data.pages
      : null;
  const activePages = useMemo(
    () => localTierPages ?? wireListQuery.data?.pages ?? [],
    [localTierPages, wireListQuery.data?.pages],
  );
  const wireRows = useMemo<readonly TraceListRow[]>(() => {
    if (activePages.length <= 1) return activePages[0]?.rows ?? [];
    const seen = new Set<string>();
    const merged: TraceListRow[] = [];
    for (const page of activePages) {
      for (const row of page.rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        merged.push(row);
      }
    }
    return merged;
  }, [activePages]);
  const wireFirst = activePages[0];
  const wireLast = activePages[activePages.length - 1];
  const wireMeta = useMemo(() => {
    if (!wireFirst || !wireLast) return null;
    // Reflect all loaded pages combined when updating the page-level truncation note.
    const pageTruncNote = wireLast.next_page_token
      ? TRACES_LIST_HUB_TRUNCATED.replace('{count}', String(wireLast.rows.length))
      : null;
    const notes =
      pageTruncNote && activePages.length > 1
        ? wireLast.notes.map((n) =>
            n === pageTruncNote ? TRACES_LIST_HUB_TRUNCATED.replace('{count}', String(wireRows.length)) : n,
          )
        : wireLast.notes;
    return {
      source: wireFirst.source,
      contentCaptured: wireFirst.content_captured ?? false,
      bigQueryProvisioned: wireFirst.bigquery_provisioned ?? false,
      locationUri: wireFirst.location?.uri,
      ...(wireFirst.telemetry ? { telemetry: wireFirst.telemetry } : {}),
      ...(wireFirst.observability ? { observability: wireFirst.observability } : {}),
      notes,
    };
  }, [wireFirst, wireLast, activePages.length, wireRows.length]);

  // A row the poll brings in starts after the mount: the clock follows the newest one, or the window would end before it.
  const nowMs = useMemo(() => {
    const newestWire = wireRows.reduce((max, r) => Math.max(max, Date.parse(r.start) || 0), 0);
    return Math.max(referenceClockOf(data.sessions, mountNow), Math.ceil(Math.min(newestWire, latestRowStartMs())));
  }, [data.sessions, mountNow, wireRows]);
  const seedList = useMemo(
    () => (__ACC_DEMO__ && seeded && !data.loading && data.source !== 'none' ? seededTraceSessions(app, nowMs) : []),
    [seeded, data.loading, data.source, app, nowMs],
  );
  const allRows = useMemo(() => {
    // Sessions the disk already lists open from it; the runtime's others (before the file is written, ADK before 2.10) stay.
    const onDisk = new Set(localTierPages ? wireRows.map((r) => r.id) : []);
    const live = samples || activeEnvId === 'local' || !env ? data.sessions.filter((s) => !onDisk.has(s.id)) : [];
    return mergeConversationTraces(live, seedList, app, wireRows);
  }, [samples, activeEnvId, env, data.sessions, seedList, app, wireRows, localTierPages]);

  const serverSearched =
    !localTierPages &&
    wireMeta?.source === 'bigquery' &&
    Boolean(wireSearch) &&
    !wireListQuery.isPlaceholderData &&
    wireQuery.query.trim() === wireSearch;
  const filters = useConversationTraceFilters({ params, setParams, allRows, nowMs, serverSearched });

  const effectiveSourceKind =
    activeEnvId === 'local' ? 'local' : !samples && (wireListQuery.data || env) ? 'cloud' : data.source;
  const sourceInfo = useMemo(
    () =>
      telemetrySourceOf(
        app,
        effectiveSourceKind,
        env?.gcpProjectId ?? cloudStatus.data?.project ?? null,
        Boolean(provisioned[envKey]),
        wireMeta,
        env,
      ),
    [app, effectiveSourceKind, env, cloudStatus.data?.project, provisioned, envKey, wireMeta],
  );
  const sqlQuery = useMemo(() => buildTelemetrySql(sourceInfo, filters.filterSpec), [sourceInfo, filters.filterSpec]);
  const canOpenPlayground = useMemo(() => {
    if (samples || !app || !hubRows) return true;
    const tabState = resolveAgentTabState({ app, hubRows, specs: extensions, hooks });
    return stageApplies('playground', buildStageFactsFromRows({ app, rows: hubRows, tabState }));
  }, [samples, app, hubRows, extensions, hooks]);

  if (isDetailStage) {
    return (
      <ConversationTraceDetail
        app={app}
        env={env}
        samples={samples}
        activeEnvId={activeEnvId}
        fleetLoading={fleetLoading}
        data={data}
        localTier={Boolean(localTierPages)}
        localTierLoading={localTierQuery.isLoading}
        allRows={allRows}
        filteredRows={filters.filteredRows}
        sourceInfo={sourceInfo}
        params={params}
        sessionParam={sessionParam}
        traceParam={traceParam}
        atifRef={atifRef}
        updateParams={filters.updateParams}
        openRow={filters.openRow}
        backToList={filters.backToList}
        buildViewLogsLink={buildViewLogsLink}
      />
    );
  }

  // The fleet resolves the environment: until it does no list read is enabled, so nothing else says "pending".
  const firstLoad =
    (data.loading ||
      (fleetLoading && !env && !localTierPages) ||
      (wireListEnabled && wireListQuery.isLoading) ||
      localTierQuery.isLoading) &&
    allRows.length === 0;
  const noEnvInHub =
    !samples && !env && !localTierPages && !fleetLoading && data.source === 'none' && allRows.length === 0 && !data.loading;
  const hasMore = localTierPages
    ? Boolean(localTierQuery.hasNextPage)
    : wireListEnabled && Boolean(wireListQuery.hasNextPage);
  const loadingMore = localTierPages ? localTierQuery.isFetchingNextPage : wireListQuery.isFetchingNextPage;
  const handleLoadMore = localTierPages
    ? () => {
        void localTierQuery.fetchNextPage();
      }
    : () => {
        void wireListQuery.fetchNextPage();
      };
  const wireRefused =
    wireListQuery.error instanceof TraceSourceError && wireListQuery.error.code === 'refused'
      ? wireListQuery.error.message
      : null;
  const wireErrorMsg = wireListQuery.error instanceof Error ? wireListQuery.error.message : '';

  return (
    <ConversationTracesList
      app={app}
      env={env}
      canOpenPlayground={canOpenPlayground}
      activeEnvId={activeEnvId}
      envOptions={envOptions}
      onEnvChange={setEnvId}
      sourceInfo={sourceInfo}
      sqlQuery={sqlQuery}
      wireMeta={wireMeta}
      wireRefused={wireRefused}
      wireIsError={wireListQuery.isError}
      wireErrorMsg={wireErrorMsg}
      firstLoad={firstLoad}
      noEnvInHub={noEnvInHub}
      onRetryWire={() => setAttempt((n) => n + 1)}
      timeWindow={filters.timeWindow}
      windowed={filters.windowed}
      onWindowChange={filters.handleWindowChange}
      onBrushWindow={filters.handleBrushWindow}
      onResetWindow={filters.handleResetWindow}
      histogramBuckets={filters.histogramBuckets}
      allRows={allRows}
      windowRows={filters.windowRows}
      filteredRows={filters.filteredRows}
      facets={filters.facets}
      picks={filters.picks}
      onPick={filters.handlePick}
      query={filters.query}
      onQueryChange={filters.handleQueryChange}
      nowMs={nowMs}
      onClearFilters={filters.handleClearFilters}
      onOpenRow={filters.openRow}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onLoadMore={handleLoadMore}
      sqlOpen={sqlOpen}
      onSqlOpenChange={setSqlOpen}
      bqDialogOpen={bqDialogOpen}
      onBqDialogOpenChange={setBqDialogOpen}
      onBqProvisioned={() => {
        setProvisioned((p) => ({ ...p, [envKey]: true }));
        setBqDialogOpen(false);
      }}
    />
  );
};
