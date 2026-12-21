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

// The case page of the experiments results page (`?exp=<run>&case=<case>`): one column, no side panel. The case
// header (candidate, its score and range, cost and time per trial, `‹ 1 of 3 ›` through the trials, status, metrics
// with the grader's comments, the producer's error and Langfuse trace, input, final message), then the trial's ATIF
// trajectory read from route 11c (the sample trials carry trimmed steps inline instead) in the one trajectory view:
// it opens on the first failing step. Criteria are rows with a score bar and the grader's comment.
// The first run of the page leads (a Compare opens its case). J and K walk the cases (the view owns the keys).
import React, { useMemo, useState } from 'react';
import { analyze } from '../../traces/atif/analyze.ts';
import type { AtifRaw } from '../../../platform/traces/atifModel.ts';
import type { RunRef } from '../../../platform/traces/contract.ts';
import { TraceDownloadButton } from '../../traces/run/TraceRunPage.tsx';
import type { ViewMode } from '../../../platform/traces/modes.ts';
import { TrajectorySkeleton, TrajectoryView } from '../../traces/trajectory/TrajectoryView.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { SectionHeader } from '../../../sdk/patterns/section-header/SectionHeader.tsx';
import { TileGroup, TileGroupTile } from '../../../sdk/patterns/tile-group/TileGroup.tsx';
import { ACC_CARD, ACC_CARD_FIGURE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
import { fillCornerClass } from '../../../ui/shared/calm/tileGroup.ts';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { ACC_FOCUS_RING, ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { cn } from '../../../lib/utils.ts';
import { EvalField, EvalUserBubble } from '../../../platform/evals/EvalBits.tsx';
import { EVAL_CODE_STYLE, fill } from '../../../platform/shared/evalFormat.ts';
import { Mono, metricTooltipLines, trialShort } from './ExperimentBits.tsx';
import type { EvalRun, TrialRecord } from '../../../platform/evals/evalRunModel.ts';
import { evalMetricDisplay, formatEvalMetricValue, monogram, runName, type MetricCatalogEntry, type TrialKind, type TrialRow } from '../../../platform/evals/experimentStats.ts';
import type { EvalTrajectoryDoc, EvalTrajectoryLabel } from '../../../hub/index.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useAppNavigate, useParams } from '../../../platform/core/state.ts';
import { evalSessionId } from '../../../platform/evals/evalSession.ts';
import { ROUTES } from '../../../routes.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { SubTabs, subTabPanelProps, type SubTab } from '../../../platform/shared/SubTabs.tsx';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { useEvalTrajectory } from '../../../platform/evals/evalsSource.ts';
import { baseOf, type ResultsContext } from './ExperimentResults.tsx';
import { EXP_ID } from './ExperimentsList.tsx';
import { AnnotateLabelDialog } from '../labels/AnnotateLabelDialog.tsx';
import { TrajectoryLabelsSection } from '../labels/TrajectoryLabelsSection.tsx';
import { labelMatchesTrial, stepLabelBadges, trialIndexOf, useEvalLabels } from '../labels/evalLabels.ts';
import {
  ADK_EXP_CASE_OPEN_PLAYGROUND,
  ADK_EXP_CASE_RUNS_LABEL,
  ADK_EXP_FACT_TRIAL,
  ADK_EXP_KIND_AGENT,
  ADK_EXP_KIND_EXCLUDED,
  ADK_EXP_KIND_INFRA,
  ADK_EXP_PEEK_INPUT,
  ADK_EXP_PEEK_NEXT,
  ADK_EXP_PEEK_NEXT_TRIAL,
  ADK_EXP_PEEK_NO_OUTPUT,
  ADK_EXP_PEEK_NO_SCORES,
  ADK_EXP_PEEK_BAR_MISSED,
  ADK_EXP_PEEK_BAR_MISSED_PLAIN,
  ADK_EXP_PEEK_TRIAL_FAILED,
  ADK_EXP_PEEK_NO_TRIAL,
  ADK_EXP_PEEK_OUTPUT,
  ADK_EXP_PEEK_PREV,
  ADK_EXP_PEEK_PREV_TRIAL,
  ADK_EXP_PEEK_TRIAL_OF,
  ADK_EXP_PEEK_ERROR,
  ADK_EXP_PEEK_LANGFUSE,
  ADK_EXP_TASK_OPEN,
  ADK_EXP_PEEK_TRAJECTORY_AGENT_ERROR,
  ADK_EXP_PEEK_TRAJECTORY_FAILED,
  ADK_EXP_PEEK_TRAJECTORY_FROM_LOG,
  ADK_EXP_PEEK_TRAJECTORY_LOADING,
  ADK_EXP_PEEK_TRAJECTORY_NONE,
  ADK_EXP_LABELS_BLIND_HIDDEN,
  ADK_EXP_LABELS_BLIND_REVEAL,
  trajBackToParent,
  LABEL_STATUS,
} from '../../../copy.ts';
import {
  ADK_EXP_CASE_STATUS_FAIL,
  ADK_EXP_CASE_STATUS_PASS,
  ADK_EXP_EVALUATION_SECTION,
  ADK_EXP_EXPLAIN,
  ADK_EXP_EXPLAIN_REGION,
  ADK_EXP_HIDE_EXPLAIN,
  ADK_EXP_PEEK_PASSED_LINE,
} from '../../../copy/eval.ts';

const CASE_ID = `${EXP_ID}-case`;

const KIND_LABEL: Partial<Record<TrialKind, string>> = { agent: ADK_EXP_KIND_AGENT, infra: ADK_EXP_KIND_INFRA, excluded: ADK_EXP_KIND_EXCLUDED };

/** Lowest score first, then the unscored ones, by trial id: the order the stepper walks. */
const orderedTrials = (rows: TrialRow[]) =>
  [...rows].sort(
    (a, b) => Number(a.value === null) - Number(b.value === null) || (a.value ?? 0) - (b.value ?? 0) || a.trial.trial.localeCompare(b.trial.trial),
  );

/** Coerce tool call arguments to a plain object (RFC 0004 `Action.arguments`). */
const objectArgs = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : v == null ? {} : { raw: v };

/** A trial's steps as a native ATIF 2.0 trajectory, so the case page draws the same trace views as Operate → Traces. */
function trialToAtif(exp: EvalRun, trial: TrialRecord): AtifRaw {
  const parsedStart = Date.parse(trial.started_at);
  const start = Number.isFinite(parsedStart) ? parsedStart : Date.now();
  const tid = trial.trajectory_id || trial.trial || 'trial';
  const steps = (trial.steps ?? []).map((s, i) => {
    const actions = (s.tool_calls ?? []).map((t, k) => ({
      action_id: `call-${i + 1}-${k + 1}`,
      type: 'tool',
      name: t.function_name || 'tool',
      arguments: objectArgs(t.arguments),
      ...(k === 0 && s.observation ? { output: [{ type: 'text', text: s.observation }] } : {}),
    }));
    const ts = new Date(start + i * 15_000).toISOString();
    return {
      step_id: i + 1,
      source: s.source,
      start_time: ts,
      content: s.message ? [{ type: 'text', text: s.message }] : [],
      ...(s.source === 'agent' && exp.candidate.model ? { model: { name: exp.candidate.model } } : {}),
      ...(actions.length ? { actions } : {}),
    };
  });
  return {
    schema_version: 'ATIF-v2.0',
    schema_kind: 'trajectory',
    trajectory_id: tid,
    session_id: tid,
    agent: { name: exp.candidate.harness || 'agent', ...(exp.candidate.model ? { model: { name: exp.candidate.model } } : {}) },
    steps,
  };
}

const NOTE = 'body-small text-ui-on-surface-variant';

// A trial's status names an outcome, not a reason: never shown as the error.
const STATUS_ONLY = new Set(['AGENT_ERROR', 'JUDGE_ERROR', 'INFRA_EXCLUDED']);

/**
 * Why an agents-cli trial failed when its trajectory read says nothing: the crash's `error`, or the judge's for a
 * judge failure. Only agents-cli writes its reason there; other runners' trials carry the message in the trajectory's
 * details (their `exception` is a type name), and an infrastructure exclusion's reason is not an error.
 */
function runReason(exp: EvalRun, row: TrialRow): string | null {
  if (exp.source !== 'agents-cli') return null;
  const reason = row.kind === 'agent' ? row.trial.exception : row.kind === 'excluded' ? row.trial.judge_error : null;
  return reason && !STATUS_ONLY.has(reason) ? reason : null;
}

/** What went wrong in an errored trial: the trajectory read's error and Langfuse trace, else the run's own reason. */
const TrialError: React.FC<{ id: string; details: EvalTrajectoryDoc['details'] | undefined; fallback: string | null }> = ({ id, details, fallback }) => {
  const message = details?.exception_message || fallback;
  return (
    <>
      {message && (
        <EvalField label={ADK_EXP_PEEK_ERROR}>
          <p id={`${id}-error`} className="whitespace-pre-wrap break-words body-small text-ui-on-surface" style={EVAL_CODE_STYLE}>
            {message}
          </p>
        </EvalField>
      )}
      {details?.langfuse_trace_id && (
        <p id={`${id}-langfuse`} className={cn(NOTE, 'break-all')} style={EVAL_CODE_STYLE}>
          {fill(ADK_EXP_PEEK_LANGFUSE, { id: details.langfuse_trace_id })}
        </p>
      )}
    </>
  );
};

/** What the case page draws for a trial: the route's ATIF, else (no document, none in it, or a failed read) the trial's inline steps. */
export function trialTrajectory(doc: EvalTrajectoryDoc | null | undefined, exp: EvalRun, trial: TrialRecord): AtifRaw | null {
  if (doc?.trajectory) return doc.trajectory as unknown as AtifRaw;
  return trial.steps?.length ? trialToAtif(exp, trial) : null;
}

/** Failure line when a criterion missed its pass bar; null for passing or ungraded metrics. */
function failedPassLine(
  pass: NonNullable<TrialRecord['passes']>[string] | undefined,
  opts?: { binaryTrialWithoutRunBar?: boolean; unit?: string | null; scale?: readonly [number, number] | null },
): string | null {
  if (!pass || pass.passed) return null;
  if (opts?.binaryTrialWithoutRunBar) return ADK_EXP_PEEK_TRIAL_FAILED;
  if (typeof pass.threshold !== 'number') return ADK_EXP_PEEK_BAR_MISSED_PLAIN;
  return fill(ADK_EXP_PEEK_BAR_MISSED, { threshold: formatEvalMetricValue(pass.threshold, opts?.unit, opts?.scale) });
}

/**
 * The trial's criteria rendered as a full-width TileGroup: failing metrics first, then headline and passing metrics,
 * keeping every tile uniform height with provenance in `HoverCard` and long judge rationales behind an explicit `Explain` disclosure.
 */
export const Criteria: React.FC<{ id: string; trial: TrialRecord; headline: string; exp?: EvalRun; catalog?: readonly MetricCatalogEntry[] }> = ({ id, trial, headline, exp, catalog }) => {
  const entries = useMemo(
    () =>
      Object.entries(trial.rewards ?? {}).sort(([a, x], [b, y]) => {
        const aFail = trial.passes?.[a]?.passed === false ? 0 : 1;
        const bFail = trial.passes?.[b]?.passed === false ? 0 : 1;
        if (aFail !== bFail) return aFail - bFail;
        if (a === headline && b !== headline) return -1;
        if (b === headline && a !== headline) return 1;
        return x - y;
      }),
    [trial.rewards, trial.passes, headline],
  );
  const defaultExplain = useMemo(
    () => entries.find(([name]) => trial.passes?.[name]?.passed === false && Boolean(trial.comments?.[name]?.trim()))?.[0] ?? null,
    [entries, trial.passes, trial.comments],
  );
  const [pickedExplain, setPickedExplain] = useState<{ trial: string | undefined; metric: string | null } | null>(null);
  const openMetric = pickedExplain && pickedExplain.trial === trial.trial ? pickedExplain.metric : defaultExplain;

  if (!entries.length) return <p className="body-medium text-ui-on-surface-variant">{ADK_EXP_PEEK_NO_SCORES}</p>;

  const activeMetric = openMetric && trial.comments?.[openMetric]?.trim() ? openMetric : null;
  const activeComment = activeMetric ? trial.comments?.[activeMetric]?.trim() : null;
  const explanationId = `${id}-explanation`;

  return (
    <div className={cn('flex min-w-0 flex-col', ACC_GROUP_GAP)}>
      <TileGroup id={`${id}-criteria`} label={ADK_EXP_EVALUATION_SECTION} fill below={Boolean(activeComment)}>
        {entries.map(([name, value]) => {
          const pass = trial.passes?.[name];
          const display = evalMetricDisplay(exp ? [exp] : [], name, value, catalog);
          const binaryTrialWithoutRunBar =
            !!pass &&
            !!exp &&
            typeof exp.metricsByName.get(name)?.threshold !== 'number' &&
            pass.threshold === 1 &&
            (value === 0 || value === 1);
          const failLine = failedPassLine(pass, { binaryTrialWithoutRunBar, unit: display.unit, scale: display.scale });
          const passLine =
            pass?.passed === true && typeof pass.threshold === 'number' && !binaryTrialWithoutRunBar
              ? fill(ADK_EXP_PEEK_PASSED_LINE, { threshold: formatEvalMetricValue(pass.threshold, display.unit, display.scale) })
              : null;
          const hoverBullets = [
            passLine,
            ...metricTooltipLines(exp ? [exp] : [], name, catalog),
          ].filter((line): line is string => Boolean(line));
          const comment = trial.comments?.[name]?.trim();
          const slug = name.replace(/[^\w-]/g, '-');
          const expanded = activeMetric === name;
          return (
            <TileGroupTile
              key={name}
              id={`${id}-criterion-${slug}`}
              title={
                <span className="min-w-0 truncate" style={EVAL_CODE_STYLE}>
                  {name}
                </span>
              }
              figure={
                <span
                  data-passed={pass ? String(pass.passed) : undefined}
                  className={cn(ACC_CARD_FIGURE, pass?.passed === false ? 'text-ui-error' : 'text-ui-on-surface')}
                >
                  {display.formatted}
                </span>
              }
              hover={hoverBullets.length ? { title: name, bullets: hoverBullets } : undefined}
            >
              {failLine && (
                <span data-criterion-miss="" className="body-small text-ui-error">
                  {failLine}
                </span>
              )}
              {comment && (
                <button
                  id={`${id}-explain-${slug}`}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={explanationId}
                  onClick={() => setPickedExplain({ trial: trial.trial, metric: expanded ? null : name })}
                  className={cn(
                    'mt-auto inline-flex w-fit items-center rounded-extra-small body-small text-ui-on-surface-variant transition-colors duration-short3 ease-standard hover:text-ui-on-surface',
                    ACC_FOCUS_RING,
                  )}
                >
                  {expanded ? ADK_EXP_HIDE_EXPLAIN : ADK_EXP_EXPLAIN}
                </button>
              )}
            </TileGroupTile>
          );
        })}
      </TileGroup>
      {activeMetric && activeComment && (
        <div
          id={explanationId}
          role="region"
          aria-label={ADK_EXP_EXPLAIN_REGION}
          className={cn(ACC_CARD, fillCornerClass({ ss: false, se: false, es: true, ee: true }))}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="body-medium-emphasized text-ui-on-surface" style={EVAL_CODE_STYLE}>
              {activeMetric}
            </span>
          </div>
          <p className="whitespace-pre-wrap body-medium text-ui-on-surface">{activeComment}</p>
        </div>
      )}
    </div>
  );
};

/** What the URL holds for the case page besides the case: the compared run (`?caseRun=`), the trial (`?trial=`, its short id), the open step (`?step=`), and blind review (`?blind=1`). */
export interface CaseUrl {
  caseRun?: string | null;
  trial: string | null;
  step: number | null;
  /** The trajectory's mode (`?view=`): Tree is the default and leaves the URL clean. */
  view: ViewMode | null;
  /** When true (`?blind=1`), hides automated judge scores during human review and records `judge_visible: false`. */
  blind?: boolean;
  set: (patch: { caseRun?: string | null; trial?: string | null; step?: number | null; view?: ViewMode | null; blind?: boolean }) => void;
}

const isTrial = (row: TrialRow, wanted: string | null | undefined) => !!wanted && (row.trial.trial === wanted || trialShort(row.trial.trial) === wanted);

/** What the page shows for a case: the chosen (or baseline) run's trials in the stepper's order, the one in view (the URL's, else the lowest-scoring), and its trajectory read. */
export function useCase(c: ResultsContext | null, app: string, name: string | null, trial: string | null, runId?: string | null) {
  const exp = c ? ((runId ? c.exps.find((e) => e.runId === runId) : null) ?? baseOf(c)) : null;
  const stats = c && exp && name ? c.model.stats(exp, c.headline).cases.get(name) : undefined;
  const trials = orderedTrials(stats?.rows ?? []);
  const row = trials.find((r) => isTrial(r, trial)) ?? trials[0];
  // Read through `evalsSource`'s one trajectory key: a trajectory already read for this trial is not asked for again.
  const fetched = useEvalTrajectory(app, exp?.runId ?? '', row?.trial.trajectory_id ?? '', !!row);
  const loaded = useMemo(() => {
    if (!exp || !row || fetched.isLoading) return null;
    const raw = trialTrajectory(fetched.data, exp, row.trial);
    if (!raw) return null;
    const parsed = analyze(raw);
    if (!parsed.ok || parsed.model.steps.length === 0) return null;
    const ref: RunRef = { app, runId: row.trial.trajectory_id, source: 'eval', startedAt: Date.parse(row.trial.started_at) };
    return { ref, model: parsed.model };
    // Keyed on what the trajectory is, not on object identities: a list read again must not rebuild the model and close the open step.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on trajectory identity, not wrapper object identities.
  }, [app, exp?.runId, row?.trial.trajectory_id, fetched.data, fetched.isLoading]);
  return { exp, stats, trials, row, fetched, loaded };
}

export type CaseView = ReturnType<typeof useCase>;

/** The header's icons: the case across runs, then the previous and next case in the table's order. */
export const CaseActions: React.FC<{ prev: string | null; next: string | null; onOpen: (name: string) => void; onTask: () => void }> = ({ prev, next, onOpen, onTask }) => (
  <>
    <HeaderIconButton id={`${CASE_ID}-task`} icon="timeline" label={ADK_EXP_TASK_OPEN} onClick={onTask} />
    <HeaderIconButton id={`${CASE_ID}-prev`} icon="keyboard_arrow_up" label={ADK_EXP_PEEK_PREV} disabled={!prev} onClick={() => prev && onOpen(prev)} />
    <HeaderIconButton id={`${CASE_ID}-next`} icon="keyboard_arrow_down" label={ADK_EXP_PEEK_NEXT} disabled={!next} onClick={() => next && onOpen(next)} />
  </>
);

/** Opens the trial's session in the Playground, read only, from the ADK events its run bundle kept. */
const OpenEvalSessionButton: React.FC<{ app: string; runId: string; trajectoryId: string }> = ({ app, runId, trajectoryId }) => {
  const navigate = useAppNavigate();
  return (
    <Button
      id={`${CASE_ID}-playground`}
      variant="tonal-kit"
      size="ui-small"
      onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, { app, session: evalSessionId(runId, trajectoryId) })}
    >
      {ADK_EXP_CASE_OPEN_PLAYGROUND}
    </Button>
  );
};

/** The header's Download menu and Open in Playground when the trial kept its events. */
export const caseTraceControls = (view: CaseView) =>
  view.loaded
    ? {
        actions: <TraceDownloadButton id={CASE_ID} model={view.loaded.model} run={view.loaded.ref} />,
        primary:
          view.fetched.data?.adk_events_available && view.exp && view.row ? (
            <OpenEvalSessionButton app={view.loaded.ref.app} runId={view.exp.runId} trajectoryId={view.row.trial.trajectory_id} />
          ) : undefined,
      }
    : {};

/**
 * The trial in view: compact inline FactList strip (Status + conditional multi-trial stepper),
 * full-width Evaluation TileGroup with judge rationales, error note, and input/output blocks.
 */
const CaseHeader: React.FC<{ c: ResultsContext; view: CaseView; name: string; url: CaseUrl }> = ({ c, view, name, url }) => {
  const { exp, stats, trials, row, fetched } = view;
  const input = c.exps.flatMap((e) => e.cases.get(name) ?? []).find((t) => t.input)?.input;
  if (!exp) return null;
  if (!stats || !row) return <p id={`${CASE_ID}-header`} className="body-medium text-ui-on-surface-variant">{ADK_EXP_PEEK_NO_TRIAL}</p>;
  const at = trials.indexOf(row);
  const shortTrial = trialShort(row.trial.trial);
  const anyMetricFailed = Object.values(row.trial.passes ?? {}).some((p) => !p.passed);
  const statusWord =
    row.kind !== 'ok' && KIND_LABEL[row.kind]
      ? KIND_LABEL[row.kind]!
      : anyMetricFailed
        ? ADK_EXP_CASE_STATUS_FAIL
        : ADK_EXP_CASE_STATUS_PASS;
  const badStatus = row.kind !== 'ok' || anyMetricFailed;
  const trialText = (
    <span className="inline-flex min-w-0 max-w-full" style={EVAL_CODE_STYLE}>
      <TruncatedText
        id={`${CASE_ID}-trial-id`}
        text={shortTrial}
        className="body-medium text-ui-on-surface-variant"
      />
    </span>
  );
  return (
    <div id={`${CASE_ID}-header`} className="flex min-w-0 flex-col gap-6">
      <div className="border-b border-[color:var(--acc-card-edge)] pb-4">
        <FactList id={`${CASE_ID}-facts`} layout="inline">
          <Fact label={LABEL_STATUS} valueClassName={badStatus ? 'text-ui-error' : undefined}>
            <span id={`${CASE_ID}-status`}>{statusWord}</span>
          </Fact>
          {trials.length > 1 && (
            <Fact label={ADK_EXP_FACT_TRIAL}>
              <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
                <HeaderIconButton id={`${CASE_ID}-tprev`} icon="chevron_left" label={ADK_EXP_PEEK_PREV_TRIAL} disabled={at <= 0} onClick={() => url.set({ trial: trialShort(trials[at - 1].trial.trial), step: null })} />
                <span id={`${CASE_ID}-tcount`} className="body-medium tabular-nums text-ui-on-surface">
                  {fill(ADK_EXP_PEEK_TRIAL_OF, { n: at + 1, total: trials.length })}
                </span>
                <HeaderIconButton
                  id={`${CASE_ID}-tnext`}
                  icon="chevron_right"
                  label={ADK_EXP_PEEK_NEXT_TRIAL}
                  disabled={at >= trials.length - 1}
                  onClick={() => url.set({ trial: trialShort(trials[at + 1].trial.trial), step: null })}
                />
                {shortTrial !== row.trial.trial ? (
                  <Tooltip content={row.trial.trial} placement="top" align="start">
                    {trialText}
                  </Tooltip>
                ) : (
                  trialText
                )}
              </span>
            </Fact>
          )}
        </FactList>
      </div>
      <SectionHeader id={`${CASE_ID}-evaluation`} title={ADK_EXP_EVALUATION_SECTION}>
        {url.blind ? (
          <div id={`${CASE_ID}-blind-notice`} className="flex flex-wrap items-center gap-3 py-1">
            <span className="body-medium text-ui-on-surface-variant">{ADK_EXP_LABELS_BLIND_HIDDEN}</span>
            <button
              id={`${CASE_ID}-blind-reveal`}
              type="button"
              className={ACC_TEXT_ACTION_SMALL}
              onClick={() => url.set({ blind: false })}
            >
              {ADK_EXP_LABELS_BLIND_REVEAL}
            </button>
          </div>
        ) : (
          <Criteria id={CASE_ID} trial={row.trial} headline={c.headline} exp={exp} catalog={c.metricCatalog} />
        )}
      </SectionHeader>
      {(fetched.data?.details || runReason(exp, row) || input || row.trial.output || !!row.trial.steps?.length) && (
        <div className="flex min-w-0 max-w-[760px] flex-col gap-4">
          <TrialError id={CASE_ID} details={fetched.data?.details} fallback={runReason(exp, row)} />
          {input && (
            <EvalField label={ADK_EXP_PEEK_INPUT}>
              <EvalUserBubble text={input} />
            </EvalField>
          )}
          {(row.trial.output || !!row.trial.steps?.length) && (
            <EvalField label={ADK_EXP_PEEK_OUTPUT}>
              <p id={`${CASE_ID}-output`} className="whitespace-pre-wrap body-medium text-ui-on-surface">
                {row.trial.output || <span className="text-ui-on-surface-variant">{ADK_EXP_PEEK_NO_OUTPUT}</span>}
              </p>
            </EvalField>
          )}
        </div>
      )}
    </div>
  );
};

/** Matches the hub's internal missing-trajectory-file note so crashed/empty trials show clean UI copy instead. */
const RAW_NO_TRAJECTORY_FILE_RE = /trajectory\s+\S+\s+has no file\.?$/i;

type LabelDialogState =
  | { mode: 'add'; step?: number; actionId?: string }
  | { mode: 'revise'; label: EvalTrajectoryLabel };

/** The case page's body: the header, the trial's trajectory, then human/external trajectory labels below it. The open step is the URL's `?step=`. */
export const CaseBody: React.FC<{ c: ResultsContext; app: string; name: string; view: CaseView; url: CaseUrl }> = ({ c, app, name, view, url }) => {
  const { exp, stats, row, fetched, loaded } = view;
  const { params } = useParams();
  const caps = useCapabilities({ params });
  const agent = agentId(app);
  const hub = useHubClient();
  const canWriteLabels =
    caps.canWrite &&
    typeof hub.createEvalLabel === 'function' &&
    (hub.canCreateEvalLabel ? hub.canCreateEvalLabel(agent) : true);

  const [labelDialog, setLabelDialog] = useState<LabelDialogState | null>(null);
  const trialKey = `${exp?.runId ?? ''}:${row?.trial.trajectory_id ?? ''}`;
  const [childPick, setChildPick] = useState<{ key: string; id: string | null }>({ key: trialKey, id: null });
  const activeChildId = childPick.key === trialKey ? childPick.id : null;
  const activeModel = useMemo(() => {
    const rootModel = loaded?.model ?? null;
    if (!rootModel || !activeChildId || !rootModel.native?.document) return rootModel;
    const parsed = analyze(rootModel.native.document, { trajectory: activeChildId });
    return parsed.ok ? parsed.model : rootModel;
  }, [loaded?.model, activeChildId]);
  const rootTrajId = loaded?.model.bundle?.trajectories[0]?.id;
  const openTrajectory =
    loaded?.model.bundle && loaded.model.bundle.trajectories.length > 1
      ? (id: string | null) => {
          setChildPick({ key: trialKey, id: !id || id === rootTrajId ? null : id });
          url.set({ step: null });
        }
      : undefined;
  const labelsQuery = useEvalLabels(app, exp?.runId ?? '', name, Boolean(exp && row));
  const rawIdx = row && stats ? Math.max(0, stats.rows.indexOf(row)) : 0;
  const trialIdx = row ? trialIndexOf(row.trial, rawIdx) : 0;

  const { trialLabels, supersededSet } = useMemo(() => {
    const doc = labelsQuery.data;
    if (!doc || !exp || !row) {
      return { trialLabels: [] as EvalTrajectoryLabel[], supersededSet: new Set<string>() };
    }
    const matching = doc.labels.filter((l) => labelMatchesTrial(l, exp.runId, name, row.trial, trialIdx));
    const superseded = new Set(doc.superseded_ids);
    for (const l of matching) {
      if (l.references?.supersedes) superseded.add(l.references.supersedes);
    }
    return { trialLabels: matching, supersededSet: superseded };
  }, [labelsQuery.data, exp, row, name, trialIdx]);

  const labelStepBadges = useMemo(
    () => stepLabelBadges(trialLabels, supersededSet, activeModel),
    [trialLabels, supersededSet, activeModel],
  );

  const expMetrics = exp?.metrics;
  const trialRewards = row?.trial.rewards;
  const runMetrics = useMemo(() => {
    const names = new Set<string>((expMetrics ?? []).map((m) => m.name));
    if (trialRewards) {
      for (const m of Object.keys(trialRewards)) names.add(m);
    }
    if (c.headline) names.add(c.headline);
    return [...names];
  }, [expMetrics, trialRewards, c.headline]);

  const dialogChildId = labelDialog?.mode === 'revise' ? labelDialog.label.data?.child_trajectory_id : (activeChildId ?? undefined);
  const dialogAnchorModel = useMemo(() => {
    const rootModel = loaded?.model ?? null;
    if (!dialogChildId) return rootModel;
    if (!rootModel) return null;
    if (activeModel?.bundle?.current === dialogChildId) return activeModel;
    if (rootModel.bundle?.current === dialogChildId) return rootModel;
    if (!rootModel.native?.document) return null;
    const parsed = analyze(rootModel.native.document, { trajectory: dialogChildId });
    return parsed.ok && parsed.model.bundle?.current === dialogChildId ? parsed.model : null;
  }, [loaded?.model, activeModel, dialogChildId]);

  const doc = fetched.data;
  const displayNotes = (doc?.notes ?? []).filter((n) => !RAW_NO_TRAJECTORY_FILE_RE.test(n.trim()));
  const emptyTrajectoryText = displayNotes.length
    ? displayNotes.join(' ')
    : row?.kind === 'agent'
      ? ADK_EXP_PEEK_TRAJECTORY_AGENT_ERROR
      : ADK_EXP_PEEK_TRAJECTORY_NONE;
  const runTabs: SubTab[] = c.exps.map((e, i) => {
    const cs = c.model.stats(e, c.headline).cases.get(name);
    const detail = !url.blind && cs && cs.total ? evalMetricDisplay([e], c.headline, cs.mean, c.metricCatalog).formatted : undefined;
    return { key: e.runId, leading: <Mono letter={monogram(i)} />, title: runName(e), ...(detail ? { detail } : {}) };
  });
  const activeRunTab = runTabs.find((t) => t.key === exp?.runId) ?? runTabs[0];
  return (
    <div id={CASE_ID} className="flex min-w-0 flex-col gap-6">
      {runTabs.length > 1 && (
        <div className="border-b border-ui-on-surface-low">
          <SubTabs
            id={`${CASE_ID}-runs`}
            label={ADK_EXP_CASE_RUNS_LABEL}
            tabs={runTabs}
            current={activeRunTab}
            look="underline"
            onOpen={(tab) => url.set({ caseRun: tab.key === c.exps[0]?.runId ? null : tab.key, trial: null, step: null })}
          />
        </div>
      )}
      <div {...subTabPanelProps(`${CASE_ID}-runs`, runTabs, activeRunTab)} className="flex min-w-0 flex-col gap-6">
        <CaseHeader c={c} view={view} name={name} url={url} />
      {row && (
        <div id={`${CASE_ID}-trajectory`} className="flex min-w-0 flex-col gap-3">
          {fetched.isLoading ? (
            // The trajectory it will be, in bones, never words: its status names what loads.
            <TrajectorySkeleton id={`${CASE_ID}-trajectory-loading`} label={ADK_EXP_PEEK_TRAJECTORY_LOADING} />
          ) : fetched.error && !loaded ? (
            <p className={NOTE}>{fill(ADK_EXP_PEEK_TRAJECTORY_FAILED, { message: (fetched.error as Error).message })}</p>
          ) : (
            <>
              {doc?.format && doc.format !== 'atif' && <p className={NOTE}>{ADK_EXP_PEEK_TRAJECTORY_FROM_LOG}</p>}
              {loaded && activeModel ? (
                <>
                  {openTrajectory && activeModel.bundle?.parent && (
                    <div className="mb-3 flex items-center gap-2">
                      <Button
                        id={`${CASE_ID}-parent-trajectory`}
                        variant="tonal-kit"
                        size="ui-small"
                        onClick={() => openTrajectory(activeModel.bundle?.parent?.trajectoryId ?? null)}
                      >
                        {trajBackToParent(activeModel.bundle.parent.agentName)}
                      </Button>
                    </div>
                  )}
                  {/* Keyed by the trial and active bundle member: another trial starts on its first failing step; `facts={false}` avoids duplicating the status/facts strip. */}
                  <TrajectoryView
                    key={`${loaded.ref.runId}:${activeChildId ?? ''}`}
                    id={`${CASE_ID}-view`}
                    app={app}
                    run={loaded.ref}
                    model={activeModel}
                    facts={false}
                    openOnFailure
                    initialStep={url.step}
                    onStepChange={(step) => url.set({ step })}
                    mode={url.view ?? 'waterfall'}
                    onModeChange={(view) => url.set({ view })}
                    denseKpis
                    extraBadges={labelStepBadges}
                    onOpenTrajectory={openTrajectory}
                    onAnnotateStep={({ stepId, actionId }) => setLabelDialog({ mode: 'add', step: stepId, actionId })}
                  />
                </>
              ) : (
                <p id={`${CASE_ID}-trajectory-empty`} className={NOTE}>
                  {emptyTrajectoryText}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {exp && row && (
        <TrajectoryLabelsSection
          id={`${CASE_ID}-labels`}
          labels={trialLabels}
          supersededIds={supersededSet}
          labelSources={labelsQuery.data?.label_sources ?? {}}
          notes={labelsQuery.data?.notes ?? []}
          isLoading={labelsQuery.isLoading}
          error={labelsQuery.error as Error | null}
          canWrite={canWriteLabels}
          onAdd={() => setLabelDialog({ mode: 'add', ...(url.step != null ? { step: url.step } : {}) })}
          onRevise={(label) => setLabelDialog({ mode: 'revise', label })}
          onJumpStep={(stepNumber) => url.set({ step: stepNumber })}
        />
      )}
      {labelDialog && exp && row && (
        <AnnotateLabelDialog
          key={`${exp.runId}:${name}:${trialIdx}:${labelDialog.mode === 'revise' ? labelDialog.label.annotation_id : `${labelDialog.step ?? ''}:${labelDialog.actionId ?? ''}`}`}
          app={app}
          runId={exp.runId}
          caseId={name}
          trialIndex={trialIdx}
          metrics={runMetrics}
          model={dialogAnchorModel}
          childTrajectoryId={labelDialog.mode === 'add' ? activeChildId : undefined}
          initialStep={labelDialog.mode === 'add' ? (labelDialog.step ?? null) : null}
          initialActionId={labelDialog.mode === 'add' ? (labelDialog.actionId ?? null) : null}
          defaultBlind={Boolean(url.blind)}
          superseding={labelDialog.mode === 'revise' ? labelDialog.label : null}
          onClose={() => setLabelDialog(null)}
        />
      )}
      </div>
    </div>
  );
};
