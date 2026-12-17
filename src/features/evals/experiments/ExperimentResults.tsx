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

// The results page of Eval runs (`?exp=`): one experiment or several on one
// dataset. A row of chips says who is in the page (the baseline, the experiments
// compared with it, a way to add one); then the summary (tiles for one, one
// column per experiment for several, with the delta chip and the noise badge),
// the cases table and the configuration that differs. A case row opens the case page
// (ExperimentCase.tsx). Ported from Substrate Quality's results page.
import React, { useCallback, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Menu } from '../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../ui/menu/MenuItem.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { Select } from '../../../sdk/patterns/select/Select.tsx';
import { TileGroup, TileGroupTile } from '../../../sdk/patterns/tile-group/TileGroup.tsx';
import { SectionHeader } from '../../../sdk/patterns/section-header/SectionHeader.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { stripRedundantFigureUnit } from '../../../sdk/core/text/restText.ts';
import { relativeTime } from '../../../platform/core/format.ts';
import { VizDelta } from '../../../ui/shared/dataviz/VizParts.tsx';
import { vizTone } from '../../../ui/shared/dataviz/viz.ts';
import { EVAL_CODE_STYLE } from '../../../platform/shared/evalFormat.ts';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { PickOrderDialog } from '../../../platform/shared/PickOrderDialog.tsx';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { ACC_CARD_STAGGER_S, cardClass } from '../../../ui/shared/motion.ts';
import { FlipGroup } from '../../../platform/shared/calm/FlipGroup.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { cn } from '../../../lib/utils.ts';
import { ADK_CONTENT_DELAY, ScrollX, Section, sectionDelay, type PageLoadingTable } from '../../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import type { SortColumn, TableSort } from '../../../ui/shared/table/useTableSort.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { DeltaText, ROW_CLASS, pickableFilter, singlePickFilter, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { TableStatus, checkConfigurableColumns, tableColumnConfigData, type TableColumnConfig } from '../../../sdk/patterns/table/Table.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { CompareRunLabel, DASH, DatasetVersionText, Mono, RangeStrip, RunHeaderStatus, RunLabels, RunLinks, cachedText, caseErrorsText, duration, errorRateOf, errorsDetailText, figuresOf, judgeErrorsOf, metricCardValue, metricTooltipLines, metricTooltipText, money, percent, runDisplayStatusLabel, runDisplayStatusOf, runErrorNoteOf, score, sourceLabel } from './ExperimentBits.tsx';
import { runJobId, type CandidateConfig, type EvalRun, type EvalRunMetric } from '../../../platform/evals/evalRunModel.ts';
import {
  LARGE_CHANGE,
  caseCountOf,
  classify,
  compareRunChipLabel,
  criteriaOf,
  evalMetricDisplay,
  filterCases,
  formatEvalMetricDelta,
  formatEvalMetricValue,
  hasPriorDifferentDatasetVersion,
  isCustomMetric,
  isEvalMetricDeltaSignificant,
  isMultiTrial,
  metricCatalogEntry,
  metricDirection,
  metricDomain,
  metricScale,
  metricUnit,
  monogram,
  previousRun,
  previousRunForMetric,
  rangeVerdict,
  runDisplayName,
  runName,
  scoredTrialsOf,
  sortCases,
  trialsPerCaseOf,
  type CaseFilter,
  type CaseSort,
  type DatasetGroup,
  type EvalRunModel,
  type MetricCatalogEntry,
} from '../../../platform/evals/experimentStats.ts';
import { EXP_ID } from './ExperimentsList.tsx';
import {
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_AGENTS_COLS_EDIT,
  ACC_EVAL_KM_NOT_MEASURED,
  ACC_PAGE_ABOUT_DATASET,
  ACC_PAGE_ABOUT_STARTED,
  ACC_TILES_EVAL_RUN_SUMMARY,
  ADK_EVAL_RUNS_NO_CHANGE,
  ADK_EXP_FILTER_TOKENS,
  ADK_EXP_ADD,
  ADK_EXP_ADD_NONE,
  ADK_EXP_CASES,
  ADK_EXP_CASES_NONE,
  ADK_EXP_CASE_FAILED_METRIC,
  ADK_EXP_CELL_FIGS,
  ADK_EXP_CHANGE_BASELINE,
  ADK_EXP_CHIPS_COMPARE,
  ADK_EXP_CHIPS_LABEL,
  ADK_EXP_CHIP_BASELINE,
  ADK_EXP_CHIP_EXPERIMENT,
  ADK_EXP_CHIP_REFERENCE,
  ADK_EXP_COL_BATCH,
  ADK_EXP_COL_CASE,
  ADK_EXP_COL_COST,
  ADK_EXP_COL_TIME,
  ADK_EXP_CONFIG,
  ADK_EXP_CONFIG_CAPTION,
  ADK_EXP_CONFIG_DEF_INCOMPARABLE,
  ADK_EXP_CONFIG_OPAQUE_DIR,
  ADK_EXP_CONFIG_OPAQUE_GENERIC,
  ADK_EXP_CONFIG_SAME,
  ADK_EXP_CONFIG_SETTING,
  ADK_EXP_DATASET_CHANGED,
  ADK_EXP_EVALUATION_SECTION,
  ADK_EXP_FACT_LABELS,
  ADK_EXP_FACT_LINKS,
  ADK_EXP_FACT_REVISION_DIRTY,
  ADK_EXP_FACT_REVISION_ON,
  ADK_EXP_FILTER_ERRORS,
  ADK_EXP_FILTER_IMPROVEMENTS,
  ADK_EXP_FILTER_REGRESSIONS,
  ADK_EXP_KIND_AGENT,
  ADK_EXP_MATRIX_PASS_BAR,
  ADK_EXP_METRIC_HIGHER,
  ADK_EXP_METRIC_JUDGE,
  ADK_EXP_METRIC_KIND_CODE,
  ADK_EXP_METRIC_KIND_CUSTOM,
  ADK_EXP_METRIC_KIND_LLM_JUDGE,
  ADK_EXP_METRIC_LOWER,
  ADK_EXP_NOT_IN_PREVIOUS,
  ADK_EXP_NOT_SET,
  ADK_EXP_NO_PREVIOUS,
  ADK_EXP_NO_TRIAL,
  ADK_EXP_PANE_METRICS,
  ADK_EXP_REMOVE,
  ADK_EXP_SETTING_AGENT,
  ADK_EXP_SETTING_CHANGED_FILES,
  ADK_EXP_SETTING_CONFIGURED_MODEL,
  ADK_EXP_SETTING_ENV,
  ADK_EXP_SETTING_INSTRUCTIONS,
  ADK_EXP_SETTING_INSTRUCTIONS_AGENT,
  ADK_EXP_SETTING_MCP_SERVERS,
  ADK_EXP_SETTING_MODEL,
  ADK_EXP_SETTING_REVISION,
  ADK_EXP_SETTING_SUB_AGENTS,
  ADK_EXP_SETTING_TOOLS,
  ADK_EXP_SORT_BY_METRIC,
  ADK_EXP_SPREAD,
  ADK_EXP_TILE_COST,
  ADK_EXP_TILE_ERROR_RATE,
  ADK_EXP_TILE_OF,
  ADK_EXP_TILE_TIME,
  ADK_EXP_TILE_TOTAL,
  ADK_EXP_TILE_TRIALS,
  ADK_EXP_UNCHANGED,
  ADK_EXP_VS_PREVIOUS,
  ADK_EXP_VS_PREVIOUS_SHARED,
  ADK_EXP_VS_PREVIOUS_UNPAIRED,
  adkExpCasesTimesTrials,
  adkExpConfigOpaqueDirFiles,
  adkExpOnSharedCases,
} from '../../../copy.ts';
import {
  ACC_EVAL_METRIC_SCALE_LINE,
  ADK_EXP_CASE_STATUS_ERROR,
  ADK_EXP_CASE_STATUS_FAIL,
  ADK_EXP_CASE_STATUS_PASS,
  ADK_EXP_CASE_STATUS_SKIPPED,
  ADK_EXP_CFG_FRAMEWORK,
  ADK_EXP_CFG_GROUP_AGENT_CONFIG,
  ADK_EXP_CFG_GROUP_INSTRUCTIONS,
  ADK_EXP_CFG_GROUP_RUNTIME,
  ADK_EXP_CFG_METRIC_RECORDED,
  ADK_EXP_CFG_METRIC_UNIT,
  ADK_EXP_CFG_REDACTED,
  ADK_EXP_CFG_RUNNER,
  ADK_EXP_CFG_RUN_ID,
  ADK_EXP_CFG_SCORING,
  ADK_EXP_CFG_TRIALS_PER_CASE,
  ADK_EXP_COL_CALLS,
  ADK_EXP_COL_STATUS,
  ADK_EXP_METRIC_THRESHOLD,
  ADK_EXP_METRIC_THRESHOLD_ONLY,
  adkExpCfgCasesCount,
} from '../../../copy/eval.ts';

const ID = `${EXP_ID}-results`;

/** What every part of the results page reads: the model, the dataset, who is in the page and the headline. */
export interface ResultsContext {
  model: EvalRunModel;
  group: DatasetGroup;
  /** The baseline first, then the runs compared with it, in the order shown. */
  exps: EvalRun[];
  headline: string;
  /** Built-in and project metric metadata (`eval metric list`) used as fallback for direction and unit. */
  metricCatalog?: readonly MetricCatalogEntry[];
  /**
   * Whether `exps[0]` is a pinned baseline (true by default for ad-hoc Compare and saved experiments with a pinned
   * `baseline_run_id`). False when viewing a saved experiment whose `baseline_run_id` is null until pinned.
   */
  baselinePinned?: boolean;
  /** The case the page is open on (`?case=`): its row is the current one when the cases are shown. */
  current: string | null;
  onBase: (id: string) => void;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onOpenCase: (name: string, runId?: string) => void;
  /** Switches the active score metric when clicking a metric card on single-run detail. */
  onHeadline?: (metric: string) => void;
}

export const baseOf = (c: ResultsContext) => c.exps[0];
const letterOf = (c: ResultsContext, e: EvalRun) => monogram(c.exps.indexOf(e));

// ── The chips: who is in the page ──────────────────────────────────────────

const CHIP = 'inline-flex h-9 min-w-0 max-w-[320px] items-center gap-2 rounded-full bg-ui-on-surface-low pl-1.5 pr-1';

/** A run's line under its name in the run pickers: score, source, job/run id, harness, model. */
const runFacts = (c: ResultsContext, e: EvalRun) =>
  [score(c.model.stats(e, c.headline).score), sourceLabel(e.source), runJobId(e), e.candidate.harness, e.candidate.model].filter(Boolean).join(', ');

/** Add run: a menu of actions (each adds a run). The baseline is a value, so its picker is a select. */
const ExperimentMenu: React.FC<{ id: string; anchor: HTMLElement | null; onClose: () => void; c: ResultsContext; list: EvalRun[]; empty: string; onPick: (id: string) => void }> = ({
  id,
  anchor,
  onClose,
  c,
  list,
  empty,
  onPick,
}) => (
  <Menu anchorEl={anchor} open={anchor !== null} onClose={onClose} className="max-w-[calc(100vw-32px)]">
    {list.length ? (
      list.map((e) => (
        <MenuItem
          key={e.runId}
          id={`${id}-${e.runId}`}
          headline={runDisplayName(e)}
          supportingText={runFacts(c, e)}
          onClick={() => {
            onClose();
            onPick(e.runId);
          }}
        />
      ))
    ) : (
      <MenuItem id={`${id}-none`} headline={empty} disabled />
    )}
  </Menu>
);

/**
 * Who is in the page. A new order (Swap, a drag, the baseline menu) moves with the runs' columns:
 * the chips, which now name the other runs, and Compare (which a wider chip would cross) fade in where they land; Add run
 * glides to its new place.
 */
export const ResultsChips: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const [pop, setPop] = useState<{ which: 'base' | 'add'; anchor: HTMLElement } | null>(null);
  const reduce = !!useReducedMotion();
  const base = baseOf(c);
  const others = c.exps.slice(1);
  const baseLabel = compareRunChipLabel(base, c.exps);
  const members = new Set(c.exps.map((e) => e.runId));
  const version = c.exps.find((e) => e.dataset.version)?.dataset.version ?? null;
  const compatible = version ? c.group.runs.filter((e) => !e.dataset.version || e.dataset.version === version) : c.group.runs;
  return (
    <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY} id={`${ID}-chips`} role="group" aria-label={ADK_EXP_CHIPS_LABEL} className={cn('flex flex-wrap items-center gap-2', ACC_TEXT_INSET)}>
      <FlipGroup as="span" className="contents" flipKey={c.exps.map((e) => e.runId).join(',')} reduce={reduce}>
        <span id={`${ID}-chip-base`} data-acc-flip={base.runId} data-acc-flip-fade="" className={cn(CHIP, others.length === 0 && 'pl-3')}>
          {others.length > 0 && <Mono letter="A" />}
          <span className="shrink-0 body-small text-ui-on-surface-variant">
            {others.length ? (c.baselinePinned === false ? ADK_EXP_CHIP_REFERENCE : ADK_EXP_CHIP_BASELINE) : ADK_EXP_CHIP_EXPERIMENT}
          </span>
          <CompareRunLabel label={baseLabel} className="body-medium text-ui-on-surface" />
          <Select
            id={`${ID}-base-pick`}
            label={ADK_EXP_CHANGE_BASELINE}
            value={base.runId}
            options={compatible.map((e) => ({ value: e.runId, label: runDisplayName(e), supporting: runFacts(c, e) }))}
            onValueChange={c.onBase}
            renderTrigger={(trigger) => <HeaderIconButton {...(trigger.props() as object)} id={`${ID}-base-pick`} icon="unfold_more" label={ADK_EXP_CHANGE_BASELINE} />}
          />
        </span>
        {others.length > 0 && (
          <span data-acc-flip="compare" data-acc-flip-fade="" className="px-1 body-small text-ui-on-surface-variant">
            {ADK_EXP_CHIPS_COMPARE}
          </span>
        )}
        {others.map((e) => {
          const label = compareRunChipLabel(e, c.exps);
          return (
            <span key={e.runId} id={`${ID}-chip-${e.runId}`} data-acc-flip={e.runId} data-acc-flip-fade="" className={CHIP}>
              <Mono letter={letterOf(c, e)} />
              <CompareRunLabel label={label} className="body-medium text-ui-on-surface" />
              <HeaderIconButton id={`${ID}-remove-${e.runId}`} icon="close" label={fill(ADK_EXP_REMOVE, { name: label.full })} onClick={() => c.onRemove(e.runId)} />
            </span>
          );
        })}
        <Button
          id={`${ID}-add`}
          data-acc-flip="add"
          variant="on-surface"
          size="ui-small"
          icon={<Icon>add</Icon>}
          aria-haspopup="menu"
          aria-expanded={pop?.which === 'add'}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => setPop({ which: 'add', anchor: e.currentTarget })}
        >
          {ADK_EXP_ADD}
        </Button>
        {others.length === 0 && <RunHeaderStatus id={`${ID}-verdict-chip`} exp={base} />}
      </FlipGroup>
      <ExperimentMenu
        id={`${ID}-pick-add`}
        anchor={pop?.which === 'add' ? pop.anchor : null}
        onClose={() => setPop(null)}
        c={c}
        list={compatible.filter((e) => !members.has(e.runId))}
        empty={ADK_EXP_ADD_NONE}
        onPick={c.onAdd}
      />
    </motion.div>
  );
};

// ── The summary ─────────────────────────────────────────────────────────────

export const paidOf = (e: EvalRun) => e.trials.filter((t) => ['ok', 'agent'].includes(classify(t)));

/** The metrics a run scored, the "sort and chart by" metric first; a run that scored none shows that one alone. */
function runMetricsOf(c: ResultsContext, exp: EvalRun): string[] {
  const own = criteriaOf([exp]);
  const named = exp.metrics.map((m) => m.name).filter((n) => !own.includes(n));
  const all = [...own, ...named];
  return [c.headline, ...all.filter((n) => n !== c.headline)];
}

/** What a metric is, as the run snapshot it: its kind and judge model, then which way is better. Empty when the run says nothing. */
export function metricKindText(info: Pick<EvalRunMetric, 'kind' | 'judgeModel' | 'direction'> | undefined, catalogEntry?: MetricCatalogEntry): string | null {
  if (!info) return null;
  const catalogFallbackKind =
    catalogEntry && isCustomMetric(catalogEntry)
      ? catalogEntry.kind === 'code' || catalogEntry.kind === 'llm_judge'
        ? catalogEntry.kind
        : 'custom'
      : undefined;
  const rawKind = info.kind ?? catalogFallbackKind;
  const kind =
    rawKind === 'llm_judge'
      ? ADK_EXP_METRIC_KIND_LLM_JUDGE
      : rawKind === 'code'
        ? ADK_EXP_METRIC_KIND_CODE
        : rawKind === 'custom'
          ? ADK_EXP_METRIC_KIND_CUSTOM
          : rawKind;
  const parts = [kind, info.judgeModel ? fill(ADK_EXP_METRIC_JUDGE, { model: info.judgeModel }) : null, info.direction === 'lower' ? ADK_EXP_METRIC_LOWER : ADK_EXP_METRIC_HIGHER];
  return parts.filter(Boolean).join(', ');
}

/** Whether a gated metric failed its score threshold (falling back to pass rate only when mean is absent). */
function metricFailedBar(
  value: number | null | undefined,
  threshold: number | null | undefined,
  passRate: number | null | undefined,
  direction: 'higher' | 'lower',
): boolean {
  if (typeof threshold !== 'number') return false;
  if (typeof value === 'number') {
    return direction === 'lower' ? value > threshold + 1e-12 : value < threshold - 1e-12;
  }
  return typeof passRate === 'number' && passRate < 1 - 1e-12;
}

/** Gated metrics that failed on any trial of `caseName` in `exp`. */
function failedMetricsForCase(exp: EvalRun, caseName: string): string[] {
  const failed = new Set<string>();
  for (const t of exp.cases.get(caseName) ?? []) {
    for (const [metric, p] of Object.entries(t.passes ?? {})) {
      if (!p.passed) failed.add(metric);
    }
  }
  return [...failed];
}

/**
 * Operational summary strip for a single run: Status, Trials scored, Dataset, Started,
 * and exception-only Error rate when > 0 or errored. Cost and Time live in summary tiles below.
 */
const SingleRunFacts: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const exp = baseOf(c);
  const s = c.model.stats(exp, c.headline);
  const scored = scoredTrialsOf(exp, s);
  const cases = caseCountOf(exp);
  const trials = trialsPerCaseOf(exp);
  const multi = isMultiTrial(exp) && cases !== null && trials !== null && trials > 1;
  const runStatus = runDisplayStatusOf(exp);
  const badStatus = runStatus === 'fail' || runStatus === 'errored';
  const statusLabel = runDisplayStatusLabel(exp);
  const startedMs = exp.started ? Date.parse(exp.started) : NaN;
  const rate = errorRateOf(exp, s.counts);
  const hasErrors = s.counts.agent > 0 || s.counts.infra > 0 || judgeErrorsOf(exp) > 0 || (typeof rate === 'number' && rate > 0);
  return (
    <motion.div
      variants={cardClass}
      custom={ADK_CONTENT_DELAY}
      id={`${ID}-facts-strip`}
      data-eval-facts-strip=""
      className={cn(ACC_TEXT_INSET, 'border-b border-[color:var(--acc-card-edge)] pb-4')}
    >
      <FactList id={`${ID}-facts`} layout="inline">
        <Fact label={ADK_EXP_COL_STATUS} data="status" valueClassName={badStatus ? 'text-ui-error' : undefined}>
          <span id={`${ID}-fact-status`}>{statusLabel}</span>
        </Fact>
        <Fact
          label={ADK_EXP_TILE_TRIALS}
          data="trials"
          valueClassName={cn('tabular-nums', scored < s.total && 'text-ui-error')}
        >
          <span id={`${ID}-fact-trials`}>
            {fill(ADK_EXP_TILE_OF, { n: scored, total: s.total })}
            {multi && ` (${adkExpCasesTimesTrials(cases, trials)})`}
          </span>
        </Fact>
        <Fact label={ACC_PAGE_ABOUT_DATASET} data="dataset">
          <span id={`${ID}-fact-dataset`} className="inline-flex flex-wrap items-baseline gap-1.5">
            <span>{c.group.datasetName}</span>
            {exp.dataset.version && <DatasetVersionText version={exp.dataset.version} />}
          </span>
        </Fact>
        <Fact label={ACC_PAGE_ABOUT_STARTED} data="started">
          <span id={`${ID}-fact-started`}>{Number.isFinite(startedMs) ? relativeTime(startedMs) : DASH}</span>
        </Fact>
        {hasErrors && (
          <Fact label={ADK_EXP_TILE_ERROR_RATE} data="errors" valueClassName="tabular-nums text-ui-error">
            <span id={`${ID}-fact-errors`}>{`${percent(rate)} (${errorsDetailText(s.counts, exp)})`}</span>
          </Fact>
        )}
      </FactList>
    </motion.div>
  );
};

/**
 * One run on its own: calm `TileGroup` cards for scored metrics plus Cost / trial and Time / trial,
 * with directional run-over-run `VizDelta` and provenance/comparisons in `HoverCard`.
 */
const SingleTiles: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const exp = baseOf(c);
  const s = c.model.stats(exp, c.headline);
  const before = previousRun(c.model.runs, exp);
  const datasetChanged = !before && hasPriorDifferentDatasetVersion(c.model.runs, exp);
  const metricNames = runMetricsOf(c, exp);

  const paid = exp.trials.flatMap((t) => (['ok', 'agent'].includes(classify(t)) && typeof t.tokens?.cache === 'number' ? [t.tokens] : []));
  const summaryTokens =
    typeof exp.usage.inputTokens === 'number' && typeof exp.usage.outputTokens === 'number'
      ? { input: exp.usage.inputTokens, output: exp.usage.outputTokens, ...(exp.usage.cacheTokens !== undefined ? { cache: exp.usage.cacheTokens } : {}) }
      : undefined;
  const cached = cachedText(
    paid.length ? { input: paid.reduce((a, t) => a + t.input, 0), cache: paid.reduce((a, t) => a + t.cache!, 0) } : summaryTokens,
    { omitZero: true },
  );
  const figures = figuresOf(paidOf(exp), true, { omitZero: true });
  const resourceTrendOf = (
    current: number | null,
    readValue: (r: EvalRun) => number | null,
    opts: { unit: string; zeroFloor: number; formatValue: (v: number) => string },
  ) => {
    const priorRun =
      before && typeof readValue(before) === 'number'
        ? before
        : previousRunForMetric(c.model.runs, exp, c.headline, (r) => readValue(r));
    const priorVal = priorRun ? readValue(priorRun) : null;
    const rawDelta = current !== null && priorVal !== null ? current - priorVal : null;
    const isNoChange = rawDelta === null || Math.abs(rawDelta) < opts.zeroFloor;
    const direction = isNoChange ? ('none' as const) : rawDelta! > 0 ? ('up' as const) : ('down' as const);
    const sig = !isNoChange && isEvalMetricDeltaSignificant(rawDelta!, priorVal, { unit: opts.unit });
    const deltaNode =
      priorRun && rawDelta !== null ? (
        <span data-acc-status-trend="" className="inline-flex">
          <VizDelta
            direction={direction}
            tone={sig ? vizTone(direction, false) : 'neutral'}
            amount={isNoChange ? ADK_EVAL_RUNS_NO_CHANGE : opts.formatValue(Math.abs(rawDelta))}
          />
        </span>
      ) : null;
    const vsLine = priorRun && rawDelta !== null ? fill(ADK_EXP_VS_PREVIOUS, { name: runName(priorRun) }) : null;
    return { deltaNode, vsLine };
  };

  const costOf = (r: EvalRun) => c.model.stats(r, c.headline).cost.avg;
  const costPrimary =
    s.cost.avg !== null ? money(s.cost.avg) : s.cost.sum > 0 ? `${DASH} (${fill(ADK_EXP_TILE_TOTAL, { value: money(s.cost.sum) })})` : DASH;
  const costTrend = resourceTrendOf(s.cost.avg, costOf, { unit: 'usd', zeroFloor: 5e-4, formatValue: money });
  const costBullets = [
    costTrend.vsLine,
    s.cost.avg !== null && s.cost.sum > 0 ? fill(ADK_EXP_TILE_TOTAL, { value: money(s.cost.sum) }) : null,
    cached,
    figures.split,
    figures.calls,
  ].filter((x): x is string => Boolean(x));
  const showCostTile = s.cost.avg !== null || s.cost.sum > 0;

  const timeOf = (r: EvalRun) => c.model.stats(r, c.headline).seconds.avg;
  const timePrimary =
    s.seconds.avg !== null
      ? duration(s.seconds.avg)
      : s.seconds.sum > 0
        ? `${DASH} (${fill(ADK_EXP_TILE_TOTAL, { value: duration(s.seconds.sum) })})`
        : DASH;
  const timeTrend = resourceTrendOf(s.seconds.avg, timeOf, { unit: 's', zeroFloor: 0.05, formatValue: duration });
  const timeTotalBullet =
    s.seconds.avg !== null && s.seconds.sum > 0 ? fill(ADK_EXP_TILE_TOTAL, { value: duration(s.seconds.sum) }) : null;
  const timeBullets = [timeTrend.vsLine, timeTotalBullet].filter((x): x is string => Boolean(x));
  // Omit the generic Time / trial tile only when a scored duration criterion already reports the same per-trial latency.
  const matchingDurationMetric = metricNames.find((name) => {
    if (metricUnit([exp], name, c.metricCatalog) !== 's' || !/duration|latency/i.test(name)) return false;
    if (s.seconds.avg === null) return false;
    const scoreVal = c.model.stats(exp, name).score;
    return typeof scoreVal === 'number' && Math.abs(scoreVal - s.seconds.avg) <= Math.max(0.5, s.seconds.avg * 0.05);
  });
  const showTimeTile = (s.seconds.avg !== null || s.seconds.sum > 0) && !matchingDurationMetric;

  return (
    <TileGroup id={`${ID}-tiles`} label={ACC_TILES_EVAL_RUN_SUMMARY}>
      {metricNames.map((name, index) => {
        const first = index === 0;
        const m = c.model.stats(exp, name);
        const scoreOf = (e: EvalRun, n: string) => c.model.stats(e, n).score;
        const priorExp =
          before && typeof scoreOf(before, name) === 'number'
            ? before
            : previousRunForMetric(c.model.runs, exp, name, scoreOf);
        const priorStats = priorExp ? c.model.stats(priorExp, name) : null;
        const prior = priorStats ? priorStats.score : null;
        // Use the paired shared-case delta when both runs have trials loaded; otherwise label an unpaired subset diff.
        const pairedCmp = priorExp && priorExp.trials.length > 0 && exp.trials.length > 0 ? c.model.comparison(priorExp, exp, name) : null;
        const change =
          pairedCmp && pairedCmp.delta !== null
            ? pairedCmp.delta
            : typeof m.score === 'number' && typeof prior === 'number'
              ? m.score - prior
              : null;
        const vsPreviousLabel = (() => {
          if (!priorExp) return '';
          const priorName = runName(priorExp);
          if (pairedCmp && pairedCmp.delta !== null) {
            if (pairedCmp.missingInBaseline.length > 0 || pairedCmp.missingInCandidate.length > 0) {
              return fill(ADK_EXP_VS_PREVIOUS_SHARED, { name: priorName, shared: adkExpOnSharedCases(pairedCmp.shared.length) });
            }
            return fill(ADK_EXP_VS_PREVIOUS, { name: priorName });
          }
          const disjointPaired = pairedCmp !== null && pairedCmp.delta === null;
          const hasErrors =
            m.counts.agent + m.counts.infra > 0 || (priorStats !== null && priorStats.counts.agent + priorStats.counts.infra > 0);
          const expCases = caseCountOf(exp);
          const priorCases = caseCountOf(priorExp);
          const caseCountsDiffer = expCases !== null && priorCases !== null && expCases !== priorCases;
          return fill(disjointPaired || hasErrors || caseCountsDiffer ? ADK_EXP_VS_PREVIOUS_UNPAIRED : ADK_EXP_VS_PREVIOUS, { name: priorName });
        })();
        const metricSnap = exp.metricsByName.get(name);
        const threshold = metricSnap?.threshold ?? undefined;
        const share = metricSnap?.passRate ?? undefined;
        const unit = metricUnit([exp], name, c.metricCatalog);
        const direction = metricDirection([exp], name, c.metricCatalog);
        const scale = metricScale([exp], name, c.metricCatalog);
        const lowerIsBetter = direction === 'lower';
        const failedBar = metricFailedBar(m.score, threshold, share, direction);
        const kind = metricKindText(metricSnap, metricCatalogEntry(c.metricCatalog, name));
        const display = evalMetricDisplay([exp], name, m.score, c.metricCatalog);
        const heroValue = stripRedundantFigureUnit(name, metricCardValue(m.score, unit, display.scale)).value;
        const hasBar = typeof threshold === 'number' && typeof share === 'number';
        const isUnitInterval =
          (!unit || unit === 'percent') &&
          (!display.scale || (Math.abs(display.scale[0]) < 1e-9 && Math.abs(display.scale[1] - 1) < 1e-9));
        const shareDuplicatesHero =
          isUnitInterval &&
          typeof m.score === 'number' &&
          typeof share === 'number' &&
          Math.round(m.score * 100) === Math.round(share * 100);
        const thresholdLine = hasBar
          ? (() => {
              const formattedThreshold = formatEvalMetricValue(threshold, unit, display.scale);
              return shareDuplicatesHero
                ? fill(ADK_EXP_METRIC_THRESHOLD_ONLY, { threshold: formattedThreshold })
                : fill(ADK_EXP_METRIC_THRESHOLD, {
                    share: percent(share),
                    threshold: formattedThreshold,
                  });
            })()
          : null;
        const provenanceBullets = [
          m.score !== null && change !== null && priorExp
            ? vsPreviousLabel
            : m.score !== null && !priorExp
              ? before
                ? ADK_EXP_NOT_IN_PREVIOUS
                : datasetChanged
                  ? ADK_EXP_DATASET_CHANGED
                  : ADK_EXP_NO_PREVIOUS
              : null,
          thresholdLine && !failedBar ? thresholdLine : null,
          matchingDurationMetric === name ? timeTotalBullet : null,
          ...metricTooltipLines([exp], name, c.metricCatalog),
        ].filter((line): line is string => Boolean(line));
        const canSwitch = Boolean(c.onHeadline && !first && metricNames.length > 1);
        const subtext =
          m.score === null ? (
            <span className="body-small text-ui-on-surface-variant">{ACC_EVAL_KM_NOT_MEASURED}</span>
          ) : thresholdLine && failedBar ? (
            <span data-metric-bar="" data-metric-failed="true" className="body-small tabular-nums text-ui-on-surface-variant">
              {thresholdLine}
            </span>
          ) : null;
        const absDelta = change === null ? null : Math.abs(change);
        const formattedDelta = absDelta === null ? '' : formatEvalMetricDelta(absDelta, unit, prior);
        const isZeroDisplay = /^0(?:\.0+)?(?:\s*[a-z%]+)?$/i.test(formattedDelta);
        const isNoChange = change === null || absDelta! < 1e-6 || isZeroDisplay;
        const deltaDir = isNoChange ? 'none' : change > 0 ? 'up' : 'down';
        const sig =
          !isNoChange &&
          isEvalMetricDeltaSignificant(change, prior, {
            p: pairedCmp?.p,
            sharedCount: pairedCmp?.shared.length,
            unit,
            scale,
          });
        const deltaNode =
          m.score !== null && change !== null && priorExp ? (
            <span data-acc-status-trend="" className="inline-flex">
              <VizDelta
                direction={deltaDir}
                tone={sig ? vizTone(deltaDir, !lowerIsBetter) : 'neutral'}
                amount={isNoChange ? ADK_EVAL_RUNS_NO_CHANGE : formattedDelta}
              />
            </span>
          ) : undefined;
        return (
          <TileGroupTile
            key={first ? 'score' : `metric-${name}`}
            id={`${ID}-tile-${first ? 'score' : `metric-${name}`}`}
            title={<TruncatedText text={name} focusable={false} className="min-w-0 flex-1" />}
            figure={failedBar ? <span className="headline-small tabular-nums text-ui-error">{heroValue}</span> : heroValue}
            figureTrailing={deltaNode}
            onTitleClick={canSwitch ? () => c.onHeadline?.(name) : undefined}
            titleCurrent={first && metricNames.length > 1}
            hover={{
              title: name,
              subtitle: kind ? <span data-metric-kind="">{kind}</span> : undefined,
              bullets: provenanceBullets,
              actions: canSwitch ? [{ label: ADK_EXP_SORT_BY_METRIC, onPress: () => c.onHeadline?.(name) }] : undefined,
            }}
            enter={sectionDelay(1) + index * ACC_CARD_STAGGER_S}
          >
            {subtext}
          </TileGroupTile>
        );
      })}
      {showCostTile && (
        <TileGroupTile
          key="cost"
          id={`${ID}-tile-cost`}
          title={ADK_EXP_COL_COST}
          figure={costPrimary}
          figureTrailing={costTrend.deltaNode ?? undefined}
          hover={costBullets.length > 0 ? { title: ADK_EXP_TILE_COST, bullets: costBullets } : undefined}
          enter={sectionDelay(1) + metricNames.length * ACC_CARD_STAGGER_S}
        />
      )}
      {showTimeTile && (
        <TileGroupTile
          key="time"
          id={`${ID}-tile-time`}
          title={ADK_EXP_COL_TIME}
          figure={timePrimary}
          figureTrailing={timeTrend.deltaNode ?? undefined}
          hover={timeBullets.length > 0 ? { title: ADK_EXP_TILE_TIME, bullets: timeBullets } : undefined}
          enter={sectionDelay(1) + (metricNames.length + (showCostTile ? 1 : 0)) * ACC_CARD_STAGGER_S}
        />
      )}
    </TileGroup>
  );
};

/** Quiet links and user labels attached to a single run, on the page's text axis above its summary tiles. */
const SingleRunMeta: React.FC<{ exp: EvalRun }> = ({ exp }) => {
  const links = exp.links;
  const userLabels = exp.userLabels;
  if (!links.length && !userLabels.length) return null;
  return (
    <motion.dl
      variants={cardClass}
      custom={ADK_CONTENT_DELAY}
      id={`${ID}-meta`}
      className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 body-medium text-ui-on-surface', ACC_TEXT_INSET)}
    >
      {links.length > 0 && (
        <div id={`${ID}-meta-links`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <dt className="text-ui-on-surface-variant">{ADK_EXP_FACT_LINKS}</dt>
          <dd>
            <RunLinks links={links} />
          </dd>
        </div>
      )}
      {userLabels.length > 0 && (
        <div id={`${ID}-meta-labels`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <dt className="text-ui-on-surface-variant">{ADK_EXP_FACT_LABELS}</dt>
          <dd>
            <RunLabels labels={userLabels} />
          </dd>
        </div>
      )}
    </motion.dl>
  );
};

/** Run-level failure banner from `run.json.error` (e.g. "All 5 trial(s) ended in AGENT_ERROR."). */
const SingleRunError: React.FC<{ error: string | undefined }> = ({ error }) => {
  if (!error) return null;
  return (
    <motion.p
      variants={cardClass}
      custom={ADK_CONTENT_DELAY}
      id={`${ID}-run-error`}
      role="alert"
      className={cn(
        'flex items-start gap-2 rounded-medium bg-ui-error-container px-4 py-3 body-medium text-ui-on-surface',
        ACC_TEXT_INSET,
      )}
    >
      <span className="flex h-[1lh] shrink-0 items-center text-ui-error">
        <Icon size={18} aria-hidden>
          error
        </Icon>
      </span>
      <span className="min-w-0 break-words">{error}</span>
    </motion.p>
  );
};

/** One run's summary strip + scored metric tiles. Several runs draw Compare's Summary card and columns instead (`ExperimentCompare.tsx`). */
export const ResultsSummary: React.FC<{ c: ResultsContext }> = ({ c }) => (
  <>
    <SingleRunError error={runErrorNoteOf(baseOf(c)) ?? undefined} />
    <SingleRunMeta exp={baseOf(c)} />
    <SingleRunFacts c={c} />
    <SingleTiles c={c} />
  </>
);

// ── The cases table ─────────────────────────────────────────────────────────

/** A run's column head: its letter and its whole name (a header label is never cut while the table has room). */
const ExpHead: React.FC<{ c: ResultsContext; exp: EvalRun }> = ({ c, exp }) => (
  <span className="flex items-center gap-2 whitespace-nowrap">
    <Mono letter={letterOf(c, exp)} />
    <span>{runName(exp)}</span>
  </span>
);

/** Single-run metric cell or Compare cell (mean + range + delta over muted cost, time). */
const CaseCell: React.FC<{
  c: ResultsContext;
  exp: EvalRun;
  name: string;
  metricName?: string;
  scaleMin: number;
  scaleMax: number;
  unit: string | null;
  failedActive?: boolean;
}> = ({ c, exp, name, metricName = c.headline, scaleMin, scaleMax, unit, failedActive = false }) => {
  const base = baseOf(c);
  const single = c.exps.length === 1;
  const stats = c.model.stats(exp, metricName).cases.get(name);
  const baseCase = c.model.stats(base, metricName).cases.get(name);
  if (!stats || !stats.total) {
    return (
      <DataTableCell numeric={single} data-mono={single ? undefined : letterOf(c, exp)} className="whitespace-nowrap">
        {single ? DASH : ADK_EXP_NO_TRIAL}
      </DataTableCell>
    );
  }
  const d = exp === base ? null : c.model.comparison(base, exp, metricName).perCase.get(name);
  const verdict = d ? rangeVerdict(baseCase, stats) : null;
  const dir = d ? (d.delta > 0 ? 'up' : 'down') : null;
  const coloured = !!d && verdict === dir;
  const approx =
    d && !coloured && Math.abs(d.delta) >= LARGE_CHANGE && stats.min !== null
      ? fill(ADK_EXP_SPREAD, { min: score(Math.min(stats.min, baseCase?.min ?? stats.min)), max: score(Math.max(stats.max!, baseCase?.max ?? stats.max!)), n: stats.n })
      : undefined;
  const errors = stats.counts.agent + stats.counts.infra;
  const display = evalMetricDisplay(c.exps, metricName, stats.mean, c.metricCatalog);
  if (single) {
    return (
      <DataTableCell numeric data-case-failed-active={failedActive ? 'true' : undefined} className="whitespace-nowrap tabular-nums">
        <span className="inline-flex items-center justify-end gap-2">
          {stats.n > 1 && <RangeStrip min={stats.min} max={stats.max} mean={stats.mean} n={stats.n} scaleMin={scaleMin} scaleMax={scaleMax} unit={unit} failed={failedActive} />}
          <span className="whitespace-nowrap body-medium tabular-nums text-ui-on-surface">
            {display.formatted}
          </span>
        </span>
      </DataTableCell>
    );
  }
  return (
    // The kit's 48px row, middle-aligned: the score line and the cost line, two 20px lines, fit it with 4px to spare at each edge.
    <DataTableCell data-mono={letterOf(c, exp)}>
      <span className="flex flex-col">
        <span className="flex items-center gap-2">
          <span className="min-w-9 whitespace-nowrap body-medium tabular-nums text-ui-on-surface">{display.formatted}</span>
          <RangeStrip min={stats.min} max={stats.max} mean={stats.mean} n={stats.n} ghost={exp === base ? null : baseCase?.mean} scaleMin={scaleMin} scaleMax={scaleMax} unit={unit} />
          {d && <DeltaText id={`${ID}-case-${name}-${exp.runId}`} change={d.delta} significant={coloured} approx={approx} />}
        </span>
        <span className="whitespace-nowrap body-medium tabular-nums text-ui-on-surface">
          {fill(ADK_EXP_CELL_FIGS, { cost: money(stats.cost), time: duration(stats.seconds) })}
          {errors > 0 && ` (${caseErrorsText(stats.counts)})`}
        </span>
      </span>
    </DataTableCell>
  );
};

type SingleCaseOptKey = 'status' | `metric:${string}` | 'cost' | 'time' | 'calls' | 'tokens';
const CASE_METRIC_PREFIX = 'metric:';
const caseMetricKey = (name: string): SingleCaseColKey => `${CASE_METRIC_PREFIX}${name}`;
type SingleCaseColKey = SingleCaseOptKey;
const caseMetricName = (key: string): string | null =>
  key.startsWith(CASE_METRIC_PREFIX) && key.length > CASE_METRIC_PREFIX.length ? key.slice(CASE_METRIC_PREFIX.length) : null;

const CASE_COLS_KEY = 'acc.evalCases.cols';
const BUILTIN_SINGLE_CASE_COLS = new Set<string>(['status', 'cost', 'time', 'calls', 'tokens']);
const isRawCaseColKey = (k: unknown): k is string =>
  typeof k === 'string' && (BUILTIN_SINGLE_CASE_COLS.has(k) || k === 'score' || caseMetricName(k) !== null);

const readRawCaseCols = (prefKey: string): string[] | null => {
  try {
    const raw = readPref(prefKey) ?? (prefKey !== CASE_COLS_KEY ? readPref(CASE_COLS_KEY) : null);
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(parsed)) return null;
    const keys = parsed.filter(isRawCaseColKey);
    return keys.length > 0 ? [...new Set(keys)] : null;
  } catch {
    return null;
  }
};

type SingleCaseStatus = 'fail' | 'error' | 'skipped' | 'pass';
const CASE_STATUS_RANK: Record<SingleCaseStatus, number> = { error: 0, fail: 1, skipped: 2, pass: 3 };
const CASE_STATUS_LABEL: Record<SingleCaseStatus, string> = {
  fail: ADK_EXP_CASE_STATUS_FAIL,
  error: ADK_EXP_CASE_STATUS_ERROR,
  skipped: ADK_EXP_CASE_STATUS_SKIPPED,
  pass: ADK_EXP_CASE_STATUS_PASS,
};

function caseMetricMissed(exp: EvalRun, caseName: string, metricName: string, meanVal: number | null | undefined, catalog?: readonly MetricCatalogEntry[]): boolean {
  for (const t of exp.cases.get(caseName) ?? []) {
    if (t.passes?.[metricName]?.passed === false) return true;
  }
  const threshold = exp.metricsByName.get(metricName)?.threshold;
  if (typeof threshold !== 'number' || typeof meanVal !== 'number') return false;
  const dir = metricDirection([exp], metricName, catalog);
  return dir === 'lower' ? meanVal > threshold + 1e-12 : meanVal < threshold - 1e-12;
}

function singleCaseStatusOf(c: ResultsContext, exp: EvalRun, caseName: string): SingleCaseStatus {
  const trials = exp.cases.get(caseName) ?? [];
  if (!trials.length || trials.every((t) => classify(t) === 'excluded')) return 'skipped';
  const hasError = trials.some((t) => {
    const k = classify(t);
    return k === 'agent' || k === 'infra' || t.excluded === 'JUDGE_ERROR';
  });
  if (hasError) return 'error';
  if (failedMetricsForCase(exp, caseName).length > 0) return 'fail';
  const criteria = criteriaOf([exp]);
  for (const metricName of criteria) {
    const meanVal = c.model.stats(exp, metricName).cases.get(caseName)?.mean;
    if (caseMetricMissed(exp, caseName, metricName, meanVal, c.metricCatalog)) return 'fail';
  }
  return 'pass';
}

function caseCallsOf(exp: EvalRun, caseName: string): number | null {
  const vals = (exp.cases.get(caseName) ?? [])
    .filter((t) => ['ok', 'agent'].includes(classify(t)))
    .map((t) => t.calls)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function caseTokensOf(exp: EvalRun, caseName: string): number | null {
  const vals = (exp.cases.get(caseName) ?? [])
    .filter((t) => ['ok', 'agent'].includes(classify(t)) && t.tokens)
    .map((t) => t.tokens!.input + t.tokens!.output);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function firstFailingJudgeNote(exp: EvalRun, caseName: string, failedMetrics: readonly string[]): string | null {
  for (const t of exp.cases.get(caseName) ?? []) {
    if (!t.comments) continue;
    for (const [metric, comment] of Object.entries(t.comments)) {
      if (!comment?.trim()) continue;
      if (t.passes?.[metric]?.passed === false || failedMetrics.includes(metric)) {
        return comment.trim().replace(/\s+/g, ' ');
      }
    }
    if (failedMetrics.length > 0) {
      const anyNote = Object.values(t.comments).find((v) => Boolean(v?.trim()));
      if (anyNote) return anyNote.trim().replace(/\s+/g, ' ');
    }
  }
  return null;
}

const formatCaseCalls = (n: number | null): string =>
  n === null ? DASH : Number.isInteger(n) ? String(n) : n.toFixed(1);

const formatCaseTokens = (n: number | null): string =>
  n === null ? DASH : Math.round(n).toLocaleString('en-US');

const CaseRow: React.FC<{
  c: ResultsContext;
  name: string;
  input?: string;
  scaleMin: number;
  scaleMax: number;
  unit: string | null;
  visibleSingleCols?: readonly SingleCaseOptKey[];
  divider: boolean;
}> = ({ c, name, input, scaleMin, scaleMax, unit, visibleSingleCols = [], divider }) => {
  const open = useRowOpen(() => c.onOpenCase(name));
  const active = c.current === name;
  const single = c.exps.length === 1;
  const base = baseOf(c);
  const failedMetrics = single ? failedMetricsForCase(base, name) : [];
  const caseStatus = single ? singleCaseStatusOf(c, base, name) : 'pass';
  const failingNote = single && (caseStatus === 'fail' || failedMetrics.length > 0) ? firstFailingJudgeNote(base, name, failedMetrics) : null;
  const baseStats = single ? c.model.stats(base, c.headline).cases.get(name) : undefined;
  const baseCaseErrors = baseStats?.counts.agent ?? 0;
  const callsAvg = single && visibleSingleCols.includes('calls') ? caseCallsOf(base, name) : null;
  const tokensAvg = single && visibleSingleCols.includes('tokens') ? caseTokensOf(base, name) : null;
  return (
    <DataTableRow id={`${ID}-row-${name}`} current={active} aria-current={active || undefined} aria-label={name} className={ROW_CLASS} divider={divider} onClick={open.onClick} {...open.props}>
      <DataTableCell>
        <span className="flex min-w-0 flex-col">
          <span className={ACC_CELL_TRUNCATE}>{name}</span>
          {single && failingNote ? (
            <span data-case-failed="" className={ACC_CELL_TRUNCATE}>
              {failingNote}
            </span>
          ) : single && failedMetrics.length > 0 ? (
            <span data-case-failed="" className={ACC_CELL_TRUNCATE}>
              {fill(ADK_EXP_CASE_FAILED_METRIC, { metrics: failedMetrics.join(', ') })}
            </span>
          ) : single && baseCaseErrors > 0 ? (
            <span data-case-error="" className={ACC_CELL_TRUNCATE}>
              {ADK_EXP_KIND_AGENT}
            </span>
          ) : (
            input && <span className={ACC_CELL_TRUNCATE}>{input}</span>
          )}
        </span>
      </DataTableCell>
      {single
        ? visibleSingleCols.map((colKey) => {
            const metricName = caseMetricName(colKey);
            if (metricName !== null) {
              const mStats = c.model.stats(base, metricName).cases.get(name);
              const mUnit = metricUnit([base], metricName, c.metricCatalog);
              const mValues = [...c.model.stats(base, metricName).cases.values()].flatMap((cs) => [cs.min, cs.max, cs.mean]);
              const mThresh = base.metricsByName.get(metricName)?.threshold ?? null;
              const [mMin, mMax] = metricDomain([base], metricName, mValues, mThresh, mUnit, c.metricCatalog);
              const missed = caseMetricMissed(base, name, metricName, mStats?.mean, c.metricCatalog);
              return (
                <CaseCell
                  key={colKey}
                  c={c}
                  exp={base}
                  name={name}
                  metricName={metricName}
                  scaleMin={mMin}
                  scaleMax={mMax}
                  unit={mUnit}
                  failedActive={missed}
                />
              );
            }
            if (colKey === 'status') {
              const bad = caseStatus === 'fail' || caseStatus === 'error';
              return (
                <DataTableCell key="status" className="whitespace-nowrap">
                  <span data-case-status={caseStatus} className="inline-flex">
                    <TableStatus word={CASE_STATUS_LABEL[caseStatus]} tone={bad ? 'error' : 'neutral'} />
                  </span>
                </DataTableCell>
              );
            }
            if (colKey === 'cost') {
              return (
                <DataTableCell key="cost" numeric className="whitespace-nowrap tabular-nums">
                  {baseStats?.total ? money(baseStats.cost) : DASH}
                </DataTableCell>
              );
            }
            if (colKey === 'time') {
              return (
                <DataTableCell key="time" numeric className="whitespace-nowrap tabular-nums">
                  {baseStats?.total ? duration(baseStats.seconds) : DASH}
                </DataTableCell>
              );
            }
            if (colKey === 'calls') {
              return (
                <DataTableCell key="calls" numeric className="whitespace-nowrap tabular-nums">
                  {formatCaseCalls(callsAvg)}
                </DataTableCell>
              );
            }
            return (
              <DataTableCell key="tokens" numeric className="whitespace-nowrap tabular-nums">
                {formatCaseTokens(tokensAvg)}
              </DataTableCell>
            );
          })
        : c.exps.map((e) => (
            <CaseCell key={e.runId} c={c} exp={e} name={name} scaleMin={scaleMin} scaleMax={scaleMax} unit={unit} />
          ))}
    </DataTableRow>
  );
};

/** A filter pill's words without its count ("{count} worse" to "Worse"): the header filter's menu shows the count itself. */
const optionName = (template: string) => {
  const words = fill(template, { count: '' }).trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The order the cases table opens in: the largest drop against the first challenger, or the lowest baseline score alone. */
export const DEFAULT_CASE_SORT: CaseSort = 'drop';

/** The cases table's sortable headers: case name, each run in Compare, or status + metrics + telemetry in single-run mode. */
export function caseSortColumns(c: ResultsContext): SortColumn<string>[] {
  if (c.exps.length === 1) {
    const base = baseOf(c);
    const baseCriteria = criteriaOf([base]).length ? criteriaOf([base]) : c.group.criteria;
    return [
      { key: 'case', value: (name) => name },
      { key: 'status', value: (name) => CASE_STATUS_RANK[singleCaseStatusOf(c, base, name)] },
      ...baseCriteria.map((metricName) => ({
        key: caseMetricKey(metricName),
        descendingFirst: metricDirection([base], metricName, c.metricCatalog) !== 'lower',
        value: (name: string) => c.model.stats(base, metricName).cases.get(name)?.mean,
      })),
      { key: 'cost', descendingFirst: true, value: (name: string) => c.model.stats(base, c.headline).cases.get(name)?.cost },
      { key: 'time', descendingFirst: true, value: (name: string) => c.model.stats(base, c.headline).cases.get(name)?.seconds },
      { key: 'calls', descendingFirst: true, value: (name: string) => caseCallsOf(base, name) },
      { key: 'tokens', descendingFirst: true, value: (name: string) => caseTokensOf(base, name) },
    ];
  }
  return [
    { key: 'case', value: (name) => name },
    ...c.exps.map((e) => ({ key: e.runId, descendingFirst: true, value: (name: string) => c.model.stats(e, c.headline).cases.get(name)?.mean })),
  ];
}

/** The cases in the table's default order, before a header sorts them. */
export function orderedCases(c: ResultsContext, filter: CaseFilter, sort: CaseSort = DEFAULT_CASE_SORT) {
  const baseExp = baseOf(c);
  const base = c.model.stats(baseExp, c.headline);
  const challenger = c.exps[1];
  const vs = challenger ? { stats: c.model.stats(challenger, c.headline), cmp: c.model.comparison(baseExp, challenger, c.headline) } : null;
  const cases = [...new Set(c.exps.flatMap((e) => [...e.cases.keys()]))];
  const sorted = sortCases(filterCases(cases, filter, base, vs), sort, base, vs);
  // On a single run, surface cases that failed any gated metric ahead of passing cases even when the headline passed.
  if (!vs && sort === DEFAULT_CASE_SORT) {
    const failedCases = new Set(sorted.filter((name) => failedMetricsForCase(baseExp, name).length > 0));
    return [...sorted].sort((a, b) => Number(failedCases.has(b)) - Number(failedCases.has(a)));
  }
  return sorted;
}

/**
 * The cases table while the runs' trials load: its title and its
 * columns as `ResultsCases` draws them; in single-run mode the score column takes the metric name directly.
 */
export const resultsCasesSkeleton = (c: ResultsContext): PageLoadingTable => {
  if (c.exps.length === 1) {
    const base = c.exps[0];
    const baseCriteria = criteriaOf([base]).length ? criteriaOf([base]) : c.group.criteria;
    return {
      title: ADK_EXP_CASES,
      columns: [
        { key: 'case', label: ADK_EXP_COL_CASE, fill: true, floor: 220 },
        { key: 'status', label: ADK_EXP_COL_STATUS },
        ...baseCriteria.slice(0, 3).map((m) => ({ key: caseMetricKey(m), label: m, numeric: true })),
        { key: 'cost', label: ADK_EXP_COL_COST, numeric: true },
        { key: 'time', label: ADK_EXP_COL_TIME, numeric: true },
      ],
    };
  }
  return {
    title: ADK_EXP_CASES,
    columns: [
      { key: 'case', label: ADK_EXP_COL_CASE, fill: true, floor: 220 },
      ...c.exps.map((e) => ({ key: e.runId, label: <ExpHead c={c} exp={e} />, name: runName(e), width: 132 })),
    ],
  };
};

export const ResultsCases: React.FC<{
  c: ResultsContext;
  filter: CaseFilter;
  /** The table's sort, from its headers; its rows are the cases in the order shown (and walked by J and K). */
  table: TableSort<string>;
  onFilter: (f: CaseFilter) => void;
  /** Controlled Edit columns dialog state when embedded directly under the Cases sub-tab without a duplicate header. */
  colsDialog?: { open: boolean; seq: number; onClose: () => void };
}> = ({ c, filter, table, onFilter, colsDialog }) => {
  const base = baseOf(c);
  const single = c.exps.length === 1;
  const caseColsKey = c.group.dataset ? `${CASE_COLS_KEY}:${c.group.dataset}` : CASE_COLS_KEY;
  const [statusFilter, setStatusFilter] = useState<'all' | SingleCaseStatus>('all');
  const [savedColsState, setSavedColsState] = useState<{ key: string; value: string[] | null }>(() => ({
    key: caseColsKey,
    value: readRawCaseCols(caseColsKey),
  }));
  const savedCols = savedColsState.key === caseColsKey ? savedColsState.value : readRawCaseCols(caseColsKey);
  const [colPreview, setColPreview] = useState<SingleCaseOptKey[] | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [colsSeq, setColsSeq] = useState(0);
  const dialogOpen = colsDialog ? colsDialog.open : colsOpen;
  const dialogSeq = colsDialog ? colsDialog.seq : colsSeq;
  const openColsDialog = useCallback(() => {
    setColsSeq((n) => n + 1);
    setColsOpen(true);
  }, []);
  const onExternalColsClose = colsDialog?.onClose;
  const closeColsDialog = useCallback(() => {
    setColPreview(null);
    if (onExternalColsClose) onExternalColsClose();
    else setColsOpen(false);
  }, [onExternalColsClose]);

  const baseCriteria = useMemo(
    () => (criteriaOf([base]).length ? criteriaOf([base]) : c.group.criteria),
    [base, c.group.criteria],
  );
  const defaultSingleCols = useMemo<SingleCaseOptKey[]>(
    () => ['status', ...baseCriteria.slice(0, 3).map(caseMetricKey), 'cost', 'time'],
    [baseCriteria],
  );
  const catalogCols = useMemo(
    () => [
      { key: 'status', label: ADK_EXP_COL_STATUS },
      ...baseCriteria.map((name) => ({ key: caseMetricKey(name), label: name })),
      { key: 'cost', label: ADK_EXP_COL_COST },
      { key: 'time', label: ADK_EXP_COL_TIME },
      { key: 'calls', label: ADK_EXP_COL_CALLS },
      { key: 'tokens', label: ADK_EXP_FILTER_TOKENS },
    ],
    [baseCriteria],
  );
  const catalogKeySet = useMemo(() => new Set(catalogCols.map((item) => item.key)), [catalogCols]);
  const normalizedSavedCols = useMemo<SingleCaseOptKey[] | null>(() => {
    if (!savedCols) return null;
    const out: SingleCaseOptKey[] = [];
    let hadMetricPref = false;
    let hadMatchingMetric = false;
    for (const raw of savedCols) {
      const mapped = raw === 'score' && c.headline ? caseMetricKey(c.headline) : raw;
      if (caseMetricName(mapped) !== null) hadMetricPref = true;
      if (catalogKeySet.has(mapped)) {
        if (caseMetricName(mapped) !== null) hadMatchingMetric = true;
        if (!out.includes(mapped as SingleCaseOptKey)) out.push(mapped as SingleCaseOptKey);
      }
    }
    if (hadMetricPref && !hadMatchingMetric) {
      const fallbackMetrics = defaultSingleCols.filter((k) => caseMetricName(k) !== null);
      const insertAt = out[0] === 'status' ? 1 : 0;
      const merged = [...out.slice(0, insertAt), ...fallbackMetrics, ...out.slice(insertAt)];
      return [...new Set(merged)];
    }
    return out.length > 0 ? out : null;
  }, [savedCols, c.headline, catalogKeySet, defaultSingleCols]);
  const saveCols = useCallback(
    (keys: string[]) => {
      const normalized = keys.filter((k): k is SingleCaseOptKey => catalogKeySet.has(k));
      const isDefault = normalized.join('|') === defaultSingleCols.join('|');
      const next = isDefault ? null : normalized;
      setSavedColsState({ key: caseColsKey, value: next });
      writePref(caseColsKey, isDefault ? null : JSON.stringify(normalized));
    },
    [caseColsKey, catalogKeySet, defaultSingleCols],
  );
  const committedSingleCols = normalizedSavedCols ?? defaultSingleCols;
  const activeSingleCols = colPreview ?? committedSingleCols;
  const dialogDefaultIds = useMemo(() => defaultSingleCols.map(String), [defaultSingleCols]);
  const dialogShownIds = useMemo(() => committedSingleCols.map(String), [committedSingleCols]);

  const baseStats = c.model.stats(base, c.headline);
  const challenger = c.exps[1];
  const vs = challenger ? { stats: c.model.stats(challenger, c.headline), cmp: c.model.comparison(base, challenger, c.headline) } : null;
  const all = [...new Set(c.exps.flatMap((e) => [...e.cases.keys()]))];
  const count = (f: CaseFilter) => filterCases(all, f, baseStats, vs).length;
  const statusRows = single && statusFilter !== 'all' ? table.rows.filter((name) => singleCaseStatusOf(c, base, name) === statusFilter) : table.rows;
  const rows = statusRows;
  const inputs = new Map(c.exps.flatMap((e) => e.trials.map((t) => [t.case, t.input] as const)));
  // The case filter is a header filter on the Case column: one pick at a time, Clear for all.
  const caseFilter = singlePickFilter(
    'cases',
    ADK_EXP_COL_CASE,
    filter,
    [
      ...(vs
        ? [
            { id: 'regressions', label: optionName(ADK_EXP_FILTER_REGRESSIONS), count: count('regressions') },
            { id: 'improvements', label: optionName(ADK_EXP_FILTER_IMPROVEMENTS), count: count('improvements') },
          ]
        : []),
      { id: 'errors', label: optionName(ADK_EXP_FILTER_ERRORS), count: count('errors') },
    ],
    (v) => onFilter(v as CaseFilter),
  );
  const statusHeaderFilter = singlePickFilter(
    'status',
    ADK_EXP_COL_STATUS,
    statusFilter,
    (['fail', 'error', 'pass', 'skipped'] as const).map((k) => ({
      id: k,
      label: CASE_STATUS_LABEL[k],
      count: table.rows.filter((name) => singleCaseStatusOf(c, base, name) === k).length,
    })),
    (v) => setStatusFilter(v as 'all' | SingleCaseStatus),
  );
  const singleColumnFor = (k: SingleCaseOptKey): TableColumn<string> => {
    const mName = caseMetricName(k);
    if (mName !== null) {
      const hint = metricTooltipText([base], mName, c.metricCatalog);
      return { key: k, label: mName, numeric: true, ...(hint ? { hint } : {}) };
    }
    if (k === 'status') return { key: 'status', label: ADK_EXP_COL_STATUS, filter: pickableFilter(statusHeaderFilter) };
    if (k === 'cost') return { key: 'cost', label: ADK_EXP_COL_COST, numeric: true };
    if (k === 'time') return { key: 'time', label: ADK_EXP_COL_TIME, numeric: true };
    if (k === 'calls') return { key: 'calls', label: ADK_EXP_COL_CALLS, numeric: true };
    return { key: 'tokens', label: ADK_EXP_FILTER_TOKENS, numeric: true };
  };
  // The kit draws the table; the order is the page's (`table`, which J and K walk), so these
  // columns carry no sort of their own and the head reads the page's. The case and its input take the room the runs'
  // columns leave (never under 220px) and end in an ellipsis.
  const columns: TableColumn<string>[] = single
    ? [{ key: 'case', label: ADK_EXP_COL_CASE, fill: true, floor: 220, filter: pickableFilter(caseFilter) }, ...activeSingleCols.map(singleColumnFor)]
    : [
        { key: 'case', label: ADK_EXP_COL_CASE, fill: true, floor: 220, filter: pickableFilter(caseFilter) },
        ...c.exps.map((e) => ({ key: e.runId, label: <ExpHead c={c} exp={e} />, name: runName(e) })),
      ];
  const columnConfig: TableColumnConfig = {
    catalogKeys: catalogCols.map((item) => item.key),
    fixedKeys: ['case'],
    availableKeys: catalogCols.map((item) => item.key),
  };
  if (single) {
    checkConfigurableColumns({
      renderedKeys: columns.map((col) => col.key),
      ...columnConfig,
    });
  }
  const kit = useTable({ id: `${ID}-cases-table`, columns, rows, rowKey: (name) => name, initialSort: null, resize: false });
  const { tableRef } = kit;
  const head = { ...kit, sort: table };
  const unit = metricUnit(c.exps, c.headline, c.metricCatalog);
  const caseValues = c.exps.flatMap((e) => [...c.model.stats(e, c.headline).cases.values()].flatMap((cs) => [cs.min, cs.max, cs.mean]));
  const threshold = c.exps.map((e) => e.metricsByName.get(c.headline)?.threshold).find((t) => typeof t === 'number') ?? null;
  const [scaleMin, scaleMax] = metricDomain(c.exps, c.headline, caseValues, threshold, unit, c.metricCatalog);
  const embeddedInTab = Boolean(single && colsDialog);
  const cardBody = (
    <>
      <SectionCard id={`${ID}-cases-card`} innerClassName="flex flex-col">
        <ScrollX>
          <table
            ref={tableRef}
            id={`${ID}-cases-table`}
            aria-label={embeddedInTab ? ADK_EXP_CASES : undefined}
            aria-labelledby={embeddedInTab ? undefined : `${ID}-cases-title`}
            {...(single ? tableColumnConfigData(columnConfig) : {})}
            {...tableLayout(kit.widths)}
          >
            <ColGroup columns={kit.widths} />
            <TableHead id={`${ID}-cases-table`} table={head} />
            <tbody>
              {kit.rows.map((name, i) => (
                <CaseRow
                  key={name}
                  c={c}
                  name={name}
                  input={inputs.get(name)}
                  scaleMin={scaleMin}
                  scaleMax={scaleMax}
                  unit={unit}
                  visibleSingleCols={activeSingleCols}
                  divider={i < kit.rows.length - 1}
                />
              ))}
            </tbody>
          </table>
        </ScrollX>
        {/* No case matches: the head stays, so its filter stays in reach; one muted line under it (rule 4). */}
        {rows.length === 0 && (
          <p id={`${ID}-cases-none`} className="py-3 body-medium text-ui-on-surface-variant">
            {ADK_EXP_CASES_NONE}
          </p>
        )}
      </SectionCard>
      {single && (
        <PickOrderDialog
          key={dialogSeq}
          id={`${ID}-cases-cols-dialog`}
          open={dialogOpen}
          onClose={closeColsDialog}
          title={ACC_AGENTS_COLS_DIALOG_TITLE}
          lead={ACC_AGENTS_COLS_DIALOG_LEAD}
          listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
          minError={ACC_AGENTS_COLS_DIALOG_MIN}
          catalog={catalogCols}
          shown={dialogShownIds}
          defaults={dialogDefaultIds}
          onSave={saveCols}
          onPreview={(keys) => setColPreview(keys.filter((k): k is SingleCaseOptKey => catalogKeySet.has(k)))}
        />
      )}
    </>
  );
  if (embeddedInTab) {
    return (
      <motion.div id={`${ID}-cases`} variants={cardClass} custom={sectionDelay(2)}>
        {cardBody}
      </motion.div>
    );
  }
  return (
    <TableSection
      id={`${ID}-cases`}
      title={ADK_EXP_CASES}
      count={rows.length}
      actions={
        single ? (
          <HeaderIconButton
            id={`${ID}-cases-edit-cols`}
            icon="edit"
            label={ACC_AGENTS_COLS_EDIT}
            aria-haspopup="dialog"
            onClick={openColsDialog}
          />
        ) : undefined
      }
      delay={sectionDelay(2)}
    >
      {cardBody}
    </TableSection>
  );
};

// ── The configuration that differs ─────────────────────────────────────────

export const codeRevisionText = (code: EvalRun['code']): string | null => {
  if (!code.commit) return null;
  const at = code.branch ? fill(ADK_EXP_FACT_REVISION_ON, { commit: code.commit.slice(0, 7), branch: code.branch }) : code.commit.slice(0, 7);
  return code.dirty ? fill(ADK_EXP_FACT_REVISION_DIRTY, { revision: at }) : at;
};

const LIST_SETTING_KEYS = new Set(['tools', 'sub_agents', 'capabilities', 'skills', 'mcp_servers', 'changed_files', 'env names']);
const SKIP_DYNAMIC_CONFIG_KEYS = new Set(['name', 'model_name', 'configured_model', 'definition_version', 'definition_scope']);
const SAFE_DYNAMIC_CONFIG_KEYS = new Set([
  'env',
  'env names',
  'instructions',
  'extra_instructions',
  'model',
  'model_name',
  'configured_model',
  'tools',
  'sub_agents',
  'mcp_servers',
  'capabilities',
  'skills',
]);
const SECRET_CONFIG_KEY_RE =
  /(?:^|[_.-])(secret|secrets|password|passwd|pwd|api[_-]?keys?|access[_-]?keys?|private[_-]?keys?|secret[_-]?keys?|client[_-]?secrets?|auth[_-]?tokens?|access[_-]?tokens?|refresh[_-]?tokens?|id[_-]?tokens?|bearer[_-]?tokens?|session[_-]?tokens?|credential|credentials|authorization|cookie|cookies|bearer)(?:$|[_.-])/i;
const LONG_TEXT_THRESHOLD = 100;
const MAX_SERIALIZED_CONFIG_LENGTH = 4000;

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isPrimitiveScalar(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
}

function isSecretConfigKey(rawKey: string): boolean {
  if (SAFE_DYNAMIC_CONFIG_KEYS.has(rawKey)) return false;
  const leaf = rawKey.includes('.') ? rawKey.slice(rawKey.lastIndexOf('.') + 1) : rawKey;
  if (SAFE_DYNAMIC_CONFIG_KEYS.has(leaf)) return false;
  if (/^token$/i.test(leaf)) return true;
  const normalized = rawKey
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2');
  return SECRET_CONFIG_KEY_RE.test(normalized);
}

function capSerializedConfig(raw: string): string {
  return raw.length > MAX_SERIALIZED_CONFIG_LENGTH ? `${raw.slice(0, MAX_SERIALIZED_CONFIG_LENGTH - 1)}…` : raw;
}

function redactConfigValue(v: unknown, seen = new WeakSet<object>()): unknown {
  if (v === null || v === undefined || isPrimitiveScalar(v)) return v;
  if (Array.isArray(v)) {
    if (seen.has(v)) return undefined;
    seen.add(v);
    const out = v.map((item) => redactConfigValue(item, seen));
    seen.delete(v);
    return out;
  }
  if (isPlainRecord(v)) {
    if (seen.has(v)) return undefined;
    seen.add(v);
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(v)) {
      if (child === undefined) continue;
      if (isSecretConfigKey(k) && child !== null && child !== '') {
        out[k] = ADK_EXP_CFG_REDACTED;
      } else {
        out[k] = redactConfigValue(child, seen);
      }
    }
    seen.delete(v);
    return out;
  }
  return v;
}

function toStringList(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const items = v
    .map((item) => {
      if (typeof item === 'string') return item;
      if (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) return String(item);
      if (item && typeof item === 'object') return capSerializedConfig(JSON.stringify(redactConfigValue(item)));
      return '';
    })
    .filter((s) => s.length > 0);
  return items.length ? items : null;
}

function humanizeSegment(seg: string): string {
  const words = seg
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!words) return seg;
  return words[0]!.toUpperCase() + words.slice(1);
}

const SETTING_LABELS: Record<string, string> = {
  agent: ADK_EXP_SETTING_AGENT,
  framework: ADK_EXP_CFG_FRAMEWORK,
  model: ADK_EXP_SETTING_MODEL,
  configured_model: ADK_EXP_SETTING_CONFIGURED_MODEL,
  instructions: ADK_EXP_SETTING_INSTRUCTIONS,
  extra_instructions: ADK_EXP_SETTING_INSTRUCTIONS,
  tools: ADK_EXP_SETTING_TOOLS,
  sub_agents: ADK_EXP_SETTING_SUB_AGENTS,
  mcp_servers: ADK_EXP_SETTING_MCP_SERVERS,
  'env names': ADK_EXP_SETTING_ENV,
  revision: ADK_EXP_SETTING_REVISION,
  changed_files: ADK_EXP_SETTING_CHANGED_FILES,
};

export function settingLabel(key: string): string {
  if (key in SETTING_LABELS) return SETTING_LABELS[key]!;
  if (key.startsWith('instructions.')) return fill(ADK_EXP_SETTING_INSTRUCTIONS_AGENT, { agent: key.slice('instructions.'.length) });
  if (key.startsWith('settings.')) return key.slice('settings.'.length);
  if (key.startsWith('kwargs.')) return key.slice('kwargs.'.length);
  const dot = key.indexOf('.');
  if (dot > 0) {
    const group = key.slice(0, dot);
    const sub = key.slice(dot + 1);
    return `${humanizeSegment(group)}: ${sub.replace(/[_-]+/g, ' ')}`;
  }
  return humanizeSegment(key);
}

interface ExtractedConfig {
  values: Map<string, string | null>;
  lists: Map<string, string[]>;
  longKeys: Set<string>;
  groups: { id: string; title: string; keys: string[]; childLabels?: Map<string, string> }[];
}

function isLongText(key: string, text: string): boolean {
  return key === 'instructions' || key === 'extra_instructions' || key.startsWith('instructions.') || text.includes('\n') || text.length > LONG_TEXT_THRESHOLD;
}

const configEntriesCache = new WeakMap<EvalRun, ExtractedConfig>();

/** Extract both flat key-value settings (for diffing) and shape-grouped sections (for flexible single-run display). */
function computeConfigEntries(e: EvalRun): ExtractedConfig {
  const config = e.config;
  const values = new Map<string, string | null>([['agent', config.name]]);
  const lists = new Map<string, string[]>();
  const longKeys = new Set<string>();
  const agentKeys: string[] = ['agent'];

  if (e.agent.framework && e.agent.framework !== config.name) {
    values.set('framework', e.agent.framework);
    agentKeys.push('framework');
  }
  if (config.configured_model) {
    values.set('configured_model', config.configured_model);
    agentKeys.push('configured_model');
  }
  values.set('model', config.model_name ?? null);
  if (config.model_name) agentKeys.push('model');

  const runtimeKeys: string[] = [];
  const instructionKeys: string[] = [];
  const dynamicGroups = new Map<string, { title: string; keys: string[]; childLabels: Map<string, string> }>();

  const pushDynamicValue = (
    key: string,
    val: unknown,
    targetList: string[],
    childLabels?: Map<string, string>,
    rawChildKey?: string,
  ) => {
    if (val === null || val === undefined) return;
    if (isSecretConfigKey(key)) {
      if (val === '') return;
      if (Array.isArray(val) && val.length === 0) return;
      if (isPlainRecord(val) && Object.keys(val).length === 0) return;
      values.set(key, ADK_EXP_CFG_REDACTED);
      targetList.push(key);
      if (childLabels && rawChildKey) childLabels.set(key, humanizeSegment(rawChildKey));
      return;
    }
    if (Array.isArray(val)) {
      const items = toStringList(val);
      if (!items) return;
      lists.set(key, items);
      values.set(key, items.join(', '));
      targetList.push(key);
      if (childLabels && rawChildKey) childLabels.set(key, humanizeSegment(rawChildKey));
      return;
    }
    if (isPrimitiveScalar(val)) {
      const text = String(val);
      if (!text) return;
      values.set(key, text);
      if (typeof val === 'string' && isLongText(key, text)) {
        longKeys.add(key);
        if (targetList === agentKeys) {
          instructionKeys.push(key);
          return;
        }
      }
      targetList.push(key);
      if (childLabels && rawChildKey) childLabels.set(key, humanizeSegment(rawChildKey));
      return;
    }
    if (isPlainRecord(val)) {
      const raw = JSON.stringify(redactConfigValue(val));
      if (!raw || raw === '{}') return;
      const serialized = capSerializedConfig(raw);
      values.set(key, serialized);
      if (serialized.length > LONG_TEXT_THRESHOLD) longKeys.add(key);
      targetList.push(key);
      if (childLabels && rawChildKey) childLabels.set(key, humanizeSegment(rawChildKey));
    }
  };

  for (const [rawKey, rawVal] of Object.entries(config)) {
    if (SKIP_DYNAMIC_CONFIG_KEYS.has(rawKey) || rawVal === null || rawVal === undefined) continue;
    const key = rawKey === 'env' ? 'env names' : rawKey;

    if (isSecretConfigKey(rawKey)) {
      pushDynamicValue(key, rawVal, agentKeys);
      continue;
    }

    if (rawKey === 'instructions' && isPlainRecord(rawVal)) {
      for (const [ag, text] of Object.entries(rawVal)) {
        if (typeof text === 'string' && text.length > 0) {
          const ik = `instructions.${ag}`;
          values.set(ik, text);
          longKeys.add(ik);
          instructionKeys.push(ik);
        }
      }
      continue;
    }

    if (isPlainRecord(rawVal)) {
      const entries = Object.entries(rawVal).filter(([, v]) => v !== null && v !== undefined && v !== '');
      if (entries.length === 0) continue;
      if (rawKey === 'settings' || rawKey === 'kwargs') {
        for (const [k, v] of entries) {
          pushDynamicValue(`${rawKey}.${k}`, v, runtimeKeys);
        }
      } else {
        const group = dynamicGroups.get(rawKey) ?? {
          title: humanizeSegment(rawKey),
          keys: [],
          childLabels: new Map<string, string>(),
        };
        for (const [k, v] of entries) {
          pushDynamicValue(`${rawKey}.${k}`, v, group.keys, group.childLabels, k);
        }
        if (group.keys.length > 0) dynamicGroups.set(rawKey, group);
      }
      continue;
    }

    pushDynamicValue(key, rawVal, agentKeys);
  }

  const rev = codeRevisionText(e.code);
  if (rev) {
    values.set('revision', rev);
    agentKeys.push('revision');
  }
  if (e.code.changedFiles?.length) {
    const files = [...e.code.changedFiles];
    lists.set('changed_files', files);
    values.set('changed_files', files.join(', '));
    agentKeys.push('changed_files');
  }

  const groups: ExtractedConfig['groups'] = [
    { id: 'agent', title: ADK_EXP_CFG_GROUP_AGENT_CONFIG, keys: agentKeys },
    ...Array.from(dynamicGroups.entries()).map(([rawKey, g]) => ({
      id: `custom-${rawKey}`,
      title: g.title,
      keys: g.keys,
      childLabels: g.childLabels,
    })),
    { id: 'runtime', title: ADK_EXP_CFG_GROUP_RUNTIME, keys: runtimeKeys },
    { id: 'instructions', title: ADK_EXP_CFG_GROUP_INSTRUCTIONS, keys: instructionKeys },
  ].filter((g) => g.keys.length > 0);

  return { values, lists, longKeys, groups };
}

function extractConfigEntries(e: EvalRun): ExtractedConfig {
  const cached = configEntriesCache.get(e);
  if (cached) return cached;
  const extracted = computeConfigEntries(e);
  configEntriesCache.set(e, extracted);
  return extracted;
}

export const isListSettingKey = (key: string, runs?: readonly EvalRun[]) =>
  LIST_SETTING_KEYS.has(key) || (runs ? runs.some((r) => extractConfigEntries(r).lists.has(key)) : false);

export const isLongTextSettingKey = (key: string, runs?: readonly EvalRun[]) =>
  key === 'instructions' ||
  key === 'extra_instructions' ||
  key.startsWith('instructions.') ||
  (runs ? runs.some((r) => extractConfigEntries(r).longKeys.has(key)) : false);

export function listValuesOf(e: EvalRun, key: string): string[] {
  return extractConfigEntries(e).lists.get(key) ?? [];
}

/** The settings a candidate can differ in, key to value; env shows names only. Hashes stay in metadata Facts. */
function settingsOf(e: EvalRun): Map<string, string | null> {
  return extractConfigEntries(e).values;
}

function definitionScopeKey(config: CandidateConfig): string | null {
  const scope = config.definition_scope;
  const sources = scope?.sources;
  if (!Array.isArray(sources) || sources.length === 0) return null;
  const sortedSources = [...new Set(sources)].sort().join(',');
  const agentDir = scope?.agent_directory?.trim() ?? '';
  return `${sortedSources}|${agentDir}`;
}

/** True when all runs' `definition_version` hashes share one scope (or none record a scope yet). */
function definitionScopesComparable(exps: readonly EvalRun[]): boolean {
  if (exps.length <= 1) return true;
  const scopeKeys = exps.map((e) => definitionScopeKey(e.config));
  if (scopeKeys.every((k) => k === null)) return true;
  if (scopeKeys.some((k) => k === null)) return false;
  return new Set(scopeKeys).size === 1;
}

export function opaqueDefinitionSummary(exps: readonly EvalRun[]): string {
  const scopes = exps.map((e) => e.config.definition_scope).filter((s): s is NonNullable<typeof s> => Boolean(s?.agent_directory));
  const target = scopes[scopes.length - 1] ?? scopes[0];
  if (target?.agent_directory) {
    if (typeof target.file_count === 'number' && target.file_count >= 0) {
      return adkExpConfigOpaqueDirFiles(target.agent_directory, target.file_count);
    }
    return fill(ADK_EXP_CONFIG_OPAQUE_DIR, { dir: target.agent_directory });
  }
  return ADK_EXP_CONFIG_OPAQUE_GENERIC;
}

/** Per-run candidate settings and the keys that differ; flags opaque hash-only differences separately without leading with hashes. */
export function configDiffOf(exps: readonly EvalRun[]) {
  const settings = exps.map((e) => settingsOf(e));
  const keys = [...new Set(settings.flatMap((s) => [...s.keys()]))];
  const definitionIncomparable = exps.length > 1 && !definitionScopesComparable(exps) && exps.some((e) => Boolean(e.config.definition_version));
  const changed = keys.filter((k) => {
    const vals = settings.map((s) => s.get(k) ?? null);
    // Compare observed `model` with observed `model` and `configured_model` with `configured_model`: an unrecorded
    // value on one side (e.g. an all-crash run or a legacy bundle) is unknown, not a change to "not set".
    if (k === 'model' || k === 'configured_model') {
      const known = vals.filter((v): v is string => Boolean(v));
      return new Set(known).size > 1;
    }
    return new Set(vals).size > 1;
  });
  const configuredModelMixed =
    exps.length > 1 && exps.some((e) => Boolean(e.config.configured_model)) && exps.some((e) => !e.config.configured_model);
  const defVersions = exps.map((e) => e.config.definition_version ?? null);
  const explicitFps = exps.map((e) => (e.candidate.fingerprint && e.candidate.fingerprint !== e.runId ? e.candidate.fingerprint : null));
  const hasDefVersionDiff = defVersions.some(Boolean) && new Set(defVersions).size > 1;
  const hasExplicitFpDiff = explicitFps.every((fp): fp is string => Boolean(fp)) && new Set(explicitFps).size > 1;
  const opaqueDefinitionChanged =
    changed.length === 0 &&
    !definitionIncomparable &&
    !configuredModelMixed &&
    exps.length > 1 &&
    (hasDefVersionDiff || hasExplicitFpDiff);
  return { settings, keys, changed, definitionIncomparable, opaqueDefinitionChanged };
}

const ConfigChipList: React.FC<{ items: readonly string[] }> = ({ items }) => (
  <ul className="flex flex-wrap gap-1.5">
    {items.map((item) => (
      <li
        key={item}
        className="inline-flex max-w-full items-center rounded-full bg-ui-surface-dim px-2.5 py-0.5 body-small text-ui-on-surface"
        style={EVAL_CODE_STYLE}
      >
        <span className="truncate">{item}</span>
      </li>
    ))}
  </ul>
);

const SingleRunConfiguration: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const exp = baseOf(c);
  const { values, lists, longKeys, groups } = extractConfigEntries(exp);
  const datasetCases = caseCountOf(exp) ?? exp.dataset.caseCount ?? null;
  const trialsPerCase = exp.inference.trialsPerCase ?? trialsPerCaseOf(exp);
  const runnerText = exp.engineVersion ? `${sourceLabel(exp.source)} ${exp.engineVersion}` : sourceLabel(exp.source);

  return (
    <div id={`${ID}-config`} className="flex flex-col gap-6">
      <SectionHeader id={`${ID}-config-evaluation`} title={ADK_EXP_EVALUATION_SECTION}>
        <SectionCard id={`${ID}-config-evaluation-card`}>
          <FactList id={`${ID}-config-evaluation-facts`} layout="vertical" divided labelWidth="auto">
            <Fact label={ADK_EXP_CFG_RUNNER}>{runnerText}</Fact>
            <Fact label={ACC_PAGE_ABOUT_DATASET}>
              <span className="inline-flex flex-wrap items-baseline gap-2">
                <span>{c.group.datasetName}</span>
                {exp.dataset.version && <DatasetVersionText version={exp.dataset.version} />}
                {datasetCases !== null && datasetCases > 0 && (
                  <span className="text-ui-on-surface-variant">{adkExpCfgCasesCount(datasetCases)}</span>
                )}
              </span>
            </Fact>
            {typeof trialsPerCase === 'number' && trialsPerCase > 0 && (
              <Fact label={ADK_EXP_CFG_TRIALS_PER_CASE}>{String(trialsPerCase)}</Fact>
            )}
            {exp.batchId && <Fact label={ADK_EXP_COL_BATCH}>{exp.batchId}</Fact>}
            {exp.scoringMode && <Fact label={ADK_EXP_CFG_SCORING}>{exp.scoringMode}</Fact>}
            <Fact label={ADK_EXP_CFG_RUN_ID}>
              <span className="break-words" style={EVAL_CODE_STYLE}>
                {exp.runId}
              </span>
            </Fact>
          </FactList>
        </SectionCard>
      </SectionHeader>

      {exp.metrics.length > 0 && (
        <SectionHeader id={`${ID}-config-metrics`} title={ADK_EXP_PANE_METRICS}>
          <SectionCard id={`${ID}-config-metrics-card`}>
            <FactList id={`${ID}-config-metrics-facts`} layout="vertical" divided labelWidth="auto">
              {exp.metrics.map((m) => {
                const unit = metricUnit([exp], m.name, c.metricCatalog);
                const scale = metricScale([exp], m.name, c.metricCatalog);
                const cat = metricCatalogEntry(c.metricCatalog, m.name);
                const parts = [
                  typeof m.threshold === 'number'
                    ? fill(ADK_EXP_MATRIX_PASS_BAR, { bar: formatEvalMetricValue(m.threshold, unit, scale) })
                    : null,
                  scale && (Math.abs(scale[0]) > 1e-9 || Math.abs(scale[1] - 1) > 1e-9)
                    ? fill(ACC_EVAL_METRIC_SCALE_LINE, { min: scale[0], max: scale[1] })
                    : null,
                  unit ? fill(ADK_EXP_CFG_METRIC_UNIT, { unit }) : null,
                  metricKindText(m, cat),
                ].filter((p): p is string => Boolean(p));
                return (
                  <Fact key={m.name} label={m.name}>
                    {parts.length ? parts.join(', ') : ADK_EXP_CFG_METRIC_RECORDED}
                  </Fact>
                );
              })}
            </FactList>
          </SectionCard>
        </SectionHeader>
      )}

      {groups.map((g) => (
        <SectionHeader key={g.id} id={`${ID}-config-${g.id}`} title={g.title}>
          <SectionCard id={`${ID}-config-${g.id}-card`}>
            <FactList id={`${ID}-config-${g.id}-facts`} layout="vertical" divided labelWidth="auto">
              {g.keys.map((k) => {
                const listVals = lists.get(k);
                const val = values.get(k);
                const isLong = longKeys.has(k);
                const label = g.childLabels?.get(k) ?? settingLabel(k);
                return (
                  <Fact key={k} label={label} fullWidth={Boolean(isLong || (listVals && listVals.length > 0))}>
                    {listVals && listVals.length > 0 ? (
                      <ConfigChipList items={listVals} />
                    ) : isLong ? (
                      <div className="whitespace-pre-wrap break-words body-medium text-ui-on-surface" style={EVAL_CODE_STYLE}>
                        {val ?? ADK_EXP_NOT_SET}
                      </div>
                    ) : (
                      <span className="break-words" style={EVAL_CODE_STYLE}>
                        {val ?? ADK_EXP_NOT_SET}
                      </span>
                    )}
                  </Fact>
                );
              })}
            </FactList>
          </SectionCard>
        </SectionHeader>
      ))}
    </div>
  );
};

const CompareConfigDiffTable: React.FC<{ c: ResultsContext }> = ({ c }) => {
  const { settings, keys, changed, definitionIncomparable, opaqueDefinitionChanged } = configDiffOf(c.exps);
  const shown = changed;
  const value = (v: string | null | undefined) => v ?? ADK_EXP_NOT_SET;
  // The kit draws the table: 48px rows and hairlines only between two rows, none under the last. No sort
  // and no resize edge, as before.
  const columns: TableColumn<string>[] = [
    { key: 'setting', label: ADK_EXP_CONFIG_SETTING },
    ...c.exps.map((e) => ({ key: e.runId, label: <ExpHead c={c} exp={e} />, name: runName(e), wrap: true })),
  ];
  const kit = useTable({ id: `${ID}-config-table`, columns, rows: shown, rowKey: (k) => k, initialSort: null, resize: false });
  const { tableRef } = kit;
  return (
    <Section
      id={`${ID}-config`}
      title={ADK_EXP_CONFIG}
      end={
        <span className="body-small text-ui-on-surface-variant">
          {fill(ADK_EXP_CONFIG_CAPTION, { changed: changed.length, same: keys.length - changed.length })}
        </span>
      }
      collapsible
      defaultOpen={false}
      delay={sectionDelay(3)}
    >
      <SectionCard id={`${ID}-config-card`}>
        {shown.length === 0 ? (
          <p
            id={
              definitionIncomparable
                ? `${ID}-config-def-incomparable`
                : opaqueDefinitionChanged
                  ? `${ID}-config-def-opaque`
                  : undefined
            }
            className="body-medium text-ui-on-surface-variant"
          >
            {definitionIncomparable
              ? ADK_EXP_CONFIG_DEF_INCOMPARABLE
              : opaqueDefinitionChanged
                ? opaqueDefinitionSummary(c.exps)
                : ADK_EXP_CONFIG_SAME}
          </p>
        ) : (
          <>
            <ScrollX>
              <table ref={tableRef} id={`${ID}-config-table`} aria-labelledby={`${ID}-config-title`} {...tableLayout(kit.widths)}>
                <ColGroup columns={kit.widths} />
                <TableHead id={`${ID}-config-table`} table={kit} />
                <tbody>
                  {kit.rows.map((k, row) => (
                    <DataTableRow key={k} hoverLayer={false} divider={row < kit.rows.length - 1}>
                      <DataTableCell role="rowheader" className="whitespace-nowrap">
                        {settingLabel(k)}
                      </DataTableCell>
                      {settings.map((s, i) => (
                        <DataTableCell key={c.exps[i].runId}>
                          {i > 0 && (s.get(k) ?? null) === (settings[0].get(k) ?? null) ? ADK_EXP_UNCHANGED : value(s.get(k))}
                        </DataTableCell>
                      ))}
                    </DataTableRow>
                  ))}
                </tbody>
              </table>
            </ScrollX>
            {definitionIncomparable && (
              <p id={`${ID}-config-def-incomparable`} className="pt-3 body-small text-ui-on-surface-variant">
                {ADK_EXP_CONFIG_DEF_INCOMPARABLE}
              </p>
            )}
          </>
        )}
      </SectionCard>
    </Section>
  );
};

export const ResultsConfig: React.FC<{ c: ResultsContext }> = ({ c }) =>
  c.exps.length === 1 ? <SingleRunConfiguration c={c} /> : <CompareConfigDiffTable c={c} />;

