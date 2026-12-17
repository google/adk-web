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
 * Stage 1 of the Conversation Traces experience: page frame with time-range
 * and environment controls, status/empty states, volume & trouble histogram,
 * conversations table, and SQL / BigQuery dialogs.
 */
import React from 'react';
import { ROUTES } from '../../routes.ts';
import { ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';
import { createKeyCounter } from '../../ui/shared/listKey.ts';
import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import type { AgentEnvironmentBinding } from '../../hub/fixtureEnvironments.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { ErrorState, PageFrame, PillSelect } from '../../platform/shared/PageFrame.tsx';
import { CommandRow } from '../../platform/shared/CommandRow.tsx';
import { RangeMenu } from '../../platform/shared/RangeMenu.tsx';
import { BigQueryDialog } from './list/BigQueryDialog.tsx';
import { TracesHistogram, TracesHistogramSkeleton } from './TracesHistogram.tsx';
import { TracesTable, tracesSkeletonTable, type TraceFacet } from './TracesTable.tsx';
import { useStoredSortKey } from '../../ui/shared/table/useTableSort.ts';
import { TracesSqlDialog } from './TracesToolbar.tsx';
import type {
  ConversationTraceRow,
  HistogramBucket,
  TelemetrySourceInfo,
  TraceFacetCounts,
  TracesTimeWindow,
} from './tracesWaterfallModel.ts';
import {
  CUSTOM_WINDOW,
  fill,
  TRACES_ID,
  WINDOW_OPTIONS,
  type HubListMeta,
  type TraceEnvOption,
  type TracesRange,
} from './tracesViewParams.ts';
import {
  ACC_INSPECTOR_OPEN_PLAYGROUND,
  ACC_INSPECTOR_TRACES_EMPTY_BODY,
  ACC_INSPECTOR_TRACES_EMPTY_TITLE,
  ACC_STAGE_CLEAR_FILTER,
  ACC_TRACES_LOADING,
  ACC_TRACES_SWIM_SQL_TITLE,
  ADK_NAV_TRACES,
  ADK_PAGE_GO_DEPLOY,
  ADK_TRACES_DENIED_BODY,
  ADK_TRACES_DENIED_TITLE,
  ADK_TRACES_ENV_LABEL,
  TRACES_LIST_ADD_BIGQUERY,
  TRACES_LIST_HUB_ERROR,
  TRACES_LIST_HUB_NOTES,
  TRACES_LIST_NO_ENV_BODY,
  TRACES_LIST_NO_ENV_TITLE,
  TRACES_LIST_REFUSED_TITLE,
  TRACES_NO_TRAFFIC_BODY,
  TRACES_NO_TRAFFIC_TITLE,
  TRACES_OBS_OFF_BODY,
  TRACES_OBS_OFF_HISTORY_BODY,
  TRACES_OBS_OFF_LABEL,
  TRACES_OBS_ON_BODY,
  TRACES_OBS_ON_LABEL,
  TRACES_OBS_STATUS_ARIA,
  TRACES_OBS_WAITING_BODY,
  TRACES_OBS_WAITING_LABEL,
  TRACES_QUOTA_PATTERN,
  TRACES_QUOTA_RETRY_MS,
  TRACES_QUOTA_RETRYING,
  TRACES_TELEMETRY_AGENT_DISABLED_BODY,
  TRACES_TELEMETRY_API_DISABLED_BODY,
  TRACES_TELEMETRY_OFF_BODY,
  TRACES_TELEMETRY_OFF_TITLE,
} from '../../copy.ts';

export interface ConversationTracesListProps {
  app: string;
  env: AgentEnvironmentBinding | undefined;
  activeEnvId: string;
  envOptions: TraceEnvOption[];
  onEnvChange: (id: string) => void;
  sourceInfo: TelemetrySourceInfo;
  sqlQuery: string;
  wireMeta: HubListMeta | null;
  wireRefused: string | null;
  wireIsError: boolean;
  wireErrorMsg: string;
  firstLoad: boolean;
  noEnvInHub: boolean;
  onRetryWire: () => void;
  timeWindow: TracesTimeWindow;
  windowed: boolean;
  onWindowChange: (w: TracesTimeWindow) => void;
  onBrushWindow: (startMs: number, endMs: number) => void;
  onResetWindow: () => void;
  histogramBuckets: readonly HistogramBucket[];
  allRows: readonly ConversationTraceRow[];
  windowRows: readonly ConversationTraceRow[];
  filteredRows: readonly ConversationTraceRow[];
  facets: TraceFacetCounts;
  picks: {
    troubles: ReadonlySet<string>;
    agents: ReadonlySet<string>;
    tools: ReadonlySet<string>;
  };
  onPick: (facet: TraceFacet, next: Set<string>) => void;
  query: string;
  onQueryChange: (q: string) => void;
  nowMs: number;
  onClearFilters: () => void;
  onOpenRow: (row: ConversationTraceRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  sqlOpen: boolean;
  onSqlOpenChange: (open: boolean) => void;
  bqDialogOpen: boolean;
  onBqDialogOpenChange: (open: boolean) => void;
  onBqProvisioned: () => void;
  canOpenPlayground?: boolean;
}

export const ConversationTracesList: React.FC<ConversationTracesListProps> = ({
  app,
  env,
  activeEnvId,
  envOptions,
  onEnvChange,
  sourceInfo,
  sqlQuery,
  wireMeta,
  wireRefused,
  wireIsError,
  wireErrorMsg,
  firstLoad,
  noEnvInHub,
  onRetryWire,
  timeWindow,
  windowed,
  onWindowChange,
  onBrushWindow,
  onResetWindow,
  histogramBuckets,
  allRows,
  windowRows,
  filteredRows,
  facets,
  picks,
  onPick,
  query,
  onQueryChange,
  nowMs,
  onClearFilters,
  onOpenRow,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  sqlOpen,
  onSqlOpenChange,
  bqDialogOpen,
  onBqDialogOpenChange,
  onBqProvisioned,
  canOpenPlayground = true,
}) => {
  const navigate = useAppNavigate();
  const sortedByTrouble = useStoredSortKey(`${TRACES_ID}-table`) === 'trouble';

  // Telemetry source actions live in More, never a toolbar over the table.
  const listMore: MoreMenuItem[] = [
    ...(sourceInfo.kind === 'cloud-trace'
      ? [{ id: `${TRACES_ID}-add-bigquery`, label: TRACES_LIST_ADD_BIGQUERY, icon: 'database', onSelect: () => onBqDialogOpenChange(true) }]
      : []),
    ...(!sourceInfo.files
      ? [{ id: `${TRACES_ID}-sql`, label: ACC_TRACES_SWIM_SQL_TITLE, icon: 'code', onSelect: () => onSqlOpenChange(true) }]
      : []),
  ];

  const denied = env?.reconcile === 'denied';
  const refused = Boolean(wireRefused);
  const blockedError = !denied && !refused && wireIsError;
  const telemetry = wireMeta?.telemetry;
  const telemetryOff = telemetry?.state === 'off';
  const telemetryOffBody =
    telemetry?.reason === 'api_disabled'
      ? fill(TRACES_TELEMETRY_API_DISABLED_BODY, { project: telemetry.project ?? env?.gcpProjectId ?? '' })
      : telemetry?.reason === 'agent_telemetry_disabled' || telemetry?.reason === 'otel_sdk_disabled'
        ? TRACES_TELEMETRY_AGENT_DISABLED_BODY
        : TRACES_TELEMETRY_OFF_BODY;
  const loading = !denied && !refused && !blockedError && firstLoad;
  // Keep the histogram and search table mounted when a server-side search or custom brush returns zero rows.
  const filtered = Boolean(query.trim()) || windowed;
  const listSource: AsyncSource<readonly ConversationTraceRow[], Error> = {
    data: denied || refused ? [] : blockedError || loading ? undefined : allRows,
    isPending: loading,
    error: blockedError
      ? new Error(fill(TRACES_LIST_HUB_ERROR, { agent: app, env: env?.id ?? '', reason: wireErrorMsg }).trim())
      : null,
    retry: onRetryWire,
    filtered,
    isEmpty: (rows) => denied || refused || noEnvInHub || (rows.length === 0 && !filtered),
  };

  const hubNotes = wireMeta?.notes ?? [];
  const observability = wireMeta?.observability;
  const envLabel = env?.id ?? activeEnvId;
  const observabilityBody = !observability
    ? null
    : observability.state === 'waiting'
      ? fill(TRACES_OBS_WAITING_BODY, { env: envLabel })
      : observability.state === 'on'
        ? observability.dataset
          ? fill(TRACES_OBS_ON_BODY, { dataset: observability.dataset })
          : null
        : observability.reason === 'disabled_history_retained'
          ? fill(TRACES_OBS_OFF_HISTORY_BODY, { env: envLabel })
          : TRACES_OBS_OFF_BODY;
  const renderObservabilitySection = (populated: boolean) => {
    if (!observability || denied || refused || noEnvInHub || telemetryOff) return null;
    // Keep healthy populated BigQuery trace lists calm; only surface actionable states above the histogram.
    if (populated && observability.state === 'on') return null;
    return (
      <section
        id={`${TRACES_ID}-observability-status`}
        data-state={observability.state}
        aria-label={TRACES_OBS_STATUS_ARIA}
        className={
          observability.state === 'waiting'
            ? 'flex flex-col gap-1.5 rounded-medium bg-ui-warning-container px-4 py-3 text-ui-on-surface'
            : 'flex flex-col gap-1.5 rounded-medium bg-ui-surface-dim px-4 py-3 text-ui-on-surface'
        }
      >
        <p className="body-small-emphasized text-ui-on-surface">
          {observability.state === 'waiting'
            ? TRACES_OBS_WAITING_LABEL
            : observability.state === 'on'
              ? TRACES_OBS_ON_LABEL
              : TRACES_OBS_OFF_LABEL}
        </p>
        {observabilityBody && <p className="body-small text-ui-on-surface-variant">{observabilityBody}</p>}
        {observability.action_command && (
          <CommandRow id={`${TRACES_ID}-observability-command`} command={observability.action_command} />
        )}
      </section>
    );
  };
  const emptyObservabilitySection = renderObservabilitySection(false);
  const populatedObservabilitySection = renderObservabilitySection(true);
  const notesSection =
    hubNotes.length > 0 ? (
      <section id={`${TRACES_ID}-notes`} aria-label={TRACES_LIST_HUB_NOTES} className="flex flex-col gap-1 px-1">
        {(() => {
          const keyOf = createKeyCounter();
          return hubNotes.map((note) => (
            <p key={keyOf(note)} className="body-small text-ui-on-surface-variant">
              {note}
            </p>
          ));
        })()}
      </section>
    ) : null;

  return (
    <PageFrame
      id={TRACES_ID}
      title={ADK_NAV_TRACES}
      more={listMore}
      controls={
        <RangeMenu<TracesRange>
          id={`${TRACES_ID}-range`}
          value={windowed ? 'custom' : timeWindow}
          options={windowed ? [...WINDOW_OPTIONS, CUSTOM_WINDOW] : WINDOW_OPTIONS}
          onChange={(v) => {
            if (v !== 'custom') onWindowChange(v);
          }}
        />
      }
      environment={
        envOptions.length > 0 ? (
          <PillSelect
            id={`${TRACES_ID}-env`}
            label={ADK_TRACES_ENV_LABEL}
            compact
            value={activeEnvId}
            onChange={onEnvChange}
            icon="layers"
            options={envOptions}
          />
        ) : undefined
      }
    >
      <AsyncSurface
        id={TRACES_ID}
        source={listSource}
        resetKey={`${app}:${activeEnvId}`}
        loading={{
          id: `${TRACES_ID}-loading`,
          shape: 'table',
          label: ACC_TRACES_LOADING,
          table: tracesSkeletonTable(picks.troubles.size > 0 || sortedByTrouble),
          lead: <TracesHistogramSkeleton label={ACC_TRACES_LOADING} />,
        }}
        error={(err, retryFn) => (
          <ErrorState
            id={`${TRACES_ID}-error`}
            message={err.message}
            onRetry={retryFn ?? onRetryWire}
            retryAfterMs={TRACES_QUOTA_PATTERN.test(wireErrorMsg) ? TRACES_QUOTA_RETRY_MS : undefined}
            retryNote={TRACES_QUOTA_RETRYING}
          />
        )}
        empty={() =>
          env?.reconcile === 'denied'
            ? {
                id: `${TRACES_ID}-denied`,
                scene: 'unreachable',
                scope: 'page',
                title: fill(ADK_TRACES_DENIED_TITLE, { project: env.gcpProjectId }),
                body: ADK_TRACES_DENIED_BODY,
                command: `gcloud projects add-iam-policy-binding ${env.gcpProjectId} --member="user:$(gcloud config get-value account)" --role="roles/cloudtrace.user"`,
              }
            : wireRefused
              ? {
                  id: `${TRACES_ID}-refused`,
                  scene: 'unreachable',
                  scope: 'page',
                  title: TRACES_LIST_REFUSED_TITLE,
                  body: wireRefused,
                  action: { label: ACC_STAGE_CLEAR_FILTER, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app: '' }) },
                }
              : noEnvInHub
                ? {
                    id: `${TRACES_ID}-no-env`,
                    scene: 'traces',
                    scope: 'page',
                    title: TRACES_LIST_NO_ENV_TITLE,
                    body: fill(TRACES_LIST_NO_ENV_BODY, { agent: app }),
                    action: { label: ADK_PAGE_GO_DEPLOY, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app }) },
                  }
                : telemetryOff
                  ? {
                      id: `${TRACES_ID}-telemetry-off`,
                      scene: 'traces',
                      scope: 'page',
                      title: TRACES_TELEMETRY_OFF_TITLE,
                      body: telemetryOffBody,
                      ...(telemetry?.enable_command
                        ? { command: telemetry.enable_command }
                        : { action: { label: ADK_PAGE_GO_DEPLOY, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app }) } }),
                    }
                  : {
                      id: `${TRACES_ID}-empty`,
                      scene: 'traces',
                      scope: 'page',
                      title: telemetry?.state === 'enabled' ? TRACES_NO_TRAFFIC_TITLE : ACC_INSPECTOR_TRACES_EMPTY_TITLE,
                      body: telemetry?.state === 'enabled' ? TRACES_NO_TRAFFIC_BODY : ACC_INSPECTOR_TRACES_EMPTY_BODY,
                      ...(canOpenPlayground
                        ? {
                            action: {
                              label: ACC_INSPECTOR_OPEN_PLAYGROUND,
                              onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, { app }),
                            },
                          }
                        : {}),
                    }
        }
        emptyWrap={
          !denied && !refused && !noEnvInHub && !telemetryOff && (emptyObservabilitySection || notesSection)
            ? (node) => (
                <div className="flex flex-col gap-4">
                  {emptyObservabilitySection}
                  {notesSection}
                  {node}
                </div>
              )
            : undefined
        }
      >
        {() => (
          // The histogram (and the hub's notes on it), then the conversations table a section's 40px below (`ACC_SECTIONS`).
          <div className={ACC_SECTIONS}>
            <div className="flex flex-col gap-4">
              {populatedObservabilitySection}
              <TracesHistogram
                id={`${TRACES_ID}-histogram`}
                buckets={histogramBuckets}
                windowed={windowed}
                onBrush={onBrushWindow}
                onResetWindow={onResetWindow}
              />
              {notesSection}
            </div>

            <TracesTable
              id={`${TRACES_ID}-conversations`}
              tableId={`${TRACES_ID}-table`}
              allRows={allRows}
              windowRows={windowRows}
              filteredRows={filteredRows}
              facets={facets}
              picks={picks}
              onPick={onPick}
              query={query}
              onQueryChange={onQueryChange}
              nowMs={nowMs}
              onClearFilters={onClearFilters}
              onOpenRow={onOpenRow}
              hasMore={hasMore}
              loadingMore={loadingMore}
              onLoadMore={onLoadMore}
            />
          </div>
        )}
      </AsyncSurface>

      <TracesSqlDialog open={sqlOpen && !sourceInfo.files} onClose={() => onSqlOpenChange(false)} table={sourceInfo.table} sql={sqlQuery} />

      <BigQueryDialog
        id={`${TRACES_ID}-bigquery-dialog`}
        open={bqDialogOpen}
        env={env?.id ?? 'dev'}
        project={sourceInfo.project}
        onClose={() => onBqDialogOpenChange(false)}
        onProvisioned={onBqProvisioned}
      />
    </PageFrame>
  );
};
