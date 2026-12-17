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

// One task across runs: one task's results over every run and candidate. The URL's `task` names a case;
// the runs the list's filters keep are read with their trials when the view opens, newest first, TASK_PAGE at a
// time, as Compare reads its runs. Each run that ran the task is a row: its mean score for the task on the dataset's
// headline criterion, its trials, cost and time. A row opens that run's results with the task's drawer open. The table's
// header is "Evaluation runs" with their total: the page title already names the case.
import React from 'react';
import { motion } from 'framer-motion';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { cn } from '../../../lib/utils.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { relativeTime } from '../../../platform/core/format.ts';
import { ADK_CONTENT_DELAY, ScrollX, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { ROW_CLASS, RunName, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { TableSkeleton, type TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import { ScoreValueBar, duration, money, score } from './ExperimentBits.tsx';
import { EXP_ID, matchesFilters, type ExperimentFilters } from './ExperimentsList.tsx';
import { runJobId, type EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { evalMetricDisplay, headlineOf, needsTrials, runName, type CaseStats, type EvalRunModel } from '../../../platform/evals/experimentStats.ts';
import {
  ADK_EXP_COL_COST,
  ADK_EXP_COL_SCORE,
  ADK_EXP_COL_STARTED,
  ADK_EXP_COL_TIME,
  ADK_EXP_RUNS_TITLE,
  ADK_EXP_TASK_COL_DATASET,
  ADK_EXP_TASK_COL_RUN,
  ADK_EXP_TASK_COL_TRIALS,
  ADK_EXP_TASK_FAILED,
  ADK_EXP_TASK_HELP,
  ADK_EXP_TASK_NONE,
  ADK_EXP_TASK_OPEN_RUN,
  ADK_EXP_TASK_READ_MORE,
  ADK_EXP_TASK_READING,
  ADK_EXP_TASK_SUMMARY,
  adkExpClimbCount,
} from '../../../copy.ts';

const TASK_ID = `${EXP_ID}-task`;
/** Runs the view reads at a time. */
export const TASK_PAGE = 25;

/** The runs the view may read for a task: the runs the list's filters keep, newest first. */
export function taskCandidates(model: EvalRunModel, filters: ExperimentFilters, headlineParam: string | null, savedRunIds?: ReadonlySet<string> | null): EvalRun[] {
  const kept = model.datasets.flatMap((g) => {
    const headline = headlineOf(g.criteria, headlineParam);
    return g.runs.filter((e) => matchesFilters(e, filters, model.stats(e, headline), savedRunIds));
  });
  return kept.sort((a, b) => String(b.started).localeCompare(String(a.started)) || runJobId(b).localeCompare(runJobId(a), undefined, { numeric: true }));
}

interface TaskRow {
  exp: EvalRun;
  headline: string;
  stats: CaseStats;
}

/** The runs, in the given order, that ran `task`, each with the task's numbers on its dataset's headline. */
function taskRows(model: EvalRunModel, task: string, exps: EvalRun[], headlineParam: string | null): TaskRow[] {
  return exps.flatMap((e) => {
    const group = model.datasets.find((g) => g.dataset === e.dataset.id);
    const headline = headlineOf(group?.criteria ?? [], headlineParam);
    const stats = model.stats(e, headline).cases.get(task);
    return stats && stats.total ? [{ exp: e, headline, stats }] : [];
  });
}

const TaskRowView: React.FC<{ row: TaskRow; exps: readonly EvalRun[]; datasets: boolean; divider: boolean; onOpen: () => void }> = ({ row, exps, datasets, divider, onOpen }) => {
  const { exp, stats } = row;
  const open = useRowOpen(onOpen);
  const started = exp.started ? Date.parse(exp.started) : null;
  const display = evalMetricDisplay(exps, row.headline, stats.mean);
  return (
    <DataTableRow
      id={`${TASK_ID}-row-${exp.runId}`}
      className={ROW_CLASS}
      aria-label={fill(ADK_EXP_TASK_OPEN_RUN, { name: runName(exp) })}
      divider={divider}
      onClick={open.onClick}
      {...open.props}
    >
      {/* The kit's 48px row; the run's name ends in an ellipsis when its column runs short. */}
      <DataTableCell>
        <RunName exp={exp} />
      </DataTableCell>
      {datasets && <DataTableCell className="whitespace-nowrap">{exp.dataset.id}</DataTableCell>}
      <DataTableCell className="whitespace-nowrap">
        <ScoreValueBar value={stats.mean} scaleMin={display.scaleMin} scaleMax={display.scaleMax} unit={display.unit} formatted={display.formatted} width={56} valueClassName="body-medium text-ui-on-surface" />
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {stats.n === stats.total ? stats.total : `${stats.n} / ${stats.total}`}
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {money(stats.cost)}
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {duration(stats.seconds)}
      </DataTableCell>
      <DataTableCell className="whitespace-nowrap">{started === null ? '' : relativeTime(started)}</DataTableCell>
    </DataTableRow>
  );
};

/**
 * The runs table while the first runs' trials are read: its title and its columns as `TaskTable`
 * draws them, one dataset (the column comes only when the runs span several).
 */
const TASK_SKELETON_COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'run', label: ADK_EXP_TASK_COL_RUN, fill: true },
  { key: 'score', label: ADK_EXP_COL_SCORE, width: 96 },
  { key: 'trials', label: ADK_EXP_TASK_COL_TRIALS, numeric: true },
  { key: 'cost', label: ADK_EXP_COL_COST, numeric: true },
  { key: 'time', label: ADK_EXP_COL_TIME, numeric: true },
  { key: 'started', label: ADK_EXP_COL_STARTED },
];

/**
 * The runs that ran the task, drawn by the table kit: every column at its content's width, the run
 * taking the room the others leave. No sort and no resize edge, as before.
 */
const TaskTable: React.FC<{ rows: readonly TaskRow[]; datasets: boolean; onOpen: (id: string) => void }> = ({ rows, datasets, onOpen }) => {
  const columns: TableColumn<TaskRow>[] = [
    { key: 'run', label: ADK_EXP_TASK_COL_RUN, fill: true },
    ...(datasets ? [{ key: 'dataset', label: ADK_EXP_TASK_COL_DATASET }] : []),
    { key: 'score', label: ADK_EXP_COL_SCORE },
    { key: 'trials', label: ADK_EXP_TASK_COL_TRIALS, numeric: true },
    { key: 'cost', label: ADK_EXP_COL_COST, numeric: true },
    { key: 'time', label: ADK_EXP_COL_TIME, numeric: true },
    { key: 'started', label: ADK_EXP_COL_STARTED },
  ];
  const table = useTable({
    id: `${TASK_ID}-table`,
    columns,
    rows,
    rowKey: (r) => r.exp.runId,
    measureKey: (r) => `${r.exp.runId}|${r.stats.n}|${r.stats.total}|${r.stats.mean ?? ''}`,
    initialSort: null,
    resize: false,
  });
  const { tableRef } = table;
  const exps = rows.map((r) => r.exp);
  return (
    <table ref={tableRef} id={`${TASK_ID}-table`} aria-labelledby={`${TASK_ID}-runs-title`} {...tableLayout(table.widths)}>
      <ColGroup columns={table.widths} />
      <TableHead id={`${TASK_ID}-table`} table={table} />
      <tbody>
        {table.rows.map((r, i) => (
          <TaskRowView key={r.exp.runId} row={r} exps={exps} datasets={datasets} divider={i < table.rows.length - 1} onOpen={() => onOpen(r.exp.runId)} />
        ))}
      </tbody>
    </table>
  );
};

/** The view's body: what was read, the rows, and a button to read the next page of runs. */
export const TaskBody: React.FC<{
  model: EvalRunModel;
  task: string;
  /** The runs read or being read, in the view's order. */
  reading: EvalRun[];
  /** How many runs the filters keep in all. */
  total: number;
  headlineParam: string | null;
  loading: boolean;
  error: Error | null;
  onMore: () => void;
  onOpen: (id: string) => void;
}> = ({ model, task, reading, total, headlineParam, loading, error, onMore, onOpen }) => {
  const read = reading.filter((e) => !needsTrials(e));
  const rows = taskRows(model, task, read, headlineParam);
  const means = rows.map((r) => r.stats.mean).filter((v): v is number => typeof v === 'number');
  const avg = means.length ? means.reduce((a, b) => a + b, 0) / means.length : null;
  const datasets = new Set(rows.map((r) => r.exp.dataset.id)).size > 1;
  const left = total - reading.length;
  return (
    <>
      <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY} className={cn('flex flex-col gap-1', ACC_TEXT_INSET)}>
        <p id={`${TASK_ID}-summary`} className="body-medium text-ui-on-surface">
          {fill(ADK_EXP_TASK_SUMMARY, { with: rows.length, read: read.length, score: score(avg) })}
        </p>
        <p className="body-small text-ui-on-surface-variant">{fill(ADK_EXP_TASK_HELP, { page: TASK_PAGE })}</p>
      </motion.div>
      {loading && (
        // What is still out, for a screen reader only: on screen the rows join the table as their trials are read, and
        // until the first does the table's skeleton holds its place, never words.
        <p id={`${TASK_ID}-reading`} role="status" className="sr-only">
          {fill(ADK_EXP_TASK_READING, { count: reading.length - read.length })}
        </p>
      )}
      {error && (
        <p id={`${TASK_ID}-error`} className={cn('body-small text-ui-error', ACC_TEXT_INSET)}>
          {fill(ADK_EXP_TASK_FAILED, { message: error.message })}
        </p>
      )}
      {rows.length ? (
        <TableSection
          id={`${TASK_ID}-runs`}
          title={ADK_EXP_RUNS_TITLE}
          count={rows.length}
          countLabel={adkExpClimbCount}
          delay={sectionDelay(1)}
        >
          <SectionCard id={`${TASK_ID}-card`}>
            <ScrollX>
              <TaskTable rows={rows} datasets={datasets} onOpen={onOpen} />
            </ScrollX>
          </SectionCard>
        </TableSection>
      ) : loading ? (
        <div aria-hidden>
          <TableSkeleton id={`${TASK_ID}-runs-loading`} title={ADK_EXP_RUNS_TITLE} columns={TASK_SKELETON_COLUMNS} />
        </div>
      ) : (
        <p id={`${TASK_ID}-none`} className={cn('body-medium text-ui-on-surface-variant', ACC_TEXT_INSET)}>
          {ADK_EXP_TASK_NONE}
        </p>
      )}
      {left > 0 && (
        <Button id={`${TASK_ID}-more`} variant="on-surface" size="ui-small" className="self-start" disabled={loading} onClick={onMore}>
          {fill(ADK_EXP_TASK_READ_MORE, { count: Math.min(left, TASK_PAGE), left })}
        </Button>
      )}
    </>
  );
};
