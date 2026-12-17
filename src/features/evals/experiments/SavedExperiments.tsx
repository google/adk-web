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

// Saved experiments on Eval runs: one row per saved comparison, shown only when the
// agent has one. A row opens Compare over its runs with its baseline first; one whose runs are not all on its dataset id
// and version (or are missing) cannot open, and says why in its Status cell and the row's tooltip. In local Builder a
// row's More offers Rename (valid rows) and Delete (every row, so a broken bookmark can always go).
import React from 'react';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { TableRowActions } from '../../../sdk/patterns/table/Table.tsx';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { relativeTime } from '../../../platform/core/format.ts';
import { ScrollX, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import { ROW_CLASS, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { DASH, DatasetVersionText } from './ExperimentBits.tsx';
import { runName } from '../../../platform/evals/experimentStats.ts';
import type { SavedExperiment } from './savedExperiments.ts';
import {
  ADK_SAVED_CANT_OPEN,
  ADK_SAVED_COL_BASELINE,
  ADK_SAVED_COL_DATASET,
  ADK_SAVED_COL_NAME,
  ADK_SAVED_COL_RUNS,
  ADK_SAVED_COL_SAVED,
  ADK_SAVED_COL_STATUS,
  ADK_SAVED_DATASET_VERSION,
  ADK_SAVED_OPEN,
  ADK_SAVED_ROW_MORE,
  ADK_SAVED_SECTION,
  ADK_EXP_DELETE_ACTION,
  ADK_EXP_RENAME_ACTION,
  adkSavedCount,
} from '../../../copy/eval.ts';
import { SDK_TABLE_ACTIONS } from '../../../copy/sdkTable.ts';

/** What a row's More offers: Rename on a row that opens, Delete on every row. */
interface SavedRowActions {
  onRename?: (saved: SavedExperiment) => void;
  onDelete?: (saved: SavedExperiment) => void;
}

const moreFor = (id: string, saved: SavedExperiment, { onRename, onDelete }: SavedRowActions): MoreMenuItem[] => [
  ...(onRename && !saved.invalid
    ? [{ id: `${id}-rename-${saved.id}`, label: ADK_EXP_RENAME_ACTION, icon: 'edit', onSelect: () => onRename(saved) }]
    : []),
  ...(onDelete ? [{ id: `${id}-delete-${saved.id}`, label: ADK_EXP_DELETE_ACTION, icon: 'delete', onSelect: () => onDelete(saved) }] : []),
];

const SavedRow: React.FC<{ id: string; saved: SavedExperiment; showStatus: boolean; showActions: boolean; actions: SavedRowActions; divider: boolean; onOpen: () => void }> = ({
  id,
  saved,
  showStatus,
  showActions,
  actions,
  divider,
  onOpen,
}) => {
  const row = useRowOpen(onOpen);
  const updated = saved.updated ? Date.parse(saved.updated) : null;
  const cells = (
    <>
      <DataTableCell>
        <span className={ACC_CELL_TRUNCATE}>{saved.name}</span>
      </DataTableCell>
      <DataTableCell>
        {saved.version ? (
          <DatasetVersionText
            version={saved.version}
            format={(v) => fill(ADK_SAVED_DATASET_VERSION, { dataset: saved.datasetName, version: v })}
            tipFormat={
              saved.datasetName !== saved.dataset
                ? (v) => fill(ADK_SAVED_DATASET_VERSION, { dataset: `${saved.datasetName} (${saved.dataset})`, version: v })
                : undefined
            }
            truncate
            focusable={false}
          />
        ) : saved.datasetName !== saved.dataset ? (
          <Tooltip content={saved.dataset}>
            <span className={ACC_CELL_TRUNCATE}>{saved.datasetName}</span>
          </Tooltip>
        ) : (
          <span className={ACC_CELL_TRUNCATE}>{saved.datasetName}</span>
        )}
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {saved.runs.length}
      </DataTableCell>
      <DataTableCell>
        {saved.baseline ? <TruncatedText text={runName(saved.baseline)} focusable={false} /> : DASH}
      </DataTableCell>
      {showStatus && (
        <DataTableCell className="whitespace-nowrap">
          {saved.invalid ? (
            <Tooltip content={saved.invalid}>
              <span id={`${id}-invalid-${saved.id}`} tabIndex={0} className="inline-flex items-center gap-2" aria-description={saved.invalid}>
                <Icon size={16} className="text-ui-warning" aria-hidden>
                  warning
                </Icon>
                {ADK_SAVED_CANT_OPEN}
              </span>
            </Tooltip>
          ) : (
            DASH
          )}
        </DataTableCell>
      )}
      <DataTableCell className="whitespace-nowrap">{updated === null ? '' : relativeTime(updated)}</DataTableCell>
      {showActions && (
        <DataTableCell numeric className="whitespace-nowrap">
          <TableRowActions
            id={`${id}-row-${saved.id}-action`}
            actions={[]}
            more={moreFor(id, saved, actions)}
            moreLabel={fill(ADK_SAVED_ROW_MORE, { name: saved.name })}
          />
        </DataTableCell>
      )}
    </>
  );
  const label = fill(ADK_SAVED_OPEN, { name: saved.name });
  // One that cannot open does nothing, so it draws no hover layer.
  return saved.invalid ? (
    <DataTableRow id={`${id}-row-${saved.id}`} data-experiment-id={saved.id} aria-label={label} aria-disabled data-invalid="" hoverLayer={false} divider={divider}>
      {cells}
    </DataTableRow>
  ) : (
    <DataTableRow id={`${id}-row-${saved.id}`} data-experiment-id={saved.id} className={ROW_CLASS} aria-label={label} divider={divider} onClick={row.onClick} {...row.props}>
      {cells}
    </DataTableRow>
  );
};

export const SavedExperimentsSection: React.FC<
  { id: string; saved: readonly SavedExperiment[]; onOpen: (saved: SavedExperiment) => void } & SavedRowActions
> = ({ id, saved, onOpen, onRename, onDelete }) => {
  // The row actions show only where a row can act (local Builder, a writable hub).
  const showActions = Boolean(onRename || onDelete);
  const actions: SavedRowActions = { onRename, onDelete };
  // Only draw Status when an experiment has an issue to report: valid rows stay quiet.
  const showStatus = saved.some((s) => Boolean(s.invalid));
  // The kit fits each column to its content (no fixed widths that cut the Dataset and Baseline); the name takes
  // the room the others leave. The four sorts stay; no resize edge, as before.
  const columns: TableColumn<SavedExperiment>[] = [
    { key: 'name', label: ADK_SAVED_COL_NAME, fill: true, floor: 200, value: (s) => s.name },
    { key: 'dataset', label: ADK_SAVED_COL_DATASET, shrink: true, cap: 360, value: (s) => s.datasetName },
    { key: 'runs', label: ADK_SAVED_COL_RUNS, numeric: true, descendingFirst: true, value: (s) => s.runs.length },
    { key: 'baseline', label: ADK_SAVED_COL_BASELINE, shrink: true, cap: 260 },
    ...(showStatus ? [{ key: 'status', label: ADK_SAVED_COL_STATUS }] : []),
    { key: 'saved', label: ADK_SAVED_COL_SAVED, descendingFirst: true, value: (s) => (s.updated ? Date.parse(s.updated) : null) },
    ...(showActions ? [{ key: 'actions', label: SDK_TABLE_ACTIONS, numeric: true }] : []),
  ];
  const table = useTable({ id, columns, rows: saved, rowKey: (s) => s.id, initialSort: null, resize: false });
  const { tableRef } = table;
  return (
    <TableSection id={id} title={ADK_SAVED_SECTION} count={saved.length} countLabel={adkSavedCount} delay={sectionDelay(1)}>
      <SectionCard id={`${id}-card`}>
        <ScrollX>
          <table ref={tableRef} id={`${id}-table`} aria-labelledby={`${id}-title`} {...tableLayout(table.widths)}>
            <ColGroup columns={table.widths} />
            <TableHead id={`${id}-table`} table={table} />
            <tbody>
              {table.rows.map((s, i) => (
                <SavedRow key={s.id} id={id} saved={s} showStatus={showStatus} showActions={showActions} actions={actions} divider={i < table.rows.length - 1} onOpen={() => onOpen(s)} />
              ))}
            </tbody>
          </table>
        </ScrollX>
      </SectionCard>
    </TableSection>
  );
};
