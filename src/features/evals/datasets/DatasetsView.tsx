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

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { isFixtureTransport } from '../../../hub/index.ts';
import { relativeTime } from '../../../platform/core/format.ts';
import { mapEvalDatasets, type AdkDatasetEntry } from '../../../platform/core/hubMappers.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { evalDatasetDetailQuery, evalDatasetsListQuery } from '../../../platform/evals/evalDatasetList.ts';
import { datasetDisplayLabel, datasetRowKey, datasetRunKeys } from '../../../platform/evals/datasetIdentity.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { evalMetricDisplay, headlineOf, runDisplayName } from '../../../platform/evals/experimentStats.ts';
import { ROW_CLASS, pickableFilter, singlePickFilter, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { useHubClient } from '../../../platform/query/index.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { useParams } from '../../../platform/core/state.ts';
import { useScope, useScopeLabel } from '../../../platform/navigation/scope.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ErrorState, PageFrame, ScrollX, type PageLoadingTable } from '../../../platform/shared/PageFrame.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { DASH, RunStatus, runStatusSortRank } from '../experiments/ExperimentBits.tsx';
import { useExperimentsData } from '../experiments/useExperimentsView.tsx';
import { CreateDatasetDialog } from '../dialogs/CreateDatasetDialog.tsx';
import { useRunEvalLauncher } from '../dialogs/runEvalLauncher.tsx';
import { AllAgentsDatasets } from './AllAgentsDatasets.tsx';
import { DATASET_DETAIL_ID, DatasetDetail } from './DatasetDetail.tsx';
import { datasetRunsOf } from './datasetDetailModel.ts';
import {
  ACC_NAV_SEARCH,
  ACC_O24_HOME_F_CLEAR,
  ADK_DATASETS_COL_UPDATED,
  ADK_DATASETS_EMPTY_TITLE,
  ADK_DATASETS_FORMAT,
  ADK_DATASETS_LOAD_FAILED,
  ADK_EVAL_CASES,
  ADK_NAV_DATASETS,
  ADK_PAGE_LOADING,
  LABEL_DESCRIPTION,
  LABEL_NAME,
} from '../../../copy.ts';
import {
  ACC_DATASET_NEW_ACTION,
  ACC_DATASETS_AGENT_EMPTY_BODY,
  ACC_DATASETS_START_CMD_LIST,
  ACC_DS_CASE_ADD_ACTION,
  ACC_DS_COL_LATEST,
  ACC_DS_COL_RUNS,
  ACC_DS_DIR_NO_MATCH,
  ACC_DS_DIR_SEARCH,
  ACC_DS_OPEN_ARIA,
  ACC_EVAL_RUN_ACTION,
} from '../../../copy/eval.ts';

const DATASETS_ID = 'adk-datasets';
const ID = `${DATASETS_ID}-list`;

const DIRECTORY_LOADING_COLUMNS: PageLoadingTable['columns'] = [
  { key: 'name', label: LABEL_NAME, width: 32 },
  { key: 'description', label: LABEL_DESCRIPTION, fill: true, width: 64 },
  { key: 'format', label: ADK_DATASETS_FORMAT, width: 28 },
  { key: 'cases', label: ADK_EVAL_CASES, numeric: true, width: 16 },
  { key: 'runs', label: ACC_DS_COL_RUNS, numeric: true, width: 16 },
  { key: 'updated', label: ADK_DATASETS_COL_UPDATED, width: 24 },
];

interface DatasetSummaryRow {
  entry: AdkDatasetEntry;
  key: string;
  label: string;
  latestRun: EvalRun | undefined;
  latestScoreTip: string;
  runCount: number;
}

const DatasetDirectoryRow: React.FC<{
  item: DatasetSummaryRow;
  columns: readonly TableColumn<DatasetSummaryRow>[];
  divider: boolean;
  onOpen: () => void;
  onPrefetch?: () => void;
}> = ({ item, columns, divider, onOpen, onPrefetch }) => {
  const open = useRowOpen(onOpen, onPrefetch);
  const { entry, label, latestRun, latestScoreTip, runCount } = item;
  const cells: Record<string, React.ReactNode> = {
    name: <TruncatedText text={label} focusable={false} />,
    description: entry.description ? <TruncatedText text={entry.description} focusable={false} /> : DASH,
    format: entry.format || DASH,
    latest: latestRun ? (
      <Tooltip content={latestScoreTip}>
        <span className="inline-flex">
          <RunStatus exp={latestRun} />
        </span>
      </Tooltip>
    ) : (
      DASH
    ),
    cases: <span className="tabular-nums">{entry.caseCount ?? DASH}</span>,
    runs: <span className="tabular-nums">{runCount}</span>,
    updated: entry.updatedAt !== null ? relativeTime(entry.updatedAt) : DASH,
  };
  return (
    <DataTableRow
      id={`${ID}-row-${item.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
      data-dataset-id={entry.id}
      className={ROW_CLASS}
      divider={divider}
      aria-label={fill(ACC_DS_OPEN_ARIA, { name: label })}
      onClick={open.onClick}
      {...open.props}
    >
      {columns.map((c) => (
        <DataTableCell
          key={c.key}
          data-col={c.key}
          numeric={c.numeric}
          className={c.key === 'name' || c.key === 'description' ? '!h-12' : '!h-12 whitespace-nowrap'}
        >
          {cells[c.key]}
        </DataTableCell>
      ))}
    </DataTableRow>
  );
};

/**
 * DatasetsView: 2-screen Datasets hub.
 * Screen 1 shows a searchable directory across the agent's datasets; clicking a row opens
 * `?dataset=<key>` into `DatasetDetail` (Screen 2) with a back breadcrumb to Datasets.
 * Falls back to AllAgentsDatasets when not scoped to an agent.
 */
export const DatasetsView: React.FC = () => {
  const scope = useScope();
  const { app } = useParams();
  if (!app && scope.kind !== 'agent') {
    return <AllAgentsDatasets />;
  }
  return <DatasetsPage key={app} app={app} />;
};

const DatasetsPage: React.FC<{ app: string }> = ({ app }) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const hubAgents = useHubAgents({ includeUnlisted: false });
  const { app: urlApp, params, update } = useParams();
  const scope = useScope();
  const rawScopeLabel = useScopeLabel();
  const scopeLabel = scope.kind === 'agent' ? rawScopeLabel : (urlApp || rawScopeLabel);
  const [createOpen, setCreateOpen] = useState(false);
  const [addCaseOpen, setAddCaseOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState('all');

  const datasets = useQuery({
    ...evalDatasetsListQuery(hub, agentId(app)),
    select: mapEvalDatasets,
    enabled: !!app,
  });
  const runs = useExperimentsData(app, !!app, true);
  const rows = useMemo(() => datasets.data ?? [], [datasets.data]);
  const agentRows = hubAgents.data?.rows ?? [];

  const wanted = params.get('dataset');
  const matched = useMemo(() => {
    if (!wanted) return null;
    return (
      rows.find((d) => datasetRowKey(d, rows) === wanted) ??
      rows.find((d) => d.id === wanted) ??
      rows.find((d) => datasetRunKeys(d, rows).includes(wanted)) ??
      null
    );
  }, [rows, wanted]);

  const unknown = Boolean(wanted && datasets.data && !datasets.isFetching && !matched);
  useEffect(() => {
    if (unknown) update({ dataset: null, case: null, tab: null });
  }, [unknown, update]);

  const launcher = useRunEvalLauncher(app, agentRows, !hubAgents.isLoading, matched?.id ?? null);
  const canCreate = launcher.gate.allowed && Boolean(hub.createEvalDataset);
  const canAdd = launcher.gate.allowed && Boolean(hub.addEvalDatasetCase);
  const canRemove = launcher.gate.allowed && Boolean(hub.removeEvalDatasetCase);

  const summaryRows = useMemo<DatasetSummaryRow[]>(() => {
    const model = runs.model;
    return rows.map((entry) => {
      const dsRuns = model ? datasetRunsOf(model, entry.id, datasetRunKeys(entry, rows)) : null;
      const runList = dsRuns?.runs ?? [];
      const latestRun = runList.find((r) => r.finished) ?? runList[0];
      const headline = dsRuns ? headlineOf(dsRuns.metrics, null) : '';
      let latestScoreTip = latestRun ? runDisplayName(latestRun) : '';
      if (latestRun && model && headline) {
        const s = model.stats(latestRun, headline).score;
        if (s !== null) latestScoreTip = `${latestScoreTip}: ${evalMetricDisplay(runList, headline, s).formatted}`;
      }
      return {
        entry,
        key: datasetRowKey(entry, rows),
        label: datasetDisplayLabel(entry, rows),
        latestRun,
        latestScoreTip,
        runCount: runList.length,
      };
    });
  }, [rows, runs.model]);

  const hasDescription = useMemo(() => rows.some((d) => Boolean(d.description)), [rows]);
  const hasLatestRun = useMemo(() => summaryRows.some((r) => Boolean(r.latestRun)), [summaryRows]);

  const formatOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of summaryRows) {
      if (r.entry.format) counts.set(r.entry.format, (counts.get(r.entry.format) ?? 0) + 1);
    }
    return [...counts.keys()].sort().map((fmt) => ({ id: fmt, label: fmt, count: counts.get(fmt)! }));
  }, [summaryRows]);

  const filteredSummaryRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaryRows.filter((item) => {
      if (formatFilter !== 'all' && item.entry.format !== formatFilter) return false;
      if (!q) return true;
      const haystack = [item.label, item.entry.id, item.entry.name, item.entry.description, item.entry.format, item.entry.path ?? '']
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [formatFilter, search, summaryRows]);

  const directoryColumns = useMemo<TableColumn<DatasetSummaryRow>[]>(() => {
    const cols: TableColumn<DatasetSummaryRow>[] = [
      { key: 'name', label: LABEL_NAME, shrink: true, floor: 120, value: (r) => r.label },
      ...(hasDescription ? [{ key: 'description', label: LABEL_DESCRIPTION, fill: true, floor: 180, value: (r: DatasetSummaryRow) => r.entry.description || null }] : []),
      {
        key: 'format',
        label: ADK_DATASETS_FORMAT,
        shrink: true,
        value: (r) => r.entry.format || null,
        ...(formatOptions.length >= 2
          ? { filter: pickableFilter(singlePickFilter(`${ID}-table-filter-format`, ADK_DATASETS_FORMAT, formatFilter, formatOptions, setFormatFilter)) }
          : {}),
      },
      ...(hasLatestRun
        ? [{ key: 'latest', label: ACC_DS_COL_LATEST, shrink: true, value: (r: DatasetSummaryRow) => (r.latestRun ? runStatusSortRank(r.latestRun) : -1), descendingFirst: true }]
        : []),
      { key: 'cases', label: ADK_EVAL_CASES, numeric: true, value: (r) => r.entry.caseCount, descendingFirst: true },
      { key: 'runs', label: ACC_DS_COL_RUNS, numeric: true, value: (r) => r.runCount, descendingFirst: true },
      { key: 'updated', label: ADK_DATASETS_COL_UPDATED, shrink: true, value: (r) => r.entry.updatedAt, descendingFirst: true },
    ];
    return cols;
  }, [formatFilter, formatOptions, hasDescription, hasLatestRun]);

  const { tableRef, ...tableParts } = useTable({
    id: `${ID}-table`,
    columns: directoryColumns,
    rows: filteredSummaryRows,
    rowKey: (r) => r.key,
    initialSort: null,
    resize: false,
  });
  const table = { ...tableParts, tableRef };

  if (matched) {
    const runEvalButton =
      launcher.gate.allowed || launcher.gate.reason ? (
        launcher.gate.reason ? (
          <Tooltip content={launcher.gate.reason} placement="bottom" align="center">
            <span className="inline-flex">
              <Button
                id={`${DATASETS_ID}-run-eval`}
                type="button"
                variant="tonal-kit"
                size="ui-small"
                icon={<Icon>play_arrow</Icon>}
                disabled={!launcher.gate.allowed}
                onClick={launcher.open}
              >
                {ACC_EVAL_RUN_ACTION}
              </Button>
            </span>
          </Tooltip>
        ) : (
          <Button
            id={`${DATASETS_ID}-run-eval`}
            type="button"
            variant="tonal-kit"
            size="ui-small"
            icon={<Icon>play_arrow</Icon>}
            onClick={launcher.open}
          >
            {ACC_EVAL_RUN_ACTION}
          </Button>
        )
      ) : null;

    const addCaseButton = canAdd ? (
      <Button id={`${DATASET_DETAIL_ID}-add-case`} type="button" variant="accent" size="ui-small" onClick={() => setAddCaseOpen(true)}>
        {ACC_DS_CASE_ADD_ACTION}
      </Button>
    ) : undefined;

    return (
      <PageFrame
        id={DATASETS_ID}
        title={datasetDisplayLabel(matched, rows)}
        scopeLabel={scopeLabel}
        back={{ onClick: () => update({ dataset: null, case: null, tab: null }) }}
        controls={runEvalButton}
        primary={addCaseButton}
      >
        {launcher.progress}
        <DatasetDetail
          key={datasetRowKey(matched, rows)}
          app={app}
          entry={matched}
          allDatasets={rows}
          params={params}
          update={update}
          runs={runs}
          canAdd={canAdd}
          canRemove={canRemove}
          addOpen={addCaseOpen}
          onCloseAdd={() => setAddCaseOpen(false)}
        />
        {launcher.host}
      </PageFrame>
    );
  }

  const datasetsSource: AsyncSource<AdkDatasetEntry[], Error> = {
    data: datasets.data,
    isPending: !app || datasets.isPending,
    isFetching: datasets.isFetching,
    error: (datasets.error as Error | null) ?? null,
    retry: () => void datasets.refetch(),
    isEmpty: (list) => list.length === 0,
  };

  return (
    <PageFrame
      id={DATASETS_ID}
      title={ADK_NAV_DATASETS}
      scopeLabel={scopeLabel}
      actions={
        rows.length > 0 ? (
          <ExpandableSearch
            id={`${ID}-search`}
            value={search}
            onChange={setSearch}
            placeholder={ACC_NAV_SEARCH}
            ariaLabel={ACC_DS_DIR_SEARCH}
          />
        ) : undefined
      }
      primary={
        canCreate ? (
          <Button id="adk-datasets-new-action" type="button" variant="accent" size="ui-small" onClick={() => setCreateOpen(true)}>
            {ACC_DATASET_NEW_ACTION}
          </Button>
        ) : undefined
      }
    >
      <AsyncSurface
        id={ID}
        source={datasetsSource}
        resetKey={app}
        loading={{ id: `${DATASETS_ID}-loading`, shape: 'table', label: ADK_PAGE_LOADING, table: { columns: DIRECTORY_LOADING_COLUMNS } }}
        error={(err, retry) => (
          <ErrorState id={`${ID}-error`} message={fill(ADK_DATASETS_LOAD_FAILED, { message: err.message })} onRetry={retry} />
        )}
        empty={{
          id: `${ID}-empty`,
          scene: 'datasets',
          scope: 'page',
          title: ADK_DATASETS_EMPTY_TITLE,
          body: ACC_DATASETS_AGENT_EMPTY_BODY,
          command: ACC_DATASETS_START_CMD_LIST,
        }}
      >
        {() => (
          <SectionCard id={`${ID}-card`} innerClassName="flex flex-col gap-4">
            <ScrollX>
              <table ref={tableRef} id={`${ID}-table`} aria-label={ADK_NAV_DATASETS} {...tableLayout(tableParts.widths)}>
                <ColGroup columns={tableParts.widths} />
                <TableHead id={`${ID}-table`} table={table} />
                <tbody>
                  {tableParts.rows.map((item, i) => {
                    const divider = i < tableParts.rows.length - 1;
                    return (
                      <DatasetDirectoryRow
                        key={item.key}
                        item={item}
                        columns={tableParts.columns}
                        divider={divider}
                        onOpen={() => update({ dataset: item.key, case: null, tab: null }, { push: true })}
                        onPrefetch={
                          !isFixtureTransport(hub)
                            ? () => void queryClient.prefetchQuery(evalDatasetDetailQuery(hub, agentId(app), item.entry.id))
                            : undefined
                        }
                      />
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
            {tableParts.rows.length === 0 && (
              <div id={`${ID}-no-match`} className="flex items-center justify-between gap-3 py-2">
                <p className="body-medium text-ui-on-surface-variant">{ACC_DS_DIR_NO_MATCH}</p>
                <button
                  id={`${ID}-clear`}
                  type="button"
                  className={ACC_TEXT_ACTION}
                  onClick={() => {
                    setSearch('');
                    setFormatFilter('all');
                  }}
                >
                  {ACC_O24_HOME_F_CLEAR}
                </button>
              </div>
            )}
          </SectionCard>
        )}
      </AsyncSurface>
      {canCreate && (
        <CreateDatasetDialog
          id="adk-datasets-new-dialog"
          app={app}
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(createdId) => update({ dataset: createdId, case: null, tab: null })}
        />
      )}
    </PageFrame>
  );
};

export default DatasetsView;
