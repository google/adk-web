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

// Run eval from ACC (CUJ-2.1.3, CUJ-2.2.2): the Eval runs page's labeled Run eval action, the empty state's
// direct action for an agent with no runs, the New eval run dialog, and the page's line that follows the job until it
// ends. ACC starts the run through `agents-cli eval run` on the hub and authors nothing: no dataset, no case, no run
// delete. The action is off (with its reason) in Manager, on the team instance, and for an agent with no repo here.
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { useParams } from '../../../platform/core/state.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { claimLocalInvalidation, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { ADK_CONTENT_DELAY } from '../../../platform/shared/PageFrame.tsx';
import type { AgentRow, StartEvalRunOptions } from '../../../hub/index.ts';
import { refreshAgentEvals } from '../../../platform/evals/evalsSource.ts';
import { useSavedExperiments } from '../experiments/savedExperiments.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { runningHelp, runningProgressOf } from '../experiments/ExperimentBits.tsx';
import { NewEvalRunDialog } from './NewEvalRunDialog.tsx';
import { EvalRunOpener, openEvalRun } from './evalRunOpener.tsx';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import {
  cancelEvalRunJob,
  dismissEvalRunJob,
  isEvalRunActive,
  resumeEvalRunJob,
  startEvalRunJob,
  useEvalRunJob,
  type EvalRunJobSnapshot,
  type EvalRunProgressCallback,
  type EvalRunSettled,
} from './evalRunJobStore.ts';
import {
  ACC_EVAL_RUN_ACTION,
  ACC_EVAL_RUN_CANCEL,
  ACC_EVAL_RUN_CANCELLED,
  ACC_EVAL_RUN_CANCELLING,
  ACC_EVAL_RUN_DISMISS,
  ACC_EVAL_RUN_DONE,
  ACC_EVAL_RUN_DONE_PLAIN,
  ACC_EVAL_RUN_EXPERIMENT_TAG,
  ACC_EVAL_RUN_FAILED,
  ACC_EVAL_RUN_FAILED_PLAIN,
  ACC_EVAL_RUN_INCONCLUSIVE,
  ACC_EVAL_RUN_INTERRUPTED,
  ACC_EVAL_RUN_INTERRUPTED_ERROR,
  ACC_EVAL_RUN_OFF_MANAGER,
  ACC_EVAL_RUN_OFF_NO_REPO,
  ACC_EVAL_RUN_OFF_RUNNING,
  ACC_EVAL_RUN_OFF_TEAM,
  accEvalRunOffExtension,
  ACC_EVAL_RUN_OPEN,
  ACC_EVAL_RUN_PHASE_GENERATE,
  ACC_EVAL_RUN_PHASE_GRADE,
  ACC_EVAL_RUN_RUNNING,
  ACC_EVAL_RUN_START_FAILED,
  ACC_EVAL_RUN_STARTING,
  accEvalRunDoneTrials,
  accEvalRunInconclusiveErrors,
} from '../../../copy.ts';

const RUN_EVAL_ID = 'adk-eval-run-action';
/** The run result toast's id (its action is `adk-eval-snackbar-action`), kept from the old eval snackbar. */
const EVAL_TOAST_ID = 'adk-eval-snackbar';
const PROGRESS_ID = 'adk-eval-run-progress';

/** View-selecting query params whose change closes an open New eval run dialog (ignoring cosmetic/normalizer params like ?tab= or ?climb=). */
const EVAL_LAUNCHER_VIEW_PARAMS = ['app', 'datasetName', 'batch', 'savedExp', 'exp', 'saved', 'task', 'case', 'trajectory', 'run', 'compare'] as const;

function evalLauncherRouteKey(pathname: string, search: string): string {
  const sp = new URLSearchParams(search);
  return `${pathname}?${EVAL_LAUNCHER_VIEW_PARAMS.map((k) => `${k}=${sp.get(k) ?? ''}`).join('&')}`;
}

export interface RunEvalGate {
  /** The person can start a run of this agent here. */
  allowed: boolean;
  /** Why not, when not; null while the agent's rows are still read. */
  reason: string | null;
}

/**
 * Whether ACC may start an eval run of `app`: the hub refuses writes on the team instance (`refuse_writes`), Manager
 * writes nothing (as Deploy), and the command runs in the agent's local repo, so an agent with no `local` row can't.
 */
export function useRunEvalGate(app: string, rows: readonly AgentRow[], rowsKnown: boolean): RunEvalGate {
  const { params } = useParams();
  const caps = useCapabilities({ params });
  if (caps.isRemote) return { allowed: false, reason: ACC_EVAL_RUN_OFF_TEAM };
  if (!caps.canWrite) return { allowed: false, reason: ACC_EVAL_RUN_OFF_MANAGER };
  const agent = agentId(app);
  const own = rows.filter((r) => r.agent === agent);
  if (own.some((r) => r.target === 'local')) return { allowed: true, reason: null };
  if (!rowsKnown) return { allowed: false, reason: null };
  // An agent only an extension serves (an AX fleet's) has no repo to run in: its extension runs its evals.
  const served = own.length > 0 && own.every((r) => r.extension) ? own[0] : null;
  const by = served ? served.extension_label || served.extension : null;
  return { allowed: false, reason: by ? accEvalRunOffExtension(by) : ACC_EVAL_RUN_OFF_NO_REPO };
}

/** What the page draws for running evals, from one hook: the header action, the empty state's action, the dialog. */
export interface RunEvalLauncher {
  gate: RunEvalGate;
  job: EvalRunJobSnapshot | null;
  open: () => void;
  /** The header's labeled action, or nothing while the agent's rows are read. */
  action: React.ReactNode;
  /** The line that follows the job (running, then how it ended), or nothing. */
  progress: React.ReactNode;
  /** The dialog, and a run opener while the page shows (the shell mounts one too), mounted once by the page. */
  host: React.ReactNode;
}

export function useRunEvalLauncher(
  app: string,
  rows: readonly AgentRow[],
  rowsKnown: boolean,
  initialDataset?: string | null,
): RunEvalLauncher {
  const hub = useHubClient();
  const agent = agentId(app);
  const queryClient = useQueryClient();
  const base = useRunEvalGate(app, rows, rowsKnown);
  const job = useEvalRunJob(agent);
  const active = isEvalRunActive(job);
  const gate: RunEvalGate = base.allowed && active ? { allowed: false, reason: ACC_EVAL_RUN_OFF_RUNNING } : base;
  const location = useLocation();
  const routeKey = evalLauncherRouteKey(location.pathname, location.search);
  // Scope dialog open state to the logical view it opened on and clear it on route change so Back/Forward never reopens it.
  const [openRoute, setOpenRoute] = useState<string | null>(null);
  if (openRoute !== null && openRoute !== routeKey) setOpenRoute(null);
  const dialogOpen = openRoute !== null && openRoute === routeKey;

  // Once a job ends: read the runs list again (past the hub's cache) and say how it went, with the new run a click away.
  const onSettled = useCallback<EvalRunSettled>(
    (s) => {
      const affects = ['lifecycle', 'evals', 'signals', 'fleet_metrics', 'traces'] as const;
      const alreadyInvalidatedBySse = claimLocalInvalidation(affects, [s.agent]);
      const evalsAlreadyInvalidated =
        alreadyInvalidatedBySse.has(`evals:${s.agent}`) || alreadyInvalidatedBySse.has('evals:*');
      // Hub clears its runs cache before broadcasting SSE `invalidated`; when that event already arrived,
      // skip the duplicate `?refresh=1` read and keep `evalScope: 'all'` so `invalidateDomains` awaits the
      // in-flight SSE runs-list refetch instead of starting a second fetch.
      const refresh = evalsAlreadyInvalidated
        ? Promise.resolve(false)
        : refreshAgentEvals(queryClient, s.agent, hub);
      void refresh.then((refreshed) =>
        invalidateDomains(queryClient, hub, affects, {
          agents: [s.agent],
          alreadyInvalidatedBySse,
          evalScope: refreshed ? 'post-runs-refresh' : 'all',
        }),
      );
      const message = settledMessage(s);
      const runId = s.runId;
      // The toast pattern's inverse look (N1 keeps it), shown wherever the person is when the job ends.
      toast.show(message, {
        id: EVAL_TOAST_ID,
        variant: 'inverse',
        action: s.phase === 'succeeded' && runId ? { label: ACC_EVAL_RUN_OPEN, onClick: () => void openEvalRun(s.agent, runId) } : undefined,
      });
    },
    [hub, queryClient],
  );

  const onProgress = useCallback<EvalRunProgressCallback>(
    (s) => {
      void refreshAgentEvals(queryClient, s.agent, hub);
    },
    [hub, queryClient],
  );

  // A job this browser started and has not seen end keeps running on the hub: reopening the page follows it again.
  useEffect(() => {
    if (agent) resumeEvalRunJob(hub, agent, onSettled, onProgress);
  }, [hub, agent, onSettled, onProgress]);

  const open = useCallback(() => {
    if (gate.allowed) setOpenRoute(routeKey);
  }, [gate.allowed, routeKey]);
  const start = (options: StartEvalRunOptions) => void startEvalRunJob({ client: hub, agent, options, onSettled, onProgress });

  const button = (
    <Button id={RUN_EVAL_ID} variant="accent" size="ui-small" disabled={!gate.allowed} onClick={open} aria-describedby={gate.reason ? `${RUN_EVAL_ID}-why` : undefined}>
      {ACC_EVAL_RUN_ACTION}
    </Button>
  );
  const action =
    gate.allowed || gate.reason ? (
      gate.reason ? (
        <Tooltip content={gate.reason} placement="bottom" align="center">
          <span className="inline-flex">
            {button}
            <span id={`${RUN_EVAL_ID}-why`} className="sr-only">
              {gate.reason}
            </span>
          </span>
        </Tooltip>
      ) : (
        button
      )
    ) : null;

  return {
    gate,
    job,
    open,
    action,
    progress: job ? <EvalRunProgress agent={agent} job={job} /> : null,
    host: (
      <>
        {dialogOpen && (
          <NewEvalRunDialog app={app} open={dialogOpen} initialDataset={initialDataset} onClose={() => setOpenRoute(null)} onStart={start} />
        )}
        <EvalRunOpener />
      </>
    ),
  };
}

function settledMessage(s: EvalRunJobSnapshot): string {
  if (s.phase === 'succeeded') {
    if (s.verdict === 'INCONCLUSIVE') {
      return s.judgeErrors && s.judgeErrors > 0 ? accEvalRunInconclusiveErrors(s.judgeErrors) : ACC_EVAL_RUN_INCONCLUSIVE;
    }
    if (s.passed !== null && s.total) {
      const multi = (s.trialsPerCase !== null && s.trialsPerCase > 1) || (s.caseCount !== null && s.total > s.caseCount);
      return multi
        ? accEvalRunDoneTrials(s.passed, s.total, s.caseCount, s.trialsPerCase)
        : fill(ACC_EVAL_RUN_DONE, { passed: s.passed, total: s.total });
    }
    return ACC_EVAL_RUN_DONE_PLAIN;
  }
  if (s.phase === 'cancelled') return ACC_EVAL_RUN_CANCELLED;
  if (s.phase === 'interrupted') {
    return s.error ? fill(ACC_EVAL_RUN_INTERRUPTED_ERROR, { message: s.error }) : ACC_EVAL_RUN_INTERRUPTED;
  }
  return s.error ? fill(ACC_EVAL_RUN_FAILED, { message: s.error }) : ACC_EVAL_RUN_FAILED_PLAIN;
}

/** Build a read-only `EvalRunJobSnapshot` for a CLI-started `RUNNING` bundle so ACC renders one shared progress banner. */
export function cliRunningEvalSnapshot(agent: string, exp: EvalRun): EvalRunJobSnapshot {
  const progress = runningProgressOf(exp);
  return {
    agent,
    jobId: null,
    phase: 'running',
    step: progress?.grading ? 'grade' : 'generate',
    detail: runningHelp(exp),
    experimentId: null,
    runId: exp.runId,
    verdict: null,
    passed: null,
    total: progress?.scheduled ?? null,
    caseCount: exp.dataset.caseCount ?? null,
    trialsPerCase: exp.inference.trialsPerCase ?? null,
    judgeErrors: null,
    error: null,
    cancelling: false,
    attached: true,
  };
}

/**
 * The page's line for the agent's eval job, on the text inset above the list (as Deploy's "A deploy is running"): a
 * pulsing dot, the step and the command's latest line, and Cancel while it runs; then how it ended, with Open run and
 * Dismiss. A run that never started says why.
 */
export const EvalRunProgress: React.FC<{ agent: string; job: EvalRunJobSnapshot }> = ({ agent, job }) => {
  const savedQuery = useSavedExperiments(job.experimentId ? agent : '');
  const experimentLabel = job.experimentId
    ? (savedQuery.data?.find((e) => e.experiment_id === job.experimentId)?.display_name || job.experimentId)
    : null;
  const active = isEvalRunActive(job);
  const step = job.step === 'generate' ? ACC_EVAL_RUN_PHASE_GENERATE : job.step === 'grade' ? ACC_EVAL_RUN_PHASE_GRADE : null;
  const never = job.phase === 'failed' && !job.jobId;
  const title = active ? (job.phase === 'starting' ? ACC_EVAL_RUN_STARTING : ACC_EVAL_RUN_RUNNING) : never ? fill(ACC_EVAL_RUN_START_FAILED, { message: job.error ?? '' }) : settledMessage(job);
  const evalFailed =
    job.phase === 'succeeded' &&
    (job.verdict === 'FAIL' ||
      job.verdict === 'INCONCLUSIVE' ||
      (job.total !== null && job.total > 0 && job.passed !== null && job.passed < job.total));
  const zeroPassed =
    job.phase === 'succeeded' &&
    job.verdict !== 'INCONCLUSIVE' &&
    job.total !== null &&
    job.total > 0 &&
    job.passed === 0;
  const isErrorBanner = zeroPassed || job.phase === 'failed';
  const glyph =
    job.phase === 'succeeded'
      ? evalFailed
        ? 'warning'
        : 'check_circle'
      : job.phase === 'cancelled'
        ? 'cancel'
        : job.phase === 'interrupted'
          ? 'warning'
          : 'error';
  const hasProgressDetail = active && Boolean(step || job.detail);
  return (
    <motion.div
      variants={cardClass}
      custom={ADK_CONTENT_DELAY}
      id={PROGRESS_ID}
      role={isErrorBanner ? 'alert' : 'status'}
      data-phase={job.phase}
      data-tone={isErrorBanner ? 'error' : undefined}
      className={
        isErrorBanner
          ? 'flex flex-col gap-1 rounded-medium bg-ui-error-container px-4 py-3 body-medium text-ui-on-surface'
          : `flex flex-col gap-1 body-medium text-ui-on-surface ${ACC_TEXT_INSET}`
      }
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {active ? (
          <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-[color:var(--sys-color-accent-fixed)] motion-reduce:animate-none" />
        ) : (
          <Icon size={16} aria-hidden className={isErrorBanner ? 'shrink-0 text-ui-error' : 'shrink-0 text-ui-on-surface'}>
            {glyph}
          </Icon>
        )}
        <span id={`${PROGRESS_ID}-title`}>{title}</span>
        {experimentLabel && (
          <span id={`${PROGRESS_ID}-experiment`} className="text-ui-on-surface-variant">
            {fill(ACC_EVAL_RUN_EXPERIMENT_TAG, { name: experimentLabel })}
          </span>
        )}
        <span className="ms-auto flex items-center gap-2">
          {active && job.jobId && (
            <Button id={`${PROGRESS_ID}-cancel`} variant="on-surface" size="ui-small" disabled={job.cancelling} onClick={() => void cancelEvalRunJob(agent)}>
              {job.cancelling ? ACC_EVAL_RUN_CANCELLING : ACC_EVAL_RUN_CANCEL}
            </Button>
          )}
          {!active && job.phase === 'succeeded' && job.runId && (
            <Button id={`${PROGRESS_ID}-open`} variant="tonal-kit" size="ui-small" onClick={() => void openEvalRun(agent, job.runId!)}>
              {ACC_EVAL_RUN_OPEN}
            </Button>
          )}
          {!active && (
            <Button id={`${PROGRESS_ID}-dismiss`} variant="on-surface" size="ui-small" onClick={() => dismissEvalRunJob(agent)}>
              {ACC_EVAL_RUN_DISMISS}
            </Button>
          )}
        </span>
      </div>
      {hasProgressDetail && (
        <div
          id={`${PROGRESS_ID}-step-line`}
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 pl-5 body-small text-ui-on-surface-variant"
        >
          {step && <span id={`${PROGRESS_ID}-step`}>{step}</span>}
          {job.detail && (
            <span id={`${PROGRESS_ID}-detail`} className="min-w-0 truncate">
              {job.detail}
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
};
