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
 * Datasets with no agent in scope:
 * every agent's datasets across the fleet, worst first (`regressed` > `failing` > `never-run` > `passing`), 50 rows at a
 * time with Show more. A dataset's status is its runs' verdict through the one owner (`evalVerdictOf`): the latest run's dataset says the agent's verdict, the one Home and Evaluations say.
 * Every agent in scope is a row; one with no dataset reads "No dataset yet".
 *
 * Scale invariants:
 * - Reads `useAllAgentsEvalModel` (the agents list (`useAgentRows`) + chunked `summarizeEvalRuns`), never `useFleet()`.
 * - Bounds `HubClient.listEvalDatasets` calls to at most the currently rendered page of agents (<= 50), never the whole fleet.
 * - Handles `sample_agent` / missing dataset endpoints cleanly as empty dataset lists.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useHref, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { ACC_CARD_BUTTON } from '../../../ui/shared/card.ts';
import { ACC_ROW_FOCUS, ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import type { StatusLink } from '../../../platform/shared/calm/StatusCard.tsx';
import { ACC_SECTIONS } from '../../../ui/shared/calm/calm.ts';
import { relativeTime } from '../../../platform/core/format.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { envKeyOf, envLabelOf } from '../../../platform/fleet/agentDeploymentsModel.ts';
import { datasetsPickStatuses } from '../../navigation/moduleMetrics.ts';
import { useScope, useScopeLabel } from '../../../platform/navigation/scope.ts';
import { ADK_ENV_ALL, EnvFilter } from '../../../platform/shared/EnvPicker.tsx';
import { RangeMenu, RANGE_MS, type RangeOption } from '../../../platform/shared/RangeMenu.tsx';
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
import type { EvalDatasetSummary, EvalRunListDoc } from '../../../hub/index.ts';
import { pickableFilter } from '../../../platform/evals/runsShared.tsx';
import { evalDatasetsListQuery } from '../../../platform/evals/evalDatasetList.ts';
import { datasetDisplayLabel, datasetRowKey, datasetRunKeys } from '../../../platform/evals/datasetIdentity.ts';
import { decodeEvalRunsDoc } from '../../../platform/evals/evalRunModel.ts';
import { evalVerdictOf, runCountedTotal } from '../../../platform/evals/evalVerdict.ts';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import {
  ALL_AGENTS_EVAL_PAGE_SIZE,
  EVAL_ALL_DEFAULT_RANGE,
  useAllAgentsEvalModel,
  type AllAgentsEvalRow,
  type EvalAllRange,
} from '../../../platform/fleet/allAgentsRunsModel.ts';
import {
  ADK_DATA_UNMEASURED,
  ADK_NAV_DATASETS,
  ADK_PAGE_LOAD_FAILED,
  accOpenDetail,
  ACC_O24_HOME_F_CLEAR,
} from '../../../copy.ts';
import {
  ACC_DATASETS_ALL_COL_AGENT,
  ACC_DATASETS_ALL_COL_CASES,
  ACC_DATASETS_ALL_COL_DATASET,
  ACC_DATASETS_ALL_COL_ENV,
  ACC_DATASETS_ALL_COL_LAST_RUN,
  ACC_DATASETS_ALL_COL_STATUS,
  ACC_DATASETS_ALL_LOADING,
  ACC_DATASETS_ALL_NONE_YET,
  ACC_DATASETS_ALL_NO_MATCH,
  ACC_DATASETS_ALL_OPEN_ARIA,
  ACC_DATASETS_ALL_SEARCH,
  ACC_DATASETS_ALL_SECTION,
  ACC_DATASETS_START_BODY,
  ACC_DATASETS_START_CMD_LIST,
  ACC_DATASETS_START_TITLE,
  ACC_EVAL_ALL_SHOW_MORE,
  ACC_EVAL_RANGE_24H,
  ACC_EVAL_RANGE_30D,
  ACC_EVAL_RANGE_7D,
  ACC_EVAL_VERDICT_FAILING,
  ACC_EVAL_VERDICT_NEVER_RUN,
  ACC_EVAL_VERDICT_PASSING,
  ACC_EVAL_VERDICT_REGRESSED,
  ACC_EVAL_SUMMARY_LOAD_FAILED,
  ADK_EXP_STATUS_FINISHED,
  accDatasetsAllPartialFailed,
  accEvalSummaryPartialFailed,
} from '../../../copy/eval.ts';

const ID = 'adk-datasets-all';

/** The datasets table while the fleet's datasets load: the loaded table's columns, a bone per cell. */
const ALL_DATASETS_SKELETON_COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'agent', label: ACC_DATASETS_ALL_COL_AGENT, shrink: true, width: 136 },
  { key: 'dataset', label: ACC_DATASETS_ALL_COL_DATASET, shrink: true, width: 120 },
  { key: 'env', label: ACC_DATASETS_ALL_COL_ENV, width: 72 },
  { key: 'cases', label: ACC_DATASETS_ALL_COL_CASES, numeric: true, width: 32 },
  { key: 'last', label: ACC_DATASETS_ALL_COL_LAST_RUN, width: 96 },
  { key: 'status', label: ACC_DATASETS_ALL_COL_STATUS, width: 72 },
];
/** Max agents whose `listEvalDatasets` is queried on the first page. */
export const DATASETS_HUB_READ_CAP = 50;

/** A dataset's runs' verdict (`evalVerdictOf`), or Never run: the words Evaluations and Home say for the same runs. */
export type AllAgentsDatasetStatus = 'regressed' | 'failing' | 'never-run' | 'passing' | 'finished';

const STATUS_RANK: Record<AllAgentsDatasetStatus, number> = {
  regressed: 0,
  failing: 1,
  'never-run': 2,
  passing: 3,
  finished: 4,
};

const STATUS_META: Record<AllAgentsDatasetStatus, { tone: PageStatusTone; label: string }> = {
  regressed: { tone: 'error', label: ACC_EVAL_VERDICT_REGRESSED },
  failing: { tone: 'error', label: ACC_EVAL_VERDICT_FAILING },
  'never-run': { tone: 'neutral', label: ACC_EVAL_VERDICT_NEVER_RUN },
  passing: { tone: 'positive', label: ACC_EVAL_VERDICT_PASSING },
  finished: { tone: 'neutral', label: ADK_EXP_STATUS_FINISHED },
};

const RANGES: readonly RangeOption<EvalAllRange>[] = [
  { value: '24h', label: ACC_EVAL_RANGE_24H },
  { value: '7d', label: ACC_EVAL_RANGE_7D },
  { value: '30d', label: ACC_EVAL_RANGE_30D },
];

interface AllAgentsDatasetRow {
  key: string;
  agent: string;
  datasetName: string | null;
  envLabel: string | null;
  caseCount: number | null;
  lastRunAt: number | null;
  status: AllAgentsDatasetStatus;
}

/**
 * A dataset's status from its own runs through the one verdict owner. The latest run's dataset (`primary`) reads the
 * agent's whole document, so it says exactly the agent's verdict; any other dataset reads its own runs.
 */
function statusOfDataset(doc: EvalRunListDoc | undefined, datasetRuns: readonly unknown[], primary: boolean): AllAgentsDatasetStatus {
  const fact = primary ? evalVerdictOf(doc) : evalVerdictOf({ ...(doc ?? {}), runs: [...datasetRuns] } as EvalRunListDoc);
  return fact?.verdict ?? 'never-run';
}

/** `configured` is the Datasets and Cases cards' drill, `none` the Agents without a dataset card's (exact rows). */
type DatasetStatusFilter = 'all' | 'configured' | 'none' | AllAgentsDatasetStatus;

const VALID_DATASET_FILTERS: ReadonlySet<DatasetStatusFilter> = new Set([
  'all',
  'configured',
  'none',
  'regressed',
  'failing',
  'never-run',
  'passing',
  'finished',
]);

export const AllAgentsDatasets: React.FC = () => {
  const scope = useScope();
  const scopeLabel = useScopeLabel();
  const navigate = useAppNavigate();
  const [params, setParams] = useSearchParams();
  const rootHref = useHref('/');
  const [range, setRange] = useState<EvalAllRange>(EVAL_ALL_DEFAULT_RANGE);
  const rawEnv = params.get('env');
  const env = rawEnv ? envLabelOf(envKeyOf(rawEnv)) : ADK_ENV_ALL;
  const rawStatus = params.get('status');
  const statusFilter: DatasetStatusFilter =
    rawStatus && VALID_DATASET_FILTERS.has(rawStatus as DatasetStatusFilter)
      ? (rawStatus as DatasetStatusFilter)
      : 'all';
  const [search, setSearch] = useState(() => params.get('find') ?? '');
  const [now] = useState(() => Date.now());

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

  const setStatusFilter = useCallback(
    (nextStatus: DatasetStatusFilter) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextStatus === 'all') next.delete('status');
          else next.set('status', nextStatus);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const hub = useHubClient();
  const team = scope.kind === 'team' ? scope.team : null;
  // Pass unset `range` to `useAllAgentsEvalModel` so `never-run` and `stale (>7d)` datasets are always visible,
  // while `range` filters active runs when chosen or narrows recent activity.
  const model = useAllAgentsEvalModel({ team, env });

  // Bounded `listEvalDatasets` read for at most the top `DATASETS_HUB_READ_CAP` agents.
  const hubCandidateAgents = useMemo(
    () => model.rows.slice(0, DATASETS_HUB_READ_CAP).map((r) => r.agent),
    [model.rows],
  );
  const hubReadsReady = !model.isLoading && !model.isSummaryLoading && !model.error;
  const hubDatasetReads = useQueries({
    queries: hubCandidateAgents.map((agent) => ({
      ...evalDatasetsListQuery(hub, agent),
      select: (doc: { datasets: EvalDatasetSummary[] }) => doc.datasets,
      enabled: hubReadsReady,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const isDatasetsLoading = hubReadsReady && hubDatasetReads.some((q) => q.isPending);
  const failedDatasetReads = hubDatasetReads.filter((q) => q.isError);
  const firstDatasetError = (failedDatasetReads[0]?.error as Error | null) ?? null;

  const hubDatasetsByAgent = useMemo(() => {
    const map = new Map<string, EvalDatasetSummary[]>();
    hubCandidateAgents.forEach((agent, idx) => {
      const entries = hubDatasetReads[idx]?.data;
      if (entries && entries.length > 0) map.set(agent, entries);
    });
    return map;
  }, [hubCandidateAgents, hubDatasetReads]);

  const { allRows, hasAnyDatasetOrEval } = useMemo(() => {
    const out: AllAgentsDatasetRow[] = [];
    let anyConfigured = false;

    const pushAgentRows = (evalRow: AllAgentsEvalRow) => {
      const { agent, envLabel } = evalRow;
      const summaryDoc = model.summariesByAgent[agent];
      const rawRuns: readonly unknown[] = Array.isArray(summaryDoc?.runs) ? summaryDoc.runs : [];
      // Controls say nothing of the agent's datasets (`evalVerdictOf` leaves them out too).
      const summaryRuns = decodeEvalRunsDoc(summaryDoc)
        .runs.filter((r) => r.finished && !r.isControl)
        .sort((a, b) => b.atMs - a.atMs || b.at.localeCompare(a.at));
      const latestId = summaryRuns[0]?.runId ?? null;
      const hubSets = hubDatasetsByAgent.get(agent) ?? [];

      if (hubSets.length > 0 || summaryRuns.length > 0) {
        anyConfigured = true;
        const byDataset = new Map<
          string,
          { name: string; caseCount: number | null; lastRunAt: number | null; isPrimary: boolean; runIds: Set<string> }
        >();

        const hubIdCounts = new Map<string, number>();
        for (const hs of hubSets) hubIdCounts.set(hs.id, (hubIdCounts.get(hs.id) ?? 0) + 1);
        const hubKeyOf = (hs: EvalDatasetSummary) => datasetRowKey(hs, hubSets);
        for (const hs of hubSets) {
          byDataset.set(hubKeyOf(hs), {
            name: datasetDisplayLabel(hs, hubSets),
            caseCount: hs.case_count,
            lastRunAt: null,
            isPrimary: false,
            runIds: new Set(),
          });
        }
        const aliasToKey = new Map<string, string>();
        for (const hs of hubSets) {
          if ((hubIdCounts.get(hs.id) ?? 0) > 1) continue;
          const canonicalKey = hubKeyOf(hs);
          for (const alias of datasetRunKeys(hs, hubSets)) {
            if (alias !== canonicalKey && !byDataset.has(alias)) {
              aliasToKey.set(alias, canonicalKey);
            }
          }
        }
        // Every run names its dataset, so each run's dataset is a row here.
        for (const sr of summaryRuns) {
          const rawKey = sr.dataset.id || sr.dataset.name || sr.experimentName || 'default';
          const dsKey = byDataset.has(rawKey) ? rawKey : (aliasToKey.get(rawKey) ?? rawKey);
          const dsName = sr.dataset.name || sr.experimentName || sr.displayName || sr.runId;
          const existing = byDataset.get(dsKey);
          const atMs = sr.atMs || null;
          const info = existing ?? { name: dsName, caseCount: null, lastRunAt: null, isPrimary: false, runIds: new Set<string>() };
          const total = runCountedTotal(sr);
          if (info.caseCount === null && total > 0) info.caseCount = total;
          if (atMs !== null && (info.lastRunAt === null || atMs > info.lastRunAt)) info.lastRunAt = atMs;
          if (sr.runId === latestId) info.isPrimary = true;
          info.runIds.add(sr.runId);
          if (!existing) byDataset.set(dsKey, info);
        }

        for (const [dsKey, info] of byDataset) {
          const datasetRuns = rawRuns.filter((r) => info.runIds.has(String((r as { run_id?: unknown } | null)?.run_id)));
          const st = statusOfDataset(summaryDoc, datasetRuns, info.isPrimary);
          out.push({
            key: `${agent}:${dsKey}`,
            agent,
            datasetName: info.name,
            envLabel,
            caseCount: info.caseCount,
            lastRunAt: info.lastRunAt,
            status: st,
          });
        }
        return;
      }

      out.push({
        key: `${agent}:none`,
        agent,
        datasetName: null,
        envLabel,
        caseCount: null,
        lastRunAt: null,
        status: 'never-run',
      });
    };

    for (const r of model.rows) pushAgentRows(r);

    out.sort((a, b) => {
      const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (rankDiff !== 0) return rankDiff;
      return a.agent.localeCompare(b.agent) || (a.datasetName ?? '').localeCompare(b.datasetName ?? '');
    });

    return { allRows: out, hasAnyDatasetOrEval: anyConfigured || model.hasAnyEval };
  }, [model.rows, model.summariesByAgent, model.hasAnyEval, hubDatasetsByAgent]);

  const rangeFilteredRows = useMemo(() => {
    const sinceMs = now - RANGE_MS[range];
    return allRows.filter((r) => {
      // Rows under the bar and rows with no run always stay; `range` narrows `passing`/`finished` datasets by `lastRunAt`.
      if (r.status !== 'passing' && r.status !== 'finished') return true;
      return r.lastRunAt === null || r.lastRunAt >= sinceMs;
    });
  }, [allRows, now, range]);

  const counts = useMemo(() => {
    const c: Record<AllAgentsDatasetStatus, number> = { regressed: 0, failing: 0, 'never-run': 0, passing: 0, finished: 0 };
    for (const r of rangeFilteredRows) c[r.status] += 1;
    return c;
  }, [rangeFilteredRows]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rangeFilteredRows.filter((r) => {
      if (statusFilter === 'configured') {
        if (r.datasetName === null) return false;
      } else if (statusFilter === 'none') {
        if (r.datasetName !== null) return false;
      } else if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        r.agent.toLowerCase().includes(needle) ||
        (r.datasetName?.toLowerCase().includes(needle) ?? false) ||
        (r.envLabel?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [rangeFilteredRows, statusFilter, search]);

  const resetKey = `${range}|${env}|${statusFilter}|${search}`;
  const { visible: shown, hasMore, showMore } = useIncrementalList(filtered, {
    pageSize: ALL_AGENTS_EVAL_PAGE_SIZE,
    resetKey,
  });
  const scrollXRef = useRef<HTMLDivElement | null>(null);

  const openRow = (row: AllAgentsDatasetRow) => navigate(ROUTES.DEV_TOOLS_ADK_DATASETS, { app: row.agent });

  const configuredStatuses = useMemo(
    () => new Set(rangeFilteredRows.filter((r) => r.datasetName !== null).map((r) => r.status)),
    [rangeFilteredRows],
  );

  // The status filter is a header filter on the Status column. It keeps the URL's
  // `status` value: `configured` (the Datasets key metric's link) checks every status a configured dataset has.
  const statusPicked: Set<string> =
    statusFilter === 'all'
      ? new Set()
      : statusFilter === 'configured'
        ? new Set(configuredStatuses)
        : statusFilter === 'none'
          ? new Set(['never-run'])
          : new Set([statusFilter]);
  const statusSpec: HeaderFilterSpec = {
    id: 'status',
    label: ACC_DATASETS_ALL_COL_STATUS,
    options: [
      // The words the column shows, each counted on the rows that show it.
      { id: 'regressed', label: ACC_EVAL_VERDICT_REGRESSED, count: counts.regressed },
      { id: 'failing', label: ACC_EVAL_VERDICT_FAILING, count: counts.failing },
      { id: 'never-run', label: ACC_EVAL_VERDICT_NEVER_RUN, count: counts['never-run'] },
      { id: 'passing', label: ACC_EVAL_VERDICT_PASSING, count: counts.passing },
      { id: 'finished', label: ADK_EXP_STATUS_FINISHED, count: counts.finished },
    ].filter((o) => o.count > 0 || statusPicked.has(o.id)),
    picked: statusPicked,
    onChange: (next) => {
      if (!next.size) return setStatusFilter('all');
      const added = [...next].find((v) => !statusPicked.has(v));
      setStatusFilter((added ?? [...next][0]) as DatasetStatusFilter);
    },
  };
  // The kit draws the table: the same columns and look, widths fitted to the rows it shows
  // (a fleet holds thousands of agents: measuring every row would draw them all once). No sort and no resize edge, as before; the Status filter stays in its header.
  const columns: TableColumn<AllAgentsDatasetRow>[] = [
    { key: 'agent', label: ACC_DATASETS_ALL_COL_AGENT, shrink: true },
    { key: 'dataset', label: ACC_DATASETS_ALL_COL_DATASET, shrink: true },
    { key: 'env', label: ACC_DATASETS_ALL_COL_ENV },
    { key: 'cases', label: ACC_DATASETS_ALL_COL_CASES, numeric: true },
    { key: 'last', label: ACC_DATASETS_ALL_COL_LAST_RUN },
    { key: 'status', label: ACC_DATASETS_ALL_COL_STATUS, filter: pickableFilter(statusSpec) },
  ];
  const table = useTable({
    id: `${ID}-table`,
    columns,
    rows: shown,
    rowKey: (r) => r.key,
    measureKey: (r) => `${r.key}|${r.datasetName ?? ''}|${r.envLabel ?? ''}|${r.caseCount ?? ''}|${r.lastRunAt ?? ''}|${r.status}`,
    initialSort: null,
    resize: false,
  });
  const { tableRef } = table;

  const [kpiStored, setKpis] = usePageKeyMetrics('datasets-pick');
  const kpiCatalog = useMemo(
    () => keyMetricsEntriesOf(datasetsPickStatuses(`${ID}-kpis`, rangeFilteredRows, model.rows.length), `${ID}-kpis`),
    [rangeFilteredRows, model.rows.length],
  );
  const kpiCatalogKeys = useMemo(() => kpiCatalog.map((e) => e.key), [kpiCatalog]);
  const kpiCardLink = useCallback(
    (entry: KeyMetricsEntry): StatusLink | undefined => {
      const targetStatus: DatasetStatusFilter | null =
        entry.key === 'datasets' || entry.key === 'cases' ? 'configured' : entry.key === 'without' ? 'none' : null;
      if (!targetStatus) return undefined;
      const next = new URLSearchParams(params);
      next.set('status', targetStatus);
      const q = next.toString();
      const raw = q ? `${ROUTES.DEV_TOOLS_ADK_DATASETS}?${q}` : ROUTES.DEV_TOOLS_ADK_DATASETS;
      const base = rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
      return {
        href: `${base}${raw}`,
        label: accOpenDetail(entry.status.title),
        onOpen: () => setStatusFilter(targetStatus),
      };
    },
    [params, rootHref, setStatusFilter],
  );

  const retryFailedDatasets = useCallback(() => {
    for (const q of hubDatasetReads) {
      if (q.isError) void q.refetch();
    }
  }, [hubDatasetReads]);
  const retryAll = useCallback(() => {
    model.refetch();
    retryFailedDatasets();
  }, [model, retryFailedDatasets]);

  const datasetsPending = model.isLoading || ((model.isSummaryLoading || isDatasetsLoading) && !hasAnyDatasetOrEval);
  const partialError = model.partialError ?? (!isDatasetsLoading ? firstDatasetError : null);
  const datasetsSource: AsyncSource<AllAgentsDatasetRow[], Error> = {
    data: datasetsPending || model.error ? undefined : allRows,
    isPending: datasetsPending,
    isFetching: model.isSummaryLoading || isDatasetsLoading,
    error: model.error,
    partialError,
    retry: retryAll,
    isEmpty: () => !hasAnyDatasetOrEval,
  };

  return (
    <PageFrame
      id="adk-datasets"
      title={ADK_NAV_DATASETS}
      scopeLabel={scopeLabel}
      controls={
        hasAnyDatasetOrEval ? (
          <RangeMenu
            id={`${ID}-range`}
            value={range}
            options={RANGES}
            onChange={setRange}
          />
        ) : undefined
      }
      environment={
        hasAnyDatasetOrEval ? <EnvFilter id={`${ID}-env`} envs={model.envs} value={env} onChange={setEnv} /> : undefined
      }
    >
      <AsyncSurface
        id={ID}
        source={datasetsSource}
        resetKey={team?.id ?? 'all'}
        loading={{
          id: `${ID}-loading`,
          shape: 'table',
          label: ACC_DATASETS_ALL_LOADING,
          table: { title: ACC_DATASETS_ALL_SECTION, columns: ALL_DATASETS_SKELETON_COLUMNS },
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
          scene: 'datasets',
          scope: 'page',
          title: ACC_DATASETS_START_TITLE,
          body: ACC_DATASETS_START_BODY,
          command: ACC_DATASETS_START_CMD_LIST,
        }}
      >
        {(_rows, meta) => (
          <div className={ACC_SECTIONS} data-module-page={ID}>
            {meta.partialError && (
              <ErrorState
                id={`${ID}-partial-error`}
                scope="inline"
                nested
                message={
                  model.partialError
                    ? model.failedSummaryAgents.length > 0
                      ? accEvalSummaryPartialFailed(model.failedSummaryAgents, model.partialError.message)
                      : fill(ACC_EVAL_SUMMARY_LOAD_FAILED, { message: model.partialError.message })
                    : accDatasetsAllPartialFailed(failedDatasetReads.length, meta.partialError.message)
                }
                onRetry={model.partialError ? retryAll : retryFailedDatasets}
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
              title={ACC_DATASETS_ALL_SECTION}
              count={filtered.length}
              actions={
                <ExpandableSearch
                  id={`${ID}-search`}
                  value={search}
                  onChange={setSearch}
                  placeholder={ACC_DATASETS_ALL_SEARCH}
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
                          const open = () => openRow(row);
                          return (
                            <DataTableRow
                              key={row.key}
                              id={`${ID}-row-${idx}`}
                              data-row-key={row.key}
                              data-agent={row.agent}
                              data-dataset={row.datasetName ?? ''}
                              data-status={row.status}
                              divider={idx < table.rows.length - 1}
                              tabIndex={0}
                              role="link"
                              aria-label={fill(ACC_DATASETS_ALL_OPEN_ARIA, { agent: row.agent })}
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
                                <span className={ACC_CELL_TRUNCATE}>{row.datasetName ?? ACC_DATASETS_ALL_NONE_YET}</span>
                              </DataTableCell>
                              <DataTableCell className="whitespace-nowrap text-ui-on-surface">
                                {row.envLabel ?? ADK_DATA_UNMEASURED}
                              </DataTableCell>
                              <DataTableCell numeric className="whitespace-nowrap tabular-nums text-ui-on-surface" data-col="cases">
                                {row.caseCount !== null ? row.caseCount : ADK_DATA_UNMEASURED}
                              </DataTableCell>
                              <DataTableCell className="whitespace-nowrap tabular-nums text-ui-on-surface">
                                {row.lastRunAt !== null ? relativeTime(row.lastRunAt) : ADK_DATA_UNMEASURED}
                              </DataTableCell>
                              <DataTableCell>
                                <PageStatusMark tone={st.tone} label={st.label} />
                              </DataTableCell>
                            </DataTableRow>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollX>
                  <InlineExpandMotion
                    shellRef={scrollXRef}
                    ids={table.rows.map((r) => r.key)}
                    trigger={shown.length}
                    resetKey={resetKey}
                    queryItems={queryTableBodyRows}
                  />
                  {shown.length === 0 && (
                    <div id={`${ID}-no-match`} className="flex items-center justify-between gap-3 py-3">
                      <p className="body-medium text-ui-on-surface-variant">{ACC_DATASETS_ALL_NO_MATCH}</p>
                      <button
                        id={`${ID}-clear`}
                        type="button"
                        className={ACC_TEXT_ACTION}
                        onClick={() => {
                          setSearch('');
                          setStatusFilter('all');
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
