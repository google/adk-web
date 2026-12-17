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
 * The one trajectory view's body: the facts line, the run figures (the KPI tiles with the run band joined under
 * them, every run of two or more steps), the steps card (Waterfall and Context on the one selection, with search on Waterfall)
 * and the detail card. ATIF is the only input, through `analyze()`; lenses and platform contributions
 * add their sections through the same slots as before (`useTraceViewData`). Split view when the container fits both
 * panes (`SPLIT_MIN_WIDTH`), drill-in below that and in the Playground (`compact`, where both sit flat on the canvas
 * with no card of their own); never an overlay over the waterfall or Context tab. Esc closes the detail and returns
 * focus to the control that opened it. Page chrome (title, actions) belongs to the page: `TrajectoryPage`.
 */
import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { VIZ_CATEGORICAL, VIZ_INK, vizAllocateCategorical } from '../../../ui/shared/dataviz/viz.ts';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { DIVIDER_ABOVE } from '../../../ui/foundation/Divider.tsx';
import { ACC_ACTION_BUTTON_SIZE, HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { SegmentedSwitch } from '../../../ui/shared/SegmentedSwitch.tsx';
import { CanvasFullscreenFrame } from '../../../ui/shared/canvas/CanvasFullscreenFrame.tsx';
import { CanvasFullscreenToggle } from '../../../ui/shared/canvas/CanvasFullscreenToggle.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP_PX, ACC_GROUP_OUTER, groupCornerClass } from '../../../ui/shared/calm/statusGroup.ts';
import { envLabelOf } from '../../../ui/shared/environment.ts';
import { ACC_ROW_FOCUS } from '../../../ui/shared/hoverInk.ts';
import type { HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import type { AtifModel, AtifPricingMetadata } from '../../../platform/traces/atifModel.ts';
import type { Badge, RunRef } from '../../../platform/traces/contract.ts';
import { ROUTES } from '../../../routes.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { runViewsFor } from '../../../archetypes/registry.ts';
import { rootLens, type TraceContributions } from '../registry.ts';
import { fmtWhen, placeMarks, stepActors } from '../run/traceRunModel.ts';
import { useTraceViewData, type TraceViewData } from './useTraceViewData.ts';
import { fmtCost, fmtDur, fmtTokens } from './format.ts';
import { traceStatus } from '../data/traceList.ts';
import { ancestorIds, buildTrajectory, rowForSpanId, stepNo, type Row, readerNote, rootBundleOf, type OpenTrajectory, type Trajectory } from './model.ts';
import { replayPromptOf } from './replay.ts';
import { OVERVIEW } from './selection.ts';
import type { StepFill } from './useStepFill.ts';
import { TrajectoryBand, type BandPin } from './TrajectoryBand.tsx';
import { trajectoryCacheSummary } from './detailData.ts';
import { TrajectoryDetail, type OverviewData } from './TrajectoryDetail.tsx';
import { TrajectoryContext } from './TrajectoryContext.tsx';
import { TrajectoryGate, TrajectoryKpis } from './TrajectoryKpis.tsx';
import { hasRunContext } from './stepViewsModel.ts';
import { VIEW_MODES } from '../../../platform/traces/modes.ts';
import { useSplit } from './useSplit.ts';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP } from '../../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts } from '../../../contexts/accShortcuts.ts';
import type { KindFilters } from './selection.ts';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { TrajectoryState } from './TrajectoryStates.tsx';
/** The view's skeleton, for a host that reads the run itself (an eval case's trajectory) before it draws the view. */
export { TrajectorySkeleton } from './TrajectoryStates.tsx';
import { TrajectoryTree } from './TrajectoryTree.tsx';
import { useFocusRequest, useLayout, usePhone, useTrajectoryState, useWide, type UseTrajectory, type ViewMode } from './useTrajectory.ts';
import {
  ACC_NAV_SEARCH,
  ACC_PAGE_ABOUT_ENVIRONMENT,
  ACC_PAGE_ABOUT_FORMAT,
  ACC_PAGE_ABOUT_ID,
  ACC_PAGE_ABOUT_RUN,
  TRAJ_FILTER_TURN,
  TRAJ_G_STATUS,
  TRAJ_COST_BASIS_CATALOG,
  TRAJ_COST_BASIS_CATALOG_FALLBACK,
  TRAJ_COST_BASIS_ESTIMATED,
  TRAJ_COST_BASIS_ESTIMATED_FALLBACK,
  TRAJ_COST_BASIS_MIXED,
  TRAJ_COST_BASIS_MIXED_FALLBACK,
  TRAJ_COST_BASIS_REPORTED,
  TRAJ_DURATION,
  TRAJ_ESTIMATED,
  TRAJ_FACT_AGENTS,
  TRAJ_FACT_CHILD_RUNS,
  TRAJ_FACT_PROBLEMS,
  TRAJ_FACT_STOP_REASON,
  TRAJ_G_COST,
  TRAJ_G_STEPS,
  TRAJ_G_TOKENS,
  TRACES_KPI_ESTIMATED,
  TRAJ_OV_AGENT,
  TRAJ_OV_COST_BASIS,
  TRAJ_OV_MODEL,
  TRAJ_OV_MODEL_CALLS,
  TRAJ_OV_PRICE_SNAPSHOT,
  TRAJ_OV_PRICING_ASSUMPTIONS,
  TRAJ_OV_STARTED,
  TRAJ_OV_TOOL_CALLS,
  TRAJ_OVERVIEW_BUTTON,
  TRAJ_PARTIAL_NOTE,
  TRAJ_OV_THIS_TRAJECTORY,
  trajChildRuns,
  TRAJ_SEARCH_ARIA,
  TRAJ_SEARCH_NEXT,
  TRAJ_SEARCH_PREV,
  TRAJ_SPLITTER_ARIA,
  TRAJ_NEXT_PROBLEM,
  TRAJ_PREV_PROBLEM,
  TRAJ_STATUS_WARNING,
  trajWarnings,
  trajWarningsAria,
  TRAJ_STATUS_COMPLETED,
  TRAJ_STATUS_FAILED,
  TRAJ_STATUS_RUNNING,
  TRAJ_STATUS_WAITING,
  TRAJ_STEPS_CARD,
  TRAJ_TAB_CONTEXT,
  TRAJ_TAB_WATERFALL,
  TRAJ_TABS_ARIA,
  trajErrors,
  trajErrorsAria,
  trajMatches,
  trajPinStep,
  trajCacheRunNote,
  trajSoFar,
  trajSteps,
  trajTokens,
  trajTokensWithCache,
} from '../../../copy.ts';

const CARDS_FLOOR = '280px';
const CARD = `flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${ACC_CARD_SURFACE}`;
/**
 * The split view's steps and step cards are one connected pair, as
 * Key metrics draws its cells: a 4px seam (the resize handle's own width), the card corner on the pair's outline,
 * UI kit small where the two meet. Master and detail, so they never reorder. Alone (drill-in) a card takes the
 * card corner all round.
 */
const PAIR = { columns: 2 } as const;
const STEPS_CORNERS = groupCornerClass(0, 2, PAIR);
const DETAIL_CORNERS = groupCornerClass(1, 2, PAIR);
/** The Playground's canvas is the steps' frame: no card in the card. */
const FLAT = 'flex min-h-0 min-w-0 flex-1 flex-col';
/** The mode choice is kept in this browser: `?view=` wins, then the last mode (`Waterfall` or `Context`). */
const MODE_KEY = 'adk.tracesMode';
const BAND_KEY = 'adk.tracesBand';
const OPTIONS_KEY = 'adk.tracesOptions';

/** The band options kept in this browser, or none when absent or unreadable. */
function storedOptions(): { kinds: KindFilters; cum: 'tokens' | 'cost' | null } | undefined {
  try {
    const o = JSON.parse(readPref(OPTIONS_KEY) ?? 'null');
    if (!o || typeof o.kinds !== 'object') return undefined;
    return { kinds: { user: o.kinds.user !== false, agent: o.kinds.agent !== false, tools: o.kinds.tools !== false }, cum: o.cum === 'tokens' || o.cum === 'cost' ? o.cum : null };
  } catch {
    return undefined;
  }
}
const storedMode = (): ViewMode | undefined => {
  const m = readPref(MODE_KEY);
  return VIEW_MODES.find((v) => v === m);
};

const MODE_LABEL: Record<ViewMode, string> = { waterfall: TRAJ_TAB_WATERFALL, context: TRAJ_TAB_CONTEXT };

export interface TrajectoryViewProps {
  /** What `useTraceViewData` returned for this run, when the page also needs it (its About rows); else the view reads its own. */
  data?: TraceViewData;
  id: string;
  app: string;
  run: RunRef;
  model: AtifModel;
  contributions?: TraceContributions;
  /** The mode the view opens in (`?view=`), and the call that writes a person's pick back to it. */
  initialMode?: ViewMode;
  onModeChange?: (mode: ViewMode) => void;
  /** A mode the page holds (the Eval case keeps it in its URL and draws the switch in its header): the view follows it. */
  mode?: ViewMode;
  /** The switch lives elsewhere (the page's header): the card draws none. */
  modeSwitch?: 'card' | 'external';
  /** A step's id from the URL (`?node=`), opened on arrival with its parents expanded. */
  initialSelection?: string | null;
  onSelectionChange?: (id: string | null) => void;
  /** The Playground's canvas: always drill-in, no Tokens or Cost. */
  compact?: boolean;
  /** Compact single-line KPI tiles while preserving page split layout (used by Eval Case). */
  denseKpis?: boolean;
  /** An ATIF `step_id` to open on arrival (the Eval case's `?step=`). Wins over `openOnFailure`. */
  initialStep?: number | null;
  onStepChange?: (stepId: number | null) => void;
  /** An `extra.invocation_id` to open on (the Playground's picked run): its turn row is selected, the list stays in front. */
  initialInvocation?: string | null;
  /** With nothing named, open on the first failing step (the Eval case). Narrow layouts keep the list in front. */
  openOnFailure?: boolean;
  /** Tells the page when a step (or the overview) fills the view on a phone, where the page's header gives way to it. */
  onDetailOpen?: (open: boolean) => void;
  /** Overrides the status the facts line derives (`traceStatus`, the same call the list makes). */
  status?: 'completed' | 'running' | 'failed' | 'waiting';
  /** Opens a child trajectory of a 2.0 bundle (an AgentTool call's run); a call with a child shows the link. */
  onOpenTrajectory?: OpenTrajectory;
  /** Copies a link to the opened row (the page's URL carries `?node=`). */
  onCopyStepLink?: () => void;
  /** Extra step badges keyed by 0-based `step.i` (e.g. step-anchored human or external eval labels). */
  extraBadges?: Readonly<Record<number, readonly Badge[]>>;
  /** Opens a step-anchored human label dialog for the opened step or tool call. */
  onAnnotateStep?: (target: { stepId: number; actionId?: string }) => void;
  /** A run opened from its outline: the opened step's content is read through it. */
  fill?: StepFill;
  /** "Replay from here", on a user message. Only the Playground passes it. */
  replay?: { onReplay: (request: { stepId: number; prompt: string }) => void };
  /**
   * The facts line over the cards (status, steps, tokens, cost, time, agent, model). The Traces run page passes `false`:
   * a page draws no line under its title, so the run's status opens the Overview and its
   * other facts are the tree's root row, the KPI cards, the Overview and About.
   */
  facts?: boolean;
  /**
   * Hears the run's status (what the facts line's tag says) for a host that shows it on its own line instead: the
   * Playground's Trace tab passes `facts={false}` and draws it as `RunStatusLabel` in its toolbar.
   */
  onRunStatus?: (status: RunStatusShown) => void;
}

const STATUS_WORD: Record<NonNullable<TrajectoryViewProps['status']>, string> = {
  running: TRAJ_STATUS_RUNNING,
  failed: TRAJ_STATUS_FAILED,
  waiting: TRAJ_STATUS_WAITING,
  completed: TRAJ_STATUS_COMPLETED,
};

/** What the run's status says: a run that completed with only warnings (a reply cut at MAX_TOKENS) needs a look, which is not a failure. */
export type RunStatusShown = NonNullable<TrajectoryViewProps['status']> | 'warning';
const RUN_STATUS_WORD: Record<RunStatusShown, string> = { ...STATUS_WORD, warning: TRAJ_STATUS_WARNING };
const shownStatusOf = (status: NonNullable<TrajectoryViewProps['status']>, t: Trajectory): RunStatusShown =>
  status === 'completed' && !t.errors.length && t.warnings.length > 0 ? 'warning' : status;

/**
 * The run's status as one quiet word on a host's toolbar line, after its run picker: Body S
 * muted, no tag or mark (the word names the state); a failure in the error ink (`--err-ink`).
 */
export const RunStatusLabel: React.FC<{ id: string; status: RunStatusShown }> = ({ id, status }) => (
  <span id={id} data-trace-status={status} aria-live="polite" className={cn('shrink-0 whitespace-nowrap body-small', status === 'failed' ? 'text-[color:var(--err-ink)]' : 'text-ui-on-surface-variant')}>
    {RUN_STATUS_WORD[status]}
  </span>
);

/** The distinct agents of a run in the order they first acted, as `a → b`. */
const agentPath = (t: Trajectory): string => {
  const names = t.rows.filter((r) => r.kind === 'agent').map((r) => r.name);
  const path = [...new Set(names)];
  return path.length ? path.join(' \u2192 ') : (t.rows.find((r) => r.kind === 'run')?.name ?? t.model.summary.agentName);
};

/** `figures`: the run's steps, tokens, cost and time too; off when the KPI cards say them. */
const Facts: React.FC<{ id: string; t: Trajectory; ui: UseTrajectory; status: 'completed' | 'running' | 'failed' | 'waiting'; figures: boolean; compact?: boolean }> = ({ id, t, ui, status, figures, compact }) => {
  const s = t.model.summary;
  const errs = t.errors.length;
  const dur = Math.max(s.duration, t.total);
  const shown = shownStatusOf(status, t);
  const word = RUN_STATUS_WORD[shown];
  // The first problem's code (MAX_TOKENS, an exception head) names what went wrong.
  const trouble = t.problems.find((r) => r.problem?.code)?.problem?.code;
  const problemParts: React.ReactNode[] = [];
  if (errs)
    problemParts.push(
      <button
        key="err"
        type="button"
        aria-label={trajErrorsAria(errs)}
        onClick={(e) => {
          const view = e.currentTarget.closest('.traj-root');
          ui.jumpToError();
          // Asked for: the page moves too, so the failing step shows even when the list sits below the fold.
          window.requestAnimationFrame(() => view?.querySelector('[role="row"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }));
        }}
        className={cn('-mx-2 -my-1 inline-flex h-6 items-center rounded-full px-2 text-[color:var(--err-ink)] hover:bg-ui-state-hover', ACC_ROW_FOCUS)}
      >
        {trajErrors(errs)}
      </button>,
    );
  if (t.warnings.length)
    problemParts.push(
      <button key="warn" type="button" aria-label={trajWarningsAria(t.warnings.length)} onClick={() => ui.stepProblem(1)} className={cn('-mx-2 -my-1 inline-flex h-6 items-center rounded-full px-2 hover:bg-ui-state-hover', ACC_ROW_FOCUS)}>
        {trajWarnings(t.warnings.length)}
      </button>,
    );
  if (t.problems.length > 1)
    problemParts.push(
      <span key="prob" className="inline-flex items-center">
        <HeaderIconButton id={`${id}-prev-problem`} icon="chevron_left" label={TRAJ_PREV_PROBLEM} onClick={() => ui.stepProblem(-1)} className="-my-1 size-6" />
        <HeaderIconButton id={`${id}-next-problem`} icon="chevron_right" label={TRAJ_NEXT_PROBLEM} onClick={() => ui.stepProblem(1)} className="-my-1 size-6" />
      </span>,
    );
  // The root of a bundle counts every trajectory it holds; the overview keeps the root's own.
  const bundle = rootBundleOf(t.model);
  // The totals are the rows' own (`t.agg`), so the facts line and the tree always agree; an unknown figure is left out, not shown as zero.
  const total = t.rows
    .filter((r) => r.parent === null)
    .reduce(
      (a, r) => {
        const g = t.agg.get(r.id);
        return { tokens: a.tokens + (g?.tokens ?? 0), cost: a.cost + (g?.cost ?? 0), costRecorded: a.costRecorded || Boolean(g?.costRecorded) };
      },
      { tokens: 0, cost: 0, costRecorded: false },
    );
  if (bundle) total.tokens = bundle.totals.tokens || total.tokens;
  if (bundle) total.cost = bundle.totals.cost || total.cost;
  const runCache = !bundle && s.measured ? trajectoryCacheSummary(t) : null;
  const cacheNote = runCache && runCache.state !== 'none' ? trajCacheRunNote(runCache.state, runCache.overallPct, runCache.warmPct) : null;
  // A duration worked out from event times, not recorded, reads with a "~".
  const guessed = t.leaves.length > 0 && t.leaves.every((l) => l.estimated || l.d === null);
  const path = agentPath(t);
  // Every model the run used, in the order they first answered.
  const models = [...new Set(t.model.steps.map((st) => st.model).filter(Boolean))];
  const modelText = models.length > 1 ? models.join(', ') : s.model;
  const showDot = shown === 'failed' || shown === 'warning' || shown === 'waiting';
  return (
    <FactList id={id} layout="inline" className={cn(compact ? 'mb-3 px-4' : 'mb-3.5 mt-0.5')}>
      <Fact label={TRAJ_G_STATUS} labelHidden>
        <span
          data-trace-status={shown}
          className={cn(
            'inline-flex items-center gap-1.5 whitespace-nowrap',
            shown === 'failed' ? 'text-[color:var(--err-ink)]' : shown === 'completed' ? 'text-ui-on-surface-variant' : 'text-ui-on-surface',
          )}
        >
          {showDot && <span aria-hidden className={cn('size-2 shrink-0 rounded-full', shown === 'failed' ? 'bg-ui-error' : 'bg-ui-warning')} />}
          <span aria-live="polite">{word}</span>
        </span>
      </Fact>
      {problemParts.length > 0 && (
        <Fact label={TRAJ_FACT_PROBLEMS} labelHidden>
          <span className="inline-flex items-center gap-3 text-ui-on-surface-variant">{problemParts}</span>
        </Fact>
      )}
      {trouble && (
        <Fact label={TRAJ_FACT_STOP_REASON}>
          <span data-detail-trouble={trouble} className="font-mono">
            {trouble}
          </span>
        </Fact>
      )}
      {figures && <Fact label={TRAJ_G_STEPS}>{String(t.model.steps.length)}</Fact>}
      {bundle && <Fact label={TRAJ_FACT_CHILD_RUNS}>{trajChildRuns(bundle.trajectories.length - 1)}</Fact>}
      {figures && total.tokens > 0 && (
        <Fact label={TRAJ_G_TOKENS}>{trajTokensWithCache(fmtTokens(total.tokens), cacheNote, !s.measured)}</Fact>
      )}
      {figures && (total.cost > 0 || (s.hasCost && total.costRecorded)) && (
        <Fact label={TRAJ_G_COST}>
          {s.pricing && s.pricing.source !== 'reported' ? `${fmtCost(total.cost)} (${TRAJ_ESTIMATED})` : fmtCost(total.cost)}
        </Fact>
      )}
      {figures && dur > 0 && (
        <Fact label={TRAJ_DURATION}>{status === 'running' ? trajSoFar(fmtDur(dur)) : `${guessed ? '~' : ''}${fmtDur(dur)}`}</Fact>
      )}
      {path && (
        <Fact label={path.includes('\u2192') ? TRAJ_FACT_AGENTS : TRAJ_OV_AGENT}>
          <span className="font-mono">{path}</span>
        </Fact>
      )}
      {modelText && (
        <Fact label={TRAJ_OV_MODEL}>
          <span className="font-mono">{modelText}</span>
        </Fact>
      )}
    </FactList>
  );
};

function costBasisLabel(pricing: AtifPricingMetadata): string {
  const fb = Boolean(pricing.fallback);
  if (pricing.source === 'cloudbilling_catalog') return fb ? TRAJ_COST_BASIS_CATALOG_FALLBACK : TRAJ_COST_BASIS_CATALOG;
  if (pricing.source === 'mixed') return fb ? TRAJ_COST_BASIS_MIXED_FALLBACK : TRAJ_COST_BASIS_MIXED;
  if (pricing.source === 'reported') return TRAJ_COST_BASIS_REPORTED;
  return fb ? TRAJ_COST_BASIS_ESTIMATED_FALLBACK : (pricing.source || TRAJ_COST_BASIS_ESTIMATED);
}

/** The overview's run rows and run details from ATIF and the contributions; `status` leads the run rows when no facts line says it. */
function overviewOf(t: Trajectory, data: TraceViewData, run: RunRef, skip: readonly string[], agentOf: (step: NonNullable<Row['step']>) => string | undefined, whole?: OverviewData['whole'], status?: string): OverviewData {
  const s = t.model.summary;
  const calls = t.leaves.filter((l) => l.kind === 'tool').length;
  const models = t.leaves.filter((l) => l.kind === 'model').length;
  const rows = (list: [string, string | number | null | undefined][]) => list.flatMap(([label, value]) => (value === null || value === undefined || value === '' ? [] : [{ label, value: String(value) }]));
  return {
    sections: data.slots.rail.filter((sec) => sec.id !== 'errors' && !skip.includes(sec.id)),
    run: rows([[TRAJ_G_STATUS, status], [TRAJ_OV_AGENT, agentPath(t)], [TRAJ_OV_MODEL, s.model], [TRAJ_OV_MODEL_CALLS, models || null], [TRAJ_OV_TOOL_CALLS, calls || null], [TRAJ_OV_STARTED, s.start ? fmtWhen(s.start) : null], ...(rootBundleOf(t.model) ? [[TRAJ_OV_THIS_TRAJECTORY, `${trajSteps(t.model.steps.length)}, ${trajTokens(fmtTokens(s.tokens), null, !s.measured)}`] as [string, string]] : [])]),
    details: [
      ...rows([
        [ACC_PAGE_ABOUT_RUN, data.slots.runLabel],
        [ACC_PAGE_ABOUT_ID, s.sessionId],
        [ACC_PAGE_ABOUT_ENVIRONMENT, run.env ? envLabelOf(run.env) : undefined],
        [ACC_PAGE_ABOUT_FORMAT, s.schema],
        ...(s.pricing
          ? ([
              [TRAJ_OV_COST_BASIS, costBasisLabel(s.pricing)],
              [TRAJ_OV_PRICE_SNAPSHOT, s.pricing.snapshotDate],
              [TRAJ_OV_PRICING_ASSUMPTIONS, s.pricing.assumptions],
            ] as [string, string | null | undefined][])
          : []),
      ]),
    ],
    platformFacts: data.platform.facts,
    // In time order: a mark's own time, else its step's, else after the rest.
    events: placeMarks(t.model, data.platform.marks)
      .map((m) => ({ label: m.label, kind: m.kind, step: m.step === undefined ? undefined : m.i, at: m.at, when: m.at ?? (m.step === undefined ? null : t.model.steps[m.i]?.ts ?? null) }))
      .sort((a, b) => (a.when ?? Infinity) - (b.when ?? Infinity))
      .map(({ when: _when, ...e }) => e),
    extras: [],
    document: t.model.native?.document ?? t.model.raw,
    whole,
    agentOf,
  };
}

export const TrajectoryView: React.FC<TrajectoryViewProps> = (props) => (props.data ? <TrajectoryBody {...props} data={props.data} /> : <TrajectoryOwned {...props} />);

const TrajectoryOwned: React.FC<TrajectoryViewProps> = (props) => <TrajectoryBody {...props} data={useTraceViewData(props.app, props.run, props.model, props.contributions)} />;

const TrajectoryBody: React.FC<TrajectoryViewProps & { data: TraceViewData }> = ({ id, app, run, model, data, initialMode, onModeChange, mode: controlledMode, modeSwitch = 'card', initialSelection, onSelectionChange, compact, denseKpis, status, onCopyStepLink, extraBadges, onAnnotateStep, onOpenTrajectory, replay, initialStep, onStepChange, initialInvocation, openOnFailure, onDetailOpen, fill: stepFill, facts = true, onRunStatus }) => {
  const root = rootLens(model, data.contributions.lenses, app);
  const traj = root?.trajectory;
  // Episodes (and the tests on their steps) come from whichever lens declares them: the root's, or a harness span's inside a workflow node.
  const epLens = data.contributions.lenses.find((l) => l.trajectory?.episodes);
  const segmentRows = data.slots.segments;
  const episodes = useMemo(() => {
    const rows = epLens ? segmentRows.filter((r) => r.lensId === epLens.id) : [];
    if (!rows.length) return undefined;
    return {
      segments: rows.flatMap((r) => r.segments).sort((a, b) => a.start - b.start),
      legend: rows.flatMap((r) => r.legend).filter((l, i, all) => all.findIndex((x) => x.key === l.key) === i),
    };
  }, [epLens, segmentRows]);
  // What became of the run, by the call the list makes: an ended run is never live.
  const derived = useMemo(() => traceStatus(model).status, [model]);
  const resolvedStatus: NonNullable<TrajectoryViewProps['status']> = status ?? (derived === 'succeeded' || derived === 'unknown' ? 'completed' : derived);
  const actors = useMemo(() => stepActors(model, app), [model, app]);
  const t = useMemo(
    () =>
      buildTrajectory(model, {
        merged: traj?.merged,
        nodes: traj?.nodes,
        agentOf: (step) => actors[step.i],
        episodes: episodes?.segments,
        running: resolvedStatus === 'running',
        tests: epLens?.trajectory?.tests ? (step) => epLens.trajectory?.tests?.(step, model) ?? null : undefined,
      }),
    [model, traj, epLens, episodes, actors, resolvedStatus],
  );
  const shownStatus = shownStatusOf(resolvedStatus, t);
  useEffect(() => {
    onRunStatus?.(shownStatus);
  }, [onRunStatus, shownStatus]);
  const rootRef = useRef<HTMLDivElement>(null);
  // Full screen lifts the cards onto <body> (the Playground canvas's frame), so focus requests look there while it lasts.
  const cardsRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const exitExpanded = useCallback(() => setExpanded(false), []);
  const expandedRef = useRef(expanded);
  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);
  const layout = useLayout(expanded ? cardsRef : rootRef, compact, `${t.leaves.length > 0}:${expanded}`);
  const phone = usePhone();
  // Normalize non-positive ATIF step_id values to 1-based ordinals to match eval label step anchors.
  const stepOrdinal = (st: { id: number; i: number }) => (st.id >= 1 ? st.id : st.i + 1);
  // The first step the URL names, else (Eval) the first failing one.
  // An old `?node=` link names a span, not a row: the row of that span.
  const named = (initialSelection && !t.byId.has(initialSelection) ? rowForSpanId(t, initialSelection) : initialSelection) ?? (initialStep != null ? (t.leafOfStep.get(model.steps.findIndex((st) => stepOrdinal(st) === initialStep))?.id ?? null) : null);
  const turnOfInvocation = useMemo(
    () => (initialInvocation ? t.rows.find((r) => r.kind === 'turn' && t.leaves.some((l) => l.step?.extra?.invocation_id === initialInvocation && ancestorIds(t, l.id).includes(r.id))) : undefined),
    [t, initialInvocation],
  );
  const opening = named ?? turnOfInvocation?.id ?? (openOnFailure && t.errors.length > 0 ? t.errors[0].id : null);
  const soft = !named && !!opening;
  const onSelect = useCallback(
    (rowId: string | null) => {
      onSelectionChange?.(rowId);
      const step = rowId ? t.byId.get(rowId)?.step : undefined;
      onStepChange?.(step ? stepOrdinal(step) : null);
    },
    [onSelectionChange, onStepChange, t],
  );
  // The last mode, read once when the view opens (the Playground's canvas keeps none).
  // The band opens only where the list stays above the fold (a tall window), else collapsed to its slider; the last choice is kept.
  const [startBand] = useState(() => {
    const kept = compact ? null : readPref(BAND_KEY);
    return kept !== null ? kept === '1' : !phone && window.innerHeight >= 1000;
  });
  const [startOptions] = useState(() => (compact ? undefined : storedOptions()));
  const [startMode] = useState(() => (compact ? undefined : storedMode()));
  // On a phone the band starts collapsed to its one-row slider.
  const ui = useTrajectoryState(t, { initial: opening, soft, layout, band: startBand, options: startOptions, mode: controlledMode ?? initialMode ?? startMode, onSelect });
  const canvasWide = useWide(rootRef, 560);
  const [splitFrac, splitGrid, splitHandle] = useSplit(!compact);
  useFocusRequest(expanded ? cardsRef : rootRef, ui.state.focus);

  // Phases are kinds, so they take categorical hues from the chart owner: the lens's own vocabulary
  // hues first, then the owner's order, so a color means one phase in every run. A key outside the lens stays in ink.
  const phaseHues = useMemo(() => {
    const palette = epLens?.palette ?? {};
    return vizAllocateCategorical([{ keys: Object.keys(palette), fixed: palette }])[0];
  }, [epLens]);
  const phaseHue = useCallback((key: string) => {
    const hue = Object.hasOwn(phaseHues, key) ? phaseHues[key] : null;
    return hue ? VIZ_CATEGORICAL[hue].fill : VIZ_INK.label;
  }, [phaseHues]);
  const legend = episodes?.legend;
  const phaseLabel = useCallback((key: string) => {
    const label = legend?.find((l) => l.key === key)?.label ?? key;
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [legend]);
  const episodeStyle = useMemo(() => ({ hue: (seg: { key: string }) => phaseHue(seg.key), label: phaseLabel }), [phaseHue, phaseLabel]);
  // Lens overlay marks and platform marks, on steps: the band draws each with its label, and a wash where one covers a span.
  const bandMarks = useMemo(() => placeMarks(model, [...data.slots.marks, ...data.platform.marks]), [model, data.slots.marks, data.platform.marks]);
  const pins: BandPin[] = useMemo(() => {
    const marks = data.slots.marks.flatMap((m) => {
      const n = m.step !== undefined ? t.leafOfStep.get(m.step)?.n : undefined;
      return n ? [{ n, kind: m.kind === 'compaction' ? ('compaction' as const) : ('gate' as const), label: m.label }] : [];
    });
    return [...t.errors.map((e) => ({ n: e.n, kind: 'err' as const, label: trajPinStep(stepNo(e), e.name) })), ...marks];
  }, [t, data.slots.marks]);

  // The steps' Name header filters the turns, as a table filters from its column heads: a run of
  // two turns or more whose top rows are turns (no workflow nodes or harness episodes). Nothing picked keeps every turn.
  const { turnRoots, setTurns } = ui;
  const pickedTurns = ui.state.turns;
  const turnFilter = useMemo<HeaderFilterSpec | undefined>(
    () =>
      turnRoots.length > 1 && !episodes && !traj?.nodes
        ? { id: 'turn', label: TRAJ_FILTER_TURN, options: turnRoots.map((r) => ({ id: r.id, label: r.name, count: t.agg.get(r.id)?.leaves ?? 0 })), picked: pickedTurns, onChange: setTurns }
        : undefined,
    [turnRoots, episodes, traj, t, pickedTurns, setTurns],
  );
  const mode: ViewMode = VIEW_MODES.includes(ui.state.mode) ? ui.state.mode : 'waterfall';
  const setUiMode = ui.setMode;
  const syncControlledMode = useEffectEvent((nextMode: ViewMode) => {
    if (nextMode !== ui.state.mode) setUiMode(nextMode);
  });
  // A page that holds the mode (the Eval case's URL) moves the view when it changes.
  useEffect(() => {
    if (controlledMode) syncControlledMode(controlledMode);
  }, [controlledMode]);
  const syncInitialStep = useEffectEvent((targetStep: number) => {
    const curStep = ui.sel && ui.sel !== OVERVIEW ? t.byId.get(ui.sel)?.step : undefined;
    if (curStep && stepOrdinal(curStep) === targetStep) return;
    const idx = model.steps.findIndex((st) => stepOrdinal(st) === targetStep);
    if (idx < 0) return;
    const leaf = t.leafOfStep.get(idx);
    if (leaf) ui.select(leaf.id, ui.layout === 'split' ? undefined : 'dclose');
  });
  useEffect(() => {
    if (initialStep != null) syncInitialStep(initialStep);
  }, [initialStep]);
  // The band's Options (kind filters, cumulative line) are kept for next time.
  const { kinds: keptKinds, cum: keptCum } = ui.state;
  useEffect(() => {
    if (!compact) writePref(OPTIONS_KEY, JSON.stringify({ kinds: keptKinds, cum: keptCum }));
  }, [compact, keptKinds, keptCum]);
  const bandOpen = ui.state.band;
  const bandSeen = useRef(bandOpen);
  useEffect(() => {
    if (bandSeen.current === bandOpen) return;
    bandSeen.current = bandOpen;
    if (!compact) writePref(BAND_KEY, bandOpen ? '1' : '0');
  }, [bandOpen, compact]);
  const changeMode = useCallback(
    (m: ViewMode) => {
      setUiMode(m);
      if (!compact) writePref(MODE_KEY, m);
      onModeChange?.(m);
    },
    [setUiMode, compact, onModeChange],
  );
  const curStep = useMemo(() => (ui.sel && ui.sel !== OVERVIEW ? (t.byId.get(ui.sel)?.step?.i ?? null) : null), [ui.sel, t]);
  // Story, Graph and Context speak in step indexes: a pick selects that step's row, so every mode shows it.
  const { select: pickRow, layout: pickLayout } = ui;
  const pickStep = useCallback(
    (i: number) => {
      const leaf = t.leafOfStep.get(i);
      if (leaf) pickRow(leaf.id, pickLayout === 'split' ? undefined : 'dclose');
    },
    [t, pickRow, pickLayout],
  );
  const navigate = useAppNavigate();
  const inspectNode = useCallback((node: string) => navigate(`${ROUTES.DEV_TOOLS_ADK}/inspector`, { app, node }), [navigate, app]);
  // The agent or node a row belongs to: its own name for an agent or node row, else the agent that ran the step.
  const agentOfStep = useCallback((step: NonNullable<Row['step']>) => actors[step.i], [actors]);
  const inspectRow = useCallback((row: Row) => inspectNode(row.kind === 'agent' || row.kind === 'node' ? row.name : ((row.step && actors[row.step.i]) || app)), [inspectNode, actors, app]);
  const onReplayStep = replay && ((i: number, prompt: string) => replay.onReplay({ stepId: model.steps[i].id, prompt }));
  // A run with no one context (a workflow) has no Peak context card, whichever lens declares one.
  // A context figure the document does not measure is worked out from text length: "~", and the card says so.
  // A run with no measured or estimated duration has no Duration card: missing means hidden, not 0.
  const timed = Math.max(model.summary.duration, t.total) > 0;
  // The same rule for cost: none recorded, no card.
  const costed = model.summary.hasCost;
  const kpis = (hasRunContext(t) ? data.slots.kpis : data.slots.kpis.filter((k) => !/peak-context/.test(k.id))).filter((k) => (timed || k.id !== 'duration') && (costed || k.id !== 'cost')).map((k) =>
    /peak-context/.test(k.id) && !model.summary.measured
      ? {
          ...k,
          figure: k.figure.startsWith('~') ? k.figure : `~${k.figure}`,
          hover: { title: k.label, bullets: [...(k.hover?.bullets ?? []), TRACES_KPI_ESTIMATED] },
        }
      : k,
  );
  const overview = useMemo(
    () => ({
      ...overviewOf(t, data, run, traj?.skipRail ?? [], agentOfStep, stepFill && model.partial ? { document: stepFill.document, whole: stepFill.whole } : undefined, facts ? undefined : STATUS_WORD[resolvedStatus]),
      extras: runViewsFor(app, model, run).map((rv) => ({ id: rv.id, label: rv.label, render: () => <rv.Component id={`${id}-${rv.id}`} app={app} run={run} model={model} /> })),
    }),
    [t, data, run, traj, app, model, id, agentOfStep, stepFill, facts, resolvedStatus],
  );
  const sel = ui.sel;
  const openStepId = sel && sel !== OVERVIEW ? (t.byId.get(sel)?.step?.id ?? null) : null;
  const ensureSteps = stepFill?.ensure;
  useEffect(() => {
    if (openStepId !== null) ensureSteps?.([openStepId]);
  }, [openStepId, ensureSteps]);
  const open = sel !== null;
  // The cards' row only grows while the same run and layout are shown: the tallest height seen, so a pick, tab or mode
  // change never shrinks it (and never jumps the page). A new run or layout starts over.
  const drillOpen = layout === 'drill' && open;
  // The phone's drill swaps the list for the detail, a different layout of its own.
  const layoutKey = drillOpen ? 'drill-open' : layout;
  const [seen, setSeen] = useState<{ model: unknown; layout: string; h: number }>({ model: t.model, layout: layoutKey, h: 0 });
  const seenH = seen.model === t.model && seen.layout === layoutKey ? seen.h : 0;
  useEffect(() => {
    const row = compact ? null : cardsRef.current?.querySelector<HTMLElement>('[data-cards]');
    if (!row) return;
    const model = t.model;
    const ro = new ResizeObserver(() => {
      // The full-screen height is the window's, not the content's: keeping it would leave the docked row at the cap.
      if (expandedRef.current) return;
      const h = Math.ceil(row.getBoundingClientRect().height);
      setSeen((s) => (s.model === model && s.layout === layoutKey ? (h > s.h ? { ...s, h } : s) : { model, layout: layoutKey, h }));
    });
    ro.observe(row);
    return () => ro.disconnect();
  }, [compact, layoutKey, t.model]);
  const detailOnPhone = open && layout === 'drill' && phone;
  useEffect(() => {
    onDetailOpen?.(detailOnPhone);
  }, [onDetailOpen, detailOnPhone]);
  const mergedBadges = useMemo(() => {
    if (!extraBadges || Object.keys(extraBadges).length === 0) return data.platform.badges;
    const merged: Record<number, Badge[]> = {};
    for (const [key, list] of Object.entries(data.platform.badges)) {
      merged[Number(key)] = [...list];
    }
    for (const [key, list] of Object.entries(extraBadges)) {
      const idx = Number(key);
      merged[idx] = [...(merged[idx] ?? []), ...list];
    }
    return merged;
  }, [data.platform.badges, extraBadges]);
  const detail = (
    <TrajectoryDetail id={`${id}-detail`} flat={compact} corners={layout === 'split' ? DETAIL_CORNERS : ACC_GROUP_OUTER} t={t} ui={ui} merged={!!traj?.merged} lenses={data.contributions.lenses} badges={mergedBadges} overview={overview} phaseLabel={phaseLabel} onCopyStepLink={onCopyStepLink} onAnnotateStep={onAnnotateStep} onOpenTrajectory={onOpenTrajectory} onInspect={inspectRow} fill={stepFill && { state: stepFill.stateOf, retry: stepFill.retry, reload: stepFill.reload }}
      onReplay={replay && ((row) => row.step && replay.onReplay({ stepId: row.step.id, prompt: replayPromptOf(row) }))}
    />
  );
  // The Playground's canvas has room for the figures and the band once it is wide enough (expanded, or 560 px and up).
  const room = !compact || canvasWide;
  const hasBand = room && t.leaves.length >= 2;
  const hasKpis = room && kpis.length > 0;

  // The page-wide keys (← → step, Space plays, E and Shift+E walk the problems), on the product's shortcut rule
  // (`contexts/accShortcuts.ts`). They stay out of what has its own keys (`ACC_SHORTCUT_SKIP.ownKeys`: fields, dialogs,
  // menus, sliders, the divider, the tree, tab lists, radio groups), and Space leaves buttons and links to click. On the
  // page they listen on the window; in the Playground's canvas, only while focus is inside the view. `run` and `when`
  // read the latest render (`useAccShortcuts`).
  const inView = () => !compact || !!document.getElementById(id)?.contains(document.activeElement);
  const pageKey = (keys: readonly string[], run: () => void, skipInside: string = ACC_SHORTCUT_SKIP.ownKeys) => ({ keys, skipInside, when: inView, run });
  useAccShortcuts(
    [
      pageKey(ACC_SHORTCUTS.stepNext, () => ui.stepBy(1)),
      pageKey(ACC_SHORTCUTS.stepPrevious, () => ui.stepBy(-1)),
      // At drill width a step fills the screen: playing would open it over the list.
      {
        ...pageKey(ACC_SHORTCUTS.play, () => ui.togglePlay(), `${ACC_SHORTCUT_SKIP.ownKeys}, ${ACC_SHORTCUT_SKIP.activatable}`),
        when: () => inView() && ui.layout !== 'drill',
      },
      pageKey(ACC_SHORTCUTS.nextProblem, () => ui.stepProblem(1)),
      pageKey(ACC_SHORTCUTS.previousProblem, () => ui.stepProblem(-1)),
    ],
    // On the canvas the listener sits on the document, so it hears a key after the view's own controls had it.
    { scope: compact ? 'document' : 'window' },
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const target = e.target as HTMLElement;
    if (target.closest('[role="menu"]')) return;
    if (target.id === `${id}-q` && ui.state.q) {
      e.preventDefault();
      ui.setQuery('');
      return;
    }
    if ((layout !== 'split' && open) || (layout === 'split' && open && sel !== OVERVIEW)) {
      e.preventDefault();
      ui.closeDetail();
    }
  };

  // The card header only when it holds something: with the mode switch in the page header, Context has none.
  // Outside the Playground it always shows: it holds the full-screen toggle.
  const cardHead = !compact || modeSwitch === 'card' || mode === 'waterfall';
  // On the canvas the run figures sit over the steps: a divider on the text's edge between the two.
  const figuresAbove = compact && (hasKpis || hasBand);
  const left = (
    <section aria-label={TRAJ_STEPS_CARD} className={compact ? FLAT : cn(CARD, layout === 'split' ? STEPS_CORNERS : ACC_GROUP_OUTER)}>
      {/* On the canvas the controls sit on the text's edge, between the run figures and the column heads: a divider over
          them spans the content, 12px above the controls, the column heads 8px under them, the row 36px tall in both modes.
          In a card the band is the step
          card's header height (52px), so the two header rules meet across the seam. */}
      {cardHead && <div className={cn('flex flex-wrap items-center gap-2', compact ? cn('mx-4 box-content min-h-9 pb-2', figuresAbove && cn(DIVIDER_ABOVE, 'pt-3')) : 'min-h-[52px] border-b border-ui-on-surface-low px-4 py-2.5')}>
        {modeSwitch === 'card' && (
          <div className="max-sm:min-w-0 max-sm:max-w-full max-sm:overflow-x-auto">
            <SegmentedSwitch
              id={`${id}-mode`}
              label={TRAJ_TABS_ARIA}
              value={mode}
              onChange={changeMode}
              options={VIEW_MODES.map((m) => ({ id: m, label: MODE_LABEL[m] }))}
            />
          </div>
        )}
        {layout !== 'split' && !compact && (
          <button type="button" id={`${id}-ovw`} data-fk="ovw" onClick={ui.openOverview} className={cn('body-medium inline-flex h-9 shrink-0 items-center rounded-full px-3 hover:bg-ui-state-hover max-sm:h-11', ACC_ROW_FOCUS)}>
            {TRAJ_OVERVIEW_BUTTON}
          </button>
        )}
        <span className="flex-1" />
        {mode === 'waterfall' && (
          // The search is its icon until pressed, then grows inline into the field (`AdkExpandableSearch`, as the agents
          // table's header). With words in it, the matches and the
          // stepping arrows follow it; its ✕ clears.
          <div className="flex min-w-0 items-center gap-1">
            <ExpandableSearch id={`${id}-q`} value={ui.state.q} onChange={ui.setQuery} placeholder={ACC_NAV_SEARCH} ariaLabel={TRAJ_SEARCH_ARIA} openWidth={compact ? 200 : 240} />
            {ui.state.q && ui.rows.matches !== null && (
              <span className="flex shrink-0 items-center gap-0.5 body-small text-ui-on-surface-variant">
                <span className="whitespace-nowrap px-1">{trajMatches(ui.rows.matches)}</span>
                <HeaderIconButton id={`${id}-match-prev`} icon="keyboard_arrow_up" label={TRAJ_SEARCH_PREV} onClick={() => ui.goToMatch(-1)} />
                <HeaderIconButton id={`${id}-match-next`} icon="keyboard_arrow_down" label={TRAJ_SEARCH_NEXT} onClick={() => ui.goToMatch(1)} />
              </span>
            )}
          </div>
        )}
        {/* The Playground canvas has its own full screen; a phone's drill-in already fills the screen. */}
        {!compact && !phone && <CanvasFullscreenToggle id={`${id}-fullscreen`} size={ACC_ACTION_BUTTON_SIZE} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />}
      </div>}
      <div className="flex min-h-0 flex-1 flex-col">
        {mode === 'context' ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <TrajectoryContext id={`${id}-context`} app={app} model={model} cur={curStep} onSelect={pickStep} onInspectNode={inspectNode} onReplayStep={onReplayStep} marks={bandMarks} runContext={hasRunContext(t)} />
          </div>
        ) : (
          <TrajectoryTree id={`${id}-tree`} t={t} ui={ui} compact={compact} wide={canvasWide} phaseLabel={phaseLabel} phaseHue={phaseHue} turnFilter={turnFilter} />
        )}
      </div>
    </section>
  );

  if (t.leaves.length === 0) return <TrajectoryState id={`${id}-empty`} kind="empty" />;
  const drillDetail = layout === 'drill' && open;
  const note = readerNote(t.model);
  // The cards size to their content (the taller of the two), capped at the window below the header, facts and band (never under 430 px), and scroll inside past it; never under 280 px.
  // With no facts line (the Traces run page) they start its 36px higher and keep the same bottom edge. In the Playground
  // (`compact`) the list and the step fill the canvas tab instead, flat on it: every line starts on the canvas's 16px
  // text edge, 16px under the tab's toolbar, whose rule is the tab's only one.
  const cap = compact ? '' : `max(430px, calc(100dvh - ${(hasBand && !drillDetail ? (ui.state.band ? 240 : 56) : 0) + (hasKpis && !drillDetail ? (denseKpis ? 72 : 100) : 0) + (data.slots.gate && !drillDetail ? 70 : 0) + (facts ? 250 : 214)}px))`;
  // min-height beats max-height in CSS, so the floor and the seen height are themselves clamped to the cap.
  const cardsHeight = compact || expanded ? undefined : { minHeight: `max(${CARDS_FLOOR}, min(${seenH}px, ${cap}))`, maxHeight: cap };
  const fill = compact || expanded ? 'min-h-0 flex-1' : '';
  const cards = drillDetail ? (
    <div data-cards className={cn('flex', fill)} style={cardsHeight}>{detail}</div>
  ) : layout === 'split' ? (
    <div ref={splitGrid} data-cards className={cn('flex', fill)} style={cardsHeight}>
      {/* A flex row, not a grid: its stretched height follows max-height, a grid's auto row does not. */}
      <div className="flex min-w-0" style={{ flex: `${splitFrac} 1 0%` }}>{left}</div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={TRAJ_SPLITTER_ARIA}
        aria-valuemin={30}
        aria-valuemax={70}
        aria-valuenow={Math.round(splitFrac * 100)}
        tabIndex={0}
        data-fk="split"
        {...splitHandle}
        // The joined pair's 4px seam is the handle itself; its target reaches 4px past it on each side.
        style={{ width: ACC_GROUP_GAP_PX }}
        className={cn("group relative shrink-0 cursor-col-resize touch-none before:absolute before:inset-y-0 before:-inset-x-1 before:content-['']", ACC_ROW_FOCUS)}
      >
        <i aria-hidden className="absolute inset-y-8 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent group-focus-visible:bg-ui-on-surface" />
      </div>
      <div className="flex min-w-0" style={{ flex: `${1 - splitFrac} 1 0%` }}>{detail}</div>
    </div>
  ) : (
    <div data-cards className={cn('flex flex-col', fill)} style={cardsHeight}>
      {left}
    </div>
  );
  return (
    <div id={id} ref={rootRef} onKeyDown={onKeyDown} className={cn('traj-root flex min-h-0 flex-1 flex-col', compact && !drillDetail && 'pt-4')} data-layout={layout}>
      {!drillDetail && note && <p id={`${id}-notes`} title={note.detail} className={cn('body-small mb-2 text-ui-on-surface-variant', compact && 'px-4')}>{note.text}</p>}
      {!drillDetail && facts && <Facts id={`${id}-facts`} t={t} ui={ui} status={resolvedStatus} figures={!hasKpis} compact={compact} />}
      {!drillDetail && data.slots.partial && <p id={`${id}-partial`} className={cn('body-small mb-3 text-ui-on-surface-variant', facts && '-mt-2', compact && 'px-4')}>{TRAJ_PARTIAL_NOTE}</p>}
      {data.slots.gate && !drillDetail && <TrajectoryGate id={`${id}-gate`} gate={data.slots.gate} />}
      {(hasKpis || hasBand) && !drillDetail && (
        <TrajectoryKpis
          id={`${id}-kpis`}
          kpis={hasKpis ? kpis : []}
          compact={compact}
          dense={denseKpis}
          band={hasBand ? (corners) => <TrajectoryBand id={`${id}-band`} t={t} ui={ui} rows={data.slots.segments} episodeLensId={epLens?.id} episodeStyle={episodeStyle} pins={pins} marks={bandMarks} corners={corners} /> : undefined}
        />
      )}
      {compact ? (
        cards
      ) : (
        // Full screen keeps the same cards on the page surface, 12px from the window edges (the studio frame).
        <CanvasFullscreenFrame expanded={expanded} onExit={exitExpanded}>
          <div ref={cardsRef} data-fullscreen={expanded || undefined} className={cn('flex flex-col', expanded && 'h-full bg-ui-surface p-3')}>
            {cards}
          </div>
        </CanvasFullscreenFrame>
      )}
    </div>
  );
};
