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
 * Legacy extension and fixture ATIF run list (`-> TraceRunPage`), used for
 * extension-owned agents (Substrate / Harbor) and demo-mode ATIF fixture agents.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ROUTES } from '../../routes.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { cardClass } from '../../ui/shared/motion.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { createKeyCounter } from '../../ui/shared/listKey.ts';
import { useAppNavigate, useRowScope } from '../../platform/core/state.ts';
import { isFixtureTransport } from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { useAgentRows } from '../../platform/fleet/useHubAgents.ts';
import { dataAdapterTraceFixtures } from '../../platform/core/dataAdapterSamples.ts';
import { extensionLabelFor, isExtensionRow } from '../../platform/core/extensionRowsModel.ts';
import {
  agentEnvironments,
  deploymentEnvironments,
  extensionRowEnvironment,
  type AgentEnvironmentBinding,
} from '../../hub/fixtureEnvironments.ts';
import { useFleet } from '../../platform/fleet/fleetModel.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { HeaderPortal, HeaderSearch } from '../../platform/shared/HeaderSearch.tsx';
import {
  ADK_CONTENT_DELAY,
  ErrorState,
  PillSelect,
  ScrollX,
  Section,
  sectionDelay,
} from '../../platform/shared/PageFrame.tsx';
import { RangeMenu } from '../../platform/shared/RangeMenu.tsx';
import type { ListColumn, ListFilter, Pattern } from '../../platform/traces/contract.ts';
import { traceListItem, type TraceListItem, type TraceStatus } from './data/traceList.ts';
import {
  platformTraceSources,
  traceSourceFor,
  TraceSourceError,
  type TraceSourceContext,
} from './data/traceSource.ts';
import { fixturesFor } from './fixtures/index.ts';
import { BigQueryAction, BigQueryDialog } from './list/BigQueryDialog.tsx';
import {
  TIME_RANGES,
  failurePatterns,
  inRange,
  matchesSearch,
  outcomeCounts,
  summarizeRuns,
  type TimeRange,
} from './list/listModel.ts';
import type { TraceIngest } from './list/sampleRuns.ts';
import {
  OUTCOME_MARK,
  TracesCountFilter,
  TracesPatterns,
  TracesTable as ExtensionRunsTable,
  TRACES_LIST_SKELETON_COLUMNS,
  type RowModels,
} from './list/TracesListParts.tsx';
import { TracesSummary } from './list/TracesSummary.tsx';
import { ingestFor, resolveTraceContributions } from './registry.ts';
import { useExtensions } from '../../platform/extensions/index.ts';
import { envTelemetry, type EnvTelemetry } from './tracesModel.ts';
import { useExtensionLensModels } from './useExtensionLensModels.ts';
import {
  fill,
  ownExtensionRow,
  TRACES_ID,
  type HubListMeta,
  type TraceEnvOption,
} from './tracesViewParams.ts';
import {
  ACC_EMPTY_OPEN_OVERVIEW,
  ACC_STAGE_CLEAR_FILTER,
  ACC_TRACES_EXT_EMPTY_BODY,
  ADK_PAGE_GO_DEPLOY,
  ADK_TRACES_CONTENT_OFF,
  ADK_TRACES_CONTENT_ON,
  ADK_TRACES_DENIED_BODY,
  ADK_TRACES_DENIED_TITLE,
  ADK_TRACES_ENV_LABEL,
  ADK_TRACES_LIST_V2_EMPTY_COMMAND,
  ADK_TRACES_RETENTION_BQ,
  ADK_TRACES_RETENTION_TRACE,
  ADK_TRACES_SOURCE_BIGQUERY,
  ADK_TRACES_SOURCE_CLOUD_TRACE,
  ADK_TRACES_SOURCE_LINE,
  tracesEmptyForExtension,
  TRACES_LIST_EMPTY_BODY,
  TRACES_LIST_EMPTY_TITLE,
  TRACES_LIST_FILTER_FAILED,
  TRACES_LIST_FILTER_PARTIAL,
  TRACES_LIST_FILTER_RUNNING,
  TRACES_LIST_FILTER_WAITING,
  TRACES_LIST_HUB_ERROR,
  TRACES_LIST_HUB_NOTES,
  TRACES_LIST_HUB_SOURCE_EXTENSION,
  TRACES_LIST_HUB_SOURCE_LINE,
  TRACES_LIST_HUB_SOURCE_NAMES,
  TRACES_LIST_LENS_FILTER_NOTE,
  TRACES_LIST_LENS_NOTE,
  TRACES_LIST_LOADING,
  TRACES_LIST_NO_ENV_BODY,
  TRACES_LIST_NO_ENV_TITLE,
  TRACES_LIST_PATTERN_TOOL,
  TRACES_LIST_RANGE_1H,
  TRACES_LIST_RANGE_24H,
  TRACES_LIST_RANGE_30D,
  TRACES_LIST_RANGE_7D,
  TRACES_LIST_REFUSED_TITLE,
  TRACES_LIST_SEARCH,
  TRACES_LIST_SOURCE_ERROR,
  TRACES_LIST_SOURCE_LABEL,
  TRACES_LIST_SOURCE_PLATFORM,
  TRACES_LIST_WHAT_WENT_WRONG,
} from '../../copy.ts';

const OUTCOME_FILTERS: readonly { outcome: Exclude<TraceStatus, 'succeeded'>; label: string }[] = [
  { outcome: 'waiting', label: TRACES_LIST_FILTER_WAITING },
  { outcome: 'failed', label: TRACES_LIST_FILTER_FAILED },
  { outcome: 'running', label: TRACES_LIST_FILTER_RUNNING },
];

const RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: '1h', label: TRACES_LIST_RANGE_1H },
  { value: '24h', label: TRACES_LIST_RANGE_24H },
  { value: '7d', label: TRACES_LIST_RANGE_7D },
  { value: '30d', label: TRACES_LIST_RANGE_30D },
];

const HUB_TELEMETRY: EnvTelemetry = {
  source: 'cloud_trace',
  contentCaptured: false,
  bigQueryProvisioned: false,
  denied: false,
};

type CountFilter = { kind: 'outcome'; outcome: TraceStatus } | { kind: 'extension'; filter: ListFilter };

const filterKey = (f: CountFilter | null) =>
  f === null ? '' : f.kind === 'outcome' ? `outcome:${f.outcome}` : `ext:${f.filter.id}`;

const passes = (run: TraceListItem, f: CountFilter | null, models: RowModels) =>
  f === null ||
  (f.kind === 'outcome' ? run.outcome === f.outcome : f.filter.test(run.ref, models.get(run.ref.runId) ?? null));

const CORE_SOURCE = '';

export interface ExtensionTracesListProps {
  app: string;
  linkedEnv: string;
  formatEnvOptions: (envs: readonly AgentEnvironmentBinding[]) => TraceEnvOption[];
}

export const ExtensionTracesList: React.FC<ExtensionTracesListProps> = ({
  app,
  linkedEnv,
  formatEnvOptions,
}) => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const scope = useRowScope();
  const { agents, isLoading: fleetLoading } = useFleet({ app, includeMetrics: false });
  const agent = agents.find((a) => a.app === app);
  const samples = __ACC_DEMO__ && isFixtureTransport(hub);
  const agentRows = useAgentRows();
  const envs = useMemo(() => {
    if (!samples) {
      const mine = (agentRows.data ?? []).filter((r) => r.agent === app);
      const own = ownExtensionRow(mine);
      if (own) return [extensionRowEnvironment(own)];
      const fleetRow =
        !mine.length && scope.fleet && scope.target
          ? (agentRows.data ?? []).find(
              (r) => isExtensionRow(r) && r.fleet === scope.fleet && r.target === scope.target,
            )
          : undefined;
      return fleetRow ? [extensionRowEnvironment(fleetRow)] : deploymentEnvironments(agent?.deployments ?? []);
    }
    const bound = agentEnvironments(agent ?? { app, deployments: [], deployedRevision: null });
    return !agent && dataAdapterTraceFixtures.runs[app]
      ? bound.map((e) => ({ ...e, state: 'ready' as const }))
      : bound;
  }, [samples, agentRows.data, agent, app, scope.fleet, scope.target]);

  const preferred =
    envs.find((e) => e.id === linkedEnv)?.id ?? envs.find((e) => e.tier === 'prod')?.id ?? envs[0]?.id ?? '';
  const [envId, setEnvId] = useState(preferred);
  const [seenPreferred, setSeenPreferred] = useState(preferred);
  if (preferred !== seenPreferred) {
    setSeenPreferred(preferred);
    setEnvId(preferred);
  }
  const env = envs.find((e) => e.id === envId) ?? envs[0];
  const extensionAgent = !samples && !!ownExtensionRow((agentRows.data ?? []).filter((r) => r.agent === app));
  const [pickedRange, setPickedRange] = useState<TimeRange | null>(null);
  const [query, setQuery] = useState('');
  const [countFilter, setCountFilter] = useState<CountFilter | null>(null);
  const [pattern, setPattern] = useState<string | null>(null);
  const [provisioned, setProvisioned] = useState<Record<string, boolean>>({});
  const [bigQueryOpen, setBigQueryOpen] = useState(false);
  const [sourceId, setSourceId] = useState(CORE_SOURCE);
  const [attempt, setAttempt] = useState(0);
  const [now] = useState(() => Date.now());

  const envKey = env ? `${app}:${env.id}` : '';
  const telemetry = useMemo(
    () => (env ? (samples ? envTelemetry(env, !!provisioned[envKey], app) : HUB_TELEMETRY) : null),
    [env, samples, provisioned, envKey, app],
  );

  const extensions = useExtensions();
  const contributions = useMemo(() => resolveTraceContributions(app, extensions), [app, extensions]);
  const columns = useMemo<ListColumn[]>(
    () => [
      ...contributions.lenses.flatMap((l) => l.listColumns ?? []),
      ...contributions.platform.flatMap((p) => p.listColumns ?? []),
    ],
    [contributions],
  );
  const lensColumnIds = useMemo(
    () => new Set(contributions.lenses.flatMap((l) => (l.listColumns ?? []).map((c) => c.id))),
    [contributions],
  );
  const lensFilterIds = useMemo(
    () => new Set(contributions.lenses.flatMap((l) => (l.listFilters ?? []).map((f) => f.id))),
    [contributions],
  );
  const extensionFilters = useMemo<ListFilter[]>(
    () => [
      ...contributions.lenses.flatMap((l) => l.listFilters ?? []),
      ...contributions.platform.flatMap((p) => p.listFilters ?? []),
    ],
    [contributions],
  );
  const ingest = useMemo<TraceIngest>(() => {
    const out: Partial<Record<string, ReturnType<typeof ingestFor>>> = {};
    for (const f of fixturesFor(app)) out[f.format] = ingestFor(app, f.format);
    return Object.fromEntries(Object.entries(out).filter(([, fn]) => !!fn)) as TraceIngest;
  }, [app]);

  const platformSources = useMemo(() => platformTraceSources(app, extensions), [app, extensions]);
  const platformSource = platformSources.find((p) => p.id === sourceId) ?? null;
  const sourceCtx = useMemo<TraceSourceContext>(
    () => ({
      ingest,
      envs,
      telemetry: (e) => envTelemetry(e, !!provisioned[`${app}:${e.id}`], app),
      platform: platformSources,
    }),
    [ingest, envs, provisioned, app, platformSources],
  );

  // The widest range the picker offers: the newest runs in it hold every narrower range's, so a pick reads nothing new.
  const sinceIso = useMemo(() => new Date(now - TIME_RANGES['30d'].ms).toISOString(), [now]);
  const loadKey =
    env && telemetry
      ? `${envKey}:${platformSource?.id ?? CORE_SOURCE}:${telemetry.contentCaptured}:${telemetry.denied}`
      : '';
  const [loaded, setLoaded] = useState<{
    key: string;
    runs: TraceListItem[] | null;
    meta?: HubListMeta;
    error?: string;
    refused?: string;
  } | null>(null);

  const fetchRef = useRef({ env, telemetry, sourceCtx, scope, platformSource, sinceIso });
  useEffect(() => {
    fetchRef.current = { env, telemetry, sourceCtx, scope, platformSource, sinceIso };
  });

  useEffect(() => {
    const {
      env: currentEnv,
      telemetry: currentTelemetry,
      sourceCtx: currentSourceCtx,
      scope: currentScope,
      platformSource: currentPlatformSource,
      sinceIso: currentSinceIso,
    } = fetchRef.current;
    if (!currentEnv || !currentTelemetry || currentTelemetry.denied) return;
    let live = true;
    traceSourceFor(hub, currentSourceCtx)
      .listTraces(app, {
        env: currentEnv.id,
        scope: currentScope,
        since: currentSinceIso,
        ...(currentPlatformSource ? { source: currentPlatformSource.id } : {}),
      })
      .then(
        (list) => {
          if (!live) return;
          const meta = {
            source: list.source,
            contentCaptured: list.content_captured ?? false,
            bigQueryProvisioned: list.bigquery_provisioned ?? false,
            notes: list.notes,
          };
          setLoaded({ key: loadKey, runs: list.rows.map((row) => traceListItem(app, row, list.env)), meta });
        },
        (err: unknown) => {
          if (!live) return;
          const refused = err instanceof TraceSourceError && err.code === 'refused' ? err.message : undefined;
          setLoaded({
            key: loadKey,
            runs: null,
            error: err instanceof Error ? err.message : '',
            ...(refused ? { refused } : {}),
          });
        },
      );
    return () => {
      live = false;
    };
  }, [hub, app, loadKey, attempt]);

  const listFailed = loaded?.key === loadKey && loaded.runs === null;
  const listed = loaded?.key === loadKey ? loaded.runs : null;
  const listMeta = loaded?.key === loadKey ? loaded.meta : undefined;
  const listError = loaded?.key === loadKey ? loaded.error : undefined;
  const listRefused = loaded?.key === loadKey ? loaded.refused : undefined;

  const needsModels = useMemo(
    () => contributions.lenses.some((l) => l.listColumns?.length || l.listFilters?.length),
    [contributions],
  );
  const runs = listed;

  const showCache = useMemo(() => !!runs?.some((r) => (r.row.total_cached_tokens ?? 0) > 0), [runs]);
  const range = useMemo<TimeRange>(() => {
    if (pickedRange) return pickedRange;
    const first = RANGE_OPTIONS.find((o) => o.value !== '1h' && runs?.some((r) => inRange([r], o.value, now).length));
    return first?.value ?? '24h';
  }, [pickedRange, runs, now]);
  const windowed = useMemo(() => (runs ? inRange(runs, range, now) : []), [runs, range, now]);
  const searched = useMemo(() => windowed.filter((r) => matchesSearch(r, query)), [windowed, query]);
  const counts = useMemo(() => outcomeCounts(searched), [searched]);

  const models = useExtensionLensModels({ app, loadKey, needsModels, searched, sourceCtx, scope });
  const summary = useMemo(() => summarizeRuns(windowed, range, now), [windowed, range, now]);

  const [, setPreparedRev] = useState(0);
  useEffect(() => {
    const preparers = contributions.platform.filter((p) => p.prepare);
    if (!preparers.length || !runs?.length) return;
    let live = true;
    const refs = runs.map((r) => r.ref);
    void Promise.all(preparers.map((p) => p.prepare!(refs).catch(() => undefined))).then(() => {
      if (live) setPreparedRev((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [contributions, runs]);

  const [platformPatterns, setPlatformPatterns] = useState<{ key: string; patterns: Pattern[] }>({
    key: '',
    patterns: [],
  });
  const patternKey = searched.map((r) => r.ref.runId).join(',');
  const searchedRef = useRef(searched);
  useEffect(() => {
    searchedRef.current = searched;
  });

  useEffect(() => {
    const providers = contributions.platform.filter((p) => p.patternProvider);
    const currentSearched = searchedRef.current;
    if (!providers.length || !currentSearched.length) return;
    let live = true;
    const refs = currentSearched.map((r) => r.ref);
    void Promise.all(
      providers.map((p) =>
        p.patternProvider!(refs).then(
          (list) => list.filter((x) => x.count > 0).map((x) => ({ ...x, id: `${p.extensionId}:${x.id}` })),
          () => [] as Pattern[],
        ),
      ),
    ).then((lists) => {
      if (live) setPlatformPatterns({ key: patternKey, patterns: lists.flat() });
    });
    return () => {
      live = false;
    };
  }, [contributions, patternKey]);

  const patterns = useMemo(
    () => [
      ...failurePatterns(searched, (tool) => fill(TRACES_LIST_PATTERN_TOOL, { tool })),
      ...(platformPatterns.key === patternKey ? platformPatterns.patterns : []),
    ],
    [searched, platformPatterns, patternKey],
  );
  const activePattern = patterns.find((p) => p.id === pattern) ?? null;
  const shown = searched.filter(
    (r) => passes(r, countFilter, models) && (!activePattern || activePattern.runIds.includes(r.ref.runId)),
  );

  const filled = needsModels ? searched.filter((r) => models.has(r.ref.runId)).length : 0;
  const unopened = needsModels ? searched.length - filled : 0;
  const lensFilterActive = countFilter?.kind === 'extension' && lensFilterIds.has(countFilter.filter.id);
  const lensNote = !unopened
    ? ''
    : lensFilterActive
      ? fill(TRACES_LIST_LENS_FILTER_NOTE, { n: String(filled), total: String(searched.length) })
      : fill(TRACES_LIST_LENS_NOTE, { filled: String(filled), total: String(searched.length) });

  const toggleCount = (f: CountFilter) => setCountFilter((cur) => (filterKey(cur) === filterKey(f) ? null : f));

  const hubSourceLine = listMeta
    ? fill(TRACES_LIST_HUB_SOURCE_LINE, {
        source:
          TRACES_LIST_HUB_SOURCE_NAMES[listMeta.source] ??
          fill(TRACES_LIST_HUB_SOURCE_EXTENSION, { extension: extensionLabelFor(listMeta.source, agentRows.data ?? []) }),
        content: listMeta.contentCaptured ? ADK_TRACES_CONTENT_ON : ADK_TRACES_CONTENT_OFF,
      })
    : '';
  const sourceLine =
    !__ACC_DEMO__ || !samples
      ? hubSourceLine
      : platformSource
        ? fill(TRACES_LIST_SOURCE_PLATFORM, { source: platformSource.label })
        : env && telemetry
          ? fill(ADK_TRACES_SOURCE_LINE, {
              source: telemetry.source === 'bigquery' ? ADK_TRACES_SOURCE_BIGQUERY : ADK_TRACES_SOURCE_CLOUD_TRACE,
              retention: telemetry.source === 'bigquery' ? ADK_TRACES_RETENTION_BQ : ADK_TRACES_RETENTION_TRACE,
              content: telemetry.contentCaptured ? ADK_TRACES_CONTENT_ON : ADK_TRACES_CONTENT_OFF,
            })
          : '';

  const offerBigQuery = samples
    ? !telemetry?.denied && !platformSource && !telemetry?.bigQueryProvisioned
    : listMeta?.source === 'cloud_trace' && !listMeta.bigQueryProvisioned;

  if (!env || !telemetry) {
    if (samples) return null;
    const envPending = fleetLoading || agentRows.isLoading;
    const envSource: AsyncSource<boolean> = {
      data: envPending ? undefined : false,
      isPending: envPending,
      error: null,
      isEmpty: (ready) => !ready,
    };
    return (
      <AsyncSurface
        id={`${TRACES_ID}-env-gate`}
        source={envSource}
        resetKey={app}
        loading={{
          id: `${TRACES_ID}-loading`,
          shape: 'table',
          label: TRACES_LIST_LOADING,
          table: { columns: TRACES_LIST_SKELETON_COLUMNS },
        }}
        empty={{
          id: `${TRACES_ID}-no-env`,
          scene: 'traces',
          scope: 'page',
          title: TRACES_LIST_NO_ENV_TITLE,
          body: fill(TRACES_LIST_NO_ENV_BODY, { agent: app }),
          action: { label: ADK_PAGE_GO_DEPLOY, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app }) },
        }}
      >
        {() => null}
      </AsyncSurface>
    );
  }

  const isDenied = telemetry.denied;
  const isRefused = Boolean(listFailed && listRefused);
  const isListError = Boolean(listFailed && !listRefused);
  const runsLoading = !isDenied && !isRefused && !isListError && runs === null;
  const listErrorMessage = samples
    ? fill(TRACES_LIST_SOURCE_ERROR, {
        source:
          platformSource?.label ??
          (telemetry.source === 'bigquery' ? ADK_TRACES_SOURCE_BIGQUERY : ADK_TRACES_SOURCE_CLOUD_TRACE),
      })
    : fill(TRACES_LIST_HUB_ERROR, { agent: app, env: env.id, reason: listError ?? '' }).trim();

  const runsSource: AsyncSource<TraceListItem[], string> = {
    data: isDenied || isRefused ? [] : runsLoading || isListError ? undefined : (runs ?? []),
    isPending: runsLoading,
    error: isListError ? listErrorMessage : null,
    retry: () => {
      setLoaded(null);
      setAttempt((n) => n + 1);
    },
    isEmpty: (items) => isDenied || isRefused || items.length === 0,
  };

  const body = (
    <AsyncSurface
      id={TRACES_ID}
      source={runsSource}
      resetKey={loadKey}
      loading={{
        id: `${TRACES_ID}-loading`,
        shape: 'table',
        label: TRACES_LIST_LOADING,
        table: { columns: TRACES_LIST_SKELETON_COLUMNS },
      }}
      error={(msg, retryFn) => (
        <motion.div variants={cardClass} custom={sectionDelay(1)}>
          <ErrorState id={`${TRACES_ID}-error`} message={msg} onRetry={retryFn} />
        </motion.div>
      )}
      empty={() =>
        isDenied
          ? {
              id: `${TRACES_ID}-denied`,
              scene: 'unreachable',
              scope: 'page',
              title: fill(ADK_TRACES_DENIED_TITLE, { project: env.gcpProjectId }),
              body: ADK_TRACES_DENIED_BODY,
              command: `gcloud projects add-iam-policy-binding ${env.gcpProjectId} --member="user:$(gcloud config get-value account)" --role="roles/cloudtrace.user"`,
            }
          : isRefused
            ? {
                id: `${TRACES_ID}-refused`,
                scene: 'unreachable',
                scope: 'page',
                title: TRACES_LIST_REFUSED_TITLE,
                body: listRefused ?? '',
                action: { label: ACC_STAGE_CLEAR_FILTER, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app: '' }) },
              }
            : extensionAgent
              ? {
                  id: `${TRACES_ID}-empty`,
                  scene: 'traces',
                  scope: 'page',
                  title: tracesEmptyForExtension(app),
                  body: ACC_TRACES_EXT_EMPTY_BODY,
                  action: { label: ACC_EMPTY_OPEN_OVERVIEW, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app }) },
                }
              : {
                  id: `${TRACES_ID}-empty`,
                  scene: 'traces',
                  scope: 'page',
                  title: TRACES_LIST_EMPTY_TITLE,
                  body: fill(TRACES_LIST_EMPTY_BODY, { env: envLabelOf(env.id) }),
                  command: ADK_TRACES_LIST_V2_EMPTY_COMMAND,
                }
      }
      emptyWrap={(node) => (
        <motion.div variants={cardClass} custom={sectionDelay(1)}>
          {node}
        </motion.div>
      )}
    >
      {() => (
        <>
          <TracesSummary id={`${TRACES_ID}-summary`} summary={summary} />
          {patterns.length > 0 && (
            <Section id={`${TRACES_ID}-patterns`} title={TRACES_LIST_WHAT_WENT_WRONG} delay={sectionDelay(2)}>
              <TracesPatterns
                id={`${TRACES_ID}-pattern`}
                patterns={patterns}
                active={activePattern?.id ?? null}
                onToggle={(id) => setPattern((cur) => (cur === id ? null : id))}
              />
            </Section>
          )}
          <motion.div variants={cardClass} custom={sectionDelay(3)}>
            <SectionCard id={`${TRACES_ID}-card`}>
              <ScrollX>
                <ExtensionRunsTable
                  id={`${TRACES_ID}-table`}
                  runs={shown}
                  models={models}
                  columns={columns}
                  stableColumns={lensColumnIds}
                  showCache={showCache}
                  now={now}
                  onOpen={(run) =>
                    navigate(ROUTES.DEV_TOOLS_ADK_TRACES, {
                      app: run.ref.app || app,
                      env: env.id,
                      trace: run.ref.runId,
                    })
                  }
                />
              </ScrollX>
            </SectionCard>
            {lensNote && (
              <p id={`${TRACES_ID}-lens-note`} className="mt-2 body-small text-ui-on-surface-variant">
                {lensNote}
              </p>
            )}
          </motion.div>
        </>
      )}
    </AsyncSurface>
  );

  return (
    <section className="flex flex-col gap-6">
      <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY} className="flex flex-col gap-3">
        <div className="acc-touch-coarse flex flex-wrap items-center gap-3">
          <HeaderPortal slot="environment">
            <PillSelect
              id={`${TRACES_ID}-env`}
              label={ADK_TRACES_ENV_LABEL}
              compact
              value={env.id}
              onChange={(id) => {
                setEnvId(id);
                setCountFilter(null);
                setPattern(null);
              }}
              icon="layers"
              options={formatEnvOptions(envs)}
            />
          </HeaderPortal>
          {!telemetry.denied && platformSources.length > 0 && (
            <PillSelect
              id={`${TRACES_ID}-source-picker`}
              label={TRACES_LIST_SOURCE_LABEL}
              value={platformSource?.id ?? CORE_SOURCE}
              onChange={(id) => {
                setSourceId(id);
                setCountFilter(null);
                setPattern(null);
              }}
              icon="database"
              options={[
                {
                  value: CORE_SOURCE,
                  label:
                    telemetry.source === 'bigquery' ? ADK_TRACES_SOURCE_BIGQUERY : ADK_TRACES_SOURCE_CLOUD_TRACE,
                },
                ...platformSources.map((p) => ({ value: p.id, label: p.label })),
              ]}
            />
          )}
          {!telemetry.denied && (
            <>
              <HeaderPortal slot="controls">
                <RangeMenu id={`${TRACES_ID}-range`} value={range} onChange={setPickedRange} options={RANGE_OPTIONS} />
              </HeaderPortal>
              <HeaderSearch id={`${TRACES_ID}-search`} value={query} onChange={setQuery} placeholder={TRACES_LIST_SEARCH} />
              {OUTCOME_FILTERS.map(({ outcome, label }) => (
                <TracesCountFilter
                  key={outcome}
                  id={`${TRACES_ID}-filter-${outcome}`}
                  label={label}
                  count={counts[outcome]}
                  tone={OUTCOME_MARK[outcome].tone}
                  pressed={filterKey(countFilter) === `outcome:${outcome}`}
                  onToggle={() => toggleCount({ kind: 'outcome', outcome })}
                />
              ))}
              {extensionFilters.map((f) => (
                <TracesCountFilter
                  key={f.id}
                  id={`${TRACES_ID}-filter-${f.id}`}
                  label={
                    unopened && lensFilterIds.has(f.id)
                      ? f.label.split('{count}').join(fill(TRACES_LIST_FILTER_PARTIAL, { n: String(filled) }))
                      : f.label
                  }
                  count={searched.filter((r) => f.test(r.ref, models.get(r.ref.runId) ?? null)).length}
                  pressed={filterKey(countFilter) === `ext:${f.id}`}
                  onToggle={() => toggleCount({ kind: 'extension', filter: f })}
                />
              ))}
            </>
          )}
        </div>
        <p id={`${TRACES_ID}-source`} className="flex flex-wrap items-center gap-x-4 gap-y-1 body-small text-ui-on-surface-variant">
          <span>{sourceLine}</span>
          {offerBigQuery && <BigQueryAction id={`${TRACES_ID}-bigquery`} onClick={() => setBigQueryOpen(true)} />}
        </p>
        {(listMeta?.notes.length ?? 0) > 0 && (
          <section id={`${TRACES_ID}-notes`} aria-label={TRACES_LIST_HUB_NOTES} className="flex flex-col gap-1">
            {(() => {
              const keyOf = createKeyCounter();
              return listMeta?.notes.map((note) => (
                <p key={keyOf(note)} className="body-small text-ui-on-surface-variant">
                  {note}
                </p>
              ));
            })()}
          </section>
        )}
      </motion.div>
      {body}
      <BigQueryDialog
        id={`${TRACES_ID}-bigquery-dialog`}
        open={bigQueryOpen}
        env={env.id}
        project={env.gcpProjectId}
        onClose={() => setBigQueryOpen(false)}
        onProvisioned={() => {
          setProvisioned((p) => ({ ...p, [envKey]: true }));
          setBigQueryOpen(false);
        }}
      />
    </section>
  );
};
