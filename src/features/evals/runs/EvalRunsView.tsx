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

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useParams } from '../../../platform/core/state.ts';
import { useScope, useScopeLabel } from '../../../platform/navigation/scope.ts';
import { Freshness, PageFrame } from '../../../platform/shared/PageFrame.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { ExperimentsNotice } from '../experiments/ExperimentBits.tsx';
import { ReadingRuns, useExperimentsData, useExperimentsView } from '../experiments/useExperimentsView.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { AllAgentsRuns } from './AllAgentsRuns.tsx';
import { RUNS_ID, type EvalRunsContext } from './runsView.ts';
import { cliRunningEvalSnapshot, EvalRunProgress, useRunEvalLauncher } from '../dialogs/runEvalLauncher.tsx';
import {
  ADK_EXP_REFRESH_FAILED,
  ADK_EXP_TIMEOUT,
} from '../../../copy.ts';

/**
 * AdkEvalRunsView: the ADK's Eval runs page: All runs of the agent with its saved experiments, from the hub's
 * runs (`agents-cli eval runs list`, and each extension's evals hook). `?batch=` shows one batch's runs (an old
 * `?experiment=` folder link becomes a dataset or batch filter), `?exp=` a run's results (several compared), `&case=` a case on a page of its own
 * and `?task=` one case across runs. Run eval (the header's labeled action) starts `agents-cli eval run`
 * on the hub (`dialogs/runEvalLauncher.tsx`); ACC authors no dataset or case. An old `?run=` or `?compare=` link is rewritten to `?exp=` once the runs load, else it lands on the list;
 * an old `?trajectory=` becomes its trial's case page; an old `?tab=` lands on the list.
 * Keyed by the agent, so filters and search never carry from one agent to the
 * next. The views are `experiments/useExperimentsView.tsx`.
 *
 * `app` names the agent when the page sits inside another (a fleet's Eval runs tab); unset, it is the URL's agent.
 */
export const EvalRunsView: React.FC<{ app?: string }> = ({ app: given }) => {
  const scope = useScope();
  const { app: inUrl, params } = useParams();
  const hasDetail = Boolean(params.get('exp') || params.get('saved') || params.get('experiment') || params.get('task') || params.get('trajectory'));
  if (!given && !inUrl && scope.kind !== 'agent' && !hasDetail) {
    return <AllAgentsRuns />;
  }
  const app = given ?? inUrl;
  return <EvalRunsPage key={app} app={app} explicitApp={given} />;
};

const EvalRunsPage: React.FC<{ app: string; explicitApp?: string }> = ({ app, explicitApp }) => {
  const { app: urlApp, params, update } = useParams();
  const scope = useScope();
  const rawScopeLabel = useScopeLabel();
  const scopeLabel = scope.kind === 'agent' ? rawScopeLabel : (urlApp || rawScopeLabel);
  const experiments = useExperimentsData(app, true, true);
  const hubAgents = useHubAgents({ includeUnlisted: false });
  const agentRows = hubAgents.data?.rows ?? [];
  // Until the list and the agents rows have answered, "no runs" is not yet known; a failed list says so itself.
  const reading = experiments.runs.isLoading || hubAgents.isLoading || hubAgents.extensionsPending;
  const ctx: EvalRunsContext = { app, params, update };

  // Old links name runs (`run=R`, `compare=A,B`); a run's rows are the ones whose runId it is. Replaces the entry.
  const legacyRun = params.get('run');
  const legacyCompare = params.get('compare');
  const model = experiments.model;
  const fetching = experiments.query.isFetching;
  const refreshedFor = useRef<string | null>(null);
  const { refresh } = experiments;
  useEffect(() => {
    if (!model || (!legacyRun && !legacyCompare)) return;
    const idsOf = (runId: string) => model.runs.filter((e) => e.runId === runId).map((e) => e.runId);
    const groups = legacyRun ? [idsOf(legacyRun)] : (legacyCompare ?? '').split(',').filter(Boolean).map(idsOf);
    // A kept or cached list can predate the run the link names: wait for the live read before giving up on it.
    if (groups.some((g) => !g.length) && fetching) return;
    // The hub's cache can predate a run the CLI just wrote (its link): read past it once before giving up.
    const linkKey = legacyRun ?? legacyCompare;
    if (groups.some((g) => !g.length) && refreshedFor.current !== linkKey) {
      refreshedFor.current = linkKey;
      void refresh();
      return;
    }
    const ids = groups.flat();
    update({ run: null, compare: null, ...(ids.length ? { exp: ids.join(','), base: legacyCompare ? (groups[0][0] ?? null) : null } : {}) });
  }, [model, fetching, legacyRun, legacyCompare, update, refresh]);
  const view = useExperimentsView(ctx, experiments, true)!;
  const launcher = useRunEvalLauncher(app, agentRows, !hubAgents.isLoading && !hubAgents.extensionsPending, view.activeDataset);
  const empty = experiments.count === 0 && !experiments.runs.error && !experiments.query.error;

  // With no runs the list draws no notes of its own, so the route's notes (a skipped source) go above it.
  const showNotes = empty && !params.get('exp') && !params.get('saved') && experiments.notes.length > 0;
  const body =
    reading && experiments.count === 0 ? (
      <ReadingRuns id={`${RUNS_ID}-loading`} app={app} />
    ) : showNotes ? (
      <>
        <ExperimentsNotice id={`${RUNS_ID}-notes`} error={null} notes={experiments.notes} />
        {view.body}
      </>
    ) : (
      view.body
    );

  // The list's read error (a failed refresh over a kept list) shows inline above the list; the list stays.
  const onList = !!experiments.evals && !params.get('exp') && !params.get('saved') && !params.get('task');
  const refreshError = onList ? (experiments.query.error as Error | null) : null;
  // Run eval and the job's line sit on the list, empty or not (an agent with no runs gets Run eval too, CUJ-2.2.2).
  // CLI-started RUNNING runs share the same EvalRunProgress banner when ACC does not already own a job for the agent.
  const listed = onList || (empty && !params.get('exp') && !params.get('saved') && !params.get('task'));
  const cliRunning = !launcher.job ? (experiments.model?.runs.find((e) => !e.finished && !e.stopped) ?? null) : null;
  const progressBanner =
    launcher.progress ?? (cliRunning ? <EvalRunProgress agent={agentId(app)} job={cliRunningEvalSnapshot(agentId(app), cliRunning)} /> : null);
  const withProgress =
    listed && progressBanner ? (
      <>
        {progressBanner}
        {body}
      </>
    ) : (
      body
    );
  const shown = refreshError ? (
    <>
      <p id={`${RUNS_ID}-refresh-error`} role="alert" className="flex items-start gap-2 body-small text-ui-on-surface-variant">
        <span className="flex h-[1lh] shrink-0 items-center body-small">
          <Icon size={16} aria-hidden>
            error
          </Icon>
        </span>
        {(refreshError as { status?: number }).status === 504 ? ADK_EXP_TIMEOUT : fill(ADK_EXP_REFRESH_FAILED, { message: refreshError.message })}
      </p>
      {withProgress}
    </>
  ) : (
    withProgress
  );

  // Opening a case starts at its top; leaving it puts the cases back where they were. The place is kept as the list
  // scrolls: by the time a case has rendered the browser has already clamped it to the shorter page.
  const listScroll = useRef(0);
  const wasOpen = useRef(false);
  const lastCase = useRef<string | null>(null);
  const scroller = () => {
    const el = document.getElementById(RUNS_ID)?.firstElementChild;
    return el instanceof HTMLElement ? el : null;
  };
  useEffect(() => {
    const el = scroller();
    const onScroll = () => {
      if (!wasOpen.current && el) listScroll.current = el.scrollTop;
    };
    el?.addEventListener('scroll', onScroll, { passive: true });
    return () => el?.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    const el = scroller();
    const open = !!view.caseName;
    const closing = wasOpen.current && !open;
    if (el && (open || wasOpen.current)) el.scrollTop = open ? 0 : listScroll.current;
    // Focus follows the page: the top bar's Back when a case opens, the case's row when Back returns.
    if (open && !wasOpen.current) document.getElementById(ACC_BREADCRUMB_BACK_ID)?.focus({ preventScroll: true });
    if (closing && lastCase.current) document.getElementById(`adk-eval-exp-results-row-${lastCase.current}`)?.focus({ preventScroll: true });
    if (view.caseName) lastCase.current = view.caseName;
    wasOpen.current = open;
  }, [view.caseName]);

  return (
    <PageFrame
      id={RUNS_ID}
      title={view.title}
      scopeLabel={!view.back ? (explicitApp ?? scopeLabel) : undefined}
      back={view.back}
      subviewParents={view.subviewParents}
      actions={
        onList ? (
          <Freshness
            id={`${RUNS_ID}-hub`}
            updatedAt={experiments.query.dataUpdatedAt}
            refreshing={experiments.query.isFetching}
            disableWhileRefreshing
            onRefresh={() => void experiments.refresh()}
          />
        ) : (
          view.actions
        )
      }
      controls={view.controls}
      primary={listed ? launcher.action : view.primary}
      more={view.more}
      band={view.band}
    >
      {shown}
      {launcher.host}
    </PageFrame>
  );
};

export default EvalRunsView;

/** The page while its runs are read (the reading line over the page's skeleton), for a host that waits on the list itself. */
export { ReadingRuns as EvalRunsReading } from '../experiments/useExperimentsView.tsx';
