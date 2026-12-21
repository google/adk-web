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

import React, { useMemo, useState } from 'react';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { TabToolbar, TAB_TOOLBAR_TEXT_CLASS, ToolbarAction } from '../../../ui/shared/canvas/TabToolbar.tsx';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { spansToAtif } from '../../../platform/traces/spansToAtif.ts';
import { spanKind } from '../../traces/thread.ts';
import { CanvasEmpty, focusPlaygroundComposer } from './CanvasEmpty.tsx';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { RunRef } from '../../../platform/traces/contract.ts';
import type { ViewMode } from '../../../platform/traces/modes.ts';
import { RunStatusLabel, TrajectoryView, type RunStatusShown, type TrajectoryViewProps } from '../../traces/trajectory/TrajectoryView.tsx';
import type { DeployedTrace } from '../useDeployedTrace.ts';
import { useCanvasTrajectory, type CanvasTrajectory as SharedCanvasTrajectory } from './useCanvasTrajectory.ts';
import {
  ACC_EMPTY_WRITE_PROMPT,
  ADK_TRACE_CLOUD_BODY,
  ADK_TRACE_CLOUD_TITLE,
  ADK_TRACE_DEPLOYED_DELAYED,
  ADK_TRACE_DEPLOYED_PROCESSING,
  ADK_TRACE_EMPTY_BODY,
  ADK_TRACE_EMPTY_TITLE,
  ADK_TRACE_EXPORTED_ATIF,
  ADK_TRACE_EXPORT_ATIF,
  ADK_TRACE_LOADING,
  ADK_TRACE_OPEN_FULL_PAGE,
  ADK_TRACE_UNAVAILABLE_BODY,
  ADK_TRACE_UNAVAILABLE_TITLE,
  adkTraceDeployedFrom,
} from '../../../copy.ts';

const ID = 'adk-trace';
import { RunPicker } from '../../../platform/shared/RunPicker.tsx';
export { RunPicker } from '../../../platform/shared/RunPicker.tsx';

export interface TraceTabProps {
  app: string;
  sessionId: string | null;
  events: AdkEvent[];
  /** The run to show: a reply's View trace passes its invocation. Defaults to the latest. */
  invocationId: string | null;
  /** Picking another run (`useAdkCanvasTabs`). */
  onInvocationChange: (id: string | null) => void;
  /** Read from the deployment (Try it): there is no local trace unless `sessionTrace` is true. */
  local: boolean;
  sessionTrace?: boolean;
  localTraces?: boolean;
  envId?: string;
  /**
   * A deployed chat (Try it): the trace read from the agent's telemetry by session id, shown in the same viewer as
   * Operate → Traces (`useDeployedTrace`). Deployed runtimes serve no live `/debug/trace`.
   */
  deployed?: DeployedTrace;
  /** Shared canvas ATIF trajectory (`useCanvasTrajectory`); omitted when rendered standalone in tests. */
  trajectory?: SharedCanvasTrajectory;
  /** Opens this session on Operate → Traces. */
  onOpenInTraces?: () => void;
  /**
   * "Replay from here": a new Playground chat that starts from this run's message. Absent on a deployed chat, a
   * running turn and a Live agent: no step offers it.
   */
  onReplay?: (request: ReplayStart) => void;
}

export interface ReplayStart {
  /** The run the message began; everything before it is history. */
  invocationId: string | null;
  prompt: string;
}

/**
 * The compact trajectory view in the canvas: drill-in always, with no facts line (`facts={false}`): the run's status is
 * the toolbar's quiet label (`onRunStatus`), and Waterfall | Context sit on the steps' own header row with the search.
 * The canvas is its frame, so the list and a step sit straight on it under the toolbar, with no wrapper or card of
 * their own (canvas rule 6a).
 */
const CanvasTrajectory: React.FC<{
  app: string;
  run: RunRef;
  model: AtifModel;
  invocationId?: string | null;
  replay?: TrajectoryViewProps['replay'];
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  onRunStatus: (status: RunStatusShown) => void;
}> = ({ app, run, model, invocationId, replay, mode, onModeChange, onRunStatus }) => (
  <TrajectoryView id={`${ID}-view`} app={app} run={run} model={model} initialInvocation={invocationId} replay={replay} mode={mode} onModeChange={onModeChange} facts={false} onRunStatus={onRunStatus} compact />
);

/** The toolbar's actions: Open full page and Export, both icon-only with their names as tooltips. */
const OpenFullPage: React.FC<{ onOpen?: () => void }> = ({ onOpen }) =>
  onOpen ? <ToolbarAction id={`${ID}-open-traces`} icon="open_in_new" label={ADK_TRACE_OPEN_FULL_PAGE} compact onClick={onOpen} /> : null;

const deployedStatusText = (d: DeployedTrace): string =>
  d.status === 'ready' ? adkTraceDeployedFrom(d.source) : d.status === 'delayed' ? (d.error ?? ADK_TRACE_DEPLOYED_DELAYED) : ADK_TRACE_DEPLOYED_PROCESSING;

/**
 * A deployed chat's trace: the turns from the chat's own events right away (times estimated), then the agent's
 * telemetry once ingested, in the one trajectory view. Open full page lands on the same trajectory's full page.
 */
const DeployedTraceBody: React.FC<{
  app: string;
  sessionId: string | null;
  invocationId: string | null;
  deployed: DeployedTrace;
  model: AtifModel | null;
  onOpenInTraces?: () => void;
}> = ({ app, sessionId, invocationId, deployed, model, onOpenInTraces }) => {
  const [view, setView] = useState<ViewMode>('waterfall');
  const [runStatus, setRunStatus] = useState<RunStatusShown | null>(null);
  const runRef = useMemo<RunRef | null>(() => (model && sessionId ? { app, runId: sessionId, source: 'playground', startedAt: model.summary.start ?? undefined } : null), [app, sessionId, model]);
  if (!sessionId || !deployed.tree) {
    return <CanvasEmpty id="adk-trace-empty" scene="traces" title={ADK_TRACE_EMPTY_TITLE} body={ADK_TRACE_EMPTY_BODY} />;
  }
  return (
    <>
      <TabToolbar
        id={`${ID}-toolbar`}
        start={
          <>
            <span id={`${ID}-deployed-status`} data-status={deployed.status} className={TAB_TOOLBAR_TEXT_CLASS}>
              {deployedStatusText(deployed)}
            </span>
            {model && runRef && runStatus && <RunStatusLabel id={`${ID}-status`} status={runStatus} />}
          </>
        }
        end={onOpenInTraces && <OpenFullPage onOpen={onOpenInTraces} />}
      />
      {model && runRef ? (
        <CanvasTrajectory key={`${sessionId}:${deployed.atif ? 'telemetry' : 'chat'}`} app={app} run={runRef} model={model} invocationId={invocationId} mode={view} onModeChange={setView} onRunStatus={setRunStatus} />
      ) : (
        <CanvasEmpty id="adk-trace-empty" scene="traces" title={ADK_TRACE_EMPTY_TITLE} body={ADK_TRACE_EMPTY_BODY} />
      )}
    </>
  );
};

const AdkTraceTabBody: React.FC<Omit<TraceTabProps, 'trajectory'> & { trajectory: SharedCanvasTrajectory }> = ({
  app,
  sessionId,
  events,
  invocationId,
  onInvocationChange,
  local,
  sessionTrace,
  deployed,
  trajectory,
  onOpenInTraces,
  onReplay,
}) => {
  const canTrace = sessionTrace ?? local;
  const { model: analyzed, raw: atif, runs, activeIndex, activeInvocationId, spanRun: run, fromHubLocal, loading } = trajectory;
  const prompts = useMemo(() => runs.map((r) => r.prompt ?? ''), [runs]);
  // The view's mode outlives a change of run (the view remounts per run).
  const [view, setView] = useState<ViewMode>('waterfall');
  const [runStatus, setRunStatus] = useState<RunStatusShown | null>(null);
  const [exportedAtif, setExportedAtif] = useState(false);
  const replay = useMemo<TrajectoryViewProps['replay']>(
    // A run the events don't name cannot be told from the ones before it (a fork's first run has no id of its own): not offered.
    () => (onReplay && activeInvocationId && events.some((e) => e.invocationId === activeInvocationId) ? { onReplay: ({ prompt }: { prompt: string }) => onReplay({ invocationId: activeInvocationId, prompt }) } : undefined),
    [onReplay, activeInvocationId, events],
  );
  const runRef = useMemo<RunRef | null>(
    () => (analyzed && sessionId ? { app, runId: String(atif?.session_id ?? sessionId), source: 'playground', startedAt: analyzed.summary.start ?? undefined } : null),
    [app, sessionId, atif, analyzed],
  );

  const exportAtifTrajectory = () => {
    const exportDoc = analyzed?.native?.document ?? atif;
    if (!run && !exportDoc) return;
    // The run's ATIF (single trajectory or bundle); fall back to converting the run's OTel spans to ATIF 2.0,
    // and only export raw span diagnostics (without an invalid ATIF schema_version) when no LLM/tool steps exist.
    const docTrajectories = exportDoc?.trajectories;
    const hasAtifSteps =
      !!exportDoc &&
      ((Array.isArray(exportDoc.steps) && exportDoc.steps.length > 0) ||
        (Array.isArray(docTrajectories) &&
          docTrajectories.some(
            (t) => t !== null && typeof t === 'object' && Array.isArray((t as { steps?: unknown }).steps) && (t as { steps: unknown[] }).steps.length > 0,
          )));
    const convertedSpans =
      !hasAtifSteps && run
        ? spansToAtif(
            run.rows.map((r) => r.span),
            { app, sessionId: sessionId || run.invocationId || 'session', invocationId: run.invocationId },
          )
        : null;
    const atifPayload = hasAtifSteps
      ? exportDoc
      : convertedSpans && convertedSpans.steps.length > 0
        ? convertedSpans
        : run
          ? {
              agent: app,
              session_id: sessionId,
              invocation_id: run.invocationId,
              total_duration_ms: run.totalMs,
              spans: run.rows.map((r) => ({
                span_id: r.span.span_id,
                name: r.span.name,
                kind: spanKind(r.span.name),
                duration_ms: r.durationMs,
                attributes: r.span.attributes,
              })),
            }
          : null;
    if (!atifPayload) return;
    navigator.clipboard?.writeText(JSON.stringify(atifPayload, null, 2)).catch(() => {});
    setExportedAtif(true);
    window.setTimeout(() => setExportedAtif(false), 2000);
  };

  if (deployed) {
    return <DeployedTraceBody app={app} sessionId={sessionId} invocationId={invocationId} deployed={deployed} model={analyzed} onOpenInTraces={onOpenInTraces} />;
  }
  if (!canTrace && !fromHubLocal) {
    return (
      <CanvasEmpty
        id="adk-trace-empty"
        scene="traces"
        title={local ? ADK_TRACE_UNAVAILABLE_TITLE : ADK_TRACE_CLOUD_TITLE}
        body={local ? ADK_TRACE_UNAVAILABLE_BODY : ADK_TRACE_CLOUD_BODY}
        action={!local && onOpenInTraces ? { label: ADK_TRACE_OPEN_FULL_PAGE, onClick: onOpenInTraces } : undefined}
      />
    );
  }

  const emptyRuns = !sessionId || (!loading && runs.length === 0 && !analyzed);
  const tracePending = !emptyRuns && (loading || (!run && !analyzed));
  const traceSource: AsyncSource<{ analyzed: AtifModel | null; runRef: RunRef | null } | null> = {
    data: emptyRuns ? null : tracePending ? undefined : { analyzed, runRef },
    isPending: tracePending,
    error: null,
    isEmpty: (ready) => !ready,
  };

  return (
    <AsyncSurface
      id={ID}
      source={traceSource}
      resetKey={`${app}:${sessionId ?? ''}:${activeInvocationId ?? ''}`}
      nested
      loading={{
        id: `${ID}-loading`,
        label: ADK_TRACE_LOADING,
        nested: true,
      }}
      empty={{
        id: 'adk-trace-empty',
        scene: 'traces',
        scope: 'section',
        nested: true,
        title: ADK_TRACE_EMPTY_TITLE,
        body: ADK_TRACE_EMPTY_BODY,
        action: { label: ACC_EMPTY_WRITE_PROMPT, onClick: focusPlaygroundComposer },
      }}
      emptyWrap={(node) => (
        <div className="flex flex-1 flex-col items-center justify-center px-4 pb-[8%]">
          {node}
        </div>
      )}
    >
      {(ready) =>
        ready ? (
          <>
            <TabToolbar
              id={`${ID}-toolbar`}
              start={
                <>
                  {runs.length > 0 && (
                    <RunPicker
                      runs={runs}
                      activeIndex={activeIndex}
                      prompts={prompts}
                      onPick={(i) => onInvocationChange(runs[i].invocationId ?? null)}
                    />
                  )}
                  {ready.analyzed && runStatus && <RunStatusLabel id={`${ID}-status`} status={runStatus} />}
                </>
              }
              end={
                <>
                  <OpenFullPage onOpen={onOpenInTraces} />
                  <ToolbarAction
                    id={`${ID}-export-atif`}
                    icon={exportedAtif ? 'check' : 'download'}
                    label={exportedAtif ? ADK_TRACE_EXPORTED_ATIF : ADK_TRACE_EXPORT_ATIF}
                    compact
                    onClick={exportAtifTrajectory}
                  />
                </>
              }
            />
            {ready.analyzed && ready.runRef ? (
              <CanvasTrajectory
                key={`${ready.runRef.runId}:${activeInvocationId ?? ''}`}
                app={app}
                run={ready.runRef}
                model={ready.analyzed}
                invocationId={fromHubLocal ? activeInvocationId : undefined}
                replay={replay}
                mode={view}
                onModeChange={setView}
                onRunStatus={setRunStatus}
              />
            ) : (
              <CanvasEmpty id="adk-trace-empty" scene="traces" title={ADK_TRACE_EMPTY_TITLE} body={ADK_TRACE_EMPTY_BODY} />
            )}
          </>
        ) : null
      }
    </AsyncSurface>
  );
};

const AdkTraceTabStandalone: React.FC<Omit<TraceTabProps, 'trajectory'>> = (props) => {
  const trajectory = useCanvasTrajectory({
    app: props.app,
    sessionId: props.sessionId,
    events: props.events,
    invocationId: props.invocationId,
    local: props.local,
    sessionTrace: props.sessionTrace,
    localTraces: props.localTraces,
    envId: props.envId,
    deployed: props.deployed,
  });
  return <AdkTraceTabBody {...props} trajectory={trajectory} />;
};

/**
 * The Trace tab: one run of the agent in the one trajectory view (Waterfall or Context; compact: drill-in, no Tokens or
 * Cost columns), sharing the canvas's ATIF trajectory (`useCanvasTrajectory`) with the Graph tab. A 44px toolbar
 * picks the run and says its status in one quiet word; Open full page and Export ATIF end it as icons.
 */
export const TraceTab: React.FC<TraceTabProps> = ({ trajectory, ...rest }) =>
  trajectory ? <AdkTraceTabBody {...rest} trajectory={trajectory} /> : <AdkTraceTabStandalone {...rest} />;
