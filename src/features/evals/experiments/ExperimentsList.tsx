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

// The Eval runs list, All runs: the eval gate line when the catalog has one, the route's notes, the saved
// experiments (SavedExperiments.tsx) for the active dataset, the progress chart (ExperimentClimb.tsx) when two or more
// of its runs have a score (and a compact preliminary card before then), then one "Evaluation runs" table for the active dataset (runs compare only over the same
// cases), under its table header ("Evaluation runs", total, search, Edit columns) and showing a page of rows at a time.
// The header's Dataset picker (`datasetName`, defaulting to the most recently active dataset) drives Key metrics, Score
// over time and the table. Search and filters live in the URL, so a view can be shared; every filter is its column's
// header filter: Batch (`batch`, a Harbor job or `--experiment` name; its cell filters in one
// click), Dataset version (`datasetVersion`), Harness, Model and Status pick, and Score, Cost / trial, Tokens / trial
// and Started take a range (`score`, `cost`, `tokens`, `started`, `ExperimentRangeFilters.tsx`). A row opens the run;
// two or more checked open Compare. Substrate Quality's experiments list, natively.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { cn } from '../../../lib/utils.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import type { StatusChange, StatusHover } from '../../../platform/shared/calm/StatusCard.tsx';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { vizTone } from '../../../ui/shared/dataviz/viz.ts';
import { relativeTime } from '../../../platform/core/format.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ADK_CONTENT_DELAY, ErrorState, ScrollX, sectionDelay, type PageLoadingTable } from '../../../platform/shared/PageFrame.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { PickOrderDialog } from '../../../platform/shared/PickOrderDialog.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import { TableStatus } from '../../../sdk/patterns/table/Table.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { KeyMetricsSection, KeyMetricsSkeleton, type KeyMetricsEntry } from '../../metrics/KeyMetricsSection.tsx';
import { useKeyMetricList } from '../../../platform/shared/keyMetricsStore.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { evalRunsKeyMetricsStore } from '../runs/runsView.ts';
import { DeltaText, ROW_CHECKBOX_WIDTH, ROW_CLASS, RowCheckbox, RunName, pickableFilter, singlePickFilter, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { SelectionRow } from '../../../ui/shared/table/SelectionRow.tsx';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { queryTableBodyRows } from '../../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../../sdk/react/InlineExpandMotion.tsx';
import {
  checkConfigurableColumns,
  tableColumnConfigData,
  type TableColumnConfig,
} from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import type { useEvalSelection } from '../../../platform/evals/EvalBits.tsx';
import { DASH, DatasetVersionText, RunStatus, duration, errorRateOf, errorsText, judgeErrorsOf, matchesRunStatusFilter, metricTooltipLines, metricTooltipText, money, percent, runDisplayStatusOf, runStatusSortRank, shortDatasetVersion, totalErrorsOf } from './ExperimentBits.tsx';
import { runJobId, type AgentEvals, type EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { evalMetricDisplay, formatEvalMetricDelta, headlineOf, isBestEligible, isEvalMetricDeltaSignificant, metricDirection, metricScale, metricUnit, needsTrials, previousRun, rankByHeadline, runDisplayName, runLabelledName, runName, varyingRunLabelsOf, type DatasetGroup, type EvalRunModel, type MetricCatalogEntry, type MetricDirection, type RunStats } from '../../../platform/evals/experimentStats.ts';
import { SavedExperimentsSection } from './SavedExperiments.tsx';
import type { SavedExperiment } from './savedExperiments.ts';
import { sharedDatasetVersion } from './SaveExperimentDialog.tsx';
import { experimentFacts, formatDates, formatRange, matchesRanges, rangeFiltersFromParams, type Range, type RangeFilters } from './experimentFilters.ts';
import { daysHeadFilter, rangeHeadFilter } from './ExperimentRangeFilters.tsx';
import { CLIMB_MIN_RUNS, multiClimbOf, scoredRunCountOf } from './experimentClimb.ts';
import { ExperimentClimb, ExperimentClimbPreliminary } from './ExperimentClimb.tsx';
import {
  ACC_NAV_SEARCH,
  ADK_EVAL_CLEAR_SELECTION,
  ADK_EVAL_RUNS_NO_CHANGE,
  ADK_EVAL_SELECTED,
  ADK_EXP_BEHIND_BEST_HELP,
  ADK_EXP_BEST,
  ADK_EXP_COL_CANDIDATE,
  ADK_EXP_COL_COST,
  ADK_EXP_COL_ERRORS,
  ADK_EXP_COL_EXPERIMENT,
  ADK_EXP_COL_EXPERIMENTS,
  ADK_EXP_COL_SCORE,
  ADK_EXP_COL_STARTED,
  ADK_EXP_FACT_LABELS,
  ADK_EXP_FILTER_TOKENS,
  ADK_EXP_LABEL_PAIR,
  ADK_EXP_COL_TIME,
  ADK_EXP_COL_TRIALS,
  ADK_EXP_COL_VS_BEST,
  ADK_EXP_COMPARE,
  ADK_EXP_COMPARE_FILTERED,
  ADK_EXP_COMPARE_NEED_TWO,
  ADK_EXP_COMPARE_RUNNING,
  ADK_EXP_COMPARE_SAME_DATASET,
  ADK_EXP_COMPARE_SAME_VERSION,
  ADK_EXP_EXPERIMENT_OPEN,
  ADK_EXP_FILTER_CLEAR,
  ADK_EXP_FILTER_HARNESS,
  ADK_EXP_FILTER_MODEL,
  ADK_EXP_FILTER_NONE,
  ADK_EXP_FILTER_STATUS,
  ADK_EXP_SEARCH,
  ADK_EXP_SHOW_MORE,
  ADK_EXP_STATUS_ERRORED,
  ADK_EXP_STATUS_ERRORS,
  ADK_EXP_STATUS_FINISHED,
  ADK_EXP_STATUS_RUNNING,
  ADK_EXP_STATUS_STOPPED,
  ADK_EXP_VERDICT_FAIL,
  ADK_EXP_VERDICT_INCONCLUSIVE,
  ADK_EXP_VERDICT_PASS,
  ADK_PAGE_LOADING,
  adkExpClimbCount,
} from '../../../copy.ts';
import {
  ACC_EVAL_KM_BASELINE_ROW,
  ACC_EVAL_KM_CHANGE_DOWN,
  ACC_EVAL_KM_CHANGE_FLAT,
  ACC_EVAL_KM_CHANGE_UP,
  ACC_EVAL_KM_CHECKS_DETAIL,
  ACC_EVAL_KM_CHECKS_PASSING,
  ACC_EVAL_KM_COST,
  ACC_EVAL_KM_DATASET_ROW,
  ACC_EVAL_KM_DURATION,
  ACC_EVAL_KM_ERRORS,
  ACC_EVAL_KM_NOT_MEASURED,
  ACC_EVAL_KM_NOTE_LATEST,
  ACC_EVAL_KM_RUN_ROW,
  ACC_EVAL_KM_SCORE,
  ACC_EVAL_KM_TITLE,
  ACC_EVAL_KM_VS_BASELINE,
  accEvalChecksPassingValue,
  adkExpStatusFailHidden,
  ACC_EVAL_START_BODY,
  ACC_EVAL_START_CMD_RUN,
  ACC_EVAL_START_TITLE,
  ADK_EXP_ADD_TO_ACTION,
  ADK_EXP_ADD_TO_NEED_VERSION,
  ADK_EXP_ADD_TO_NO_MATCH,
  ADK_EXP_CLIMB_FILTERED_PRELIMINARY,
  ADK_EXP_CLIMB_NO_SCORED,
  ADK_EXP_CLIMB_ONE_RUN,
  ADK_EXP_RUNS_TITLE,
  ADK_EXP_BATCH_OPEN,
  ADK_EXP_COL_BATCH,
  ADK_EXP_COL_HEADLINE_META,
  ADK_EXP_COL_METRIC_META,
  ADK_EXP_COL_VERSION,
  ADK_EXP_NOT_SCORED_ON,
  ADK_SAVED_LOAD_FAILED,
} from '../../../copy/eval.ts';
import {
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_AGENTS_COLS_EDIT,
  ACC_KM_DIALOG_LEAD_AGENT,
} from '../../../copy.ts';
import { SDK_TABLE_SELECT_COLUMN } from '../../../copy/sdkTable.ts';

export const EXP_ID = 'adk-eval-exp';
/** Rows a dataset table shows before "Show more". */
const EXP_PAGE = 25;

/** Built-in optional columns of the Evaluation runs table (Candidate leads every row and stays fixed). */
type BuiltinEvalRunColumnKey =
  | 'run'
  | 'batch'
  | 'saved-exp'
  | 'version'
  | 'run-harness'
  | 'model'
  | 'labels'
  | 'status'
  | 'score'
  | 'vs-best'
  | 'errors'
  | 'cost'
  | 'tokens'
  | 'time'
  | 'trials'
  | 'started';

/** An extra eval metric column (`metric:<name>`) selectable in Columns alongside run fields. */
type MetricEvalRunColumnKey = `metric:${string}`;

/** Optional columns of the Evaluation runs table (built-in run fields plus any eval metric). */
type EvalRunColumnKey = BuiltinEvalRunColumnKey | MetricEvalRunColumnKey;

const METRIC_COL_PREFIX = 'metric:';
const metricColumnKey = (name: string): MetricEvalRunColumnKey => `${METRIC_COL_PREFIX}${name}`;
const metricColumnName = (key: EvalRunColumnKey): string | null =>
  key.startsWith(METRIC_COL_PREFIX) ? key.slice(METRIC_COL_PREFIX.length) : null;

const EVAL_RUN_COLUMNS_KEY = 'acc.evalRuns.cols';

const ALL_EVAL_RUN_COLUMNS: readonly BuiltinEvalRunColumnKey[] = [
  'run',
  'batch',
  'saved-exp',
  'version',
  'run-harness',
  'model',
  'labels',
  'status',
  'score',
  'vs-best',
  'errors',
  'cost',
  'tokens',
  'time',
  'trials',
  'started',
];

/** Default metadata and run columns before/after dataset metrics: conditional metadata, Status, metrics, Cost / trial, Started. */
const DEFAULT_EVAL_RUN_COLUMNS: readonly BuiltinEvalRunColumnKey[] = [
  'batch',
  'version',
  'run-harness',
  'model',
  'status',
  'errors',
  'cost',
  'started',
];

/** Order a dataset's metrics so an explicit headline comes first, then metrics failing their gate on the latest run, then remaining metrics scored by the latest run, then older metrics by recency and coverage. */
function prioritizeCriteriaForLatestRun(
  criteria: readonly string[],
  runs: readonly EvalRun[],
  latest: EvalRun | null,
  stats: EvalRunModel['stats'],
  explicitHeadline: string | null,
  metricCatalog?: readonly MetricCatalogEntry[],
): string[] {
  if (criteria.length <= 1) return [...criteria];
  const scoredByLatest = new Set<string>();
  const failingOnLatest = new Set<string>();
  const lastScoredAt = new Map<string, number>();
  const scoredCount = new Map<string, number>();
  for (const m of criteria) {
    const latestScore = latest ? stats(latest, m).score : null;
    if (typeof latestScore === 'number') {
      scoredByLatest.add(m);
      const info = latest?.metricsByName.get(m);
      if (typeof info?.threshold === 'number') {
        const dir = metricDirection(runs, m, metricCatalog);
        if (dir === 'lower' ? latestScore > info.threshold + 1e-12 : latestScore < info.threshold - 1e-12) {
          failingOnLatest.add(m);
        }
      } else if (typeof info?.passRate === 'number' && info.passRate < 1 - 1e-12) {
        failingOnLatest.add(m);
      }
    }
    let latestMs = -Infinity;
    let count = 0;
    for (const r of runs) {
      if (typeof stats(r, m).score === 'number') {
        count += 1;
        if (Number.isFinite(r.atMs) && r.atMs > latestMs) latestMs = r.atMs;
      }
    }
    lastScoredAt.set(m, latestMs);
    scoredCount.set(m, count);
  }
  const index = new Map(criteria.map((m, i) => [m, i]));
  const explicit = explicitHeadline && criteria.includes(explicitHeadline) ? explicitHeadline : null;
  return [...criteria].sort((a, b) => {
    if (a === explicit) return -1;
    if (b === explicit) return 1;
    const aFail = failingOnLatest.has(a);
    const bFail = failingOnLatest.has(b);
    if (aFail !== bFail) return aFail ? -1 : 1;
    if (aFail && bFail) return (index.get(a) ?? 0) - (index.get(b) ?? 0);
    const aLatest = scoredByLatest.has(a);
    const bLatest = scoredByLatest.has(b);
    if (aLatest !== bLatest) return aLatest ? -1 : 1;
    if (aLatest && bLatest) return (index.get(a) ?? 0) - (index.get(b) ?? 0);
    const aTime = lastScoredAt.get(a) ?? -Infinity;
    const bTime = lastScoredAt.get(b) ?? -Infinity;
    if (aTime !== bTime) return bTime - aTime;
    const aCnt = scoredCount.get(a) ?? 0;
    const bCnt = scoredCount.get(b) ?? 0;
    if (aCnt !== bCnt) return bCnt - aCnt;
    return (index.get(a) ?? 0) - (index.get(b) ?? 0);
  });
}

/** Default columns for one dataset's runs (computed before filters so columns stay stable while filtering). */
function defaultEvalRunColumnsFor(
  all: readonly EvalRun[],
  criteria: readonly string[],
  headline: string,
  stats: EvalRunModel['stats'],
): EvalRunColumnKey[] {
  const hasBatch = all.some((e) => e.batchId !== null);
  const versionVaries = new Set(all.map((e) => e.dataset.version ?? '')).size > 1;
  const harnessVaries = new Set(all.map((e) => e.candidate.harness || '')).size > 1;
  const modelVaries = new Set(all.map((e) => e.candidate.model || '').filter(Boolean)).size > 1;
  const hasErrors = all.some((e) => totalErrorsOf(stats(e, headline).counts, e) > 0);
  const metricCols: EvalRunColumnKey[] = criteria.length ? criteria.slice(0, 3).map(metricColumnKey) : ['score'];
  const out: EvalRunColumnKey[] = [];
  if (hasBatch) out.push('batch');
  if (versionVaries) out.push('version');
  if (harnessVaries) out.push('run-harness');
  if (modelVaries) out.push('model');
  out.push('status', ...metricCols);
  if (hasErrors) out.push('errors');
  out.push('cost', 'started');
  return out;
}

/**
 * The one dataset the Evaluations page scopes to: explicit `datasetName` when it exists on this agent, else the
 * dataset holding a `savedExp`, `batch` or `datasetVersion` filter from the URL (e.g. a shared or legacy link),
 * else the most recently active dataset (`model.datasets[0]`). Null when the agent has no runs.
 */
export function activeDatasetOf(
  model: EvalRunModel,
  filters: Pick<ExperimentFilters, 'dataset' | 'savedExp' | 'batch' | 'version'>,
  saved: readonly SavedExperiment[] = [],
): string | null {
  if (!model.datasets.length) return null;
  if (filters.dataset !== 'all' && model.datasets.some((g) => g.dataset === filters.dataset)) {
    return filters.dataset;
  }
  if (filters.savedExp !== 'all') {
    const match = saved.find((s) => s.id === filters.savedExp);
    if (match) {
      if (model.datasets.some((g) => g.dataset === match.dataset)) return match.dataset;
      const byRun = model.datasets.find((g) => g.runs.some((e) => match.runs.some((r) => r.runId === e.runId)));
      if (byRun) return byRun.dataset;
    }
  }
  if (filters.batch !== 'all') {
    const byBatch = model.datasets.find((g) => g.runs.some((e) => e.batchId === filters.batch));
    if (byBatch) return byBatch.dataset;
  }
  if (filters.version !== 'all') {
    const byVersion = model.datasets.find((g) => g.runs.some((e) => e.dataset.version === filters.version));
    if (byVersion) return byVersion.dataset;
  }
  return model.datasets[0].dataset;
}

const EVAL_COL_LABEL: Readonly<Record<BuiltinEvalRunColumnKey, string>> = {
  run: ADK_EXP_COL_EXPERIMENT,
  batch: ADK_EXP_COL_BATCH,
  'saved-exp': ADK_EXP_COL_EXPERIMENTS,
  version: ADK_EXP_COL_VERSION,
  'run-harness': ADK_EXP_FILTER_HARNESS,
  model: ADK_EXP_FILTER_MODEL,
  labels: ADK_EXP_FACT_LABELS,
  status: ADK_EXP_FILTER_STATUS,
  score: ADK_EXP_COL_SCORE,
  'vs-best': ADK_EXP_COL_VS_BEST,
  errors: ADK_EXP_COL_ERRORS,
  cost: ADK_EXP_COL_COST,
  tokens: ADK_EXP_FILTER_TOKENS,
  time: ADK_EXP_COL_TIME,
  trials: ADK_EXP_COL_TRIALS,
  started: ADK_EXP_COL_STARTED,
};

const isEvalRunColumnKey = (k: unknown): k is EvalRunColumnKey =>
  typeof k === 'string' && ((ALL_EVAL_RUN_COLUMNS as readonly string[]).includes(k) || (k.startsWith(METRIC_COL_PREFIX) && k.length > METRIC_COL_PREFIX.length));

const evalRunColumnsKey = (app: string, dataset: string | null) =>
  dataset ? `${EVAL_RUN_COLUMNS_KEY}:${app}:${dataset}` : EVAL_RUN_COLUMNS_KEY;

const readEvalRunColumns = (prefKey: string = EVAL_RUN_COLUMNS_KEY): EvalRunColumnKey[] | null => {
  try {
    const raw = readPref(prefKey) ?? (prefKey !== EVAL_RUN_COLUMNS_KEY ? readPref(EVAL_RUN_COLUMNS_KEY) : null);
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(parsed)) return null;
    const keys = parsed.filter(isEvalRunColumnKey);
    return keys.length > 0 ? [...new Set(keys)] : null;
  } catch {
    return null;
  }
};

/** The optional columns every dataset's runs show by default while loading; metric columns wait for the dataset criteria. */
const ALWAYS_SHOWN_EVAL_RUN_COLUMNS: readonly BuiltinEvalRunColumnKey[] = DEFAULT_EVAL_RUN_COLUMNS.filter((k) => k === 'status' || k === 'cost' || k === 'started');
/** The runs table's figure columns (`numeric` in `columnOf`): their heads and bones end-aligned. */
const NUMERIC_EVAL_RUN_COLUMNS: ReadonlySet<EvalRunColumnKey> = new Set<EvalRunColumnKey>(['score', 'errors', 'cost', 'tokens', 'time', 'trials']);

const isNumericEvalRunColumn = (key: EvalRunColumnKey): boolean =>
  NUMERIC_EVAL_RUN_COLUMNS.has(key) || metricColumnName(key) !== null;

/**
 * The runs table while the runs load: its title and the columns it
 * opens with, the checkbox and Candidate first, then the person's picked columns, else the defaults every dataset shows
 * (Score, Cost / trial, Started; the columns that show only when the runs differ wait for the runs). The score column
 * says Score until the runs name their headline metric.
 */
/** Short of room, names and words narrow before the table scrolls sideways. */
const EVAL_RUNS_TABLE_FIT = { squeeze: true } as const;
const CANDIDATE_COL_FLOOR = 144;

export function evalRunsSkeletonTable(): PageLoadingTable {
  const keys = readEvalRunColumns() ?? ALWAYS_SHOWN_EVAL_RUN_COLUMNS;
  return {
    title: ADK_EXP_RUNS_TITLE,
    columns: [
      { key: 'select', label: '', name: SDK_TABLE_SELECT_COLUMN, fixed: ROW_CHECKBOX_WIDTH, bone: 'box' },
      { key: 'experiment', label: ADK_EXP_COL_CANDIDATE, fill: true, floor: CANDIDATE_COL_FLOOR },
      ...keys.map((key) => ({ key, label: metricColumnName(key) ?? EVAL_COL_LABEL[key as BuiltinEvalRunColumnKey], numeric: isNumericEvalRunColumn(key) })),
    ],
  };
}

type ExperimentStatus = 'all' | 'pass' | 'fail' | 'inconclusive' | 'errored' | 'running' | 'stopped' | 'finished' | 'errors';

/** The list's search and filters, as the URL holds them (`q`, `datasetName`, `datasetVersion`, `batch`, `savedExp`, `harnessName`, `model`, `status`, and the ranges' `score`, `cost`, `tokens`, `started`). */
export interface ExperimentFilters {
  q: string;
  dataset: string;
  version: string;
  batch: string;
  savedExp: string;
  harness: string;
  model: string;
  status: ExperimentStatus;
  ranges: RangeFilters;
}

const VALID_EXPERIMENT_STATUSES = new Set<string>(['pass', 'fail', 'inconclusive', 'errored', 'running', 'stopped', 'finished', 'errors']);

export const filtersFromParams = (params: URLSearchParams): ExperimentFilters => {
  const status = params.get('status');
  return {
    q: params.get('q') ?? '',
    dataset: params.get('datasetName') ?? 'all',
    version: params.get('datasetVersion') ?? 'all',
    batch: params.get('batch') ?? 'all',
    savedExp: params.get('savedExp') ?? 'all',
    harness: params.get('harnessName') ?? 'all',
    model: params.get('model') ?? 'all',
    status: status && VALID_EXPERIMENT_STATUSES.has(status) ? (status as ExperimentStatus) : 'all',
    ranges: rangeFiltersFromParams(params),
  };
};

/** Whether a run passes the filters; `stats` are its numbers on the headline criterion. */
export function matchesFilters(e: EvalRun, f: ExperimentFilters, stats: RunStats, savedRunIds?: ReadonlySet<string> | null): boolean {
  if (f.dataset !== 'all' && e.dataset.id !== f.dataset) return false;
  if (f.version !== 'all' && (e.dataset.version ?? '') !== f.version) return false;
  if (f.batch !== 'all' && e.batchId !== f.batch) return false;
  if (f.savedExp !== 'all' && savedRunIds && !savedRunIds.has(e.runId)) return false;
  if (f.harness !== 'all' && e.candidate.harness !== f.harness) return false;
  if (f.model !== 'all' && e.candidate.model !== f.model) return false;
  if (!matchesRunStatusFilter(e, f.status, totalErrorsOf(stats.counts, e) > 0)) return false;
  if (!matchesRanges(experimentFacts(e, stats), f.ranges)) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  if ([runDisplayName(e), runName(e), e.runId, runJobId(e), e.candidate.harness, e.candidate.model, e.dataset.id, e.dataset.name, e.batchId ?? ''].some((t) => t.toLowerCase().includes(q))) {
    return true;
  }
  return e.userLabels.some(
    (l) =>
      l.key.toLowerCase().includes(q) ||
      l.value.toLowerCase().includes(q) ||
      `${l.key}: ${l.value}`.toLowerCase().includes(q) ||
      `${l.key}=${l.value}`.toLowerCase().includes(q),
  );
}

const labelsTextOf = (exp: EvalRun) =>
  exp.userLabels.map(({ key, value }) => fill(ADK_EXP_LABEL_PAIR, { key, value })).join(', ');

/** Why Compare is off for these runs, or null when it can open. */
export function compareBlock(picked: EvalRun[]) {
  if (picked.length < 2) return ADK_EXP_COMPARE_NEED_TWO;
  if (picked.some((e) => !e.finished && !e.stopped)) return ADK_EXP_COMPARE_RUNNING;
  if (new Set(picked.map((e) => e.dataset.id)).size > 1) return ADK_EXP_COMPARE_SAME_DATASET;
  const versions = new Set(picked.map((e) => e.dataset.version).filter((v): v is string => Boolean(v)));
  if (versions.size > 1) return ADK_EXP_COMPARE_SAME_VERSION;
  return null;
}

/** Status filter labels matching `RunStatus`. */
const STATUS_WORDS: Record<Exclude<ExperimentStatus, 'all'>, string> = {
  fail: ADK_EXP_VERDICT_FAIL,
  errored: ADK_EXP_STATUS_ERRORED,
  pass: ADK_EXP_VERDICT_PASS,
  inconclusive: ADK_EXP_VERDICT_INCONCLUSIVE,
  finished: ADK_EXP_STATUS_FINISHED,
  running: ADK_EXP_STATUS_RUNNING,
  stopped: ADK_EXP_STATUS_STOPPED,
  errors: ADK_EXP_STATUS_ERRORS,
};

/** One run on one line: every word Body M in ink, optional cells in the picked column order. */
const ExperimentRow: React.FC<{
  exp: EvalRun;
  /** All runs in the dataset group, for metric metadata lookup (unit, scale, direction). */
  all: readonly EvalRun[];
  metricCatalog?: readonly MetricCatalogEntry[];
  model: EvalRunModel;
  headline: string;
  direction: MetricDirection;
  best: number | null;
  varyingLabel?: string | null;
  /** Visible optional columns, in display order. */
  visibleCols: readonly EvalRunColumnKey[];
  /** Saved experiments that pin this run. */
  experiments: readonly SavedExperiment[];
  /** Shows only the runs of this run's batch. */
  onBatch: (batch: string) => void;
  /** Shows only the runs pinned in a saved experiment. */
  onSavedExp: (id: string) => void;
  selected: boolean;
  /** The hairline under the row: on, except the table's last row. */
  divider: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onPrefetch?: () => void;
}> = ({ exp, all, metricCatalog, model, headline, direction, best, varyingLabel, visibleCols, experiments, onBatch, onSavedExp, selected, divider, onToggle, onOpen, onPrefetch }) => {
  const batch = exp.batchId;
  const s = model.stats(exp, headline);
  const tokens = visibleCols.includes('tokens') ? experimentFacts(exp, s).tokens : null;
  const row = useRowOpen(onOpen, onPrefetch);
  const lowerBetter = direction === 'lower';
  const eligible = isBestEligible(exp, s);
  const behind =
    exp.finished && typeof s.score === 'number' && typeof best === 'number' && (lowerBetter ? s.score > best + 1e-12 : s.score < best - 1e-12)
      ? s.score - best
      : null;
  const isBest = eligible && behind === null && typeof s.score === 'number' && typeof best === 'number';
  const started = exp.started ? Date.parse(exp.started) : null;
  const firstExp = experiments[0];
  const metricMissedThreshold = (metricName: string, val: number | null) => {
    const m = exp.metricsByName.get(metricName);
    if (!m || typeof m.threshold !== 'number' || typeof val !== 'number') return false;
    const dir = metricDirection(all, metricName, metricCatalog);
    return dir === 'lower' ? val > m.threshold + 1e-12 : val < m.threshold - 1e-12;
  };
  const metricScoreCell = (key: EvalRunColumnKey, metricName: string, val: number | null) => {
    const notScoredText = fill(ADK_EXP_NOT_SCORED_ON, { metric: metricName });
    const display = val === null ? null : evalMetricDisplay(all, metricName, val, metricCatalog);
    const missed = metricMissedThreshold(metricName, val);
    const tip = display !== null ? metricTooltipText(all, metricName, metricCatalog) : '';
    const figure =
      display === null ? (
        exp.finished ? (
          <Tooltip content={notScoredText}>
            <span aria-label={notScoredText}>{DASH}</span>
          </Tooltip>
        ) : (
          DASH
        )
      ) : (
        <span className={missed ? 'text-ui-error' : undefined}>{display.formatted}</span>
      );
    return (
      <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
        {display !== null && tip ? <Tooltip content={tip}><span>{figure}</span></Tooltip> : figure}
      </DataTableCell>
    );
  };
  const visibleMetricNames = new Set(visibleCols.map(metricColumnName).filter((m): m is string => m !== null));
  const hiddenFailedMetrics =
    runDisplayStatusOf(exp) === 'fail'
      ? exp.metrics
          .filter(
            (m) =>
              !visibleMetricNames.has(m.name) &&
              (metricMissedThreshold(m.name, model.stats(exp, m.name).score) ||
                (typeof m.passRate === 'number' && m.passRate < 1 - 1e-12)),
          )
          .map((m) => m.name)
      : [];
  const cellOf = (key: EvalRunColumnKey): React.ReactNode => {
    const extraMetric = metricColumnName(key);
    if (extraMetric !== null) {
      return metricScoreCell(key, extraMetric, model.stats(exp, extraMetric).score);
    }
    switch (key as BuiltinEvalRunColumnKey) {
      case 'run':
        return (
          <DataTableCell key={key}>
            <TruncatedText text={runJobId(exp)} focusable={false} />
          </DataTableCell>
        );
      case 'batch':
        return (
          <DataTableCell key={key}>
            {batch ? (
              // One click filters to the batch's runs in place (a Harbor job or multi-run sweep).
              <button
                id={`${EXP_ID}-batch-${exp.runId}`}
                type="button"
                className={cn(ACC_TEXT_ACTION, 'block max-w-full truncate text-left')}
                aria-label={fill(ADK_EXP_BATCH_OPEN, { batch })}
                onClick={(e) => {
                  e.stopPropagation();
                  onBatch(batch);
                }}
              >
                {batch}
              </button>
            ) : (
              DASH
            )}
          </DataTableCell>
        );
      case 'saved-exp':
        return (
          <DataTableCell key={key}>
            {firstExp ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <button
                  id={`${EXP_ID}-savedexp-${exp.runId}`}
                  type="button"
                  className={cn(ACC_TEXT_ACTION, 'min-w-0 truncate text-left')}
                  aria-label={fill(ADK_EXP_EXPERIMENT_OPEN, { experiment: firstExp.name })}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSavedExp(firstExp.id);
                  }}
                >
                  {firstExp.name}
                </button>
                {experiments.length > 1 && <span className="shrink-0">+{experiments.length - 1}</span>}
              </span>
            ) : (
              DASH
            )}
          </DataTableCell>
        );
      case 'version':
        return (
          <DataTableCell key={key}>
            {exp.dataset.version ? <DatasetVersionText version={exp.dataset.version} truncate focusable={false} /> : DASH}
          </DataTableCell>
        );
      case 'run-harness':
        return (
          <DataTableCell key={key}>
            {exp.candidate.harness ? <TruncatedText text={exp.candidate.harness} focusable={false} /> : DASH}
          </DataTableCell>
        );
      case 'model':
        return (
          <DataTableCell key={key}>
            {exp.candidate.model ? <TruncatedText text={exp.candidate.model} focusable={false} /> : DASH}
          </DataTableCell>
        );
      case 'labels': {
        const labelsText = labelsTextOf(exp);
        return (
          <DataTableCell key={key}>
            {labelsText ? <TruncatedText text={labelsText} focusable={false} /> : DASH}
          </DataTableCell>
        );
      }
      case 'status':
        return (
          <DataTableCell key={key} className="whitespace-nowrap">
            {hiddenFailedMetrics.length > 0 ? (
              <TableStatus word={adkExpStatusFailHidden(hiddenFailedMetrics.join(', '))} tone="error" />
            ) : (
              <RunStatus exp={exp} />
            )}
          </DataTableCell>
        );
      case 'score':
        return metricScoreCell(key, headline, s.score);
      case 'vs-best':
        return (
          <DataTableCell key={key} className="whitespace-nowrap">
            {behind !== null ? (
              <DeltaText id={`${EXP_ID}-behind-${exp.runId}`} change={behind} significant={false} tooltip={ADK_EXP_BEHIND_BEST_HELP} />
            ) : isBest ? (
              ADK_EXP_BEST
            ) : (
              DASH
            )}
          </DataTableCell>
        );
      case 'errors':
        return (
          <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
            {errorsText({ ...s.counts, judge: judgeErrorsOf(exp) })}
          </DataTableCell>
        );
      case 'cost':
        return (
          <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
            {money(s.cost.avg)}
          </DataTableCell>
        );
      case 'tokens':
        return (
          <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
            {tokens === null ? DASH : formatTokens(tokens)}
          </DataTableCell>
        );
      case 'time':
        return (
          <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
            {duration(s.seconds.avg)}
          </DataTableCell>
        );
      case 'trials':
        return (
          <DataTableCell key={key} numeric className="whitespace-nowrap tabular-nums">
            {s.total}
          </DataTableCell>
        );
      case 'started':
        return (
          <DataTableCell key={key} className="whitespace-nowrap">
            {started === null ? '' : relativeTime(started)}
          </DataTableCell>
        );
    }
  };
  const displayName = runLabelledName(exp, varyingLabel);
  return (
    <DataTableRow id={`${EXP_ID}-row-${exp.runId}`} data-run-id={exp.runId} selected={selected} divider={divider} className={ROW_CLASS} aria-label={displayName} onClick={row.onClick} {...row.props}>
      <RowCheckbox id={`${EXP_ID}-select-${exp.runId}`} checked={selected} onChange={onToggle} title={displayName} />
      <DataTableCell>
        <RunName exp={exp} label={varyingLabel} />
      </DataTableCell>
      {visibleCols.map((key) => cellOf(key))}
    </DataTableRow>
  );
};

/** Tokens per trial as the column and its filter read them: "12,345". */
const formatTokens = (n: number) => Math.round(n).toLocaleString('en-US');

/** A start day (`YYYY-MM-DD`, UTC) as the Started filter names it: "Nov 1". */
const formatDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Options for a header filter over one candidate field, counted over the runs before any filter. */
const fieldOptions = (runs: readonly EvalRun[], value: (e: EvalRun) => string) => {
  const counts = new Map<string, number>();
  for (const e of runs) {
    const v = value(e);
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => a.localeCompare(b)).map((v) => ({ id: v, label: v, count: counts.get(v)! }));
};

const DatasetTable: React.FC<{
  group: DatasetGroup;
  /** The dataset's runs in this view before a search or filter: the total, and what the header filters count. */
  all: readonly EvalRun[];
  /** Saved experiments whose pinned runs intersect this dataset. */
  saved: readonly SavedExperiment[];
  /** All saved experiments on this dataset (used for Add to experiment targets). */
  datasetSaved: readonly SavedExperiment[];
  model: EvalRunModel;
  headlineParam: string | null;
  filters: ExperimentFilters;
  onFilters: (change: Record<string, string | null>) => void;
  /** The table's search and edit-columns keep the page's ids. */
  first: boolean;
  selection: ReturnType<typeof useEvalSelection>;
  picked: EvalRun[];
  block: string | null;
  compareHost: boolean;
  onCompare: (ids: string[]) => void;
  canAddToExperiment?: boolean;
  onAddToExperiment?: (runs: readonly EvalRun[], targets: readonly SavedExperiment[]) => void;
  onOpenSaved?: (saved: SavedExperiment) => void;
  onOpen: (id: string) => void;
  onPrefetchRun?: (exp: EvalRun) => void;
  /** Optional columns chosen by the person (or live-previewed from Edit columns), or null to use the dataset's adaptive defaults. */
  pickedCols: readonly EvalRunColumnKey[] | null;
  colCatalogKeys: readonly EvalRunColumnKey[];
  onEditColumns: () => void;
  metricCatalog?: readonly MetricCatalogEntry[];
  index: number;
}> = ({ group, all, saved, datasetSaved, model, headlineParam, filters, onFilters, first, selection, picked, block, compareHost, onCompare, canAddToExperiment, onAddToExperiment, onOpenSaved, onOpen, onPrefetchRun, pickedCols, colCatalogKeys, onEditColumns, metricCatalog, index }) => {
  const headline = headlineOf(group.criteria, headlineParam);
  const direction = metricDirection(all, headline);
  const varyingLabels = useMemo(() => varyingRunLabelsOf(all), [all]);
  const lowerBetter = direction === 'lower';
  const [shown, setShown] = useState(EXP_PAGE);
  const scrollXRef = useRef<HTMLDivElement | null>(null);
  const eligible = group.runs.filter((e) => isBestEligible(e, model.stats(e, headline)));
  const scores = eligible.map((e) => model.stats(e, headline).score).filter((v): v is number => typeof v === 'number');
  const best = scores.length ? (lowerBetter ? Math.min(...scores) : Math.max(...scores)) : null;
  const expsByRun = useMemo(() => {
    const map = new Map<string, SavedExperiment[]>();
    for (const s of saved) {
      for (const r of s.runs) {
        const list = map.get(r.runId) ?? [];
        list.push(s);
        map.set(r.runId, list);
      }
    }
    return map;
  }, [saved]);
  // When `?headline=` is explicitly chosen, rank runs by that metric; otherwise order newest first so latest iterations lead.
  const rankedRows = useMemo(
    () =>
      headlineParam
        ? rankByHeadline(group.runs, model.stats, headline, direction)
        : [...group.runs].sort((a, b) => (Date.parse(b.started ?? b.at ?? '') || 0) - (Date.parse(a.started ?? a.at ?? '') || 0) || b.atMs - a.atMs),
    [group.runs, headlineParam, model, headline, direction],
  );
  /** What each optional column sorts by (`value`) and which way its first press goes; a column with none does not sort. */
  const sortOf = (key: EvalRunColumnKey): Pick<TableColumn<EvalRun>, 'value' | 'descendingFirst'> => {
    const extraMetric = metricColumnName(key);
    if (extraMetric !== null) return { descendingFirst: metricDirection(all, extraMetric) !== 'lower', value: (e) => model.stats(e, extraMetric).score };
    switch (key as BuiltinEvalRunColumnKey) {
      case 'run':
        return { value: (e) => runJobId(e) };
      case 'batch':
        return { value: (e) => e.batchId };
      case 'saved-exp':
        return { value: (e) => expsByRun.get(e.runId)?.[0]?.name ?? null };
      case 'version':
        return { value: (e) => e.dataset.version ?? null };
      case 'run-harness':
        return { value: (e) => e.candidate.harness };
      case 'model':
        return { value: (e) => e.candidate.model };
      case 'labels':
        return { value: (e) => labelsTextOf(e) || null };
      case 'status':
        return { value: (e) => runStatusSortRank(e) };
      case 'score':
        return { descendingFirst: !lowerBetter, value: (e) => model.stats(e, headline).score };
      case 'errors':
        return { descendingFirst: true, value: (e) => totalErrorsOf(model.stats(e, headline).counts, e) };
      case 'cost':
        return { descendingFirst: true, value: (e) => model.stats(e, headline).cost.avg };
      case 'tokens':
        return { descendingFirst: true, value: (e) => experimentFacts(e, model.stats(e, headline)).tokens };
      case 'time':
        return { descendingFirst: true, value: (e) => model.stats(e, headline).seconds.avg };
      case 'trials':
        return { descendingFirst: true, value: (e) => model.stats(e, headline).total };
      case 'started':
        return { descendingFirst: true, value: (e) => (e.started ? Date.parse(e.started) : null) };
      default:
        return {};
    }
  };
  const groupPicked = group.runs.filter((e) => selection.selected.has(e.runId));
  const tableId = `${EXP_ID}-table-${group.dataset}`;
  const errored = (e: EvalRun) => totalErrorsOf(model.stats(e, headline).counts, e) > 0;
  // Every filter is a header filter on the column it filters; each keeps its URL key.
  const batchFilter = singlePickFilter('batch', ADK_EXP_COL_BATCH, filters.batch, fieldOptions(all, (e) => e.batchId ?? ''), (v) => onFilters({ batch: v === 'all' ? null : v }));
  const expFilter = singlePickFilter(
    'saved-exp',
    ADK_EXP_COL_EXPERIMENTS,
    filters.savedExp,
    saved.map((s) => ({ id: s.id, label: s.name, count: all.filter((e) => s.runs.some((r) => r.runId === e.runId)).length })),
    (v) => onFilters({ savedExp: v === 'all' ? null : v }),
  );
  const versionFilter = singlePickFilter(
    'version',
    ADK_EXP_COL_VERSION,
    filters.version,
    fieldOptions(all, (e) => e.dataset.version ?? '').map((o) => ({ ...o, label: shortDatasetVersion(o.label) })),
    (v) => onFilters({ datasetVersion: v === 'all' ? null : v }),
  );
  const harnessFilter = singlePickFilter('run-harness', ADK_EXP_FILTER_HARNESS, filters.harness, fieldOptions(all, (e) => e.candidate.harness), (v) =>
    onFilters({ harnessName: v === 'all' ? null : v }),
  );
  const modelFilter = singlePickFilter('model', ADK_EXP_FILTER_MODEL, filters.model, fieldOptions(all, (e) => e.candidate.model), (v) =>
    onFilters({ model: v === 'all' ? null : v }),
  );
  const statusFilter = singlePickFilter(
    'status',
    ADK_EXP_FILTER_STATUS,
    filters.status,
    (['fail', 'errored', 'pass', 'inconclusive', 'finished', 'running', 'stopped', 'errors'] as const).map((k) => ({
      id: k,
      label: STATUS_WORDS[k],
      count: all.filter((e) => matchesRunStatusFilter(e, k, errored(e))).length,
    })),
    (v) => onFilters({ status: v === 'all' ? null : v }),
  );
  // The numeric and date ranges are the Score, Cost / trial, Tokens / trial and Started heads' filters.
  const ranges = filters.ranges;
  const onRange = (key: 'score' | 'cost' | 'tokens') => (r: Range) => onFilters({ [key]: formatRange(r) });
  const scoreFilter = rangeHeadFilter({ id: 'score', fieldId: `${tableId}-filter-score`, label: ADK_EXP_COL_SCORE, range: ranges.score, step: 0.05, onRange: onRange('score') });
  const costFilter = rangeHeadFilter({ id: 'cost', fieldId: `${tableId}-filter-cost`, label: ADK_EXP_COL_COST, range: ranges.cost, step: 0.01, format: (n) => money(n), onRange: onRange('cost') });
  const tokensFilter = rangeHeadFilter({ id: 'tokens', fieldId: `${tableId}-filter-tokens`, label: ADK_EXP_FILTER_TOKENS, range: ranges.tokens, step: 1000, format: formatTokens, onRange: onRange('tokens') });
  const startedFilter = daysHeadFilter({ id: 'started', fieldId: `${tableId}-filter-started`, label: ADK_EXP_COL_STARTED, days: ranges.started, format: formatDay, onDays: (d) => onFilters({ started: formatDates(d) }) });
  // Batch and Experiments show when a run of the table has one, or while their filter applies.
  const hasBatch = filters.batch !== 'all' || all.some((e) => e.batchId !== null);
  const hasExperiments = filters.savedExp !== 'all' || all.some((e) => (expsByRun.get(e.runId)?.length ?? 0) > 0);
  // A column that holds an applied filter shows while the filter applies.
  const scoreColKey: EvalRunColumnKey = group.criteria.length > 0 && headline ? metricColumnKey(headline) : 'score';
  const activeFilterCols: EvalRunColumnKey[] = [
    ...(filters.batch !== 'all' ? (['batch'] as const) : []),
    ...(filters.savedExp !== 'all' ? (['saved-exp'] as const) : []),
    ...(filters.version !== 'all' ? (['version'] as const) : []),
    ...(filters.harness !== 'all' ? (['run-harness'] as const) : []),
    ...(filters.model !== 'all' ? (['model'] as const) : []),
    ...(filters.status !== 'all' ? (['status'] as const) : []),
    ...(ranges.score.min !== null || ranges.score.max !== null ? [scoreColKey] : []),
    ...(ranges.cost.min !== null || ranges.cost.max !== null ? (['cost'] as const) : []),
    ...(ranges.tokens.min !== null || ranges.tokens.max !== null ? (['tokens'] as const) : []),
    ...(ranges.started.from !== null || ranges.started.to !== null ? (['started'] as const) : []),
  ];
  const prioritizedCriteria = useMemo(
    () =>
      prioritizeCriteriaForLatestRun(
        group.criteria,
        all,
        all.find((e) => e.finished) ?? all[0] ?? null,
        model.stats,
        headlineParam,
        metricCatalog,
      ),
    [group.criteria, all, model.stats, headlineParam, metricCatalog],
  );
  const baseCols = pickedCols ?? defaultEvalRunColumnsFor(all, prioritizedCriteria, headline, model.stats);
  const rawVisible = [...baseCols, ...activeFilterCols.filter((k) => !baseCols.includes(k))];
  const visibleCols: EvalRunColumnKey[] = rawVisible.filter((k) => {
    if (k === 'batch') return hasBatch;
    if (k === 'saved-exp') return hasExperiments;
    if (k === 'score' && group.criteria.length > 0) return false;
    const m = metricColumnName(k);
    if (m !== null) return group.criteria.includes(m);
    return true;
  });
  const columnOf = (key: EvalRunColumnKey): TableColumn<EvalRun> => {
    const sort = sortOf(key);
    const extraMetric = metricColumnName(key);
    if (extraMetric !== null) {
      const hint = metricTooltipText(all, extraMetric, metricCatalog);
      const isPrimary = extraMetric === headline;
      return {
        key,
        label: extraMetric,
        numeric: true,
        ...(hint ? { hint } : {}),
        ...(isPrimary ? { filter: pickableFilter(scoreFilter) } : {}),
        ...sort,
      };
    }
    switch (key as BuiltinEvalRunColumnKey) {
      case 'run':
        return { key, label: ADK_EXP_COL_EXPERIMENT, shrink: true, cap: 220, ...sort };
      case 'batch':
        return { key, label: ADK_EXP_COL_BATCH, shrink: true, filter: pickableFilter(batchFilter), ...sort };
      case 'saved-exp':
        return { key, label: ADK_EXP_COL_EXPERIMENTS, shrink: true, filter: pickableFilter(expFilter), ...sort };
      case 'version':
        return { key, label: ADK_EXP_COL_VERSION, shrink: true, cap: 180, filter: pickableFilter(versionFilter), ...sort };
      case 'run-harness':
        return { key, label: ADK_EXP_FILTER_HARNESS, shrink: true, filter: pickableFilter(harnessFilter), ...sort };
      case 'model':
        return { key, label: ADK_EXP_FILTER_MODEL, shrink: true, filter: pickableFilter(modelFilter), ...sort };
      case 'labels':
        return { key, label: ADK_EXP_FACT_LABELS, shrink: true, cap: 240, ...sort };
      case 'status':
        return { key, label: ADK_EXP_FILTER_STATUS, filter: pickableFilter(statusFilter), ...sort };
      case 'score': {
        const labelText = headline || ADK_EXP_COL_SCORE;
        const hint = headline ? metricTooltipText(all, headline, metricCatalog) : undefined;
        return { key, label: labelText, numeric: true, ...(hint ? { hint } : {}), filter: pickableFilter(scoreFilter), ...sort };
      }
      case 'vs-best':
        return { key, label: ADK_EXP_COL_VS_BEST };
      case 'errors':
        return { key, label: ADK_EXP_COL_ERRORS, numeric: true, ...sort };
      case 'cost':
        return { key, label: ADK_EXP_COL_COST, numeric: true, filter: pickableFilter(costFilter), ...sort };
      case 'tokens':
        return { key, label: ADK_EXP_FILTER_TOKENS, numeric: true, filter: pickableFilter(tokensFilter), ...sort };
      case 'time':
        return { key, label: ADK_EXP_COL_TIME, numeric: true, ...sort };
      case 'trials':
        return { key, label: ADK_EXP_COL_TRIALS, numeric: true, ...sort };
      case 'started':
        return { key, label: ADK_EXP_COL_STARTED, filter: pickableFilter(startedFilter), ...sort };
      default:
        return { key, label: key };
    }
  };
  // The kit draws the table: the checkbox at its own width, the candidate taking the room the
  // others leave (never under CANDIDATE_COL_FLOOR), and `squeeze` narrowing optional text columns before scrolling so
  // Cost / trial and Started stay in view.
  const kitColumns: TableColumn<EvalRun>[] = [
    { key: 'select', label: '', name: SDK_TABLE_SELECT_COLUMN, fixed: ROW_CHECKBOX_WIDTH },
    { key: 'experiment', label: ADK_EXP_COL_CANDIDATE, fill: true, floor: CANDIDATE_COL_FLOOR, value: (e) => runLabelledName(e, varyingLabels.get(e.runId)) },
    ...visibleCols.map(columnOf),
  ];
  const columnConfig: TableColumnConfig = {
    catalogKeys: colCatalogKeys,
    fixedKeys: ['select', 'experiment'],
    availableKeys: colCatalogKeys,
  };
  checkConfigurableColumns({
    renderedKeys: kitColumns.map((c) => c.key),
    ...columnConfig,
  });
  const table = useTable({
    id: `adk-eval-exp-${group.dataset}`,
    columns: kitColumns,
    rows: rankedRows,
    rowKey: (e) => e.runId,
    measureKey: (e) => `${e.runId}|${runDisplayStatusOf(e)}|${model.stats(e, headline).score ?? ''}|${expsByRun.get(e.runId)?.length ?? 0}`,
    initialSort: null,
    fitOptions: EVAL_RUNS_TABLE_FIT,
    resize: false,
  });
  const { tableRef } = table;
  const rows = table.rows.slice(0, shown);
  const more = group.runs.length - rows.length;
  const activeSaved = filters.savedExp !== 'all' ? (saved.find((s) => s.id === filters.savedExp) ?? null) : null;
  const filteredComparable = group.runs.slice(0, 6);
  const canCompareFiltered =
    (filters.batch !== 'all' || filters.savedExp !== 'all') &&
    groupPicked.length === 0 &&
    filteredComparable.length >= 2 &&
    !compareBlock(filteredComparable);
  const validDatasetSaved = datasetSaved.filter((s) => !s.invalid);
  const pickedVersion = sharedDatasetVersion(picked);
  const matchingSaved = pickedVersion ? validDatasetSaved.filter((s) => s.dataset === picked[0]?.dataset.id && s.version === pickedVersion) : [];
  const addToBlock = !pickedVersion
    ? ADK_EXP_ADD_TO_NEED_VERSION
    : matchingSaved.length === 0
      ? fill(ADK_EXP_ADD_TO_NO_MATCH, { version: pickedVersion })
      : null;
  const showAddToExperiment = Boolean(canAddToExperiment && onAddToExperiment && validDatasetSaved.length > 0);
  return (
    <TableSection
      id={`${EXP_ID}-set-${group.dataset}`}
      // The header names the rows.
      title={ADK_EXP_RUNS_TITLE}
      count={rankedRows.length}
      countLabel={adkExpClimbCount}
      actions={
        <>
          <ExpandableSearch
            id={first ? `${EXP_ID}-search` : `${EXP_ID}-search-${group.dataset}`}
            value={filters.q}
            onChange={(q) => onFilters({ q: q || null })}
            placeholder={ACC_NAV_SEARCH}
            ariaLabel={ADK_EXP_SEARCH}
          />
          <HeaderIconButton
            id={first ? `${EXP_ID}-edit-cols` : `${EXP_ID}-edit-cols-${group.dataset}`}
            icon="edit"
            label={ACC_AGENTS_COLS_EDIT}
            aria-haspopup="dialog"
            onClick={onEditColumns}
          />
        </>
      }
      delay={sectionDelay(index + 1)}
    >
      <SectionCard id={`${EXP_ID}-card-${group.dataset}`} innerClassName="flex flex-col gap-4">
        <ScrollX frameRef={scrollXRef}>
          <table ref={tableRef} id={tableId} aria-labelledby={`${EXP_ID}-set-${group.dataset}-title`} {...tableColumnConfigData(columnConfig)} {...tableLayout(table.widths)}>
            <ColGroup columns={table.widths} />
            <TableHead id={tableId} table={table} />
            <tbody>
              {rows.map((e, i) => (
                <ExperimentRow
                  key={e.runId}
                  exp={e}
                  all={all}
                  metricCatalog={metricCatalog}
                  model={model}
                  headline={headline}
                  direction={direction}
                  best={best}
                  varyingLabel={varyingLabels.get(e.runId)}
                  visibleCols={visibleCols}
                  experiments={expsByRun.get(e.runId) ?? []}
                  onBatch={(b) => onFilters({ batch: b })}
                  onSavedExp={(id) => onFilters({ savedExp: id })}
                  selected={selection.selected.has(e.runId)}
                  divider={i < rows.length - 1}
                  onToggle={() => selection.toggle(e.runId)}
                  onOpen={() => onOpen(e.runId)}
                  onPrefetch={onPrefetchRun ? () => onPrefetchRun(e) : undefined}
                />
              ))}
            </tbody>
          </table>
        </ScrollX>
        <InlineExpandMotion
          shellRef={scrollXRef}
          ids={rows.map((e) => `${EXP_ID}-row-${e.runId}`)}
          trigger={shown}
          resetKey={`${group.dataset}|${filters.q ?? ''}|${filters.batch}|${filters.savedExp}|${filters.status}|${filters.harness}|${filters.model}|${filters.version}`}
          queryItems={queryTableBodyRows}
        />
        {/* A search or filter that matches nothing keeps the head, so its filters stay in reach (rule 4). */}
        {!rows.length && (
          <div id={first ? `${EXP_ID}-no-match` : `${EXP_ID}-no-match-${group.dataset}`} className="flex items-center justify-between gap-3">
            <p className="body-medium text-ui-on-surface-variant">{ADK_EXP_FILTER_NONE}</p>
            <button id={`${EXP_ID}-clear-${group.dataset}`} type="button" className={ACC_TEXT_ACTION} onClick={() => onFilters(CLEAR_FILTERS)}>
              {ADK_EXP_FILTER_CLEAR}
            </button>
          </div>
        )}
        {(more > 0 || canCompareFiltered) && (
          <div className="flex flex-wrap items-center gap-2">
            {more > 0 && (
              <Button
                id={`${EXP_ID}-more-${group.dataset}`}
                variant="on-surface"
                size="ui-small"
                onClick={() => setShown((n) => n + EXP_PAGE)}
              >
                {ADK_EXP_SHOW_MORE}
              </Button>
            )}
            {canCompareFiltered && (
              <Button
                id={`${EXP_ID}-compare-filtered-${group.dataset}`}
                variant="on-surface"
                size="ui-small"
                icon={<Icon>compare_arrows</Icon>}
                onClick={() => {
                  if (activeSaved && !activeSaved.invalid && onOpenSaved) onOpenSaved(activeSaved);
                  else onCompare(filteredComparable.map((e) => e.runId));
                }}
              >
                {ADK_EXP_COMPARE_FILTERED}
              </Button>
            )}
          </div>
        )}
        <SelectionRow
          id={`${EXP_ID}-bulk-${group.dataset}`}
          count={groupPicked.length}
          label={fill(ADK_EVAL_SELECTED, { count: groupPicked.length })}
          clearLabel={ADK_EVAL_CLEAR_SELECTION}
          onClear={() => selection.setAll(group.runs.map((e) => e.runId), false)}
        >
          <Tooltip content={block ?? ''} disabled={!block}>
            <span className="inline-flex">
              <Button
                id={compareHost ? `${EXP_ID}-compare` : `${EXP_ID}-compare-${group.dataset}`}
                variant="on-surface"
                size="ui-small"
                icon={<Icon>compare_arrows</Icon>}
                disabled={!!block}
                aria-description={block ?? undefined}
                onClick={() => onCompare(picked.map((e) => e.runId))}
              >
                {ADK_EXP_COMPARE}
              </Button>
            </span>
          </Tooltip>
          {showAddToExperiment && (
            <Tooltip content={addToBlock ?? ''} disabled={!addToBlock}>
              <span className="inline-flex">
                <Button
                  id={compareHost ? `${EXP_ID}-add-to-experiment` : `${EXP_ID}-add-to-experiment-${group.dataset}`}
                  variant="on-surface"
                  size="ui-small"
                  icon={<Icon>playlist_add</Icon>}
                  disabled={!!addToBlock}
                  aria-description={addToBlock ?? undefined}
                  onClick={() => onAddToExperiment?.(picked, matchingSaved)}
                >
                  {ADK_EXP_ADD_TO_ACTION}
                </Button>
              </span>
            </Tooltip>
          )}
        </SelectionRow>
      </SectionCard>
    </TableSection>
  );
};

/** Every URL key the table's search and filters use, cleared (keeping the page's active `datasetName`). */
const CLEAR_FILTERS: Record<string, null> = { q: null, datasetVersion: null, batch: null, savedExp: null, harnessName: null, model: null, status: null, score: null, cost: null, tokens: null, started: null };

const EXP_BUILTIN_KPI_KEYS = ['checks-passing', 'cost', 'duration', 'errors', 'trials'] as const;
const EXP_KPI_SKELETON_DEFAULTS = ['metric.primary', 'metric.secondary', 'cost', 'duration'] as const;
/** Sanitized KeyMetricsStore key for an eval criterion (matches `isMetricKey`: `[a-z0-9][a-z0-9._-]{0,63}`). */
const evalMetricKpiKey = (name: string): string => {
  const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'metric';
  return `metric.${slug.slice(0, 56)}`;
};

function buildMetricKpiKeys(criteria: readonly string[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  criteria.forEach((name, idx) => {
    let key = evalMetricKpiKey(name);
    if (used.has(key)) key = `${key.slice(0, 58)}-${idx}`;
    used.add(key);
    map.set(name, key);
  });
  return map;
}

/** The Key metrics cards' titles that need no reading, by key; metric card titles come with the runs. */
const EXP_KPI_SKELETON_TITLES: Readonly<Record<string, string | null>> = {
  'checks-passing': ACC_EVAL_KM_CHECKS_PASSING,
  cost: ACC_EVAL_KM_COST,
  duration: ACC_EVAL_KM_DURATION,
  errors: ACC_EVAL_KM_ERRORS,
  trials: ADK_EXP_COL_TRIALS,
};

/**
 * The page's Key metrics while the runs load: the cards the person shows (their stored pick, else
 * the defaults), each title that needs no reading in its words, metric titles and every figure a bone.
 */
export const EvalRunsKpiSkeleton: React.FC<{ app?: string }> = ({ app }) => {
  const kpiStore = useMemo(() => evalRunsKeyMetricsStore(app), [app]);
  const stored = kpiStore.use();
  const skeletonKeys = useMemo(
    () => [...new Set([...(stored ?? []), ...EXP_KPI_SKELETON_DEFAULTS, ...EXP_BUILTIN_KPI_KEYS])],
    [stored],
  );
  const { shown } = useKeyMetricList(skeletonKeys, { store: kpiStore, defaults: EXP_KPI_SKELETON_DEFAULTS });
  return <KeyMetricsSkeleton id={`${EXP_ID}-kpis-skeleton`} title={ACC_EVAL_KM_TITLE} titles={shown.map((k) => EXP_KPI_SKELETON_TITLES[k] ?? null)} />;
};

export const ExperimentsListBody: React.FC<{
  app?: string;
  evals: AgentEvals;
  model: EvalRunModel;
  headlineParam: string | null;
  metricCatalog?: readonly MetricCatalogEntry[];
  activeRunJob?: boolean;
  selection: ReturnType<typeof useEvalSelection>;
  filters: ExperimentFilters;
  /** The progress chart's candidate (URL `climb`), or null for all. */
  climbCandidate: string | null;
  /** Sets URL keys: `q`, `datasetName`, `harnessName`, `model`, `status`, `score`, `cost`, `tokens`, `started`, `climb`; null clears one. Stable across renders. */
  onFilters: (change: Record<string, string | null>) => void;
  onOpen: (id: string) => void;
  onPrefetchRun?: (exp: EvalRun) => void;
  onCompare: (ids: string[]) => void;
  /** The agent's saved experiments; the section shows when there is one. */
  saved?: readonly SavedExperiment[];
  savedError?: Error | null;
  onRetrySaved?: () => void;
  onOpenSaved?: (saved: SavedExperiment) => void;
  canAddToExperiment?: boolean;
  onAddToExperiment?: (runs: readonly EvalRun[], targets: readonly SavedExperiment[]) => void;
  /** Rename a saved experiment from its row's More (local Builder, writable hub). */
  onRenameSaved?: (saved: SavedExperiment) => void;
  /** Delete a saved experiment from its row's More (local Builder, writable hub). */
  onDeleteSaved?: (saved: SavedExperiment) => void;
}> = ({ app = 'my_agent', evals, model, headlineParam, metricCatalog, activeRunJob = false, selection, filters, climbCandidate, onFilters, onOpen, onPrefetchRun, onCompare, saved = [], savedError = null, onRetrySaved, onOpenSaved, canAddToExperiment, onAddToExperiment, onRenameSaved, onDeleteSaved }) => {
  const kpiStore = useMemo(() => evalRunsKeyMetricsStore(app), [app]);
  // Scoped to one dataset at a time: the header's Dataset picker drives Key metrics, Score over time and the table.
  const activeDataset = useMemo(() => activeDatasetOf(model, filters, saved), [model, filters, saved]);
  const colsPrefKey = evalRunColumnsKey(app, activeDataset);
  const [savedColsState, setSavedColsState] = useState<{ key: string; value: EvalRunColumnKey[] | null }>(() => ({
    key: colsPrefKey,
    value: readEvalRunColumns(colsPrefKey),
  }));
  const savedCols = savedColsState.key === colsPrefKey ? savedColsState.value : readEvalRunColumns(colsPrefKey);
  const [colPreview, setColPreview] = useState<EvalRunColumnKey[] | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [colsSeq, setColsSeq] = useState(0);
  const openColsDialog = useCallback(() => {
    setColsSeq((n) => n + 1);
    setColsOpen(true);
  }, []);
  const closeColsDialog = useCallback(() => {
    setColPreview(null);
    setColsOpen(false);
  }, []);
  const activeGroup = useMemo(
    () => (activeDataset ? (model.datasets.find((g) => g.dataset === activeDataset) ?? null) : null),
    [model, activeDataset],
  );
  const inView = useMemo(() => activeGroup?.runs ?? [], [activeGroup]);
  const savedRunIds = useMemo(() => {
    if (filters.savedExp === 'all') return null;
    const match = saved.find((s) => s.id === filters.savedExp);
    return new Set(match ? match.runs.map((r) => r.runId) : []);
  }, [saved, filters.savedExp]);
  const activeHeadline = activeGroup ? headlineOf(activeGroup.criteria, headlineParam) : '';
  const activeLatest = useMemo(
    () => (activeGroup ? (activeGroup.runs.find((e) => e.finished) ?? activeGroup.runs[0] ?? null) : null),
    [activeGroup],
  );
  const allCriteria = useMemo(
    () =>
      activeGroup
        ? prioritizeCriteriaForLatestRun(activeGroup.criteria, activeGroup.runs, activeLatest, model.stats, headlineParam, metricCatalog)
        : [],
    [activeGroup, activeLatest, model.stats, headlineParam, metricCatalog],
  );
  const defaultCols = useMemo(
    () => (activeGroup ? defaultEvalRunColumnsFor(activeGroup.runs, allCriteria, activeHeadline, model.stats) : []),
    [activeGroup, allCriteria, activeHeadline, model.stats],
  );
  const normalizedSavedCols = useMemo(() => {
    if (!savedCols || !allCriteria.length) return savedCols;
    const criteriaSet = new Set(allCriteria);
    const out: EvalRunColumnKey[] = [];
    let hadMetricPref = false;
    let hadMatchingMetric = false;
    for (const k of savedCols) {
      const mapped = k === 'score' && activeHeadline ? metricColumnKey(activeHeadline) : k;
      const mName = metricColumnName(mapped);
      if (mName !== null) {
        hadMetricPref = true;
        if (!criteriaSet.has(mName)) continue;
        hadMatchingMetric = true;
      }
      if (!out.includes(mapped)) out.push(mapped);
    }
    if (hadMetricPref && !hadMatchingMetric) {
      const fallbackMetrics = defaultCols.filter((k) => metricColumnName(k) !== null);
      const insertAt = out[0] === 'status' ? 1 : 0;
      return [...new Set([...out.slice(0, insertAt), ...fallbackMetrics, ...out.slice(insertAt)])];
    }
    return out.length > 0 ? out : null;
  }, [savedCols, allCriteria, activeHeadline, defaultCols]);
  const activeCols = colPreview ?? normalizedSavedCols;
  const saveCols = useCallback(
    (keys: EvalRunColumnKey[]) => {
      const isDefault = keys.join('|') === defaultCols.join('|');
      const next = isDefault ? null : keys;
      setSavedColsState({ key: colsPrefKey, value: next });
      writePref(colsPrefKey, isDefault ? null : JSON.stringify(keys));
    },
    [colsPrefKey, defaultCols],
  );
  const shownSaved = useMemo(
    () => saved.filter((s) => !activeDataset || s.dataset === activeDataset),
    [saved, activeDataset],
  );
  const anyBatch = filters.batch !== 'all' || inView.some((e) => e.batchId !== null);
  const anySavedExp = filters.savedExp !== 'all' || shownSaved.some((s) => s.runs.length > 0);
  const colCatalog = useMemo(
    () => [
      ...ALL_EVAL_RUN_COLUMNS.filter(
        (k) => (k !== 'batch' || anyBatch) && (k !== 'saved-exp' || anySavedExp) && (k !== 'score' || allCriteria.length === 0),
      ).map((key) => ({
        key: key as EvalRunColumnKey,
        label: EVAL_COL_LABEL[key],
        ...(key === 'score' && activeHeadline ? { meta: fill(ADK_EXP_COL_HEADLINE_META, { metric: activeHeadline }) } : {}),
      })),
      ...allCriteria.map((name) => ({
        key: metricColumnKey(name) as EvalRunColumnKey,
        label: name,
        meta: ADK_EXP_COL_METRIC_META,
      })),
    ],
    [anyBatch, anySavedExp, activeHeadline, allCriteria],
  );
  const filteredGroup = useMemo(() => {
    if (!activeGroup) return null;
    const scopedFilters = { ...filters, dataset: activeGroup.dataset };
    return {
      ...activeGroup,
      runs: activeGroup.runs.filter((e) =>
        matchesFilters(e, scopedFilters, model.stats(e, activeHeadline), savedRunIds),
      ),
    };
  }, [activeGroup, filters, model, activeHeadline, savedRunIds]);

  const primaryGroup = filteredGroup?.runs.length ? filteredGroup : activeGroup;
  const primaryHeadline = primaryGroup ? headlineOf(primaryGroup.criteria, headlineParam) : '';
  const latestExp = primaryGroup ? (primaryGroup.runs.find((e) => e.finished) ?? primaryGroup.runs[0] ?? null) : null;
  const primaryCriteria = useMemo(
    () =>
      primaryGroup
        ? prioritizeCriteriaForLatestRun(primaryGroup.criteria, primaryGroup.runs, latestExp, model.stats, headlineParam, metricCatalog)
        : [],
    [primaryGroup, latestExp, model.stats, headlineParam, metricCatalog],
  );
  const primaryHasDuration = Boolean(
    primaryGroup &&
      latestExp &&
      ((!latestExp.finished && !latestExp.stopped) ||
        primaryGroup.runs.some((e) => typeof model.stats(e, primaryHeadline).seconds.avg === 'number')),
  );
  const primaryMetricKeyMap = useMemo(() => buildMetricKpiKeys(primaryCriteria), [primaryCriteria]);
  const expKpiCatalog: readonly KeyMetricsEntry[] = useMemo(() => {
    if (!primaryGroup || !latestExp) return [];
    const s = model.stats(latestExp, primaryHeadline);
    const unmeasured = latestExp.finished || latestExp.stopped ? ACC_EVAL_KM_NOT_MEASURED : ADK_EXP_STATUS_RUNNING;
    const errRate = errorRateOf(latestExp, s.counts);
    const commonDetails = [
      { label: ACC_EVAL_KM_RUN_ROW, value: runName(latestExp) },
      { label: ACC_EVAL_KM_DATASET_ROW, value: primaryGroup.datasetName },
    ];
    // The run every card describes, as each card's hover card subtitle under its title, never a line on the section's title.
    const hover: StatusHover = { meta: fill(ACC_EVAL_KM_NOTE_LATEST, { name: runName(latestExp) }) };

    const metricEntryFor = (metricName: string, kpiKey: string): KeyMetricsEntry => {
      const mStats = model.stats(latestExp, metricName);
      const hasScore = typeof mStats.score === 'number';
      const dir = metricDirection(primaryGroup.runs, metricName, metricCatalog);
      const unit = metricUnit(primaryGroup.runs, metricName, metricCatalog);
      const scale = metricScale(primaryGroup.runs, metricName, metricCatalog);
      const before = hasScore
        ? previousRun(
            inView.filter((e) => typeof model.stats(e, metricName).score === 'number'),
            latestExp,
          )
        : null;
      const priorScore = before ? model.stats(before, metricName).score : null;
      const delta = hasScore && typeof priorScore === 'number' ? mStats.score! - priorScore : null;
      const absDelta = delta === null ? null : Math.abs(delta);
      const isNoChange = delta === null || absDelta! < 1e-6 || (unit === 'tokens' && Math.round(absDelta!) === 0);
      const cmp = before && !needsTrials(latestExp) && !needsTrials(before) ? model.comparison(before, latestExp, metricName) : null;
      const sig =
        delta !== null &&
        isEvalMetricDeltaSignificant(delta, priorScore, {
          p: cmp?.p,
          sharedCount: cmp?.shared.length,
          unit,
          scale,
        });
      const direction = isNoChange ? 'none' : delta > 0 ? 'up' : 'down';
      const amount = isNoChange ? ADK_EVAL_RUNS_NO_CHANGE : formatEvalMetricDelta(absDelta!, unit, priorScore);
      const basisName = before ? runName(before) : '';
      const scoreChange: StatusChange | undefined =
        before && delta !== null
          ? {
              direction,
              tone: sig ? vizTone(direction, dir !== 'lower') : 'neutral',
              amount,
              basis: fill(ACC_EVAL_KM_VS_BASELINE, { name: basisName }),
              label:
                direction === 'up'
                  ? fill(ACC_EVAL_KM_CHANGE_UP, { amount, basis: basisName })
                  : direction === 'down'
                    ? fill(ACC_EVAL_KM_CHANGE_DOWN, { amount, basis: basisName })
                    : fill(ACC_EVAL_KM_CHANGE_FLAT, { basis: basisName }),
            }
          : undefined;
      const display = evalMetricDisplay(primaryGroup.runs, metricName, mStats.score, metricCatalog);
      const priorDisplay =
        before && typeof priorScore === 'number' ? evalMetricDisplay(primaryGroup.runs, metricName, priorScore, metricCatalog) : null;
      const bullets = metricTooltipLines(primaryGroup.runs, metricName, metricCatalog);
      const scoreHover: StatusHover = bullets.length ? { ...hover, bullets: bullets.map((text) => ({ text })) } : hover;
      return {
        key: kpiKey,
        status: {
          id: `${EXP_ID}-kpi-${kpiKey}`,
          title: metricName || ACC_EVAL_KM_SCORE,
          value: display.formatted,
          ...(hasScore ? { change: scoreChange } : { detail: unmeasured }),
          details: [
            ...commonDetails,
            ...(before && priorDisplay ? [{ label: fill(ACC_EVAL_KM_BASELINE_ROW, { name: basisName }), value: priorDisplay.formatted }] : []),
          ],
          hover: scoreHover,
        },
      };
    };

    const criteriaEntries: KeyMetricsEntry[] = primaryCriteria.length
      ? primaryCriteria.map((name) => metricEntryFor(name, primaryMetricKeyMap.get(name) ?? evalMetricKpiKey(name)))
      : [metricEntryFor(primaryHeadline, 'metric.primary')];

    const gatedCriteria = primaryCriteria.filter((name) => typeof latestExp.metricsByName.get(name)?.threshold === 'number');
    const passingCriteria = gatedCriteria.filter((name) => {
      const m = latestExp.metricsByName.get(name);
      const val = model.stats(latestExp, name).score;
      if (!m || typeof m.threshold !== 'number' || typeof val !== 'number') return false;
      const dir = metricDirection(primaryGroup.runs, name, metricCatalog);
      return dir === 'lower' ? val <= m.threshold + 1e-12 : val >= m.threshold - 1e-12;
    });

    return [
      ...criteriaEntries,
      ...(gatedCriteria.length > 0
        ? [
            {
              key: 'checks-passing',
              status: {
                id: `${EXP_ID}-kpi-checks-passing`,
                title: ACC_EVAL_KM_CHECKS_PASSING,
                value: accEvalChecksPassingValue(passingCriteria.length, gatedCriteria.length),
                detail: ACC_EVAL_KM_CHECKS_DETAIL,
                details: commonDetails,
                hover,
              },
            },
          ]
        : []),
      {
        key: 'cost',
        status: {
          id: `${EXP_ID}-kpi-cost`,
          title: ACC_EVAL_KM_COST,
          value: money(s.cost.avg),
          ...(typeof s.cost.avg === 'number' ? {} : { detail: unmeasured }),
          details: commonDetails,
          hover,
        },
      },
      ...(primaryHasDuration
        ? [
            {
              key: 'duration',
              status: {
                id: `${EXP_ID}-kpi-duration`,
                title: ACC_EVAL_KM_DURATION,
                value: duration(s.seconds.avg),
                ...(typeof s.seconds.avg === 'number' ? {} : { detail: unmeasured }),
                details: commonDetails,
                hover,
              },
            },
          ]
        : []),
      {
        key: 'errors',
        status: {
          id: `${EXP_ID}-kpi-errors`,
          title: ACC_EVAL_KM_ERRORS,
          value: percent(errRate),
          ...(errRate !== null ? {} : { detail: unmeasured }),
          details: commonDetails,
          hover,
        },
      },
      {
        key: 'trials',
        status: {
          id: `${EXP_ID}-kpi-trials`,
          title: ADK_EXP_COL_TRIALS,
          value: String(s.total),
          details: commonDetails,
          hover,
        },
      },
    ];
  }, [primaryGroup, primaryCriteria, latestExp, model, primaryHeadline, primaryHasDuration, primaryMetricKeyMap, inView, metricCatalog]);
  const expKpiDefaultKeys = useMemo(() => {
    const metricKeys = primaryCriteria.length
      ? primaryCriteria.slice(0, 2).map((name) => primaryMetricKeyMap.get(name) ?? evalMetricKpiKey(name))
      : ['metric.primary'];
    const available = [
      ...metricKeys,
      'cost',
      ...(primaryHasDuration ? ['duration'] : []),
      'errors',
      'trials',
    ];
    return [...new Set(available)].slice(0, 4);
  }, [primaryCriteria, primaryMetricKeyMap, primaryHasDuration]);
  const kpiCatalogKeys = useMemo(
    () => (expKpiCatalog.length ? expKpiCatalog.map((e) => e.key) : [...EXP_KPI_SKELETON_DEFAULTS, ...EXP_BUILTIN_KPI_KEYS]),
    [expKpiCatalog],
  );
  const {
    shown: kpiShown,
    change: kpiChange,
    reset: kpiReset,
    defaults: kpiDefaults,
  } = useKeyMetricList(kpiCatalogKeys, { store: kpiStore, defaults: expKpiDefaultKeys });
  const pinnedMetricNames = useMemo(
    () => primaryCriteria.filter((name) => kpiShown.includes(primaryMetricKeyMap.get(name) ?? evalMetricKpiKey(name))),
    [primaryCriteria, kpiShown, primaryMetricKeyMap],
  );
  const climbPreferredMetrics = useMemo(
    () => [...pinnedMetricNames, ...primaryCriteria.filter((name) => !pinnedMetricNames.includes(name))],
    [pinnedMetricNames, primaryCriteria],
  );
  // Kept across renders so the multi-metric series compute once per filtered dataset and pinned metrics.
  const climb = useMemo(
    () => multiClimbOf(filteredGroup && filteredGroup.runs.length ? [filteredGroup] : [], model.stats, metricCatalog, climbCandidate, climbPreferredMetrics, headlineParam),
    [filteredGroup, model, metricCatalog, climbCandidate, climbPreferredMetrics, headlineParam],
  );
  const totalScoredCount = useMemo(() => scoredRunCountOf(activeGroup, model.stats), [activeGroup, model]);
  const filteredScoredCount = useMemo(() => scoredRunCountOf(filteredGroup, model.stats), [filteredGroup, model]);
  const climbFilteredOut = totalScoredCount >= CLIMB_MIN_RUNS;
  const climbPicked = climb?.candidate ?? null;
  // A picked candidate the filters leave out leaves the URL, so it doesn't come back when they change.
  useEffect(() => {
    if (climbCandidate && climbPicked !== climbCandidate) onFilters({ climb: null });
  }, [climbCandidate, climbPicked, onFilters]);

  const listSource: AsyncSource<EvalRunModel, Error> = {
    data: model,
    isPending: Boolean(activeRunJob && model.runs.length === 0),
    error: null,
    isEmpty: (m) => m.runs.length === 0,
  };
  const picked = inView.filter((e) => selection.selected.has(e.runId));
  const block = compareBlock(picked);
  const dialogShown = (normalizedSavedCols ?? defaultCols).filter((k) => colCatalog.some((c) => c.key === k));
  return (
    <AsyncSurface
      id={EXP_ID}
      source={listSource}
      resetKey={app}
      loading={{ id: `${EXP_ID}-loading`, shape: 'table', label: ADK_PAGE_LOADING, table: evalRunsSkeletonTable(), lead: <EvalRunsKpiSkeleton app={app} /> }}
      empty={{
        id: `${EXP_ID}-empty`,
        scene: 'evals',
        scope: 'page',
        title: ACC_EVAL_START_TITLE,
        body: ACC_EVAL_START_BODY,
        command: ACC_EVAL_START_CMD_RUN,
      }}
    >
      {() => (
        <>
          {latestExp && expKpiCatalog.length > 0 && (
            <KeyMetricsSection
              id={`${EXP_ID}-kpis`}
              title={ACC_EVAL_KM_TITLE}
              catalog={expKpiCatalog}
              shown={kpiShown}
              onChange={kpiChange}
              onReset={kpiReset}
              defaults={kpiDefaults}
              customModuleScope={`eval-runs:${agentId(app)}`}
              lead={ACC_KM_DIALOG_LEAD_AGENT}
              delay={ADK_CONTENT_DELAY}
            />
          )}
          {(() => {
            const keyOf = createKeyCounter();
            return evals.notes.map((note, i) => (
              <motion.p key={keyOf(note)} variants={cardClass} custom={ADK_CONTENT_DELAY} id={`${EXP_ID}-note-${i}`} className={cn('flex items-start gap-2 body-small text-ui-on-surface-variant', ACC_TEXT_INSET)}>
                <span className="flex h-[1lh] shrink-0 items-center body-small">
                  <Icon size={16} aria-hidden>
                    info
                  </Icon>
                </span>
                {note}
              </motion.p>
            ));
          })()}
          {climb ? (
            <ExperimentClimb id={`${EXP_ID}-climb`} climb={climb} onCandidate={(c) => onFilters({ climb: c })} onOpen={onOpen} />
          ) : (
            activeGroup && (
              <ExperimentClimbPreliminary
                id={`${EXP_ID}-climb`}
                count={filteredScoredCount}
                message={
                  climbFilteredOut
                    ? ADK_EXP_CLIMB_FILTERED_PRELIMINARY
                    : totalScoredCount === 1
                      ? ADK_EXP_CLIMB_ONE_RUN
                      : ADK_EXP_CLIMB_NO_SCORED
                }
                onClearFilters={climbFilteredOut ? () => onFilters({ ...CLEAR_FILTERS, climb: null }) : undefined}
              />
            )
          )}
          {filteredGroup && activeGroup && (
            <DatasetTable
              key={filteredGroup.dataset}
              group={filteredGroup}
              all={activeGroup.runs}
              saved={shownSaved.filter((s) => s.runs.some((r) => activeGroup.runs.some((e) => e.runId === r.runId)))}
              datasetSaved={shownSaved}
              model={model}
              headlineParam={headlineParam}
              filters={filters}
              onFilters={onFilters}
              first
              selection={selection}
              picked={picked}
              block={block}
              compareHost
              onCompare={onCompare}
              canAddToExperiment={canAddToExperiment}
              onAddToExperiment={onAddToExperiment}
              onOpenSaved={onOpenSaved}
              onOpen={onOpen}
              onPrefetchRun={onPrefetchRun}
              pickedCols={activeCols}
              colCatalogKeys={colCatalog.map((c) => c.key)}
              onEditColumns={openColsDialog}
              metricCatalog={metricCatalog}
              index={0}
            />
          )}
          {savedError ? (
            <ErrorState
              id={`${EXP_ID}-saved-error`}
              scope="inline"
              message={fill(ADK_SAVED_LOAD_FAILED, { message: savedError.message })}
              onRetry={onRetrySaved}
            />
          ) : (
            shownSaved.length > 0 && (
              <SavedExperimentsSection
                id={`${EXP_ID}-saved`}
                saved={shownSaved}
                onOpen={(s) => onOpenSaved?.(s)}
                onRename={onRenameSaved}
                onDelete={onDeleteSaved}
              />
            )
          )}
          <PickOrderDialog<EvalRunColumnKey>
            key={colsSeq}
            id={`${EXP_ID}-cols-dialog`}
            open={colsOpen}
            onClose={closeColsDialog}
            title={ACC_AGENTS_COLS_DIALOG_TITLE}
            lead={ACC_AGENTS_COLS_DIALOG_LEAD}
            listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
            minError={ACC_AGENTS_COLS_DIALOG_MIN}
            catalog={colCatalog}
            shown={dialogShown}
            defaults={defaultCols}
            onSave={saveCols}
            onPreview={setColPreview}
          />
        </>
      )}
    </AsyncSurface>
  );
};
