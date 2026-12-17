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

// Compare runs (`?exp=A,B[,C]`): a top card with the summary, then a bottom section that compares the runs side by
// side, keeping every technical detail. Top to bottom:
// - Summary: the verdict on the headline metric (its change against the baseline and whether it is beyond noise), then
//   every metric as a dumbbell row: each run's mark carries its letter (A hollow, the others solid),
//   the line from A to each run coloured only beyond noise, the pass bar the hub reports as a dashed tick. The
//   legend ends the Summary title's line, each run's mark beside its name.
// - The runs as connected columns on the wave band (`AccConnectedColumns`): one card each, 4px seams, small inner corners,
//   draggable. A card holds the run's facts from the hub's run record (source and engine version, run id, harness, model,
//   commit, dataset version, start, duration, Harbor job, location), its metrics (the headline score with the delta chip,
//   the noise badge and the cases that moved; every other metric with its pass bar; cases passed; cost, time and tokens
//   per trial; errors; trials scored), the configuration that differs, and its cases grouped by how each moved against
//   the baseline (worse, better, same score, not in every run). The cards share their rows (CSS subgrid), so a fact, a
//   metric or a case sits on one line across runs whatever either side's text runs to.
// The first column is the baseline: dragging a run there (or Swap, with two) makes it the baseline, as the chips' menu does.
// A case row opens the case page on the baseline run; J and K walk the cases in the order shown.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { ACC_CARD_DIVIDER_ABOVE, ACC_CARD_MUTED, ACC_CARD_TEXT } from '../../../ui/shared/card.ts';
import { ACC_ROW_BLEED_FULL, ACC_ROW_FOCUS, ACC_ROW_SHAPE, ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ACC_SPRING_MS, ACC_SPRING_STEPS, cardClass, springPositionAt } from '../../../ui/shared/motion.ts';
import { ConnectedColumns, type ColumnItem } from '../../../platform/shared/calm/ConnectedColumns.tsx';
import { Table, type TablePatternColumn } from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { FlipGroup } from '../../../platform/shared/calm/FlipGroup.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { Spot } from '../../../ui/shared/Spot.tsx';
import { WaveBand } from '../../../platform/shared/WaveBand.tsx';
import { ACC_META, ACC_SECTION_TITLE_FLUSH } from '../../../ui/shared/calm/calm.ts';
import { BrandMark } from '../../../platform/brand/brand.tsx';
import { VIZ_INK, VIZ_STROKE } from '../../../ui/shared/dataviz/viz.ts';
import { VizDumbbell, VizRunMark, type VizDumbbellRow } from '../../../ui/shared/dataviz/VizParts.tsx';
import { compactNumber, relativeTime } from '../../../platform/core/format.ts';
import { PageStatusMark, Section, sectionDelay, type PageStatusTone } from '../../../platform/shared/PageFrame.tsx';
import { EVAL_CODE_STYLE, fill } from '../../../platform/shared/evalFormat.ts';
import {
  BetterMark,
  CompareRunLabel,
  DASH,
  DatasetVersionText,
  DeltaChip,
  DiffText,
  ExperimentStateChips,
  LabelPill,
  Mono,
  NoiseBadge,
  RangeStrip,
  RunLabels,
  RunLinks,
  ScoreBar,
  caseErrorsText,
  duration,
  errorRateOf,
  errorsDetailText,
  figuresOf,
  metricDelta,
  metricTick,
  metricValue,
  money,
  percent,
  sourceFact,
  VerdictMark,
} from './ExperimentBits.tsx';
import {
  baseOf,
  codeRevisionText,
  configDiffOf,
  isListSettingKey,
  isLongTextSettingKey,
  listValuesOf,
  opaqueDefinitionSummary,
  paidOf,
  settingLabel,
  type ResultsContext,
} from './ExperimentResults.tsx';
import { EXP_ID } from './ExperimentsList.tsx';
import type { EvalRun, EvalRunVerdictInfo } from '../../../platform/evals/evalRunModel.ts';
import {
  AGENT_ERROR_METRIC,
  AGENT_ERROR_UNIT,
  LARGE_CHANGE,
  agentErrorRateOf,
  caseCountOf,
  classify,
  compareRunChipLabel,
  compareRunHeader,
  compareRuns,
  criteriaOf,
  datasetLabelOf,
  formatP,
  isMultiTrial,
  metricDirection,
  metricDomain,
  metricIsPassFail,
  metricScale,
  metricUnit,
  monogram,
  rangeVerdict,
  runDisplayName,
  scoredTrialsOf,
  significance,
  sortCases,
  tokensPerTrial,
  trialsPerCaseOf,
  type Comparison,
  type MetricVerdict,
  type RunComparison,
} from '../../../platform/evals/experimentStats.ts';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import {
  ACC_EVAL_VERDICT_FAILING,
  ACC_EVAL_VERDICT_PASSING,
  ACC_EVAL_VERDICT_REGRESSED,
  ACC_PAGE_ABOUT_BATCH,
  ACC_PAGE_ABOUT_DATASET,
  ACC_PAGE_ABOUT_SOURCE,
  ACC_PAGE_ABOUT_STARTED,
  ADK_EXP_BASELINE,
  ADK_EXP_CASES,
  ADK_EXP_CASES_ERRORED_BOTH,
  ADK_EXP_CASES_ERRORED_IN,
  ADK_EXP_CASES_MOVED,
  ADK_EXP_CASE_OPEN,
  adkExpOnSharedCases,
  ADK_EXP_CHANGES,
  ADK_EXP_CHANGES_CAPTION,
  ADK_EXP_CHANGES_CAPTION_ONE,
  ADK_EXP_CHIP_BASELINE,
  ADK_EXP_CHIP_REFERENCE,
  ADK_EXP_COMPUTED_HELP,
  ADK_EXP_COMPUTED_IN_ACC,
  adkExpHubVerdictBaselineTip,
  ADK_EXP_CELL_FIGS,
  ADK_EXP_COMPARE_AGENT_ERRORS,
  ADK_EXP_COMPARE_COMMITS,
  ADK_EXP_CONFIG,
  ADK_EXP_CONFIG_CAPTION,
  ADK_EXP_CONFIG_DEF_INCOMPARABLE,
  ADK_EXP_CONFIG_SAME,
  ADK_EXP_DELTA_HELP,
  ADK_EXP_DIFF_SHOW_FULL,
  ADK_EXP_DIFF_SHOW_LESS,
  ADK_EXP_FACT_DATASET_VERSION,
  ADK_EXP_FACT_DEFINITION,
  ADK_EXP_FACT_DEFINITION_SCOPE,
  ADK_EXP_FACT_DEFINITION_SCOPE_ONE,
  ADK_EXP_FACT_DURATION,
  ADK_EXP_FACT_HARNESS,
  ADK_EXP_FACT_LABELS,
  ADK_EXP_FACT_LINKS,
  ADK_EXP_FACT_LOCATION,
  ADK_EXP_FACT_MODEL,
  ADK_EXP_FACT_REVISION,
  ADK_EXP_FACT_RUN,
  ADK_EXP_GLANCE,
  ADK_EXP_GLANCE_MULTI_BEST,
  ADK_EXP_GLANCE_MULTI_RANGE,
  ADK_EXP_GLANCE_PAIR,
  ADK_EXP_GLANCE_ROW,
  ADK_EXP_GLANCE_THRESHOLD,
  ADK_EXP_GROUP_ALL_FAIL,
  ADK_EXP_GROUP_ALL_PASS,
  ADK_EXP_GROUP_BETTER,
  ADK_EXP_GROUP_BOTH_FAIL,
  ADK_EXP_GROUP_BOTH_PASS,
  ADK_EXP_GROUP_ERRORED_ALL,
  ADK_EXP_GROUP_ERRORED_BOTH,
  ADK_EXP_GROUP_ERRORED_IN,
  ADK_EXP_GROUP_ERRORED_PAIR,
  ADK_EXP_GROUP_MISSING,
  ADK_EXP_GROUP_SAME,
  ADK_EXP_GROUP_WORSE,
  ADK_EXP_MATRIX_BEST_SR,
  ADK_EXP_MATRIX_COL_METRIC,
  ADK_EXP_MATRIX_LABEL,
  ADK_EXP_MATRIX_PASS_BAR,
  ADK_EXP_METRIC_BAR,
  ADK_EXP_NOT_SET,
  ADK_EXP_NOW_BASELINE,
  ADK_EXP_NO_TRIAL,
  ADK_EXP_PANE_METRICS,
  ADK_EXP_ROW_CALLS,
  ADK_EXP_ROW_COST,
  ADK_EXP_ROW_COST_SPLIT,
  ADK_EXP_ROW_ERRORS,
  ADK_EXP_ROW_PASSED,
  ADK_EXP_ROW_TIME,
  ADK_EXP_ROW_TOKENS,
  ADK_EXP_ROW_TOKENS_DETAIL,
  ADK_EXP_ROW_TRIALS_PASSED,
  ADK_EXP_RUNS_LABEL,
  ADK_EXP_SCORE_DETAIL,
  ADK_EXP_SET_BASELINE,
  ADK_EXP_SET_BASELINE_ARIA,
  ADK_EXP_SPREAD,
  ADK_EXP_SUMMARY,
  ADK_EXP_SWAP,
  ADK_EXP_TILE_OF,
  ADK_EXP_TILE_TOTAL,
  ADK_EXP_TILE_TRIALS,
  ADK_EXP_UNCHANGED,
  ADK_EXP_UNCLEAR_NOISE,
  ADK_EXP_UNCLEAR_NOISE_HELP,
  ADK_EXP_UNCLEAR_NO_SHARED,
  ADK_EXP_UNCLEAR_NO_SHARED_HELP,
  ADK_EXP_UNCLEAR_SAME_HELP,
  ADK_EXP_UNCLEAR_UNSHARED_ERRORS,
  ADK_EXP_UNCLEAR_UNSHARED_ERRORS_HELP,
  ADK_EXP_VERDICT_CASES,
  ADK_EXP_VERDICT_FIGURE,
  ADK_EXP_VERDICT_METRIC,
  ADK_EXP_VERDICT_MULTI_LEAD,
  ADK_EXP_VERDICT_MULTI_LEAD_BASE,
  ADK_EXP_VERDICT_MULTI_NO_CHANGE,
  ADK_EXP_VERDICT_MULTI_NO_CLEAR,
  ADK_EXP_VERDICT_MULTI_NO_SHARED,
  ADK_EXP_VERDICT_MULTI_NO_SHARED_ALL,
  ADK_EXP_VERDICT_MULTI_NONE,
  ADK_EXP_VERDICT_MULTI_PAIR_JOIN,
  ADK_EXP_VERDICT_MULTI_TIE,
  ADK_EXP_VERDICT_NONE,
  ADK_EXP_VERDICT_RUN,
  adkExpCasesTimesTrials,
  adkExpMultiBeat,
  adkExpMultiOtherRegressed,
  adkExpMultiRegressed,
  adkExpMultiTiedCount,
  ADK_EXP_VERDICT_SIG_HELP,
  ADK_EXP_VERDICT_WORD_BETTER,
  ADK_EXP_VERDICT_WORD_SAME,
  ADK_EXP_VERDICT_WORD_UNCLEAR,
  ADK_EXP_VERDICT_WORD_WORSE,
  ADK_EXP_VS_BASE,
  accStatusMoved,
} from '../../../copy.ts';

const ID = `${EXP_ID}-results`;
const TIE = 1e-12;

/** The Summary's metric names: a metric id in code reads whole at 208px (`final_response_match`). */
const SUMMARY_LABEL_W = 208;
/** The room's columns: the names, the values, the better mark. The values keep 8rem before the names give way. Keep 176px in sync with COMPARE_LABEL_W. */
const PANE_ROOM = 'grid-cols-[minmax(0,176px)_minmax(8rem,1fr)_auto] gap-x-6';
/** One row of a pane, across its columns. */
const ROW = 'col-span-full min-w-0';
/** A fact or metric row: the pane's three columns, the name, the value and the mark on the first line's baseline. */
const LINE = `${ROW} grid [grid-template-columns:subgrid] items-baseline`;

const letterOf = (c: ResultsContext, e: EvalRun) => monogram(c.exps.indexOf(e));
/** The stuck header's fade: the card's fill to nothing. */
const HEAD_FADE = 'linear-gradient(var(--sys-color-surface-bright), transparent)';

// ── Swap ────────────────────────────────────────────────────────────────────

/** The id of Swap's turn, so a second press finds the one in flight. */
const SWAP_TURN = 'acc-swap-turn';

/** A turn from `from` to `to` degrees on the cards' spring (`accSpringAt`, sampled for WAAPI like `accGridMoveFrames`). */
const turnFrames = (from: number, to: number): Keyframe[] =>
  Array.from({ length: ACC_SPRING_STEPS + 1 }, (_, i) => {
    const p = i === ACC_SPRING_STEPS ? 1 : springPositionAt((i / ACC_SPRING_STEPS) * ACC_SPRING_MS);
    return { offset: i / ACC_SPRING_STEPS, transform: `rotate(${from + (to - from) * p}deg)` };
  });

const SwapGlyph = React.forwardRef<HTMLSpanElement, { size?: number }>(({ size }, ref) => (
  <span ref={ref} className="flex">
    <Icon size={size}>swap_horiz</Icon>
  </span>
));
SwapGlyph.displayName = 'SwapGlyph';

/**
 * Swap, with two runs: the baseline and the challenger trade places. Its glyph makes a half turn while the runs travel (the
 * swap's own echo on the control; `swap_horiz` looks the same upside down, so the turn lands where it began). A press
 * while a turn is in flight turns on from where the glyph is. Reduced motion: no turn.
 */
export const CompareSwap: React.FC<{ onSwap: () => void }> = ({ onSwap }) => {
  const reduce = !!useReducedMotion();
  const glyph = useRef<HTMLSpanElement>(null);
  const turn = useRef<{ anim: Animation; from: number; to: number } | null>(null);
  const spin = () => {
    const el = glyph.current;
    if (reduce || !el || typeof el.animate !== 'function') return;
    const now = turn.current?.anim.playState === 'running' ? turn.current : null;
    const from = now ? now.from + (now.to - now.from) * springPositionAt(Number(now.anim.currentTime ?? 0)) : 0;
    const to = (now?.to ?? 0) + 180;
    now?.anim.cancel();
    turn.current = { anim: el.animate(turnFrames(from, to), { duration: ACC_SPRING_MS, easing: 'linear', id: SWAP_TURN }), from, to };
  };
  return (
    <HeaderIconButton
      id={`${ID}-swap`}
      icon={<SwapGlyph ref={glyph} />}
      label={ADK_EXP_SWAP}
      onClick={() => {
        spin();
        onSwap();
      }}
    />
  );
};

/** An id or a path that wraps after its separators (`_`, `-`, `/`, `.`), never inside a word. */
const Breakable: React.FC<{ text: string }> = ({ text }) => {
  const keyOf = createKeyCounter();
  return (
    <>
      {text.split(/(?<=[_\-/.])/).map((part, i) => (
        <React.Fragment key={keyOf(part)}>
          {i > 0 && <wbr />}
          {part}
        </React.Fragment>
      ))}
    </>
  );
};
const significantOf = (cmp: Comparison | null) => !!cmp && cmp.delta !== null && significance(cmp.p) === 'significant';

/** B's change from the baseline for a cost, a time or a count: muted words, never a chip (the results page's rule). */
function plainVs(c: ResultsContext, v: number | null | undefined, b: number | null | undefined, fmt: (x: number) => string): string | undefined {
  if (typeof v !== 'number' || typeof b !== 'number' || Math.abs(v - b) < 1e-9) return undefined;
  const d = v - b;
  return fill(ADK_EXP_VS_BASE, { change: `${d < 0 ? '\u2212' : '+'}${fmt(Math.abs(d))}`, letter: monogram(0) });
}

/** How long the run took, from the hub's start and end. */
function durationOf(e: EvalRun): string | null {
  const start = e.started ? Date.parse(e.started) : NaN;
  const end = e.finishedAt ? Date.parse(e.finishedAt) : NaN;
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? duration((end - start) / 1000) : null;
}

function revisionOf(e: EvalRun): string | null {
  return codeRevisionText(e.code);
}

function definitionOf(e: EvalRun): React.ReactNode {
  const ver = e.agent.definitionVersion;
  if (!ver) return null;
  const scope = e.agent.definitionScope;
  if (!scope?.sources?.length) return ver;
  const sources = scope.sources.join(', ');
  const count = scope.file_count;
  const tip =
    typeof count === 'number'
      ? count === 1
        ? fill(ADK_EXP_FACT_DEFINITION_SCOPE_ONE, { sources })
        : fill(ADK_EXP_FACT_DEFINITION_SCOPE, { sources, count })
      : sources;
  return (
    <Tooltip content={tip}>
      <span tabIndex={0} className="inline-block">
        {ver}
      </span>
    </Tooltip>
  );
}

const COMMIT_SHA_RE = /^[0-9a-fA-F]{7,40}$/;

function compareRepoUrl(repo: string | undefined, baseCommit: string | undefined, candCommit: string | undefined): string | null {
  if (!repo || !baseCommit || !candCommit || baseCommit === candCommit) return null;
  if (!COMMIT_SHA_RE.test(baseCommit) || !COMMIT_SHA_RE.test(candCommit)) return null;
  const trimmed = repo.trim();
  const rawUrl = trimmed.startsWith('https://')
    ? trimmed
    : /^[a-z0-9.-]+\/[^\s?#]+$/i.test(trimmed)
      ? `https://${trimmed}`
      : null;
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const cleanPath = u.pathname.replace(/\/+$/, '').replace(/\.git$/, '');
    if (!cleanPath || cleanPath === '/') return null;
    return `${u.origin}${cleanPath}/compare/${baseCommit}...${candCommit}`;
  } catch {
    return null;
  }
}

/** A metric's pass bar, from any run's record (the hub sends it with the metric). */
const thresholdOf = (c: ResultsContext, name: string) =>
  c.exps.map((e) => e.metricsByName.get(name)?.threshold).find((t) => typeof t === 'number') ?? null;

// ── Summary ─────────────────────────────────────────────────────────────────

/** The metrics in the order Compare reads them: the "sort and chart by" metric first, then the rest the compared runs measured. */
const metricsOf = (c: ResultsContext) => {
  const own = criteriaOf(c.exps);
  const pool = own.length ? own : c.group.criteria;
  return [c.headline, ...pool.filter((n) => n !== c.headline)];
};

/** Each run after the baseline against it, metric by metric: what every verdict on the page reads (`compareRuns`). */
const runComparisons = (c: ResultsContext): RunComparison[] =>
  c.exps.slice(1).map((e) => compareRuns(c.model, baseOf(c), e, metricsOf(c), c.metricCatalog));

const verdictOf = (r: RunComparison | undefined, metric: string): MetricVerdict => r?.metrics.find((m) => m.metric === metric)?.verdict ?? 'none';

const verdictWord = (v: MetricVerdict) =>
  v === 'better'
    ? ADK_EXP_VERDICT_WORD_BETTER
    : v === 'worse'
      ? ADK_EXP_VERDICT_WORD_WORSE
      : v === 'same'
        ? ADK_EXP_VERDICT_WORD_SAME
        : ADK_EXP_VERDICT_WORD_UNCLEAR;

/** "final_response_match better (+0.33), tool_trajectory worse (−0.33), Agent errors worse (+50%)": every compared metric. */
const metricsText = (c: ResultsContext, r: RunComparison) =>
  r.metrics
    .filter((m) => m.verdict !== 'none')
    .map((m) => {
      const isErr = m.metric === AGENT_ERROR_METRIC;
      return fill(ADK_EXP_VERDICT_METRIC, {
        metric: isErr ? ADK_EXP_COMPARE_AGENT_ERRORS : m.metric,
        verdict: verdictWord(m.verdict),
        delta: metricDelta(m.delta, isErr ? AGENT_ERROR_UNIT : metricUnit(c.exps, m.metric, c.metricCatalog), isErr ? undefined : m.base),
      });
    })
    .join(', ');

/**
 * The verdict sentence for Compare Summary.
 * - With two runs: lists every shared metric's verdict in its own direction ("B against A: final_response_match
 *   better (+0.33), tool_trajectory worse (−0.33).") followed by the cases that moved on the headline metric.
 * - With three or more runs: writes one concise headline sentence naming the leader(s) on the headline metric,
 *   how many challengers beat or regressed against the baseline, and whether any challenger regressed on another
 *   metric (the full per-metric breakdown sits in the Metrics by run table below).
 */
export function compareVerdict(c: ResultsContext): string {
  const base = baseOf(c);
  const runs = runComparisons(c);
  if (runs.length === 1) {
    const r = runs[0];
    // The runs go by their letters: the legend above and the columns below name them.
    const names = { run: letterOf(c, r.cand), base: letterOf(c, base), metric: c.headline };
    const text = metricsText(c, r);
    if (!text) return fill(ADK_EXP_VERDICT_NONE, names);
    const head = r.metrics.find((m) => m.metric === c.headline && m.delta !== null);
    // A lower-is-better metric's "worse" cases are the ones whose score rose.
    const [worse, better] = head ? (head.direction === 'lower' ? [head.comparison.better, head.comparison.worse] : [head.comparison.worse, head.comparison.better]) : [0, 0];
    const groups = compareCaseGroups(c);
    const errInB = groups.find((g) => g.key === 'errored-in-b')?.cases.length ?? 0;
    const errBoth = groups.find((g) => g.key === 'errored-both')?.cases.length ?? 0;
    const errInA = groups.find((g) => g.key === 'errored-in-a')?.cases.length ?? 0;
    const caseParts: string[] = [];
    if (head) caseParts.push(fill(ADK_EXP_CASES_MOVED, { worse, better }));
    if (errInB > 0) caseParts.push(fill(ADK_EXP_CASES_ERRORED_IN, { count: errInB, letter: names.run }));
    if (errBoth > 0) caseParts.push(fill(ADK_EXP_CASES_ERRORED_BOTH, { count: errBoth }));
    if (errInA > 0) caseParts.push(fill(ADK_EXP_CASES_ERRORED_IN, { count: errInA, letter: names.base }));
    const cases = caseParts.length ? ` ${fill(ADK_EXP_VERDICT_CASES, { metric: c.headline, moved: caseParts.join(', ') })}` : '';
    return `${fill(ADK_EXP_VERDICT_RUN, { ...names, metrics: text })}${cases}`;
  }
  const baseLetter = letterOf(c, base);
  const headline = c.headline;
  const dir = metricDirection(c.exps, headline, c.metricCatalog);
  const unit = metricUnit(c.exps, headline, c.metricCatalog);
  const scale = metricScale(c.exps, headline, c.metricCatalog);
  const scored = c.exps.map((e, i) => ({
    letter: monogram(i),
    score: c.model.stats(e, headline).score,
    cmp: i === 0 ? null : runs[i - 1]?.metrics.find((m) => m.metric === headline) ?? null,
  }));
  const withScore = scored.filter((s) => typeof s.score === 'number');
  if (!withScore.length) {
    return fill(ADK_EXP_VERDICT_MULTI_NONE, { metric: headline, count: c.exps.length });
  }
  const bestScore =
    dir === 'lower'
      ? Math.min(...withScore.map((s) => s.score!))
      : Math.max(...withScore.map((s) => s.score!));
  const leaders = withScore.filter((s) => Math.abs(s.score! - bestScore) <= TIE);
  let beatCount = 0;
  let regressedCount = 0;
  let otherRegressedCount = 0;
  let anySharedHead = false;
  for (const r of runs) {
    const headMetric = r.metrics.find((m) => m.metric === headline);
    const headVerdict = headMetric?.verdict ?? 'none';
    if (headMetric && headMetric.comparison.shared.length > 0) anySharedHead = true;
    if (headVerdict === 'better') beatCount += 1;
    else if (headVerdict === 'worse') regressedCount += 1;
    if (r.metrics.some((m) => m.metric !== headline && m.verdict === 'worse')) otherRegressedCount += 1;
  }
  if (!anySharedHead && leaders.length === withScore.length && otherRegressedCount === 0) {
    return fill(ADK_EXP_VERDICT_MULTI_NO_SHARED_ALL, { base: baseLetter, metric: headline });
  }
  if (anySharedHead && leaders.length === withScore.length && beatCount === 0 && regressedCount === 0 && otherRegressedCount === 0) {
    return fill(ADK_EXP_VERDICT_MULTI_NO_CLEAR, { metric: headline, count: c.exps.length });
  }
  const summaryParts: string[] = [];
  if (!anySharedHead) {
    summaryParts.push(fill(ADK_EXP_VERDICT_MULTI_NO_SHARED, { base: baseLetter }));
  } else {
    if (beatCount > 0) summaryParts.push(adkExpMultiBeat(beatCount, baseLetter));
    if (regressedCount > 0) summaryParts.push(adkExpMultiRegressed(regressedCount, beatCount === 0 ? baseLetter : null));
  }
  if (otherRegressedCount > 0) summaryParts.push(adkExpMultiOtherRegressed(otherRegressedCount));
  const summary = summaryParts.length ? summaryParts.join(', ') : fill(ADK_EXP_VERDICT_MULTI_NO_CHANGE, { base: baseLetter });
  const bestFormatted = metricValue(bestScore, unit, scale);
  if (leaders.length === 1) {
    const lead = leaders[0]!;
    if (lead.cmp && lead.cmp.delta !== null) {
      return fill(ADK_EXP_VERDICT_MULTI_LEAD, {
        leader: lead.letter,
        metric: headline,
        score: bestFormatted,
        delta: metricDelta(lead.cmp.delta, unit, lead.cmp.base),
        base: baseLetter,
        summary,
      });
    }
    return fill(ADK_EXP_VERDICT_MULTI_LEAD_BASE, {
      leader: lead.letter,
      metric: headline,
      score: bestFormatted,
      summary,
    });
  }
  const leaderNames =
    leaders.length === 2
      ? fill(ADK_EXP_VERDICT_MULTI_PAIR_JOIN, { a: leaders[0]!.letter, b: leaders[1]!.letter })
      : adkExpMultiTiedCount(leaders.length);
  return fill(ADK_EXP_VERDICT_MULTI_TIE, {
    leaders: leaderNames,
    metric: headline,
    score: bestFormatted,
    summary,
  });
}

/** Quality next to cost for pair comparison: cost and tokens per trial across A and B. */
const VerdictFigures: React.FC<{ run: RunComparison }> = ({ run }) => {
  const tokenText = (v: number | null) => (v === null ? DASH : compactNumber(Math.round(v)));
  const pairText = (a: number | null, b: number | null, fmt: (v: number | null) => string) =>
    fill(ADK_EXP_GLANCE_PAIR, { a: fmt(a), b: fmt(b) });
  return (
    <p id={`${ID}-verdict-figures`} className="flex min-w-0 flex-wrap gap-x-6 gap-y-1 body-medium tabular-nums text-ui-on-surface-variant">
      <span>{fill(ADK_EXP_VERDICT_FIGURE, { label: ADK_EXP_ROW_COST, values: pairText(run.cost.base, run.cost.cand, money) })}</span>
      {(run.tokens.base !== null || run.tokens.cand !== null) && (
        <span>{fill(ADK_EXP_VERDICT_FIGURE, { label: ADK_EXP_ROW_TOKENS, values: pairText(run.tokens.base, run.tokens.cand, tokenText) })}</span>
      )}
    </p>
  );
};

/**
 * What changed between the candidates, at the top of Compare: each setting that differs (the instructions
 * above all) as a word diff against the baseline's, one line per run that differs. None differ: no section, and the
 * runs' Configuration says they share one.
 */
/** A setting as the diff reads it: the instructions one per line (the table joins them with commas), the rest as the table shows them. */
const diffTextOf = (e: EvalRun, settings: Map<string, string | null>, key: string) =>
  key === 'extra_instructions' ? (e.config.extra_instructions ?? []).join('\n') : (settings.get(key) ?? '');

const ListDiffText: React.FC<{ id?: string; before: readonly string[]; after: readonly string[] }> = ({ id, before, after }) => {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const added = after.filter((x) => !beforeSet.has(x));
  const removed = before.filter((x) => !afterSet.has(x));
  const keyOf = createKeyCounter();
  return (
    <p id={id} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 body-medium text-ui-on-surface" style={EVAL_CODE_STYLE}>
      {added.map((item) => (
        <ins key={keyOf(`add:${item}`)} className="font-[540] no-underline">
          {`+ ${item}`}
        </ins>
      ))}
      {removed.map((item) => (
        <del key={keyOf(`rem:${item}`)} className="text-ui-on-surface-variant decoration-ui-on-surface-variant">
          {`− ${item}`}
        </del>
      ))}
    </p>
  );
};

const ExpandableDiffText: React.FC<{ id?: string; before: string; after: string }> = ({ id, before, after }) => {
  const [expanded, setExpanded] = useState(false);
  const isLong =
    Math.max(before.length, after.length) > 300 ||
    Math.max(before.split('\n').length, after.split('\n').length) > 6;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <DiffText id={id} before={before} after={after} className={!expanded && isLong ? 'line-clamp-6' : undefined} />
      {isLong && (
        <button
          id={id ? `${id}-toggle` : undefined}
          type="button"
          aria-expanded={expanded}
          className={ACC_TEXT_ACTION}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? ADK_EXP_DIFF_SHOW_LESS : ADK_EXP_DIFF_SHOW_FULL}
        </button>
      )}
    </div>
  );
};

const CompareChanges: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const { settings, changed, definitionIncomparable } = configDiffOf(c.exps);
  if (!changed.length) return null;
  const caption =
    changed.length === 1
      ? ADK_EXP_CHANGES_CAPTION_ONE
      : fill(ADK_EXP_CHANGES_CAPTION, { count: changed.length });
  const baseRun = c.exps[0];
  return (
    <Section id={`${ID}-changes`} title={ADK_EXP_CHANGES} end={<span className={ACC_META}>{caption}</span>} delay={sectionDelay(1)}>
      <SectionCard id={`${ID}-changes-card`} innerClassName="flex flex-col gap-4">
        {changed.map((k) => {
          const before = diffTextOf(baseRun, settings[0], k);
          const beforeList = isListSettingKey(k, c.exps) ? listValuesOf(baseRun, k) : null;
          return (
            <div key={k} id={`${ID}-change-${k}`} data-change-key={k} className="flex min-w-0 flex-col gap-1">
              <span className={ACC_CARD_MUTED}>{settingLabel(k)}</span>
              {c.exps.slice(1).map((e, n) => {
                const after = diffTextOf(e, settings[n + 1], k);
                if (after === before) return null;
                const diffId = `${ID}-change-${k}-${letterOf(c, e)}`;
                const compareUrl =
                  k === 'revision'
                    ? compareRepoUrl(e.code.repository ?? baseRun.code.repository, baseRun.code.commit, e.code.commit)
                    : null;
                return (
                  <div key={e.runId} className="flex min-w-0 items-start gap-2">
                    {c.exps.length > 2 && (
                      <span className="flex h-[1lh] shrink-0 items-center body-medium">
                        <Mono letter={letterOf(c, e)} />
                      </span>
                    )}
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                      {beforeList ? (
                        <ListDiffText id={diffId} before={beforeList} after={listValuesOf(e, k)} />
                      ) : isLongTextSettingKey(k, c.exps) ? (
                        <ExpandableDiffText id={diffId} before={before} after={after} />
                      ) : (
                        <DiffText id={diffId} before={before} after={after} />
                      )}
                      {compareUrl && (
                        <Tooltip content={compareUrl} className="!max-w-[min(480px,calc(100vw-32px))]">
                          <a
                            id={`${ID}-change-revision-compare-${letterOf(c, e)}`}
                            href={compareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={ACC_TEXT_ACTION}
                          >
                            <span>{ADK_EXP_COMPARE_COMMITS}</span>
                            <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">
                              open_in_new
                            </Icon>
                          </a>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {definitionIncomparable && (
          <p id={`${ID}-change-def-incomparable`} className={ACC_CARD_MUTED}>
            {ADK_EXP_CONFIG_DEF_INCOMPARABLE}
          </p>
        )}
      </SectionCard>
    </Section>
  );
};

/** The key: each run's lettered mark and disambiguated label, then the pass bar's tick; wraps cleanly inside Summary. */
const GlanceLegend: React.FC<{ c: ResultsContext; threshold: boolean }> = ({ c, threshold }) => {
  const reduce = !!useReducedMotion();
  return (
    // A new order fades the runs' items in where they land, with the chips.
    <FlipGroup
      as="ul"
      id={`${ID}-legend`}
      className={cn('flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5', ACC_META)}
      flipKey={c.exps.map((e) => e.runId).join(',')}
      reduce={reduce}
    >
      {c.exps.map((e, i) => {
        const label = compareRunChipLabel(e, c.exps);
        return (
          <li key={e.runId} data-acc-flip={e.runId} data-acc-flip-fade="" className="flex min-w-0 max-w-[320px] items-center gap-2">
            {/* The plot's own mark, so the key reads letter to name. */}
            <VizRunMark letter={monogram(i)} reference={i === 0} />
            <CompareRunLabel label={label} />
          </li>
        );
      })}
      {threshold && (
        <li className="flex items-center gap-1.5">
          <svg width={10} height={12} aria-hidden className="shrink-0">
            <line x1={5} x2={5} y1={0} y2={12} style={{ stroke: VIZ_INK.baseline }} strokeWidth={VIZ_STROKE.reference} strokeDasharray="3 2" />
          </svg>
          {ADK_EXP_GLANCE_THRESHOLD}
        </li>
      )}
    </FlipGroup>
  );
};

const HUB_VERDICT_META: Record<EvalRunVerdictInfo['verdict'], { label: string; tone: PageStatusTone }> = {
  passing: { label: ACC_EVAL_VERDICT_PASSING, tone: 'neutral' },
  below_gate: { label: ACC_EVAL_VERDICT_FAILING, tone: 'error' },
  regressed: { label: ACC_EVAL_VERDICT_REGRESSED, tone: 'error' },
};

const verdictReasonOf = (
  c: ResultsContext,
  base: EvalRun,
  cand: EvalRun,
  metric: RunComparison['metrics'][number],
): { reason?: string; tooltip?: string } => {
  const sharedCases = metric.comparison.shared;
  const trials =
    metric.metric === AGENT_ERROR_METRIC
      ? sharedCases.reduce((sum, cid) => {
          const counted = (e: EvalRun) => (e.cases.get(cid) ?? []).filter((t) => classify(t) === 'ok' || classify(t) === 'agent').length;
          return sum + counted(base) + counted(cand);
        }, 0)
      : sharedCases.reduce(
          (sum, cid) => sum + (c.model.stats(base, metric.metric).cases.get(cid)?.n ?? 0) + (c.model.stats(cand, metric.metric).cases.get(cid)?.n ?? 0),
          0,
        );
  const cases = sharedCases.length;
  if (metric.verdict === 'better' || metric.verdict === 'worse') {
    return metric.p !== null
      ? { tooltip: fill(ADK_EXP_VERDICT_SIG_HELP, { cases, trials, p: formatP(metric.p) }) }
      : {};
  }
  if (metric.verdict === 'same') {
    return { tooltip: fill(ADK_EXP_UNCLEAR_SAME_HELP, { cases, trials }) };
  }
  if (metric.verdict !== 'unclear') return {};
  if (cases > 0 && metric.p === null && metric.metric === AGENT_ERROR_METRIC) {
    return {
      reason: ADK_EXP_UNCLEAR_UNSHARED_ERRORS,
      tooltip: fill(ADK_EXP_UNCLEAR_UNSHARED_ERRORS_HELP, { cases }),
    };
  }
  if (metric.p === null || cases === 0) {
    return { reason: ADK_EXP_UNCLEAR_NO_SHARED, tooltip: ADK_EXP_UNCLEAR_NO_SHARED_HELP };
  }
  const p = formatP(metric.p);
  return {
    reason: fill(ADK_EXP_UNCLEAR_NOISE, { trials, p }),
    tooltip: fill(ADK_EXP_UNCLEAR_NOISE_HELP, { cases, trials, p }),
  };
};

/** Compact dumbbell readout for 3+ runs so tracks stay wide while the aligned matrix below holds every value. */
function multiDumbbellReadout(
  values: (number | null)[],
  lowerIsBetter: boolean,
  unit: string | null,
  scale?: readonly [number, number] | null,
): string {
  const scored = values.flatMap((v, i) => (typeof v === 'number' && Number.isFinite(v) ? [{ i, v }] : []));
  if (!scored.length) return DASH;
  const minVal = Math.min(...scored.map((s) => s.v));
  const maxVal = Math.max(...scored.map((s) => s.v));
  const bestVal = lowerIsBetter ? minVal : maxVal;
  const leaders = scored.filter((s) => Math.abs(s.v - bestVal) <= TIE);
  if (leaders.length === 1 && maxVal - minVal > TIE) {
    return fill(ADK_EXP_GLANCE_MULTI_BEST, {
      letter: monogram(leaders[0]!.i),
      value: metricValue(bestVal, unit, scale),
    });
  }
  if (maxVal - minVal <= TIE) return metricValue(bestVal, unit, scale);
  return fill(ADK_EXP_GLANCE_MULTI_RANGE, {
    min: metricValue(minVal, unit, scale),
    max: metricValue(maxVal, unit, scale),
  });
}

/** Indices of runs achieving the best finite value on a metric row (empty when all scored runs tie). */
function bestIndicesOf(values: (number | null)[], lowerIsBetter: boolean): Set<number> {
  const scored = values.flatMap((v, i) => (typeof v === 'number' && Number.isFinite(v) ? [{ i, v }] : []));
  if (scored.length < 2) return new Set();
  const minVal = Math.min(...scored.map((s) => s.v));
  const maxVal = Math.max(...scored.map((s) => s.v));
  if (maxVal - minVal <= TIE) return new Set();
  const best = lowerIsBetter ? minVal : maxVal;
  return new Set(scored.filter((s) => Math.abs(s.v - best) <= TIE).map((s) => s.i));
}

type MatrixRow =
  | {
      kind: 'metric';
      key: string;
      label: string;
      isHeadline: boolean;
      values: (number | null)[];
      unit: string | null;
      scale: readonly [number, number] | null;
      lowerIsBetter: boolean;
      passBar: string | null;
      best: Set<number>;
    }
  | {
      kind: 'usage';
      key: 'cost' | 'tokens';
      label: string;
      formatted: string[];
    };

/** Semantic metric comparison table for 3+ runs built on the SDK `Table` pattern (metrics as rows, runs A..N as columns). */
const CompareMetricMatrix: React.FC<{
  c: ResultsContext;
  criteria: readonly string[];
  runs: readonly RunComparison[];
  hasAgentErrors: boolean;
}> = ({ c, criteria, runs, hasAgentErrors }) => {
  const rows: MatrixRow[] = criteria.map((name) => {
    const unit = metricUnit(c.exps, name, c.metricCatalog);
    const scale = metricScale(c.exps, name, c.metricCatalog);
    const lowerIsBetter = metricDirection(c.exps, name, c.metricCatalog) === 'lower';
    const values = c.exps.map((e) => c.model.stats(e, name).score);
    const threshold = thresholdOf(c, name);
    return {
      kind: 'metric',
      key: name,
      label: name,
      isHeadline: name === c.headline,
      values,
      unit,
      scale,
      lowerIsBetter,
      passBar: typeof threshold === 'number' ? fill(ADK_EXP_MATRIX_PASS_BAR, { bar: metricValue(threshold, unit, scale) }) : null,
      best: bestIndicesOf(values, lowerIsBetter),
    };
  });
  if (hasAgentErrors) {
    const values = c.exps.map((e) => agentErrorRateOf(e));
    rows.push({
      kind: 'metric',
      key: AGENT_ERROR_METRIC,
      label: ADK_EXP_COMPARE_AGENT_ERRORS,
      isHeadline: false,
      values,
      unit: AGENT_ERROR_UNIT,
      scale: null,
      lowerIsBetter: true,
      passBar: null,
      best: bestIndicesOf(values, true),
    });
  }
  const costs = [runs[0]!.cost.base, ...runs.map((r) => r.cost.cand)];
  rows.push({ kind: 'usage', key: 'cost', label: ADK_EXP_ROW_COST, formatted: costs.map((v) => money(v)) });
  const tokens = [runs[0]!.tokens.base, ...runs.map((r) => r.tokens.cand)];
  if (tokens.some((t) => t !== null)) {
    rows.push({
      kind: 'usage',
      key: 'tokens',
      label: ADK_EXP_ROW_TOKENS,
      formatted: tokens.map((v) => (v === null ? DASH : compactNumber(Math.round(v)))),
    });
  }
  const baseTag = c.baselinePinned === false ? ADK_EXP_CHIP_REFERENCE : ADK_EXP_CHIP_BASELINE;
  const columns: TablePatternColumn<MatrixRow>[] = [
    {
      key: 'metric',
      label: ADK_EXP_MATRIX_COL_METRIC,
      fill: true,
      floor: 160,
      shrink: true,
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <TruncatedText
            text={row.label}
            className={cn('min-w-0', row.kind === 'metric' && row.isHeadline && 'font-[540]')}
          />
          {row.kind === 'metric' && row.passBar && (
            <span className="body-small tabular-nums text-ui-on-surface-variant">{row.passBar}</span>
          )}
        </div>
      ),
    },
    ...c.exps.map((e, i): TablePatternColumn<MatrixRow> => {
      const label = compareRunChipLabel(e, c.exps);
      const letter = monogram(i);
      return {
        key: e.runId,
        name: i === 0 ? `${letter} ${label.full} (${baseTag})` : `${letter} ${label.full}`,
        label: (
          <span data-matrix-col={e.runId} className="inline-flex min-w-0 max-w-[180px] items-center gap-1.5">
            <VizRunMark letter={letter} reference={i === 0} />
            <span className="flex min-w-0 flex-col">
              <CompareRunLabel label={label} />
              {i === 0 && <span className="font-normal text-ui-on-surface-variant">{baseTag}</span>}
            </span>
          </span>
        ),
        cell: (row) => {
          if (row.kind === 'usage') {
            return <span className="tabular-nums">{row.formatted[i]}</span>;
          }
          const val = row.values[i];
          const isBest = row.best.has(i);
          const metricCmp = i === 0 ? null : runs[i - 1]?.metrics.find((x) => x.metric === row.key) ?? null;
          const isSig = metricCmp !== null && (metricCmp.verdict === 'better' || metricCmp.verdict === 'worse');
          const reason = metricCmp ? verdictReasonOf(c, c.exps[0], e, metricCmp) : undefined;
          return (
            <div
              data-matrix-cell={`${row.key}:${letter}`}
              data-best={isBest ? 'true' : undefined}
              className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 tabular-nums"
            >
              <span className={cn('whitespace-nowrap', isBest && 'font-[540]')}>
                {metricValue(val, row.unit, row.scale)}
              </span>
              {isBest && <span className="sr-only">{ADK_EXP_MATRIX_BEST_SR}</span>}
              {metricCmp && metricCmp.delta !== null && (
                <>
                  <DeltaChip
                    change={metricCmp.delta}
                    significant={isSig}
                    lowerIsBetter={row.lowerIsBetter}
                    unit={row.unit}
                    base={metricCmp.base}
                    tooltip={reason?.tooltip}
                  />
                  {metricCmp.verdict !== 'none' && <span className="sr-only">{verdictWord(metricCmp.verdict)}</span>}
                </>
              )}
            </div>
          );
        },
      };
    }),
  ];
  return (
    <Table
      id={`${ID}-matrix`}
      title={ADK_EXP_MATRIX_LABEL}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      resize={false}
      delay={sectionDelay(1)}
    />
  );
};

/** The Summary: its own section, the verdict, wrapping legend, dumbbell, and (for 3+ runs) aligned metric matrix. */
export const CompareSummary: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const criteria = metricsOf(c);
  const runs = runComparisons(c);
  const pair = c.exps.length === 2;
  const rows: VizDumbbellRow[] = criteria.map((name) => {
    const metric = pair ? runs[0].metrics.find((m) => m.metric === name) : undefined;
    const values = pair && metric ? [metric.base, metric.cand] : c.exps.map((e) => c.model.stats(e, name).score);
    const sharedSubset =
      pair &&
      metric &&
      metric.comparison.shared.length > 0 &&
      (metric.comparison.missingInBaseline.length > 0 || metric.comparison.missingInCandidate.length > 0)
        ? adkExpOnSharedCases(metric.comparison.shared.length)
        : null;
    const unit = metricUnit(c.exps, name, c.metricCatalog);
    const scale = metricScale(c.exps, name, c.metricCatalog);
    const lowerIsBetter = metricDirection(c.exps, name, c.metricCatalog) === 'lower';
    const threshold = thresholdOf(c, name);
    const domain = metricDomain(c.exps, name, values, threshold, unit, c.metricCatalog);
    const marks = c.exps.map((e, i) => {
      const verdict = i === 0 ? 'none' : verdictOf(runs[i - 1], name);
      return {
        value: values[i],
        label: `${monogram(i)}: ${runDisplayName(e)}, ${metricValue(values[i], unit, scale)}`,
        // The mark carries the run's letter, and the run's id keeps it in place when the order changes.
        letter: monogram(i),
        key: e.runId,
        // The line takes its status color only for a verdict beyond noise, in the metric's own direction.
        state: verdict === 'better' ? ('good' as const) : verdict === 'worse' ? ('bad' as const) : null,
      };
    });
    const detail = metric && pair ? verdictReasonOf(c, c.exps[0], c.exps[1], metric) : undefined;
    return {
      id: `crit-${name}`,
      label: (
        <span style={EVAL_CODE_STYLE} title={name}>
          {name}
        </span>
      ),
      marks,
      threshold,
      domain,
      formatTick: (v: number) => metricTick(v, domain, unit),
      readout: pair ? (
        <>
          {fill(ADK_EXP_GLANCE_PAIR, { a: metricValue(values[0], unit, scale), b: metricValue(values[1], unit, scale) })}
          {metric?.delta !== null && metric?.delta !== undefined && <span className="ps-1.5 font-[500]">{metricDelta(metric.delta, unit, metric.base)}</span>}
          {sharedSubset && <span className="ps-1.5 text-ui-on-surface-variant">{sharedSubset}</span>}
          {metric && (
            <span className="ps-3">
              <VerdictMark id={`${ID}-verdict-${name}`} verdict={metric.verdict} reason={detail?.reason} tooltip={detail?.tooltip} />
            </span>
          )}
        </>
      ) : (
        multiDumbbellReadout(values, lowerIsBetter, unit, scale)
      ),
      aria: fill(ADK_EXP_GLANCE_ROW, {
        metric: name,
        values: `${c.exps.map((e, i) => `${monogram(i)} ${metricValue(values[i], unit, scale)}`).join(', ')}${sharedSubset ? ` (${sharedSubset})` : ''}`,
      }),
    };
  });
  const hasAgentErrors =
    runs.some((r) => r.metrics.some((m) => m.metric === AGENT_ERROR_METRIC)) ||
    c.exps.some((e) => (agentErrorRateOf(e) ?? 0) > TIE);
  if (hasAgentErrors) {
    const errDomain: readonly [number, number] = [0, 1];
    const errMetric = pair ? runs[0].metrics.find((m) => m.metric === AGENT_ERROR_METRIC) : undefined;
    const errValues =
      pair && errMetric ? [errMetric.base, errMetric.cand] : c.exps.map((e) => agentErrorRateOf(e));
    const errDetail = errMetric && pair ? verdictReasonOf(c, c.exps[0], c.exps[1], errMetric) : undefined;
    rows.push({
      id: `crit-${AGENT_ERROR_METRIC}`,
      label: <span title={ADK_EXP_COMPARE_AGENT_ERRORS}>{ADK_EXP_COMPARE_AGENT_ERRORS}</span>,
      marks: c.exps.map((e, i) => {
        const verdict = i === 0 ? 'none' : verdictOf(runs[i - 1], AGENT_ERROR_METRIC);
        return {
          value: errValues[i],
          label: `${monogram(i)}: ${runDisplayName(e)}, ${metricValue(errValues[i], AGENT_ERROR_UNIT)}`,
          letter: monogram(i),
          key: e.runId,
          state: verdict === 'better' ? ('good' as const) : verdict === 'worse' ? ('bad' as const) : null,
        };
      }),
      threshold: null,
      domain: errDomain,
      formatTick: (v: number) => metricTick(v, errDomain, AGENT_ERROR_UNIT),
      readout: pair ? (
        <>
          {fill(ADK_EXP_GLANCE_PAIR, { a: metricValue(errValues[0], AGENT_ERROR_UNIT), b: metricValue(errValues[1], AGENT_ERROR_UNIT) })}
          {errMetric?.delta !== null && errMetric?.delta !== undefined && (
            <span className="ps-1.5 font-[500]">{metricDelta(errMetric.delta, AGENT_ERROR_UNIT)}</span>
          )}
          {errMetric && (
            <span className="ps-3">
              <VerdictMark
                id={`${ID}-verdict-${AGENT_ERROR_METRIC}`}
                verdict={errMetric.verdict}
                reason={errDetail?.reason}
                tooltip={errDetail?.tooltip}
              />
            </span>
          )}
        </>
      ) : (
        multiDumbbellReadout(errValues, true, AGENT_ERROR_UNIT)
      ),
      aria: fill(ADK_EXP_GLANCE_ROW, {
        metric: ADK_EXP_COMPARE_AGENT_ERRORS,
        values: c.exps.map((e, i) => `${monogram(i)} ${metricValue(errValues[i], AGENT_ERROR_UNIT)}`).join(', '),
      }),
    });
  }
  const hubVerdicts = c.exps.slice(1).flatMap((e, idx) =>
    e.evalVerdict ? [{ run: e, letter: monogram(idx + 1), ev: e.evalVerdict }] : [],
  );
  return (
    <>
    <CompareChanges c={c} />
    <Section id={`${ID}-summary`} title={ADK_EXP_SUMMARY} delay={sectionDelay(1)}>
      {/* An eval regression in Needs attention lands here: the hub verdict sits beside the score deltas. */}
      <Spot id="eval-runs:compare" corner="card">
        <SectionCard id={`${ID}-summary-card`} innerClassName="flex flex-col gap-4">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p id={`${ID}-verdict`} className="body-large text-ui-on-surface">
              {compareVerdict(c)}
            </p>
            {hubVerdicts.length > 0 && (
              <div id={`${ID}-hub-verdict`} className="flex shrink-0 flex-wrap items-center gap-3">
                {hubVerdicts.map(({ run, letter, ev }) => {
                  const meta = HUB_VERDICT_META[ev.verdict];
                  const label = pair ? meta.label : `${letter}: ${meta.label}`;
                  const baseRun = ev.baselineRunId ? c.model.byId.get(ev.baselineRunId) : undefined;
                  const tip = adkExpHubVerdictBaselineTip(baseRun ? runDisplayName(baseRun) : ev.baselineRunId);
                  return (
                    <Tooltip key={run.runId} content={tip}>
                      <span
                        role="status"
                        tabIndex={0}
                        data-hub-verdict={ev.verdict}
                        data-hub-baseline={ev.baselineRunId ?? ''}
                        aria-label={`${label}. ${tip}`}
                        className="inline-flex"
                      >
                        <PageStatusMark tone={meta.tone} label={label} />
                      </span>
                    </Tooltip>
                  );
                })}
              </div>
            )}
          </div>
          <GlanceLegend c={c} threshold={criteria.some((n) => thresholdOf(c, n) !== null)} />
          <VizDumbbell id={`${ID}-sum`} label={ADK_EXP_GLANCE} rows={rows} labelWidth={SUMMARY_LABEL_W} />
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2">
            {pair && runs[0] && <VerdictFigures run={runs[0]} />}
            <Tooltip content={`${ADK_EXP_COMPUTED_IN_ACC}. ${ADK_EXP_COMPUTED_HELP}`}>
              <span
                id={`${ID}-computed`}
                role="img"
                tabIndex={0}
                aria-label={ADK_EXP_COMPUTED_IN_ACC}
                className="ms-auto inline-flex shrink-0 items-center rounded-small p-0.5 opacity-60 transition-opacity duration-short3 ease-standard hover:opacity-100 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
              >
                <BrandMark size={16} />
              </span>
            </Tooltip>
          </div>
        </SectionCard>
      </Spot>
    </Section>
    {!pair && <CompareMetricMatrix c={c} criteria={criteria} runs={runs} hasAgentErrors={hasAgentErrors} />}
    </>
  );
};

// ── The panes' rows ─────────────────────────────────────────────────────────

/** A row of the panes: one cell per run, on the same grid line in every pane. */
interface PaneRow {
  key: string;
  /** The run's cell; `handle` is its column's grip, which the header row carries. */
  cell: (e: EvalRun, i: number, handle: React.ReactNode) => React.ReactNode;
}

/** A section inside a pane (Metrics, Configuration, Cases): Emphasized Body L under a line in the card's edge tone. */
const PaneSectionTitle: React.FC<{ id: string; title: string; end?: React.ReactNode }> = ({ id, title, end }) => (
  <div className={cn(ROW, ACC_CARD_DIVIDER_ABOVE, 'mt-6 flex min-w-0 items-baseline justify-between gap-x-4 pb-4 pt-6')}>
    <h3 id={id} className="body-large-emphasized text-ui-on-surface">
      {title}
    </h3>
    {end && <span className={cn('min-w-0 truncate', ACC_META)}>{end}</span>}
  </div>
);

/** One of the run's facts, 12px under the one above: the name muted, the value in ink (an id or a path in code). */
const FactRow: React.FC<{ id: string; label: string; value: React.ReactNode; code?: boolean; first: boolean }> = ({ id, label, value, code, first }) => {
  const present = value !== null && value !== undefined && value !== '';
  return (
    <dl id={id} className={cn(LINE, first ? 'pt-2' : 'pt-3')}>
      <dt className={ACC_CARD_MUTED}>{label}</dt>
      <dd className={cn('col-span-2 min-w-0 break-words', present ? ACC_CARD_TEXT : ACC_CARD_MUTED)} style={code && present ? EVAL_CODE_STYLE : undefined}>
        {present ? (typeof value === 'string' && code ? <Breakable text={value} /> : value) : DASH}
      </dd>
    </dl>
  );
};

/** A figure or a metric: the name muted, the value in ink with its detail muted under it, the better mark at the end. */
const MetricRow: React.FC<{ id: string; label: React.ReactNode; value: React.ReactNode; detail?: React.ReactNode; better?: boolean; first?: boolean }> = ({
  id,
  label,
  value,
  detail,
  better,
  first,
}) => (
  <dl id={id} className={cn(LINE, !first && 'pt-3')}>
    <dt className={cn('min-w-0 break-words', ACC_CARD_MUTED)}>{label}</dt>
    <dd className="flex min-w-0 flex-col gap-1">
      <span className="flex min-w-0 flex-wrap items-center gap-2 body-medium tabular-nums text-ui-on-surface">{value}</span>
      {/* Each fact of the detail wraps whole ("Pass bar 0.80 · 85% pass"), never inside itself. */}
      {detail && <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 body-small tabular-nums text-ui-on-surface-variant [&>*]:whitespace-nowrap">{detail}</span>}
    </dd>
    <dd className="flex justify-end">{better && <BetterMark />}</dd>
  </dl>
);

/** A metric's detail as separate facts, each kept whole, so a narrow column wraps between them. */
const DetailFacts: React.FC<{ facts: (string | undefined)[] }> = ({ facts }) => (
  <>
    {facts.filter(Boolean).map((f) => (
      <span key={f}>{f}</span>
    ))}
  </>
);

/** A Cases group's head: its name and how many cases it holds; 8px over its first case, 20px under the group above. */
const GroupHead: React.FC<{ id: string; label: string; count: number; first: boolean }> = ({ id, label, count, first }) => (
  <div id={id} className={cn(ROW, 'flex items-baseline gap-2 pb-2', !first && 'pt-5')}>
    <h4 className="body-medium-emphasized text-ui-on-surface">{label}</h4>
    <span className="body-medium tabular-nums text-ui-on-surface-variant">{count}</span>
  </div>
);

/**
 * The cases, grouped by how each moved against the first challenger: regressions and new errors first, then
 * fixed errors and improvements, then the ones that kept their score (failed everywhere, partial, passed everywhere),
 * then any a run lacks or left unscored. A case whose trials all errored on a side, or whose score tied while either
 * side had an agent error, goes to an error group instead of Passed/Same; a partially errored case whose score moved
 * stays in Worse/Better (with the inline error marker on its row).
 */
export function compareCaseGroups(
  c: ResultsContext,
): {
  key: 'worse' | 'errored-in-b' | 'errored-both' | 'errored-in-a' | 'better' | 'both-fail' | 'same' | 'both-pass' | 'missing';
  label: string;
  cases: string[];
}[] {
  const base = baseOf(c);
  const vsExp = c.exps[1];
  const baseStats = c.model.stats(base, c.headline);
  const all = [...new Set(c.exps.flatMap((e) => [...e.cases.keys()]))];
  if (!vsExp) return [{ key: 'same', label: ADK_EXP_GROUP_SAME, cases: sortCases(all, 'baseline', baseStats, null) }];
  const vs = { stats: c.model.stats(vsExp, c.headline), cmp: c.model.comparison(base, vsExp, c.headline) };
  const dir = metricDirection(c.exps, c.headline, c.metricCatalog);
  const unit = metricUnit(c.exps, c.headline, c.metricCatalog);
  const lowerIsBetter = dir === 'lower';
  const has = (e: EvalRun, n: string) => (c.model.stats(e, c.headline).cases.get(n)?.total ?? 0) > 0;
  const agentErrors = (e: EvalRun, n: string) => c.model.stats(e, c.headline).cases.get(n)?.counts.agent ?? 0;
  const allErrored = (e: EvalRun, n: string) => {
    const cs = c.model.stats(e, c.headline).cases.get(n);
    return !!cs && cs.n === 0 && cs.counts.agent > 0;
  };
  const missingTrial = all.filter((n) => c.exps.some((e) => !has(e, n)));
  const shared = all.filter((n) => c.exps.every((e) => has(e, n)));

  const erroredInB: string[] = [];
  const erroredBoth: string[] = [];
  const erroredInA: string[] = [];
  const cleanShared: string[] = [];
  for (const n of shared) {
    const bErr = allErrored(base, n);
    const cErr = allErrored(vsExp, n);
    if (!bErr && cErr) erroredInB.push(n);
    else if (bErr && cErr) erroredBoth.push(n);
    else if (bErr && !cErr) erroredInA.push(n);
    else cleanShared.push(n);
  }

  const delta = (n: string) => vs.cmp.perCase.get(n)?.delta;
  const scoredShared = cleanShared.filter((n) => typeof delta(n) === 'number');
  const unscoredShared = cleanShared.filter((n) => typeof delta(n) !== 'number');
  const missing = [...missingTrial, ...unscoredShared].sort();

  const worse = lowerIsBetter
    ? sortCases(scoredShared.filter((n) => delta(n)! > TIE), 'gain', baseStats, vs)
    : sortCases(scoredShared.filter((n) => delta(n)! < -TIE), 'drop', baseStats, vs);
  const better = lowerIsBetter
    ? sortCases(scoredShared.filter((n) => delta(n)! < -TIE), 'drop', baseStats, vs)
    : sortCases(scoredShared.filter((n) => delta(n)! > TIE), 'gain', baseStats, vs);
  const tied = scoredShared.filter((n) => Math.abs(delta(n)!) <= TIE);
  const keptClean: string[] = [];
  for (const n of tied) {
    const bAgent = agentErrors(base, n);
    const cAgent = agentErrors(vsExp, n);
    if (bAgent === 0 && cAgent === 0) keptClean.push(n);
    else if (cAgent > bAgent) erroredInB.push(n);
    else if (bAgent > cAgent) erroredInA.push(n);
    else erroredBoth.push(n);
  }
  erroredInB.sort();
  erroredBoth.sort();
  erroredInA.sort();
  const kept = sortCases(keptClean, 'baseline', baseStats, vs);
  const meanOf = (n: string) => baseStats.cases.get(n)?.mean;
  const allCaseValues = c.exps.flatMap((e) => [...c.model.stats(e, c.headline).cases.values()].map((cs) => cs.mean));
  const passFail = metricIsPassFail(c.exps, c.headline, allCaseValues, unit, dir);
  const bothFail = passFail ? kept.filter((n) => (meanOf(n) ?? 1) <= TIE) : [];
  const bothPass = passFail ? kept.filter((n) => (meanOf(n) ?? 0) >= 1 - TIE) : [];
  const same = passFail ? kept.filter((n) => !bothFail.includes(n) && !bothPass.includes(n)) : kept;
  const baseLetter = monogram(0);
  const letter = monogram(1);
  const pair = c.exps.length === 2;
  const erroredBothLabel = pair
    ? ADK_EXP_GROUP_ERRORED_BOTH
    : erroredBoth.every((n) => c.exps.every((e) => agentErrors(e, n) > 0))
      ? ADK_EXP_GROUP_ERRORED_ALL
      : fill(ADK_EXP_GROUP_ERRORED_PAIR, { base: baseLetter, letter });
  return [
    { key: 'worse' as const, label: fill(ADK_EXP_GROUP_WORSE, { letter }), cases: worse },
    { key: 'errored-in-b' as const, label: fill(ADK_EXP_GROUP_ERRORED_IN, { letter }), cases: erroredInB },
    { key: 'errored-both' as const, label: erroredBothLabel, cases: erroredBoth },
    { key: 'errored-in-a' as const, label: fill(ADK_EXP_GROUP_ERRORED_IN, { letter: baseLetter }), cases: erroredInA },
    { key: 'better' as const, label: fill(ADK_EXP_GROUP_BETTER, { letter }), cases: better },
    { key: 'both-fail' as const, label: pair ? ADK_EXP_GROUP_BOTH_FAIL : ADK_EXP_GROUP_ALL_FAIL, cases: bothFail },
    { key: 'same' as const, label: ADK_EXP_GROUP_SAME, cases: same },
    { key: 'both-pass' as const, label: pair ? ADK_EXP_GROUP_BOTH_PASS : ADK_EXP_GROUP_ALL_PASS, cases: bothPass },
    { key: 'missing' as const, label: ADK_EXP_GROUP_MISSING, cases: missing },
  ].filter((g) => g.cases.length > 0);
}

/** The cases in the order Compare shows them, group by group: what J and K walk. */
export const compareCaseOrder = (c: ResultsContext) => compareCaseGroups(c).flatMap((g) => g.cases);

/**
 * One run's cell for one case: the case's name and input (the same in every pane, so the rows wrap alike), then the
 * run's mean, the trials' range against the baseline's mean, the change (coloured only when every trial agrees, ≈ when a
 * large grey one), and cost · time · errors. The baseline pane's cell is the row's one tab stop (a button that opens the
 * case page); the others open it on a click. Hovering any of them, or focusing the button, lights the case in every pane.
 */
const CaseCell: React.FC<{
  c: ResultsContext;
  exp: EvalRun;
  index: number;
  name: string;
  input?: string;
  lit: boolean;
  scores: string;
  lowerIsBetter: boolean;
  unit: string | null;
  scaleMin?: number;
  scaleMax: number;
  onLight: (on: boolean) => void;
}> = ({ c, exp, index, name, input, lit, scores, lowerIsBetter, unit, scaleMin = 0, scaleMax, onLight }) => {
  const base = baseOf(c);
  const stats = c.model.stats(exp, c.headline).cases.get(name);
  const baseCase = c.model.stats(base, c.headline).cases.get(name);
  const d = index === 0 ? null : c.model.comparison(base, exp, c.headline).perCase.get(name);
  const verdict = d ? rangeVerdict(baseCase, stats) : null;
  const dir = d ? (d.delta > 0 ? 'up' : 'down') : null;
  const coloured = !!d && verdict === dir;
  const approx =
    d && stats && !coloured && Math.abs(d.delta) >= LARGE_CHANGE && stats.min !== null
      ? fill(ADK_EXP_SPREAD, {
          min: metricValue(Math.min(stats.min, baseCase?.min ?? stats.min), unit),
          max: metricValue(Math.max(stats.max!, baseCase?.max ?? stats.max!), unit),
          n: stats.n,
        })
      : undefined;
  const errors = stats ? stats.counts.agent + stats.counts.infra : 0;
  const body = (
    <>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 truncate body-medium text-ui-on-surface" style={EVAL_CODE_STYLE}>
          {name}
        </span>
        {input && <span className="min-w-0 truncate body-small text-ui-on-surface-variant">{input}</span>}
      </span>
      {stats && stats.total ? (
        <span className="flex min-w-0 items-center gap-2 pt-1">
          <span className="min-w-10 shrink-0 whitespace-nowrap body-medium tabular-nums text-ui-on-surface">{metricValue(stats.mean, unit, metricScale(c.exps, c.headline, c.metricCatalog))}</span>
          <RangeStrip min={stats.min} max={stats.max} mean={stats.mean} n={stats.n} ghost={index === 0 ? null : baseCase?.mean} scaleMin={scaleMin} scaleMax={scaleMax} unit={unit} />
          {d && <DeltaChip id={`${ID}-case-${name}-${exp.runId}`} change={d.delta} significant={coloured} approx={approx} lowerIsBetter={lowerIsBetter} unit={unit} base={baseCase?.mean} />}
          <span className="ms-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap body-small tabular-nums text-ui-on-surface-variant">
            {fill(ADK_EXP_CELL_FIGS, { cost: money(stats.cost), time: duration(stats.seconds) })}
            {errors > 0 && (
              <span data-case-error="" className="inline-flex items-center gap-1.5 text-ui-on-surface">
                {stats.counts.agent > 0 && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-ui-error" />}
                {caseErrorsText(stats.counts)}
              </span>
            )}
          </span>
        </span>
      ) : (
        <span className="pt-1 body-small text-ui-on-surface-variant">{ADK_EXP_NO_TRIAL}</span>
      )}
    </>
  );
  const frame = cn(
    ROW,
    ACC_ROW_SHAPE,
    ACC_ROW_BLEED_FULL,
    'flex cursor-pointer flex-col py-3 text-left transition-colors duration-short3 ease-standard active:bg-ui-state-pressed',
    lit && 'bg-ui-state-hover',
  );
  const open = () => c.onOpenCase(name, exp.runId);
  const current = c.current === name;
  if (index === 0) {
    return (
      <button
        type="button"
        id={`${ID}-row-${name}`}
        data-compare-case={name}
        aria-label={fill(ADK_EXP_CASE_OPEN, { name, scores })}
        aria-current={current || undefined}
        className={cn(frame, ACC_ROW_FOCUS)}
        onClick={open}
        onMouseEnter={() => onLight(true)}
        onMouseLeave={() => onLight(false)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && onLight(true)}
        onBlur={() => onLight(false)}
      >
        {body}
      </button>
    );
  }
  return (
    <div id={`${ID}-row-${name}-${monogram(index)}`} data-compare-case={name} className={frame} onClick={open} onMouseEnter={() => onLight(true)} onMouseLeave={() => onLight(false)}>
      {body}
    </div>
  );
};

/** Every row of the panes, top to bottom: the header, the facts, Metrics, Configuration, then Cases by group. */
function paneRows(c: ResultsContext, lit: string | null, setLit: (name: string | null) => void): PaneRow[] {
  const base = baseOf(c);
  const baseStats = c.model.stats(base, c.headline);
  const runs = runComparisons(c);
  const rows: PaneRow[] = [];

  // The header: row 1 holds monogram, Baseline / Set as baseline, state chips and the drag grip; row 2 gives the run
  // title the full card width on one line with prefix-first truncation (plus a muted job caption on name collisions).
  rows.push({
    key: 'head',
    cell: (e, i, handle) => {
      const { title, subtitle } = compareRunHeader(e);
      return (
        <div
          data-acc-col-head=""
          className={cn(ROW, 'sticky top-0 z-[2] -mx-2 -mt-2 flex min-w-0 flex-col gap-1.5 bg-ui-surface-bright px-2 pb-2 pt-2')}
        >
          <div data-acc-col-head-controls="" className="flex min-w-0 items-start gap-2">
            <span className="flex h-6 shrink-0 items-center">
              <Mono letter={monogram(i)} />
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              {i === 0 && c.baselinePinned !== false ? (
                <LabelPill>{ADK_EXP_BASELINE}</LabelPill>
              ) : (
                <Button
                  id={`${ID}-set-baseline-${e.runId}`}
                  variant="on-surface"
                  size="ui-xsmall"
                  onClick={() => c.onBase(e.runId)}
                  aria-label={fill(ADK_EXP_SET_BASELINE_ARIA, { name: runDisplayName(e) })}
                >
                  {ADK_EXP_SET_BASELINE}
                </Button>
              )}
              <ExperimentStateChips exp={e} />
            </span>
            {handle && <span className="ms-auto flex h-6 shrink-0 items-center">{handle}</span>}
          </div>
          <div className="min-w-0">
            <h2 id={`${ID}-pane-${e.runId}-title`} className={cn(ACC_SECTION_TITLE_FLUSH, 'min-w-0')}>
              <TruncatedText text={title} className="block w-full" />
            </h2>
            {subtitle && (
              <p
                id={`${ID}-pane-${e.runId}-subtitle`}
                data-acc-col-head-subtitle=""
                className={cn(ACC_META, 'mt-0.5 min-w-0')}
              >
                <TruncatedText text={subtitle} className="block w-full" />
              </p>
            )}
          </div>
          {/* While stuck, the rows pass under a short fade in the card's fill, never a hard cut (a scrim, not a shadow). */}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-full h-2" style={{ background: HEAD_FADE }} />
        </div>
      );
    },
  });

  // The run's facts, a row each, when any run has the fact (the hub's run record, `eval-runs-list/v1`).
  const everyFact: { key: string; label: string; value: (e: EvalRun) => React.ReactNode; code?: boolean }[] = [
    {
      key: 'source',
      label: ACC_PAGE_ABOUT_SOURCE,
      value: sourceFact,
    },
    { key: 'run', label: ADK_EXP_FACT_RUN, value: (e) => e.runId, code: true },
    { key: 'harness-entry', label: ADK_EXP_FACT_HARNESS, value: (e) => e.candidate.harness, code: true },
    { key: 'model', label: ADK_EXP_FACT_MODEL, value: (e) => e.candidate.model || e.config.model_name || e.config.configured_model, code: true },
    { key: 'revision', label: ADK_EXP_FACT_REVISION, value: revisionOf, code: true },
    { key: 'definition', label: ADK_EXP_FACT_DEFINITION, value: definitionOf, code: true },
    {
      key: 'dataset',
      label: ACC_PAGE_ABOUT_DATASET,
      value: (e) => {
        const label = datasetLabelOf(e);
        if (e.dataset.version) {
          return (
            <DatasetVersionText
              version={e.dataset.version}
              format={(v) => fill(ADK_EXP_FACT_DATASET_VERSION, { dataset: label, version: v })}
              tipFormat={
                label !== e.dataset.id
                  ? (v) => fill(ADK_EXP_FACT_DATASET_VERSION, { dataset: `${label} (${e.dataset.id})`, version: v })
                  : undefined
              }
            />
          );
        }
        return label !== e.dataset.id ? (
          <Tooltip content={e.dataset.id}>
            <span tabIndex={0} className="inline-block">
              {label}
            </span>
          </Tooltip>
        ) : (
          label
        );
      },
    },
    { key: 'started', label: ACC_PAGE_ABOUT_STARTED, value: (e) => (e.started ? relativeTime(Date.parse(e.started)) : null) },
    { key: 'duration', label: ADK_EXP_FACT_DURATION, value: durationOf },
    { key: 'batch', label: ACC_PAGE_ABOUT_BATCH, value: (e) => e.batchId },
    { key: 'location', label: ADK_EXP_FACT_LOCATION, value: (e) => e.location, code: true },
    {
      key: 'links',
      label: ADK_EXP_FACT_LINKS,
      value: (e) => (e.links.length ? <RunLinks links={e.links} /> : null),
    },
    {
      key: 'labels',
      label: ADK_EXP_FACT_LABELS,
      value: (e) => (e.userLabels.length ? <RunLabels labels={e.userLabels} /> : null),
    },
  ];
  const facts = everyFact.filter((f) => c.exps.some((e) => f.value(e)));
  facts.forEach((f, k) =>
    rows.push({ key: `fact-${f.key}`, cell: (e) => <FactRow id={`${ID}-${letterOf(c, e)}-fact-${f.key}`} label={f.label} value={f.value(e) ?? null} code={f.code} first={k === 0} /> }),
  );

  // Metrics: the headline, every other metric, then what the run cost and how it went.
  rows.push({ key: 'metrics', cell: (e) => <PaneSectionTitle id={`${ID}-${letterOf(c, e)}-metrics-title`} title={ADK_EXP_PANE_METRICS} /> });
  const metricBar = (e: EvalRun, name: string, unit: string | null, scale: readonly [number, number] | null) => {
    const snap = e.metricsByName.get(name);
    const t = snap?.threshold;
    const share = snap?.passRate;
    return typeof t === 'number' && typeof share === 'number'
      ? fill(ADK_EXP_METRIC_BAR, { threshold: metricValue(t, unit, scale), share: `${Math.round(share * 100)}%` })
      : undefined;
  };
  const criterionRow = (name: string, headline: boolean): PaneRow => {
    const lowerIsBetter = metricDirection(c.exps, name, c.metricCatalog) === 'lower';
    const unit = metricUnit(c.exps, name, c.metricCatalog);
    const scale = metricScale(c.exps, name, c.metricCatalog);
    const baseMetricScore = c.model.stats(base, name).score;
    const rowDomain = metricDomain(
      c.exps,
      name,
      c.exps.map((e) => c.model.stats(e, name).score),
      thresholdOf(c, name),
      unit,
      c.metricCatalog,
    );
    return {
      key: `crit-${name}`,
      cell: (e, i) => {
        const s = c.model.stats(e, name);
        const cmp = i === 0 ? null : c.model.comparison(base, e, name);
        const sig = significantOf(cmp);
        // Better only beyond noise, in the metric's direction (`compareRuns`): on a challenger that beat the baseline, or on
        // the baseline when the one challenger did worse.
        const better = i === 0 ? c.exps.length === 2 && verdictOf(runs[0], name) === 'worse' : verdictOf(runs[i - 1], name) === 'better';
        const [movedWorse, movedBetter] = cmp
          ? lowerIsBetter
            ? [cmp.better, cmp.worse]
            : [cmp.worse, cmp.better]
          : [0, 0];
        const bar = metricBar(e, name, unit, scale);
        return (
          <MetricRow
            id={headline ? `${ID}-${letterOf(c, e)}-headline` : `${ID}-${letterOf(c, e)}-crit-${name}`}
            label={
              <span style={EVAL_CODE_STYLE}>
                <Breakable text={name} />
              </span>
            }
            value={
              <>
                <span className="min-w-10 whitespace-nowrap">{metricValue(s.score, unit, scale)}</span>
                <ScoreBar value={s.score} ghost={i === 0 ? null : baseMetricScore} scaleMin={rowDomain[0]} scaleMax={rowDomain[1]} />
                {cmp && (
                  <DeltaChip
                    id={headline ? `${ID}-delta-${e.runId}` : undefined}
                    change={cmp.delta}
                    significant={sig}
                    lowerIsBetter={lowerIsBetter}
                    unit={unit}
                    base={baseMetricScore}
                    tooltip={fill(ADK_EXP_DELTA_HELP, { count: cmp.shared.length })}
                  />
                )}
              </>
            }
            detail={
              <>
                {cmp && headline && (
                  <NoiseBadge
                    id={`${ID}-noise-${e.runId}`}
                    p={cmp.p}
                    delta={cmp.delta}
                    lowerIsBetter={lowerIsBetter}
                    ci={{ score: cmp.deltaCi, cost: cmp.costCi }}
                  />
                )}
                <span>
                  {cmp ? fill(ADK_EXP_CASES_MOVED, { worse: movedWorse, better: movedBetter }) : fill(ADK_EXP_SCORE_DETAIL, { count: s.scoredCases })}
                </span>
                {bar && <span>{bar}</span>}
              </>
            }
            better={better}
            first={headline}
          />
        );
      },
    };
  };
  const compareCriteria = metricsOf(c);
  rows.push(criterionRow(compareCriteria[0]!, true));
  for (const name of compareCriteria.slice(1)) rows.push(criterionRow(name, false));
  const anyMultiTrial = c.exps.some(isMultiTrial);
  if (c.exps.some((e) => e.hasCounts && e.counts.passed + e.counts.failed > 0)) {
    rows.push({
      key: 'passed',
      cell: (e) => {
        const n = e.hasCounts ? e.counts : undefined;
        const cases = caseCountOf(e);
        const trials = trialsPerCaseOf(e);
        const detail =
          anyMultiTrial && cases !== null && trials !== null && trials >= 1
            ? adkExpCasesTimesTrials(cases, trials)
            : undefined;
        return (
          <MetricRow
            id={`${ID}-${letterOf(c, e)}-passed`}
            label={anyMultiTrial ? ADK_EXP_ROW_TRIALS_PASSED : ADK_EXP_ROW_PASSED}
            value={n ? fill(ADK_EXP_TILE_OF, { n: n.passed, total: n.total }) : DASH}
            detail={detail}
          />
        );
      },
    });
  }
  const statsOf = (e: EvalRun) => c.model.stats(e, c.headline);
  rows.push({
    key: 'cost',
    cell: (e, i) => {
      const s = statsOf(e);
      const vs = i === 0 ? undefined : plainVs(c, s.cost.avg, baseStats.cost.avg, (x) => money(x));
      return (
        <MetricRow
          id={`${ID}-${letterOf(c, e)}-cost`}
          label={ADK_EXP_ROW_COST}
          value={money(s.cost.avg)}
          detail={<DetailFacts facts={[s.cost.avg !== null || s.cost.sum > 0 ? fill(ADK_EXP_TILE_TOTAL, { value: money(s.cost.sum) }) : undefined, vs]} />}
        />
      );
    },
  });
  for (const key of ['split', 'calls'] as const) {
    if (c.exps.some((e) => figuresOf(paidOf(e), true)[key])) {
      const label = key === 'split' ? ADK_EXP_ROW_COST_SPLIT : ADK_EXP_ROW_CALLS;
      rows.push({
        key,
        cell: (e) => (
          <MetricRow
            id={`${ID}-${letterOf(c, e)}-${key}`}
            label={label}
            value={figuresOf(paidOf(e), true)[key] ?? DASH}
          />
        ),
      });
    }
  }
  rows.push({
    key: 'time',
    cell: (e, i) => {
      const s = statsOf(e);
      const vs = i === 0 ? undefined : plainVs(c, s.seconds.avg, baseStats.seconds.avg, (x) => duration(x));
      return (
        <MetricRow
          id={`${ID}-${letterOf(c, e)}-time`}
          label={ADK_EXP_ROW_TIME}
          value={duration(s.seconds.avg)}
          detail={<DetailFacts facts={[s.seconds.avg !== null || s.seconds.sum > 0 ? fill(ADK_EXP_TILE_TOTAL, { value: duration(s.seconds.sum) }) : undefined, vs]} />}
        />
      );
    },
  });
  if (c.exps.some((e) => tokensPerTrial(e))) {
    const baseTokens = tokensPerTrial(base);
    rows.push({
      key: 'tokens',
      cell: (e, i) => {
        const t = tokensPerTrial(e);
        const total = t ? t.input + t.output : null;
        const vs = i === 0 || !baseTokens ? undefined : plainVs(c, total, baseTokens.input + baseTokens.output, (x) => compactNumber(Math.round(x)));
        return (
          <MetricRow
            id={`${ID}-${letterOf(c, e)}-tokens`}
            label={ADK_EXP_ROW_TOKENS}
            value={total === null ? DASH : compactNumber(Math.round(total))}
            detail={t ? <DetailFacts facts={[fill(ADK_EXP_ROW_TOKENS_DETAIL, { input: compactNumber(Math.round(t.input)), output: compactNumber(Math.round(t.output)) }), vs]} /> : undefined}
          />
        );
      },
    });
  }
  rows.push({
    key: 'errors',
    cell: (e, i) => {
      const s = statsOf(e);
      const n = s.counts.agent + s.counts.infra;
      const vs = i === 0 ? undefined : plainVs(c, n, baseStats.counts.agent + baseStats.counts.infra, String);
      return (
        <MetricRow
          id={`${ID}-${letterOf(c, e)}-errors`}
          label={ADK_EXP_ROW_ERRORS}
          value={percent(errorRateOf(e, s.counts))}
          detail={<DetailFacts facts={[errorsDetailText(s.counts, e), vs]} />}
        />
      );
    },
  });
  rows.push({
    key: 'trials',
    cell: (e) => {
      const s = statsOf(e);
      const cases = caseCountOf(e);
      const trials = trialsPerCaseOf(e);
      const detail =
        anyMultiTrial && cases !== null && trials !== null && trials >= 1
          ? adkExpCasesTimesTrials(cases, trials)
          : undefined;
      return (
        <MetricRow
          id={`${ID}-${letterOf(c, e)}-trials`}
          label={ADK_EXP_TILE_TRIALS}
          value={fill(ADK_EXP_TILE_OF, { n: scoredTrialsOf(e, s), total: s.total })}
          detail={detail}
        />
      );
    },
  });

  // Configuration: only the settings that differ, the rest counted at the title's end.
  const { settings, keys, changed, definitionIncomparable, opaqueDefinitionChanged } = configDiffOf(c.exps);
  rows.push({
    key: 'config',
    cell: (e) => (
      <PaneSectionTitle
        id={`${ID}-${letterOf(c, e)}-config-title`}
        title={ADK_EXP_CONFIG}
        end={fill(ADK_EXP_CONFIG_CAPTION, { changed: changed.length, same: keys.length - changed.length })}
      />
    ),
  });
  if (!changed.length) {
    const emptyKey = definitionIncomparable ? 'config-def-incomparable' : opaqueDefinitionChanged ? 'config-def-opaque' : 'config-same';
    const emptyText = definitionIncomparable
      ? ADK_EXP_CONFIG_DEF_INCOMPARABLE
      : opaqueDefinitionChanged
        ? opaqueDefinitionSummary(c.exps)
        : ADK_EXP_CONFIG_SAME;
    rows.push({
      key: emptyKey,
      cell: (e) => (
        <p id={`${ID}-${letterOf(c, e)}-${emptyKey}`} className={cn(ROW, ACC_CARD_MUTED)}>
          {emptyText}
        </p>
      ),
    });
  }
  changed.forEach((k, n) =>
    rows.push({
      key: `config-${k}`,
      cell: (e, i) => {
        const v = settings[i].get(k) ?? null;
        const same = i > 0 && v === (settings[0].get(k) ?? null);
        return (
          <dl id={`${ID}-${letterOf(c, e)}-config-${k}`} data-config-key={k} className={cn(LINE, n > 0 && 'pt-3')}>
            <dt className={cn('min-w-0 break-words', ACC_CARD_MUTED)}>
              <Breakable text={settingLabel(k)} />
            </dt>
            <dd className={cn('col-span-2 min-w-0 break-words body-medium', same || v === null ? 'text-ui-on-surface-variant' : 'text-ui-on-surface')} style={EVAL_CODE_STYLE}>
              {same ? ADK_EXP_UNCHANGED : (v ?? ADK_EXP_NOT_SET)}
            </dd>
          </dl>
        );
      },
    }),
  );
  if (changed.length > 0 && definitionIncomparable) {
    rows.push({
      key: 'config-def-incomparable',
      cell: (e) => (
        <p id={`${ID}-${letterOf(c, e)}-config-def-incomparable`} className={cn(ROW, 'pt-3', ACC_CARD_MUTED)}>
          {ADK_EXP_CONFIG_DEF_INCOMPARABLE}
        </p>
      ),
    });
  }

  // Cases, by how each moved against the first challenger.
  rows.push({ key: 'cases', cell: (e) => <PaneSectionTitle id={`${ID}-${letterOf(c, e)}-cases-title`} title={ADK_EXP_CASES} /> });
  const inputs = new Map(c.exps.flatMap((e) => e.trials.map((t) => [t.case, t.input] as const)));
  const headlineLowerIsBetter = metricDirection(c.exps, c.headline, c.metricCatalog) === 'lower';
  const headlineUnit = metricUnit(c.exps, c.headline, c.metricCatalog);
  const headlineCaseValues = c.exps.flatMap((e) =>
    [...c.model.stats(e, c.headline).cases.values()].flatMap((cs) => [cs.min, cs.max, cs.mean]),
  );
  const headlineCaseDomain = metricDomain(c.exps, c.headline, headlineCaseValues, thresholdOf(c, c.headline), headlineUnit, c.metricCatalog);
  const headlineScale = metricScale(c.exps, c.headline, c.metricCatalog);
  compareCaseGroups(c).forEach((g, gi) => {
    rows.push({
      key: `group-${g.key}`,
      cell: (e) => <GroupHead id={`${ID}-${letterOf(c, e)}-group-${g.key}`} label={g.label} count={g.cases.length} first={gi === 0} />,
    });
    for (const name of g.cases) {
      const scores = c.exps
        .map((e, i) => `${monogram(i)} ${metricValue(c.model.stats(e, c.headline).cases.get(name)?.mean, headlineUnit, headlineScale)}`)
        .join(', ');
      rows.push({
        key: `case-${name}`,
        cell: (e, i) => (
          <CaseCell
            c={c}
            exp={e}
            index={i}
            name={name}
            input={inputs.get(name)}
            lit={lit === name}
            scores={scores}
            lowerIsBetter={headlineLowerIsBetter}
            unit={headlineUnit}
            scaleMin={headlineCaseDomain[0]}
            scaleMax={headlineCaseDomain[1]}
            onLight={(on) => setLit(on ? name : null)}
          />
        ),
      });
    }
  });
  return rows;
}

/**
 * The runs as connected columns on the wave band: one card per run, on rows they share. Reordering is the order of the
 * comparison; the first run is the baseline.
 */
export const ComparePanes: React.FC<{ c: ResultsContext; onReorder: (ids: string[]) => void }> = ({ c, onReorder }) => {
  const [lit, setLit] = useState<string | null>(null);
  const items: ColumnItem[] = useMemo(() => c.exps.map((e) => ({ id: e.runId, label: runDisplayName(e) })), [c.exps]);
  const rows = paneRows(c, lit, setLit);
  // With two runs, the comparisons a Swap needs are read while the page is idle, one metric at a time (the model keeps
  // them), so the swapped page draws without running the permutation tests first (130ms of 340ms on the dev server).
  const order = c.exps.map((e) => e.runId).join(',');
  const criteria = c.group.criteria.join('\n');
  const { model } = c;
  useEffect(() => {
    const ids = order.split(',');
    const [a, b] = ids.map((id) => model.byId.get(id));
    if (ids.length !== 2 || !a || !b) return undefined;
    const names = criteria.split('\n');
    let live = true;
    const later = (fn: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 2000 }) : window.setTimeout(fn, 200));
    const warm = (i: number) => {
      if (!live || i >= names.length) return;
      model.comparison(b, a, names[i]);
      later(() => warm(i + 1));
    };
    later(() => warm(0));
    return () => {
      live = false;
    };
  }, [model, order, criteria]);
  return (
    <WaveBand id={`${ID}-band`}>
      {/* Past three runs (or a narrow window) the columns keep 320px and the band scrolls sideways under them. */}
      <motion.div variants={cardClass} custom={sectionDelay(2)} className={cn('flex min-w-0 flex-col', c.exps.length > 3 ? 'overflow-x-auto' : 'max-md:overflow-x-auto')}>
        <ConnectedColumns
          id={`${ID}-panes`}
          label={ADK_EXP_RUNS_LABEL}
          items={items}
          onReorder={onReorder}
          rows={rows.length}
          minColumnWidth={320}
          roomClassName={PANE_ROOM}
          announce={(item, position, total) => (position === 1 ? `${accStatusMoved(item.label, position, total)}. ${fill(ADK_EXP_NOW_BASELINE, { name: item.label })}` : accStatusMoved(item.label, position, total))}
          renderGhost={(item) => (
            <span className="flex min-w-0 items-center gap-2">
              <Mono letter={monogram(c.exps.findIndex((e) => e.runId === item.id))} />
              <span className={cn(ACC_SECTION_TITLE_FLUSH, 'min-w-0 truncate')}>{item.label}</span>
            </span>
          )}
          renderCard={(item, ctx) => {
            const i = c.exps.findIndex((e) => e.runId === item.id);
            const e = c.exps[i];
            return (
              <section aria-labelledby={`${ID}-pane-${e.runId}-title`} data-compare-pane={monogram(ctx.index)} className="contents">
                {rows.map((r) => (
                  <React.Fragment key={r.key}>{r.cell(e, i, ctx.handle)}</React.Fragment>
                ))}
              </section>
            );
          }}
        />
      </motion.div>
    </WaveBand>
  );
};
