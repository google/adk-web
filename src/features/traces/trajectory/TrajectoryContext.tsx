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
import type { PlacedMark } from '../run/traceRunModel.ts';

import { TRACES_KPI_ESTIMATED } from '../../../copy.ts';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_CARD_MUTED, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_ROW_HOVER, ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { VIZ_CATEGORICAL, VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { hasModelStepSignal, isModelStep } from '../atif/analyze.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import { fillCopy, fmtTokens } from '../run/traceRunModel.ts';
import {
  chartTakeaway,
  defaultContextStepIndex,
  contextGroupOf,
  replayInputForStep,
  runContextCalls,
  stepContextBreakdown,
  type ContextCategoryKey,
} from './stepViewsModel.ts';
import {
  TRACES_EMPTY_CELL,
  TRACES_KIND_COMPACTION,
  TRACES_KPI_CACHED,
  TRAJ_ESTIMATED_SPLIT,
  TRAJ_ESTIMATED_SPLIT_LABEL,
  TRAJ_MODEL_CALLS_HEAD,
  TRAJ_NO_MODEL_CALL,
  trajShowEarlierCalls,
  trajShowLaterCalls,
  trajContextInNode,
  TRACES_RUN_CONTEXT_BAR_ARIA,
  TRACES_RUN_CONTEXT_CACHED_DETAIL,
  TRACES_RUN_CONTEXT_CACHED_SHARE,
  TRACES_RUN_CONTEXT_CACHED_UNMEASURED,
  TRACES_RUN_CONTEXT_CALLS_TITLE,
  TRACES_RUN_CONTEXT_CALL_META,
  TRACES_RUN_CONTEXT_CALL_META_CACHED,
  TRACES_RUN_CONTEXT_CALL_META_OUT,
  TRACES_RUN_CONTEXT_CALL_META_OUT_CACHED,
  TRACES_RUN_CONTEXT_CALL_TITLE,
  TRACES_RUN_CONTEXT_COL_CACHED,
  TRACES_RUN_CONTEXT_COL_COMPOSITION,
  TRACES_RUN_CONTEXT_COL_STEP,
  TRACES_RUN_CONTEXT_COL_TOKENS,
  TRACES_RUN_CONTEXT_PEAK_BADGE,
  TRACES_RUN_CONTEXT_SHARE_PCT,
  TRACES_RUN_INSPECT_NODE,
  TRACES_RUN_REPLAY_STEP,
  TRACES_SCRUB_NEXT,
  TRACES_SCRUB_PREV,
} from '../../../copy.ts';

/** A section of the card: ruled off from the next, not a card inside a card. */
const SECTION = 'flex flex-col gap-2 border-b border-ui-on-surface-low px-4 py-4 last:border-b-0';

/** Model calls drawn in the table before "Show more". */
const CALLS_WINDOW = 50;

const CATEGORY_SWATCH: Record<ContextCategoryKey, { fill: string; ink: string }> = {
  system: VIZ_CATEGORICAL.blue,
  toolSchemas: VIZ_CATEGORICAL.violet,
  capabilities: VIZ_CATEGORICAL.cyan,
  history: VIZ_CATEGORICAL.orange,
  toolOutput: VIZ_CATEGORICAL.teal,
};

/** The run's marks as chips: each one selects the step it sits on. */
const MarkChips: React.FC<{ marks: readonly PlacedMark[]; onSelect: (stepIndex: number) => void }> = ({ marks, onSelect }) =>
  marks.length === 0 ? null : (
    <div data-mark-chips className="flex flex-wrap items-center gap-1.5 pt-0.5">
      {marks.map((m, k) => (
        <button
          key={`${m.kind}-${m.i}-${k}`}
          type="button"
          data-timeline-mark={m.kind}
          onClick={() => onSelect(m.i)}
          className={cn('inline-flex items-center gap-1.5 rounded-small bg-ui-surface px-2 py-0.5 body-small text-ui-on-surface-variant', ACC_ROW_HOVER)}
        >
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: m.kind === 'error' ? VIZ_INK.bad : VIZ_INK.accent }} />
          <span>{m.label}</span>
        </button>
      ))}
    </div>
  );

export interface TrajectoryContextProps {
  /** The run has one context window (`hasRunContext`); false for a workflow, whose calls are grouped by node. */
  runContext?: boolean;
  id: string;
  app: string;
  model: AtifModel;
  /** The selected step's index, or null when a turn, agent or the overview is selected. */
  cur: number | null;
  /** Selects a step (by index) in the one selection. */
  onSelect: (stepIndex: number) => void;
  onInspectNode: (node: string) => void;
  /** Replays the step in the Playground; only the Playground passes it. */
  onReplayStep?: (stepIndex: number, prompt: string) => void;
  /** The run's marks, as chips that select their step. */
  marks?: readonly PlacedMark[];
}

/**
 * The Context mode (#278): what filled each model call (system, tool schemas, capability items from archetypes,
 * history, tool output, and cached share) from span usage, extending Peak context (`chartTakeaway`). It reads and moves
 * the one selection, so the step open here is the step open in the detail card.
 */
export const TrajectoryContext: React.FC<TrajectoryContextProps> = ({ id, app, model, cur, onSelect, onInspectNode, onReplayStep, marks = [], runContext = true }) => {
  const takeaway = useMemo(() => chartTakeaway(model), [model]);
  // A run of two thousand model calls draws its first hundred and opens the rest on request; the open call always shows.
  // The calls table draws a window around the open call, grown by Show earlier and Show later.
  const [grow, setGrow] = useState({ before: 0, after: 0 });
  const activeStepIndex = useMemo(() => defaultContextStepIndex(model, cur), [model, cur]);
  const breakdown = useMemo(
    () => stepContextBreakdown(model, activeStepIndex, app),
    [model, activeStepIndex, app],
  );
  const calls = useMemo(() => runContextCalls(model, app), [model, app]);

  // The view shows its own empty state before any mode draws.
  if (!model.steps.length) return null;

  const peakStepId = model.steps[takeaway.peakI]?.id ?? 1;
  // Bars scale to the run's peak, or per node when the run has no one context (a workflow).
  const runCtx = runContext;
  const nodePeak = new Map<string, number>();
  const nodeCalls = new Map<string, number>();
  if (!runCtx) for (const c of calls) { const k = contextGroupOf(model.steps[c.stepIndex]); nodePeak.set(k, Math.max(nodePeak.get(k) ?? 0, c.total)); nodeCalls.set(k, (nodeCalls.get(k) ?? 0) + 1); }
  const runPeak = calls.reduce((max, c) => Math.max(max, c.total), breakdown.total);
  const peakMaxFor = (c: { stepIndex: number; total: number }) => (runCtx ? Math.max(1, runPeak) : Math.max(1, nodePeak.get(contextGroupOf(model.steps[c.stepIndex])) ?? c.total));
  const runCachedPct = model.summary.cachedShare !== null ? Math.round(model.summary.cachedShare * 100) : null;
  const activeCallIdx = Math.max(
    0,
    calls.findIndex((c) => c.stepIndex === breakdown.stepIndex),
  );
  const winStart = Math.max(0, activeCallIdx - CALLS_WINDOW - grow.before);
  const winEnd = Math.min(calls.length, activeCallIdx + CALLS_WINDOW + 1 + grow.after);
  const canPrev = activeCallIdx > 0;
  const canNext = activeCallIdx < calls.length - 1;
  const tokPrefix = model.summary.measured ? '' : '~';
  const callTokens = `${tokPrefix}${fmtTokens(breakdown.total)}`;
  const callOut = `${tokPrefix}${fmtTokens(breakdown.completion)}`;
  const callMetaText =
    breakdown.completion > 0
      ? breakdown.cachedPct !== null
        ? fillCopy(TRACES_RUN_CONTEXT_CALL_META_OUT_CACHED, {
            step: breakdown.stepId,
            actor: breakdown.transition,
            tokens: callTokens,
            out: callOut,
            pct: breakdown.cachedPct,
          })
        : fillCopy(TRACES_RUN_CONTEXT_CALL_META_OUT, {
            step: breakdown.stepId,
            actor: breakdown.transition,
            tokens: callTokens,
            out: callOut,
          })
      : breakdown.cachedPct !== null
        ? fillCopy(TRACES_RUN_CONTEXT_CALL_META_CACHED, {
            step: breakdown.stepId,
            actor: breakdown.transition,
            tokens: callTokens,
            pct: breakdown.cachedPct,
          })
        : fillCopy(TRACES_RUN_CONTEXT_CALL_META, {
            step: breakdown.stepId,
            actor: breakdown.transition,
            tokens: callTokens,
          });
  const replayPrompt = replayInputForStep(model, breakdown.stepIndex);

  return (
    <section
      id={id}
      data-testid={id}
      data-active-step={breakdown.stepId}
      data-peak-step={peakStepId}
      className="flex min-w-0 flex-col"
    >
      <div id="adk-trace-run-context-summary" className={cn(SECTION)}>
        <h2 className={cn(ACC_CARD_TITLE, 'tabular-nums')}>
          {fillCopy(TRAJ_MODEL_CALLS_HEAD, { count: calls.length })}
          {runCachedPct !== null && <span className={cn('ml-1.5 font-normal', ACC_CARD_MUTED)}>{`(${fillCopy(TRACES_KPI_CACHED, { pct: runCachedPct })})`}</span>}
        </h2>

        <MarkChips marks={marks} onSelect={onSelect} />
      </div>

      {!runCtx && cur !== null && model.steps[cur] && !isModelStep(model.steps[cur], hasModelStepSignal(model.steps)) && (
        <p id="adk-trace-run-context-no-call" className={cn(SECTION, ACC_CARD_MUTED)}>{TRAJ_NO_MODEL_CALL}</p>
      )}
      <div
        id="adk-trace-run-context-call"
        data-step={breakdown.stepId}
        className={cn(SECTION, 'gap-3.5')}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h2 className={ACC_CARD_TITLE}>{!runCtx && contextGroupOf(model.steps[breakdown.stepIndex]) ? trajContextInNode(contextGroupOf(model.steps[breakdown.stepIndex])) : TRACES_RUN_CONTEXT_CALL_TITLE}</h2>
            {(() => {
              const metaSpan = (
                <span
                  id="adk-trace-run-context-call-meta"
                  style={{ fontFamily: CODE_FONT_FAMILY }}
                  className="truncate body-small tabular-nums text-ui-on-surface-variant"
                >
                  {callMetaText}
                </span>
              );
              return model.summary.measured ? metaSpan : <Tooltip content={TRACES_KPI_ESTIMATED}>{metaSpan}</Tooltip>;
            })()}
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
            <HeaderIconButton
              id="adk-trace-run-context-prev"
              icon="chevron_left"
              label={TRACES_SCRUB_PREV}
              disabled={!canPrev}
              onClick={() => canPrev && onSelect(calls[activeCallIdx - 1].stepIndex)}
            />
            <HeaderIconButton
              id="adk-trace-run-context-next"
              icon="chevron_right"
              label={TRACES_SCRUB_NEXT}
              disabled={!canNext}
              onClick={() => canNext && onSelect(calls[activeCallIdx + 1].stepIndex)}
            />
            <Button
              id="adk-trace-run-context-inspect-node"
              data-node={breakdown.actor}
              variant="tonal-kit"
              size="ui-small"
              icon={<Icon>account_tree</Icon>}
              onClick={() => onInspectNode(breakdown.actor)}
            >
              {fillCopy(TRACES_RUN_INSPECT_NODE, { node: breakdown.actor })}
            </Button>
            {onReplayStep && (
              <Button
                id="adk-trace-run-context-replay-step"
                data-step={breakdown.stepId}
                variant="tonal-kit"
                size="ui-small"
                icon={<Icon>chat_bubble</Icon>}
                onClick={() => onReplayStep(breakdown.stepIndex, replayPrompt)}
              >
                {TRACES_RUN_REPLAY_STEP}
              </Button>
            )}
          </div>
        </div>

        <div
          id="adk-trace-run-context-bar"
          role="img"
          aria-label={fillCopy(TRACES_RUN_CONTEXT_BAR_ARIA, { step: breakdown.stepId })}
          className="flex h-3.5 w-full overflow-hidden rounded-small bg-ui-surface"
        >
          {breakdown.categories.map((cat) => {
            if (cat.tokens <= 0) return null;
            const widthPct = Math.max(2, cat.share * 100);
            return (
              <div
                key={cat.key}
                data-context-segment={cat.key}
                style={{ width: `${widthPct}%`, background: CATEGORY_SWATCH[cat.key].fill }}
                className="h-full transition-all"
              />
            );
          })}
        </div>

        <div data-estimated className={cn('w-fit', ACC_CARD_MUTED)} title={TRAJ_ESTIMATED_SPLIT}>{TRAJ_ESTIMATED_SPLIT_LABEL}</div>
        <div id="adk-trace-run-context-categories" className="flex flex-col divide-y divide-ui-on-surface-low">
          {breakdown.categories.map((cat) => (
            <div
              key={cat.key}
              id={`adk-trace-run-context-cat-${cat.key}`}
              data-context-category={cat.key}
              data-tokens={cat.tokens}
              className="flex flex-wrap items-center justify-between gap-3 py-2"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-extra-small"
                    style={{ background: CATEGORY_SWATCH[cat.key].fill }}
                  />
                  <span className="body-medium text-ui-on-surface">{cat.label}</span>
                  <span className={ACC_CARD_MUTED}>{cat.description}</span>
                </div>
                {cat.items && cat.items.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pl-4 pt-0.5">
                    {cat.items.map((item) => (
                      <span
                        key={item}
                        data-context-item={item}
                        style={{ fontFamily: CODE_FONT_FAMILY }}
                        className="rounded-small bg-ui-surface px-1.5 py-0.5 body-small text-ui-on-surface-variant"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                <span className="body-medium text-ui-on-surface">{fmtTokens(cat.tokens)}</span>
                <span className={cn('w-10 text-right', ACC_CARD_MUTED)}>
                  {fillCopy(TRACES_RUN_CONTEXT_SHARE_PCT, { pct: cat.pct })}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div
          id="adk-trace-run-context-cached"
          data-cached-pct={breakdown.cachedPct ?? undefined}
          className="flex flex-wrap items-center justify-between gap-3 rounded-medium bg-ui-surface px-3.5 py-2.5"
        >
          <span className="body-small text-ui-on-surface">{TRACES_RUN_CONTEXT_CACHED_SHARE}</span>
          <span className={cn('tabular-nums', ACC_CARD_MUTED)}>
            {breakdown.cachedPct !== null
              ? fillCopy(TRACES_RUN_CONTEXT_CACHED_DETAIL, {
                  cached: fmtTokens(breakdown.cached),
                  prompt: fmtTokens(breakdown.prompt),
                  pct: breakdown.cachedPct,
                })
              : TRACES_RUN_CONTEXT_CACHED_UNMEASURED}
          </span>
        </div>
      </div>

      <div id="adk-trace-run-context-calls" className={cn(SECTION)}>
        <h3 className={ACC_CARD_TITLE}>{TRACES_RUN_CONTEXT_CALLS_TITLE}</h3>
        <div className="flex flex-col">
          <div className={cn('grid grid-cols-[minmax(140px,1.2fr)_minmax(160px,2fr)_80px_72px] items-center gap-3 pb-1.5', ACC_CARD_MUTED)}>
            <span>{TRACES_RUN_CONTEXT_COL_STEP}</span>
            <span>{TRACES_RUN_CONTEXT_COL_COMPOSITION}</span>
            <span className="text-right">{TRACES_RUN_CONTEXT_COL_TOKENS}</span>
            <span className="text-right">{TRACES_RUN_CONTEXT_COL_CACHED}</span>
          </div>
          {winStart > 0 && (
            <button type="button" id="adk-trace-run-context-earlier" className={cn(ACC_TEXT_ACTION, 'mb-1 self-start')} onClick={() => setGrow((g) => ({ ...g, before: g.before + CALLS_WINDOW }))}>
              {trajShowEarlierCalls(Math.min(winStart, CALLS_WINDOW))}
            </button>
          )}
          {calls.slice(winStart, winEnd).map((call, ci, list) => {
            const selected = call.stepIndex === breakdown.stepIndex;
            const fillRatio = Math.max(0.04, Math.min(1, call.total / peakMaxFor(call)));
            const node = runCtx ? '' : contextGroupOf(model.steps[call.stepIndex]);
            const head = ci === 0 || node !== contextGroupOf(model.steps[list[ci - 1].stepIndex]);
            return (
              <React.Fragment key={call.stepId}>
              {head && node && (nodeCalls.get(node) ?? 0) > 1 && <div data-node-head className={cn('px-2 pb-0.5 pt-2', ACC_CARD_MUTED)}>{node}</div>}
              <button
                id={`adk-trace-run-context-row-${call.stepId}`}
                type="button"
                data-step-index={call.stepIndex}
                aria-current={selected ? 'step' : undefined}
                onClick={() => onSelect(call.stepIndex)}
                className={cn(
                  'grid grid-cols-[minmax(140px,1.2fr)_minmax(160px,2fr)_80px_72px] items-center gap-3 rounded-small px-2 py-1.5 text-left',
                  ACC_ROW_HOVER,
                  selected && 'bg-ui-surface',
                )}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span style={{ fontFamily: CODE_FONT_FAMILY }} className="truncate body-small tabular-nums text-ui-on-surface">
                    {`#${call.stepId} ${call.transition}`}
                  </span>
                  {runCtx && call.isPeak && (
                    <span className="shrink-0 rounded-small bg-ui-accent-container px-1.5 py-0.5 body-small text-ui-on-surface">
                      {TRACES_RUN_CONTEXT_PEAK_BADGE}
                    </span>
                  )}
                  {call.compacted && (
                    <span className="shrink-0 rounded-small bg-ui-surface px-1.5 py-0.5 body-small text-ui-on-surface-variant">
                      {TRACES_KIND_COMPACTION}
                    </span>
                  )}
                </div>

                <div className="flex h-2 w-full items-center overflow-hidden rounded-full bg-ui-surface">
                  <div style={{ width: `${fillRatio * 100}%` }} className="flex h-full overflow-hidden rounded-full">
                    {call.categories.map((cat) => {
                      if (cat.tokens <= 0) return null;
                      return (
                        <span
                          key={cat.key}
                          style={{ width: `${cat.share * 100}%`, background: CATEGORY_SWATCH[cat.key].fill }}
                          className="block h-full"
                        />
                      );
                    })}
                  </div>
                </div>

                <span className="text-right body-small tabular-nums text-ui-on-surface">
                  {fmtTokens(call.total)}
                </span>
                <span className={cn('text-right tabular-nums', ACC_CARD_MUTED)}>
                  {call.cachedPct !== null
                    ? fillCopy(TRACES_RUN_CONTEXT_SHARE_PCT, { pct: call.cachedPct })
                    : TRACES_EMPTY_CELL}
                </span>
              </button>
              </React.Fragment>
            );
          })}
          {winEnd < calls.length && (
            <button type="button" id="adk-trace-run-context-more" className={cn(ACC_TEXT_ACTION, 'mt-1 self-start')} onClick={() => setGrow((g) => ({ ...g, after: g.after + CALLS_WINDOW }))}>
              {trajShowLaterCalls(Math.min(calls.length - winEnd, CALLS_WINDOW))}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

