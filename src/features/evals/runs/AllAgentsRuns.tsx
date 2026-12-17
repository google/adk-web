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
 * Eval runs with no agent in scope:
 * one table across the fleet (or Manager team), sorted regressed > failing > passing (`evalVerdictOf`, the one verdict),
 * reading the agents list (`useAgentRows`) and chunked `summarizeEvalRuns` (`allAgentsRunsModel.ts`), never `useFleet()`.
 *
 * Title-row controls (`AdkRangeMenu` Last 24h default, `AdkEnvFilter` `ADK_ENV_ALL`) filter runs client-side
 * until the hub filters them. Picking a row scopes in place (`/agents/<agent>`).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useHref, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_CARD_BUTTON } from '../../../ui/shared/card.ts';
import { ACC_ROW_FOCUS, ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import type { StatusLink } from '../../../platform/shared/calm/StatusCard.tsx';
import { ACC_SECTIONS } from '../../../ui/shared/calm/calm.ts';
import { envKeyOf, envLabelOf } from '../../../platform/fleet/agentDeploymentsModel.ts';
import { evalRunsPickStatuses } from '../../navigation/moduleMetrics.ts';
import { useScope, useScopeLabel, useScopePick } from '../../../platform/navigation/scope.ts';
import { ADK_ENV_ALL, EnvFilter } from '../../../platform/shared/EnvPicker.tsx';
import { RangeMenu, type RangeOption } from '../../../platform/shared/RangeMenu.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import type { HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import { KeyMetricsSection, KeyMetricsSkeleton, keyMetricsEntriesOf, type KeyMetricsEntry } from '../../metrics/KeyMetricsSection.tsx';
import { shownKeysOf, usePageKeyMetrics } from '../../../platform/shared/keyMetricsStore.ts';
import { useIncrementalList } from '../../../platform/shared/useIncrementalList.ts';
import { queryTableBodyRows } from '../../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../../sdk/react/InlineExpandMotion.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import {
  ErrorState,
  PageFrame,
  ScrollX,
  PageStatusMark,
  sectionDelay,
  type PageStatusTone,
} from '../../../platform/shared/PageFrame.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { formatEvalSummaryScore } from '../../../platform/evals/evalVerdict.ts';
import { pickableFilter } from '../../../platform/evals/runsShared.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import {
  ALL_AGENTS_EVAL_PAGE_SIZE,
  EVAL_ALL_DEFAULT_RANGE,
  filterAllAgentsEvalRows,
  useAllAgentsEvalModel,
  type AllAgentsEvalRow,
  type AllAgentsEvalStatus,
  type EvalAllRange,
} from '../../../platform/fleet/allAgentsRunsModel.ts';
import {
  ADK_DATA_UNMEASURED,
  ADK_NAV_EVAL_RUNS,
  ADK_PAGE_LOAD_FAILED,
  accOpenDetail,
  ACC_O24_HOME_F_CLEAR,
} from '../../../copy.ts';
import {
  ACC_EVAL_ALL_COL_AGENT,
  ACC_EVAL_ALL_COL_BASELINE,
  ACC_EVAL_ALL_COL_ENV,
  ACC_EVAL_ALL_COL_SCORE,
  ACC_EVAL_ALL_COL_STATUS,
  ACC_EVAL_ALL_COL_TARGET,
  ACC_EVAL_ALL_LOADING,
  ACC_EVAL_ALL_NO_MATCH,
  ACC_EVAL_ALL_OPEN_ARIA,
  ACC_EVAL_ALL_SEARCH,
  ACC_EVAL_ALL_SECTION,
  ACC_EVAL_ALL_SHOW_MORE,
  ACC_EVAL_VERDICT_FAILING,
  ACC_EVAL_VERDICT_NEVER_RUN,
  ACC_EVAL_VERDICT_PASSING,
  ACC_EVAL_VERDICT_REGRESSED,
  ADK_EXP_STATUS_FINISHED,
  ADK_EXP_STATUS_RUNNING,
  ADK_EXPS_RUNNING_HELP,
  adkExpRunningDetail,
  adkExpRunningProgress,
  ACC_EVAL_RANGE_24H,
  ACC_EVAL_RANGE_30D,
  ACC_EVAL_RANGE_7D,
  ACC_EVAL_START_BODY,
  ACC_EVAL_START_CMD_RUN,
  ACC_EVAL_START_TITLE,
  ACC_EVAL_SUMMARY_LOAD_FAILED,
  accEvalSummaryPartialFailed,
} from '../../../copy/eval.ts';

const ID = 'adk-eval-runs-all';

/** The runs table while the fleet's evals load: the loaded table's columns, a bone per cell. */
const ALL_RUNS_SKELETON_COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'agent', label: ACC_EVAL_ALL_COL_AGENT, shrink: true, width: 136 },
  { key: 'target', label: ACC_EVAL_ALL_COL_TARGET, shrink: true, width: 120 },
  { key: 'env', label: ACC_EVAL_ALL_COL_ENV, width: 72 },
  { key: 'score', label: ACC_EVAL_ALL_COL_SCORE, numeric: true, width: 40 },
  { key: 'baseline', label: ACC_EVAL_ALL_COL_BASELINE, numeric: true, width: 40 },
  { key: 'status', label: ACC_EVAL_ALL_COL_STATUS, width: 72 },
];

const RANGES: readonly RangeOption<EvalAllRange>[] = [
  { value: '24h', label: ACC_EVAL_RANGE_24H },
  { value: '7d', label: ACC_EVAL_RANGE_7D },
  { value: '30d', label: ACC_EVAL_RANGE_30D },
];

/** The verdicts a Status filter can check: the words the column shows. */
type VerdictStatus = Exclude<AllAgentsEvalStatus, 'no-eval'>;
const VERDICT_STATUSES: readonly VerdictStatus[] = ['regressed', 'failing', 'passing', 'finished'];
/** URL values from before one verdict owner: a failed gate is Failing, "regressions" was Below gate with Regressed. */
const LEGACY_STATUS: Readonly<Record<string, readonly VerdictStatus[]>> = {
  'below-gate': ['failing'],
  regressions: ['regressed', 'failing'],
};

/** The URL's `status` (a comma list) as the checked verdicts; none is all. */
function parseStatusParam(raw: string | null): ReadonlySet<VerdictStatus> {
  const out = new Set<VerdictStatus>();
  for (const v of (raw ?? '').split(',')) {
    if ((VERDICT_STATUSES as readonly string[]).includes(v)) out.add(v as VerdictStatus);
    for (const l of LEGACY_STATUS[v] ?? []) out.add(l);
  }
  return out;
}

const STATUS_META: Record<AllAgentsEvalStatus, { tone: PageStatusTone; label: string }> = {
  regressed: { tone: 'error', label: ACC_EVAL_VERDICT_REGRESSED },
  failing: { tone: 'error', label: ACC_EVAL_VERDICT_FAILING },
  passing: { tone: 'positive', label: ACC_EVAL_VERDICT_PASSING },
  finished: { tone: 'neutral', label: ADK_EXP_STATUS_FINISHED },
  'no-eval': { tone: 'neutral', label: ACC_EVAL_VERDICT_NEVER_RUN },
};

/** The verdicts each Key metrics card counts, which its drill checks in the Status filter. */
const CARD_STATUS: Readonly<Record<string, readonly VerdictStatus[]>> = { regressions: ['regressed', 'failing'], passing: ['passing'] };

const formatRowScore = (row: AllAgentsEvalRow, value: number | null): string =>
  value === null ? ADK_DATA_UNMEASURED : formatEvalSummaryScore(value, row.scoreFormat);

export const AllAgentsRuns: React.FC = () => {
  const scope = useScope();
  const scopeLabel = useScopeLabel();
  const { pickAgent } = useScopePick();
  const [params, setParams] = useSearchParams();
  const rootHref = useHref('/');
  const [range, setRange] = useState<EvalAllRange>(EVAL_ALL_DEFAULT_RANGE);
  const rawEnv = params.get('env');
  const env = rawEnv ? envLabelOf(envKeyOf(rawEnv)) : ADK_ENV_ALL;
  const rawStatus = params.get('status');
  const status = useMemo(() => parseStatusParam(rawStatus), [rawStatus]);
  const [search, setSearch] = useState(() => params.get('find') ?? '');

  const setEnv = useCallback(
    (nextEnv: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!nextEnv || nextEnv === ADK_ENV_ALL) next.delete('env');
          else next.set('env', nextEnv);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setStatus = useCallback(
    (nextStatus: ReadonlySet<string>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const list = VERDICT_STATUSES.filter((v) => nextStatus.has(v));
          if (!list.length) next.delete('status');
          else next.set('status', list.join(','));
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const team = scope.kind === 'team' ? scope.team : null;
  const model = useAllAgentsEvalModel({ team, range, env });

  const evaluated = model.evaluatedRows;
  const listedRows = useMemo(
    () => [
      ...model.rows.filter((r) => r.status === 'no-eval' && Boolean(r.runningRun)),
      ...evaluated,
    ],
    [model.rows, evaluated],
  );
  const filtered = useMemo(() => {
    const base = filterAllAgentsEvalRows(listedRows, { search, status: 'all' });
    return status.size ? base.filter((r) => status.has(r.status as VerdictStatus)) : base;
  }, [listedRows, search, status]);
  const resetKey = `${range}|${env}|${rawStatus ?? ''}|${search}`;
  const { visible: shown, hasMore, showMore } = useIncrementalList(filtered, {
    pageSize: ALL_AGENTS_EVAL_PAGE_SIZE,
    resetKey,
  });
  const scrollXRef = useRef<HTMLDivElement | null>(null);

  const selectAgent = (agent: string) => {
    pickAgent(agent);
  };

  // The status filter is a header filter on the Status column; it keeps the URL's
  // `status` value, so links from the key metrics and elsewhere still land filtered.
  const statusFilter: HeaderFilterSpec = {
    id: 'status',
    label: ACC_EVAL_ALL_COL_STATUS,
    // The words the column shows, each counted on the rows that show it.
    options: [
      { id: 'regressed', label: ACC_EVAL_VERDICT_REGRESSED, count: model.regressedCount },
      { id: 'failing', label: ACC_EVAL_VERDICT_FAILING, count: model.failingCount },
      { id: 'passing', label: ACC_EVAL_VERDICT_PASSING, count: model.passingCount },
      { id: 'finished', label: ADK_EXP_STATUS_FINISHED, count: model.finishedCount },
    ].filter((o) => o.count > 0 || status.has(o.id as VerdictStatus)),
    picked: new Set(status),
    onChange: (next) => setStatus(next),
  };
  // The kit draws the table: the same columns and look, widths fitted to the rows it shows
  // (a fleet holds thousands of agents: measuring every row would draw them all once). No sort and no resize edge, as before; the Status filter stays in its header.
  const columns: TableColumn<AllAgentsEvalRow>[] = [
    { key: 'agent', label: ACC_EVAL_ALL_COL_AGENT, shrink: true },
    { key: 'target', label: ACC_EVAL_ALL_COL_TARGET, shrink: true },
    { key: 'env', label: ACC_EVAL_ALL_COL_ENV },
    { key: 'score', label: ACC_EVAL_ALL_COL_SCORE, numeric: true },
    { key: 'baseline', label: ACC_EVAL_ALL_COL_BASELINE, numeric: true },
    { key: 'status', label: ACC_EVAL_ALL_COL_STATUS, filter: pickableFilter(statusFilter) },
  ];
  const table = useTable({
    id: `${ID}-table`,
    columns,
    rows: shown,
    rowKey: (r) => r.agent,
    measureKey: (r) => `${r.agent}|${r.datasetName ?? r.runningRun?.datasetName ?? r.targetName ?? ''}|${r.envLabel ?? ''}|${r.score ?? ''}|${r.baselineScore ?? ''}|${r.scoreFormat.kind}:${r.scoreFormat.unit ?? ''}:${r.scoreFormat.scale?.join('-') ?? ''}|${r.status}|${r.runningRun ? `${r.runningRun.completed}/${r.runningRun.scheduled}` : ''}`,
    initialSort: null,
    resize: false,
  });
  const { tableRef } = table;

  const showControls = model.hasAnyEval;
  const [kpiStored, setKpis] = usePageKeyMetrics('eval-runs-pick');
  const kpiCatalog = useMemo(
    () => keyMetricsEntriesOf(evalRunsPickStatuses(`${ID}-kpis`, evaluated, model.rows.length), `${ID}-kpis`),
    [evaluated, model.rows.length],
  );
  const kpiCatalogKeys = useMemo(() => kpiCatalog.map((e) => e.key), [kpiCatalog]);
  const kpiCardLink = useCallback(
    (entry: KeyMetricsEntry): StatusLink | undefined => {
      const verdicts = CARD_STATUS[entry.key];
      if (!verdicts && entry.key !== 'agents' && entry.key !== 'average') return undefined;
      const targetStatus: ReadonlySet<string> = new Set(verdicts ?? []);
      const next = new URLSearchParams(params);
      if (!verdicts) next.delete('status');
      else next.set('status', verdicts.join(','));
      const q = next.toString();
      const raw = q ? `${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?${q}` : ROUTES.DEV_TOOLS_ADK_EVAL_RUNS;
      const base = rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
      return {
        href: `${base}${raw}`,
        label: accOpenDetail(entry.status.title),
        onOpen: () => setStatus(targetStatus),
      };
    },
    [params, rootHref, setStatus],
  );

  const runsPending = model.isLoading || (model.isSummaryLoading && !model.hasAnyEval);
  const runsSource: AsyncSource<typeof listedRows, Error> = {
    data: runsPending || model.error ? undefined : listedRows,
    isPending: runsPending,
    isFetching: model.isSummaryLoading,
    error: model.error,
    partialError: model.partialError,
    retry: model.refetch,
    isEmpty: () => !model.hasAnyEval,
  };
  const partialErrorMessage = (err: Error) =>
    model.failedSummaryAgents.length > 0
      ? accEvalSummaryPartialFailed(model.failedSummaryAgents, err.message)
      : fill(ACC_EVAL_SUMMARY_LOAD_FAILED, { message: err.message });

  return (
    <PageFrame
      id="adk-eval-runs"
      title={ADK_NAV_EVAL_RUNS}
      scopeLabel={scopeLabel}
      controls={
        showControls ? (
          <RangeMenu
            id={`${ID}-range`}
            value={range}
            options={RANGES}
            onChange={setRange}
          />
        ) : undefined
      }
      environment={
        showControls ? (
          <EnvFilter
            id={`${ID}-env`}
            envs={model.envs}
            value={env}
            onChange={setEnv}
          />
        ) : undefined
      }
    >
      <AsyncSurface
        id={ID}
        source={runsSource}
        resetKey={team?.id ?? 'all'}
        loading={{
          id: `${ID}-loading`,
          shape: 'table',
          label: ACC_EVAL_ALL_LOADING,
          table: { title: ACC_EVAL_ALL_SECTION, columns: ALL_RUNS_SKELETON_COLUMNS },
          lead: <KeyMetricsSkeleton id={`${ID}-kpis-skeleton`} overview={false} />,
        }}
        error={(err, retry) => (
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            <ErrorState
              id={`${ID}-error`}
              message={
                !model.error && model.failedSummaryAgents.length > 0
                  ? accEvalSummaryPartialFailed(model.failedSummaryAgents, err.message)
                  : fill(ADK_PAGE_LOAD_FAILED, { message: err.message })
              }
              onRetry={retry}
            />
          </motion.div>
        )}
        empty={{
          id: `${ID}-empty`,
          scene: 'evals',
          scope: 'page',
          title: ACC_EVAL_START_TITLE,
          body: ACC_EVAL_START_BODY,
          command: ACC_EVAL_START_CMD_RUN,
        }}
      >
        {(_rows, meta) => (
          <div className={ACC_SECTIONS} data-module-page={ID}>
            {meta.partialError && (
              <ErrorState
                id={`${ID}-partial-error`}
                scope="inline"
                nested
                message={partialErrorMessage(meta.partialError)}
                onRetry={model.refetch}
              />
            )}
            <KeyMetricsSection
              id={`${ID}-kpis`}
              overview={false}
              catalog={kpiCatalog}
              shown={shownKeysOf(kpiStored, kpiCatalogKeys)}
              onChange={setKpis}
              cardLink={kpiCardLink}
              delay={sectionDelay(0)}
            />
            <TableSection
              id={ID}
              title={ACC_EVAL_ALL_SECTION}
              count={filtered.length}
              actions={
                <ExpandableSearch
                  id={`${ID}-search`}
                  value={search}
                  onChange={setSearch}
                  placeholder={ACC_EVAL_ALL_SEARCH}
                />
              }
              delay={sectionDelay(1)}
            >
              <div className="flex flex-col gap-3">
                <SectionCard id={`${ID}-card`} innerClassName="flex flex-col">
                  {/* A search or filter that matches nothing keeps the head, so the Status filter stays in reach (rule 4). */}
                  <ScrollX frameRef={scrollXRef}>
                    <table ref={tableRef} id={`${ID}-table`} aria-labelledby={`${ID}-title`} data-rows={shown.length} data-total={filtered.length} {...tableLayout(table.widths)}>
                      <ColGroup columns={table.widths} />
                      <TableHead id={`${ID}-table`} table={table} />
                      <tbody>
                        {table.rows.map((row, idx) => {
                          const st = STATUS_META[row.status];
                          const running = row.runningRun;
                          const runningLabel = running
                            ? running.scheduled > 0
                              ? adkExpRunningProgress(running.completed, running.scheduled, running.grading)
                              : ADK_EXP_STATUS_RUNNING
                            : null;
                          const runningTip = running
                            ? [
                                running.scheduled > 0
                                  ? adkExpRunningDetail(running.completed, running.scheduled, running.grading)
                                  : null,
                                row.status !== 'no-eval' ? ADK_EXPS_RUNNING_HELP : null,
                              ]
                                .filter(Boolean)
                                .join(', ')
                            : undefined;
                          // The verdict's own reason (eval facts only), never the row's deploy or runtime attention.
                          const reason = running ? runningTip || row.reason || undefined : (row.reason ?? undefined);
                          const mark = runningLabel ? (
                            <PageStatusMark tone="busy" label={runningLabel} />
                          ) : (
                            <PageStatusMark tone={st.tone} label={st.label} />
                          );
                          const open = () => selectAgent(row.agent);
                          return (
                            <DataTableRow
                              key={row.agent}
                              id={`${ID}-row-${row.agent}`}
                              data-agent={row.agent}
                              data-status={row.status}
                              data-engine={row.engine ?? undefined}
                              divider={idx < table.rows.length - 1}
                              tabIndex={0}
                              role="link"
                              aria-label={fill(ACC_EVAL_ALL_OPEN_ARIA, { agent: row.agent })}
                              onClick={open}
                              onKeyDown={(e) => {
                                if (e.target !== e.currentTarget) return;
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  open();
                                }
                              }}
                              className={cn('cursor-pointer', ACC_ROW_FOCUS)}
                            >
                              <DataTableCell className="whitespace-nowrap">
                                <span className={ACC_CELL_TRUNCATE}>{row.agent}</span>
                              </DataTableCell>
                              <DataTableCell className="whitespace-nowrap">
                                <span className={ACC_CELL_TRUNCATE}>{row.datasetName ?? running?.datasetName ?? row.targetName ?? ADK_DATA_UNMEASURED}</span>
                              </DataTableCell>
                              <DataTableCell className="whitespace-nowrap text-ui-on-surface">
                                {row.envLabel ?? ADK_DATA_UNMEASURED}
                              </DataTableCell>
                              <DataTableCell numeric className="whitespace-nowrap tabular-nums text-ui-on-surface" data-col="score">
                                {formatRowScore(row, row.score)}
                              </DataTableCell>
                              <DataTableCell numeric className="whitespace-nowrap tabular-nums text-ui-on-surface" data-col="baseline">
                                {formatRowScore(row, row.baselineScore)}
                              </DataTableCell>
                              <DataTableCell>
                                {reason ? (
                                  <Tooltip content={reason}>
                                    <span className="inline-flex">{mark}</span>
                                  </Tooltip>
                                ) : (
                                  mark
                                )}
                              </DataTableCell>
                            </DataTableRow>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollX>
                  <InlineExpandMotion
                    shellRef={scrollXRef}
                    ids={table.rows.map((r) => r.agent)}
                    trigger={shown.length}
                    resetKey={resetKey}
                    queryItems={queryTableBodyRows}
                  />
                  {shown.length === 0 && (
                    <div id={`${ID}-no-match`} className="flex items-center justify-between gap-3 py-3">
                      <p className="body-medium text-ui-on-surface-variant">{ACC_EVAL_ALL_NO_MATCH}</p>
                      <button
                        id={`${ID}-clear`}
                        type="button"
                        className={ACC_TEXT_ACTION}
                        onClick={() => {
                          setSearch('');
                          setStatus(new Set());
                        }}
                      >
                        {ACC_O24_HOME_F_CLEAR}
                      </button>
                    </div>
                  )}
                </SectionCard>
                {hasMore && (
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-3 px-1">
                    <Button id={`${ID}-more`} {...ACC_CARD_BUTTON} onClick={showMore}>
                      {ACC_EVAL_ALL_SHOW_MORE}
                    </Button>
                  </div>
                )}
              </div>
            </TableSection>
          </div>
        )}
      </AsyncSurface>
    </PageFrame>
  );
};
