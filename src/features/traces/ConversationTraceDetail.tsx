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
 * Stage 2 of the Conversation Traces experience: single trajectory inspection
 * (`TrajectoryPage`), J/K keyboard stepping, outline step-filling, JSON/ATIF export,
 * eval-case creation, and View Logs linking.
 */
import React, { useMemo, useState } from 'react';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP } from '../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts } from '../../contexts/accShortcuts.ts';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import type { AgentEnvironmentBinding } from '../../hub/fixtureEnvironments.ts';
import { staleFor } from '../../hub/index.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { useAppDeployments, useAppNavigate } from '../../platform/core/state.ts';
import { useExtensions } from '../../platform/extensions/index.ts';
import { useAgentEvals, useEvalTrajectory } from '../../platform/evals/evalsSource.ts';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import type { AtifModel } from '../../platform/traces/atifModel.ts';
import type { RunRef } from '../../platform/traces/contract.ts';
import { viewModeOf, viewParamOf } from '../../platform/traces/modes.ts';
import { sessionToAtif } from '../../platform/traces/spansToAtif.ts';
import { getSessionTrace } from './adkSessions.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { analyze } from './atif/analyze.ts';
import { openOutline, stepLoader } from './data/openTrace.ts';
import { defaultTraceSourceContext, traceSourceFor, TraceSourceError } from './data/traceSource.ts';
import { MakeEvalCaseDialog } from './MakeEvalCaseDialog.tsx';
import {
  telemetrySourceOf,
  trialBundleToAtif,
  type ConversationTraceRow,
  type TelemetrySourceInfo,
} from './tracesWaterfallModel.ts';
import { turnRowForInvocation } from './trajectory/model.ts';
import { TrajectoryPage } from './trajectory/TrajectoryPage.tsx';
import { TrajectorySkeleton, TrajectoryState } from './trajectory/TrajectoryStates.tsx';
import { useStepFill, type StepFill } from './trajectory/useStepFill.ts';
import type { TraceSessions } from './useTraceSessions.ts';
import type { UpdateSearchParams } from './useConversationTraceFilters.ts';
import {
  copyJsonToClipboard,
  downloadJsonFile,
  LOCAL_TIER_ENV,
  NODE_PARAM,
  TRACES_ID,
  TRAJECTORY_PARAM,
  VIEW_PARAM,
  type BuildViewLogsLink,
} from './tracesViewParams.ts';
import {
  ACC_TRAJ_UNREADABLE,
  ADK_NAV_TRACES,
  TRAJ_BACK_TO_TRACES,
  TRAJ_EXPIRED_BODY,
  TRAJ_EXPIRED_HEADING,
  TRAJ_EXPIRED_TITLE,
  TRAJ_LOADING,
  TRACES_LIST_REFUSED_TITLE,
} from '../../copy.ts';

export interface ConversationTraceDetailProps {
  app: string;
  env: AgentEnvironmentBinding | undefined;
  samples: boolean;
  activeEnvId: string;
  fleetLoading: boolean;
  data: TraceSessions;
  localTier: boolean;
  localTierLoading: boolean;
  allRows: readonly ConversationTraceRow[];
  filteredRows: readonly ConversationTraceRow[];
  sourceInfo: TelemetrySourceInfo;
  params: URLSearchParams;
  sessionParam: string | null;
  traceParam: string | null;
  atifRef: { runId: string; trajectoryId: string } | null;
  updateParams: UpdateSearchParams;
  openRow: (row: ConversationTraceRow) => void;
  backToList: () => void;
  buildViewLogsLink: BuildViewLogsLink;
}

export const ConversationTraceDetail: React.FC<ConversationTraceDetailProps> = ({
  app,
  env,
  samples,
  activeEnvId,
  fleetLoading,
  data,
  localTier,
  localTierLoading,
  allRows,
  filteredRows,
  sourceInfo,
  params,
  sessionParam,
  traceParam,
  atifRef,
  updateParams,
  openRow,
  backToList,
  buildViewLogsLink,
}) => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const extensions = useExtensions();
  const { mine: appDeployments } = useAppDeployments(app);

  // Eval trial trajectory support (`?atif=<runId>:<trajectoryId>`)
  const evalsQuery = useAgentEvals(app);
  const evalTrajQuery = useEvalTrajectory(
    app,
    atifRef?.runId ?? '',
    atifRef?.trajectoryId ?? '',
    Boolean(atifRef),
  );

  const activeRow = useMemo(() => {
    if (atifRef) return null;
    if (sessionParam) {
      const bySession = allRows.find((r) => r.sessionId === sessionParam);
      if (bySession) return bySession;
    }
    if (traceParam) {
      return allRows.find((r) => r.sessionId === traceParam || r.invocationIds.includes(traceParam)) ?? null;
    }
    return null;
  }, [atifRef, sessionParam, traceParam, allRows]);

  const detailLookupId = sessionParam ?? traceParam ?? null;
  const trajectoryParam = params.get(TRAJECTORY_PARAM) ?? undefined;
  const needsWireDetail =
    !atifRef &&
    Boolean(detailLookupId) &&
    Boolean(app) &&
    (!activeRow || Boolean(activeRow.wireOnly));

  const wireDetailQuery = useQuery({
    queryKey: ['adk', 'traces', 'wire-detail', app, env?.id ?? (localTier ? LOCAL_TIER_ENV : ''), detailLookupId ?? ''] as const,
    queryFn: async () => {
      const source = traceSourceFor(hub, defaultTraceSourceContext(app, {}, extensions));
      const read = { env: env?.id ?? (localTier ? LOCAL_TIER_ENV : undefined) };
      // The outline first; the whole document when the hub has no outline route, or for a child of a bundle.
      const light = await openOutline(source, app, detailLookupId!, { ...read, trajectory: trajectoryParam }).catch(() => null);
      return light ?? source.getTrace(app, detailLookupId!, read);
    },
    enabled: needsWireDetail && !samples && Boolean(env || localTier || data.source === 'cloud'),
    staleTime: localTier ? staleFor('live') : staleFor('detail'),
    retry: false,
  });

  const stepperRows = useMemo(() => {
    if (!activeRow) return [];
    return filteredRows.some((r) => r.sessionId === activeRow.sessionId) ? filteredRows : allRows;
  }, [activeRow, filteredRows, allRows]);

  const activeIndex = activeRow ? stepperRows.findIndex((r) => r.sessionId === activeRow.sessionId) : -1;
  const prevRow = activeIndex > 0 ? stepperRows[activeIndex - 1] : null;
  const nextRow = activeIndex >= 0 && activeIndex < stepperRows.length - 1 ? stepperRows[activeIndex + 1] : null;

  // J and K walk the traces in the list's order. Keyboard only: the page's header has no previous and next arrows. The
  // product's shortcut rule (`contexts/accShortcuts.ts`), and they pause while any dialog or menu is open.
  useAccShortcuts(
    [
      { keys: ACC_SHORTCUTS.nextTrace, skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu, when: () => !!nextRow, run: () => nextRow && openRow(nextRow) },
      { keys: ACC_SHORTCUTS.previousTrace, skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu, when: () => !!prevRow, run: () => prevRow && openRow(prevRow) },
    ],
    { enabled: Boolean(prevRow || nextRow) },
  );

  // Local sessions: the span tree `adk web` keeps beside the events has the real times and the request each call saw
  // (gone after it restarts); the events are the fallback, as on the run page.
  const localSpansQuery = useQuery({
    queryKey: ['adk', 'traces', 'session-spans', app, activeRow?.sessionId ?? ''] as const,
    queryFn: () => getSessionTrace(hub, app, activeRow!.sessionId),
    enabled: Boolean(activeRow && !activeRow.wireOnly && data.source === 'local' && !samples),
    staleTime: staleFor('detail'),
    retry: false,
  });

  const detailRecord = useMemo(() => {
    if (atifRef) {
      const run = evalsQuery.data?.runs.find((r) => r.runId === atifRef.runId);
      const trial = run?.trials.find((t) => t.trajectory_id === atifRef.trajectoryId);
      const raw = trialBundleToAtif(run, trial, evalTrajQuery.data);
      if (!raw) return null;
      const analyzed = analyze(raw, { trajectory: trajectoryParam });
      return {
        slug: atifRef.trajectoryId,
        raw,
        analyzed,
        startMs: trial?.started_at
          ? Date.parse(trial.started_at)
          : analyzed.ok && analyzed.model.summary.start
            ? analyzed.model.summary.start
            : null,
        trouble: trial?.exception ? trial.exception.slice(0, 32).toUpperCase() : null,
        troubleTone: trial?.exception ? ('error' as const) : null,
      };
    }
    if (activeRow && !activeRow.wireOnly && (activeRow.session.events?.length ?? 0) > 0) {
      const events = activeRow.session.events ?? [];
      const spans = localSpansQuery.data;
      // One invocation in the events names the whole run; spans of several runs carry their own.
      const invocations = [...new Set(events.map((e) => e.invocationId).filter(Boolean))] as string[];
      // The spans when they carry the messages, else the events with the spans' times (message capture off).
      const raw = sessionToAtif(events, spans ?? [], {
        app,
        sessionId: activeRow.sessionId,
        invocationId: invocations.length === 1 ? invocations[0] : undefined,
      });
      const analyzed = analyze(raw);
      return {
        slug: activeRow.slug,
        raw,
        // What was read: the session's events and the run's spans. Download JSON writes it; Download ATIF writes `raw`.
        source: { events, spans: spans ?? [] } as unknown,
        analyzed,
        startMs: activeRow.startSec * 1000,
        trouble: activeRow.trouble,
        troubleTone: activeRow.troubleTone,
      };
    }
    if (wireDetailQuery.data) {
      const raw = wireDetailQuery.data;
      const analyzed = analyze(raw, { trajectory: trajectoryParam });
      const startMs =
        activeRow?.startSec !== undefined
          ? activeRow.startSec * 1000
          : analyzed.ok && analyzed.model.summary.start
            ? analyzed.model.summary.start
            : null;
      return {
        slug: activeRow?.slug ?? detailLookupId ?? raw.session_id?.toString() ?? app,
        raw,
        analyzed,
        startMs,
        trouble: activeRow?.trouble ?? null,
        troubleTone: activeRow?.troubleTone ?? null,
      };
    }
    return null;
  }, [atifRef, evalsQuery.data, evalTrajQuery.data, activeRow, wireDetailQuery.data, detailLookupId, app, localSpansQuery.data, trajectoryParam]);

  const [evalCaseOpen, setEvalCaseOpen] = useState(false);

  const openedModel = detailRecord?.analyzed.ok ? detailRecord.analyzed.model : null;
  // A run opened from its outline reads a step's content when it opens (route 8c).
  const stepSource = useMemo(
    () =>
      openedModel?.partial && detailLookupId
        ? stepLoader(hub, app, detailLookupId, { env: env?.id ?? (localTier ? LOCAL_TIER_ENV : undefined) })
        : undefined,
    [hub, openedModel, app, detailLookupId, env?.id, localTier],
  );
  const stepFill = useStepFill(openedModel, stepSource, () => void wireDetailQuery.refetch());
  const detailModel = stepFill.model;
  // The eval case's model belongs to the run it was read for.
  const [evalRead, setEvalRead] = useState<{ run: string | null; model: AtifModel } | null>(null);
  const evalModel = evalRead && evalRead.run === detailLookupId ? evalRead.model : null;
  const effectiveDeploymentId = data.deploymentId ?? env?.deploymentId ?? appDeployments[0]?.id ?? null;

  const detailSourceDoc = detailRecord && 'source' in detailRecord ? detailRecord.source : undefined;
  // Download JSON is the source as read, only where that differs from the ATIF (a session's events and spans).
  const handleDownloadSource =
    detailSourceDoc !== undefined ? () => downloadJsonFile(detailSourceDoc, `${detailRecord?.slug || 'trace'}.json`) : undefined;
  // A run opened from its outline copies route 8's whole document, never the outline's light rows.
  const handleCopyJson = detailRecord
    ? () =>
        openedModel?.partial
          ? stepFill.document().then(copyJsonToClipboard)
          : copyJsonToClipboard(detailSourceDoc ?? openedModel?.native?.document ?? detailRecord.raw)
    : undefined;
  const handleDownloadJson = () => {
    if (!detailRecord) return;
    // A run opened from its outline holds light rows: the file is route 8's whole document.
    const done = (doc: unknown) => downloadJsonFile(doc, `${detailRecord.slug || 'trace'}.atif.json`);
    if (openedModel?.partial) void stepFill.document().then(done, () => {});
    else done(detailRecord.raw);
  };
  // An eval case needs every prompt and tool result, so a run opened from its outline is read whole first.
  const makeEvalCase = () =>
    void stepFill.whole().then(
      (whole) => {
        setEvalRead({ run: detailLookupId, model: whole });
        setEvalCaseOpen(true);
      },
      () => {},
    );

  const handleViewLogs = effectiveDeploymentId
    ? () =>
        navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, {
          app,
          ...buildViewLogsLink({
            deployment: effectiveDeploymentId,
            trace: detailLookupId,
            ...(activeRow ? { startSec: activeRow.startSec, durationMs: activeRow.durationMs } : {}),
          }),
        })
    : undefined;

  // Until the disk tier has answered, a local run is not yet known to come from it: no runtime-then-disk flicker.
  const localPending = activeEnvId === 'local' && !samples && localTierLoading;
  const detailLoading = atifRef
    ? evalsQuery.isLoading || evalTrajQuery.isLoading
    : localPending ||
      (needsWireDetail
        ? wireDetailQuery.isLoading || (fleetLoading && wireDetailQuery.isPending)
        : (data.loading && !activeRow) || localSpansQuery.isLoading);
  const wireDetailRefused =
    wireDetailQuery.error instanceof TraceSourceError && wireDetailQuery.error.code === 'refused'
      ? wireDetailQuery.error.message
      : null;
  // What was asked names the trace; the id stays one copy away in the facts line.
  const headerTitle =
    detailModel?.turns[0]?.ask || detailRecord?.slug || atifRef?.trajectoryId || sessionParam || traceParam || ADK_NAV_TRACES;
  const back = { label: ADK_NAV_TRACES, onClick: backToList };
  const frame = (children: React.ReactNode, title = headerTitle) => (
    <PageFrame id={TRACES_ID} title={title} back={back}>
      {children}
    </PageFrame>
  );

  type DetailRecord = NonNullable<typeof detailRecord>;
  const detailSource: AsyncSource<DetailRecord | null, unknown> = {
    data: wireDetailRefused
      ? null
      : detailLoading || (wireDetailQuery.isError && !detailRecord)
        ? undefined
        : detailRecord,
    isPending: !wireDetailRefused && detailLoading,
    error:
      !wireDetailRefused && !detailLoading && wireDetailQuery.isError && !detailRecord
        ? (wireDetailQuery.error ?? ACC_TRAJ_UNREADABLE)
        : null,
    retry: () => void wireDetailQuery.refetch(),
    isEmpty: (rec) => Boolean(wireDetailRefused) || rec === null,
  };

  return (
    <AsyncSurface
      id={TRACES_ID}
      source={detailSource}
      resetKey={`${app}:${activeEnvId}:${detailLookupId ?? ''}:${atifRef?.runId ?? ''}:${atifRef?.trajectoryId ?? ''}`}
      loading={{
        id: `${TRACES_ID}-loading`,
        label: TRAJ_LOADING,
        wrap: () => frame(<TrajectorySkeleton id={`${TRACES_ID}-loading`} />),
      }}
      error={(_err, retryFn) => frame(<TrajectoryState id={`${TRACES_ID}-error`} kind="error" onRetry={retryFn} />)}
      empty={() =>
        wireDetailRefused
          ? {
              id: `${TRACES_ID}-refused`,
              scene: 'unreachable',
              scope: 'page',
              title: TRACES_LIST_REFUSED_TITLE,
              body: wireDetailRefused,
              action: { label: TRAJ_BACK_TO_TRACES, onClick: backToList },
            }
          : {
              id: `${TRACES_ID}-not-found`,
              scene: 'search',
              scope: 'page',
              nested: true,
              title: TRAJ_EXPIRED_TITLE,
              body: TRAJ_EXPIRED_BODY,
              action: { label: TRAJ_BACK_TO_TRACES, onClick: backToList },
            }
      }
      emptyWrap={(node) => frame(node, wireDetailRefused ? headerTitle : TRAJ_EXPIRED_HEADING)}
    >
      {(readyRecord) => {
        if (!readyRecord) return null;
        if (!detailModel) {
          return frame(
            <p className="px-1 body-medium text-ui-on-surface-variant">
              {readyRecord.analyzed.ok === false
                ? `${ACC_TRAJ_UNREADABLE}: ${readyRecord.analyzed.error}`
                : ACC_TRAJ_UNREADABLE}
            </p>,
          );
        }

        // "Local files" names a run read from disk; a runtime-only session of the same list is still `adk web`'s.
        const detailSourceMeta = localTier && activeRow && !activeRow.wireOnly ? telemetrySourceOf(app, 'local') : sourceInfo;
        const run: RunRef = {
          app,
          runId: detailLookupId ?? readyRecord.slug,
          source: detailSourceMeta.kind,
          env: env?.id,
          startedAt: readyRecord.startMs ?? undefined,
        };

        return (
          <>
            <TrajectoryPage
              key={`${readyRecord.slug}|${trajectoryParam ?? ''}`}
              id={TRACES_ID}
              app={app}
              run={run}
              model={detailModel}
              title={headerTitle}
              back={back}
              status={readyRecord.troubleTone === 'error' ? 'failed' : undefined}
              onViewLogs={handleViewLogs}
              onOpenTrajectory={(id, replace) =>
                updateParams((p) => {
                  if (id) p.set(TRAJECTORY_PARAM, id);
                  else p.delete(TRAJECTORY_PARAM);
                  p.delete(NODE_PARAM);
                }, Boolean(replace))
              }
              onDownloadJson={handleDownloadSource}
              onCopyJson={handleCopyJson}
              onDownloadAtif={handleDownloadJson}
              onMakeEvalCase={makeEvalCase}
              fill={stepFill.model ? (stepFill as StepFill) : undefined}
              initialMode={params.get(VIEW_PARAM) ? viewModeOf(params.get(VIEW_PARAM)) : undefined}
              onModeChange={(mode) =>
                updateParams((p) => {
                  const view = viewParamOf(mode);
                  if (view) p.set(VIEW_PARAM, view);
                  else p.delete(VIEW_PARAM);
                }, true)
              }
              initialSelection={params.get(NODE_PARAM) ?? turnRowForInvocation(detailModel, traceParam)}
              onSelectionChange={(nodeId) =>
                updateParams((p) => {
                  if (nodeId) p.set(NODE_PARAM, nodeId);
                  else p.delete(NODE_PARAM);
                })
              }
            />
            <MakeEvalCaseDialog
              id={`${TRACES_ID}-eval-case`}
              open={evalCaseOpen}
              onClose={() => setEvalCaseOpen(false)}
              model={evalModel ?? detailModel}
              traceId={detailLookupId ?? readyRecord.slug}
            />
          </>
        );
      }}
    </AsyncSurface>
  );
};
